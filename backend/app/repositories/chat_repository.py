"""
SafeTrack - OSAS Direct Chat Repository
Manages chat threads in 'chat_threads' and messages in the 'messages' subcollection.
"""

import time
import secrets
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Dict, Any
from google.cloud import firestore
from app.core.cache import cache_get, cache_set, invalidate_cache
from app.repositories.notification_repository import NotificationRepository

THREADS_COLLECTION = "chat_threads"
MESSAGES_SUBCOLLECTION = "messages"
MANILA_TZ = timezone(timedelta(hours=8))


def _manila_now_parts() -> tuple[datetime, str, str, str]:
    now_local = datetime.now(timezone.utc).astimezone(MANILA_TZ)
    return (
        now_local,
        now_local.isoformat(),
        now_local.strftime("%I:%M %p"),
        f"{now_local.strftime('%b')} {now_local.day}, {now_local.year}",
    )


class ChatRepository:
    @staticmethod
    def create_or_get_thread(db: firestore.Client, data: Dict[str, Any]) -> Dict[str, Any]:
        """
        Creates a new thread or returns an existing active thread for the student/docket.
        """
        now_local, now_iso, now_time_str, now_date_str = _manila_now_parts()
        
        docket = data.get("docket")
        student_num = data.get("student_number", "").strip()
        
        # Build deterministic thread ID if docket or student exists
        if docket:
            thread_id = f"thread_{docket.replace('-', '_')}"
        else:
            clean_num = student_num.replace("-", "_").replace(" ", "_").replace("#", "")
            thread_id = f"thread_{clean_num}"
            
        doc_ref = db.collection(THREADS_COLLECTION).document(thread_id)
        snap = doc_ref.get()
        
        if snap.exists:
            thread_dict = snap.to_dict()
            thread_dict["id"] = thread_id
            thread_dict["thread_id"] = thread_id
            thread_dict["threadId"] = thread_id
            return thread_dict
            
        is_anon = bool(data.get("is_anonymous", False))
        student_name = data.get("student_name") or f"Student ({student_num})"
        title = data.get("title") or "OSAS Assistance Channel"
        owner_email = (data.get("owner_email") or "").strip().lower() or None
        
        thread_doc = {
            "id": thread_id,
            "thread_id": thread_id,
            "threadId": thread_id,
            "title": title,
            "docket": docket,
            "student_number": student_num,
            "studentNumber": student_num,
            "student_name": student_name,
            "studentName": student_name,
            "actual_student_number": data.get("actual_student_number") or student_num,
            "actual_student_name": data.get("actual_student_name") or student_name,
            "owner_email": owner_email,
            "ownerEmail": owner_email,
            "institute": data.get("institute", "ICS"),
            "is_anonymous": is_anon,
            "isAnonymous": is_anon,
            "status": "Active",
            "unread_count": 0,
            "unreadCount": 0,
            "last_update": now_time_str,
            "lastUpdate": now_time_str,
            "last_date": now_date_str,
            "lastDate": now_date_str,
            "created_at": now_iso
        }
        
        doc_ref.set(thread_doc)
        
        # Add initial greeting message if provided
        initial_msg = data.get("initial_message")
        if initial_msg:
            ChatRepository.add_message(
                db=db,
                thread_id=thread_id,
                message_data={
                    "sender": "osa",
                    "sender_name": "Office of Student Affairs (Prefect Desk)",
                    "role": "OSAS Officer",
                    "text": initial_msg
                }
            )

        invalidate_cache("chats")
        return thread_doc

    @staticmethod
    def _resolve_thread_id(db: firestore.Client, thread_id: str) -> Optional[str]:
        """Resolves a thread document ID from exact ID, thread_<docket>, or docket match."""
        clean = (thread_id or "").strip()
        if not clean:
            return None
        if db.collection(THREADS_COLLECTION).document(clean).get().exists:
            return clean
        normalized = clean.replace("-", "_").replace(" ", "_").replace("#", "")
        if normalized != clean and db.collection(THREADS_COLLECTION).document(normalized).get().exists:
            return normalized
        prefixed = normalized if normalized.startswith("thread_") else f"thread_{normalized}"
        if db.collection(THREADS_COLLECTION).document(prefixed).get().exists:
            return prefixed
        docket_docs = list(db.collection(THREADS_COLLECTION).where("docket", "==", clean).limit(1).stream())
        if docket_docs:
            return docket_docs[0].id
        return None

    @staticmethod
    def get_thread(db: firestore.Client, thread_id: str) -> Optional[Dict[str, Any]]:
        resolved_id = ChatRepository._resolve_thread_id(db, thread_id)
        if not resolved_id:
            return None
        doc = db.collection(THREADS_COLLECTION).document(resolved_id).get()
        if doc.exists:
            d = doc.to_dict()
            d["id"] = resolved_id
            d["thread_id"] = resolved_id
            d["threadId"] = resolved_id
            return d
        return None

    @staticmethod
    def list_threads(
        db: firestore.Client,
        student_number: Optional[str] = None,
        status: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        clean = student_number.strip() if student_number else None
        status_lower = status.lower().strip() if status else None
        cache_key = ("threads", clean or "__all__", status_lower or "__all__")
        cached = cache_get("chats", cache_key)
        if cached is not None:
            return cached

        query = db.collection(THREADS_COLLECTION)

        if clean:
            # check student_number field
            query = query.where("student_number", "==", clean)

        docs = query.stream()
        results = []

        for doc in docs:
            d = doc.to_dict()
            d["id"] = doc.id
            d["thread_id"] = doc.id
            d["threadId"] = doc.id

            if status_lower:
                th_status = (d.get("status") or "").lower()
                if status_lower not in th_status:
                    continue

            results.append(d)

        results.sort(key=lambda x: x.get("created_at", ""), reverse=True)
        cache_set("chats", cache_key, results)
        return results

    @staticmethod
    def add_message(db: firestore.Client, thread_id: str, message_data: Dict[str, Any]) -> Dict[str, Any]:
        """
        Adds a message to the thread's 'messages' subcollection (Manila timezone + client ID deduplication)
        and mirrors chat replies into notifications & Gmail alerts.
        """
        resolved_id = ChatRepository._resolve_thread_id(db, thread_id) or thread_id
        thread_ref = db.collection(THREADS_COLLECTION).document(resolved_id)
        msgs_col = thread_ref.collection(MESSAGES_SUBCOLLECTION)
        client_msg_id = (message_data.get("client_msg_id") or "").strip() or None

        if client_msg_id:
            dup_docs = list(msgs_col.where("client_msg_id", "==", client_msg_id).limit(1).stream())
            if dup_docs:
                existing_msg = dup_docs[0].to_dict() or {}
                existing_msg["id"] = dup_docs[0].id
                return existing_msg

        now_local, now_iso, now_time_str, now_date_str = _manila_now_parts()
        msg_id = client_msg_id or f"msg_{int(now_local.timestamp()*1000)}_{secrets.token_hex(3)}"

        doc_data = {
            "id": msg_id,
            "client_msg_id": client_msg_id or msg_id,
            "thread_id": resolved_id,
            "threadId": resolved_id,
            "sender": message_data.get("sender", "student"),
            "sender_name": message_data.get("sender_name", "User"),
            "senderName": message_data.get("sender_name", "User"),
            "role": message_data.get("role", "Student"),
            "text": message_data.get("text", ""),
            "timestamp": now_time_str,
            "date": now_date_str,
            "status": "sent",
            "attachments": message_data.get("attachments", []),
            "attachment": message_data.get("attachment"),
            "created_at": now_iso
        }

        msgs_col.document(msg_id).set(doc_data)

        # Update parent thread summary
        sender = str(message_data.get("sender") or "student").lower()
        sender_is_student = (sender == "student")
        preview_txt = (message_data.get("text") or "[Attachment]")[:100]
        thread_ref.update({
            "last_message": preview_txt,
            "last_update": now_time_str,
            "lastUpdate": now_time_str,
            "last_date": now_date_str,
            "lastDate": now_date_str,
            "unread_count": firestore.Increment(1 if sender_is_student else 0),
            "updated_at": now_iso
        })

        # Create in-app notification + non-blocking Gmail mirror for replies/messages
        try:
            th_snap = thread_ref.get()
            th = th_snap.to_dict() if th_snap.exists else {}
            docket_ref = th.get("docket") or thread_id
            stu_num = th.get("actual_student_number") or th.get("student_number") or ""
            recipient_email = (message_data.get("recipient_email") or th.get("owner_email") or th.get("ownerEmail") or "").strip() or None
            if sender in ("osa", "guidance") and (stu_num or recipient_email):
                NotificationRepository.create_notification(db, {
                    "target_role": "student",
                    "student_number": stu_num,
                    "recipient_email": recipient_email,
                    "title": f"New OSAS Reply on #{docket_ref}",
                    "message": f"{doc_data['sender_name']}: {preview_txt}",
                    "type": "OSAS Chat",
                    "target_id": docket_ref
                })
            elif sender_is_student:
                NotificationRepository.create_notification(db, {
                    "target_role": "admin",
                    "student_number": None,
                    "title": f"Student Chat Message (#{docket_ref})",
                    "message": f"{doc_data['sender_name']}: {preview_txt}",
                    "type": "OSAS Chat",
                    "target_id": docket_ref
                })
        except Exception:
            pass

        invalidate_cache("chats")
        return doc_data

    @staticmethod
    def delete_message(db: firestore.Client, thread_id: str, message_id: str) -> bool:
        """Deletes a single message from a chat thread's subcollection."""
        resolved_id = ChatRepository._resolve_thread_id(db, thread_id) or thread_id
        msgs_col = db.collection(THREADS_COLLECTION).document(resolved_id).collection(MESSAGES_SUBCOLLECTION)
        target_doc = msgs_col.document(message_id).get()
        if not target_doc.exists:
            by_client = list(msgs_col.where("client_msg_id", "==", message_id).limit(1).stream())
            if not by_client:
                return False
            msgs_col.document(by_client[0].id).delete()
        else:
            msgs_col.document(message_id).delete()
        invalidate_cache("chats")
        return True

    @staticmethod
    def update_status(db: firestore.Client, thread_id: str, status_val: str) -> Optional[Dict[str, Any]]:
        resolved_id = ChatRepository._resolve_thread_id(db, thread_id)
        if not resolved_id:
            return None
        doc_ref = db.collection(THREADS_COLLECTION).document(resolved_id)
        doc_ref.update({
            "status": status_val,
            "updated_at": datetime.now(timezone.utc).isoformat()
        })
        invalidate_cache("chats")
        return ChatRepository.get_thread(db, resolved_id)

    @staticmethod
    def get_messages(db: firestore.Client, thread_id: str, limit: int = 50, resolved: bool = False) -> List[Dict[str, Any]]:
        resolved_id = thread_id if resolved else (ChatRepository._resolve_thread_id(db, thread_id) or thread_id)
        cache_key = ("msgs", resolved_id, limit)
        cached = cache_get("chats", cache_key)
        if cached is not None:
            return cached

        thread_ref = db.collection(THREADS_COLLECTION).document(resolved_id)
        msg_docs = (
            thread_ref.collection(MESSAGES_SUBCOLLECTION)
            .order_by("created_at")
            .limit(limit)
            .stream()
        )
        messages = []
        for doc in msg_docs:
            d = doc.to_dict()
            d["id"] = doc.id
            messages.append(d)
        cache_set("chats", cache_key, messages)
        return messages

    @staticmethod
    def mark_read(db: firestore.Client, thread_id: str) -> None:
        resolved_id = ChatRepository._resolve_thread_id(db, thread_id)
        if resolved_id:
            db.collection(THREADS_COLLECTION).document(resolved_id).update({
                "unread_count": 0,
                "unreadCount": 0
            })
            invalidate_cache("chats")
