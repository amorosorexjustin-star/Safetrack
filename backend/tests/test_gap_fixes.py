"""
SafeTrack - Verification Suite for Institute Codes, Chat Patch, Profile Sync,
User Directory, Forgot-Password Reset, and Single-Server Static Hosting.
"""

import hashlib
import sys
from pathlib import Path
from unittest.mock import patch
import pytest
from httpx import AsyncClient, ASGITransport

backend_path = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(backend_path))

from app.main import app
from app.core.auth import issue_session_token
from app.core.firebase import get_db
from app.repositories.case_repository import normalize_institute


@pytest.mark.asyncio
async def test_institute_normalization_and_analytics_keys():
    """Verifies ICS/IBE/ITE canonicalization and analytics summary institute breakdown."""
    assert normalize_institute("IBA") == "IBE"
    assert normalize_institute("IEd") == "ITE"
    assert normalize_institute("IE") == "ICS"
    assert normalize_institute("ICS") == "ICS"
    assert normalize_institute("IBE") == "IBE"
    assert normalize_institute("ITE") == "ITE"

    admin_headers = {
        "Authorization": f"Bearer {issue_session_token('safetrack.group6.osas.cdm@gmail.com', 'admin', 'OSAS Prefect of Discipline', 'safetrack.group6.osas.cdm@gmail.com')}"
    }
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/v1/analytics/summary", headers=admin_headers)
        assert res.status_code == 200
        data = res.json()
        by_inst = data.get("byInstitute", {})
        assert set(by_inst.keys()) >= {"ICS", "IBE", "ITE"}
        assert "IBA" not in by_inst
        assert "IEd" not in by_inst


@pytest.mark.asyncio
async def test_user_directory_profile_sync_and_forgot_password_reset():
    """Verifies admin-protected user directory, profile update persistence, and OTP password reset."""
    transport = ASGITransport(app=app)
    db = get_db()
    test_id = "26-99102"
    test_email = "gaptest.student@cdm.edu.ph"
    admin_headers = {
        "Authorization": f"Bearer {issue_session_token('safetrack.group6.osas.cdm@gmail.com', 'admin', 'OSAS Prefect of Discipline', 'safetrack.group6.osas.cdm@gmail.com')}"
    }
    student_headers = {
        "Authorization": f"Bearer {issue_session_token(test_id, 'student', 'Gap Test Student', test_email)}"
    }

    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Non-admin token must be rejected from listing or creating users
            res_forbidden = await client.get("/api/v1/session/users", headers=student_headers)
            assert res_forbidden.status_code == 403

            # 2. Admin can enroll a new test student with initial password
            res_create = await client.post("/api/v1/session/users", headers=admin_headers, json={
                "studentNumber": test_id,
                "studentName": "Gap Test Student",
                "email": test_email,
                "institute": "IBA",  # should normalize to IBE
                "roleType": "student",
                "password": "InitPass123"
            })
            assert res_create.status_code == 201
            created = res_create.json()
            assert created["institute"] == "IBE"
            assert "password" not in created
            assert created["hasPassword"] is True

            # 3. Admin can list users and find newly enrolled user (without leaked password)
            res_list = await client.get("/api/v1/session/users?role=student", headers=admin_headers)
            assert res_list.status_code == 200
            items = res_list.json()["items"]
            matched = [u for u in items if u.get("studentNumber") == test_id or u.get("id") == test_id]
            assert len(matched) == 1
            assert "password" not in matched[0]

            # 4. Update profile & persist to Firestore
            res_prof = await client.patch("/api/v1/session/profile", json={
                "identifier": test_id,
                "studentName": "Gap Test Updated Name",
                "institute": "ITE",
                "section": "BSED 2-A",
                "phone": "0917-555-0102"
            }, headers=student_headers)
            assert res_prof.status_code == 200
            prof = res_prof.json()
            assert prof["studentName"] == "Gap Test Updated Name"
            assert prof["institute"] == "ITE"
            assert prof["section"] == "BSED 2-A"
            assert "password" not in prof

            # 5. Forgot-password flow with mocked SMTP dispatch
            with patch("app.services.session_service.EmailService.send_2fa_otp", return_value=True):
                res_forgot = await client.post("/api/v1/session/forgot-password", json={
                    "identifier": test_id
                })
            assert res_forgot.status_code == 200
            forgot_data = res_forgot.json()
            temp_token = forgot_data["tempToken"]
            assert temp_token.startswith("pwd_reset_")

            # Inject deterministic test OTP into challenge document
            ch_ref = db.collection("two_factor_challenges").document(temp_token)
            ch_doc = ch_ref.get().to_dict()
            assert ch_doc is not None
            test_otp = "739204"
            ch_ref.update({
                "otp_hash": hashlib.sha256(f"{test_otp}:{ch_doc['salt']}".encode("utf-8")).hexdigest()
            })

            # 6. Complete password reset & verify new plain-text test password works for login
            res_reset = await client.post("/api/v1/session/reset-password", json={
                "tempToken": temp_token,
                "otp": test_otp,
                "newPassword": "ResetPass2026!"
            })
            assert res_reset.status_code == 200
            assert res_reset.json()["success"] is True

            res_old_login = await client.post("/api/v1/session/student", json={
                "studentNumber": test_id,
                "password": "InitPass123",
                "require2fa": False
            })
            assert res_old_login.status_code == 401

            res_new_login = await client.post("/api/v1/session/student", json={
                "studentNumber": test_id,
                "password": "ResetPass2026!",
                "require2fa": False
            })
            assert res_new_login.status_code == 200
            assert res_new_login.json()["studentNumber"] == test_id
    finally:
        db.collection("users").document(test_id).delete()


