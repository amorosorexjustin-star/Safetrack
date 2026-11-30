"""
SafeTrack - FastAPI Application Entry Point
Configures CORS middleware, registers routers, and sets up OpenAPI docs.
"""

from pathlib import Path
import time
import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import JSONResponse, FileResponse
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from google.api_core.exceptions import ResourceExhausted
from app.core.config import settings
from app.core.firebase import init_firebase
from app.routers import (
    health,
    session,
    handbook,
    counters,
    cases,
    clearance,
    analytics,
    chats,
    quick_help,
    appointments,
    notifications,
    logs,
    good_moral
)

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: Initialize Firebase Admin SDK connection
    try:
        init_firebase()
    except Exception as e:
        print(f"[SafeTrack Backend Warning] Firebase auto-init on startup: {e}")
    yield
    # Shutdown cleanup if needed

app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="SafeTrack Backend API - Colegio de Montalban Incident & Grievance Tracking System",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan
)

# Configure Cross-Origin Resource Sharing (CORS) for local frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# =====================================================================
# STRUCTURED HTTP REQUEST LOGGING MIDDLEWARE
# =====================================================================
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [SafeTrack] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S"
)
logger = logging.getLogger("safetrack.api")

@app.middleware("http")
async def request_logging_middleware(request: Request, call_next):
    start_time = time.perf_counter()
    client_ip = request.client.host if request.client else "127.0.0.1"
    method = request.method
    path = request.url.path

    response = await call_next(request)
    duration_ms = (time.perf_counter() - start_time) * 1000
    status_code = response.status_code

    log_level = logging.INFO if status_code < 400 else logging.WARNING if status_code < 500 else logging.ERROR
    logger.log(
        log_level,
        f"{client_ip} | {method} {path} -> {status_code} | {duration_ms:.2f}ms"
    )
    return response

# Static file serving for evidence attachments & uploads
ROOT_DIR = Path(__file__).resolve().parents[2]
UPGRADED_DIR = ROOT_DIR / "upgraded_ui"
upload_dir = ROOT_DIR / "uploads"
upload_dir.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(upload_dir)), name="uploads")

# =====================================================================
# GLOBAL CENTRALIZED EXCEPTION HANDLERS WITH STRUCTURED ERROR LOGGING
# =====================================================================

@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    client_ip = request.client.host if request.client else "127.0.0.1"
    logger.warning(
        f"[HTTP {exc.status_code}] {request.method} {request.url.path} from {client_ip} - {exc.detail}"
    )
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "success": False,
            "detail": exc.detail,
            "status_code": exc.status_code
        }
    )

@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    client_ip = request.client.host if request.client else "127.0.0.1"
    logger.warning(
        f"[HTTP 422] Validation error on {request.method} {request.url.path} from {client_ip}: {exc.errors()}"
    )
    return JSONResponse(
        status_code=422,
        content={
            "success": False,
            "detail": "Data validation error in request payload.",
            "errors": exc.errors(),
            "status_code": 422
        }
    )

@app.exception_handler(ValueError)
async def value_error_handler(request: Request, exc: ValueError):
    client_ip = request.client.host if request.client else "127.0.0.1"
    logger.warning(
        f"[HTTP 400] Bad Request on {request.method} {request.url.path} from {client_ip}: {str(exc)}"
    )
    return JSONResponse(
        status_code=400,
        content={
            "success": False,
            "detail": str(exc),
            "status_code": 400
        }
    )

@app.exception_handler(ResourceExhausted)
async def firestore_quota_exception_handler(request: Request, exc: ResourceExhausted):
    client_ip = request.client.host if request.client else "127.0.0.1"
    logger.warning(
        f"[HTTP 503] Firestore Quota Exceeded on {request.method} {request.url.path} from {client_ip}: {exc.message}"
    )
    return JSONResponse(
        status_code=503,
        content={
            "success": False,
            "detail": "Database daily read/write quota temporarily reached. Please try again later.",
            "status_code": 503
        }
    )

