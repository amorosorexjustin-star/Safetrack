"""
SafeTrack - Database Seeder & Mock Data Reset Script
Colegio de Montalban (CdM) - Disciplinary Incident & Grievance Tracking System

Populates Cloud Firestore with realistic students, handbook records, active/resolved cases,
community service sanctions, RA 10627 anti-bullying incidents, appointments, and notifications.

Usage:
    python backend/scripts/seed_data.py          # Seeds initial demo data
    python backend/scripts/seed_data.py --reset  # Clears demo data and re-seeds cleanly
"""

import sys
import argparse
from pathlib import Path
from datetime import datetime, timezone, timedelta

# Ensure backend root is on Python sys.path
backend_path = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(backend_path))

from app.core.firebase import init_firebase, get_db

COLLECTIONS_TO_SEED = [
    "disciplinary_cases",
    "appointments",
    "notifications",
    "good_moral_requests",
    "audit_logs"
]

# Dummy student accounts removed so real Firestore student accounts are never overwritten or polluted.
SAMPLE_STUDENTS = []

SAMPLE_CASES = [
    {
        "id": "CDM-2026-001",
        "student_number": "22-04518",
        "studentName": "Juan Carlos Reyes",
        "student_name": "Juan Carlos Reyes",
        "studentNumber": "22-04518",
        "institute": "IBE",
        "classification": "Article VI, Sec 4.1 — Campus Loitering",
        "date": "2026-10-14",
        "location": "Main Building Corridor 2F",
        "description": "Student stayed in the hallway making excessive noise during active class hours.",
        "complainant": "Prof. Eduardo Santos",
        "is_anonymous": False,
        "isAnonymous": False,
        "is_anonymous_to_public": False,
        "isAnonymousToPublic": False,
        "masked_alias": None,
        "maskedAlias": None,
        "actual_student_number": "22-04518",
        "actual_student_name": "Juan Carlos Reyes",
        "guidance_endorsed": False,
        "guidanceEndorsed": False,
        "status": "Resolved",
        "sanction_notes": "First warning issued. Student attended verbal reprimand session.",
        "sanctions": [
            {
                "id": "SANC-001",
                "sanction_type": "Written Reprimand",
                "required_hours": 0.0,
                "rendered_hours": 0.0,
                "supervisor_signoff": "Prefect of Discipline",
                "status": "Completed",
                "notes": "Student signed compliance agreement.",
                "completed_at": "2026-10-18T10:00:00Z",
                "created_at": "2026-10-14T14:00:00Z"
            }
        ],
        "attachments": [],
        "created_at": "2026-10-14T09:30:00Z",
        "updated_at": "2026-10-18T10:00:00Z"
    },
    {
        "id": "CDM-2026-002",
        "student_number": "21-09812",
        "studentName": "Kenneth Bryan Lim",
        "student_name": "Kenneth Bryan Lim",
        "studentNumber": "21-09812",
        "institute": "ICS",
        "classification": "Article VI, Sec 4.8 — Campus Property Vandalism",
        "date": "2026-11-05",
        "location": "Library Study Hall East",
        "description": "Carved graffiti markings into study carrel wooden desk.",
        "complainant": "Chief Librarian Ramos",
        "is_anonymous": False,
        "isAnonymous": False,
        "is_anonymous_to_public": False,
        "isAnonymousToPublic": False,
        "masked_alias": None,
        "maskedAlias": None,
        "actual_student_number": "21-09812",
        "actual_student_name": "Kenneth Bryan Lim",
        "guidance_endorsed": True,
        "guidanceEndorsed": True,
        "status": "Resolved",
        "sanction_notes": "Assigned 10 hours of campus library assistance.",
        "sanctions": [
            {
                "id": "SANC-002",
                "sanction_type": "Community Service",
                "required_hours": 10.0,
                "rendered_hours": 4.0,
                "supervisor_signoff": "Chief Librarian Ramos",
                "status": "In Progress",
                "notes": "Rendered 4 hours on Nov 12. 6 hours remaining.",
                "completed_at": None,
                "created_at": "2026-11-05T11:00:00Z"
            }
        ],
        "attachments": [],
        "created_at": "2026-11-05T10:00:00Z",
        "updated_at": "2026-11-12T16:00:00Z"
    },
    {
        "id": "CDM-2026-003",
        "student_number": "24-03114",
        "studentName": "Bea Marie Bautista",
        "student_name": "Bea Marie Bautista",
        "studentNumber": "24-03114",
        "institute": "ICS",
        "classification": "Article VI, Sec 4.12 — Republic Act No. 10627 Cyberbullying",
        "date": "2026-11-15",
        "location": "College Discord / Social Media",
        "description": "Repeated targeted derogatory comments posted in student group chat.",
        "complainant": "Student Affairs Council",
        "is_anonymous": False,
        "isAnonymous": False,
        "is_anonymous_to_public": False,
        "isAnonymousToPublic": False,
        "masked_alias": None,
        "maskedAlias": None,
        "actual_student_number": "24-03114",
        "actual_student_name": "Bea Marie Bautista",
        "guidance_endorsed": True,
        "guidanceEndorsed": True,
        "status": "Investigation",
        "sanction_notes": "Case under active Prefect inquiry per RA 10627 Anti-Bullying Protocol.",
        "is_bullying": True,
        "isBullying": True,
        "bullying_category": "Cyberbullying",
        "bullyingCategory": "Cyberbullying",
        "target_student_number": "24-09075",
        "targetStudentNumber": "24-09075",
        "ra_10627_flag": True,
        "ra10627Flag": True,
        "sanctions": [],
        "attachments": [],
        "created_at": "2026-11-15T13:45:00Z",
        "updated_at": "2026-11-15T13:45:00Z"
    },
    {
        "id": "CDM-2026-004",
        "student_number": "Anonymous Montalbano #7821",
        "studentName": "Anonymous Montalbano #7821",
        "studentNumber": "Anonymous Montalbano #7821",
        "institute": "ICS",
        "classification": "Article VI, Sec 4.3 — Uniform Violation & Card Sharing",
        "date": "2026-11-18",
        "location": "Gate 1 Turnstile",
        "description": "Student passed borrowed RFID entrance card to another student at the entrance.",
        "complainant": "Security Office Guard Tan",
        "is_anonymous": True,
        "isAnonymous": True,
        "is_anonymous_to_public": True,
        "isAnonymousToPublic": True,
        "masked_alias": "Anonymous Montalbano #7821",
        "maskedAlias": "Anonymous Montalbano #7821",
        "actual_student_number": "24-09075",
        "actual_student_name": "Lance A. Daiz",
        "guidance_endorsed": False,
        "guidanceEndorsed": False,
        "status": "Pending",
        "sanction_notes": None,
        "sanctions": [],
        "attachments": [],
        "created_at": "2026-11-18T08:15:00Z",
        "updated_at": "2026-11-18T08:15:00Z"
    }
]

