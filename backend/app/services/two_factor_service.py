"""
SafeTrack - Two-Factor Authentication (2FA) Service
Orchestrates cryptographic OTP generation, SHA-256 verification, Cloud Firestore challenge lifecycle,
attempt rate-limiting, and session token issuance.
"""

import time
import secrets
import hashlib
import logging
from typing import Dict, Any, Optional
from fastapi import HTTPException, status
from google.cloud import firestore
from app.core.auth import issue_session_token
from app.repositories.two_factor_repository import TwoFactorRepository
from app.repositories.user_repository import UserRepository, normalize_student_number
from app.services.email_service import EmailService, mask_email
from app.services.session_service import SessionService
from app.schemas.user import (
    TwoFactorInitResponse,
    TwoFactorStatusResponse,
    SessionResponse
)

logger = logging.getLogger("safetrack.2fa")

def _hash_otp(otp: str, salt: str) -> str:
    """Computes salted SHA-256 hash of the 6-digit code."""
    data = f"{otp}:{salt}".encode("utf-8")
    return hashlib.sha256(data).hexdigest()

def _generate_numeric_otp() -> str:
    """Generates a cryptographically random 6-digit integer formatted as string."""
    code = secrets.randbelow(900000) + 100000
    return str(code)

class TwoFactorService:
    @staticmethod
    def initiate_student_2fa(
        db: firestore.Client,
        student_number: str,
        name: Optional[str] = None,
        institute: Optional[str] = None,
        email: Optional[str] = None,
        student_id: Optional[str] = None,
        uid: Optional[str] = None
    ) -> TwoFactorInitResponse:
        """
        Initiates 2FA handshake for a Student:
        Resolves existing Student ID from Firestore or requires explicit valid Student ID input.
        Generates random 6-digit OTP, writes challenge to Firestore, sends email.
        """
        clean_num, user, resolved_email = SessionService.resolve_student_identity(
            db,
            student_number=student_number,
            email=email,
            uid=uid,
            explicit_student_id=student_id
        )

        student_name = (user.get("student_name") if user else None) or name or f"Student ({clean_num})"
        inst = (user.get("institute") if user else None) or institute or "ICS"
        stored_email = (user.get("email") if user else None)
        if stored_email:
            target_email = stored_email.strip().lower()
        elif user and (user.get("password_hash") or user.get("password")):
            # Do not let an unauthenticated caller pick an arbitrary OTP destination for an email-less passworded account
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No email address is registered on this account. Please contact OSAS."
            )
        else:
            target_email = resolved_email
        if not target_email:
            target_email = f"{clean_num.lower()}@cdm.edu.ph"

        otp = _generate_numeric_otp()
        salt = secrets.token_hex(8)
        otp_hash = _hash_otp(otp, salt)

        now = int(time.time())
        expires_at = now + 300  # 5 minutes
        temp_token = f"tmp_2fa_{now}_{secrets.token_hex(6)}"

        challenge_data = {
            "temp_token": temp_token,
            "user_identifier": clean_num,
            "user_name": student_name,
            "institute": inst,
            "role": "Student Portal",
            "role_type": "student",
            "target_email": target_email,
            "salt": salt,
            "otp_hash": otp_hash,
            "attempts_left": 3,
            "resend_count": 0,
            "last_sent_at": now,
            "expires_at": expires_at,
            "created_at": now
        }

        TwoFactorRepository.create_challenge(db, challenge_data)
        EmailService.send_2fa_otp(target_email, otp, student_name)

        logger.info(f"[2FA] Challenge initiated for student '{clean_num}' -> {mask_email(target_email)}")

        return TwoFactorInitResponse(
            require_2fa=True,
            temp_token=temp_token,
            masked_email=mask_email(target_email),
            user_identifier=clean_num,
            role="Student Portal",
            role_type="student",
            expires_in_seconds=300,
            message=f"A 6-digit verification code has been dispatched to {mask_email(target_email)}."
        )

    @staticmethod
    def initiate_admin_2fa(
        db: firestore.Client,
        username: str,
        email: Optional[str] = None
    ) -> TwoFactorInitResponse:
        """
        Initiates 2FA handshake for an authenticated OSAS / Guidance Admin from Firestore.
        Generates random 6-digit OTP, writes challenge to Firestore, sends email.
        """
        clean_user = (username or "").strip().lower()
        db_user = UserRepository.get_by_identifier(db, clean_user)
        if not db_user or not UserRepository.is_admin_user(db_user):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Administrative account not found."
            )

        doc_id = db_user.get("id") or clean_user
        stored_admin_email = (db_user.get("email") or (clean_user if "@" in clean_user else "")).strip().lower()
        req_email = (email or "").strip().lower()
        if stored_admin_email and req_email and req_email != stored_admin_email:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Email address does not match the registered administrative email."
            )
        target_email = stored_admin_email or req_email
        admin_name = db_user.get("student_name") or db_user.get("studentName") or "OSAS Administrator"
        raw_role_type = str(db_user.get("role_type") or "admin").strip().lower()
        role_type = raw_role_type if raw_role_type in ("admin", "guidance") else "admin"
        role_label = db_user.get("role") or admin_name
        designation = db_user.get("designation") or role_label
        institute = db_user.get("institute") or "OSAS"

        otp = _generate_numeric_otp()
        salt = secrets.token_hex(8)
        otp_hash = _hash_otp(otp, salt)

        now = int(time.time())
        expires_at = now + 300  # 5 minutes
        temp_token = f"tmp_2fa_{now}_{secrets.token_hex(6)}"

        challenge_data = {
            "temp_token": temp_token,
            "user_identifier": db_user.get("student_number") or doc_id,
            "doc_id": doc_id,
            "user_name": admin_name,
            "institute": institute,
            "role": role_label,
            "role_type": role_type,
            "designation": designation,
            "target_email": target_email,
            "salt": salt,
            "otp_hash": otp_hash,
            "attempts_left": 3,
            "resend_count": 0,
            "last_sent_at": now,
            "expires_at": expires_at,
            "created_at": now
        }

        TwoFactorRepository.create_challenge(db, challenge_data)
        EmailService.send_2fa_otp(target_email, otp, admin_name)

        logger.info(f"[2FA] Challenge initiated for admin '{doc_id}' -> {mask_email(target_email)}")

        return TwoFactorInitResponse(
            require_2fa=True,
            temp_token=temp_token,
            masked_email=mask_email(target_email),
            user_identifier=db_user.get("student_number") or doc_id,
            role=role_label,
            role_type=role_type,
            expires_in_seconds=300,
            message=f"A 6-digit verification code has been dispatched to {mask_email(target_email)}."
        )

    @staticmethod
    def verify_2fa_otp(
        db: firestore.Client,
        temp_token: str,
        submitted_otp: str
    ) -> SessionResponse:
        """
        Validates 2FA challenge and issues the authentic SessionResponse upon match.
        """
        challenge = TwoFactorRepository.get_challenge(db, temp_token)
        if not challenge or challenge.get("purpose") == "password_reset":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Invalid or expired 2FA challenge. Please login again."
            )

        now = int(time.time())
        if now > challenge.get("expires_at", 0):
            TwoFactorRepository.consume_challenge(db, temp_token)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Verification code has expired. Please initiate login again."
            )

        attempts_left = challenge.get("attempts_left", 3)
        if attempts_left <= 0:
            TwoFactorRepository.consume_challenge(db, temp_token)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Maximum verification attempts exceeded. Challenge locked. Please login again."
            )

        # Check OTP Hash (constant-time comparison)
        clean_otp = submitted_otp.strip()
        computed_hash = _hash_otp(clean_otp, challenge["salt"])

        if not secrets.compare_digest(str(computed_hash), str(challenge.get("otp_hash", ""))):
            remaining = TwoFactorRepository.decrement_attempts(db, temp_token)
            if remaining == 0:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Invalid verification code. Maximum attempts exceeded. Please login again."
                )
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Invalid verification code. {remaining} attempt(s) remaining."
            )

        # Verification succeeded! Consume challenge to prevent replay
        TwoFactorRepository.consume_challenge(db, temp_token)

        # Mint authentic session token
        role_type = challenge.get("role_type", "student")
        identifier = challenge["user_identifier"]

        if role_type == "student":
            session = SessionService.authenticate_student(
                db,
                student_number=identifier,
                name=challenge.get("user_name"),
                institute=challenge.get("institute"),
                email=challenge.get("target_email"),
                _trusted_internal=True
            )
        else:
            admin_name = challenge.get("user_name") or "OSAS Administrator"
            role_label = challenge.get("role") or admin_name
            target_email = challenge.get("target_email")
            doc_id = challenge.get("doc_id") or identifier
            signed_token = issue_session_token(doc_id, role_type, admin_name, target_email)
            session = SessionResponse(
                token=signed_token,
                role=role_label,
                role_type=role_type,
                user=admin_name,
                student_number=identifier,
                student_name=admin_name,
                institute=challenge.get("institute") or "OSAS",
                email=target_email,
                designation=challenge.get("designation") or role_label,
                login_timestamp=int(time.time() * 1000),
                login_time=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            )

        # Log to Firestore audit trail using standard AuditRepository
        try:
            from app.repositories.audit_repository import AuditRepository
            AuditRepository.log_action(db, {
                "actor": identifier,
                "role": challenge.get("role", "Administrator" if role_type == "admin" else "Student"),
                "action_type": "2FA Security Verified",
                "category": "Authentication",
                "details": f"Two-factor verification completed successfully for {identifier} via {challenge.get('target_email')}.",
                "target_id": identifier
            })
        except Exception as e:
            logger.warning(f"Failed to record 2FA audit log: {e}")

        logger.info(f"[2FA] Verification successful for '{identifier}'. Authenticated session token issued.")
        return session

    @staticmethod
    def resend_2fa_otp(db: firestore.Client, temp_token: str) -> TwoFactorStatusResponse:
        """
        Generates and dispatches a fresh OTP for an active challenge respecting 60s cooldown and 3-resend limit.
        """
        challenge = TwoFactorRepository.get_challenge(db, temp_token)
        if not challenge or challenge.get("purpose") == "password_reset":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Active 2FA challenge not found. Please log in again."
            )

        now = int(time.time())
        time_since_last = now - challenge.get("last_sent_at", 0)
        cooldown_seconds = 60
        if time_since_last < cooldown_seconds:
            remaining = cooldown_seconds - time_since_last
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {remaining} seconds before requesting a new code."
            )

        if challenge.get("resend_count", 0) >= 3:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Maximum resend limit (3) reached for this verification session. Please log in again."
            )

        new_otp = _generate_numeric_otp()
        new_hash = _hash_otp(new_otp, challenge["salt"])
        new_expires_at = now + 300  # extend another 5 minutes

        TwoFactorRepository.update_resend_challenge(db, temp_token, new_hash, new_expires_at)
        EmailService.send_2fa_otp(
            challenge["target_email"],
            new_otp,
            challenge.get("user_name", "Student / Prefect")
        )

        logger.info(f"[2FA] New OTP resent to {mask_email(challenge['target_email'])} for challenge '{temp_token}'")

        return TwoFactorStatusResponse(
            success=True,
            message=f"A fresh verification code has been dispatched to {mask_email(challenge['target_email'])}.",
            cooldown_remaining_seconds=60
        )
