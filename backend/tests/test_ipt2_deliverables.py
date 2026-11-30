"""
SafeTrack - IPT2 Final Project Deliverables Validation Test Suite
Validates:
1. Full CRUD Demonstration with DELETE operation on Cases & Appointments.
2. HTTP 401 Unauthorized responses on protected endpoints without Bearer token.
3. HTTP 403 Forbidden responses when student token attempts admin action.
4. Successful authorized operations using valid Admin Bearer token.
"""

import time
import pytest
from httpx import AsyncClient, ASGITransport
from app.main import app
from app.core.auth import issue_session_token

def _admin_headers():
    token = issue_session_token(
        "safetrack.group6.osas.cdm@gmail.com",
        "admin",
        "OSAS Prefect of Discipline",
        "safetrack.group6.osas.cdm@gmail.com",
    )
    return {"Authorization": f"Bearer {token}"}

def _student_headers(student_number="24-09075"):
    token = issue_session_token(student_number, "student", "Test Student", f"{student_number}@gmail.com")
    return {"Authorization": f"Bearer {token}"}

@pytest.mark.asyncio
async def test_bearer_auth_401_and_403_enforcement():
    """Validates HTTP 401 Unauthorized when missing/unsigned token, and 403 when signed student token is used."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        # 1. Attempt to delete case without Authorization header -> Expect 401
        res_no_token = await ac.delete("/api/v1/cases/CDM-2026-001")
        assert res_no_token.status_code == 401
        assert "Missing" in res_no_token.json().get("detail", "")

        # 2. Attempt to delete case with unsigned/malformed token -> Expect 401
        headers_invalid = {"Authorization": "Bearer cdm_auth_student_test_1234"}
        res_invalid = await ac.delete("/api/v1/cases/CDM-2026-001", headers=headers_invalid)
        assert res_invalid.status_code == 401
        assert "Invalid" in res_invalid.json().get("detail", "")

        # 3. Attempt with valid signed student token -> Expect 403 Forbidden
        res_student = await ac.delete("/api/v1/cases/CDM-2026-001", headers=_student_headers())
        assert res_student.status_code == 403
        assert "Forbidden" in res_student.json().get("detail", "")

@pytest.mark.asyncio
async def test_full_crud_lifecycle_with_delete():
    """
    Validates complete CRUD cycle for Disciplinary Cases:
    1. CREATE: POST /api/v1/cases
    2. READ:   GET  /api/v1/cases/{id}
    3. UPDATE: PATCH /api/v1/cases/{id}
    4. DELETE: DELETE /api/v1/cases/{id} (Authorized)
    """
    ts = int(time.time() * 1000)
    student_num = f"2024-CRUD-{ts % 10000:04d}"
    admin_headers = _admin_headers()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        # 1. CREATE (POST)
        post_payload = {
            "studentNumber": student_num,
            "studentName": "CRUD Test Student",
            "institute": "ICS",
            "classification": "Temporary Test Docket",
            "location": "Testing Grounds",
            "description": "Case created specifically to test full CRUD and deletion.",
            "isAnonymous": False
        }
        create_res = await ac.post("/api/v1/cases", json=post_payload, headers=admin_headers)
        assert create_res.status_code == 201
        case_id = create_res.json()["id"]

        # 2. READ (GET)
        read_res = await ac.get(f"/api/v1/cases/{case_id}", headers=admin_headers)
        assert read_res.status_code == 200
        assert read_res.json()["id"] == case_id

        # 3. UPDATE (PATCH)
        patch_res = await ac.patch(f"/api/v1/cases/{case_id}", json={"status": "Investigation"}, headers=admin_headers)
        assert patch_res.status_code == 200
        assert patch_res.json()["status"] == "Investigation"

        # 4. DELETE (DELETE with Admin Bearer Token)
        del_res = await ac.delete(f"/api/v1/cases/{case_id}", headers=admin_headers)
        assert del_res.status_code == 200
        del_data = del_res.json()
        assert del_data["success"] is True
        assert del_data["deleted_id"] == case_id

        # Verify case is truly gone (GET returns 404)
        get_again = await ac.get(f"/api/v1/cases/{case_id}", headers=admin_headers)
        assert get_again.status_code == 404

@pytest.mark.asyncio
async def test_appointment_delete_cancellation():
    """Validates DELETE /api/v1/appointments/{id} cancels and frees the booking slot."""
    ts = int(time.time() * 1000)
    student_num = f"2024-APPTDEL-{ts % 10000:04d}"
    test_date = f"2026-12-{(ts % 20 + 1):02d}"
    stu_headers = _student_headers(student_num)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        # Schedule appointment
        sched_res = await ac.post("/api/v1/appointments", json={
            "office": "Office of the Prefect of Discipline",
            "date": test_date,
            "slot": "10:00 AM - 11:00 AM",
            "studentNumber": student_num,
            "studentName": "Cancel Test Student",
            "notes": "Testing cancellation"
        }, headers=stu_headers)
        assert sched_res.status_code == 201
        appt_id = sched_res.json()["id"]

        # DELETE appointment
        del_res = await ac.delete(f"/api/v1/appointments/{appt_id}", headers=stu_headers)
        assert del_res.status_code == 200
        assert del_res.json()["success"] is True

        # Verify appointment is gone (GET returns 404)
        get_res = await ac.get(f"/api/v1/appointments/{appt_id}", headers=stu_headers)
        assert get_res.status_code == 404
