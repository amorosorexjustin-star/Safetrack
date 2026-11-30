"""
SafeTrack - Password Change & Persistent Credential Verification Test Suite
Verifies student and admin password change endpoints, Firestore document updates,
rejection of invalid current passwords or short passwords, and authentication
enforcement against newly updated salted password hashes.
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
from app.services.session_service import hash_password, verify_password


@pytest.mark.asyncio
async def test_student_change_password_and_auth_flow():
    """Tests student password change, database persistence, and login enforcement."""
    transport = ASGITransport(app=app)
    db = get_db()
    student_num = "26-90011"
    pwd_hash, pwd_salt = hash_password("123456")
    db.collection("users").document(student_num).set({
        "id": student_num,
        "student_number": student_num,
        "student_name": "Temp Password Test Student",
        "email": "temp.student.pwd@gmail.com",
        "role": "Student Portal",
        "role_type": "student",
        "institute": "ICS",
        "password_hash": pwd_hash,
        "password_salt": pwd_salt,
        "has_password": True,
    })
    stu_headers = {
        "Authorization": f"Bearer {issue_session_token(student_num, 'student', 'Temp Password Test Student', 'temp.student.pwd@gmail.com')}"
    }

    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Attempt with wrong current password should fail (400)
            res_bad_curr = await client.post("/api/v1/session/change-password", json={
                "identifier": student_num,
                "currentPassword": "wrong_current_pwd",
                "newPassword": "NewPassword2026!"
            }, headers=stu_headers)
            assert res_bad_curr.status_code == 400
            assert "Current password or PIN is incorrect" in res_bad_curr.json()["detail"]

            # 2. Attempt with password shorter than 6 characters should fail Pydantic validation (422)
            res_short = await client.post("/api/v1/session/change-password", json={
                "identifier": student_num,
                "currentPassword": "123456",
                "newPassword": "abc"
            }, headers=stu_headers)
            assert res_short.status_code == 422

            # 3. Successful password change using initial PIN '123456'
            new_pass = "ValidNewStudentPass2026!"
            res_ok = await client.post("/api/v1/session/change-password", json={
                "identifier": student_num,
                "currentPassword": "123456",
                "newPassword": new_pass
            }, headers=stu_headers)
            assert res_ok.status_code == 200
            data = res_ok.json()
            assert data["success"] is True

            # 4. Verify Firestore document stores salted hash and zero plaintext password
            doc_snap = db.collection("users").document(student_num).get()
            assert doc_snap.exists
            user_data = doc_snap.to_dict()
            assert "password" not in user_data
            assert verify_password(new_pass, user_data["password_salt"], user_data["password_hash"]) is True

            # 5. Student login with old/wrong password must fail (401)
            res_login_bad = await client.post("/api/v1/session/student", json={
                "studentNumber": student_num,
                "password": "wrong_password_xyz",
                "require2fa": False
            })
            assert res_login_bad.status_code == 401

            # 6. Student login with new password must succeed (200)
            res_login_good = await client.post("/api/v1/session/student", json={
                "studentNumber": student_num,
                "password": new_pass,
                "require2fa": False
            })
            assert res_login_good.status_code == 200
            session_data = res_login_good.json()
            assert session_data["roleType"] == "student"
            assert session_data["studentNumber"] == student_num
    finally:
        db.collection("users").document(student_num).delete()


@pytest.mark.asyncio
async def test_admin_change_password_and_auth_flow():
    """Tests admin password change, database persistence, and login enforcement."""
    transport = ASGITransport(app=app)
    db = get_db()
    admin_id = "temp.admin.pwdtest@gmail.com"
    init_admin_pass = "TempAdminPass12!"
    pwd_hash, pwd_salt = hash_password(init_admin_pass)
    db.collection("users").document(admin_id).set({
        "id": admin_id,
        "student_number": admin_id,
        "student_name": "Temp Test Admin",
        "email": admin_id,
        "role": "Prefect Desk (Admin)",
        "role_type": "admin",
        "institute": "OSAS",
        "password_hash": pwd_hash,
        "password_salt": pwd_salt,
        "has_password": True,
    })
    admin_headers = {
        "Authorization": f"Bearer {issue_session_token(admin_id, 'admin', 'Temp Test Admin', admin_id)}"
    }

    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Attempt with incorrect current password
            res_bad = await client.post("/api/v1/session/change-password", json={
                "identifier": admin_id,
                "currentPassword": "wrong_admin_pass",
                "newPassword": "BrandNewAdminPass2026!"
            }, headers=admin_headers)
            assert res_bad.status_code == 400

            # 2. Change password from init_admin_pass
            new_admin_pass = "BrandNewAdminPass2026!"
            res_ok = await client.post("/api/v1/session/change-password", json={
                "identifier": admin_id,
                "currentPassword": init_admin_pass,
                "newPassword": new_admin_pass
            }, headers=admin_headers)
            assert res_ok.status_code == 200
            assert res_ok.json()["success"] is True

            # 3. Verify Firestore document stores salted hash and zero plaintext password
            doc_snap = db.collection("users").document(admin_id).get()
            assert doc_snap.exists
            doc_data = doc_snap.to_dict()
            assert "password" not in doc_data
            assert verify_password(new_admin_pass, doc_data["password_salt"], doc_data["password_hash"]) is True

            # 4. Login with old password must fail (401)
            res_old_login = await client.post("/api/v1/session/admin", json={
                "username": admin_id,
                "password": init_admin_pass,
                "require2fa": False
            })
            assert res_old_login.status_code == 401

            # 5. Login with new password must succeed (200)
            res_new_login = await client.post("/api/v1/session/admin", json={
                "username": admin_id,
                "password": new_admin_pass,
                "require2fa": False
            })
            assert res_new_login.status_code == 200
            assert res_new_login.json()["roleType"] == "admin"
    finally:
        db.collection("users").document(admin_id).delete()
