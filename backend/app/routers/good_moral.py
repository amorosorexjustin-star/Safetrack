"""
SafeTrack - Good Moral Certificate Request and Printing Router
Handles student application submission, tracking, admin review, and secure printing.
"""

from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query, Path, status
from google.cloud import firestore
from app.core.firebase import get_db
from app.core.auth import get_current_user, require_admin_auth, is_admin_role
from app.schemas.good_moral import (
    GoodMoralRequestCreate,
    GoodMoralStatusUpdate,
    GoodMoralPrintRequest,
    GoodMoralTrackingResponse,
    GoodMoralDisciplinaryAudit,
    GoodMoralRequestResponse,
    GoodMoralVerificationResponse
)
from app.repositories.good_moral_repository import GoodMoralRepository

router = APIRouter(prefix="/good-moral", tags=["Good Moral Certificate Requests & Printing"])

# --- Student Facing Endpoints ---

@router.post("/requests", response_model=GoodMoralRequestResponse, status_code=201)
async def submit_good_moral_request(
    payload: GoodMoralRequestCreate,
    db: firestore.Client = Depends(get_db),
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """
    [Student] Submit a new request for an official Good Moral Certificate.
    """
    if not is_admin_role(current_user):
        own_id = str(current_user.get("student_number") or "").strip().lower()
        if own_id and payload.student_id.strip().lower() != own_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Cannot submit request for another student.")
    return GoodMoralRepository.submit_request(db, payload)

@router.get("/requests/student/{student_id}", response_model=List[GoodMoralRequestResponse])
async def get_my_good_moral_requests(
    student_id: str = Path(..., description="Student ID to retrieve past requests for"),
    db: firestore.Client = Depends(get_db),
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """
    [Student] View submission history of all Good Moral requests for a student.
    """
    if not is_admin_role(current_user):
        own_id = str(current_user.get("student_number") or "").strip().lower()
        if not own_id or student_id.strip().lower() != own_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Cannot view another student's requests.")
    return GoodMoralRepository.get_student_requests(db, student_id)

@router.get("/requests/{request_id}/track", response_model=GoodMoralTrackingResponse)
async def track_good_moral_request(
    request_id: str = Path(..., description="Good Moral Request Tracking ID (e.g. GMC-2026-0001)"),
    db: firestore.Client = Depends(get_db),
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """
    [Student] Track progress of a Good Moral request without administrative triggers.
    """
    if not is_admin_role(current_user):
        req = GoodMoralRepository.get_request_by_id(db, request_id)
        own_id = str(current_user.get("student_number") or "").strip().lower()
        if isinstance(req, dict):
            req_owner = str(req.get("student_id") or req.get("studentId") or "").strip().lower()
        elif req is not None:
            req_owner = str(getattr(req, "student_id", "") or getattr(req, "studentId", "") or "").strip().lower()
        else:
            req_owner = ""
        if req and req_owner != own_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Access restricted to your own request.")
    return GoodMoralRepository.get_tracking_info(db, request_id)

# --- Admin / Prefect Facing Endpoints ---

@router.get("/requests", response_model=List[GoodMoralRequestResponse])
async def list_good_moral_requests(
    status: Optional[str] = Query(None, description="Filter by status (Pending, Under Review, Approved, Completed, Rejected)"),
    program: Optional[str] = Query(None, description="Filter by academic program (BSIT, BSBA, etc.)"),
    limit: int = Query(50, ge=1, le=200, description="Items to return"),
    cursor: Optional[str] = Query(None, description="Request ID cursor"),
    db: firestore.Client = Depends(get_db),
    admin_user: Dict[str, Any] = Depends(require_admin_auth)
):
    """
    [Admin] List all incoming Good Moral Certificate requests.
    """
    return GoodMoralRepository.list_requests(db, status=status, program=program, limit=limit, cursor=cursor)

@router.get("/requests/{request_id}", response_model=GoodMoralRequestResponse)
async def get_good_moral_request_details(
    request_id: str = Path(..., description="Request Tracking ID"),
    db: firestore.Client = Depends(get_db),
    admin_user: Dict[str, Any] = Depends(require_admin_auth)
):
    """
    [Admin] Retrieve full details of a Good Moral request including disciplinary findings.
    """
    return GoodMoralRepository.get_request_by_id(db, request_id)

@router.get("/requests/{request_id}/audit", response_model=GoodMoralDisciplinaryAudit)
async def audit_student_disciplinary_record(
    request_id: str = Path(..., description="Request Tracking ID to audit"),
    db: firestore.Client = Depends(get_db),
    admin_user: Dict[str, Any] = Depends(require_admin_auth)
):
    """
    [Admin] Re-evaluate student's disciplinary record in real-time against the cases database.
    """
    return GoodMoralRepository.audit_student_record(db, request_id)

@router.patch("/requests/{request_id}/status", response_model=GoodMoralRequestResponse)
async def update_good_moral_status(
    request_id: str = Path(..., description="Request Tracking ID"),
    payload: GoodMoralStatusUpdate = ...,
    db: firestore.Client = Depends(get_db),
    admin_user: Dict[str, Any] = Depends(require_admin_auth)
):
    """
    [Admin] Review and update request status (Under Review, Approved, Rejected).
    """
    return GoodMoralRepository.update_status(db, request_id, payload)

@router.post("/requests/{request_id}/print", response_model=GoodMoralRequestResponse)
async def generate_and_print_certificate(
    request_id: str = Path(..., description="Request Tracking ID"),
    payload: GoodMoralPrintRequest = ...,
    db: firestore.Client = Depends(get_db),
    admin_user: Dict[str, Any] = Depends(require_admin_auth)
):
    """
    [Admin] Authorize, generate, and officially print the Good Moral Certificate.
    """
    return GoodMoralRepository.generate_and_print_certificate(db, request_id, payload)

# --- Public Verification Endpoint ---

@router.get("/verify/{verification_token}", response_model=GoodMoralVerificationResponse)
async def verify_good_moral_certificate(
    verification_token: str = Path(..., description="Certificate verification token (from scanned QR code)"),
    db: firestore.Client = Depends(get_db)
):
    """
    [Public Verification] Validate the authenticity of a printed Good Moral Certificate.
    Scanned from the document's QR code.
    """
    return GoodMoralRepository.verify_certificate(db, verification_token)
