"""
SafeTrack - Session Authentication & Management Service
Handles Student and Admin login workflows with token generation matching app.js.
"""

import re
import time
import secrets
import hashlib
from datetime import datetime, timezone
from typing import Dict, Any, Optional, List
from google.cloud import firestore
from fastapi import HTTPException, status
from app.core.config import settings
from app.core.auth import issue_session_token
from app.repositories.user_repository import UserRepository, normalize_student_number, extract_student_id
from app.repositories.case_repository import normalize_institute
from app.repositories.two_factor_repository import TwoFactorRepository
from app.services.email_service import EmailService
from app.schemas.user import SessionResponse
from app.core.cache import invalidate_cache

_PBKDF2_PREFIX = "pbkdf2_sha256$"
_PBKDF2_ITERATIONS = 200_000
_STUDENT_ID_RE = re.compile(r"^\d{2}-\d{4,6}$")


def hash_password(password: str, salt: Optional[str] = None) -> tuple[str, str]:
    """Generates a cryptographically salted PBKDF2-HMAC-SHA256 password hash."""
    if not salt:
        salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        _PBKDF2_ITERATIONS,
    ).hex()
    return f"{_PBKDF2_PREFIX}{_PBKDF2_ITERATIONS}${digest}", salt


def verify_password(password: str, salt: str, expected_hash: str) -> bool:
    """Verifies a password attempt against stored salted PBKDF2-SHA256 or legacy SHA-256 hash."""
    if not expected_hash or not salt:
        return False
    if expected_hash.startswith(_PBKDF2_PREFIX):
        try:
            _, iter_str, expected_hex = expected_hash.split("$", 2)
            iters = int(iter_str)
            computed_hex = hashlib.pbkdf2_hmac(
                "sha256",
                password.encode("utf-8"),
                salt.encode("utf-8"),
                iters,
            ).hex()
            return secrets.compare_digest(computed_hex, expected_hex)
        except Exception:
            return False
    computed = hashlib.sha256((password + salt).encode("utf-8")).hexdigest()
    return secrets.compare_digest(computed, expected_hash)


def _verify_user_secret(db_user: Optional[Dict[str, Any]], candidate_password: str) -> bool:
    """Checks candidate password against salted password_hash first, then legacy stored password."""
    if not db_user:
        return False
    clean_candidate = (candidate_password or "").strip()
    if db_user.get("password_hash") and db_user.get("password_salt"):
        return verify_password(clean_candidate, db_user["password_salt"], db_user["password_hash"])
    if db_user.get("password"):
        return secrets.compare_digest(str(db_user["password"]).strip(), clean_candidate)
    return False


def _generate_token(role_prefix: str = "student") -> str:
    timestamp = int(time.time() * 1000)
    rand_part = secrets.token_hex(4)
    return f"cdm_auth_{role_prefix}_{timestamp}_{rand_part}"

