"""
SafeTrack - Counters Diagnostic Router
Displays current atomic sequential ID counter status.
"""

from fastapi import APIRouter, status
from datetime import datetime, timezone
from app.core.firebase import get_db
from app.repositories.counter_repository import CounterRepository

router = APIRouter(prefix="/counters", tags=["System Counters"])

@router.get("/status", status_code=status.HTTP_200_OK)
async def get_counter_status():
    """Inspects the live sequential counter state from Cloud Firestore."""
    db = get_db()
    year = datetime.now(timezone.utc).year
    state = CounterRepository.get_counter_state(db, year)
    return {
        "year": year,
        "counters": state,
        "sample_next_case_id": f"CDM-{year}-{(state.get('last_case', 0) + 1):03d}",
        "sample_next_appointment_id": f"APT-{year}-{(state.get('last_appointment', 0) + 1):04d}",
        "sample_next_quick_help_id": f"QHB-{year}-{(state.get('last_quick_help', 0) + 1):04d}",
        "sample_next_audit_log_id": f"AUD-{year}-{(state.get('last_audit_log', 0) + 1):04d}"
    }
