"""
SafeTrack - Counter Schemas
Models Firestore sequential atomic counter records.
"""

from pydantic import Field
from app.schemas.common import SafeTrackBaseModel

class CounterState(SafeTrackBaseModel):
    year: int
    last_case: int = Field(0, description="Sequential case index for CDM-YYYY-XXX")
    last_appointment: int = Field(0, description="Sequential appointment index for APT-YYYY-XXXX")
    last_quick_help: int = Field(0, description="Sequential quick help index for QHB-YYYY-XXXX")
    last_audit_log: int = Field(0, description="Sequential audit log index for AUD-YYYY-XXXX")
