"""
SafeTrack - Good Moral Clearance Router
Evaluates student disciplinary eligibility for Good Moral Certificate issuance.
"""

from typing import Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status
from app.core.firebase import get_db
from app.core.auth import get_current_user, is_admin_role
from app.repositories.case_repository import CaseRepository
from app.schemas.clearance import ClearanceResponse

router = APIRouter(prefix="/clearance", tags=["Good Moral Clearance"])

@router.get("/{student_number}", response_model=ClearanceResponse, status_code=status.HTTP_200_OK)
async def check_clearance(
    student_number: str,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """
    Checks if a student is eligible for a Good Moral Certificate.
    Students can query only their own Student ID; Admins can query any student.
    """
    if not is_admin_role(current_user):
        own_id = str(current_user.get("student_number") or "").strip().lower()
        req_id = (student_number or "").strip().lower()
        if not own_id or own_id != req_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: You can only view your own clearance record."
            )
    db = get_db()
    clearance = CaseRepository.get_student_clearance(db, student_number=student_number)
    return clearance
