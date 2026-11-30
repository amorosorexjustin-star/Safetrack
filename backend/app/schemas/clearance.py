"""
SafeTrack - Good Moral Clearance Schemas
Models clearance eligibility and active case audits for certificate issuance.
"""

from typing import List, Dict, Any, Optional
from pydantic import Field
from app.schemas.common import SafeTrackBaseModel

class ClearanceResponse(SafeTrackBaseModel):
    student_number: str
    student_name: str
    institute: str
    status: str  # "ELIGIBLE", "FLAGGED", or "SANCTION_HOLD"
    is_cleared: bool
    active_cases_count: int
    resolved_cases_count: int
    active_cases: List[Dict[str, Any]] = Field(default_factory=list)
    unfulfilled_sanctions: List[Dict[str, Any]] = Field(default_factory=list)
    remarks: str
    evaluated_at: str
