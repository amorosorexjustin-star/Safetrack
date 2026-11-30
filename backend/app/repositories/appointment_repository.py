"""
SafeTrack - Appointments Repository
Handles consultation scheduling, slot availability, and collision / double-booking prevention.
"""

from datetime import datetime, timezone
from typing import List, Optional, Dict, Any
from google.cloud import firestore
from app.core.cache import cache_get, cache_set, invalidate_cache
from app.repositories.counter_repository import CounterRepository
from app.repositories.notification_repository import NotificationRepository
from app.repositories.audit_repository import AuditRepository
from app.schemas.appointment import TIME_SLOTS

APPOINTMENTS_COLLECTION = "appointments"

class AppointmentRepository:
    @staticmethod
    def get_slot_availability(db: firestore.Client, office: str, date: str) -> Dict[str, Any]:
        """
        Inspects existing bookings for the specified office and date, returning available slots.
        """
        cache_key = ("avail", office, date)
        cached = cache_get("appointments", cache_key)
        if cached is not None:
            return cached

        docs = (
            db.collection(APPOINTMENTS_COLLECTION)
            .where("office", "==", office)
            .where("date", "==", date)
            .stream()
        )
        
        booked = []
        for doc in docs:
            d = doc.to_dict()
            status = (d.get("status") or "").lower()
            if status != "cancelled":
                slot = d.get("slot")
                if slot and slot in TIME_SLOTS:
                    booked.append(slot)
                    
        available = [s for s in TIME_SLOTS if s not in booked]
        res = {
            "office": office,
            "date": date,
            "all_slots": TIME_SLOTS,
            "booked_slots": booked,
            "available_slots": available
        }
        cache_set("appointments", cache_key, res)
        return res

    @staticmethod
    def _ensure_slot_available(
        db: firestore.Client,
        office: str,
        date: str,
        slot: str,
        exclude_appt_id: Optional[str] = None
    ) -> None:
        existing = (
            db.collection(APPOINTMENTS_COLLECTION)
            .where("office", "==", office)
            .where("date", "==", date)
            .where("slot", "==", slot)
            .stream()
        )
        for doc in existing:
            if exclude_appt_id and doc.id == exclude_appt_id:
                continue
            st = (doc.to_dict().get("status") or "").lower()
            if st != "cancelled":
                raise ValueError(
                    f"Time slot '{slot}' is already booked for '{office}' on {date}. "
                    "Please choose an alternate available slot."
                )

    @staticmethod
    def schedule_appointment(db: firestore.Client, data: Dict[str, Any]) -> Dict[str, Any]:
        """
        Schedules an appointment. Prevents double-booking for the same office, date, and slot.
        """
        office = data["office"]
        date = data["date"]
        slot = data["slot"]

        AppointmentRepository._ensure_slot_available(db, office, date, slot)
                
        now = datetime.now(timezone.utc)
        appt_id = CounterRepository.get_next_appointment_id(db, year=now.year)
        
        now_str = now.strftime("%Y-%m-%d %I:%M %p")
        
        doc_data = {
            "id": appt_id,
            "type": data.get("type", "Face-to-Face"),
            "office": office,
            "category": data.get("category", "General Consultation"),
            "date": date,
            "slot": slot,
            "student_number": data.get("student_number", ""),
            "studentNumber": data.get("student_number", ""),
            "student_name": data.get("student_name", ""),
            "studentName": data.get("student_name", ""),
            "notes": data.get("notes") or "",
            "status": "Confirmed",
            "created": now_str,
            "created_at": now.isoformat(),
            "updated_at": now.isoformat()
        }
        
        # Atomic batch write for appointment doc + student notification + audit log
        batch = db.batch()
        appt_ref = db.collection(APPOINTMENTS_COLLECTION).document(appt_id)
        batch.set(appt_ref, doc_data)

        # Notify student in batch
        appt_notif = None
        s_num = data.get("student_number", "").strip()
        if s_num:
            appt_notif = NotificationRepository.create_notification(db, {
                "target_role": "student",
                "student_number": s_num,
                "title": f"Appointment Confirmed ({office})",
                "message": f"Your consultation has been confirmed for {date} at {slot} ({office}).",
                "type": "appointment",
                "target_id": appt_id
            }, batch=batch)

        # Record audit log in batch
        AuditRepository.log_action(db, {
            "actor": data.get("student_name") or s_num or "Student",
            "role": "Student",
            "action_type": "APPOINTMENT_SCHEDULED",
            "category": "Consultation",
            "details": f"Scheduled {data.get('category', 'Consultation')} with {office} on {date} at {slot}.",
            "target_id": appt_id
        }, batch=batch)

        batch.commit()
        invalidate_cache("appointments", "notifications", "audit_logs")
        if appt_notif:
            NotificationRepository.dispatch_email_mirror_async(db, appt_notif)
        return doc_data

    @staticmethod
    def get_appointment(db: firestore.Client, appt_id: str) -> Optional[Dict[str, Any]]:
        doc = db.collection(APPOINTMENTS_COLLECTION).document(appt_id).get()
        if doc.exists:
            return doc.to_dict()
        return None

    @staticmethod
    def list_appointments(
        db: firestore.Client,
        student_number: Optional[str] = None,
        date: Optional[str] = None,
        status: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        clean_num = student_number.strip() if student_number else None
        clean_date = date.strip() if date else None
        status_lower = status.lower().strip() if status else None
        cache_key = ("list", clean_num or "__all__", clean_date or "__all__", status_lower or "__all__")
        cached = cache_get("appointments", cache_key)
        if cached is not None:
            return cached

        query = db.collection(APPOINTMENTS_COLLECTION)

        if clean_num:
            query = query.where("student_number", "==", clean_num)
        if clean_date:
            query = query.where("date", "==", clean_date)

        docs = query.stream()
        results = []

        for doc in docs:
            d = doc.to_dict()
            if status_lower:
                doc_st = (d.get("status") or "").lower()
                if status_lower not in doc_st:
                    continue
            results.append(d)

        results.sort(key=lambda x: (x.get("date", ""), x.get("slot", "")), reverse=True)
        cache_set("appointments", cache_key, results)
        return results

    @staticmethod
    def update_appointment(db: firestore.Client, appt_id: str, update_data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        doc_ref = db.collection(APPOINTMENTS_COLLECTION).document(appt_id)
        snap = doc_ref.get()
        if not snap.exists:
            return None
            
        payload = {"updated_at": datetime.now(timezone.utc).isoformat()}
        if "status" in update_data and update_data["status"] is not None:
            payload["status"] = update_data["status"]
        if "date" in update_data and update_data["date"] is not None:
            payload["date"] = update_data["date"]
        if "slot" in update_data and update_data["slot"] is not None:
            payload["slot"] = update_data["slot"]
        if "notes" in update_data and update_data["notes"] is not None:
            payload["notes"] = update_data["notes"]

        current = snap.to_dict()
        target_status = (payload.get("status") or current.get("status") or "").lower()
        target_date = payload.get("date") or current.get("date")
        target_slot = payload.get("slot") or current.get("slot")
        target_office = current.get("office")
        if target_status != "cancelled" and ("date" in payload or "slot" in payload or "status" in payload):
            AppointmentRepository._ensure_slot_available(
                db, target_office, target_date, target_slot, exclude_appt_id=appt_id
            )
            
        doc_ref.update(payload)
        invalidate_cache("appointments")
        updated = snap.to_dict()
        updated.update(payload)
        s_num = (updated.get("student_number") or updated.get("studentNumber") or "").strip()
        if s_num:
            new_st = updated.get("status", "Updated")
            NotificationRepository.create_notification(db, {
                "target_role": "student",
                "student_number": s_num,
                "title": f"Consultation {new_st} ({appt_id})",
                "message": f"Your consultation on {updated.get('date')} at {updated.get('slot')} ({updated.get('office')}) is now '{new_st}'.",
                "type": "appointment",
                "target_id": appt_id
            })
        return updated

    @staticmethod
    def delete_appointment(db: firestore.Client, appt_id: str) -> bool:
        """Permanently deletes and cancels a booked consultation appointment."""
        doc_ref = db.collection(APPOINTMENTS_COLLECTION).document(appt_id)
        snap = doc_ref.get()
        if not snap.exists:
            return False
            
        data = snap.to_dict()
        batch = db.batch()
        batch.delete(doc_ref)
        
        AuditRepository.log_action(db, {
            "actor": data.get("student_name") or "Student",
            "role": "Student",
            "action_type": "APPOINTMENT_CANCELLED",
            "category": "Consultation",
            "details": f"Cancelled and deleted appointment {appt_id} ({data.get('office')} on {data.get('date')} at {data.get('slot')}).",
            "target_id": appt_id
        }, batch=batch)
        
        batch.commit()
        invalidate_cache("appointments", "audit_logs")
        return True
