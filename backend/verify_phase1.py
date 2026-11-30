"""
SafeTrack - Phase 1 Firebase & Firestore Verification Script
Tests:
1. Python environment and required packages
2. Detection and structure of serviceAccountKey.json
3. Firebase Admin SDK initialization
4. Firestore connection, write, read, and cleanup test
"""

import sys
import os
import json
from pathlib import Path

# Add backend directory to sys.path
backend_dir = Path(__file__).parent.resolve()
sys.path.insert(0, str(backend_dir))

def print_status(step: str, status: str, message: str):
    icon = "[OK]" if status == "SUCCESS" else "[WAIT]" if status == "PENDING" else "[FAIL]"
    print(f"{icon} {step}: {message}")

def verify():
    print("\n" + "="*60)
    print("SafeTrack - Phase 1 Firebase & Cloud Firestore Check")
    print("="*60 + "\n")

    # 1. Check Python packages
    try:
        import firebase_admin
        from firebase_admin import credentials, firestore
        print_status("1. Dependencies", "SUCCESS", f"firebase-admin {firebase_admin.__version__} is installed.")
    except ImportError as e:
        print_status("1. Dependencies", "FAIL", f"Missing dependency: {e}")
        return False

    # 2. Check serviceAccountKey.json
    from firebase_client import get_service_account_path
    key_path = get_service_account_path()
    
    if not key_path.exists():
        print_status(
            "2. Service Account Key", 
            "PENDING", 
            f"Not found at '{key_path.name}'. Awaiting key file from Firebase Console."
        )
        print("\n--> Next Action for User:")
        print("    1. In Firebase Console (Project Settings > Service accounts), click 'Generate new private key'.")
        print(f"    2. Save the downloaded JSON file as:\n       '{key_path}'\n")
        return False

    try:
        with open(key_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        project_id = data.get("project_id", "Unknown")
        client_email = data.get("client_email", "Unknown")
        print_status(
            "2. Service Account Key", 
            "SUCCESS", 
            f"Valid key found! Project: '{project_id}', Service Account: '{client_email}'"
        )
    except Exception as e:
        print_status("2. Service Account Key", "FAIL", f"Invalid JSON key file: {e}")
        return False

    # 3. Test Firebase Admin SDK initialization & Firestore ping
    try:
        from firebase_client import get_db
        db = get_db()
        print_status("3. Firebase Admin SDK", "SUCCESS", "App initialized successfully.")
        
        # Test Firestore round-trip write/read/delete
        test_ref = db.collection("_safetrack_init_check").document("phase1_probe")
        test_ref.set({"status": "ready", "region": "asia-southeast1", "timestamp": firestore.SERVER_TIMESTAMP})
        doc = test_ref.get()
        if doc.exists:
            test_ref.delete()
            print_status("4. Cloud Firestore Ping", "SUCCESS", "Read/Write probe verified in Cloud Firestore.")
            print("\n" + "="*60)
            print("ALL PHASE 1 CHECKS PASSED! Ready for Phase 2.")
            print("="*60 + "\n")
            return True
        else:
            print_status("4. Cloud Firestore Ping", "FAIL", "Document probe was not retrieved.")
            return False
    except Exception as e:
        print_status("3. Firestore Connection", "FAIL", f"Connection error: {e}")
        return False

if __name__ == "__main__":
    success = verify()
    sys.exit(0 if success else 1)
