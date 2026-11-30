"""
SafeTrack - Server Launcher Script
Runs the FastAPI development server with uvicorn.
"""

import sys
from pathlib import Path
import uvicorn

# Add backend directory to sys.path
backend_path = Path(__file__).resolve().parent
sys.path.insert(0, str(backend_path))

from app.core.config import settings

if __name__ == "__main__":
    print(f"Starting {settings.PROJECT_NAME} v{settings.VERSION} on http://{settings.FASTAPI_HOST}:{settings.FASTAPI_PORT}")
    print(f"Swagger Documentation: http://{settings.FASTAPI_HOST}:{settings.FASTAPI_PORT}/docs")
    uvicorn.run(
        "app.main:app",
        host=settings.FASTAPI_HOST,
        port=settings.FASTAPI_PORT,
        reload=True
    )
