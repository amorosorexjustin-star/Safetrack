"""
SafeTrack - Phase 4 Automated Tests
Tests:
- Case filing (standard and anonymous)
- Case listing and institute filtering
- Case status update
- Good Moral clearance verification (Eligible vs Flagged)
- Executive analytics KPIs and institute distribution
- Identity reveal with audit logging
"""

import sys
from pathlib import Path
import pytest
from httpx import AsyncClient, ASGITransport

backend_path = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(backend_path))

from app.main import app
from app.core.auth import issue_session_token
from app.core.firebase import get_db

def _admin_headers():
    return {
        "Authorization": f"Bearer {issue_session_token('safetrack.group6.osas.cdm@gmail.com', 'admin', 'OSAS Prefect of Discipline', 'safetrack.group6.osas.cdm@gmail.com')}"
    }

@pytest.mark.asyncio
async def test_file_standard_case():
    transport = ASGITransport(app=app)
    db = get_db()
    case_id = None
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            payload = {
                "studentNumber": "26-90041",
                "studentName": "Phase4 Standard Test Student",
                "institute": "ICS",
                "classification": "Article VI, Sec 4.1 — Campus Loitering",
                "location": "ICS Corridors",
                "description": "Student stayed in corridor during lecture hours.",
                "isAnonymous": False
            }
            res = await client.post("/api/v1/cases", json=payload, headers=_admin_headers())
            assert res.status_code == 201
            data = res.json()
            case_id = data["id"]
            assert "CDM-" in case_id
            assert data["studentNumber"] == "26-90041"
            assert data["isAnonymous"] is False
    finally:
        if case_id:
            db.collection("disciplinary_cases").document(case_id).delete()

@pytest.mark.asyncio
async def test_file_anonymous_case():
    transport = ASGITransport(app=app)
    db = get_db()
    case_id = None
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            payload = {
                "studentNumber": "24-99999",
                "studentName": "Secret Student",
                "institute": "IBE",
                "classification": "Article VI, Sec 4.55 — Online Harassment",
                "location": "Online / Social Media",
                "description": "Confidential report of cyberbullying.",
                "isAnonymous": True
            }
            res = await client.post("/api/v1/cases", json=payload, headers=_admin_headers())
            assert res.status_code == 201
            data = res.json()
            case_id = data["id"]
            assert "Anonymous Montalbano #" in data["studentName"]
            assert data["isAnonymous"] is True
    finally:
        if case_id:
            db.collection("disciplinary_cases").document(case_id).delete()

@pytest.mark.asyncio
async def test_list_and_filter_cases():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/v1/cases?institute=ICS", headers=_admin_headers())
        assert res.status_code == 200
        data = res.json()
        assert "total" in data
        for item in data["items"]:
            assert item["institute"] == "ICS"

@pytest.mark.asyncio
async def test_update_case_status():
    transport = ASGITransport(app=app)
    db = get_db()
    case_id = None
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            payload = {
                "studentNumber": "22-01492",
                "studentName": "Christian Reyes",
                "institute": "ICS",
                "classification": "Minor Disturbance",
                "location": "Cafeteria",
                "description": "Loud music during quiet hours",
                "isAnonymous": False
            }
            create_res = await client.post("/api/v1/cases", json=payload, headers=_admin_headers())
            case_id = create_res.json()["id"]

            update_payload = {
                "status": "Resolved",
                "sanctionNotes": "Counseling completed and settled amicably."
            }
            patch_res = await client.patch(f"/api/v1/cases/{case_id}", json=update_payload, headers=_admin_headers())
            assert patch_res.status_code == 200
            assert patch_res.json()["status"] == "Resolved"
    finally:
        if case_id:
            db.collection("disciplinary_cases").document(case_id).delete()

@pytest.mark.asyncio
async def test_clearance_check():
    transport = ASGITransport(app=app)
    db = get_db()
    case_id = None
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            test_student_id = "2024-TEST-FLAGGED-01"
            c_res = await client.post("/api/v1/cases", json={
                "studentNumber": test_student_id,
                "studentName": "Flagged Test Student",
                "institute": "ICS",
                "classification": "Article VI, Sec 4.1 — Campus Loitering",
                "location": "ICS Corridors",
                "description": "Student pending disciplinary hearing.",
                "isAnonymous": False
            }, headers=_admin_headers())
            case_id = c_res.json().get("id")

            res_flagged = await client.get(f"/api/v1/clearance/{test_student_id}", headers=_admin_headers())
            assert res_flagged.status_code == 200
            flagged_data = res_flagged.json()
            assert flagged_data["status"] == "FLAGGED"
            assert flagged_data["isCleared"] is False
            assert flagged_data["activeCasesCount"] >= 1

            res_clean = await client.get("/api/v1/clearance/99-00000", headers=_admin_headers())
            assert res_clean.status_code == 200
            clean_data = res_clean.json()
            assert clean_data["status"] == "ELIGIBLE"
            assert clean_data["isCleared"] is True
            assert clean_data["activeCasesCount"] == 0
    finally:
        if case_id:
            db.collection("disciplinary_cases").document(case_id).delete()

@pytest.mark.asyncio
async def test_analytics_summary():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/v1/analytics/summary", headers=_admin_headers())
        assert res.status_code == 200
        data = res.json()
        assert data["totalCases"] >= 0
        assert "ICS" in data["byInstitute"]
        assert "IBE" in data["byInstitute"]
        assert "ITE" in data["byInstitute"]
