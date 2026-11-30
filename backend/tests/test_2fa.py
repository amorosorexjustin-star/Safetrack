"""
SafeTrack - Two-Factor Authentication (2FA) Automated Test Suite
Verifies 2FA challenge initiation, rate-limiting, attempt decrementing, lockout,
resend cooldown, and authenticated session token issuance.
"""

import time
import sys
from pathlib import Path
import pytest
from httpx import AsyncClient, ASGITransport

backend_path = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(backend_path))

from app.main import app
from app.core.firebase import get_db
from app.services.two_factor_service import _hash_otp

@pytest.mark.asyncio
async def test_student_2fa_initiation_and_invalid_attempts():
    """Verifies student 2FA challenge initiation, attempt counting, and 403 lockout."""
    transport = ASGITransport(app=app)
    db = get_db()
    temp_token = None
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # Step 1: Initiate 2FA
            payload = {
                "studentNumber": "26-90001",
                "name": "Juan Test Dela Cruz",
                "institute": "ICS",
                "email": "juan.test@cdm.edu.ph",
                "require2fa": True
            }
            res = await client.post("/api/v1/session/student", json=payload)
            assert res.status_code == 200
            data = res.json()
            assert data["require2fa"] is True
            assert "tempToken" in data
            assert data["userIdentifier"] == "26-90001"
            temp_token = data["tempToken"]

            # Step 2: Attempt 1 with invalid OTP (should be 401 with 2 attempts remaining)
            bad_res1 = await client.post("/api/v1/session/verify-2fa", json={
                "tempToken": temp_token,
                "otp": "000000"
            })
            assert bad_res1.status_code == 401
            assert "2 attempt(s) remaining" in bad_res1.json()["detail"]

            # Step 3: Attempt 2 with invalid OTP (should be 401 with 1 attempt remaining)
            bad_res2 = await client.post("/api/v1/session/verify-2fa", json={
                "tempToken": temp_token,
                "otp": "111111"
            })
            assert bad_res2.status_code == 401
            assert "1 attempt(s) remaining" in bad_res2.json()["detail"]

            # Step 4: Attempt 3 with invalid OTP (should be 403 locked)
            bad_res3 = await client.post("/api/v1/session/verify-2fa", json={
                "tempToken": temp_token,
                "otp": "222222"
            })
            assert bad_res3.status_code == 403
            assert "Maximum attempts exceeded" in bad_res3.json()["detail"]
    finally:
        if temp_token:
            db.collection("two_factor_challenges").document(temp_token).delete()

@pytest.mark.asyncio
async def test_admin_2fa_password_gate_and_successful_verification():
    """Verifies that bad password fails before 2FA, and correct OTP issues full session token."""
    transport = ASGITransport(app=app)
    db = get_db()
    temp_token = None
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # Step 1: Bad password should fail immediately with 401
            bad_pass_res = await client.post("/api/v1/session/admin", json={
                "username": "safetrack.group6.osas.cdm@gmail.com",
                "password": "wrong_password_xyz",
                "require2fa": True
            })
            assert bad_pass_res.status_code == 401

            # Step 2: Good password initiates 2FA
            good_res = await client.post("/api/v1/session/admin", json={
                "username": "safetrack.group6.osas.cdm@gmail.com",
                "password": "Osas-cdm_12",
                "require2fa": True
            })
            assert good_res.status_code == 200
            data = good_res.json()
            assert data["require2fa"] is True
            temp_token = data["tempToken"]

            # Step 3: Read challenge from Firestore to obtain the actual salt and set a known OTP for test
            doc_ref = db.collection("two_factor_challenges").document(temp_token)
            challenge_doc = doc_ref.get().to_dict()
            assert challenge_doc is not None

            # Override hash with known OTP '888999'
            test_otp = "888999"
            doc_ref.update({"otp_hash": _hash_otp(test_otp, challenge_doc["salt"])})

            # Step 4: Verify with correct OTP
            verify_res = await client.post("/api/v1/session/verify-2fa", json={
                "tempToken": temp_token,
                "otp": test_otp
            })
            assert verify_res.status_code == 200
            session_data = verify_res.json()
            assert "token" in session_data
            assert "cdm_auth_" in session_data["token"]
            assert session_data["roleType"] == "admin"

            # Step 5: Attempt replay on consumed challenge (should be 404)
            replay_res = await client.post("/api/v1/session/verify-2fa", json={
                "tempToken": temp_token,
                "otp": test_otp
            })
            assert replay_res.status_code == 404
    finally:
        if temp_token:
            db.collection("two_factor_challenges").document(temp_token).delete()

@pytest.mark.asyncio
async def test_resend_2fa_cooldown():
    """Verifies that calling resend within 60s raises 429 Too Many Requests."""
    transport = ASGITransport(app=app)
    db = get_db()
    temp_token = None
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # Initiate challenge
            init_res = await client.post("/api/v1/session/student", json={
                "studentNumber": "26-90002",
                "require2fa": True
            })
            temp_token = init_res.json()["tempToken"]

            # Immediately call resend (should trigger 429)
            resend_res = await client.post("/api/v1/session/resend-2fa", json={
                "tempToken": temp_token
            })
            assert resend_res.status_code == 429
            assert "Please wait" in resend_res.json()["detail"]
    finally:
        if temp_token:
            db.collection("two_factor_challenges").document(temp_token).delete()
