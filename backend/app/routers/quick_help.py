"""
SafeTrack - Quick Help (SOS) Router
Endpoints for emergency assistance tickets, status tracking, and chat escalation.
"""

from typing import Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query, status
from app.core.firebase import get_db
from app.core.auth import get_current_user, require_admin_auth, is_admin_role
from app.repositories.quick_help_repository import QuickHelpRepository
from app.schemas.quick_help import (
    QuickHelpCreate,
    QuickHelpUpdate,
    QuickHelpResponse,
    QuickHelpListResponse,
    EscalateToChatResponse
)

router = APIRouter(prefix="/quick-help", tags=["Quick Help (SOS)"])

@router.post("", response_model=QuickHelpResponse, status_code=status.HTTP_201_CREATED)
async def submit_quick_help(
    payload: QuickHelpCreate,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """
    Submits a rapid emergency assistance ticket.
    Assigns sequential ID QHB-YYYY-XXXX and notifies duty officers.
    """
    db = get_db()
    data = payload.model_dump()
    if not is_admin_role(current_user) and current_user.get("student_number"):
        data["student_number"] = current_user["student_number"]
    ticket = QuickHelpRepository.create_ticket(db, data)
    return ticket

@router.get("", response_model=QuickHelpListResponse, status_code=status.HTTP_200_OK)
async def list_quick_help_tickets(
    student_number: Optional[str] = Query(None, description="Filter by student number"),
    status_filter: Optional[str] = Query(None, alias="status", description="Filter by ticket status"),
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Lists emergency tickets (Admins see all; students see only their own)."""
    db = get_db()
    scoped_student = student_number if is_admin_role(current_user) else current_user.get("student_number")
    tickets = QuickHelpRepository.list_tickets(db, student_number=scoped_student, status=status_filter)
    return QuickHelpListResponse(total=len(tickets), items=tickets)

@router.get("/{ticket_id}", response_model=QuickHelpResponse, status_code=status.HTTP_200_OK)
async def get_quick_help_ticket(
    ticket_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Retrieves emergency ticket status and response steps."""
    db = get_db()
    ticket = QuickHelpRepository.get_ticket(db, ticket_id)
    if not ticket:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Quick help ticket '{ticket_id}' not found."
        )
    if not is_admin_role(current_user):
        own_id = str(current_user.get("student_number") or "").strip().lower()
        t_owner = str(ticket.get("actual_student_number") or ticket.get("student_number") or "").strip().lower()
        if not own_id or t_owner != own_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Not your quick help ticket.")
    return ticket

@router.patch("/{ticket_id}", response_model=QuickHelpResponse, status_code=status.HTTP_200_OK)
async def update_quick_help_step(
    ticket_id: str,
    payload: QuickHelpUpdate,
    admin_user: Dict[str, Any] = Depends(require_admin_auth)
):
    """
    [Admin Only] Updates emergency ticket step index or status and responder notes.
    """
    db = get_db()
    updated = QuickHelpRepository.update_ticket(db, ticket_id, payload.model_dump(exclude_unset=True))
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Quick help ticket '{ticket_id}' not found for update."
        )
    return updated

@router.post("/{ticket_id}/escalate-chat", response_model=EscalateToChatResponse, status_code=status.HTTP_200_OK)
async def escalate_ticket_to_chat(
    ticket_id: str,
    admin_user: Dict[str, Any] = Depends(require_admin_auth)
):
    """
    [Admin Only] Escalates an emergency SOS ticket into an active direct OSAS messaging thread.
    """
    db = get_db()
    result = QuickHelpRepository.escalate_to_chat(db, ticket_id)
    if not result:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Quick help ticket '{ticket_id}' not found."
        )
    return result
