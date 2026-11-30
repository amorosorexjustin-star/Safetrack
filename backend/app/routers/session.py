"""
SafeTrack - Authentication & Session Router
Handles student and admin portal login, 2FA challenge initiation, OTP verification, and resend.
"""

from typing import Union, Optional, Dict, Any
from fastapi import APIRouter, HTTPException, Depends, Query, status
from app.core.firebase import get_db
from app.core.config import settings
from app.core.auth import require_admin_auth, get_current_user, get_optional_user, is_admin_role
from app.repositories.user_repository import UserRepository, normalize_student_number
from app.services.session_service import SessionService
from app.services.two_factor_service import TwoFactorService
from app.schemas.user import (
    StudentLoginRequest,
    AdminLoginRequest,
    GoogleLoginRequest,
    GoogleEmailLookupRequest,
    StudentRegisterRequest,
    AdminRegisterRequest,
    SessionResponse,
    TwoFactorInitResponse,
    VerifyTwoFactorRequest,
    ResendTwoFactorRequest,
    TwoFactorStatusResponse,
    ChangePasswordRequest,
    ChangePasswordResponse,
    ProfileUpdateRequest,
    AdminCreateUserRequest,
    ForgotPasswordRequest,
    ForgotPasswordInitResponse,
    ResetPasswordRequest,
    UserProfileResponse,
    UserListResponse
)

router = APIRouter(prefix="/session", tags=["Authentication & Session"])


def _assert_self_or_admin(user: Dict[str, Any], target_identifier: Optional[str] = None, target_email: Optional[str] = None) -> None:
    if is_admin_role(user):
        return
    caller_ids = {
        str(user.get("student_number") or "").strip().lower(),
        normalize_student_number(str(user.get("student_number") or "")).lower(),
        str(user.get("username") or "").strip().lower(),
        str(user.get("email") or "").strip().lower(),
    }
    caller_ids.discard("")
    targets = {
        str(target_identifier or "").strip().lower(),
        normalize_student_number(str(target_identifier or "")).lower() if target_identifier and "@" not in target_identifier else "",
        str(target_email or "").strip().lower(),
    }
    targets.discard("")
    if not (caller_ids & targets):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You can only access or modify your own account record."
        )


@router.post("/register/student", response_model=Union[SessionResponse, TwoFactorInitResponse], status_code=status.HTTP_201_CREATED)
async def register_student(payload: StudentRegisterRequest):
    """Creates a new Student Portal account (strictly role_type='student') with salted password hash."""
    db = get_db()
    created = SessionService.register_student(db, payload.model_dump())
    if payload.require_2fa:
        return TwoFactorService.initiate_student_2fa(
            db,
            student_number=created["student_number"],
            name=created["student_name"],
            institute=created["institute"],
            email=created["email"]
        )
    return SessionService.authenticate_student(
        db,
        student_number=created["student_number"],
        name=created["student_name"],
        institute=created["institute"],
        email=created["email"],
        _trusted_internal=True
    )


@router.post("/register/admin", response_model=Union[SessionResponse, TwoFactorInitResponse], status_code=status.HTTP_201_CREATED)
async def register_admin(
    payload: AdminRegisterRequest,
    requester: Optional[Dict[str, Any]] = Depends(get_optional_user)
):
    """Creates an OSAS Admin account only with valid Admin Authorization Code or signed-in Admin session."""
    db = get_db()
    requester_admin = requester if is_admin_role(requester) else None
    created = SessionService.register_admin(db, payload.model_dump(), requester_admin=requester_admin)
    if payload.require_2fa:
        return TwoFactorService.initiate_admin_2fa(
            db,
            username=created["email"],
            email=created["email"]
        )
    session = SessionService.authenticate_admin(
        db,
        username=created["email"],
        password=payload.password
    )
    return session


