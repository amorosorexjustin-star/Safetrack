"""
SafeTrack - Disciplinary Cases Router
Endpoints to file complaints, list/filter dockets, update status, unmask identities,
manage community service sanctions, enforce RA 10627 anti-bullying protocols, and upload evidence.
"""

import uuid
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, HTTPException, Query, UploadFile, File, Form, Depends, status
from app.core.firebase import get_db
from app.core.auth import require_admin_auth, get_current_user, is_admin_role
from app.repositories.case_repository import CaseRepository

logger = logging.getLogger("safetrack.cases")


def _assert_case_access(current_user: Dict[str, Any], case: Dict[str, Any]) -> None:
    if is_admin_role(current_user):
        return
    caller_ids = {
        str(current_user.get("student_number") or "").strip().lower(),
        str(current_user.get("email") or "").strip().lower(),
    }
    caller_ids.discard("")
    case_ids = {
        str(case.get("student_number") or case.get("studentNumber") or "").strip().lower(),
        str(case.get("actual_student_number") or case.get("actualStudentNumber") or "").strip().lower(),
        str(case.get("reporter_account_id") or case.get("reporterAccountId") or "").strip().lower(),
        str(case.get("owner_email") or case.get("ownerEmail") or "").strip().lower(),
    }
    case_ids.discard("")
    if not (caller_ids & case_ids):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You can only view your own submitted reports or disciplinary cases."
        )
from app.schemas.case import (
    CaseCreate,
    CaseUpdate,
    CaseResponse,
    CaseListResponse,
    RevealIdentityResponse,
    SanctionEntry,
    SanctionCreate,
    SanctionLogHoursRequest,
    CaseAttachment,
    BullyingPatternResponse
)

router = APIRouter(prefix="/cases", tags=["Disciplinary Cases"])

ALLOWED_MIME_TYPES = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "application/pdf": ".pdf",
}
MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024  # 5 MB
_ROOT_DIR = Path(__file__).resolve().parents[3]


def _matches_magic_bytes(content_type: str, data: bytes) -> bool:
    if content_type in ("image/jpeg", "image/jpg"):
        return data.startswith(b"\xff\xd8\xff")
    if content_type == "image/png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if content_type == "image/webp":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if content_type == "application/pdf":
        return data.startswith(b"%PDF-")
    return False

