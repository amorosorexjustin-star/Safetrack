"""
SafeTrack - Good Moral Certificate Request and Printing Repository
Handles student application submission, duplicate prevention, automated disciplinary audit,
administrative approval, serial generation, and secure printing verification.
"""

import hashlib
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Dict, Any
from fastapi import HTTPException
from google.cloud import firestore
from app.core.cache import cache_get, cache_set, invalidate_cache
from app.repositories.counter_repository import CounterRepository
from app.repositories.audit_repository import AuditRepository
from app.repositories.notification_repository import NotificationRepository
from app.repositories.case_repository import CaseRepository, CASES_COLLECTION
from app.schemas.good_moral import (
    GoodMoralRequestCreate,
    GoodMoralStatusUpdate,
    GoodMoralPrintRequest
)

GMC_COLLECTION = "good_moral_requests"

class GoodMoralRepository:
    @staticmethod
    def _run_disciplinary_check(db: firestore.Client, student_id: str) -> Dict[str, Any]:
        """Cross-references disciplinary_cases (including anonymous & sanctions) to evaluate standing."""
        clean_id = student_id.strip()
        cases = CaseRepository.list_cases(db, student_number=clean_id, limit=500)
        active_cases = []
        resolved_count = 0
        grave_count = 0
        has_pending_sanction = False

        for case in cases:
            case_status = (case.get("status") or "Pending Review").strip()
            classification = str(case.get("classification") or "")
            raw_sev = str(case.get("severity") or "").strip()
            severity = raw_sev or (
                "Grave"
                if any(k in classification.lower() for k in ("grave", "major", "bullying", "harassment", "assault", "violence", "drug", "weapon", "expulsion"))
                else "Minor"
            )
            if severity == "Grave":
                grave_count += 1

            unfulfilled = [
                s for s in (case.get("sanctions") or [])
                if s.get("status", "Pending") in ("Pending", "In Progress")
                or (float(s.get("required_hours", 0.0)) > 0 and float(s.get("rendered_hours", 0.0)) < float(s.get("required_hours", 0.0)))
            ]
            if unfulfilled:
                has_pending_sanction = True

            if case_status not in ("Resolved", "Dismissed") or unfulfilled:
                active_cases.append({
                    "case_id": case.get("id") or case.get("case_id"),
                    "title": case.get("title") or classification,
                    "offense_category": case.get("offense_category") or case.get("bullying_category") or classification,
                    "status": case_status if case_status not in ("Resolved", "Dismissed") else "Sanction Hold",
                    "severity": severity,
                })
            else:
                resolved_count += 1

        active_count = len(active_cases)
        is_eligible = (active_count == 0 and not has_pending_sanction)

        if not is_eligible:
            recommendation = "DISCIPLINARY_HOLD"
        elif grave_count > 0:
            recommendation = "REQUIRES_PREFECT_DISCRETION"
        else:
            recommendation = "CLEAR_FOR_ISSUANCE"

        now = datetime.now(timezone.utc)
        return {
            "student_id": clean_id,
            "is_eligible": is_eligible,
            "active_cases_count": active_count,
            "resolved_cases_count": resolved_count,
            "grave_offenses_count": grave_count,
            "active_cases": active_cases,
            "recommendation": recommendation,
            "evaluated_at": now.isoformat()
        }

    @staticmethod
    def submit_request(db: firestore.Client, payload: GoodMoralRequestCreate) -> Dict[str, Any]:
        """
        Student submits a Good Moral request.
        Guards against duplicate active applications and performs initial disciplinary evaluation.
        """
        now = datetime.now(timezone.utc)
        student_id = payload.student_id.strip()

        # Check for existing pending or in-progress requests (scoped query, avoids full collection scan)
        existing_docs = db.collection(GMC_COLLECTION).where("student_id", "==", student_id).stream()
        for doc in existing_docs:
            d = doc.to_dict()
            curr_status = d.get("status", "Pending")
            if curr_status in ["Pending", "Under Review", "Approved", "Processing", "Ready for Release"]:
                raise HTTPException(
                    status_code=409,
                    detail=f"Student {student_id} already has an active Good Moral request ({d.get('request_id')}) with status '{curr_status}'."
                )

        # Generate atomic sequential Request ID: GMC-YYYY-XXXX
        request_id = CounterRepository.get_next_gmc_request_id(db, year=now.year)

        # Run automated background check against cases collection
        audit_eval = GoodMoralRepository._run_disciplinary_check(db, student_id)

        doc_data = {
            "request_id": request_id,
            "student_id": student_id,
            "student_name": payload.student_name.strip(),
            "program": payload.program.strip(),
            "year_level": payload.year_level.strip(),
            "purpose": payload.purpose.strip(),
            "contact_email": payload.contact_email,
            "contact_phone": payload.contact_phone,
            "urgent": payload.urgent,
            "status": "Pending",
            "request_date": now.isoformat(),
            "approval_date": None,
            "completion_date": None,
            "rejection_reason": None,
            "disciplinary_evaluation": audit_eval,
            "review_details": None,
            "certificate_metadata": None,
            "created_at": now.isoformat(),
            "updated_at": now.isoformat()
        }

        # Atomic batch write for GMC request + notification + audit log
        batch = db.batch()
        req_ref = db.collection(GMC_COLLECTION).document(request_id)
        batch.set(req_ref, doc_data)

        # Create student in-app notification in batch
        gmc_notif = NotificationRepository.create_notification(db, {
            "target_role": "student",
            "student_number": student_id,
            "title": "Good Moral Request Received",
            "message": f"Your request {request_id} for a Good Moral Certificate has been submitted and is pending review.",
            "type": "clearance",
            "target_id": request_id
        }, batch=batch)

        # Record audit log in batch
        AuditRepository.log_action(db, {
            "actor": payload.student_name,
            "role": "Student",
            "action_type": "GMC_REQUEST_SUBMITTED",
            "category": "Clearance",
            "details": f"Submitted Good Moral Certificate request for {payload.purpose}.",
            "target_id": request_id
        }, batch=batch)

        batch.commit()
        invalidate_cache("good_moral", "notifications", "audit_logs")
        NotificationRepository.dispatch_email_mirror_async(db, gmc_notif, explicit_email=payload.contact_email)
        return doc_data

    @staticmethod
    def get_student_requests(db: firestore.Client, student_id: str) -> List[Dict[str, Any]]:
        """Returns all Good Moral requests submitted by a specific student."""
        clean_id = student_id.strip()
        cache_key = ("student", clean_id)
        cached = cache_get("good_moral", cache_key)
        if cached is not None:
            return cached

        docs = db.collection(GMC_COLLECTION).where("student_id", "==", clean_id).stream()
        results = [doc.to_dict() for doc in docs]
        results.sort(key=lambda x: x.get("created_at", ""), reverse=True)
        cache_set("good_moral", cache_key, results)
        return results

    @staticmethod
    def get_tracking_info(db: firestore.Client, request_id: str) -> Dict[str, Any]:
        """Student-safe tracking endpoint. Does NOT expose administrative actions or print triggers."""
        doc_ref = db.collection(GMC_COLLECTION).document(request_id)
        snap = doc_ref.get()
        if not snap.exists:
            raise HTTPException(status_code=404, detail=f"Request {request_id} not found.")
        d = snap.to_dict()
        
        status = d.get("status", "Pending")
        ready_for_pickup = (status in ["Ready for Release", "Ready for Pickup", "Completed"])
        public_remarks = None
        if d.get("review_details"):
            public_remarks = d["review_details"].get("remarks")

        return {
            "request_id": d["request_id"],
            "student_id": d["student_id"],
            "student_name": d["student_name"],
            "program": d["program"],
            "purpose": d["purpose"],
            "status": status,
            "request_date": d.get("request_date") or d.get("created_at"),
            "approval_date": d.get("approval_date"),
            "completion_date": d.get("completion_date"),
            "rejection_reason": d.get("rejection_reason"),
            "public_remarks": public_remarks,
            "ready_for_pickup": ready_for_pickup,
            "created_at": d["created_at"],
            "updated_at": d["updated_at"]
        }

    @staticmethod
    def list_requests(
        db: firestore.Client,
        status: Optional[str] = None,
        program: Optional[str] = None,
        limit: int = 50,
        cursor: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        """Admin endpoint to browse, filter, and inspect all certificate requests."""
        all_docs = cache_get("good_moral", "all_requests")
        if all_docs is None:
            docs = db.collection(GMC_COLLECTION).stream()
            all_docs = [doc.to_dict() for doc in docs]
            all_docs.sort(key=lambda x: x.get("created_at", ""), reverse=True)
            cache_set("good_moral", "all_requests", all_docs)

        results = []
        for d in all_docs:
            if status and d.get("status", "").lower() != status.lower():
                continue
            if program and d.get("program", "").lower() != program.lower():
                continue
            results.append(d)

        if cursor:
            idx = next((i for i, item in enumerate(results) if item.get("request_id") == cursor or item.get("requestId") == cursor), None)
            if idx is not None:
                results = results[idx + 1:]

        return results[:limit]

    @staticmethod
    def get_request_by_id(db: firestore.Client, request_id: str) -> Dict[str, Any]:
        """Admin full document retrieval."""
        doc_ref = db.collection(GMC_COLLECTION).document(request_id)
        snap = doc_ref.get()
        if not snap.exists:
            raise HTTPException(status_code=404, detail=f"Request {request_id} not found.")
        return snap.to_dict()

    @staticmethod
    def audit_student_record(db: firestore.Client, request_id: str) -> Dict[str, Any]:
        """Admin endpoint to re-evaluate student's disciplinary record in real-time."""
        req = GoodMoralRepository.get_request_by_id(db, request_id)
        student_id = req.get("student_id")
        audit_eval = GoodMoralRepository._run_disciplinary_check(db, student_id)
        
        # Update record with fresh evaluation
        db.collection(GMC_COLLECTION).document(request_id).update({
            "disciplinary_evaluation": audit_eval,
            "updated_at": datetime.now(timezone.utc).isoformat()
        })
        invalidate_cache("good_moral")
        return audit_eval

    @staticmethod
    def update_status(
        db: firestore.Client,
        request_id: str,
        payload: GoodMoralStatusUpdate
    ) -> Dict[str, Any]:
        """Admin updates request status (Under Review, Approved, Rejected, Ready for Pickup)."""
        now = datetime.now(timezone.utc)
        doc_ref = db.collection(GMC_COLLECTION).document(request_id)
        snap = doc_ref.get()
        if not snap.exists:
            raise HTTPException(status_code=404, detail=f"Request {request_id} not found.")
        
        current_data = snap.to_dict()
        new_status = payload.status.strip()

        review_details = {
            "reviewed_by": payload.reviewed_by or "Prefect of Discipline",
            "reviewed_at": now.isoformat(),
            "remarks": payload.remarks or f"Status updated to '{new_status}'."
        }

        update_fields = {
            "status": new_status,
            "review_details": review_details,
            "updated_at": now.isoformat()
        }
        if new_status in ("Approved", "Ready for Pickup"):
            update_fields["approval_date"] = now.isoformat()
        elif new_status == "Completed":
            update_fields["completion_date"] = now.isoformat()
        elif new_status == "Rejected":
            update_fields["rejection_reason"] = payload.remarks or "Rejected by Prefect of Discipline."

        # Atomic batch update for GMC status + student notification + audit log
        batch = db.batch()
        batch.update(doc_ref, update_fields)
        current_data.update(update_fields)

        # Notify student in batch
        student_id = current_data.get("student_id")
        gmc_status_notif = NotificationRepository.create_notification(db, {
            "target_role": "student",
            "student_number": student_id,
            "recipient_email": current_data.get("contact_email"),
            "title": f"Good Moral Request {new_status}",
            "message": f"Your request {request_id} status is now '{new_status}'. Remarks: {payload.remarks or 'No additional remarks.'}",
            "type": "clearance",
            "target_id": request_id
        }, batch=batch)

        # Record audit log in batch
        AuditRepository.log_action(db, {
            "actor": payload.reviewed_by or "Prefect of Discipline",
            "role": "Administrator",
            "action_type": "GMC_STATUS_UPDATE",
            "category": "Clearance",
            "details": f"Updated request {request_id} to '{new_status}'.",
            "target_id": request_id
        }, batch=batch)

        batch.commit()
        invalidate_cache("good_moral", "notifications", "audit_logs")
        NotificationRepository.dispatch_email_mirror_async(db, gmc_status_notif, explicit_email=current_data.get("contact_email"))
        return current_data

    @staticmethod
    def generate_and_print_certificate(
        db: firestore.Client,
        request_id: str,
        payload: GoodMoralPrintRequest
    ) -> Dict[str, Any]:
        """
        Admin-only certificate generation and printing.
        Generates sequential serial number, SHA-256 verification token, updates status to Completed,
        and logs printing action.
        """
        now = datetime.now(timezone.utc)
        doc_ref = db.collection(GMC_COLLECTION).document(request_id)
        snap = doc_ref.get()
        if not snap.exists:
            raise HTTPException(status_code=404, detail=f"Request {request_id} not found.")
        
        d = snap.to_dict()
        student_id = d.get("student_id")

        # Re-evaluate live disciplinary standing unless manually approved/ready by Prefect
        disc_eval = GoodMoralRepository._run_disciplinary_check(db, student_id)
        if not disc_eval.get("is_eligible", True) and d.get("status") not in ["Approved", "Ready for Pickup"]:
            raise HTTPException(
                status_code=400,
                detail="Cannot generate certificate for student with active disciplinary infractions without manual Prefect approval."
            )

        cert_meta = d.get("certificate_metadata") or {}
        serial_number = cert_meta.get("serial_number")
        verification_token = cert_meta.get("verification_token")
        issued_at = cert_meta.get("issued_at")

        # Generate serial number if not already generated
        if not serial_number:
            serial_number = CounterRepository.get_next_gmc_serial_number(db, year=now.year)
            issued_at = now.isoformat()
            # Generate 24-character hex verification token from SHA-256
            raw_hash = hashlib.sha256(f"{request_id}:{student_id}:{serial_number}:{issued_at}".encode("utf-8")).hexdigest()
            verification_token = f"GMC-{raw_hash[:20].upper()}"

        print_count = int(cert_meta.get("print_count", 0)) + 1
        
        # Valid for 6 months (approx 180 days)
        valid_until_dt = now + timedelta(days=180)
        valid_until = valid_until_dt.strftime("%Y-%m-%d")

        updated_cert_meta = {
            "serial_number": serial_number,
            "verification_token": verification_token,
            "issued_by": payload.issued_by,
            "issued_at": issued_at,
            "valid_until": valid_until,
            "official_notes": payload.official_notes,
            "print_count": print_count,
            "last_printed_at": now.isoformat()
        }

        updated_fields = {
            "status": "Completed",
            "completion_date": now.isoformat(),
            "disciplinary_evaluation": disc_eval,
            "certificate_metadata": updated_cert_meta,
            "updated_at": now.isoformat()
        }

        # Atomic batch update for GMC completion + student notification + audit log
        batch = db.batch()
        batch.update(doc_ref, updated_fields)
        d.update(updated_fields)

        # Notify student that certificate is officially printed and ready in batch
        gmc_print_notif = NotificationRepository.create_notification(db, {
            "target_role": "student",
            "student_number": student_id,
            "recipient_email": d.get("contact_email"),
            "title": "Good Moral Certificate Ready for Pickup",
            "message": f"Your official Good Moral Certificate ({serial_number}) has been printed and is ready for pickup at the Office of the Prefect.",
            "type": "clearance",
            "target_id": request_id
        }, batch=batch)

        # Record audit log in batch
        AuditRepository.log_action(db, {
            "actor": payload.issued_by,
            "role": "Administrator",
            "action_type": "PRINT_GOOD_MORAL_CERTIFICATE",
            "category": "Clearance",
            "details": f"Generated and printed official certificate {serial_number} for {d.get('student_name')} (Print count: {print_count}).",
            "target_id": request_id
        }, batch=batch)

        batch.commit()
        invalidate_cache("good_moral", "notifications", "audit_logs")
        NotificationRepository.dispatch_email_mirror_async(db, gmc_print_notif, explicit_email=d.get("contact_email"))
        return d

    @staticmethod
    def verify_certificate(db: firestore.Client, verification_token: str) -> Dict[str, Any]:
        """
        Public verification endpoint for third-party institutions/employers
        to scan QR code and verify authenticity.
        """
        token = verification_token.strip().upper()
        docs = db.collection(GMC_COLLECTION).stream()

        for doc in docs:
            d = doc.to_dict()
            cert_meta = d.get("certificate_metadata")
            if cert_meta and cert_meta.get("verification_token", "").upper() == token:
                now_str = datetime.now(timezone.utc).isoformat()
                return {
                    "is_valid": True,
                    "verification_token": token,
                    "serial_number": cert_meta.get("serial_number"),
                    "student_id": d.get("student_id"),
                    "student_name": d.get("student_name"),
                    "program": d.get("program"),
                    "issued_by": cert_meta.get("issued_by"),
                    "issued_at": cert_meta.get("issued_at"),
                    "valid_until": cert_meta.get("valid_until"),
                    "status": "AUTHENTIC_AND_VERIFIED",
                    "verified_at": now_str
                }

        raise HTTPException(
            status_code=404,
            detail=f"Verification token '{token}' was not found or is invalid. The certificate could not be authenticated."
        )
