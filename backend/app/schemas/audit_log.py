"""
SafeTrack - Audit Trail & Logging Schemas
Models security and administrative activity log records with CSV/JSON export capability.
"""

from typing import List, Optional, Dict, Any
from pydantic import Field
from app.schemas.common import SafeTrackBaseModel

class AuditLogCreate(SafeTrackBaseModel):
    actor: str = Field(..., description="User or service performing action")
    role: str = Field("Administrator", description="Role of actor")
    action_type: str = Field(..., description="Action e.g. 'Record Viewed', 'Status Updated', 'Identity Unmasked'")
    category: str = Field("Disciplinary", description="Module category")
    details: str = Field(..., description="Factual description of event")
    target_id: Optional[str] = None

class AuditLogResponse(SafeTrackBaseModel):
    id: str
    timestamp: str
    actor: str
    role: str
    action_type: str
    category: str
    details: str
    target_id: Optional[str] = None

class AuditLogListResponse(SafeTrackBaseModel):
    total: int
    items: List[AuditLogResponse]
    limit: Optional[int] = None
    next_cursor: Optional[str] = None
    has_more: Optional[bool] = None
