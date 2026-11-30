"""
SafeTrack - Phase 5 Automated Tests
Tests:
- OSAS Direct Chat Thread creation and message sending
- Messages subcollection retrieval
- Quick Help SOS ticket creation (QHB-YYYY-XXXX)
- Step progression (0 to 3)
- SOS Escalation into active chat thread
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

def _admin_headers():
    return {
        "Authorization": f"Bearer {issue_session_token('safetrack.group6.osas.cdm@gmail.com', 'admin', 'OSAS Prefect of Discipline', 'safetrack.group6.osas.cdm@gmail.com')}"
    }

@pytest.mark.asyncio
async def test_chat_thread_lifecycle():
    transport = ASGITransport(app=app)
    db = get_db()
    thread_id = None
    headers = _admin_headers()
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            thread_payload = {
                "studentNumber": "26-90051",
                "studentName": "Phase5 Chat Student",
                "institute": "ICS",
                "title": "Inquiry on Lab Policy Violation",
                "docket": "CDM-2026-TEST5",
                "initialMessage": "Good day OSAS, I have a question regarding my lab schedule."
            }
            res_thread = await client.post("/api/v1/chats", json=thread_payload, headers=headers)
            assert res_thread.status_code == 200
            thread_data = res_thread.json()
            thread_id = thread_data["id"]
            assert thread_data["studentNumber"] == "26-90051"

            msg_payload = {
                "sender": "osa",
                "senderName": "OSAS Prefect Officer",
                "role": "OSAS Officer",
                "text": "Hello Student, we received your inquiry. Please visit Room 204."
            }
            res_msg = await client.post(f"/api/v1/chats/{thread_id}/messages", json=msg_payload, headers=headers)
            assert res_msg.status_code == 201
            msg_data = res_msg.json()
            assert msg_data["threadId"] == thread_id
            assert "OSAS Prefect Officer" in msg_data["senderName"]

            res_list = await client.get(f"/api/v1/chats/{thread_id}/messages", headers=headers)
            assert res_list.status_code == 200
            list_data = res_list.json()
            assert list_data["total"] >= 2
    finally:
        if thread_id:
            for m in db.collection("chat_threads").document(thread_id).collection("messages").stream():
                m.reference.delete()
            db.collection("chat_threads").document(thread_id).delete()

@pytest.mark.asyncio
async def test_quick_help_and_escalation():
    transport = ASGITransport(app=app)
    db = get_db()
    ticket_id = None
    esc_thread_id = None
    headers = _admin_headers()
    try:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            ticket_payload = {
                "category": "Bullying",
                "urgency": "Urgent",
                "location": "Quadrangle Near Library Walkway",
                "description": "Aggressive group confrontation witnessed.",
                "studentNumber": "26-90051",
                "studentName": "Phase5 SOS Student",
                "institute": "ICS",
                "isAnonymous": True
            }
            create_res = await client.post("/api/v1/quick-help", json=ticket_payload, headers=headers)
            assert create_res.status_code == 201
            ticket_data = create_res.json()
            ticket_id = ticket_data["id"]
            assert "QHB-" in ticket_id
            assert ticket_data["stepIndex"] == 0
            assert "Anonymous Montalbano #" in ticket_data["studentName"]

            patch_payload = {
                "stepIndex": 1,
                "responderNotes": "Security officer deployed to Quadrangle."
            }
            patch_res = await client.patch(f"/api/v1/quick-help/{ticket_id}", json=patch_payload, headers=headers)
            assert patch_res.status_code == 200
            assert patch_res.json()["stepIndex"] == 1

            esc_res = await client.post(f"/api/v1/quick-help/{ticket_id}/escalate-chat", headers=headers)
            assert esc_res.status_code == 200
            esc_data = esc_res.json()
            esc_thread_id = esc_data["threadId"]
            assert esc_data["ticketId"] == ticket_id
            assert "thread_" in esc_thread_id

            get_res = await client.get(f"/api/v1/quick-help/{ticket_id}", headers=headers)
            assert get_res.status_code == 200
            assert get_res.json()["chatThreadId"] == esc_thread_id
    finally:
        if ticket_id:
            db.collection("quick_help_tickets").document(ticket_id).delete()
        if esc_thread_id:
            for m in db.collection("chat_threads").document(esc_thread_id).collection("messages").stream():
                m.reference.delete()
            db.collection("chat_threads").document(esc_thread_id).delete()
