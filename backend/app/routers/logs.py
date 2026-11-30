"""
SafeTrack - Audit Trail & Logs Router
Endpoints to inspect system activity and export audit trails as CSV or JSON.
"""

from typing import Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from app.core.firebase import get_db
from app.core.auth import get_current_user, require_admin_auth, is_admin_role
from app.repositories.audit_repository import AuditRepository
from app.schemas.audit_log import AuditLogCreate, AuditLogResponse, AuditLogListResponse

router = APIRouter(prefix="/logs", tags=["Audit Trail & Logs"])

_ADMIN_ONLY_LOG_KEYWORDS = ("unmask", "identity", "2fa", "user enrolled", "export", "gmc")

@router.post("", response_model=AuditLogResponse, status_code=status.HTTP_201_CREATED)
async def log_activity(
    payload: AuditLogCreate,
    current_user: Dict[str, Any] = Depends(get_current_user)
):
    """Creates an authenticated audit log entry (binds actor/role for non-admin callers)."""
    db = get_db()
    data = payload.model_dump()
    if not is_admin_role(current_user):
        action_lower = str(data.get("action_type") or "").strip().lower()
        if any(k in action_lower for k in _ADMIN_ONLY_LOG_KEYWORDS):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Administrative audit actions cannot be logged by student accounts."
            )
        data["actor"] = current_user.get("student_number") or current_user.get("name") or "Student"
        data["role"] = "Student Portal"
    return AuditRepository.log_action(db, data)

@router.get("", response_model=AuditLogListResponse, status_code=status.HTTP_200_OK)
async def list_audit_logs(
    limit: int = Query(50, ge=1, le=500, description="Max logs to return"),
    cursor: Optional[str] = Query(None, description="Audit log ID cursor for pagination"),
    admin_user: Dict[str, Any] = Depends(require_admin_auth)
):
    """Retrieves chronological audit logs with cursor pagination (Admin only)."""
    db = get_db()
    paginated = AuditRepository.paginate_logs(db, limit=limit, cursor=cursor)
    return AuditLogListResponse(
        total=paginated["total"],
        items=paginated["items"],
        limit=paginated["limit"],
        next_cursor=paginated["next_cursor"],
        has_more=paginated["has_more"]
    )

@router.get("/export", status_code=status.HTTP_200_OK)
async def export_audit_logs_csv(admin_user: Dict[str, Any] = Depends(require_admin_auth)):
    """Exports and downloads all audit logs as a standard CSV file (Admin only)."""
    db = get_db()
    csv_content = AuditRepository.export_csv(db)
    return Response(
        content=csv_content,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=safetrack_audit_trail.csv"}
    )
