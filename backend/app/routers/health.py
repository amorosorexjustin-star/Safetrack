"""
SafeTrack - Health & Diagnostics Router
Verifies API server status and Cloud Firestore connection in asia-southeast1.
"""

from fastapi import APIRouter, status
from datetime import datetime, timezone
from app.core.config import settings
from app.core.firebase import get_db

router = APIRouter(prefix="/health", tags=["Health & Diagnostics"])

@router.get("", status_code=status.HTTP_200_OK)
async def check_health():
    """
    Diagnostic health check endpoint:
    Verifies FastAPI server status and Cloud Firestore database connectivity.
    """
    firestore_status = "connected"
    firestore_error = None
    
    try:
        db = get_db()
        # Light ping check against Firestore
        collections = db.collections()
        next(collections, None)
    except Exception as e:
        firestore_status = "disconnected"
        firestore_error = str(e)
        
    is_healthy = (firestore_status == "connected")
    
    return {
        "status": "healthy" if is_healthy else "degraded",
        "service": settings.PROJECT_NAME,
        "version": settings.VERSION,
        "environment": settings.FASTAPI_ENV,
        "project_id": settings.FIRESTORE_PROJECT_ID,
        "region": settings.FIRESTORE_REGION,
        "firestore": firestore_status,
        "firestore_error": firestore_error,
        "timestamp": datetime.now(timezone.utc).isoformat()
    }
