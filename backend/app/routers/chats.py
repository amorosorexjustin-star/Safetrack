"""
SafeTrack - OSAS Direct Messaging Router
Endpoints for conversation threads and subcollection messages.
"""

from typing import Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query, status
from app.core.firebase import get_db
from app.core.auth import get_current_user, require_admin_auth, is_admin_role
from app.repositories.chat_repository import ChatRepository
from app.schemas.chat import (
    ChatThreadCreate,
    ChatThreadResponse,
    ChatThreadListResponse,
    ChatThreadStatusUpdate,
    ChatMessageCreate,
    ChatMessageResponse,
    ChatMessageListResponse
)

router = APIRouter(prefix="/chats", tags=["OSAS Direct Messaging"])


def _assert_thread_access(current_user: Dict[str, Any], thread: Dict[str, Any]) -> None:
    if is_admin_role(current_user):
        return
    caller_ids = {
        str(current_user.get("student_number") or "").strip().lower(),
        str(current_user.get("email") or "").strip().lower(),
    }
    caller_ids.discard("")
    thread_ids = {
        str(thread.get("student_number") or thread.get("studentNumber") or "").strip().lower(),
        str(thread.get("actual_student_number") or thread.get("actualStudentNumber") or "").strip().lower(),
        str(thread.get("owner_email") or thread.get("ownerEmail") or "").strip().lower(),
    }
    thread_ids.discard("")
    if not (caller_ids & thread_ids):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You can only access your own consultation threads."
        )


@router.post("", response_model=ChatThreadResponse, status_code=status.HTTP_200_OK)
async def create_or_get_thread(
    payload: ChatThreadCreate,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Creates a new conversation thread or returns the active existing thread."""
    db = get_db()
    data = payload.model_dump()
    if not is_admin_role(current_user):
        if current_user.get("student_number"):
            data["student_number"] = current_user["student_number"]
        if current_user.get("email"):
            data["owner_email"] = current_user["email"]
    thread = ChatRepository.create_or_get_thread(db, data)
    return thread

@router.get("", response_model=ChatThreadListResponse, status_code=status.HTTP_200_OK)
async def list_threads(
    student_number: Optional[str] = Query(None, description="Filter threads by student number"),
    status_filter: Optional[str] = Query(None, alias="status", description="Filter threads by status e.g. Active, Closed"),
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Lists conversation threads (Admins see all; students see only their own)."""
    db = get_db()
    scoped_student = student_number if is_admin_role(current_user) else current_user.get("student_number")
    threads = ChatRepository.list_threads(db, student_number=scoped_student, status=status_filter)
    return ChatThreadListResponse(total=len(threads), items=threads)

@router.get("/{thread_id}", response_model=ChatThreadResponse, status_code=status.HTTP_200_OK)
async def get_thread(
    thread_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Retrieves conversation thread metadata."""
    db = get_db()
    thread = ChatRepository.get_thread(db, thread_id)
    if not thread:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Thread '{thread_id}' not found."
        )
    _assert_thread_access(current_user, thread)
    return thread

@router.get("/{thread_id}/messages", response_model=ChatMessageListResponse, status_code=status.HTTP_200_OK)
async def get_thread_messages(
    thread_id: str,
    limit: int = Query(50, ge=1, le=100, description="Max messages to fetch"),
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Retrieves chronological messages from the thread's 'messages' subcollection."""
    db = get_db()
    thread = ChatRepository.get_thread(db, thread_id)
    if not thread:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Thread '{thread_id}' not found."
        )
    _assert_thread_access(current_user, thread)
    messages = ChatRepository.get_messages(db, thread["id"], limit=limit, resolved=True)
    return ChatMessageListResponse(
        thread_id=thread["id"],
        total=len(messages),
        items=messages
    )

@router.post("/{thread_id}/messages", response_model=ChatMessageResponse, status_code=status.HTTP_201_CREATED)
async def send_message(
    thread_id: str,
    payload: ChatMessageCreate,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Sends a new message into the thread's 'messages' subcollection."""
    db = get_db()
    thread = ChatRepository.get_thread(db, thread_id)
    if not thread:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Thread '{thread_id}' not found."
        )
    _assert_thread_access(current_user, thread)
    msg_data = payload.model_dump()
    if not is_admin_role(current_user) and str(msg_data.get("sender") or "").lower() == "osa":
        msg_data["sender"] = "student"
    msg = ChatRepository.add_message(db, thread["id"], msg_data)
    return msg

@router.patch("/{thread_id}", response_model=ChatThreadResponse, status_code=status.HTTP_200_OK)
async def update_thread_status(
    thread_id: str,
    payload: ChatThreadStatusUpdate,
    admin_user: Dict[str, Any] = Depends(require_admin_auth)
):
    """[Admin Only] Updates conversation thread status."""
    db = get_db()
    updated = ChatRepository.update_status(db, thread_id, payload.status)
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Thread '{thread_id}' not found."
        )
    return updated

@router.post("/{thread_id}/read", status_code=status.HTTP_200_OK)
async def mark_thread_read(
    thread_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Clears unread counter for the thread."""
    db = get_db()
    thread = ChatRepository.get_thread(db, thread_id)
    if not thread:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Thread '{thread_id}' not found.")
    _assert_thread_access(current_user, thread)
    ChatRepository.mark_read(db, thread_id)
    return {"status": "ok", "thread_id": thread_id, "unread_count": 0}

@router.delete("/{thread_id}/messages/{message_id}", status_code=status.HTTP_200_OK)
async def delete_message(
    thread_id: str,
    message_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Deletes a specific message from an OSAS chat thread subcollection."""
    db = get_db()
    thread = ChatRepository.get_thread(db, thread_id)
    if not thread:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Thread '{thread_id}' not found.")
    _assert_thread_access(current_user, thread)
    deleted = ChatRepository.delete_message(db, thread_id, message_id)
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Message '{message_id}' not found in thread '{thread_id}'."
        )
    return {"status": "ok", "thread_id": thread_id, "deleted_message_id": message_id}