class SessionService:
    @staticmethod
    def resolve_student_identity(
        db: firestore.Client,
        student_number: str,
        *,
        email: Optional[str] = None,
        uid: Optional[str] = None,
        explicit_student_id: Optional[str] = None
    ) -> tuple[str, Optional[Dict[str, Any]], Optional[str]]:
        """
        Resolves the authoritative Student ID strictly from Cloud Firestore (when existing)
        or explicit user input (never generating a random/hash ID).
        """
        raw_id = (explicit_student_id or student_number or "").strip()
        clean_email = (email or "").strip().lower() or None
        if "@" in raw_id:
            if not clean_email:
                clean_email = raw_id.lower()
            raw_id = ""

        norm_input_id = normalize_student_number(raw_id) if raw_id else ""
        if norm_input_id and "@" in norm_input_id:
            norm_input_id = ""

        user = UserRepository.resolve_live_user(
            db,
            email=clean_email,
            uid=uid,
            student_number=norm_input_id or None,
        )

        if user:
            if UserRepository.is_admin_user(user):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Administrative accounts must sign in via the OSAS Admin Portal."
                )
            existing_email = str(user.get("email") or "").strip().lower()
            if clean_email and existing_email and clean_email != existing_email:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Email address does not match the registered account email."
                )
            live_id = extract_student_id(user)
            if norm_input_id and live_id and norm_input_id != live_id:
                other_by_id = UserRepository.get_by_identifier(db, norm_input_id)
                if other_by_id and other_by_id.get("id") != user.get("id"):
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Student ID is already registered to a different account."
                    )
            if live_id:
                clean_num = live_id
            elif norm_input_id:
                clean_num = norm_input_id
            else:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Student ID is required for your account. Please enter your valid CDM Student Number (e.g. 24-30190)."
                )
        else:
            if not norm_input_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Student ID is required for Gmail sign-in. Please enter your CDM Student Number (e.g. 24-30190)."
                )
            clean_num = norm_input_id

        return clean_num, user, clean_email

    @staticmethod
    def verify_student_password_for_login(
        db: firestore.Client,
        student_number: str,
        *,
        email: Optional[str] = None,
        student_id: Optional[str] = None,
        uid: Optional[str] = None,
        password: Optional[str] = None,
        require_password: bool = False
    ) -> None:
        """
        Verifies a student's supplied PIN/password against their Firestore credential record.
        Prevents admin accounts from signing in via student endpoints.
        """
        clean_pass = (password or "").strip()
        if require_password and not clean_pass:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Student portal PIN or password is required."
            )
        if not clean_pass:
            return
        _, user, _ = SessionService.resolve_student_identity(
            db,
            student_number=student_number,
            email=email,
            uid=uid,
            explicit_student_id=student_id
        )
        if not user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Account not found. Please use Create Student Account or Sign in with Gmail."
            )
        if UserRepository.is_admin_user(user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Administrative accounts must sign in via the OSAS Admin Portal."
            )
        if user.get("password_hash") or user.get("password"):
            if not _verify_user_secret(user, clean_pass):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid student portal PIN or password."
                )

    @staticmethod
    def authenticate_student(
        db: firestore.Client,
        student_number: str,
        name: Optional[str] = None,
        institute: Optional[str] = None,
        email: Optional[str] = None,
        password: Optional[str] = None,
        student_id: Optional[str] = None,
        uid: Optional[str] = None,
        _trusted_internal: bool = False
    ) -> SessionResponse:
        """
        Authenticates or enrolls a student session using Firestore as single source of truth
        for Student ID. Never generates random/hash Student IDs or elevates students to admin.
        """
        clean_num, user, target_email = SessionService.resolve_student_identity(
            db,
            student_number=student_number,
            email=email,
            uid=uid,
            explicit_student_id=student_id
        )

        if user and UserRepository.is_admin_user(user):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Administrative accounts must sign in via the OSAS Admin Portal."
            )

        # Enforce password or verified 2FA/registration flow so passwordless login bypass is impossible
        if not _trusted_internal:
            if not user:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Account not found. Please use Create Student Account or Sign in with Gmail."
                )
            if user.get("password_hash") or user.get("password"):
                SessionService.verify_student_password_for_login(
                    db,
                    student_number=student_number,
                    email=email,
                    student_id=student_id,
                    uid=uid,
                    password=password,
                    require_password=True
                )
            else:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Two-factor email verification is required for this account. Please sign in with Gmail or 2FA."
                )
        elif password is not None and str(password).strip():
            SessionService.verify_student_password_for_login(
                db,
                student_number=student_number,
                email=email,
                student_id=student_id,
                uid=uid,
                password=password
            )

        now = datetime.now(timezone.utc)
        now_ts = int(now.timestamp() * 1000)
        now_iso = now.isoformat()

        if user:
            student_name = user.get("student_name") or user.get("studentName") or name or f"Student ({clean_num})"
            inst = normalize_institute(user.get("institute") or institute or "ICS")
            if not target_email and user.get("email"):
                target_email = user.get("email")
            updates: Dict[str, Any] = {}
            if not extract_student_id(user) and clean_num:
                updates["student_number"] = clean_num
            if target_email and not user.get("email"):
                updates["email"] = target_email
            if uid and not user.get("uid"):
                updates["uid"] = uid
            if updates and user.get("id"):
                updates["updated_at"] = firestore.SERVER_TIMESTAMP
                db.collection("users").document(user["id"]).set(updates, merge=True)
                invalidate_cache("users")
        else:
            # First-time Gmail verification creates ONLY a Student Portal record
            student_name = name or f"Student ({clean_num})"
            inst = normalize_institute(institute or "ICS")
            user_data: Dict[str, Any] = {
                "student_number": clean_num,
                "student_name": student_name,
                "role": "Student Portal",
                "role_type": "student",
                "institute": inst,
                "created_at": firestore.SERVER_TIMESTAMP
            }
            if target_email:
                user_data["email"] = target_email
            if uid:
                user_data["uid"] = uid
            UserRepository.upsert_user(db, user_data)

        token = issue_session_token(clean_num, "student", student_name, target_email)

        return SessionResponse(
            token=token,
            role="Student Portal",
            role_type="student",
            user=clean_num,
            student_number=clean_num,
            student_name=student_name,
            institute=inst,
            email=target_email,
            login_timestamp=now_ts,
            login_time=now_iso
        )

    @staticmethod
    def verify_admin_credentials(
        db: firestore.Client,
        username: str,
        password: str
    ) -> Dict[str, Any]:
        """Verifies admin/guidance credentials strictly against Firestore hashed accounts."""
        clean_user = (username or "").strip().lower()
        clean_pass = (password or "").strip()
        if not clean_user or not clean_pass:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Admin email and password are required."
            )

        db_user = UserRepository.get_by_identifier(db, clean_user)
        if not db_user or not UserRepository.is_admin_user(db_user):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid administrative email or password."
            )

        if not _verify_user_secret(db_user, clean_pass):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid administrative email or password."
            )
        return db_user

    @staticmethod
    def authenticate_admin(
        db: firestore.Client,
        username: str,
        password: str
    ) -> Optional[SessionResponse]:
        """
        Authenticates OSAS / Guidance administrative credentials strictly against Firestore.
        """
        try:
            db_user = SessionService.verify_admin_credentials(db, username, password)
        except HTTPException:
            return None

        now = datetime.now(timezone.utc)
        now_ts = int(now.timestamp() * 1000)
        now_iso = now.isoformat()

        doc_id = db_user.get("id") or db_user.get("email") or username.strip().lower()
        display_name = db_user.get("student_name") or db_user.get("studentName") or "OSAS Administrator"
        raw_role_type = str(db_user.get("role_type") or "admin").strip().lower()
        role_type = raw_role_type if raw_role_type in ("admin", "guidance") else "admin"
        role_label = db_user.get("role") or display_name
        designation = db_user.get("designation") or role_label
        target_email = db_user.get("email") or (doc_id if "@" in doc_id else None)
        ident_num = db_user.get("student_number") or doc_id
        token = issue_session_token(doc_id, role_type, display_name, target_email)

        return SessionResponse(
            token=token,
            role=role_label,
            role_type=role_type,
            user=display_name,
            student_number=ident_num,
            student_name=display_name,
            institute=db_user.get("institute") or "OSAS",
            email=target_email,
            designation=designation,
            login_timestamp=now_ts,
            login_time=now_iso
        )

    @staticmethod
    def register_student(db: firestore.Client, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Creates a new Student Portal account with hashed password; always forces role_type='student'."""
        raw_id = normalize_student_number(payload.get("student_number") or "")
        clean_email = (payload.get("email") or "").strip().lower()
        clean_name = (payload.get("student_name") or "").strip()
        clean_pass = (payload.get("password") or "").strip()
        inst = normalize_institute(payload.get("institute") or "ICS")

        if not _STUDENT_ID_RE.match(raw_id) or "@" in raw_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Valid CDM Student Number is required (format XX-XXXXX, e.g. 24-30190)."
            )
        if not clean_email or "@" not in clean_email:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A valid email address is required.")
        if len(clean_name) < 2:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Full name is required.")
        if len(clean_pass) < 6:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password must be at least 6 characters long.")

        if UserRepository.get_by_identifier(db, raw_id) or UserRepository.get_by_identifier(db, clean_email):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with this Student Number or Email already exists. Please sign in instead."
            )

        pwd_hash, pwd_salt = hash_password(clean_pass)
        user_doc = {
            "student_number": raw_id,
            "student_name": clean_name,
            "email": clean_email,
            "role": "Student Portal",
            "role_type": "student",
            "institute": inst if inst in ("ICS", "IBE", "ITE") else "ICS",
            "program": payload.get("program"),
            "section": payload.get("section"),
            "password_hash": pwd_hash,
            "password_salt": pwd_salt,
            "has_password": True,
            "password_updated_at": firestore.SERVER_TIMESTAMP,
            "created_at": firestore.SERVER_TIMESTAMP,
            "updated_at": firestore.SERVER_TIMESTAMP,
        }
        clean_doc = {k: v for k, v in user_doc.items() if v is not None}
        db.collection("users").document(raw_id).set(clean_doc, merge=True)
        invalidate_cache("users")
        return {
            "student_number": raw_id,
            "student_name": clean_name,
            "email": clean_email,
            "institute": clean_doc["institute"],
        }

    @staticmethod
    def register_admin(
        db: firestore.Client,
        payload: Dict[str, Any],
        requester_admin: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """Creates an OSAS Admin account only when authorized by an Admin session or valid server auth code."""
        supplied_code = (payload.get("admin_auth_code") or "").strip()
        expected_code = (settings.ADMIN_REGISTRATION_CODE or "").strip()
        has_valid_code = bool(expected_code and supplied_code and secrets.compare_digest(supplied_code, expected_code))
        if not requester_admin and not has_valid_code:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: A valid Admin Authorization Code or signed-in OSAS Admin session is required."
            )

        clean_email = (payload.get("email") or "").strip().lower()
        clean_name = (payload.get("student_name") or "").strip()
        clean_pass = (payload.get("password") or "").strip()
        designation = (payload.get("designation") or "OSAS Administrator").strip()

        if not clean_email or "@" not in clean_email:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Valid administrative email is required.")
        if len(clean_name) < 2:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Administrator display name is required.")
        if len(clean_pass) < 6:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password must be at least 6 characters long.")

        if UserRepository.get_by_identifier(db, clean_email):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with this email address already exists."
            )

        pwd_hash, pwd_salt = hash_password(clean_pass)
        user_doc = {
            "student_number": clean_email,
            "student_name": clean_name,
            "email": clean_email,
            "role": clean_name,
            "role_type": "admin",
            "institute": "OSAS",
            "designation": designation,
            "password_hash": pwd_hash,
            "password_salt": pwd_salt,
            "has_password": True,
            "password_updated_at": firestore.SERVER_TIMESTAMP,
            "created_at": firestore.SERVER_TIMESTAMP,
            "updated_at": firestore.SERVER_TIMESTAMP,
        }
        db.collection("users").document(clean_email).set(user_doc, merge=True)
        invalidate_cache("users")
        return user_doc

    @staticmethod
    def change_password(
        db: firestore.Client,
        identifier: str,
        current_password: str = "",
        new_password: str = "",
        email: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Validates current credentials and persists a salted PBKDF2-SHA256 hash directly
        to Cloud Firestore for either a student or an admin.
        """
        clean_id = (identifier or "").strip()
        clean_email = (email or "").strip().lower() or (clean_id.lower() if "@" in clean_id else None)
        cur_pass = (current_password or "").strip()
        new_pass = (new_password or "").strip()

        user = UserRepository.resolve_live_user(
            db,
            email=clean_email,
            student_number=clean_id if clean_id and "@" not in clean_id else None,
        ) or UserRepository.get_by_identifier(db, clean_id)

        if not user:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Account not found in database."
            )

        doc_id = user.get("id") or user.get("student_number") or clean_id
        is_admin = UserRepository.is_admin_user(user)

        pass_valid = False
        if user.get("password_hash") or user.get("password"):
            pass_valid = _verify_user_secret(user, cur_pass)
        else:
            if not is_admin:
                # Account created via Gmail/OTP with no custom password set yet accepts empty or ID confirmation
                pass_valid = (cur_pass in ["", clean_id, doc_id])

        if not pass_valid:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Current password or PIN is incorrect."
            )

        if len(new_pass) < 6:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="New password must be at least 6 characters long."
            )

        pwd_hash, pwd_salt = hash_password(new_pass)
        update_payload = {
            "password_hash": pwd_hash,
            "password_salt": pwd_salt,
            "has_password": True,
            "password_updated_at": firestore.SERVER_TIMESTAMP,
            "password": firestore.DELETE_FIELD,
            "has_custom_password": firestore.DELETE_FIELD
        }
        if clean_email and not user.get("email"):
            update_payload["email"] = clean_email

        db.collection("users").document(doc_id).set(update_payload, merge=True)
        invalidate_cache("users")

        return {
            "success": True,
            "message": "Password updated successfully in database."
        }

    @staticmethod
    def sanitize_user(user: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        """Removes internal credential fields and normalizes live Firestore Student ID."""
        if not user:
            return None
        sanitized = dict(user)
        has_pwd = bool(sanitized.pop("password", None) or sanitized.pop("password_hash", None))
        sanitized.pop("password_salt", None)
        sanitized["has_password"] = has_pwd
        live_id = extract_student_id(user)
        if live_id:
            sanitized["student_number"] = live_id
            sanitized["student_id"] = live_id
        if sanitized.get("institute"):
            sanitized["institute"] = normalize_institute(sanitized["institute"])
        return sanitized

    @staticmethod
    def update_profile(
        db: firestore.Client,
        payload: Dict[str, Any],
        allow_identity_change: bool = False
    ) -> Dict[str, Any]:
        """Persists user profile edits (name, ID, institute, contacts, avatar) to Cloud Firestore."""
        clean_id = (payload.get("identifier") or "").strip()
        if not clean_id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="User identifier is required.")

        existing = UserRepository.get_by_identifier(db, clean_id)
        doc_id = (existing.get("id") if existing else None) or clean_id

        req_raw_sn = payload.get("student_number")
        if existing and req_raw_sn is not None:
            req_sn = normalize_student_number(str(req_raw_sn).strip())
            curr_sn = extract_student_id(existing) or normalize_student_number(str(existing.get("student_number") or "").strip())
            if req_sn and "@" not in req_sn and curr_sn and req_sn != curr_sn:
                if not allow_identity_change:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Students cannot reassign their Student Number. Contact OSAS for corrections."
                    )
                collision = UserRepository.get_by_identifier(db, req_sn)
                if collision and collision.get("id") != doc_id:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail=f"Student Number '{req_sn}' is already assigned to another account."
                    )

        req_raw_email = payload.get("email")
        if req_raw_email is not None and "@" in str(req_raw_email):
            new_email = str(req_raw_email).strip().lower()
            curr_email = str((existing or {}).get("email") or "").strip().lower()
            if new_email != curr_email:
                email_owner = UserRepository.get_by_identifier(db, new_email)
                if email_owner and email_owner.get("id") != doc_id:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail="Email address is already linked to another account."
                    )

        updates: Dict[str, Any] = {"updated_at": firestore.SERVER_TIMESTAMP}
        field_map = {
            "student_number": "student_number",
            "student_name": "student_name",
            "program": "program",
            "section": "section",
            "email": "email",
            "phone": "phone",
            "emergency_contact_name": "emergency_contact_name",
            "emergency_contact_phone": "emergency_contact_phone",
            "avatar_url": "avatar_url"
        }
        for src, dst in field_map.items():
            val = payload.get(src)
            if val is not None:
                if src == "avatar_url" and len(str(val)) > 750000:
                    continue
                cleaned = val.strip() if isinstance(val, str) else val
                if src == "student_number":
                    cleaned = normalize_student_number(str(cleaned))
                    if not cleaned or "@" in cleaned:
                        continue
                    if not allow_identity_change and existing:
                        continue
                if src == "email" and isinstance(cleaned, str):
                    cleaned = cleaned.lower()
                updates[dst] = cleaned

        if "student_number" in updates and existing:
            # Clear legacy alias keys if present so canonical student_number stays single source of truth
            for alias_key in ("student_id", "studentId", "studentNumber"):
                if alias_key in existing:
                    updates[alias_key] = firestore.DELETE_FIELD

        if payload.get("institute"):
            updates["institute"] = normalize_institute(payload["institute"])

        if not existing:
            updates.setdefault("student_number", payload.get("student_number") or clean_id)
            updates.setdefault("role", "Student Portal")
            updates.setdefault("role_type", "student")
            updates["created_at"] = firestore.SERVER_TIMESTAMP

        db.collection("users").document(doc_id).set(updates, merge=True)
        invalidate_cache("users")
        updated = UserRepository.get_by_identifier(db, doc_id)
        if not updated:
            now_iso = datetime.now(timezone.utc).isoformat()
            updated = {
                "id": doc_id,
                **{k: (now_iso if v is firestore.SERVER_TIMESTAMP else v) for k, v in updates.items() if v is not firestore.DELETE_FIELD},
            }
        return SessionService.sanitize_user(updated)

    @staticmethod
    def list_users(db: firestore.Client, role: Optional[str] = None) -> List[Dict[str, Any]]:
        """Lists registered student and admin users from Firestore with sanitized fields."""
        users = UserRepository.list_users(db, role=role)
        return [SessionService.sanitize_user(u) for u in users]

    @staticmethod
    def create_or_enroll_user(db: firestore.Client, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Enrolls or updates a student or administrative user in Firestore with a salted password hash."""
        ident = (payload.get("student_number") or "").strip()
        if not ident:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Student Number or Username is required.")

        role_type = str(payload.get("role_type") or "student").lower()
        is_admin_role_flag = role_type in ("admin", "prefect", "guidance")
        role_display = payload.get("designation") or ("OSAS Prefect of Discipline" if is_admin_role_flag else "Student Portal")
        inst = "OSAS" if is_admin_role_flag else normalize_institute(payload.get("institute") or "ICS")
        password_val = (payload.get("password") or "").strip()
        if not password_val or len(password_val) < 6:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Initial password / PIN must be at least 6 characters.")

        existing = UserRepository.get_by_identifier(db, ident)
        doc_id = (existing.get("id") if existing else None) or (ident.lower() if "@" in ident else ident)
        pwd_hash, pwd_salt = hash_password(password_val)

        user_doc: Dict[str, Any] = {
            "student_number": ident,
            "student_name": (payload.get("student_name") or ident).strip(),
            "role": role_display,
            "role_type": "admin" if is_admin_role_flag else "student",
            "institute": inst,
            "email": ((payload.get("email") or (ident if "@" in ident else "")).strip().lower()) or None,
            "program": payload.get("program"),
            "section": payload.get("section"),
            "designation": payload.get("designation"),
            "password_hash": pwd_hash,
            "password_salt": pwd_salt,
            "has_password": True,
            "password": firestore.DELETE_FIELD,
            "password_updated_at": firestore.SERVER_TIMESTAMP,
            "updated_at": firestore.SERVER_TIMESTAMP
        }
        if not existing:
            user_doc["created_at"] = firestore.SERVER_TIMESTAMP

        # Clean None fields so merge doesn't erase unless intentionally empty
        clean_doc = {k: v for k, v in user_doc.items() if v is not None}
        db.collection("users").document(doc_id).set(clean_doc, merge=True)
        invalidate_cache("users")
        saved = UserRepository.get_by_identifier(db, doc_id)
        if not saved:
            now_iso = datetime.now(timezone.utc).isoformat()
            saved = {
                "id": doc_id,
                **{k: (now_iso if v is firestore.SERVER_TIMESTAMP else v) for k, v in clean_doc.items() if v is not firestore.DELETE_FIELD},
            }
        return SessionService.sanitize_user(saved)

    @staticmethod
    def _mask_email(email: str) -> str:
        if "@" not in email:
            return "***"
        local, domain = email.split("@", 1)
        masked_local = local[0] + ("***" if len(local) > 1 else "") + (local[-1] if len(local) > 3 else "")
        return f"{masked_local}@{domain}"

    @staticmethod
    def initiate_password_reset(
        db: firestore.Client,
        identifier: str,
        email_override: Optional[str] = None
    ) -> Dict[str, Any]:
        """Generates a 6-digit password reset OTP and dispatches it to the user's email."""
        clean_id = (identifier or "").strip()
        if not clean_id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Student Number or email is required.")

        user = UserRepository.get_by_identifier(db, clean_id)
        if not user:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"No registered account found for '{clean_id}'."
            )

        # Never fall back to caller-supplied email_override; only send reset OTP to registered account email
        target_email = (
            (user.get("email") if user else None)
            or (clean_id if "@" in clean_id else None)
        )
        if not target_email or "@" not in target_email:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No verified email address is linked to this account. Please contact OSAS to update your registered email."
            )

        otp = f"{secrets.randbelow(900000) + 100000}"
        salt = secrets.token_hex(8)
        otp_hash = hashlib.sha256(f"{otp}:{salt}".encode("utf-8")).hexdigest()
        temp_token = f"pwd_reset_{int(time.time() * 1000)}_{secrets.token_hex(8)}"
        expires_at = int(time.time()) + 300
        doc_key = (user.get("id") if user else None) or (user.get("student_number") if user else None) or clean_id

        TwoFactorRepository.create_challenge(db, {
            "temp_token": temp_token,
            "purpose": "password_reset",
            "otp_hash": otp_hash,
            "salt": salt,
            "user_identifier": doc_key,
            "target_email": target_email,
            "expires_at": expires_at,
            "attempts_left": 3,
            "resend_count": 0,
            "last_sent_at": int(time.time())
        })

        display_name = (user.get("student_name") if user else None) or clean_id
        EmailService.send_2fa_otp(target_email, otp, user_name=f"{display_name} (Password Reset)")

        return {
            "success": True,
            "temp_token": temp_token,
            "masked_email": SessionService._mask_email(target_email),
            "user_identifier": doc_key,
            "expires_in_seconds": 300,
            "message": f"A 6-digit password reset code has been sent to {SessionService._mask_email(target_email)}."
        }

    @staticmethod
    def complete_password_reset(
        db: firestore.Client,
        temp_token: str,
        otp: str,
        new_password: str
    ) -> Dict[str, Any]:
        """Verifies the password reset OTP and saves the new plain-text test password to Firestore."""
        challenge = TwoFactorRepository.get_challenge(db, temp_token)
        if not challenge or challenge.get("purpose") != "password_reset":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Password reset session is invalid or has expired."
            )

        if int(time.time()) > int(challenge.get("expires_at", 0)):
            TwoFactorRepository.consume_challenge(db, temp_token)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Reset code has expired. Please request a new code."
            )

        attempts_left = int(challenge.get("attempts_left", 0))
        if attempts_left <= 0:
            TwoFactorRepository.consume_challenge(db, temp_token)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Maximum verification attempts exceeded. Please request a new reset code."
            )

        salt = challenge.get("salt", "")
        candidate_hash = hashlib.sha256(f"{otp.strip()}:{salt}".encode("utf-8")).hexdigest()
        if not secrets.compare_digest(candidate_hash, challenge.get("otp_hash", "")):
            remaining = TwoFactorRepository.decrement_attempts(db, temp_token)
            if remaining <= 0:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Maximum verification attempts exceeded. Please request a new reset code."
                )
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid verification code. {remaining} attempt(s) remaining."
            )

        if len(new_password.strip()) < 6:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="New password must be at least 6 characters."
            )

        doc_key = challenge.get("user_identifier")
        pwd_hash, pwd_salt = hash_password(new_password.strip())
        db.collection("users").document(doc_key).set({
            "password_hash": pwd_hash,
            "password_salt": pwd_salt,
            "has_password": True,
            "password_updated_at": firestore.SERVER_TIMESTAMP,
            "password": firestore.DELETE_FIELD,
            "has_custom_password": firestore.DELETE_FIELD
        }, merge=True)
        invalidate_cache("users")

        TwoFactorRepository.consume_challenge(db, temp_token)
        return {
            "success": True,
            "message": "Your password has been reset in Cloud Firestore. You may now log in."
        }

    @staticmethod
    def verify_google_id_token(id_token: str, provider: str = "auto") -> Dict[str, Any]:
        """Verifies a Firebase or Google OAuth2 ID token and returns normalized verified claims."""
        token_str = (id_token or "").strip()
        if not token_str:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing Google ID token.")

        claims: Optional[Dict[str, Any]] = None
        last_err: Optional[Exception] = None
        prov = (provider or "auto").strip().lower()

        if prov in ("firebase", "auto"):
            try:
                from firebase_admin import auth as fb_auth
                from app.core.firebase import init_firebase
                init_firebase()
                claims = fb_auth.verify_id_token(token_str, check_revoked=False)
            except Exception as exc:
                last_err = exc
                if prov == "firebase":
                    claims = None

        if claims is None and prov in ("google", "google_gis", "auto") and settings.GOOGLE_CLIENT_ID:
            try:
                from google.oauth2 import id_token as google_id_token
                from google.auth.transport import requests as google_requests
                claims = google_id_token.verify_oauth2_token(
                    token_str,
                    google_requests.Request(),
                    settings.GOOGLE_CLIENT_ID
                )
            except Exception as exc:
                last_err = exc
                claims = None

        if not claims:
            logger.warning(f"[Auth] Google/Firebase ID token verification failed: {last_err}")
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired Google sign-in token. Please try again."
            )

        email = str(claims.get("email") or "").strip().lower()
        if not email or "@" not in email or claims.get("email_verified") is not True:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Google account email must be verified before signing in."
            )

        return {
            "email": email,
            "name": str(claims.get("name") or "").strip(),
            "sub": str(claims.get("sub") or claims.get("uid") or "").strip()
        }
