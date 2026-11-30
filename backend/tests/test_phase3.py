"""
SafeTrack - Phase 3 Automated Endpoint Tests
Tests:
- Student login / auto-enrollment
- Admin login with valid and invalid credentials
- Handbook list and single offense lookup
- Auto-ID sequential counters
"""

import sys
from pathlib import Path
import pytest
from httpx import AsyncClient, ASGITransport

backend_path = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(backend_path))

from app.main import app
from app.core.firebase import get_db

@pytest.mark.asyncio
async def test_student_login():
    transport = ASGITransport(app=app)
    db = get_db()
    test_id = "26-90031"
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            payload = {
                "studentNumber": test_id,
                "studentName": "Phase3 Test Student",
                "email": "phase3.student@cdm.edu.ph",
                "password": "TestPassword123!",
                "institute": "ICS",
                "require2fa": False
            }
            res = await client.post("/api/v1/session/register/student", json=payload)
            assert res.status_code == 201
            data = res.json()
            assert data["studentNumber"] == test_id
            assert data["roleType"] == "student"
            assert "cdm_auth_" in data["token"]
    finally:
        db.collection("users").document(test_id).delete()

@pytest.mark.asyncio
async def test_admin_login_success():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        payload = {
            "username": "safetrack.group6.osas.cdm@gmail.com",
            "password": "Osas-cdm_12",
            "require2fa": False
        }
        res = await client.post("/api/v1/session/admin", json=payload)
        assert res.status_code == 200
        data = res.json()
        assert data["roleType"] == "admin"
        assert "Prefect" in data["role"]
        assert "OSAS" in data["studentName"]

@pytest.mark.asyncio
async def test_admin_login_invalid_password():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        payload = {
            "username": "safetrack.group6.osas.cdm@gmail.com",
            "password": "wrong_password_123"
        }
        res = await client.post("/api/v1/session/admin", json=payload)
        assert res.status_code == 401

@pytest.mark.asyncio
async def test_handbook_offenses_list():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/v1/handbook/offenses")
        assert res.status_code == 200
        data = res.json()
        assert data["total"] == 57
        assert len(data["items"]) == 57

@pytest.mark.asyncio
async def test_handbook_single_offense():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/v1/handbook/offenses/56")
        assert res.status_code == 200
        data = res.json()
        assert data["num"] == 56
        assert "AI" in data["offense"] or "Artificial Intelligence" in data["offense"]

@pytest.mark.asyncio
async def test_counters_status():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/v1/counters/status")
        assert res.status_code == 200
        data = res.json()
        assert "CDM-" in data["sample_next_case_id"]
        assert "APT-" in data["sample_next_appointment_id"]