@router.post("", response_model=CaseResponse, status_code=status.HTTP_201_CREATED)
async def file_case(
    payload: CaseCreate,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """
    Files a new disciplinary complaint or docket.
    Automatically assigns sequential ID (CDM-YYYY-XXX), applies Anonymous Montalbano masking if requested,
    and tags Republic Act No. 10627 anti-bullying classifications.
    """
    db = get_db()
    case_dict = payload.model_dump()
    if not is_admin_role(current_user):
        if current_user.get("student_number"):
            case_dict["student_number"] = current_user["student_number"]
            case_dict["reporter_account_id"] = current_user["student_number"]
        if current_user.get("email") and not case_dict.get("owner_email"):
            case_dict["owner_email"] = current_user["email"]
    created = CaseRepository.create_case(db, case_dict)
    logger.info(f"[Firestore] Case docket '{created.get('caseId')}' persisted successfully.")
    return created

@router.get("", response_model=CaseListResponse, status_code=status.HTTP_200_OK)
async def list_cases(
    status_filter: Optional[str] = Query(None, alias="status", description="Filter by status e.g. Pending, Resolved, Formal Inquiry"),
    institute: Optional[str] = Query(None, description="Filter by institute: ICS, IBE, ITE"),
    student_number: Optional[str] = Query(None, description="Filter by student number"),
    search: Optional[str] = Query(None, description="Search keyword in ID, student name, description, location"),
    limit: int = Query(50, ge=1, le=200, description="Number of items to retrieve"),
    cursor: Optional[str] = Query(None, description="Case ID cursor for server-side pagination"),
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """
    Retrieves disciplinary cases (Admins see all; students see only their own records/reports).
    """
    db = get_db()
    scoped_student = student_number if is_admin_role(current_user) else (
        current_user.get("student_number") or current_user.get("email")
    )
    paginated = CaseRepository.paginate_cases(
        db,
        status=status_filter,
        institute=institute,
        student_number=scoped_student,
        search=search,
        limit=limit,
        cursor=cursor
    )
    return CaseListResponse(
        total=paginated["total"],
        items=paginated["items"],
        limit=paginated["limit"],
        next_cursor=paginated["next_cursor"],
        has_more=paginated["has_more"]
    )

@router.get("/bullying/patterns/{student_number}", response_model=BullyingPatternResponse, status_code=status.HTTP_200_OK)
async def detect_bullying_patterns(
    student_number: str,
    admin_user: Dict[str, Any] = Depends(require_admin_auth)
):
    """
    [Admin Only] Republic Act No. 10627 compliance check.
    """
    db = get_db()
    return CaseRepository.detect_repeat_bullying_patterns(db, student_number)

@router.get("/{case_id}", response_model=CaseResponse, status_code=status.HTTP_200_OK)
async def get_case(
    case_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Retrieves a single disciplinary case by its docket ID."""
    db = get_db()
    case = CaseRepository.get_by_id(db, case_id)
    if not case:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Disciplinary case '{case_id}' not found."
        )
    _assert_case_access(current_user, case)
    return case

@router.patch("/{case_id}", response_model=CaseResponse, status_code=status.HTTP_200_OK)
async def update_case(
    case_id: str,
    payload: CaseUpdate,
    admin_user: Dict[str, Any] = Depends(require_admin_auth)
):
    """[Admin Only] Updates case status, sanctions, or guidance referral notes."""
    db = get_db()
    update_data = payload.model_dump(exclude_unset=True)
    updated = CaseRepository.update_case(db, case_id, update_data)
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Disciplinary case '{case_id}' not found for update."
        )
    return updated

@router.delete("/{case_id}", status_code=status.HTTP_200_OK)
async def delete_case(
    case_id: str,
    admin_user: Dict[str, Any] = Depends(require_admin_auth)
):
    """
    Authorized OSAS endpoint to permanently delete and expunge a mistakenly filed draft docket.
    Requires an authorized OSAS Prefect Bearer token (returns 401 if unauthorized).
    """
    db = get_db()
    success = CaseRepository.delete_case(db, case_id, actor=admin_user.get("name", "Prefect of Discipline"))
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Disciplinary case '{case_id}' not found."
        )
    return {
        "success": True,
        "message": f"Disciplinary case '{case_id}' was successfully deleted and expunged from the registry.",
        "deleted_id": case_id
    }

@router.post("/{case_id}/reveal-identity", response_model=RevealIdentityResponse, status_code=status.HTTP_200_OK)
async def reveal_case_identity(
    case_id: str,
    admin_user: Dict[str, Any] = Depends(require_admin_auth),
    unmasked_by: Optional[str] = Query(None, description="Name of authorized OSAS officer requesting unmasking")
):
    """
    Authorized OSAS endpoint to reveal the real student identity of an anonymous report.
    Requires an authorized OSAS Prefect Bearer token (returns 401 if unauthorized).
    Logs an official entry into the audit trail atomically.
    """
    db = get_db()
    actor_name = unmasked_by or admin_user.get("name") or "Prefect of Discipline"
    result = CaseRepository.reveal_identity(db, case_id, unmasked_by=actor_name)
    if not result:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Case '{case_id}' not found."
        )
    return result

# ==========================================
# SANCTIONS & COMMUNITY SERVICE LEDGER
# ==========================================

@router.post("/{case_id}/sanctions", response_model=SanctionEntry, status_code=status.HTTP_201_CREATED)
async def assign_sanction(
    case_id: str,
    payload: SanctionCreate,
    admin_user: Dict[str, Any] = Depends(require_admin_auth)
):
    """[Admin Only] Assigns a community service or behavioral sanction to a case docket."""
    db = get_db()
    case = CaseRepository.get_by_id(db, case_id)
    if not case:
        raise HTTPException(status_code=404, detail=f"Case '{case_id}' not found.")
    created = CaseRepository.add_sanction(db, case_id, payload.model_dump())
    return created

@router.post("/{case_id}/sanction-hours", status_code=status.HTTP_200_OK)
async def log_sanction_hours(
    case_id: str,
    payload: SanctionLogHoursRequest,
    admin_user: Dict[str, Any] = Depends(require_admin_auth)
):
    """
    [Admin Only] Logs rendered community service hours and auto-completes sanction when fulfilled.
    """
    db = get_db()
    case = CaseRepository.get_by_id(db, case_id)
    if not case:
        raise HTTPException(status_code=404, detail=f"Case '{case_id}' not found.")
    result = CaseRepository.log_sanction_hours(
        db,
        case_id=case_id,
        hours_rendered=payload.hours_rendered,
        supervisor=payload.supervisor,
        notes=payload.notes
    )
    return result

@router.get("/{case_id}/sanctions", response_model=List[SanctionEntry], status_code=status.HTTP_200_OK)
async def list_case_sanctions(
    case_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Returns the sanction fulfillment ledger for a case."""
    db = get_db()
    case = CaseRepository.get_by_id(db, case_id)
    if not case:
        raise HTTPException(status_code=404, detail=f"Case '{case_id}' not found.")
    _assert_case_access(current_user, case)
    return case.get("sanctions") or []

# ==========================================
# EVIDENCE & PHOTO UPLOAD PIPELINE
# ==========================================

@router.post("/{case_id}/attachments", response_model=CaseAttachment, status_code=status.HTTP_201_CREATED)
async def upload_case_attachment(
    case_id: str,
    file: UploadFile = File(...),
    uploaded_by: str = Form("User"),
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """
    Uploads evidence file (photo, document, signed form) for a case docket.
    Validates MIME type (JPEG, PNG, WebP, PDF) and enforces 5MB size limit.
    """
    db = get_db()
    case = CaseRepository.get_by_id(db, case_id)
    if not case:
        raise HTTPException(status_code=404, detail=f"Case '{case_id}' not found.")
    _assert_case_access(current_user, case)

    # Validate MIME type
    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{content_type}'. Permitted types: JPEG, PNG, WebP, PDF."
        )

    # Read binary bytes and check file size + magic header
    content = await file.read()
    if len(content) > MAX_FILE_SIZE_BYTES:
        raise HTTPException(
            status_code=400,
            detail=f"File exceeds maximum permitted size of 5 MB ({len(content)} bytes uploaded)."
        )
    if not _matches_magic_bytes(content_type, content):
        raise HTTPException(
            status_code=400,
            detail="File content does not match the declared image or PDF format."
        )

    # Save to local storage folder using safe extension derived from verified MIME type
    upload_dir = _ROOT_DIR / "uploads" / "evidence"
    upload_dir.mkdir(parents=True, exist_ok=True)

    file_ext = ALLOWED_MIME_TYPES[content_type]
    attachment_id = f"ATT-{uuid.uuid4().hex[:8].upper()}"
    clean_case_name = case_id.replace("/", "-")
    saved_filename = f"{clean_case_name}_{attachment_id}{file_ext}"
    dest_path = upload_dir / saved_filename

    with open(dest_path, "wb") as f_out:
        f_out.write(content)

    effective_uploader = (
        uploaded_by if is_admin_role(current_user)
        else (current_user.get("name") or current_user.get("student_number") or "Student")
    )
    now = datetime.now(timezone.utc)
    attachment_meta = {
        "id": attachment_id,
        "filename": saved_filename,
        "original_name": Path(file.filename or f"evidence{file_ext}").name,
        "content_type": content_type,
        "size_bytes": len(content),
        "url": f"/uploads/evidence/{saved_filename}",
        "uploaded_at": now.isoformat(),
        "uploaded_by": effective_uploader
    }

    CaseRepository.add_attachment(db, case_id, attachment_meta)
    logger.info(
        f"[External Storage & Firestore] Evidence attachment '{attachment_id}' ({file.filename}, {len(content)} bytes) attached to case '{case_id}'."
    )
    return attachment_meta

@router.get("/{case_id}/attachments", response_model=List[CaseAttachment], status_code=status.HTTP_200_OK)
async def list_case_attachments(
    case_id: str,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Lists all evidence files and photos attached to a case docket."""
    db = get_db()
    case = CaseRepository.get_by_id(db, case_id)
    if not case:
        raise HTTPException(status_code=404, detail=f"Case '{case_id}' not found.")
    _assert_case_access(current_user, case)
    return case.get("attachments") or []
