"""
SafeTrack - Notifications Repository
Manages system alerts and notification items for students and administrators.
Supports atomic batch operations and cursor-based pagination.
"""

import time
import secrets
import logging
import threading
from datetime import datetime, timezone
from typing import List, Optional, Dict, Any
from google.cloud import firestore
from app.core.cache import cache_get, cache_set, invalidate_cache
from app.core.config import settings
from app.repositories.user_repository import UserRepository
from app.services.email_service import EmailService

logger = logging.getLogger("safetrack.notifications")
NOTIFICATIONS_COLLECTION = "notifications"

_EMAIL_DEDUP_LOCK = threading.Lock()
_RECENT_EMAIL_DISPATCHES: Dict[tuple, float] = {}


def _should_dispatch_email(recipient: str, target_id: Optional[str], title: str) -> bool:
    """Prevents duplicate Gmail notifications for identical alerts dispatched within 20 seconds."""
    now = time.time()
    key = (recipient.strip().lower(), str(target_id or "").strip(), str(title or "").strip().lower()[:64])
    with _EMAIL_DEDUP_LOCK:
        stale = [k for k, ts in _RECENT_EMAIL_DISPATCHES.items() if (now - ts) > 30]
        for k in stale:
            _RECENT_EMAIL_DISPATCHES.pop(k, None)
        last_ts = _RECENT_EMAIL_DISPATCHES.get(key)
        if last_ts and (now - last_ts) < 20:
            return False
        _RECENT_EMAIL_DISPATCHES[key] = now
    return True


def _resolve_recipient_for_notification(
    db: firestore.Client,
    doc_data: Dict[str, Any],
    explicit_email: Optional[str] = None
) -> tuple[Optional[str], Optional[str]]:
    """Resolves the target user's registered Gmail and display name without raising."""
    try:
        target_role = str(doc_data.get("target_role") or "student").strip().lower()
        cand_email = (explicit_email or doc_data.get("recipient_email") or "").strip()
        if cand_email and "@" in cand_email and not cand_email.lower().endswith("@cdm.edu.ph"):
            return cand_email, None

        if target_role in ("admin", "prefect", "guidance"):
            preferred_ids = (
                ["safetrack.group6.guidance.college@gmail.com", "guidance@cdm.edu.ph"]
                if target_role == "guidance"
                else ["safetrack.group6.osas.cdm@gmail.com", "safetrack.group6.guidance.college@gmail.com"]
            )
            for admin_id in preferred_ids:
                admin_doc = UserRepository.get_by_identifier(db, admin_id)
                if admin_doc and UserRepository.is_admin_user(admin_doc):
                    admin_email = str(admin_doc.get("email") or "").strip()
                    if admin_email and "@" in admin_email and not admin_email.lower().endswith("@cdm.edu.ph"):
                        return admin_email, admin_doc.get("student_name") or "OSAS Prefect of Discipline"
            for doc in db.collection("users").stream():
                d = doc.to_dict() or {}
                if UserRepository.is_admin_user(d):
                    admin_email = str(d.get("email") or "").strip()
                    if admin_email and "@" in admin_email and not admin_email.lower().endswith("@cdm.edu.ph"):
                        return admin_email, d.get("student_name") or "OSAS Prefect of Discipline"
            fallback_staff = (settings.SMTP_USER or "").strip()
            if fallback_staff and "@" in fallback_staff:
                return fallback_staff, "OSAS Prefect of Discipline"
            return None, None

        stu_num = str(doc_data.get("student_number") or "").strip()
        if not stu_num or stu_num.upper() == "ANONYMOUS":
            return (cand_email if "@" in cand_email else None), None
        user = UserRepository.resolve_live_user(db, email=cand_email or None, student_number=stu_num)
        if user:
            u_email = str(user.get("email") or "").strip()
            u_name = user.get("student_name") or user.get("studentName") or stu_num
            if u_email and "@" in u_email:
                return u_email, u_name
        if cand_email and "@" in cand_email:
            return cand_email, stu_num
    except Exception as exc:
        logger.debug(f"[NotificationEmail] Recipient resolution warning: {exc}")
    return None, None


