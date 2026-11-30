"""
SafeTrack - Quick Help (SOS) Schemas
Models rapid response emergency assistance tickets with 4-step lifecycle tracking.
"""

from typing import List, Optional, Dict, Any
from pydantic import Field
from app.schemas.common import SafeTrackBaseModel

class QuickHelpCreate(SafeTrackBaseModel):
    category: str = Field(..., description="Emergency Category: Bullying, Medical, Harassment, Immediate Assistance")
    urgency: str = Field("Urgent", description="Priority level: Normal, Urgent, Critical")
    location: str = Field(..., description="Exact campus location of incident")
    description: str = Field(..., description="Description of urgent situation")
    student_number: str = Field(..., description="Student number")
    student_name: str = Field(..., description="Student name")
    institute: str = Field("ICS", description="Student Institute")
    is_anonymous: bool = Field(False, description="Mask student identity with Montalbano pseudonym")

class QuickHelpUpdate(SafeTrackBaseModel):
    step_index: Optional[int] = Field(None, description="Action Step: 0 (Received), 1 (Dispatched), 2 (Intervention), 3 (Completed)")
    status: Optional[str] = Field(None, description="Status label e.g. 'Action in Progress', 'Resolved'")
    responder_notes: Optional[str] = Field(None, description="Officer response or resolution log")

class QuickHelpResponse(SafeTrackBaseModel):
    id: str
    category: str
    urgency: str
    location: str
    description: str
    student_number: str
    student_name: str
    institute: str
    is_anonymous: bool
    status: str
    step_index: int
    chat_thread_id: Optional[str] = None
    responder_notes: Optional[str] = None
    created_at: str
    updated_at: str

class QuickHelpListResponse(SafeTrackBaseModel):
    total: int
    items: List[QuickHelpResponse]

class EscalateToChatResponse(SafeTrackBaseModel):
    ticket_id: str
    thread_id: str
    message: str
