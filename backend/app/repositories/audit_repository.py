"""
SafeTrack - Audit Trail Repository
Records security events, administrative decisions, and supports CSV/JSON export.
Supports atomic multi-document writes and cursor pagination.
"""

import io
import csv
from datetime import datetime, timezone
from typing import List, Optional, Dict, Any
from google.cloud import firestore
from app.core.cache import cache_get, cache_set, invalidate_cache
from app.repositories.counter_repository import CounterRepository

AUDIT_COLLECTION = "audit_logs"

class AuditRepository:
    @staticmethod
    def log_action(
        db: firestore.Client,
        data: Dict[str, Any],
        batch: Optional[firestore.WriteBatch] = None
    ) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        audit_id = CounterRepository.get_next_audit_log_id(db, year=now.year)
        timestamp_str = now.strftime("%Y-%m-%d %H:%M:%S")
        
        doc_data = {
            "id": audit_id,
            "timestamp": timestamp_str,
            "actor": data.get("actor", "System"),
            "role": data.get("role", "Administrator"),
            "action_type": data.get("action_type", "Operation"),
            "actionType": data.get("action_type", "Operation"),
            "category": data.get("category", "General"),
            "details": data.get("details", ""),
            "target_id": data.get("target_id"),
            "targetId": data.get("target_id"),
            "created_at": now.isoformat()
        }
        
        doc_ref = db.collection(AUDIT_COLLECTION).document(audit_id)
        if batch is not None:
            batch.set(doc_ref, doc_data)
        else:
            doc_ref.set(doc_data)

        invalidate_cache("audit_logs")
        return doc_data

    @staticmethod
    def list_logs(
        db: firestore.Client,
        limit: int = 100,
        cursor: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        results = cache_get("audit_logs", "all")
        if results is None:
            docs = db.collection(AUDIT_COLLECTION).stream()
            results = [doc.to_dict() for doc in docs]

            def _sort_key(item):
                ts = item.get("timestamp")
                if ts is None:
                    return ""
                if hasattr(ts, "isoformat"):
                    return ts.isoformat()
                return str(ts)

            results.sort(key=_sort_key, reverse=True)
            cache_set("audit_logs", "all", results)
        else:
            results = list(results)
        
        if cursor:
            idx = next((i for i, item in enumerate(results) if item.get("id") == cursor), None)
            if idx is not None:
                results = results[idx + 1:]
                
        return results[:limit]

    @staticmethod
    def paginate_logs(
        db: firestore.Client,
        limit: int = 50,
        cursor: Optional[str] = None
    ) -> Dict[str, Any]:
        all_logs = AuditRepository.list_logs(db, limit=1000, cursor=None)
        total = len(all_logs)
        
        start_idx = 0
        if cursor:
            idx = next((i for i, item in enumerate(all_logs) if item.get("id") == cursor), None)
            if idx is not None:
                start_idx = idx + 1
                
        paged = all_logs[start_idx:start_idx + limit]
        has_more = (start_idx + limit) < total
        next_cursor = paged[-1]["id"] if (has_more and paged) else None
        
        return {
            "items": paged,
            "total": total,
            "limit": limit,
            "next_cursor": next_cursor,
            "has_more": has_more
        }

    @staticmethod
    def export_csv(db: firestore.Client) -> str:
        logs = AuditRepository.list_logs(db, limit=500)
        output = io.StringIO()
        writer = csv.writer(output)
        
        writer.writerow(["Log ID", "Timestamp", "Actor", "Role", "Action Type", "Category", "Details", "Target ID"])
        for l in logs:
            writer.writerow([
                l.get("id", ""),
                l.get("timestamp", ""),
                l.get("actor", ""),
                l.get("role", ""),
                l.get("action_type") or l.get("actionType", ""),
                l.get("category", ""),
                l.get("details", ""),
                l.get("target_id") or l.get("targetId", "")
            ])
            
        return output.getvalue()
