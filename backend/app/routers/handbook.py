"""
SafeTrack - Student Handbook Offenses Router
Provides endpoints to list, filter, and inspect the 57 Student Handbook Offenses.
"""

from typing import Optional
from fastapi import APIRouter, HTTPException, Query, status
from app.core.firebase import get_db
from app.repositories.handbook_repository import HandbookRepository
from app.schemas.handbook import HandbookOffense, HandbookListResponse

router = APIRouter(prefix="/handbook", tags=["Student Handbook Offenses"])

@router.get("/offenses", response_model=HandbookListResponse, status_code=status.HTTP_200_OK)
async def list_offenses(
    search: Optional[str] = Query(None, description="Search keyword in offense text or sanctions")
):
    """
    Retrieves all 57 Student Handbook Offenses from Cloud Firestore.
    Supports optional keyword search filtering.
    """
    db = get_db()
    items = HandbookRepository.get_all(db, search=search)
    return HandbookListResponse(
        total=len(items),
        items=items
    )

@router.get("/offenses/{num}", response_model=HandbookOffense, status_code=status.HTTP_200_OK)
async def get_offense(num: int):
    """
    Retrieves a single handbook offense by rule number (1 to 57).
    """
    if num < 1 or num > 57:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Handbook offense number must be between 1 and 57 (received {num})."
        )
        
    db = get_db()
    offense = HandbookRepository.get_by_num(db, num)
    if not offense:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Offense #{num} not found in database. Please run the seeder."
        )
    return offense
