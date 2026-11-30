"""
SafeTrack - Firebase Admin SDK & Cloud Firestore Client Provider
Handles credentials lookup, automatic clock-drift compensation, and dependency injection.
"""

import os
import json
import datetime
import email.utils
import urllib.request
from pathlib import Path
import firebase_admin
from firebase_admin import credentials, firestore
import google.auth._helpers
from app.core.config import settings

_clock_skew_applied = False

def apply_clock_skew_fix():
    """Adjusts google-auth utcnow if host machine clock is skewed."""
    global _clock_skew_applied
    if _clock_skew_applied:
        return
        
    try:
        req = urllib.request.Request("https://www.google.com", method="HEAD")
        with urllib.request.urlopen(req, timeout=3) as resp:
            date_str = resp.headers.get("Date")
            if date_str:
                server_time = email.utils.parsedate_to_datetime(date_str).astimezone(datetime.timezone.utc).replace(tzinfo=None)
                local_utc = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
                skew = server_time - local_utc
                if abs(skew.total_seconds()) > 120:
                    orig_utcnow = google.auth._helpers.utcnow
                    google.auth._helpers.utcnow = lambda: orig_utcnow() + skew
    except Exception:
        pass
    finally:
        _clock_skew_applied = True

def get_service_account_path() -> Path:
    """Finds serviceAccountKey.json in configured or default locations."""
    env_path = settings.FIREBASE_CREDENTIALS_PATH
    if env_path:
        p = Path(env_path)
        if p.exists():
            return p.resolve()
            
    candidates = [
        Path.cwd() / "serviceAccountKey.json",
        Path.cwd() / "backend" / "serviceAccountKey.json",
        Path(__file__).resolve().parent.parent.parent.parent / "serviceAccountKey.json",
        Path(__file__).resolve().parent.parent.parent / "serviceAccountKey.json",
    ]
    for candidate in candidates:
        if candidate.exists():
            return candidate.resolve()
            
    return Path.cwd() / "serviceAccountKey.json"

_firebase_app = None
_firestore_db = None

def init_firebase() -> firebase_admin.App:
    """Initializes the Firebase Admin SDK singleton supporting file paths or JSON environment variables."""
    global _firebase_app
    if _firebase_app is None:
        apply_clock_skew_fix()
        raw_json = os.environ.get("FIREBASE_CREDENTIALS_JSON")
        if raw_json:
            try:
                cert_dict = json.loads(raw_json)
                cred = credentials.Certificate(cert_dict)
                _firebase_app = firebase_admin.initialize_app(cred)
                return _firebase_app
            except Exception as e:
                print(f"[SafeTrack Backend Warning] Failed to parse FIREBASE_CREDENTIALS_JSON: {e}")

        key_path = get_service_account_path()
        if not key_path.exists():
            raise FileNotFoundError(
                f"Firebase service account key not found at '{key_path}'. "
                "Ensure 'serviceAccountKey.json' exists in the project root or set FIREBASE_CREDENTIALS_JSON."
            )
        cred = credentials.Certificate(str(key_path))
        _firebase_app = firebase_admin.initialize_app(cred)
    return _firebase_app

def get_db() -> firestore.firestore.Client:
    """Provides the Cloud Firestore client singleton."""
    global _firestore_db
    if _firestore_db is None:
        init_firebase()
        _firestore_db = firestore.client()
    return _firestore_db