@app.exception_handler(Exception)
async def generic_exception_handler(request: Request, exc: Exception):
    client_ip = request.client.host if request.client else "127.0.0.1"
    logger.error(
        f"[HTTP 500] Unhandled Exception on {request.method} {request.url.path} from {client_ip}: {str(exc)}",
        exc_info=True
    )
    return JSONResponse(
        status_code=500,
        content={
            "success": False,
            "detail": "An internal server error occurred. Please contact OSAS.",
            "status_code": 500
        }
    )

# Register all Phase 2 - Phase 6 router endpoints under /api/v1
app.include_router(health.router, prefix=settings.API_V1_STR)
app.include_router(session.router, prefix=settings.API_V1_STR)
app.include_router(handbook.router, prefix=settings.API_V1_STR)
app.include_router(counters.router, prefix=settings.API_V1_STR)
app.include_router(cases.router, prefix=settings.API_V1_STR)
app.include_router(clearance.router, prefix=settings.API_V1_STR)
app.include_router(analytics.router, prefix=settings.API_V1_STR)
app.include_router(chats.router, prefix=settings.API_V1_STR)
app.include_router(quick_help.router, prefix=settings.API_V1_STR)
app.include_router(appointments.router, prefix=settings.API_V1_STR)
app.include_router(notifications.router, prefix=settings.API_V1_STR)
app.include_router(logs.router, prefix=settings.API_V1_STR)
app.include_router(good_moral.router, prefix=settings.API_V1_STR)

SAFE_STATIC_EXTENSIONS = {
    ".html", ".js", ".css", ".png", ".jpg", ".jpeg", ".gif",
    ".svg", ".webp", ".ico", ".webmanifest", ".woff", ".woff2"
}
ALLOWED_HTML_FILES = {
    "index.html": UPGRADED_DIR / "index.html",
    "login.html": UPGRADED_DIR / "index.html",
    "dashboard.html": UPGRADED_DIR / "dashboard_v3.html",
    "dashboard_v3.html": UPGRADED_DIR / "dashboard_v3.html",
    "verify.html": UPGRADED_DIR / "verify.html",
}

if (ROOT_DIR / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=str(ROOT_DIR / "assets")), name="frontend_assets")
if UPGRADED_DIR.is_dir():
    app.mount("/upgraded_ui", StaticFiles(directory=str(UPGRADED_DIR), html=True), name="upgraded_ui")

@app.get("/")
async def root(request: Request):
    accept = (request.headers.get("accept") or "").lower()
    index_file = UPGRADED_DIR / "index.html"
    if not index_file.is_file():
        index_file = ROOT_DIR / "index.html"
    if "text/html" in accept and index_file.is_file():
        return FileResponse(index_file)
    return {
        "message": "Welcome to SafeTrack API",
        "docs": "/docs",
        "health": f"{settings.API_V1_STR}/health",
        "cases": f"{settings.API_V1_STR}/cases",
        "chats": f"{settings.API_V1_STR}/chats",
        "quick_help": f"{settings.API_V1_STR}/quick-help",
        "appointments": f"{settings.API_V1_STR}/appointments",
        "notifications": f"{settings.API_V1_STR}/notifications",
        "logs": f"{settings.API_V1_STR}/logs",
        "clearance": f"{settings.API_V1_STR}/clearance/{{student_number}}",
        "analytics": f"{settings.API_V1_STR}/analytics/summary"
    }

@app.get("/{static_path:path}", include_in_schema=False)
async def serve_frontend_asset(static_path: str):
    clean = static_path.lstrip("/")
    if not clean or clean.startswith("api/") or clean.startswith("uploads/") or ".." in clean:
        raise HTTPException(status_code=404, detail="Not found")
    if clean in ALLOWED_HTML_FILES and ALLOWED_HTML_FILES[clean].is_file():
        return FileResponse(ALLOWED_HTML_FILES[clean])
    for base_dir in (UPGRADED_DIR, ROOT_DIR):
        candidate = (base_dir / clean).resolve()
        try:
            candidate.relative_to(base_dir.resolve())
        except ValueError:
            continue
        if (
            candidate.is_file()
            and candidate.suffix.lower() in SAFE_STATIC_EXTENSIONS
            and "backend" not in candidate.parts
            and "venv" not in candidate.parts
            and not candidate.name.startswith(".")
        ):
            return FileResponse(candidate)
    raise HTTPException(status_code=404, detail="Not found")
