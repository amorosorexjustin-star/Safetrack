"""
SafeTrack - OSAS Direct Messaging Schemas
Models chat threads and subcollection messages between Students and OSAS Admins.
"""

from typing import List, Optional, Dict, Any
from pydantic import Field
from app.schemas.common import SafeTrackBaseModel

class ChatMessageCreate(SafeTrackBaseModel):
    sender: str = Field(..., description="'student', 'osa', or 'guidance'")
    sender_name: str = Field(..., description="Display name of sender")
    role: str = Field("Student", description="Role title e.g. 'Student', 'OSAS Officer'")
    text: str = Field("", description="Message text content")
    client_msg_id: Optional[str] = Field(None, description="Optional client-side ID for deduplication")
    recipient_email: Optional[str] = Field(None, description="Optional Gmail fallback for email alert")
    attachments: Optional[List[Any]] = Field(default_factory=list, description="Attachment links/names or objects")
    attachment: Optional[Dict[str, Any]] = Field(None, description="Single primary attachment payload")

class ChatMessageResponse(SafeTrackBaseModel):
    id: str
    client_msg_id: Optional[str] = None
    thread_id: str
    sender: str
    sender_name: str
    role: str
    text: str
    timestamp: str
    date: str
    status: str = "sent"
    attachments: List[Any] = Field(default_factory=list)
    attachment: Optional[Dict[str, Any]] = None

class ChatThreadStatusUpdate(SafeTrackBaseModel):
    status: str = Field(..., description="Updated thread status e.g. Open / Active, Follow-Up Needed, Resolved")

class ChatThreadCreate(SafeTrackBaseModel):
    student_number: str = Field(..., description="Student number or masked ID")
    student_name: str = Field(..., description="Student display name")
    actual_student_number: Optional[str] = None
    actual_student_name: Optional[str] = None
    owner_email: Optional[str] = None
    institute: str = Field("ICS", description="Student college institute")
    title: str = Field("OSAS General Inquiry", description="Thread subject title")
    docket: Optional[str] = Field(None, description="Linked case docket ID e.g. CDM-2024-002")
    is_anonymous: bool = Field(False, description="Flag for anonymous student masking")
    initial_message: Optional[str] = Field(None, description="Optional opening message text")

class ChatThreadResponse(SafeTrackBaseModel):
    id: str
    thread_id: str
    title: str
    docket: Optional[str] = None
    student_number: str
    student_name: str
    actual_student_number: Optional[str] = None
    actual_student_name: Optional[str] = None
    institute: str
    is_anonymous: bool
    status: str = "Active"
    unread_count: int = 0
    last_update: str
    last_date: str
    created_at: str

class ChatThreadListResponse(SafeTrackBaseModel):
    total: int
    items: List[ChatThreadResponse]

class ChatMessageListResponse(SafeTrackBaseModel):
    thread_id: str
    total: int
    items: List[ChatMessageResponse]
