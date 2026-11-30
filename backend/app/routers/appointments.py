"""
SafeTrack - Appointments & Walk-In Queue Router
Endpoints for consultation scheduling, availability, double-booking prevention, and walk-in tickets.
"""

from typing import Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query, status
from app.core.firebase import get_db
from app.core.auth import get_current_user, require_admin_auth, is_admin_role
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.queue_repository import QueueRepository
from app.schemas.appointment import (
    AppointmentCreate,
    AppointmentUpdate,
    AppointmentResponse,
    AppointmentListResponse,
    SlotAvailabilityResponse,
    WalkInTicketCreate,
    WalkInTicketResponse,
    QueueStatusResponse
)

router = APIRouter(prefix="/appointments", tags=["Appointments & Walk-In Queue"])

@router.get("/availability", response_model=SlotAvailabilityResponse, status_code=status.HTTP_200_OK)
async def get_slot_availability(
    office: str = Query("OSAS Prefect Desk", description="Office name"),
    date: str = Query(..., description="Date (YYYY-MM-DD)")
):
    """Checks booked vs. available time slots for the specified office and date."""
    db = get_db()
    return AppointmentRepository.get_slot_availability(db, office=office, date=date)

@router.post("", response_model=AppointmentResponse, status_code=status.HTTP_201_CREATED)
@router.post("/schedule", response_model=AppointmentResponse, status_code=status.HTTP_201_CREATED)
async def schedule_appointment(
    payload: AppointmentCreate,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """
    Schedules an appointment. Prevents double-booking collision on the same office, date, and slot.
    """
    db = get_db()
    data = payload.model_dump()
    if not is_admin_role(current_user) and current_user.get("student_number"):
        data["student_number"] = current_user["student_number"]
    try:
        appt = AppointmentRepository.schedule_appointment(db, data)
        return appt
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(e)
        )

@router.get("", response_model=AppointmentListResponse, status_code=status.HTTP_200_OK)
async def list_appointments(
    student_number: Optional[str] = Query(None, description="Filter by student number"),
    date: Optional[str] = Query(None, description="Filter by date (YYYY-MM-DD)"),
    status_filter: Optional[str] = Query(None, alias="status", description="Filter by status e.g. Confirmed, Completed, Cancelled"),
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Lists appointments (Admins see all; students see only their own)."""
    db = get_db()
    scoped_student = student_number if is_admin_role(current_user) else current_user.get("student_number")
    items = AppointmentRepository.list_appointments(
        db,
        student_number=scoped_student,
        date=date,
        status=status_filter
    )
    return AppointmentListResponse(total=len(items), items=items)

@router.get("/{appt_id}", response_model=AppointmentResponse, status_code=status.HTTP_200_OK)
async def get_appointment(
    appt_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Retrieves appointment details."""
    db = get_db()
    appt = AppointmentRepository.get_appointment(db, appt_id)
    if not appt:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Appointment '{appt_id}' not found."
        )
    if not is_admin_role(current_user):
        own_id = str(current_user.get("student_number") or "").strip().lower()
        owner = str(appt.get("student_number") or appt.get("studentNumber") or "").strip().lower()
        if not own_id or owner != own_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Not your appointment.")
    return appt

@router.patch("/{appt_id}", response_model=AppointmentResponse, status_code=status.HTTP_200_OK)
async def update_appointment(
    appt_id: str,
    payload: AppointmentUpdate,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Updates appointment status, date, or slot."""
    db = get_db()
    if not is_admin_role(current_user):
        existing = AppointmentRepository.get_appointment(db, appt_id)
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Appointment '{appt_id}' not found.")
        own_id = str(current_user.get("student_number") or "").strip().lower()
        owner = str(existing.get("student_number") or existing.get("studentNumber") or "").strip().lower()
        if not own_id or owner != own_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Cannot modify another student's appointment.")
    try:
        updated = AppointmentRepository.update_appointment(db, appt_id, payload.model_dump(exclude_unset=True))
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(e)
        )
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Appointment '{appt_id}' not found for update."
        )
    return updated

@router.delete("/{appt_id}", status_code=status.HTTP_200_OK)
async def delete_appointment(
    appt_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Cancels and deletes a scheduled consultation appointment."""
    db = get_db()
    if not is_admin_role(current_user):
        existing = AppointmentRepository.get_appointment(db, appt_id)
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Appointment '{appt_id}' not found.")
        own_id = str(current_user.get("student_number") or "").strip().lower()
        owner = str(existing.get("student_number") or existing.get("studentNumber") or "").strip().lower()
        if not own_id or owner != own_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Cannot delete another student's appointment.")
    success = AppointmentRepository.delete_appointment(db, appt_id)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Appointment '{appt_id}' not found."
        )
    return {"success": True, "message": f"Appointment '{appt_id}' successfully cancelled and deleted.", "id": appt_id}

# ================= Walk-In Queue Endpoints =================

@router.post("/walk-in", response_model=WalkInTicketResponse, status_code=status.HTTP_201_CREATED)
async def issue_walkin_ticket(
    payload: WalkInTicketCreate,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Issues a sequential daily walk-in queue ticket (W-01, W-02...)."""
    db = get_db()
    data = payload.model_dump()
    if not is_admin_role(current_user) and current_user.get("student_number"):
        data["student_number"] = current_user["student_number"]
    ticket = QueueRepository.issue_walkin_ticket(db, data)
    return ticket

@router.get("/walk-in/status", response_model=QueueStatusResponse, status_code=status.HTTP_200_OK)
async def get_queue_status():
    """Gets the live walk-in queue status and now-serving ticket."""
    db = get_db()
    return QueueRepository.get_queue_status(db)

@router.post("/walk-in/call-next", status_code=status.HTTP_200_OK)
async def call_next_queue_ticket(admin_user: Dict[str, Any] = Depends(require_admin_auth)):
    """[Admin Only] Advances the queue and calls the next waiting ticket to 'Now Serving'."""
    db = get_db()
    called = QueueRepository.call_next(db)
    if not called:
        return {"status": "empty", "message": "No students currently waiting in queue."}
    return {"status": "called", "ticket": called}

@router.post("/walk-in/reset", status_code=status.HTTP_200_OK)
async def reset_queue(admin_user: Dict[str, Any] = Depends(require_admin_auth)):
    """[Admin Only] Resets daily walk-in queue state."""
    db = get_db()
    QueueRepository.reset_queue(db)
    return {"status": "reset", "message": "Daily queue has been reset."}
