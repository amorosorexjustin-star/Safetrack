"""
SafeTrack - Executive Analytics Router
Computes real-time KPI numbers, institute incident distributions, and RA 10627 anti-bullying metrics.
"""

from typing import Dict, Any
from fastapi import APIRouter, Depends, status
from app.core.firebase import get_db
from app.core.auth import require_admin_auth
from app.repositories.case_repository import CaseRepository
from app.schemas.analytics import AnalyticsSummaryResponse, BullyingAnalyticsResponse

router = APIRouter(prefix="/analytics", tags=["Executive Analytics & KPIs"])

@router.get("/summary", response_model=AnalyticsSummaryResponse, status_code=status.HTTP_200_OK)
async def get_analytics_summary(admin_user: Dict[str, Any] = Depends(require_admin_auth)):
    """
    Returns live summary KPI metrics and per-institute incident counts for the Admin Dashboard.
    """
    db = get_db()
    summary = CaseRepository.get_analytics(db)
    return summary

@router.get("/bullying-incidents", response_model=BullyingAnalyticsResponse, status_code=status.HTTP_200_OK)
async def get_bullying_incidents_analytics(admin_user: Dict[str, Any] = Depends(require_admin_auth)):
    """
    Republic Act No. 10627 (Anti-Bullying Act) compliance analytics and incident metrics.
    """
    db = get_db()
    return CaseRepository.get_bullying_analytics(db)
