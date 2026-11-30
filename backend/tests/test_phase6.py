"""
SafeTrack - Phase 6 Automated Tests
Tests:
- Appointment scheduling & double-booking collision prevention (409 Conflict)
- Slot availability checking
- Walk-in queue ticket issuance (W-01, W-02...) & call-next queue advancement
- Notification creation and mark-as-read
- Audit log retrieval and CSV export
"""

import sys
import time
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
async def test_appointment_scheduling_and_collision():
    transport = ASGITransport(app=app)
    db = get_db()
    test_date = f"2026-12-{(int(time.time()) % 25 + 1):02d}"
    appt_id = None
    headers = _admin_headers()
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            avail_res = await client.get(f"/api/v1/appointments/availability?office=OSAS%20Prefect%20Desk&date={test_date}")
            assert avail_res.status_code == 200
            avail_data = avail_res.json()
            assert len(avail_data["availableSlots"]) >= 1
            target_slot = avail_data["availableSlots"][0]

            payload = {
                "office": "OSAS Prefect Desk",
                "category": "Disciplinary Conciliation & Appeal",
                "date": test_date,
                "slot": target_slot,
                "studentNumber": "26-90061",
                "studentName": "Phase6 Appt Test Student",
                "type": "Face-to-Face",
                "notes": "Preliminary conciliation"
            }
            res = await client.post("/api/v1/appointments/schedule", json=payload, headers=headers)
            assert res.status_code == 201
            data = res.json()
            appt_id = data["id"]
            assert "APT-" in appt_id
            assert data["slot"] == target_slot

            collision_res = await client.post("/api/v1/appointments/schedule", json=payload, headers=headers)
            assert collision_res.status_code == 409
            assert "already booked" in collision_res.json()["detail"].lower()
    finally:
        if appt_id:
            db.collection("appointments").document(appt_id).delete()

@pytest.mark.asyncio
async def test_walkin_queue():
    transport = ASGITransport(app=app)
    headers = _admin_headers()
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        await client.post("/api/v1/appointments/walk-in/reset", headers=headers)

        payload1 = {
            "office": "OSAS Prefect Desk",
            "category": "Emergency Clearance Signing",
            "studentNumber": "21-00213",
            "studentName": "Mark Joseph Villanueva"
        }
        res1 = await client.post("/api/v1/appointments/walk-in", json=payload1, headers=headers)
        assert res1.status_code == 201
        assert res1.json()["ticketNumber"] == "W-01"

        payload2 = {
            "office": "OSAS Prefect Desk",
            "category": "Handbook Inquiries",
            "studentNumber": "24-03912",
            "studentName": "Alyssa Marie Flores"
        }
        res2 = await client.post("/api/v1/appointments/walk-in", json=payload2, headers=headers)
        assert res2.status_code == 201
        assert res2.json()["ticketNumber"] == "W-02"

        call_res = await client.post("/api/v1/appointments/walk-in/call-next", headers=headers)
        assert call_res.status_code == 200
        assert call_res.json()["status"] == "called"
        assert call_res.json()["ticket"]["ticket_number"] == "W-01"
        await client.post("/api/v1/appointments/walk-in/reset", headers=headers)

@pytest.mark.asyncio
async def test_notifications_and_audit_export():
    transport = ASGITransport(app=app)
    db = get_db()
    notif_id = None
    headers = _admin_headers()
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            notif_payload = {
                "targetRole": "student",
                "studentNumber": "26-90061",
                "title": "Hearing Schedule Notice",
                "message": "Your consultation has been confirmed for Nov 25.",
                "type": "Appointment",
                "targetId": "APT-2026-0814"
            }
            res_notif = await client.post("/api/v1/notifications", json=notif_payload, headers=headers)
            assert res_notif.status_code == 201
            notif_id = res_notif.json()["id"]

            res_list = await client.get("/api/v1/notifications?target_role=student&student_number=26-90061", headers=headers)
            assert res_list.status_code == 200
            assert res_list.json()["total"] >= 1

            patch_res = await client.patch(f"/api/v1/notifications/{notif_id}/read", headers=headers)
            assert patch_res.status_code == 200

            csv_res = await client.get("/api/v1/logs/export", headers=headers)
            assert csv_res.status_code == 200
            assert "text/csv" in csv_res.headers["content-type"]
            assert "Log ID,Timestamp,Actor" in csv_res.text
    finally:
        if notif_id:
            db.collection("notifications").document(notif_id).delete()
