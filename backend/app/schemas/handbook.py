"""
SafeTrack - Student Handbook Offenses Schemas
Models the 57 Student Handbook Offenses from Colegio de Montalban.
"""

from typing import List, Optional
from pydantic import Field
from app.schemas.common import SafeTrackBaseModel

class HandbookOffense(SafeTrackBaseModel):
    num: int = Field(..., description="Offense rule number (1 to 57)")
    offense: str = Field(..., description="Offense text and legal description")
    first: str = Field("", description="1st Offense Sanction")
    second: str = Field("", description="2nd Offense Sanction")
    third: str = Field("", description="3rd Offense Sanction")
    fourth: str = Field("", description="4th Offense Sanction")
    succeeding: str = Field("", description="Succeeding Offenses Sanction")
    category: Optional[str] = Field(None, description="Derived classification: Minor, Major, Grave")

class HandbookListResponse(SafeTrackBaseModel):
    total: int
    items: List[HandbookOffense]
