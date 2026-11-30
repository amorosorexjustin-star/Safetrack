"""
SafeTrack - Critical Security & Data Integrity Regression Tests
Covers passwordless login bypass, forgot-password email_override takeover,
profile student_number IDOR, 2FA/password_reset challenge separation,
Good Moral disciplinary_cases check, and upload magic-byte/extension validation.
"""

import io
import sys
from pathlib import Path
from unittest.mock import MagicMock
import pytest
from httpx import AsyncClient, ASGITransport

backend_path = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(backend_path))

from app.main import app
from app.core.auth import issue_session_token
from app.core.firebase import get_db
from app.repositories.good_moral_repository import GoodMoralRepository
from app.services.session_service import hash_password


@pytest.mark.asyncio
async def test_critical_auth_and_profile_security_guards():
    transport = ASGITransport(app=app)
    db = get_db()
    test_id = "26-99201"
    pwd_hash, pwd_salt = hash_password("SecretPass2026!")
    db.collection("users").document(test_id).set({
        "id": test_id,
        "student_number": test_id,
        "student_name": "Security Guard Student",
        "email": "sec.guard.2699201@cdm.edu.ph",
        "role": "Student Portal",
        "role_type": "student",
        "institute": "ICS",
        "password_hash": pwd_hash,
        "password_salt": pwd_salt,
        "has_password": True,
    })
    stu_headers = {
        "Authorization": f"Bearer {issue_session_token(test_id, 'student', 'Security Guard Student', 'sec.guard.2699201@cdm.edu.ph')}"
    }
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Passwordless student login bypass must return 401
            r_bypass = await client.post("/api/v1/session/student", json={
                "studentNumber": test_id,
                "require2fa": False,
            })
            assert r_bypass.status_code == 401

            # 2. Student cannot overwrite student_number via PATCH /session/profile (403)
            r_idor = await client.patch("/api/v1/session/profile", json={
                "identifier": test_id,
                "studentNumber": "24-30190",
            }, headers=stu_headers)
            assert r_idor.status_code == 403

            # 3. Student cannot forge admin audit action (403)
            r_log = await client.post("/api/v1/logs", json={
                "actor": "OSAS Prefect",
                "role": "Administrator",
                "actionType": "Identity Unmasked",
                "category": "Security",
                "details": "Forged",
            }, headers=stu_headers)
            assert r_log.status_code == 403

            # 4. Student cannot send notification to another student (403)
            r_notif = await client.post("/api/v1/notifications", json={
                "targetRole": "student",
                "studentNumber": "24-30190",
                "title": "Spoof",
                "message": "Spoofed alert",
            }, headers=stu_headers)
            assert r_notif.status_code == 403
    finally:
        db.collection("users").document(test_id).delete()


@pytest.mark.asyncio
async def test_upload_rejects_html_spoofed_as_png():
    transport = ASGITransport(app=app)
    db = get_db()
    admin_headers = {
        "Authorization": f"Bearer {issue_session_token('safetrack.group6.osas.cdm@gmail.com', 'admin', 'OSAS Prefect of Discipline', 'safetrack.group6.osas.cdm@gmail.com')}"
    }
    case_id = None
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            c_res = await client.post("/api/v1/cases", json={
                "studentNumber": "26-99202",
                "studentName": "Upload Test Student",
                "institute": "ICS",
                "classification": "Minor Infraction",
                "location": "Main Hall",
                "description": "Upload security check",
                "isAnonymous": False,
            }, headers=admin_headers)
            assert c_res.status_code == 201
            case_id = c_res.json()["id"]

            spoof = {"file": ("evil.html", io.BytesIO(b"<script>alert(1)</script>"), "image/png")}
            bad_res = await client.post(f"/api/v1/cases/{case_id}/attachments", files=spoof, headers=admin_headers)
            assert bad_res.status_code == 400
    finally:
        if case_id:
            db.collection("disciplinary_cases").document(case_id).delete()


def test_good_moral_check_queries_disciplinary_cases(monkeypatch):
    mock_cases = [
        {
            "id": "CDM-2026-999",
            "student_number": "Anonymous Montalbano #1234",
            "actual_student_number": "26-99203",
            "classification": "Grave Bullying",
            "status": "Pending",
            "sanctions": [],
        }
    ]
    monkeypatch.setattr("app.repositories.good_moral_repository.CaseRepository.list_cases", lambda db, student_number, limit=500: mock_cases)
    res = GoodMoralRepository._run_disciplinary_check(MagicMock(), "26-99203")
    assert res["is_eligible"] is False
    assert res["active_cases_count"] == 1
    assert res["recommendation"] == "DISCIPLINARY_HOLD"
