"""
SafeTrack - Atomic Sequential Counter Repository
Uses Firestore transactions to safely generate collision-free sequential IDs:
- CDM-YYYY-XXX (Disciplinary Cases)
- APT-YYYY-XXXX (Appointments)
- QHB-YYYY-XXXX (Quick Help / SOS)
- AUD-YYYY-XXXX (Audit Logs)
"""

from datetime import datetime, timezone
from google.cloud import firestore

COUNTERS_COLLECTION = "system_counters"

def _get_counter_ref(db: firestore.Client, year: int):
    return db.collection(COUNTERS_COLLECTION).document(f"counters_{year}")

@firestore.transactional
def _increment_counter_tx(transaction, doc_ref, field_name: str, year: int) -> int:
    snapshot = doc_ref.get(transaction=transaction)
    if snapshot.exists:
        data = snapshot.to_dict()
        current_val = data.get(field_name, 0)
        next_val = current_val + 1
        transaction.update(doc_ref, {
            field_name: next_val,
            "updated_at": firestore.SERVER_TIMESTAMP
        })
        return next_val
    else:
        # Initialize counter doc for the year
        initial_data = {
            "year": year,
            "last_case": 0,
            "last_appointment": 0,
            "last_quick_help": 0,
            "last_audit_log": 0,
            "last_gmc_request": 0,
            "last_gmc_certificate": 0,
            "created_at": firestore.SERVER_TIMESTAMP,
            "updated_at": firestore.SERVER_TIMESTAMP
        }
        initial_data[field_name] = 1
        transaction.set(doc_ref, initial_data)
        return 1

class CounterRepository:
    @staticmethod
    def get_next_case_id(db: firestore.Client, year: int = None) -> str:
        """Generates sequential ID: CDM-YYYY-XXX (e.g. CDM-2026-001)"""
        if year is None:
            year = datetime.now(timezone.utc).year
        doc_ref = _get_counter_ref(db, year)
        transaction = db.transaction()
        next_num = _increment_counter_tx(transaction, doc_ref, "last_case", year)
        return f"CDM-{year}-{next_num:03d}"

    @staticmethod
    def get_next_appointment_id(db: firestore.Client, year: int = None) -> str:
        """Generates sequential ID: APT-YYYY-XXXX (e.g. APT-2026-0001)"""
        if year is None:
            year = datetime.now(timezone.utc).year
        doc_ref = _get_counter_ref(db, year)
        transaction = db.transaction()
        next_num = _increment_counter_tx(transaction, doc_ref, "last_appointment", year)
        return f"APT-{year}-{next_num:04d}"

    @staticmethod
    def get_next_quick_help_id(db: firestore.Client, year: int = None) -> str:
        """Generates sequential ID: QHB-YYYY-XXXX (e.g. QHB-2026-0001)"""
        if year is None:
            year = datetime.now(timezone.utc).year
        doc_ref = _get_counter_ref(db, year)
        transaction = db.transaction()
        next_num = _increment_counter_tx(transaction, doc_ref, "last_quick_help", year)
        return f"QHB-{year}-{next_num:04d}"

    @staticmethod
    def get_next_audit_log_id(db: firestore.Client, year: int = None) -> str:
        """Generates sequential ID: AUD-YYYY-XXXX (e.g. AUD-2026-0001)"""
        if year is None:
            year = datetime.now(timezone.utc).year
        doc_ref = _get_counter_ref(db, year)
        transaction = db.transaction()
        next_num = _increment_counter_tx(transaction, doc_ref, "last_audit_log", year)
        return f"AUD-{year}-{next_num:04d}"

    @staticmethod
    def get_next_gmc_request_id(db: firestore.Client, year: int = None) -> str:
        """Generates sequential ID for Good Moral Requests: GMC-YYYY-XXXX (e.g. GMC-2026-0001)"""
        if year is None:
            year = datetime.now(timezone.utc).year
        doc_ref = _get_counter_ref(db, year)
        transaction = db.transaction()
        next_num = _increment_counter_tx(transaction, doc_ref, "last_gmc_request", year)
        return f"GMC-{year}-{next_num:04d}"

    @staticmethod
    def get_next_gmc_serial_number(db: firestore.Client, year: int = None) -> str:
        """Generates sequential official certificate serial: CDM-GMC-YYYY-XXXX (e.g. CDM-GMC-2026-0001)"""
        if year is None:
            year = datetime.now(timezone.utc).year
        doc_ref = _get_counter_ref(db, year)
        transaction = db.transaction()
        next_num = _increment_counter_tx(transaction, doc_ref, "last_gmc_certificate", year)
        return f"CDM-GMC-{year}-{next_num:04d}"

    @staticmethod
    def get_counter_state(db: firestore.Client, year: int = None) -> dict:
        """Returns the current counter values for the given year."""
        if year is None:
            year = datetime.now(timezone.utc).year
        doc_ref = _get_counter_ref(db, year)
        snap = doc_ref.get()
        if snap.exists:
            return snap.to_dict()
        return {
            "year": year,
            "last_case": 0,
            "last_appointment": 0,
            "last_quick_help": 0,
            "last_audit_log": 0,
            "last_gmc_request": 0,
            "last_gmc_certificate": 0
        }
