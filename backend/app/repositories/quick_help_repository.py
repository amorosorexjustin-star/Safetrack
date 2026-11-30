"""
SafeTrack - Quick Help (SOS) Repository
Handles emergency tickets, 4-step dispatch workflow, and escalation to OSAS live chat.
"""

import random
from datetime import datetime, timezone
from typing import List, Optional, Dict, Any
from google.cloud import firestore
from app.core.cache import cache_get, cache_set, invalidate_cache
from app.repositories.counter_repository import CounterRepository
from app.repositories.chat_repository import ChatRepository

TICKETS_COLLECTION = "quick_help_tickets"

class QuickHelpRepository:
    @staticmethod
    def create_ticket(db: firestore.Client, data: Dict[str, Any]) -> Dict[str, Any]:
        """
        Creates an emergency assistance SOS ticket with sequential ID QHB-YYYY-XXXX.
        """
        now = datetime.now(timezone.utc)
        now_iso = now.isoformat()
        ticket_id = CounterRepository.get_next_quick_help_id(db, year=now.year)
        
        is_anon = bool(data.get("is_anonymous", False))
        student_num = data.get("student_number", "").strip()
        student_name = data.get("student_name", "").strip()
        
        if is_anon:
            rand_code = random.randint(1000, 9999)
            display_num = f"Anonymous Montalbano #{rand_code}"
            display_name = display_num
        else:
            display_num = student_num
            display_name = student_name
            
        doc_data = {
            "id": ticket_id,
            "category": data.get("category", "Immediate Assistance"),
            "urgency": data.get("urgency", "Urgent"),
            "location": data.get("location", "Campus Grounds"),
            "description": data.get("description", ""),
            "student_number": display_num,
            "studentNumber": display_num,
            "student_name": display_name,
            "studentName": display_name,
            "actual_student_number": student_num,
            "actual_student_name": student_name,
            "institute": data.get("institute", "ICS"),
            "is_anonymous": is_anon,
            "isAnonymous": is_anon,
            "status": "Action in Progress",
            "step_index": 0,  # 0: Received, 1: Dispatched, 2: Under Intervention, 3: Completed
            "stepIndex": 0,
            "chat_thread_id": None,
            "chatThreadId": None,
            "responder_notes": "Emergency ticket logged. OSAS Duty Officer notified.",
            "responderNotes": "Emergency ticket logged. OSAS Duty Officer notified.",
            "created_at": now_iso,
            "updated_at": now_iso
        }
        
        db.collection(TICKETS_COLLECTION).document(ticket_id).set(doc_data)
        invalidate_cache("quick_help")
        return doc_data

    @staticmethod
    def get_ticket(db: firestore.Client, ticket_id: str) -> Optional[Dict[str, Any]]:
        doc = db.collection(TICKETS_COLLECTION).document(ticket_id).get()
        if doc.exists:
            return doc.to_dict()
        return None

    @staticmethod
    def list_tickets(
        db: firestore.Client,
        student_number: Optional[str] = None,
        status: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        clean_num = student_number.strip() if student_number else None
        status_lower = status.lower().strip() if status else None
        cache_key = (clean_num or "__all__", status_lower or "__all__")
        cached = cache_get("quick_help", cache_key)
        if cached is not None:
            return cached

        docs = db.collection(TICKETS_COLLECTION).stream()
        results = []
        clean_low = clean_num.lower() if clean_num else None

        for doc in docs:
            d = doc.to_dict()
            if clean_low:
                ticket_refs = {
                    str(d.get("student_number") or d.get("studentNumber") or "").strip().lower(),
                    str(d.get("actual_student_number") or d.get("actualStudentNumber") or "").strip().lower(),
                    str(d.get("owner_email") or d.get("ownerEmail") or "").strip().lower(),
                }
                ticket_refs.discard("")
                if clean_low not in ticket_refs:
                    continue
            if status_lower:
                t_status = (d.get("status") or "").lower()
                if status_lower not in t_status:
                    continue
            results.append(d)

        results.sort(key=lambda x: x.get("created_at", ""), reverse=True)
        cache_set("quick_help", cache_key, results)
        return results

    @staticmethod
    def update_ticket(db: firestore.Client, ticket_id: str, update_data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        doc_ref = db.collection(TICKETS_COLLECTION).document(ticket_id)
        snap = doc_ref.get()
        if not snap.exists:
            return None
            
        now_iso = datetime.now(timezone.utc).isoformat()
        payload = {"updated_at": now_iso}
        
        if "step_index" in update_data and update_data["step_index"] is not None:
            idx = int(update_data["step_index"])
            payload["step_index"] = idx
            payload["stepIndex"] = idx
            
            # Auto-update status text based on standard step lifecycle
            status_map = {
                0: "Report Received",
                1: "Officer Dispatched",
                2: "Intervention in Progress",
                3: "Resolved & Cleared"
            }
            if idx in status_map and "status" not in update_data:
                payload["status"] = status_map[idx]
                
        if "status" in update_data and update_data["status"] is not None:
            payload["status"] = update_data["status"]
            
        if "responder_notes" in update_data and update_data["responder_notes"] is not None:
            payload["responder_notes"] = update_data["responder_notes"]
            payload["responderNotes"] = update_data["responder_notes"]
            
        doc_ref.update(payload)
        invalidate_cache("quick_help")
        updated = snap.to_dict()
        updated.update(payload)
        return updated

    @staticmethod
    def escalate_to_chat(db: firestore.Client, ticket_id: str) -> Optional[Dict[str, Any]]:
        """
        Escalates an SOS ticket into an active OSAS direct chat thread.
        """
        ticket = QuickHelpRepository.get_ticket(db, ticket_id)
        if not ticket:
            return None
            
        # Check if already escalated
        if ticket.get("chat_thread_id"):
            return {
                "ticket_id": ticket_id,
                "thread_id": ticket["chat_thread_id"],
                "message": "Ticket is already linked to an active chat thread."
            }
            
        # Create linked chat thread
        thread_title = f"EMERGENCY ESCALATION: {ticket.get('category', 'SOS')} ({ticket_id})"
        thread_data = {
            "docket": ticket_id,
            "title": thread_title,
            "student_number": ticket.get("student_number"),
            "student_name": ticket.get("student_name"),
            "actual_student_number": ticket.get("actual_student_number"),
            "actual_student_name": ticket.get("actual_student_name"),
            "institute": ticket.get("institute", "ICS"),
            "is_anonymous": ticket.get("is_anonymous", False),
            "initial_message": (
                f"🚨 URGENT OSAS NOTICE: Quick Help Ticket {ticket_id} has been escalated to direct priority messaging.\n"
                f"Category: {ticket.get('category')}\n"
                f"Location: {ticket.get('location')}\n"
                f"Details: {ticket.get('description')}\n"
                f"An OSAS Officer has been assigned to this channel."
            )
        }
        
        thread = ChatRepository.create_or_get_thread(db, thread_data)
        thread_id = thread["id"]
        
        # Link back to ticket
        db.collection(TICKETS_COLLECTION).document(ticket_id).update({
            "chat_thread_id": thread_id,
            "chatThreadId": thread_id,
            "status": "Escalated to OSAS Chat",
            "updated_at": datetime.now(timezone.utc).isoformat()
        })
        invalidate_cache("quick_help", "chats")
        
        return {
            "ticket_id": ticket_id,
            "thread_id": thread_id,
            "message": f"Successfully escalated emergency ticket {ticket_id} to chat thread {thread_id}."
        }
