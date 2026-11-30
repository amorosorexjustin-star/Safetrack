"""
SafeTrack - Executive Analytics & KPI Schemas
Models KPI summary counts, institute breakdown, and RA 10627 bullying analytics.
"""

from typing import Dict, Any
from app.schemas.common import SafeTrackBaseModel

class AnalyticsSummaryResponse(SafeTrackBaseModel):
    total_cases: int
    pending_cases: int
    investigation_cases: int
    guidance_referrals: int
    resolved_cases: int
    by_institute: Dict[str, int]
    by_status: Dict[str, int]
    generated_at: str

class BullyingAnalyticsResponse(SafeTrackBaseModel):
    total_bullying_incidents: int
    categories: Dict[str, int]
    repeat_offenders_count: int
    guidance_referred_count: int
    compliance_framework: str
    generated_at: str
