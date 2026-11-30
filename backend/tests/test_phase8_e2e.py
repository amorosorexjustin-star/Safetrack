"""
SafeTrack - Phase 8 End-to-End System Integration Tests
Validates complete user journeys across authentication, disciplinary investigation,
clearance evaluation, and executive monitoring.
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
async def test_e2e_student_journey():
    """
    Simulates Student User Story:
    1. Student authenticates via Portal
    2. Student views the 57 Student Handbook Offenses
    3. Student checks their own Disciplinary Clearance
    4. Student requests rapid emergency assistance (Quick Help SOS)
    """
    transport = ASGITransport(app=app)
    db = get_db()
    test_id = "26-90081"
    ticket_id = None
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # Step 1: Register & Login
            auth_res = await client.post("/api/v1/session/register/student", json={
                "studentNumber": test_id,
                "studentName": "Phase8 Student E2E",
                "email": "phase8.e2e@cdm.edu.ph",
                "password": "TestPassword123!",
                "institute": "ICS",
                "require2fa": False
            })
            assert auth_res.status_code == 201
            student = auth_res.json()
            assert student["studentNumber"] == test_id
            stu_headers = {"Authorization": f"Bearer {student['token']}"}

            # Step 2: Browse handbook
            handbook_res = await client.get("/api/v1/handbook/offenses")
            assert handbook_res.status_code == 200
            assert handbook_res.json()["total"] == 57

            # Step 3: Check Good Moral Clearance
            clearance_res = await client.get(f"/api/v1/clearance/{student['studentNumber']}", headers=stu_headers)
            assert clearance_res.status_code == 200
            clearance_data = clearance_res.json()
            assert "status" in clearance_data

            # Step 4: Rapid Assistance SOS
            sos_res = await client.post("/api/v1/quick-help", json={
                "category": "Immediate Assistance",
                "urgency": "Urgent",
                "location": "ICS Lab 2",
                "description": "Assistance needed regarding locked laboratory room.",
                "studentNumber": student["studentNumber"],
                "studentName": student["studentName"],
                "institute": "ICS",
                "isAnonymous": False
            }, headers=stu_headers)
            assert sos_res.status_code == 201
            ticket_id = sos_res.json()["id"]
            assert "QHB-" in ticket_id
    finally:
        db.collection("users").document(test_id).delete()
        if ticket_id:
            db.collection("quick_help_tickets").document(ticket_id).delete()

@pytest.mark.asyncio
async def test_e2e_admin_prefect_journey():
    """
    Simulates OSAS Prefect Administrator User Story:
    1. Prefect logs into OSAS Desk
    2. Inspects real-time Executive Dashboard KPIs
    3. Dockets a formal Disciplinary Case
    4. Schedules a Disciplinary Hearing Consultation
    5. Reviews system Audit Logs and exports CSV
    """
    transport = ASGITransport(app=app)
    db = get_db()
    case_id = None
    appt_id = None
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # Step 1: Admin Login
            login_res = await client.post("/api/v1/session/admin", json={
                "username": "safetrack.group6.osas.cdm@gmail.com",
                "password": "Osas-cdm_12",
                "require2fa": False
            })
            assert login_res.status_code == 200
            assert login_res.json()["roleType"] == "admin"
            admin_headers = {"Authorization": f"Bearer {login_res.json()['token']}"}

            # Step 2: Executive Analytics
            analytics_res = await client.get("/api/v1/analytics/summary", headers=admin_headers)
            assert analytics_res.status_code == 200
            kpis = analytics_res.json()
            assert kpis["totalCases"] >= 0
            assert "ICS" in kpis["byInstitute"]

            # Step 3: Docket Disciplinary Case
            case_res = await client.post("/api/v1/cases", json={
                "studentNumber": "23-09431",
                "studentName": "Katrina Mae Dela Cruz",
                "institute": "ITE",
                "classification": "Article VI, Sec 4.5 — Campus Disturbance & Noise Commotion",
                "location": "Auditorium Main Lobby",
                "description": "Unauthorized demonstration during college convocation.",
                "isAnonymous": False
            }, headers=admin_headers)
            assert case_res.status_code == 201
            case_id = case_res.json()["id"]
            assert "CDM-" in case_id

            # Step 4: Schedule Hearing
            appt_res = await client.post("/api/v1/appointments/schedule", json={
                "office": "OSAS Prefect Desk",
                "category": "Disciplinary Conciliation & Appeal",
                "date": "2026-11-28",
                "slot": "09:00 AM - 09:45 AM",
                "studentNumber": "23-09431",
                "studentName": "Katrina Mae Dela Cruz",
                "type": "Face-to-Face",
                "notes": f"Conciliation hearing for docket {case_id}"
            }, headers=admin_headers)
            assert appt_res.status_code in (201, 409)
            if appt_res.status_code == 201:
                appt_id = appt_res.json().get("id")

            # Step 5: Audit Log Review & CSV Export
            logs_res = await client.get("/api/v1/logs?limit=10", headers=admin_headers)
            assert logs_res.status_code == 200

            csv_res = await client.get("/api/v1/logs/export", headers=admin_headers)
            assert csv_res.status_code == 200
            assert "text/csv" in csv_res.headers["content-type"]
    finally:
        if case_id:
            db.collection("disciplinary_cases").document(case_id).delete()
        if appt_id:
            db.collection("appointments").document(appt_id).delete()
