"""
SafeTrack - Good Moral Certificate Request and Printing Schemas
Models student request submission, tracking, admin review, and secure certificate generation.
"""

from typing import List, Dict, Any, Optional
from pydantic import Field
from app.schemas.common import SafeTrackBaseModel

class GoodMoralRequestCreate(SafeTrackBaseModel):
    student_id: str = Field(..., description="CDM Student ID (e.g. 24-30190)")
    student_name: str = Field(..., description="Full Name of the student")
    program: str = Field(..., description="Academic Program / College (e.g. BSIT, BSBA)")
    year_level: str = Field(..., description="Current Year Level or Alumni (e.g. 4th Year, Alumni)")
    purpose: str = Field(..., description="Purpose of certificate (e.g. Employment, Scholarship, Transfer, Board Exam)")
    contact_email: Optional[str] = Field(None, description="Student email for notification updates")
    contact_phone: Optional[str] = Field(None, description="Student contact number")
    urgent: bool = Field(False, description="Flag for rush / urgent requests")

class GoodMoralStatusUpdate(SafeTrackBaseModel):
    status: str = Field(..., description="New status: Pending, Under Review, Approved, Rejected, Ready for Pickup, Completed")
    remarks: Optional[str] = Field(None, description="Administrative evaluation notes or instructions for the student")
    reviewed_by: Optional[str] = Field("Prefect of Discipline", description="Name/title of evaluating officer")

class GoodMoralPrintRequest(SafeTrackBaseModel):
    issued_by: str = Field("Dr. Erwin Santos (Prefect of Discipline)", description="Signatory Prefect/Admin")
    official_notes: Optional[str] = Field("Student has maintained exemplary conduct and character.", description="Citations on the official certificate")

class CertificateMetadata(SafeTrackBaseModel):
    serial_number: Optional[str] = None
    verification_token: Optional[str] = None
    issued_by: Optional[str] = None
    issued_at: Optional[str] = None
    valid_until: Optional[str] = None
    print_count: int = 0
    last_printed_at: Optional[str] = None

class GoodMoralTrackingResponse(SafeTrackBaseModel):
    """Student-safe view of a certificate request (excludes print/generation triggers)"""
    request_id: str
    student_id: str
    student_name: str
    program: str
    purpose: str
    status: str
    public_remarks: Optional[str] = None
    ready_for_pickup: bool = False
    request_date: Optional[str] = None
    approval_date: Optional[str] = None
    completion_date: Optional[str] = None
    rejection_reason: Optional[str] = None
    created_at: str
    updated_at: str

class GoodMoralDisciplinaryAudit(SafeTrackBaseModel):
    student_id: str
    is_eligible: bool
    active_cases_count: int
    resolved_cases_count: int
    grave_offenses_count: int
    active_cases: List[Dict[str, Any]] = []
    recommendation: str  # "CLEAR_FOR_ISSUANCE", "DISCIPLINARY_HOLD", "REQUIRES_PREFECT_DISCRETION"
    evaluated_at: str

class GoodMoralRequestResponse(SafeTrackBaseModel):
    request_id: str
    student_id: str
    student_name: str
    program: str
    year_level: str
    purpose: str
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    urgent: bool = False
    status: str
    request_date: Optional[str] = None
    approval_date: Optional[str] = None
    completion_date: Optional[str] = None
    rejection_reason: Optional[str] = None
    disciplinary_evaluation: Optional[Dict[str, Any]] = None
    review_details: Optional[Dict[str, Any]] = None
    certificate_metadata: Optional[CertificateMetadata] = None
    created_at: str
    updated_at: str

class GoodMoralVerificationResponse(SafeTrackBaseModel):
    """Public verification payload for QR-code authentication by third parties"""
    is_valid: bool
    verification_token: str
    serial_number: str
    student_id: str
    student_name: str
    program: str
    issued_by: str
    issued_at: str
    valid_until: str
    status: str
    verified_at: str