@router.post("/student", response_model=Union[SessionResponse, TwoFactorInitResponse], status_code=status.HTTP_200_OK)
async def login_student(payload: StudentLoginRequest):
    """
    Validates student portal login.
    If a password is supplied alongside require_2fa, verifies credentials first before sending OTP.
    """
    db = get_db()
    if payload.require_2fa:
        if payload.password is not None and payload.password.strip():
            SessionService.verify_student_password_for_login(
                db,
                student_number=payload.student_number,
                email=payload.email,
                student_id=payload.student_id,
                uid=payload.uid,
                password=payload.password
            )
        return TwoFactorService.initiate_student_2fa(
            db,
            student_number=payload.student_number,
            name=payload.name,
            institute=payload.institute,
            email=payload.email,
            student_id=payload.student_id,
            uid=payload.uid
        )

    session = SessionService.authenticate_student(
        db,
        student_number=payload.student_number,
        name=payload.name,
        institute=payload.institute,
        email=payload.email,
        password=payload.password,
        student_id=payload.student_id,
        uid=payload.uid
    )
    return session

@router.post("/admin", response_model=Union[SessionResponse, TwoFactorInitResponse], status_code=status.HTTP_200_OK)
async def login_admin(payload: AdminLoginRequest):
    """
    Validates OSAS / Guidance admin login credentials strictly against hashed Firestore accounts.
    If require_2fa is True, verifies credentials first then initiates a 2FA challenge.
    """
    db = get_db()
    SessionService.verify_admin_credentials(db, payload.username, payload.password)

    if payload.require_2fa:
        return TwoFactorService.initiate_admin_2fa(
            db,
            username=payload.username,
            email=payload.email
        )

    session = SessionService.authenticate_admin(
        db,
        username=payload.username,
        password=payload.password
    )
    if not session:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid administrative email or password."
        )
    return session


@router.get("/google/config", status_code=status.HTTP_200_OK)
async def get_google_auth_config():
    """Returns non-secret public configuration for Google Sign-In popup."""
    if settings.FIREBASE_WEB_API_KEY:
        return {
            "enabled": True,
            "mode": "firebase",
            "firebaseConfig": {
                "apiKey": settings.FIREBASE_WEB_API_KEY,
                "authDomain": settings.FIREBASE_AUTH_DOMAIN or f"{settings.FIRESTORE_PROJECT_ID}.firebaseapp.com",
                "projectId": settings.FIRESTORE_PROJECT_ID,
            },
        }
    if settings.GOOGLE_CLIENT_ID:
        return {
            "enabled": True,
            "mode": "google_gis",
            "googleClientId": settings.GOOGLE_CLIENT_ID,
        }
    return {
        "enabled": False,
        "mode": "unconfigured",
        "detail": "Google Sign-In requires FIREBASE_WEB_API_KEY or GOOGLE_CLIENT_ID in backend .env.",
    }


def _initiate_google_user_otp(db, verified_email: str):
    """Checks Firestore users for an existing account and initiates role-appropriate email OTP."""
    user = UserRepository.get_by_identifier(db, verified_email)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This Google account doesn't exist in our system. Please use a registered account."
        )

    if UserRepository.is_admin_user(user):
        return TwoFactorService.initiate_admin_2fa(
            db,
            username=user.get("student_number") or user.get("id") or verified_email,
            email=verified_email,
        )

    return TwoFactorService.initiate_student_2fa(
        db,
        student_number=user.get("student_number") or user.get("id") or verified_email,
        email=verified_email,
        name=user.get("student_name"),
        institute=user.get("institute"),
    )


@router.post("/google", response_model=TwoFactorInitResponse, status_code=status.HTTP_200_OK)
async def login_with_google(payload: GoogleLoginRequest):
    """
    Verifies a Google/Firebase ID token, checks that the email is already registered in Firestore `users`
    (never auto-creating accounts), and initiates email OTP verification matching the user's role.
    """
    claims = SessionService.verify_google_id_token(payload.id_token, payload.provider)
    return _initiate_google_user_otp(get_db(), claims["email"])


@router.post("/google-email", response_model=TwoFactorInitResponse, status_code=status.HTTP_200_OK)
async def login_with_google_email(payload: GoogleEmailLookupRequest):
    """
    Email-OTP fallback when Google OAuth Client ID is not configured:
    verifies the email is already registered in Firestore `users` and requires 6-digit email OTP.
    """
    clean_email = (payload.email or "").strip().lower()
    if "@" not in clean_email or "." not in clean_email.split("@", 1)[-1]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please enter a valid Google / Gmail address."
        )
    return _initiate_google_user_otp(get_db(), clean_email)