SAMPLE_APPOINTMENTS = [
    {
        "id": "APT-2026-0001",
        "type": "Face-to-Face",
        "office": "Office of the Prefect of Discipline",
        "category": "Disciplinary Inquiry",
        "date": "2026-11-26",
        "slot": "09:00 AM - 10:00 AM",
        "student_number": "21-09812",
        "studentNumber": "21-09812",
        "student_name": "Kenneth Bryan Lim",
        "studentName": "Kenneth Bryan Lim",
        "notes": "Consultation regarding community service hours log.",
        "status": "Confirmed",
        "created": "2026-11-20 09:00 AM",
        "created_at": "2026-11-20T09:00:00Z",
        "updated_at": "2026-11-20T09:00:00Z"
    },
    {
        "id": "APT-2026-0002",
        "type": "Face-to-Face",
        "office": "Guidance and Counseling Center",
        "category": "Behavioral Counseling",
        "date": "2026-11-27",
        "slot": "01:00 PM - 02:00 PM",
        "student_number": "24-03114",
        "studentNumber": "24-03114",
        "student_name": "Bea Marie Bautista",
        "studentName": "Bea Marie Bautista",
        "notes": "Endorsed guidance conference.",
        "status": "Confirmed",
        "created": "2026-11-21 02:00 PM",
        "created_at": "2026-11-21T14:00:00Z",
        "updated_at": "2026-11-21T14:00:00Z"
    }
]

