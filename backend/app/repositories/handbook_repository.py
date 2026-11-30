"""
SafeTrack - Student Handbook Offenses Repository
Manages the 57 Student Handbook Offenses in 'handbook_offenses' collection.
"""

from typing import List, Optional, Dict, Any
from google.cloud import firestore

HANDBOOK_COLLECTION = "handbook_offenses"

class HandbookRepository:
    @staticmethod
    def get_all(db: firestore.Client, search: Optional[str] = None) -> List[Dict[str, Any]]:
        """Retrieves offenses ordered by rule number, with optional keyword search."""
        query = db.collection(HANDBOOK_COLLECTION).order_by("num")
        results = []
        search_lower = search.lower().strip() if search else None
        
        for doc in query.stream():
            data = doc.to_dict()
            data["id"] = doc.id
            
            if search_lower:
                text_corpus = f"{data.get('num', '')} {data.get('offense', '')} {data.get('first', '')}".lower()
                if search_lower not in text_corpus:
                    continue
                    
            results.append(data)
        return results

    @staticmethod
    def get_by_num(db: firestore.Client, num: int) -> Optional[Dict[str, Any]]:
        """Retrieves a single offense by rule number (1 to 57)."""
        doc = db.collection(HANDBOOK_COLLECTION).document(str(num)).get()
        if doc.exists:
            data = doc.to_dict()
            data["id"] = doc.id
            return data
        return None

    @staticmethod
    def seed_offenses(db: firestore.Client, offenses: List[Dict[str, Any]]) -> int:
        """Batch saves the 57 offenses into Firestore."""
        batch = db.batch()
        count = 0
        
        for item in offenses:
            num = item.get("num")
            if num is None:
                continue
            doc_ref = db.collection(HANDBOOK_COLLECTION).document(str(num))
            batch.set(doc_ref, item, merge=True)
            count += 1
            
        batch.commit()
        return count
