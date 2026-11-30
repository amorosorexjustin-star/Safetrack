"""
SafeTrack - Disciplinary Cases Schemas
Models incident complaints, dockets, anonymous masking, sanctions ledger,
RA 10627 anti-bullying tracking, attachments, and cursor pagination.
"""

from typing import List, Optional, Dict, Any
from enum import Enum
from pydantic import Field
from app.schemas.common import SafeTrackBaseModel

class CaseStatus(str, Enum):
    PENDING = "Pending"
    INVESTIGATION = "Investigation"
    FORMAL_INQUIRY = "Formal Inquiry"
    REFERRED_TO_GUIDANCE = "Referred to Guidance"
    RESOLVED = "Resolved"
    DISMISSED = "Dismissed"

class BullyingCategory(str, Enum):
    CYBERBULLYING = "Cyberbullying"
    PHYSICAL = "Physical Bullying"
    VERBAL = "Verbal Bullying"
    SOCIAL_RELATIONAL = "Social / Relational Exclusion"
    GENDER_BASED = "Gender-Based Harassment"

class SanctionStatus(str, Enum):
    PENDING = "Pending"
    IN_PROGRESS = "In Progress"
    COMPLETED = "Completed"
    WAIVED = "Waived"

class SanctionEntry(SafeTrackBaseModel):
    id: Optional[str] = None
    sanction_type: str = Field(..., description="e.g. Community Service, Counseling, Suspension, Written Reprimand")
    required_hours: float = Field(0.0, description="Required service hours")
    rendered_hours: float = Field(0.0, description="Hours rendered so far")
    supervisor_signoff: Optional[str] = Field(None, description="Supervisor signature or name")
    status: str = Field("Pending", description="Pending, In Progress, Completed, Waived")
    notes: Optional[str] = None
    completed_at: Optional[str] = None
    created_at: Optional[str] = None

class SanctionCreate(SafeTrackBaseModel):
    sanction_type: str = Field(..., description="Type of sanction")
    required_hours: Optional[float] = Field(0.0, description="Total hours required if community service")
    notes: Optional[str] = None

class SanctionLogHoursRequest(SafeTrackBaseModel):
    hours_rendered: float = Field(..., gt=0, description="Hours rendered in this session")
    supervisor: str = Field(..., min_length=2, description="Supervisor / Staff member signing off")
    notes: Optional[str] = Field(None, description="Description of tasks performed")

class CaseAttachment(SafeTrackBaseModel):
    id: str
    filename: str
    original_name: str
    content_type: str
    size_bytes: int
    url: str
    uploaded_at: str
    uploaded_by: Optional[str] = None

class CaseCreate(SafeTrackBaseModel):
    student_number: str = Field(..., description="Student number of student involved")
    student_name: str = Field(..., description="Full name of student involved")
    institute: str = Field(..., description="College Institute: ICS, IBE, ITE")
    classification: str = Field(..., description="Offense classification / rule text")
    date: Optional[str] = Field(None, description="Incident date (YYYY-MM-DD)")
    location: str = Field(..., description="Incident campus location")
    description: str = Field(..., description="Detailed factual description of incident")
    complainant: Optional[str] = Field("Office of Student Affairs", description="Complainant name/office")
    is_anonymous: bool = Field(False, description="Flag to mask student identity with Anonymous Montalbano")
    guidance_endorsed: bool = Field(False, description="Whether case is endorsed for counseling")
    evidence_notes: Optional[str] = Field(None, description="Confidential evidence or notes")
    # RA 10627 Anti-Bullying Protocol
    is_bullying: bool = Field(False, description="Flag for anti-bullying protocol")
    bullying_category: Optional[str] = Field(None, description="Bullying category under RA 10627")
    target_student_number: Optional[str] = Field(None, description="Victim / targeted student ID")
    owner_email: Optional[str] = Field(None, description="Authenticated reporter email for account scoping")
    reporter_account_id: Optional[str] = Field(None, description="Authenticated reporter account ID")
    # Sanctions
    sanctions: Optional[List[SanctionEntry]] = Field(default_factory=list)

class CaseUpdate(SafeTrackBaseModel):
    status: Optional[str] = Field(None, description="New case status")
    guidance_endorsed: Optional[bool] = Field(None, description="Update guidance referral")
    sanction_notes: Optional[str] = Field(None, description="Sanction details and resolution notes")
    location: Optional[str] = None
    classification: Optional[str] = None
    is_bullying: Optional[bool] = None
    bullying_category: Optional[str] = None
    target_student_number: Optional[str] = None

class CaseResponse(SafeTrackBaseModel):
    id: str
    student_number: str
    student_name: str
    institute: str
    classification: str
    date: str
    location: str
    description: str
    complainant: str
    is_anonymous: bool
    is_anonymous_to_public: bool
    masked_alias: Optional[str] = None
    guidance_endorsed: bool
    status: str
    sanction_notes: Optional[str] = None
    # RA 10627 Anti-Bullying
    is_bullying: bool = False
    bullying_category: Optional[str] = None
    target_student_number: Optional[str] = None
    ra_10627_flag: bool = False
    # Sanction ledger & Evidence attachments
    sanctions: List[SanctionEntry] = Field(default_factory=list)
    attachments: List[CaseAttachment] = Field(default_factory=list)
    created_at: Optional[str] = None
    updated_at: Optional[str] = None

class CaseListResponse(SafeTrackBaseModel):
    total: int
    items: List[CaseResponse]
    limit: Optional[int] = None
    next_cursor: Optional[str] = None
    has_more: Optional[bool] = None

class RevealIdentityResponse(SafeTrackBaseModel):
    case_id: str
    actual_student_number: str
    actual_student_name: str
    unmasked_by: str
    timestamp: str
    notes: str

class BullyingPatternResponse(SafeTrackBaseModel):
    student_number: str
    offense_count: int
    victim_count: int
    risk_level: str
    offense_cases: List[Dict[str, Any]] = Field(default_factory=list)
    victim_cases: List[Dict[str, Any]] = Field(default_factory=list)
    ra_10627_cases: List[Dict[str, Any]] = Field(default_factory=list)
    recommended_action: str
    evaluated_at: Optional[str] = None
