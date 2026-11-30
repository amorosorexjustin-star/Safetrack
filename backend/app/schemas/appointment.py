"""
SafeTrack - Appointments & Walk-In Queue Schemas
Models consultation bookings, slot availability, double-booking prevention, and walk-in tickets.
"""

from typing import List, Optional, Dict, Any
from pydantic import Field
from app.schemas.common import SafeTrackBaseModel

OFFICES = ["OSAS Prefect Desk", "CGCC Room 201 (Guidance)", "Student Affairs Office"]
TIME_SLOTS = [
    "09:00 AM - 09:45 AM",
    "10:00 AM - 10:45 AM",
    "11:00 AM - 11:45 AM",
    "01:00 PM - 01:45 PM",
    "02:00 PM - 02:45 PM",
    "03:00 PM - 03:45 PM"
]

class AppointmentCreate(SafeTrackBaseModel):
    office: str = Field(..., description="Target Office: 'OSAS Prefect Desk' or 'CGCC Room 201 (Guidance)'")
    category: str = Field("General Consultation", description="Appointment Purpose/Category")
    date: str = Field(..., description="Date (YYYY-MM-DD)")
    slot: str = Field(..., description="Time slot e.g. '10:00 AM - 10:45 AM'")
    student_number: str = Field(..., description="Student number")
    student_name: str = Field(..., description="Student name")
    type: str = Field("Face-to-Face", description="Face-to-Face or Online Consultation")
    notes: Optional[str] = Field(None, description="Consultation notes or reason")

class AppointmentUpdate(SafeTrackBaseModel):
    status: Optional[str] = Field(None, description="Status: Pending, Confirmed, Completed, Cancelled")
    date: Optional[str] = None
    slot: Optional[str] = None
    notes: Optional[str] = None

class AppointmentResponse(SafeTrackBaseModel):
    id: str
    type: str
    office: str
    category: str
    date: str
    slot: str
    student_number: str
    student_name: str
    notes: Optional[str] = None
    status: str
    created: str

class AppointmentListResponse(SafeTrackBaseModel):
    total: int
    items: List[AppointmentResponse]

class SlotAvailabilityResponse(SafeTrackBaseModel):
    office: str
    date: str
    all_slots: List[str]
    booked_slots: List[str]
    available_slots: List[str]

# Walk-In Queue Models
class WalkInTicketCreate(SafeTrackBaseModel):
    office: str = Field("OSAS Prefect Desk", description="Target Office")
    category: str = Field("Walk-In Assistance", description="Reason for walk-in")
    student_number: str = Field(..., description="Student number")
    student_name: str = Field(..., description="Student name")
    notes: Optional[str] = None

class WalkInTicketResponse(SafeTrackBaseModel):
    id: str
    ticket_number: str  # W-01, W-02...
    office: str
    category: str
    student_number: str
    student_name: str
    notes: Optional[str] = None
    status: str  # "Waiting", "Now Serving", "Completed", "Cancelled"
    issued_at: str

class QueueStatusResponse(SafeTrackBaseModel):
    now_serving: Optional[str] = None
    total_waiting: int
    last_ticket_issued: Optional[str] = None
    tickets: List[WalkInTicketResponse]
