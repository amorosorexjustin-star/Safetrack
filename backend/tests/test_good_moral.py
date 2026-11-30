"""
SafeTrack - Good Moral Certificate Request and Printing Integration Tests
Verifies student submission, active request throttling (409), student tracking,
admin disciplinary audit, status workflow, official printing, and public verification.
"""

import pytest
import time
from fastapi.testclient import TestClient
from app.main import app
from app.core.auth import issue_session_token
from app.core.firebase import get_db

client = TestClient(app)

@pytest.fixture(scope="module")
def unique_student_id():
    """Generates a unique student ID per test run to prevent collision with historical records."""
    suffix = int(time.time()) % 100000
    return f"2026-{suffix:05d}"

def test_good_moral_complete_lifecycle(unique_student_id):
    db = get_db()
    student_headers = {
        "Authorization": f"Bearer {issue_session_token(unique_student_id, 'student', 'Erwin Santos', f'erwin.{unique_student_id}@cdm.edu.ph')}"
    }
    admin_headers = {
        "Authorization": f"Bearer {issue_session_token('safetrack.group6.osas.cdm@gmail.com', 'admin', 'OSAS Prefect of Discipline', 'safetrack.group6.osas.cdm@gmail.com')}"
    }
    request_id = None
    try:
        # 1. Student submits a new Good Moral request
        submit_payload = {
            "studentId": unique_student_id,
            "studentName": "Erwin Santos",
            "program": "BSIT",
            "yearLevel": "4th Year",
            "purpose": "Employment / On-the-Job Training",
            "contactEmail": f"erwin.{unique_student_id}@cdm.edu.ph",
            "contactPhone": "09171234567",
            "urgent": False
        }

        resp = client.post("/api/v1/good-moral/requests", json=submit_payload, headers=student_headers)
        assert resp.status_code == 201, resp.text
        data = resp.json()
        request_id = data.get("requestId") or data.get("request_id")
        assert request_id is not None
        assert request_id.startswith("GMC-")
        assert (data.get("studentId") or data.get("student_id")) == unique_student_id
        assert data["status"] == "Pending"
        assert data.get("certificateMetadata") is None
        disc_eval = data.get("disciplinaryEvaluation") or data.get("disciplinary_evaluation")
        assert disc_eval is not None
        assert disc_eval.get("isEligible") is True or disc_eval.get("is_eligible") is True

        # 2. Student attempts duplicate submission while active -> Expect HTTP 409 Conflict
        dup_resp = client.post("/api/v1/good-moral/requests", json=submit_payload, headers=student_headers)
        assert dup_resp.status_code == 409
        assert "already has an active Good Moral request" in dup_resp.json()["detail"]

        # 3. Student views own submissions
        my_requests_resp = client.get(f"/api/v1/good-moral/requests/student/{unique_student_id}", headers=student_headers)
        assert my_requests_resp.status_code == 200
        my_requests = my_requests_resp.json()
        assert len(my_requests) >= 1
        assert any((r.get("requestId") or r.get("request_id")) == request_id for r in my_requests)

        # 4. Student tracks request status (Student-safe view)
        track_resp = client.get(f"/api/v1/good-moral/requests/{request_id}/track", headers=student_headers)
        assert track_resp.status_code == 200
        track_data = track_resp.json()
        assert (track_data.get("requestId") or track_data.get("request_id")) == request_id
        assert track_data["status"] == "Pending"
        is_ready = track_data["readyForPickup"] if "readyForPickup" in track_data else track_data["ready_for_pickup"]
        assert is_ready is False
        assert "certificateMetadata" not in track_data
        assert "certificate_metadata" not in track_data

        # 4b. Student CANNOT access admin Good Moral queue (403 Forbidden)
        forbidden_resp = client.get("/api/v1/good-moral/requests?status=Pending", headers=student_headers)
        assert forbidden_resp.status_code == 403

        # 5. Admin lists requests and filters by status
        admin_list_resp = client.get("/api/v1/good-moral/requests?status=Pending", headers=admin_headers)
        assert admin_list_resp.status_code == 200
        admin_list = admin_list_resp.json()
        assert any((r.get("requestId") or r.get("request_id")) == request_id for r in admin_list)

        # 6. Admin audits student's disciplinary record
        audit_resp = client.get(f"/api/v1/good-moral/requests/{request_id}/audit", headers=admin_headers)
        assert audit_resp.status_code == 200
        audit_data = audit_resp.json()
        assert (audit_data.get("studentId") or audit_data.get("student_id")) == unique_student_id
        assert (audit_data.get("isEligible") or audit_data.get("is_eligible")) is True
        assert audit_data["recommendation"] == "CLEAR_FOR_ISSUANCE"

        # 7. Admin updates status to "Approved"
        patch_resp = client.patch(f"/api/v1/good-moral/requests/{request_id}/status", json={
            "status": "Approved",
            "remarks": "Disciplinary audit cleared. Approved by Prefect.",
            "reviewedBy": "OSAS Prefect of Discipline"
        }, headers=admin_headers)
        assert patch_resp.status_code == 200
        patch_data = patch_resp.json()
        assert patch_data["status"] == "Approved"
        review_details = patch_data.get("reviewDetails") or patch_data.get("review_details")
        assert (review_details.get("reviewedBy") or review_details.get("reviewed_by")) == "OSAS Prefect of Discipline"

        # 8. Admin generates and prints official Good Moral Certificate
        print_payload = {
            "issuedBy": "OSAS Prefect of Discipline",
            "officialNotes": "Student has maintained exemplary conduct and character with zero infractions."
        }
        print_resp = client.post(f"/api/v1/good-moral/requests/{request_id}/print", json=print_payload, headers=admin_headers)
        assert print_resp.status_code == 200, print_resp.text
        print_data = print_resp.json()
        assert print_data["status"] == "Completed"

        cert_meta = print_data.get("certificateMetadata") or print_data.get("certificate_metadata")
        assert cert_meta is not None
        serial_number = cert_meta.get("serialNumber") or cert_meta.get("serial_number")
        verification_token = cert_meta.get("verificationToken") or cert_meta.get("verification_token")
        print_count = cert_meta.get("printCount") or cert_meta.get("print_count")

        assert serial_number.startswith("CDM-GMC-")
        assert verification_token.startswith("GMC-")
        assert print_count == 1

        # 9. Student tracking now shows Ready for Pickup
        track_after_print = client.get(f"/api/v1/good-moral/requests/{request_id}/track", headers=student_headers)
        assert track_after_print.status_code == 200
        track_res_json = track_after_print.json()
        is_ready_pickup = track_res_json["readyForPickup"] if "readyForPickup" in track_res_json else track_res_json["ready_for_pickup"]
        assert is_ready_pickup is True

        # 10. Public verifies the certificate via token (QR Code Scan)
        verify_resp = client.get(f"/api/v1/good-moral/verify/{verification_token}")
        assert verify_resp.status_code == 200
        verify_data = verify_resp.json()
        is_valid = verify_data["isValid"] if "isValid" in verify_data else verify_data["is_valid"]
        assert is_valid is True
        assert (verify_data.get("serialNumber") or verify_data.get("serial_number")) == serial_number
        assert (verify_data.get("studentId") or verify_data.get("student_id")) == unique_student_id
        assert (verify_data.get("studentName") or verify_data.get("student_name")) == "Erwin Santos"
        assert verify_data["status"] == "AUTHENTIC_AND_VERIFIED"

        # 11. Invalid token verification returns 404 Not Found
        invalid_resp = client.get("/api/v1/good-moral/verify/INVALID-TOKEN-99999")
        assert invalid_resp.status_code == 404
    finally:
        if request_id:
            db.collection("good_moral_requests").document(request_id).delete()
