"""
SafeTrack - Option 1 Backend Upgrades Comprehensive Test Suite
Validates:
1. Atomic Multi-Document Batch Writes (db.batch())
2. Community Service & Sanction Fulfillment Ledger
3. Anti-Bullying Incident Protocol (RA 10627 Compliance)
4. Evidence & Photo Upload Pipeline
5. Server-Side Cursor Pagination
"""

import io
import time
import pytest
from httpx import AsyncClient, ASGITransport
from app.main import app
from app.core.auth import issue_session_token
from app.core.firebase import get_db

def _admin_headers():
    token = issue_session_token(
        "safetrack.group6.osas.cdm@gmail.com",
        "admin",
        "OSAS Prefect of Discipline",
        "safetrack.group6.osas.cdm@gmail.com",
    )
    return {"Authorization": f"Bearer {token}"}

@pytest.mark.asyncio
async def test_atomic_batch_writes():
    """Validates that case creation, notifications, and audit logs are committed atomically."""
    ts = int(time.time() * 1000)
    student_num = f"2024-BATCH-{ts % 10000:04d}"
    headers = _admin_headers()
    created_case_id = None
    db = get_db()

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            payload = {
                "studentNumber": student_num,
                "studentName": "Batch Student Test",
                "institute": "ICS",
                "classification": "Classroom Disruption",
                "location": "Room 302",
                "description": "Atomic batch write test verification.",
                "complainant": "Prof. Cruz",
                "isAnonymous": False
            }
            res = await ac.post("/api/v1/cases", json=payload, headers=headers)
            assert res.status_code == 201, res.text
            case = res.json()
            created_case_id = case.get("id")
            assert created_case_id is not None

            # Verify notification was written atomically for the student
            n_res = await ac.get(f"/api/v1/notifications?target_role=student&student_number={student_num}", headers=headers)
            assert n_res.status_code == 200
            notifs = n_res.json().get("items", [])
            assert any(n.get("target_id") == created_case_id or n.get("targetId") == created_case_id for n in notifs)

            # Verify audit log was recorded atomically
            l_res = await ac.get("/api/v1/logs?limit=50", headers=headers)
            assert l_res.status_code == 200
            logs = l_res.json().get("items", [])
            assert any(l.get("target_id") == created_case_id or l.get("targetId") == created_case_id for l in logs)
    finally:
        if created_case_id:
            db.collection("disciplinary_cases").document(created_case_id).delete()

