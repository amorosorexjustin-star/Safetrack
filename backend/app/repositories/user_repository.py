"""
SafeTrack - User & Account Firestore Repository
Manages user profiles and accounts in the 'users' collection.
"""

import re
from typing import Optional, List, Dict, Any
from google.cloud import firestore
from app.core.cache import cache_get, cache_set, invalidate_cache

USERS_COLLECTION = "users"
_LEGACY_ID_RE = re.compile(r"^20(\d{2})-(\d{4,5})-CM-0$", re.IGNORECASE)

def normalize_student_number(value: str) -> str:
    """Normalizes legacy 20YY-XXXXX-CM-0 student numbers to school XX-XXXXX format."""
    clean = (value or "").strip()
    m = _LEGACY_ID_RE.match(clean)
    if m:
        return f"{m.group(1)}-{m.group(2).zfill(5)}"
    return clean

def extract_student_id(user_data: Optional[Dict[str, Any]]) -> str:
    """
    Resolves the live Student ID from a Firestore user document.
    Supports manual Firestore edits to any of: student_id, studentId, student_number, studentNumber.
    """
    if not user_data:
        return ""
    doc_id = str(user_data.get("id") or "").strip()
    raw_fields = [
        str(user_data.get("student_id") or "").strip(),
        str(user_data.get("studentId") or "").strip(),
        str(user_data.get("studentNumber") or "").strip(),
        str(user_data.get("student_number") or "").strip(),
    ]
    valid = [normalize_student_number(v) for v in raw_fields if v and "@" not in v]
    if not valid:
        return ""
    # If doc_id matches an older canonical student_number while another ID field was manually updated in Firestore, prefer the updated value
    for v in valid:
        if doc_id and v != doc_id:
            return v
    return valid[0]

class UserRepository:
    @staticmethod
    def is_admin_user(user_data: Optional[Dict[str, Any]]) -> bool:
        if not user_data:
            return False
        role_type = str(user_data.get("role_type") or user_data.get("roleType") or "").strip().lower()
        return role_type in ("admin", "guidance", "prefect")

    @staticmethod
    def get_by_identifier(db: firestore.Client, identifier: str) -> Optional[Dict[str, Any]]:
        """
        Retrieves a user by document ID, student_id/studentId, student_number/studentNumber, uid, or email.
        Performs case-insensitive normalization for email identifiers.
        """
        clean_id = (identifier or "").strip()
        if not clean_id:
            return None
        candidates = []
        for c in (
            clean_id,
            normalize_student_number(clean_id),
            clean_id.lower() if "@" in clean_id else None,
        ):
            if c and c not in candidates:
                candidates.append(c)

        for cand in candidates:
            doc = db.collection(USERS_COLLECTION).document(cand).get()
            if doc.exists:
                data = doc.to_dict() or {}
                data["id"] = doc.id
                return data

        fields = ("email", "uid", "student_id", "studentId", "student_number", "studentNumber")
        for cand in candidates:
            for field in fields:
                docs = list(db.collection(USERS_COLLECTION).where(field, "==", cand).limit(1).stream())
                if docs:
                    d = docs[0]
                    data = d.to_dict() or {}
                    data["id"] = d.id
                    return data

        # Final case-insensitive email match scan only when identifier looks like an email
        if "@" in clean_id:
            low = clean_id.lower()
            for doc in db.collection(USERS_COLLECTION).stream():
                d = doc.to_dict() or {}
                em = str(d.get("email") or "").strip().lower()
                sn = str(d.get("student_number") or d.get("studentNumber") or "").strip().lower()
                if doc.id.lower() == low or em == low or sn == low:
                    d["id"] = doc.id
                    return d

        return None

    @staticmethod
    def resolve_live_user(
        db: firestore.Client,
        *,
        email: Optional[str] = None,
        uid: Optional[str] = None,
        student_number: Optional[str] = None
    ) -> Optional[Dict[str, Any]]:
        """
        Resolves the authoritative Firestore user doc using stable authenticated email/UID first,
        then falling back to student_number/studentId. Ensures manual Firestore ID edits reflect live.
        """
        for lookup in (email, uid, student_number):
            if lookup and str(lookup).strip():
                found = UserRepository.get_by_identifier(db, str(lookup).strip())
                if found:
                    return found
        return None

    @staticmethod
    def upsert_user(db: firestore.Client, user_data: Dict[str, Any]) -> Dict[str, Any]:
        """Creates or updates a user document."""
        doc_id = (
            user_data.get("student_number")
            or user_data.get("studentNumber")
            or user_data.get("student_id")
            or user_data.get("studentId")
            or user_data.get("email")
        )
        if not doc_id:
            raise ValueError("User must have student_number or email as identifier")

        doc_ref = db.collection(USERS_COLLECTION).document(str(doc_id).strip())
        user_data["updated_at"] = firestore.SERVER_TIMESTAMP
        doc_ref.set(user_data, merge=True)
        invalidate_cache("users")
        return user_data

    @staticmethod
    def list_users(db: firestore.Client, role: Optional[str] = None) -> List[Dict[str, Any]]:
        cache_key = role or "__all__"
        cached = cache_get("users", cache_key)
        if cached is not None:
            return cached

        query = db.collection(USERS_COLLECTION)
        if role:
            query = query.where("role_type", "==", role)
        
        users = []
        for doc in query.stream():
            d = doc.to_dict()
            d["id"] = doc.id
            users.append(d)
        cache_set("users", cache_key, users)
        return users