SAMPLE_NOTIFICATIONS = [
    {
        "id": "notif_seed_001",
        "target_role": "student",
        "targetRole": "student",
        "student_number": "24-09075",
        "studentNumber": "24-09075",
        "title": "Clearance Status: Exemplary",
        "message": "Your institutional discipline record is verified. You are cleared for Good Moral Certificate application.",
        "type": "clearance",
        "target_id": "24-09075",
        "read": False,
        "timestamp": int(datetime.now(timezone.utc).timestamp() * 1000),
        "time_ago": "Just now",
        "timeAgo": "Just now",
        "created_at": datetime.now(timezone.utc).isoformat()
    },
    {
        "id": "notif_seed_002",
        "target_role": "student",
        "targetRole": "student",
        "student_number": "21-09812",
        "studentNumber": "21-09812",
        "title": "Sanction Hours Recorded",
        "message": "Chief Librarian Ramos logged 4.0 hours of library assistance. 6.0 hours remaining.",
        "type": "sanction",
        "target_id": "CDM-2026-002",
        "read": True,
        "timestamp": int(datetime.now(timezone.utc).timestamp() * 1000) - 86400000,
        "time_ago": "1 day ago",
        "timeAgo": "1 day ago",
        "created_at": (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    }
]

def seed_database(reset: bool = False):
    print("=" * 65)
    print(" SafeTrack - CdM Disciplinary & Grievance Database Seeder")
    print("=" * 65)
    
    init_firebase()
    db = get_db()
    
    if reset:
        print("[!] Reset flag detected. Cleaning existing test records...")
        for col_name in COLLECTIONS_TO_SEED:
            docs = list(db.collection(col_name).stream())
            if docs:
                batch = db.batch()
                count = 0
                for doc in docs:
                    batch.delete(doc.reference)
                    count += 1
                batch.commit()
                print(f"    - Purged {count} documents from '{col_name}'")
            else:
                print(f"    - '{col_name}' was already empty.")
        print("[OK] Reset complete.\n")
        
    print("[*] Seeding sample students into 'users'...")
    batch = db.batch()
    for s in SAMPLE_STUDENTS:
        ref = db.collection("users").document(s["student_number"])
        batch.set(ref, s)
    batch.commit()
    print(f"    - Seeded {len(SAMPLE_STUDENTS)} student profiles.")
    
    print("[*] Seeding disciplinary cases into 'disciplinary_cases'...")
    batch = db.batch()
    for c in SAMPLE_CASES:
        ref = db.collection("disciplinary_cases").document(c["id"])
        batch.set(ref, c)
    batch.commit()
    print(f"    - Seeded {len(SAMPLE_CASES)} disciplinary dockets (Loitering, Vandalism, Bullying, Anonymous).")
    
    print("[*] Seeding consultation appointments into 'appointments'...")
    batch = db.batch()
    for a in SAMPLE_APPOINTMENTS:
        ref = db.collection("appointments").document(a["id"])
        batch.set(ref, a)
    batch.commit()
    print(f"    - Seeded {len(SAMPLE_APPOINTMENTS)} consultation schedules.")
    
    print("[*] Seeding system alerts into 'notifications'...")
    batch = db.batch()
    for n in SAMPLE_NOTIFICATIONS:
        ref = db.collection("notifications").document(n["id"])
        batch.set(ref, n)
    batch.commit()
    print(f"    - Seeded {len(SAMPLE_NOTIFICATIONS)} system notifications.")
    
    print("\n" + "=" * 65)
    print("[SUCCESS] SafeTrack database successfully seeded and demo-ready!")
    print("=" * 65)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="SafeTrack Database Seeder")
    parser.add_argument("--reset", action="store_true", help="Clear collections before seeding")
    args = parser.parse_args()
    seed_database(reset=args.reset)
