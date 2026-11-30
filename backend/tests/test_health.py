"""
Automated tests for SafeTrack FastAPI endpoints
"""

import sys
from pathlib import Path
import pytest
from httpx import AsyncClient, ASGITransport

backend_path = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(backend_path))

from app.main import app

@pytest.mark.asyncio
async def test_root_endpoint():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/")
        assert response.status_code == 200
        data = response.json()
        assert "Welcome to SafeTrack API" in data["message"]
        assert data["docs"] == "/docs"

@pytest.mark.asyncio
async def test_health_endpoint():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/api/v1/health")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "healthy"
        assert data["firestore"] == "connected"
        assert data["project_id"] in ["safetrack-7ac0b", "safetrack-e99fb"]
        assert data["region"] == "asia-southeast1"