class NotificationRepository:
    @staticmethod
    def dispatch_email_mirror_async(
        db: firestore.Client,
        doc_data: Dict[str, Any],
        explicit_email: Optional[str] = None,
        recipient_name: Optional[str] = None
    ) -> None:
        """Spawns a non-blocking daemon thread to mirror the notification to Gmail."""
        snapshot = dict(doc_data or {})
        fallback_email = explicit_email or snapshot.get("recipient_email")

        def _worker() -> None:
            try:
                to_email, resolved_name = _resolve_recipient_for_notification(db, snapshot, fallback_email)
                if not to_email:
                    logger.info(
                        f"[NotificationEmail] Mirror skipped for target_role={snapshot.get('target_role')} "
                        f"student={snapshot.get('student_number')} (no registered email on file)."
                    )
                    return
                if not _should_dispatch_email(to_email, snapshot.get("target_id"), snapshot.get("title", "")):
                    return
                EmailService.send_notification_email(
                    recipient_email=to_email,
                    title=snapshot.get("title", "SafeTrack Alert"),
                    message=snapshot.get("message", ""),
                    notif_type=snapshot.get("type", "system"),
                    target_id=snapshot.get("target_id"),
                    recipient_name=recipient_name or resolved_name
                )
            except Exception as exc:
                logger.warning(f"[NotificationEmail] Background email mirror error: {exc}")

        threading.Thread(target=_worker, daemon=True).start()

    @staticmethod
    def create_notification(
        db: firestore.Client,
        data: Dict[str, Any],
        batch: Optional[firestore.WriteBatch] = None
    ) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        now_ts = int(now.timestamp() * 1000)
        notif_id = f"notif_{now_ts}_{secrets.token_hex(2)}"
        explicit_email = (data.get("recipient_email") or data.get("owner_email") or "").strip() or None

        doc_data = {
            "id": notif_id,
            "target_role": data.get("target_role", "student"),
            "targetRole": data.get("target_role", "student"),
            "student_number": data.get("student_number"),
            "studentNumber": data.get("student_number"),
            "title": data.get("title", "SafeTrack Alert"),
            "message": data.get("message", ""),
            "type": data.get("type", "system"),
            "target_id": data.get("target_id"),
            "targetId": data.get("target_id"),
            "read": False,
            "timestamp": now_ts,
            "time_ago": "Just now",
            "timeAgo": "Just now",
            "created_at": now.isoformat()
        }
        if explicit_email:
            doc_data["recipient_email"] = explicit_email

        doc_ref = db.collection(NOTIFICATIONS_COLLECTION).document(notif_id)
        if batch is not None:
            batch.set(doc_ref, doc_data)
        else:
            doc_ref.set(doc_data)
            NotificationRepository.dispatch_email_mirror_async(db, doc_data, explicit_email=explicit_email)

        invalidate_cache("notifications")
        return doc_data

    @staticmethod
    def list_notifications(
        db: firestore.Client,
        target_role: Optional[str] = None,
        student_number: Optional[str] = None,
        limit: int = 50,
        cursor: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        clean_num = student_number.strip() if student_number else None
        cache_key = (target_role or "__all__", clean_num or "__all__")
        results = cache_get("notifications", cache_key)
        if results is None:
            query = db.collection(NOTIFICATIONS_COLLECTION)

            if target_role:
                query = query.where("target_role", "==", target_role)

            docs = query.stream()
            results = []

            for doc in docs:
                d = doc.to_dict()
                if clean_num:
                    s_num = str(d.get("student_number") or d.get("studentNumber") or "").strip()
                    if not s_num or s_num.lower() != clean_num.lower():
                        continue
                results.append(d)

            results.sort(key=lambda x: x.get("timestamp", 0), reverse=True)
            cache_set("notifications", cache_key, results)
        else:
            results = list(results)
        
        # Apply cursor pagination if cursor is specified
        if cursor:
            idx = next((i for i, item in enumerate(results) if item.get("id") == cursor), None)
            if idx is not None:
                results = results[idx + 1:]
                
        return results[:limit]

    @staticmethod
    def paginate_notifications(
        db: firestore.Client,
        target_role: Optional[str] = None,
        student_number: Optional[str] = None,
        limit: int = 20,
        cursor: Optional[str] = None
    ) -> Dict[str, Any]:
        all_items = NotificationRepository.list_notifications(
            db, target_role=target_role, student_number=student_number, limit=500, cursor=None
        )
        total = len(all_items)
        
        start_idx = 0
        if cursor:
            idx = next((i for i, item in enumerate(all_items) if item.get("id") == cursor), None)
            if idx is not None:
                start_idx = idx + 1
                
        paged = all_items[start_idx:start_idx + limit]
        has_more = (start_idx + limit) < total
        next_cursor = paged[-1]["id"] if (has_more and paged) else None
        
        return {
            "items": paged,
            "total": total,
            "limit": limit,
            "next_cursor": next_cursor,
            "has_more": has_more
        }

    @staticmethod
    def get_notification(db: firestore.Client, notif_id: str) -> Optional[Dict[str, Any]]:
        doc = db.collection(NOTIFICATIONS_COLLECTION).document(notif_id).get()
        if doc.exists:
            return doc.to_dict()
        return None

    @staticmethod
    def mark_read(db: firestore.Client, notif_id: str) -> bool:
        doc_ref = db.collection(NOTIFICATIONS_COLLECTION).document(notif_id)
        if doc_ref.get().exists:
            doc_ref.update({"read": True})
            invalidate_cache("notifications")
            return True
        return False