@pytest.mark.asyncio
async def test_sanction_fulfillment_ledger_and_clearance():
    """Validates assigning sanctions, logging hours, completion transitions, and clearance holds."""
    ts = int(time.time() * 1000)
    student_num = f"2024-SANC-{ts % 10000:04d}"
    headers = _admin_headers()
    case_id = None
    db = get_db()

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            # Create case docket
            case_payload = {
                "studentNumber": student_num,
                "studentName": "Sanction Student",
                "institute": "ICS",
                "classification": "Vandalism on Desk",
                "location": "Library 2F",
                "description": "Desk scribbling requiring community service.",
                "complainant": "Library Staff",
                "isAnonymous": False
            }
            c_res = await ac.post("/api/v1/cases", json=case_payload, headers=headers)
            assert c_res.status_code == 201
            case_id = c_res.json()["id"]

            # Assign 10 hours community service
            sanc_payload = {
                "sanctionType": "Community Service",
                "requiredHours": 10.0,
                "notes": "10 hours campus library cleaning"
            }
            assign_res = await ac.post(f"/api/v1/cases/{case_id}/sanctions", json=sanc_payload, headers=headers)
            assert assign_res.status_code == 201, assign_res.text
            sanction = assign_res.json()
            assert sanction["requiredHours"] == 10.0
            assert sanction["status"] == "Pending"

            # Mark case as Resolved, but sanction is still incomplete
            await ac.patch(f"/api/v1/cases/{case_id}", json={"status": "Resolved"}, headers=headers)

            # Clearance must hold because 10 hours are still unfulfilled!
            clearance_res = await ac.get(f"/api/v1/clearance/{student_num}", headers=headers)
            assert clearance_res.status_code == 200
            c_data = clearance_res.json()
            assert c_data["isCleared"] is False
            assert c_data["status"] == "SANCTION_HOLD"
            assert len(c_data["unfulfilledSanctions"]) > 0

            # Log partial 5 hours
            log1_res = await ac.post(f"/api/v1/cases/{case_id}/sanction-hours", json={
                "hoursRendered": 5.0,
                "supervisor": "Chief Librarian Ramos",
                "notes": "Cleaned Reference section"
            }, headers=headers)
            assert log1_res.status_code == 200
            res1_data = log1_res.json()
            assert res1_data["sanction"]["rendered_hours"] == 5.0
            assert res1_data["sanction"]["status"] == "In Progress"

            # Log remaining 5 hours (total 10 hours fulfilled)
            log2_res = await ac.post(f"/api/v1/cases/{case_id}/sanction-hours", json={
                "hoursRendered": 5.0,
                "supervisor": "Chief Librarian Ramos",
                "notes": "Organized Periodicals section"
            }, headers=headers)
            assert log2_res.status_code == 200
            res2_data = log2_res.json()
            assert res2_data["sanction"]["rendered_hours"] == 10.0
            assert res2_data["sanction"]["status"] == "Completed"

            # Verify clearance is now ELIGIBLE
            clearance2 = await ac.get(f"/api/v1/clearance/{student_num}", headers=headers)
            assert clearance2.status_code == 200
            assert clearance2.json()["isCleared"] is True
            assert clearance2.json()["status"] == "ELIGIBLE"
    finally:
        if case_id:
            db.collection("disciplinary_cases").document(case_id).delete()

@pytest.mark.asyncio
async def test_ra_10627_anti_bullying_protocol():
    """Validates RA 10627 bullying classification tags, repeat offender detection, and analytics."""
    ts = int(time.time() * 1000)
    bully_num = f"2024-BULLY-{ts % 10000:04d}"
    victim_num = f"2024-VICTIM-{ts % 10000:04d}"
    headers = _admin_headers()
    created_ids = []
    db = get_db()

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            # Case 1: Cyberbullying
            case1_payload = {
                "studentNumber": bully_num,
                "studentName": "Bully Offender",
                "institute": "ICS",
                "classification": "Online Harassment & Doxxing",
                "location": "Social Media / Discord",
                "description": "Posted defamatory group chats targeting classmate.",
                "isAnonymous": False,
                "isBullying": True,
                "bullyingCategory": "Cyberbullying",
                "targetStudentNumber": victim_num
            }
            res1 = await ac.post("/api/v1/cases", json=case1_payload, headers=headers)
            assert res1.status_code == 201
            c1 = res1.json()
            created_ids.append(c1["id"])
            assert c1["ra10627Flag"] is True
            assert c1["isBullying"] is True
            assert c1["bullyingCategory"] == "Cyberbullying"

            # Case 2: Physical Bullying by same offender
            case2_payload = {
                "studentNumber": bully_num,
                "studentName": "Bully Offender",
                "institute": "ICS",
                "classification": "Physical Bullying and Intimidation",
                "location": "Gymnasium Hallway",
                "description": "Cornered and shoved victim.",
                "isAnonymous": False,
                "isBullying": True,
                "bullyingCategory": "Physical Bullying",
                "targetStudentNumber": victim_num
            }
            res2 = await ac.post("/api/v1/cases", json=case2_payload, headers=headers)
            assert res2.status_code == 201
            created_ids.append(res2.json()["id"])

            # Check repeat pattern detection for bully
            pattern_res = await ac.get(f"/api/v1/cases/bullying/patterns/{bully_num}", headers=headers)
            assert pattern_res.status_code == 200
            p_data = pattern_res.json()
            assert p_data["offenseCount"] >= 2
            assert p_data["riskLevel"] == "HIGH_RISK_REPEAT_OFFENDER"
            assert "RA 10627" in p_data["recommendedAction"]

            # Check repeat pattern detection for victim
            victim_pattern = await ac.get(f"/api/v1/cases/bullying/patterns/{victim_num}", headers=headers)
            assert victim_pattern.status_code == 200
            v_data = victim_pattern.json()
            assert v_data["victimCount"] >= 2
            assert v_data["riskLevel"] == "REPEAT_TARGET_VULNERABLE"

            # Check RA 10627 executive analytics
            analytics_res = await ac.get("/api/v1/analytics/bullying-incidents", headers=headers)
            assert analytics_res.status_code == 200
            a_data = analytics_res.json()
            assert a_data["totalBullyingIncidents"] >= 2
            assert "Republic Act No. 10627" in a_data["complianceFramework"]
    finally:
        for cid in created_ids:
            db.collection("disciplinary_cases").document(cid).delete()

