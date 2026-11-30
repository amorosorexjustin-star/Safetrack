"""
SafeTrack - Notifications Router
Endpoints to list and manage student and admin system notifications.
"""

from typing import Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query, status
from app.core.firebase import get_db
from app.core.auth import get_current_user, is_admin_role
from app.repositories.notification_repository import NotificationRepository
from app.schemas.notification import NotificationCreate, NotificationResponse, NotificationListResponse

router = APIRouter(prefix="/notifications", tags=["Notifications & Alerts"])

@router.post("", response_model=NotificationResponse, status_code=status.HTTP_201_CREATED)
async def create_notification(
    payload: NotificationCreate,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Creates a system notification (students scoped to self or alerting admin)."""
    db = get_db()
    data = payload.model_dump()
    if not is_admin_role(current_user):
        target_role = str(data.get("target_role") or "student").strip().lower()
        own_id = str(current_user.get("student_number") or "").strip()
        if target_role == "admin":
            data["recipient_email"] = None
            data["owner_email"] = None
            if own_id:
                data["student_number"] = own_id
        else:
            req_student = str(data.get("student_number") or "").strip()
            if req_student and own_id and req_student.lower() != own_id.lower():
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Cannot send notifications to another student."
                )
            data["target_role"] = "student"
            data["student_number"] = own_id or req_student
            data["recipient_email"] = current_user.get("email") or None
            data["owner_email"] = data["recipient_email"]
    return NotificationRepository.create_notification(db, data)

@router.get("", response_model=NotificationListResponse, status_code=status.HTTP_200_OK)
async def list_notifications(
    target_role: Optional[str] = Query("student", description="'student' or 'admin'"),
    student_number: Optional[str] = Query(None, description="Filter for student recipient"),
    limit: int = Query(20, ge=1, le=100, description="Items per page"),
    cursor: Optional[str] = Query(None, description="Notification ID cursor"),
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Retrieves notifications for the recipient role (Students scoped to own notifications)."""
    db = get_db()
    if is_admin_role(current_user):
        eff_role = target_role or "admin"
        eff_student = student_number
    else:
        eff_role = "student"
        eff_student = current_user.get("student_number")
    paginated = NotificationRepository.paginate_notifications(
        db,
        target_role=eff_role,
        student_number=eff_student,
        limit=limit,
        cursor=cursor
    )
    items = paginated["items"]
    unread = sum(1 for i in items if not i.get("read", False))
    return NotificationListResponse(
        unread_count=unread,
        total=paginated["total"],
        items=items,
        limit=paginated["limit"],
        next_cursor=paginated["next_cursor"],
        has_more=paginated["has_more"]
    )

@router.patch("/{notif_id}/read", status_code=status.HTTP_200_OK)
async def mark_notification_read(
    notif_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Marks a notification item as read (enforces recipient ownership)."""
    db = get_db()
    existing = NotificationRepository.get_notification(db, notif_id)
    if not existing:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Notification '{notif_id}' not found."
        )
    if not is_admin_role(current_user):
        target_role = str(existing.get("target_role") or existing.get("targetRole") or "student").strip().lower()
        notif_student = str(existing.get("student_number") or existing.get("studentNumber") or "").strip().lower()
        own_id = str(current_user.get("student_number") or "").strip().lower()
        if target_role == "admin" or not notif_student or notif_student != own_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: You can only mark your own notifications as read."
            )
    NotificationRepository.mark_read(db, notif_id)
    return {"status": "ok", "id": notif_id, "read": True}
