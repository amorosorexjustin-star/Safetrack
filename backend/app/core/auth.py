"""
SafeTrack - Authentication & Authorization Security Dependency
Enforces HMAC-signed HTTP Bearer token validation and strict Role-Based Access Control (RBAC).
Returns HTTP 401 Unauthorized for missing/invalid tokens and HTTP 403 Forbidden for unauthorized roles.
"""

import base64
import hashlib
import hmac
import json
import secrets
import time
from typing import Optional, Dict, Any
from fastapi import HTTPException, status, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from app.core.config import settings

security = HTTPBearer(auto_error=False)
_RUNTIME_EPHEMERAL_SECRET = secrets.token_hex(32)


def _get_signing_secret() -> bytes:
    secret = (settings.AUTH_TOKEN_SECRET or settings.SMTP_PASSWORD or _RUNTIME_EPHEMERAL_SECRET).strip()
    return secret.encode("utf-8")


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(val: str) -> bytes:
    pad = "=" * (-len(val) % 4)
    return base64.urlsafe_b64decode(val + pad)


def is_admin_role(user: Optional[Dict[str, Any]]) -> bool:
    if not user:
        return False
    return str(user.get("role_type") or "").strip().lower() in ("admin", "guidance", "prefect")


def issue_session_token(
    identifier: str,
    role_type: str,
    display_name: str,
    email: Optional[str] = None,
    ttl_seconds: int = 86400 * 7,
) -> str:
    """Issues a cryptographically signed Bearer session token bound to identity and role."""
    norm_role = "admin" if str(role_type or "").strip().lower() in ("admin", "guidance", "prefect") else "student"
    prefix = "cdm_auth_admin_" if norm_role == "admin" else "cdm_auth_student_"
    now = int(time.time())
    claims = {
        "sub": str(identifier or "").strip(),
        "role_type": str(role_type or norm_role).strip().lower(),
        "name": str(display_name or identifier or "").strip(),
        "email": (str(email).strip().lower() if email else ""),
        "iat": now,
        "exp": now + ttl_seconds,
        "nonce": secrets.token_hex(4),
    }
    payload_b64 = _b64url_encode(json.dumps(claims, separators=(",", ":"), sort_keys=True).encode("utf-8"))
    sig = hmac.new(_get_signing_secret(), payload_b64.encode("ascii"), hashlib.sha256).digest()
    return f"{prefix}{payload_b64}.{_b64url_encode(sig)}"


def verify_session_token(token: str) -> Optional[Dict[str, Any]]:
    """Verifies signature and expiry of a SafeTrack session Bearer token."""
    clean = (token or "").strip()
    if not clean or "." not in clean:
        return None
    if clean.startswith("cdm_auth_admin_"):
        rest = clean[len("cdm_auth_admin_"):]
    elif clean.startswith("cdm_auth_student_"):
        rest = clean[len("cdm_auth_student_"):]
    else:
        return None
    try:
        payload_b64, sig_b64 = rest.split(".", 1)
        expected_sig = hmac.new(_get_signing_secret(), payload_b64.encode("ascii"), hashlib.sha256).digest()
        actual_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, actual_sig):
            return None
        claims = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if int(claims.get("exp", 0)) < int(time.time()):
            return None
        role_type = str(claims.get("role_type") or "student").strip().lower()
        return {
            "role": "admin" if role_type in ("admin", "guidance", "prefect") else "student",
            "role_type": role_type,
            "username": claims.get("sub") or "",
            "student_number": claims.get("sub") or "",
            "email": claims.get("email") or "",
            "name": claims.get("name") or claims.get("sub") or "SafeTrack User",
            "token": clean,
        }
    except Exception:
        return None


async def get_optional_user(credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)) -> Optional[Dict[str, Any]]:
    """Returns verified user claims if a valid Bearer token is present, otherwise None."""
    if not credentials or not credentials.credentials:
        return None
    return verify_session_token(credentials.credentials)


async def get_current_user(credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)) -> Dict[str, Any]:
    """
    Validates the HTTP Authorization Bearer token header.
    Raises 401 Unauthorized if token is missing, invalid, or expired.
    """
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authentication credentials. Please provide a valid Bearer token in the 'Authorization' header.",
            headers={"WWW-Authenticate": "Bearer"}
        )

    user = verify_session_token(credentials.credentials)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"}
        )
    return user


async def require_admin_auth(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    """
    Enforces that the authenticated user possesses Administrator / OSAS / Guidance privileges.
    Raises 403 Forbidden if a student token attempts to perform administrative actions.
    """
    if not is_admin_role(user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: This administrative action requires authorized OSAS / Guidance Admin privileges."
        )
    return user

