"""
SafeTrack - Notification Schemas
Models system alerts and notification items for students and administrators.
"""

from typing import List, Optional
from pydantic import Field
from app.schemas.common import SafeTrackBaseModel

class NotificationCreate(SafeTrackBaseModel):
    target_role: str = Field("student", description="'student' or 'admin'")
    student_number: Optional[str] = Field(None, description="Recipient student number if targeting student")
    recipient_email: Optional[str] = Field(None, description="Optional recipient email for alert mirroring")
    owner_email: Optional[str] = Field(None, description="Optional authenticated owner email alias")
    title: str = Field(..., description="Notification title")
    message: str = Field(..., description="Notification body message")
    type: str = Field("system", description="Notification category: 'Disciplinary', 'Appointment', 'Quick Help', 'system'")
    target_id: Optional[str] = Field(None, description="Related case, appointment, or ticket ID")

class NotificationResponse(SafeTrackBaseModel):
    id: str
    target_role: str
    student_number: Optional[str] = None
    title: str
    message: str
    type: str
    target_id: Optional[str] = None
    read: bool = False
    timestamp: int
    time_ago: str = "Just now"
    created_at: str

class NotificationListResponse(SafeTrackBaseModel):
    unread_count: int
    total: int
    items: List[NotificationResponse]
    limit: Optional[int] = None
    next_cursor: Optional[str] = None
    has_more: Optional[bool] = None