@router.post("/verify-2fa", response_model=SessionResponse, status_code=status.HTTP_200_OK)
async def verify_two_factor(payload: VerifyTwoFactorRequest):
    """
    Validates a 6-digit OTP code against Cloud Firestore.
    Decrements attempts on failure (max 3), enforces 5-minute expiry, and issues the authentic
    authenticated session Bearer token upon successful verification.
    """
    db = get_db()
    return TwoFactorService.verify_2fa_otp(
        db,
        temp_token=payload.temp_token,
        submitted_otp=payload.otp
    )

@router.post("/resend-2fa", response_model=TwoFactorStatusResponse, status_code=status.HTTP_200_OK)
async def resend_two_factor_code(payload: ResendTwoFactorRequest):
    """
    Generates and dispatches a fresh OTP for an active challenge.
    Enforces a 60-second cooldown and a maximum of 3 resends per session.
    """
    db = get_db()
    return TwoFactorService.resend_2fa_otp(db, temp_token=payload.temp_token)

@router.get("/users", response_model=UserListResponse)
async def list_all_users(
    role: Optional[str] = Query(None, description="Optional filter by role_type (student or admin)"),
    admin: Dict[str, Any] = Depends(require_admin_auth)
):
    """Lists registered student and admin users from Firestore (Admin only)."""
    db = get_db()
    items = SessionService.list_users(db, role=role)
    return {"items": items, "total": len(items)}

@router.post("/users", response_model=UserProfileResponse, status_code=status.HTTP_201_CREATED)
async def create_user_account(
    payload: AdminCreateUserRequest,
    admin: Dict[str, Any] = Depends(require_admin_auth)
):
    """Creates or updates a student or administrative account in Firestore (Admin only)."""
    db = get_db()
    return SessionService.create_or_enroll_user(db, payload.model_dump())

@router.get("/users/{identifier}", response_model=UserProfileResponse)
async def get_user_profile(
    identifier: str,
    email: Optional[str] = Query(None, description="Optional authenticated email fallback"),
    uid: Optional[str] = Query(None, description="Optional authenticated UID fallback"),
    user: Dict[str, Any] = Depends(get_current_user)
):
    """Retrieves sanitized user profile details from Firestore by email, UID, or studentNumber."""
    _assert_self_or_admin(user, target_identifier=identifier, target_email=email)
    db = get_db()
    found = UserRepository.resolve_live_user(db, email=email, uid=uid, student_number=identifier)
    if not found:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"User with identifier '{identifier}' not found."
        )
    return SessionService.sanitize_user(found)

@router.patch("/profile", response_model=UserProfileResponse)
async def update_user_profile(
    payload: ProfileUpdateRequest,
    user: Dict[str, Any] = Depends(get_current_user)
):
    """Persists user profile updates (name, ID, institute, contacts, avatar) directly to Firestore."""
    _assert_self_or_admin(user, target_identifier=payload.identifier, target_email=payload.email)
    db = get_db()
    return SessionService.update_profile(db, payload.model_dump(), allow_identity_change=is_admin_role(user))

@router.post("/change-password", response_model=ChangePasswordResponse, status_code=status.HTTP_200_OK)
async def change_password(
    payload: ChangePasswordRequest,
    user: Dict[str, Any] = Depends(get_current_user)
):
    """
    Validates current credentials and updates a student or admin password in Cloud Firestore.
    """
    _assert_self_or_admin(user, target_identifier=payload.identifier, target_email=payload.email)
    db = get_db()
    return SessionService.change_password(
        db,
        identifier=payload.identifier,
        current_password=payload.current_password,
        new_password=payload.new_password,
        email=payload.email
    )

@router.post("/forgot-password", response_model=ForgotPasswordInitResponse, status_code=status.HTTP_200_OK)
async def forgot_password(payload: ForgotPasswordRequest):
    """Initiates OTP verification via email to reset a forgotten student or admin password."""
    db = get_db()
    return SessionService.initiate_password_reset(
        db,
        identifier=payload.identifier,
        email_override=payload.email
    )

@router.post("/reset-password", response_model=ChangePasswordResponse, status_code=status.HTTP_200_OK)
async def reset_password(payload: ResetPasswordRequest):
    """Verifies the password-reset OTP and saves the new password in Cloud Firestore."""
    db = get_db()
    return SessionService.complete_password_reset(
        db,
        temp_token=payload.temp_token,
        otp=payload.otp,
        new_password=payload.new_password
    )
