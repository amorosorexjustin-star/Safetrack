"""
SafeTrack - Google Login Verification & Role-Based OTP Tests
"""

import sys
from pathlib import Path
from unittest.mock import patch
import pytest
from httpx import AsyncClient, ASGITransport

backend_path = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(backend_path))

from app.main import app


@pytest.mark.asyncio
async def test_google_auth_config_endpoint():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.get("/api/v1/session/google/config")
        assert res.status_code == 200
        body = res.json()
        assert "enabled" in body
        assert "mode" in body


@pytest.mark.asyncio
async def test_google_login_rejects_unregistered_account():
    transport = ASGITransport(app=app)
    with patch("app.routers.session.get_db", return_value=object()), \
         patch("app.services.session_service.SessionService.verify_google_id_token", return_value={"email": "unregistered.user@gmail.com", "name": "Unknown", "sub": "u1"}), \
         patch("app.repositories.user_repository.UserRepository.get_by_identifier", return_value=None):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            res = await client.post("/api/v1/session/google", json={"id_token": "fake.valid.token", "provider": "firebase"})
            assert res.status_code == 404
            assert res.json()["detail"] == "This Google account doesn't exist in our system. Please use a registered account."


@pytest.mark.asyncio
async def test_google_login_registered_student_initiates_otp():
    transport = ASGITransport(app=app)
    student_doc = {
        "id": "24-30190",
        "student_number": "24-30190",
        "student_name": "Zero Activity Student",
        "email": "student.zero@gmail.com",
        "institute": "ICS",
        "role_type": "student",
    }
    mock_otp_resp = {
        "require2fa": True,
        "tempToken": "tmp_2fa_student_google",
        "maskedEmail": "s***a@gmail.com",
        "userIdentifier": "24-30190",
        "role": "Student Portal",
        "roleType": "student",
        "expiresInSeconds": 300,
        "message": "A 6-digit verification code has been dispatched."
    }
    with patch("app.routers.session.get_db", return_value=object()), \
         patch("app.services.session_service.SessionService.verify_google_id_token", return_value={"email": "student.zero@gmail.com", "name": "Zero Activity Student", "sub": "s1"}), \
         patch("app.repositories.user_repository.UserRepository.get_by_identifier", return_value=student_doc), \
         patch("app.services.two_factor_service.TwoFactorService.initiate_student_2fa", return_value=mock_otp_resp) as init_student:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            res = await client.post("/api/v1/session/google", json={"id_token": "fake.valid.token", "provider": "firebase"})
            assert res.status_code == 200
            body = res.json()
            assert body["require2fa"] is True
            assert body["roleType"] == "student"
            init_student.assert_called_once()


@pytest.mark.asyncio
async def test_google_login_registered_admin_initiates_admin_otp():
    transport = ASGITransport(app=app)
    admin_doc = {
        "id": "osas_admin@cdm.edu.ph",
        "student_number": "osas_admin@cdm.edu.ph",
        "student_name": "OSAS Prefect",
        "email": "osas_admin@cdm.edu.ph",
        "role_type": "admin",
        "role": "OSAS Prefect",
    }
    mock_otp_resp = {
        "require2fa": True,
        "tempToken": "tmp_2fa_admin_google",
        "maskedEmail": "o***n@cdm.edu.ph",
        "userIdentifier": "osas_admin@cdm.edu.ph",
        "role": "OSAS Prefect",
        "roleType": "admin",
        "expiresInSeconds": 300,
        "message": "A 6-digit verification code has been dispatched."
    }
    with patch("app.routers.session.get_db", return_value=object()), \
         patch("app.services.session_service.SessionService.verify_google_id_token", return_value={"email": "osas_admin@cdm.edu.ph", "name": "OSAS Prefect", "sub": "a1"}), \
         patch("app.repositories.user_repository.UserRepository.get_by_identifier", return_value=admin_doc), \
         patch("app.services.two_factor_service.TwoFactorService.initiate_admin_2fa", return_value=mock_otp_resp) as init_admin:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            res = await client.post("/api/v1/session/google", json={"id_token": "fake.valid.token", "provider": "firebase"})
            assert res.status_code == 200
            body = res.json()
            assert body["require2fa"] is True
            assert body["roleType"] == "admin"
            init_admin.assert_called_once()


@pytest.mark.asyncio
async def test_google_email_fallback_rejects_unregistered_and_initiates_otp_for_registered():
    transport = ASGITransport(app=app)
    with patch("app.routers.session.get_db", return_value=object()), \
         patch("app.repositories.user_repository.UserRepository.get_by_identifier", return_value=None):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            res = await client.post("/api/v1/session/google-email", json={"email": "missing@gmail.com"})
            assert res.status_code == 404
            assert res.json()["detail"] == "This Google account doesn't exist in our system. Please use a registered account."

    student_doc = {
        "id": "24-30190",
        "student_number": "24-30190",
        "student_name": "Student One",
        "email": "student.one@gmail.com",
        "institute": "ICS",
        "role_type": "student",
    }
    mock_otp_resp = {
        "require2fa": True,
        "tempToken": "tmp_2fa_email_fallback",
        "maskedEmail": "s***e@gmail.com",
        "userIdentifier": "24-30190",
        "role": "Student Portal",
        "roleType": "student",
        "expiresInSeconds": 300,
        "message": "A 6-digit verification code has been dispatched."
    }
    with patch("app.routers.session.get_db", return_value=object()), \
         patch("app.repositories.user_repository.UserRepository.get_by_identifier", return_value=student_doc), \
         patch("app.services.two_factor_service.TwoFactorService.initiate_student_2fa", return_value=mock_otp_resp):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            res = await client.post("/api/v1/session/google-email", json={"email": "student.one@gmail.com"})
            assert res.status_code == 200
            assert res.json()["require2fa"] is True
