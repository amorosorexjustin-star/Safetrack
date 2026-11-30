"""
SafeTrack - Two-Factor Authentication Repository
Persists 2FA challenges in Google Cloud Firestore ('two_factor_challenges' collection).
"""

import time
from typing import Optional, Dict, Any
from google.cloud import firestore

COLLECTION_NAME = "two_factor_challenges"

class TwoFactorRepository:
    @staticmethod
    def create_challenge(db: firestore.Client, challenge_data: Dict[str, Any]) -> str:
        """Stores a new 2FA challenge document keyed by temp_token."""
        temp_token = challenge_data["temp_token"]
        doc_ref = db.collection(COLLECTION_NAME).document(temp_token)
        doc_ref.set(challenge_data)
        return temp_token

    @staticmethod
    def get_challenge(db: firestore.Client, temp_token: str) -> Optional[Dict[str, Any]]:
        """Retrieves an active 2FA challenge by temp_token."""
        doc_ref = db.collection(COLLECTION_NAME).document(temp_token)
        snapshot = doc_ref.get()
        if snapshot.exists:
            return snapshot.to_dict()
        return None

    @staticmethod
    def decrement_attempts(db: firestore.Client, temp_token: str) -> int:
        """Decrements remaining verification attempts by 1 atomically."""
        doc_ref = db.collection(COLLECTION_NAME).document(temp_token)
        snapshot = doc_ref.get()
        if not snapshot.exists:
            return 0
        current = snapshot.to_dict()
        new_attempts = max(0, current.get("attempts_left", 3) - 1)
        doc_ref.update({"attempts_left": new_attempts})
        return new_attempts

    @staticmethod
    def update_resend_challenge(
        db: firestore.Client,
        temp_token: str,
        new_otp_hash: str,
        new_expires_at: int
    ) -> None:
        """Updates challenge with freshly generated OTP, resets attempts, and increments resend count."""
        doc_ref = db.collection(COLLECTION_NAME).document(temp_token)
        doc_ref.update({
            "otp_hash": new_otp_hash,
            "attempts_left": 3,
            "resend_count": firestore.Increment(1),
            "last_sent_at": int(time.time()),
            "expires_at": new_expires_at
        })

    @staticmethod
    def consume_challenge(db: firestore.Client, temp_token: str) -> None:
        """Marks challenge as consumed or deletes it from Firestore to prevent replay."""
        doc_ref = db.collection(COLLECTION_NAME).document(temp_token)
        doc_ref.delete()