@pytest.mark.asyncio
async def test_chat_status_patch_and_attachment_message():
    """Verifies PATCH /chats/{id} status update and message attachment payload."""
    transport = ASGITransport(app=app)
    db = get_db()
    thread_id = "thread_CDM-TEST-CHAT-901"
    admin_headers = {
        "Authorization": f"Bearer {issue_session_token('safetrack.group6.osas.cdm@gmail.com', 'admin', 'OSAS Prefect of Discipline', 'safetrack.group6.osas.cdm@gmail.com')}"
    }

    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            res_create = await client.post("/api/v1/chats", json={
                "docket": "CDM-TEST-CHAT-901",
                "title": "Test Chat Sync Thread",
                "classification": "General Concern",
                "studentNumber": "26-99102",
                "studentName": "Test Student",
                "institute": "ICS"
            }, headers=admin_headers)
            assert res_create.status_code in (200, 201)

            res_patch = await client.patch(f"/api/v1/chats/{thread_id}", json={
                "status": "Action Required"
            }, headers=admin_headers)
            assert res_patch.status_code == 200
            assert res_patch.json()["status"] == "Action Required"

            res_msg = await client.post(f"/api/v1/chats/{thread_id}/messages", json={
                "sender": "student",
                "senderName": "Test Student",
                "role": "Student",
                "type": "photo",
                "text": "Attaching evidence screenshot.",
                "attachment": {
                    "type": "image",
                    "name": "proof.png",
                    "url": "/uploads/test-proof.png"
                }
            }, headers=admin_headers)
            assert res_msg.status_code in (200, 201)
            msg = res_msg.json()
            assert msg["attachment"]["name"] == "proof.png"
    finally:
        for tid in ("thread_CDM_TEST_CHAT_901", thread_id):
            msgs_ref = db.collection("chat_threads").document(tid).collection("messages")
            for m in msgs_ref.stream():
                m.reference.delete()
            db.collection("chat_threads").document(tid).delete()


@pytest.mark.asyncio
async def test_single_server_static_hosting_and_secret_protection():
    """Verifies HTML routes work for browsers, JSON stays on /, and .json/.env secrets are blocked."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # API root without Accept: text/html keeps returning JSON
        res_api = await client.get("/")
        assert res_api.status_code == 200
        assert "Welcome to SafeTrack API" in res_api.json()["message"]

        # Browser root serves index.html
        res_html = await client.get("/", headers={"Accept": "text/html"})
        assert res_html.status_code == 200
        assert "SafeTrack" in res_html.text

        # Dedicated pages resolve
        res_dash = await client.get("/dashboard.html")
        assert res_dash.status_code == 200
        assert "dashboardv3.css" in res_dash.text

        res_verify = await client.get("/verify.html")
        assert res_verify.status_code == 200
        assert "SafeTrack Credential Verifier" in res_verify.text

        # Self-contained upgraded_ui entry & assets resolve
        for ui_path in [
            "/upgraded_ui/",
            "/upgraded_ui/index.html",
            "/upgraded_ui/dashboard_v3.html",
            "/upgraded_ui/verify.html",
            "/upgraded_ui/login.css",
            "/upgraded_ui/sw.js",
        ]:
            res_ui = await client.get(ui_path)
            assert res_ui.status_code == 200, f"Expected 200 for {ui_path}, got {res_ui.status_code}"

        # Secrets MUST be inaccessible
        for forbidden_path in ["/serviceAccountKey.json", "/.env", "/backend/app/main.py"]:
            res_secret = await client.get(forbidden_path)
            assert res_secret.status_code == 404
