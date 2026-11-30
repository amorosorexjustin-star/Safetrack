"""
SafeTrack - Disciplinary Cases Seeder
Uploads the 6 starter cases from app.js into Cloud Firestore 'disciplinary_cases' collection.
"""

import sys
import re
from pathlib import Path
from datetime import datetime, timezone

backend_path = Path(__file__).resolve().parent
sys.path.insert(0, str(backend_path))

from app.core.firebase import get_db

INITIAL_CASES = [
    {
        "id": "CDM-2024-001",
        "student_number": "22-01492",
        "student_name": "Christian Reyes",
        "studentNumber": "22-01492",
        "studentName": "Christian Reyes",
        "institute": "ICS",
        "classification": "Article VI, Sec 4.56 — AI Tool Misuse & Generative Academic Fraud",
        "date": "2024-09-14",
        "location": "ICS Computer Lab 3",
        "description": "Uncredited code submission and unauthorized collaboration detected during 3rd Year Midterm Systems Analysis examination.",
        "complainant": "Prof. M. Santos (Faculty)",
        "is_anonymous": False,
        "isAnonymous": False,
        "is_anonymous_to_public": False,
        "isAnonymousToPublic": False,
        "guidance_endorsed": True,
        "guidanceEndorsed": True,
        "status": "Resolved",
        "sanction_notes": "Formal reprimand issued; completed 10 hours laboratory assistant duty; grade penalty applied. Case resolved and cleared.",
        "sanctionNotes": "Formal reprimand issued; completed 10 hours laboratory assistant duty; grade penalty applied. Case resolved and cleared."
    },
    {
        "id": "CDM-2024-002",
        "student_number": "Anonymous Montalbano #4812",
        "student_name": "Anonymous Montalbano #4812",
        "studentNumber": "Anonymous Montalbano #4812",
        "studentName": "Anonymous Montalbano #4812",
        "institute": "IBE",
        "classification": "Article VI, Sec 4.55 — Online Harassment & Cyberbullying",
        "date": "2024-10-02",
        "location": "Business Hall Quadrangle",
        "description": "Verbal intimidation and derogatory social media posts targeting a second-year BSBA student.",
        "complainant": "Confidential OSA Protected Report",
        "is_anonymous": True,
        "isAnonymous": True,
        "is_anonymous_to_public": True,
        "isAnonymousToPublic": True,
        "masked_alias": "Anonymous Montalbano #4812",
        "maskedAlias": "Anonymous Montalbano #4812",
        "actual_student_number": "24-09075",
        "actual_student_name": "Lance A. Daiz",
        "actualStudentNumber": "24-09075",
        "actualStudentName": "Lance A. Daiz",
        "guidance_endorsed": True,
        "guidanceEndorsed": True,
        "status": "Pending",
        "sanction_notes": "[CONFIDENTIAL REPORT] Identity securely verified by OSAS. Masked from public viewing.",
        "sanctionNotes": "[CONFIDENTIAL REPORT] Identity securely verified by OSAS. Masked from public viewing."
    },
    {
        "id": "CDM-2024-003",
        "student_number": "21-00213",
        "student_name": "Mark Joseph Villanueva",
        "studentNumber": "21-00213",
        "studentName": "Mark Joseph Villanueva",
        "institute": "ICS",
        "classification": "Article VI, Sec 4.36 — Defacing Property & Vandalism",
        "date": "2024-10-18",
        "location": "Engineering Workshop Building B",
        "description": "Defacement of drafting workstations and unauthorized dismantling of laboratory electronics testing gear.",
        "complainant": "Engr. D. Bautista (Dept Head)",
        "is_anonymous": False,
        "isAnonymous": False,
        "is_anonymous_to_public": False,
        "isAnonymousToPublic": False,
        "guidance_endorsed": False,
        "guidanceEndorsed": False,
        "status": "Investigation",
        "sanction_notes": "CCTV footage under forensic review. Awaiting official restitution estimate from Campus Property Custodian.",
        "sanctionNotes": "CCTV footage under forensic review. Awaiting official restitution estimate from Campus Property Custodian."
    },
    {
        "id": "CDM-2024-004",
        "student_number": "24-03912",
        "student_name": "Alyssa Marie Flores",
        "studentNumber": "24-03912",
        "studentName": "Alyssa Marie Flores",
        "institute": "ITE",
        "classification": "Article VI, Sec 4.10 — Non-wearing / Improper Uniform & ID Card",
        "date": "2024-10-25",
        "location": "Main Campus Entrance Gate",
        "description": "Repeated non-wearing of official institutional ID card and non-adherence to ITE prescribed student uniform guidelines.",
        "complainant": "Campus Security Office",
        "is_anonymous": False,
        "isAnonymous": False,
        "is_anonymous_to_public": False,
        "isAnonymousToPublic": False,
        "guidance_endorsed": False,
        "guidanceEndorsed": False,
        "status": "Resolved",
        "sanction_notes": "First formal warning issued. Signed promissory agreement with the Office of the Prefect of Discipline.",
        "sanctionNotes": "First formal warning issued. Signed promissory agreement with the Office of the Prefect of Discipline."
    },
    {
        "id": "CDM-2024-005",
        "student_number": "23-09431",
        "student_name": "Joshua David Aquino",
        "studentNumber": "23-09431",
        "studentName": "Joshua David Aquino",
        "institute": "ICS",
        "classification": "Article VI, Sec 4.5 — Campus Disturbance & Noise Commotion",
        "date": "2024-11-01",
        "location": "Audio Visual Room 2",
        "description": "Disruptive altercation and shouting confrontation during an inter-institute tech colloquium session.",
        "complainant": "Dean's Office Staff",
        "is_anonymous": False,
        "isAnonymous": False,
        "is_anonymous_to_public": False,
        "isAnonymousToPublic": False,
        "guidance_endorsed": True,
        "guidanceEndorsed": True,
        "status": "Formal Inquiry",
        "sanction_notes": "Both students referred to the Center for Guidance & Counseling Center (CGCC).",
        "sanctionNotes": "Both students referred to the Center for Guidance & Counseling Center (CGCC)."
    },
    {
        "id": "CDM-2024-006",
        "student_number": "22-04518",
        "student_name": "Patricia Mae Santos",
        "studentNumber": "22-04518",
        "studentName": "Patricia Mae Santos",
        "institute": "ITE",
        "classification": "Article VI, Sec 4.3 — Smoking / Vaping within Campus",
        "date": "2024-11-03",
        "location": "Education Wing Restroom Area",
        "description": "Possession and usage of prohibited electronic vaporizing device inside campus academic premises.",
        "complainant": "Maintenance Staff",
        "is_anonymous": False,
        "isAnonymous": False,
        "is_anonymous_to_public": False,
        "isAnonymousToPublic": False,
        "guidance_endorsed": True,
        "guidanceEndorsed": True,
        "status": "Pending",
        "sanction_notes": "Vape device confiscated. Awaiting conference with parent/guardian.",
        "sanctionNotes": "Vape device confiscated. Awaiting conference with parent/guardian."
    }
]

def seed_cases():
    print("Uploading 6 starter disciplinary cases to 'disciplinary_cases' collection...")
    db = get_db()
    batch = db.batch()
    now_iso = datetime.now(timezone.utc).isoformat()
    
    for case in INITIAL_CASES:
        doc_ref = db.collection("disciplinary_cases").document(case["id"])
        case_copy = dict(case)
        case_copy["created_at"] = now_iso
        case_copy["updated_at"] = now_iso
        batch.set(doc_ref, case_copy, merge=True)
        print(f"   [OK] Staged: {case['id']} | {case['student_name']:<25} | {case['institute']:<4} | {case['status']}")
        
    batch.commit()
    print("Successfully seeded all 6 cases into Cloud Firestore!")

if __name__ == "__main__":
    seed_cases()
