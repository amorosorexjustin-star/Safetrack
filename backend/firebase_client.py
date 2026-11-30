"""
SafeTrack - Firebase Admin SDK & Cloud Firestore Client
Initializes connection to Cloud Firestore in region 'asia-southeast1'.
Includes automatic clock skew compensation to ensure reliable OAuth authentication
even if the host machine clock has drifted.
"""

import os
import datetime
import email.utils
import urllib.request
from pathlib import Path
from dotenv import load_dotenv
import firebase_admin
from firebase_admin import credentials, firestore
import google.auth._helpers

# Load environment variables from .env if present
load_dotenv()

# Automatic clock skew compensation for Google Auth JWT tokens
_clock_skew_applied = False

def apply_clock_skew_fix():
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
                
                # If skew is greater than 2 minutes, apply adjustment
                if abs(skew.total_seconds()) > 120:
                    orig_utcnow = google.auth._helpers.utcnow
                    google.auth._helpers.utcnow = lambda: orig_utcnow() + skew
    except Exception:
        # Fall back to local clock if offline or unreachable
        pass
    finally:
        _clock_skew_applied = True

# Resolve service account key path
def get_service_account_path() -> Path:
    env_path = os.getenv("FIREBASE_CREDENTIALS_PATH")
    if env_path:
        p = Path(env_path)
        if p.exists():
            return p.resolve()
    
    # Check default expected locations
    candidates = [
        Path.cwd() / "serviceAccountKey.json",
        Path.cwd() / "backend" / "serviceAccountKey.json",
        Path(__file__).parent / "serviceAccountKey.json",
        Path(__file__).parent.parent / "serviceAccountKey.json",
    ]
    for candidate in candidates:
        if candidate.exists():
            return candidate.resolve()
            
    return Path.cwd() / "serviceAccountKey.json"

_firebase_app = None
_firestore_db = None

def get_firebase_app() -> firebase_admin.App:
    global _firebase_app
    if _firebase_app is None:
        apply_clock_skew_fix()
        
        key_path = get_service_account_path()
        if not key_path.exists():
            raise FileNotFoundError(
                f"Firebase service account key not found at '{key_path}'.\n"
                "Please place 'serviceAccountKey.json' in the project directory."
            )
        cred = credentials.Certificate(str(key_path))
        _firebase_app = firebase_admin.initialize_app(cred)
    return _firebase_app

def get_db() -> firestore.firestore.Client:
    global _firestore_db
    if _firestore_db is None:
        get_firebase_app()
        _firestore_db = firestore.client()
    return _firestore_db
