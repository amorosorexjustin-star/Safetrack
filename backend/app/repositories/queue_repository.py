"""
SafeTrack - Walk-In Queue Repository
Manages daily walk-in tickets (W-01, W-02...) and queue dispatch state.
"""

from datetime import datetime, timezone
import time
from typing import List, Optional, Dict, Any
from google.cloud import firestore
from app.core.cache import cache_get, cache_set, invalidate_cache

QUEUE_COLLECTION = "walkin_queue"
QUEUE_STATE_DOC = "queue_state_today"

class QueueRepository:
    @staticmethod
    def _get_session_epoch(db: firestore.Client) -> str:
        snap = db.collection(QUEUE_COLLECTION).document(QUEUE_STATE_DOC).get()
        if snap.exists:
            ep = (snap.to_dict() or {}).get("session_epoch")
            if ep:
                return str(ep)
        return ""

    @staticmethod
    def issue_walkin_ticket(db: firestore.Client, data: Dict[str, Any]) -> Dict[str, Any]:
        """
        Issues an atomic daily sequential ticket: W-01, W-02, etc.
        """
        now = datetime.now(timezone.utc)
        now_time_str = now.strftime("%I:%M %p")
        default_epoch = str(int(time.time() * 1000))

        state_ref = db.collection(QUEUE_COLLECTION).document(QUEUE_STATE_DOC)

        # Transaction to safely increment daily counter within the active queue session epoch
        @firestore.transactional
        def _issue_tx(transaction, state_doc_ref):
            snap = state_doc_ref.get(transaction=transaction)
            if snap.exists:
                sdata = snap.to_dict() or {}
                current_num = sdata.get("last_ticket_num", 0) + 1
                epoch = str(sdata.get("session_epoch") or default_epoch)
            else:
                current_num = 1
                epoch = default_epoch

            transaction.set(state_doc_ref, {
                "last_ticket_num": current_num,
                "session_epoch": epoch,
                "updated_at": firestore.SERVER_TIMESTAMP
            }, merge=True)
            return current_num, epoch

        tx = db.transaction()
        ticket_num, epoch = _issue_tx(tx, state_ref)
        ticket_str = f"W-{ticket_num:02d}"
        doc_id = f"TICKET_{epoch}_{ticket_str}"

        ticket_doc = {
            "id": doc_id,
            "ticket_number": ticket_str,
            "ticketNumber": ticket_str,
            "session_epoch": epoch,
            "office": data.get("office", "OSAS Prefect Desk"),
            "category": data.get("category", "Walk-In Assistance"),
            "student_number": data.get("student_number", ""),
            "studentNumber": data.get("student_number", ""),
            "student_name": data.get("student_name", "Walk-In Student"),
            "studentName": data.get("student_name", "Walk-In Student"),
            "notes": data.get("notes") or "",
            "status": "Waiting",
            "issued_at": now_time_str,
            "created_at": now.isoformat()
        }

        db.collection(QUEUE_COLLECTION).document(doc_id).set(ticket_doc)
        invalidate_cache("queue")
        return ticket_doc

    @staticmethod
    def get_queue_status(db: firestore.Client) -> Dict[str, Any]:
        """Returns the current queue overview, now-serving ticket, and waiting list."""
        cached = cache_get("queue", "status")
        if cached is not None:
            return cached

        active_epoch = QueueRepository._get_session_epoch(db)
        docs = db.collection(QUEUE_COLLECTION).stream()

        tickets = []
        now_serving = None
        waiting_count = 0
        last_ticket = None

        for doc in docs:
            if doc.id == QUEUE_STATE_DOC:
                continue
            d = doc.to_dict()
            if active_epoch and str(d.get("session_epoch") or "") != active_epoch:
                continue
            status = d.get("status", "Waiting")
            if status == "Now Serving":
                now_serving = d.get("ticket_number")
            elif status == "Waiting":
                waiting_count += 1

            tickets.append(d)

        tickets.sort(key=lambda x: x.get("created_at", ""))
        if tickets:
            last_ticket = tickets[-1].get("ticket_number")

        res = {
            "now_serving": now_serving,
            "total_waiting": waiting_count,
            "last_ticket_issued": last_ticket,
            "tickets": tickets
        }
        cache_set("queue", "status", res)
        return res

    @staticmethod
    def call_next(db: firestore.Client) -> Optional[Dict[str, Any]]:
        """
        Advances the queue: marks current 'Now Serving' as 'Completed',
        and promotes the earliest 'Waiting' ticket to 'Now Serving'.
        """
        active_epoch = QueueRepository._get_session_epoch(db)
        docs = list(db.collection(QUEUE_COLLECTION).stream())
        now_serving_doc = None
        earliest_waiting_doc = None

        waiting_candidates = []
        for doc in docs:
            if doc.id == QUEUE_STATE_DOC:
                continue
            d = doc.to_dict()
            if active_epoch and str(d.get("session_epoch") or "") != active_epoch:
                continue
            if d.get("status") == "Now Serving":
                now_serving_doc = doc
            elif d.get("status") == "Waiting":
                waiting_candidates.append(doc)
        waiting_candidates.sort(key=lambda d: (d.to_dict().get("created_at") or ""))
        if waiting_candidates:
            earliest_waiting_doc = waiting_candidates[0]

        # Complete previous serving ticket
        if now_serving_doc:
            db.collection(QUEUE_COLLECTION).document(now_serving_doc.id).update({
                "status": "Completed",
                "completed_at": datetime.now(timezone.utc).isoformat()
            })

        # Promote next waiting ticket
        if earliest_waiting_doc:
            db.collection(QUEUE_COLLECTION).document(earliest_waiting_doc.id).update({
                "status": "Now Serving",
                "called_at": datetime.now(timezone.utc).isoformat()
            })
            invalidate_cache("queue")
            updated = earliest_waiting_doc.to_dict()
            updated["status"] = "Now Serving"
            return updated

        if now_serving_doc:
            invalidate_cache("queue")
        return None

    @staticmethod
    def reset_queue(db: firestore.Client) -> None:
        """Resets the daily queue counter under a new epoch without overwriting prior ticket documents."""
        db.collection(QUEUE_COLLECTION).document(QUEUE_STATE_DOC).set({
            "last_ticket_num": 0,
            "session_epoch": str(int(time.time() * 1000)),
            "reset_at": firestore.SERVER_TIMESTAMP
        })
        invalidate_cache("queue")