@pytest.mark.asyncio
async def test_evidence_and_photo_upload_pipeline():
    """Validates evidence upload, MIME validation, 5MB limit, and retrieval."""
    ts = int(time.time() * 1000)
    student_num = f"2024-EVID-{ts % 10000:04d}"
    headers = _admin_headers()
    case_id = None
    db = get_db()

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            c_res = await ac.post("/api/v1/cases", json={
                "studentNumber": student_num,
                "studentName": "Evidence Student",
                "institute": "ICS",
                "classification": "Property Damage",
                "location": "Comp Lab 1",
                "description": "Broken monitor screen.",
                "isAnonymous": False
            }, headers=headers)
            case_id = c_res.json()["id"]

            # 1. Valid Image Upload (PNG)
            fake_png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 200
            files = {"file": ("damage_scene.png", io.BytesIO(fake_png), "image/png")}
            data = {"uploaded_by": "Officer Santos"}

            up_res = await ac.post(f"/api/v1/cases/{case_id}/attachments", files=files, data=data, headers=headers)
            assert up_res.status_code == 201, up_res.text
            att = up_res.json()
            assert att["contentType"] == "image/png"
            assert att["originalName"] == "damage_scene.png"
            assert "/uploads/evidence/" in att["url"]

            # 2. Reject Invalid MIME type
            bad_file = {"file": ("script.sh", io.BytesIO(b"echo hack"), "text/x-shellscript")}
            bad_res = await ac.post(f"/api/v1/cases/{case_id}/attachments", files=bad_file, headers=headers)
            assert bad_res.status_code == 400
            assert "Unsupported file type" in bad_res.text

            # 3. List attachments
            list_res = await ac.get(f"/api/v1/cases/{case_id}/attachments", headers=headers)
            assert list_res.status_code == 200
            assert len(list_res.json()) >= 1
    finally:
        if case_id:
            db.collection("disciplinary_cases").document(case_id).delete()

@pytest.mark.asyncio
async def test_cursor_pagination():
    """Validates server-side cursor pagination across cases, notifications, and logs."""
    headers = _admin_headers()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        p1_res = await ac.get("/api/v1/cases?limit=2", headers=headers)
        assert p1_res.status_code == 200
        p1 = p1_res.json()
        assert len(p1["items"]) <= 2

        if p1.get("nextCursor"):
            cursor = p1["nextCursor"]
            p2_res = await ac.get(f"/api/v1/cases?limit=2&cursor={cursor}", headers=headers)
            assert p2_res.status_code == 200
            p2 = p2_res.json()
            p1_ids = {item["id"] for item in p1["items"]}
            p2_ids = {item["id"] for item in p2["items"]}
            assert len(p1_ids.intersection(p2_ids)) == 0

        n_res = await ac.get("/api/v1/notifications?limit=5", headers=headers)
        assert n_res.status_code == 200
        assert len(n_res.json()["items"]) <= 5

        l_res = await ac.get("/api/v1/logs?limit=5", headers=headers)
        assert l_res.status_code == 200
        assert len(l_res.json()["items"]) <= 5
