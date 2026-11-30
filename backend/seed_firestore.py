"""
SafeTrack - Firestore Database Seeder
Uploads:
1. All 57 Colegio de Montalban Student Handbook Offenses (read directly from app.js)
2. Starter student & admin accounts in the 'users' collection
3. System counter document for 2026 sequential auto-IDs
"""

import sys
import re
import json
from pathlib import Path
from datetime import datetime, timezone

# Add backend directory to path
backend_path = Path(__file__).resolve().parent
sys.path.insert(0, str(backend_path))

from app.core.firebase import get_db
from app.repositories.handbook_repository import HandbookRepository
from app.repositories.user_repository import UserRepository
from google.cloud import firestore

SEED_USERS = [
    {
        "student_number": "guidance@cdm.edu.ph",
        "email": "guidance@cdm.edu.ph",
        "student_name": "Guidance Counselor Desk",
        "role": "Guidance Counselor Desk",
        "role_type": "guidance",
        "institute": "Guidance Office",
        "designation": "Guidance & Counseling Center",
        "password": "cdm_guidance_2024"
    }
]

def load_handbook_from_app_js() -> list:
    app_js_path = backend_path.parent / "app.js"
    with open(app_js_path, "r", encoding="utf-8", errors="ignore") as f:
        content = f.read()
        
    match = re.search(r'const\s+HANDBOOK_OFFENSES\s*=\s*(\[.*?\]);', content, re.DOTALL)
    if not match:
        raise ValueError("Could not extract HANDBOOK_OFFENSES from app.js")
        
    raw_json = match.group(1)
    offenses = json.loads(raw_json)
    return offenses

def seed_database():
    print("\n" + "="*60)
    print("SafeTrack - Cloud Firestore Database Seeder")
    print("="*60 + "\n")
    
    db = get_db()
    
    # 1. Seed Handbook Offenses
    print("1. Loading handbook offenses from app.js...")
    offenses = load_handbook_from_app_js()
    print(f"   Extracted {len(offenses)} offenses.")
    
    print("   Uploading to Firestore 'handbook_offenses' collection...")
    seeded_count = HandbookRepository.seed_offenses(db, offenses)
    print(f"   [OK] Successfully saved {seeded_count} handbook offenses.")
    
    # 2. Seed Users
    print("\n2. Seeding starter student and admin accounts...")
    for user in SEED_USERS:
        UserRepository.upsert_user(db, user)
        num = user.get("student_number")
        name = user.get("student_name")
        role = user.get("role_type")
        inst = user.get("institute")
        print(f"   [OK] User: {num:<22} | {name:<32} | {role:<8} | {inst}")
        
    # 3. Seed System Counters (Counters for 2026)
    print("\n3. Initializing system counters...")
    current_year = datetime.now(timezone.utc).year
    counter_ref = db.collection("system_counters").document(f"counters_{current_year}")
    snap = counter_ref.get()
    if not snap.exists:
        counter_ref.set({
            "year": current_year,
            "last_case": 0,
            "last_appointment": 0,
            "last_quick_help": 0,
            "last_audit_log": 0,
            "created_at": firestore.SERVER_TIMESTAMP,
            "updated_at": firestore.SERVER_TIMESTAMP
        })
        print(f"   [OK] Created system_counters/counters_{current_year}")
    else:
        print(f"   [OK] system_counters/counters_{current_year} already initialized.")
        
    print("\n" + "="*60)
    print("DATABASE SEEDING COMPLETE!")
    print(f"Seeded: {len(offenses)} handbook offenses | {len(SEED_USERS)} users | 1 counter doc")
    print("="*60 + "\n")

if __name__ == "__main__":
    seed_database()
