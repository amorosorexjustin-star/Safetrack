"""
SafeTrack - Disciplinary Cases Firestore Repository
Handles atomic case creation, anonymous masking, case updates, identity reveal,
sanctions ledger, RA 10627 anti-bullying tracking, attachments,
Good Moral clearance evaluation, and executive KPI aggregation.
"""

import random
import uuid
from datetime import datetime, timezone
from typing import List, Optional, Dict, Any
from google.cloud import firestore
from app.core.cache import cache_get, cache_set, invalidate_cache
from app.repositories.counter_repository import CounterRepository
from app.repositories.user_repository import UserRepository
from app.repositories.notification_repository import NotificationRepository
from app.repositories.audit_repository import AuditRepository

CASES_COLLECTION = "disciplinary_cases"
AUDIT_COLLECTION = "audit_logs"

LEGACY_INSTITUTE_MAP = {
    "IBA": "IBE",
    "IED": "ITE",
    "IE": "ICS",
}


def normalize_institute(inst: Optional[str]) -> str:
    """Normalizes institute codes to Colegio de Montalban's official ICS, IBE, ITE."""
    code = (inst or "ICS").strip().upper()
    return LEGACY_INSTITUTE_MAP.get(code, code or "ICS")


class CaseRepository:
    @staticmethod
    def create_case(db: firestore.Client, case_data: Dict[str, Any]) -> Dict[str, Any]:
        """
        Creates a new disciplinary docket with sequential ID, anonymous masking,
        RA 10627 bullying tagging, and atomic batch commit.
        """
        now = datetime.now(timezone.utc)
        case_id = CounterRepository.get_next_case_id(db, year=now.year)
        
        is_anonymous = bool(case_data.get("is_anonymous", False))
        actual_num = case_data.get("student_number", "").strip()
        actual_name = case_data.get("student_name", "").strip()
        
        if is_anonymous:
            # Generate randomized Montalbano Shield pseudonym
            rand_code = random.randint(1000, 9999)
            masked_alias = f"Anonymous Montalbano #{rand_code}"
            display_num = masked_alias
            display_name = masked_alias
            is_anon_public = True
        else:
            masked_alias = None
            display_num = actual_num
            display_name = actual_name
            is_anon_public = False
            
        incident_date = case_data.get("date") or now.strftime("%Y-%m-%d")
        
        # RA 10627 Anti-Bullying Protocol Tagging
        classification = case_data.get("classification", "Unclassified Incident")
        is_bullying = bool(case_data.get("is_bullying", False))
        if "bullying" in classification.lower():
            is_bullying = True
        ra_10627_flag = is_bullying
        bullying_category = case_data.get("bullying_category")
        target_student_num = case_data.get("target_student_number")
        
        # Sanctions and attachments initialization
        initial_sanctions = case_data.get("sanctions") or []
        formatted_sanctions = []
        for s in initial_sanctions:
            if isinstance(s, dict):
                formatted_sanctions.append({
                    "id": s.get("id") or f"SANC-{uuid.uuid4().hex[:6].upper()}",
                    "sanction_type": s.get("sanction_type", "Community Service"),
                    "required_hours": float(s.get("required_hours", 0.0)),
                    "rendered_hours": float(s.get("rendered_hours", 0.0)),
                    "supervisor_signoff": s.get("supervisor_signoff"),
                    "status": s.get("status", "Pending"),
                    "notes": s.get("notes"),
                    "completed_at": s.get("completed_at"),
                    "created_at": now.isoformat()
                })
        
        doc_data = {
            "id": case_id,
            "student_number": display_num,
            "student_name": display_name,
            "studentNumber": display_num,
            "studentName": display_name,
            "institute": normalize_institute(case_data.get("institute")),
            "classification": classification,
            "date": incident_date,
            "location": case_data.get("location", "Campus Grounds"),
            "description": case_data.get("description", ""),
            "complainant": case_data.get("complainant", "Office of Student Affairs"),
            "is_anonymous": is_anonymous,
            "isAnonymous": is_anonymous,
            "is_anonymous_to_public": is_anon_public,
            "isAnonymousToPublic": is_anon_public,
            "masked_alias": masked_alias,
            "maskedAlias": masked_alias,
            # Confidential fields stored securely for authorized reveal
            "actual_student_number": actual_num,
            "actual_student_name": actual_name,
            "actualStudentNumber": actual_num,
            "actualStudentName": actual_name,
            "owner_email": (case_data.get("owner_email") or "").strip().lower() or None,
            "ownerEmail": (case_data.get("owner_email") or "").strip().lower() or None,
            "reporter_account_id": (case_data.get("reporter_account_id") or "").strip() or None,
            "reporterAccountId": (case_data.get("reporter_account_id") or "").strip() or None,
            "guidance_endorsed": bool(case_data.get("guidance_endorsed", False)),
            "guidanceEndorsed": bool(case_data.get("guidance_endorsed", False)),
            "status": "Pending",
            "sanction_notes": case_data.get("sanction_notes") or case_data.get("evidence_notes"),
            "sanctionNotes": case_data.get("sanction_notes") or case_data.get("evidence_notes"),
            # RA 10627 Anti-Bullying Protocol Fields
            "is_bullying": is_bullying,
            "isBullying": is_bullying,
            "bullying_category": bullying_category,
            "bullyingCategory": bullying_category,
            "target_student_number": target_student_num,
            "targetStudentNumber": target_student_num,
            "ra_10627_flag": ra_10627_flag,
            "ra10627Flag": ra_10627_flag,
            # Sanctions ledger & Evidence attachments
            "sanctions": formatted_sanctions,
            "attachments": case_data.get("attachments") or [],
            "created_at": now.isoformat(),
            "updated_at": now.isoformat()
        }
        
        # Atomic Multi-Document Batch Write: Case + Notification + Audit
        batch = db.batch()
        case_ref = db.collection(CASES_COLLECTION).document(case_id)
        batch.set(case_ref, doc_data)
        
        # In-app notification for student (or explicit reporter email)
        student_notif = None
        if doc_data.get("owner_email") or (actual_num and not is_anonymous):
            student_notif = NotificationRepository.create_notification(db, {
                "target_role": "student",
                "student_number": actual_num,
                "recipient_email": doc_data.get("owner_email"),
                "title": "OSAS Disciplinary Docket Logged",
                "message": f"Docket {case_id} regarding '{classification}' has been recorded with the Prefect.",
                "type": "disciplinary",
                "target_id": case_id
            }, batch=batch)

        # Admin alert mirrored to email asynchronously
        admin_notif = NotificationRepository.create_notification(db, {
            "target_role": "admin",
            "student_number": None,
            "title": f"Incoming Incident Report (#{case_id})",
            "message": f"{display_num} ({doc_data['institute']}): {classification} at {doc_data['location']}.",
            "type": "Incident",
            "target_id": case_id
        }, batch=batch)
            
        # Audit log entry
        AuditRepository.log_action(db, {
            "actor": case_data.get("complainant") or "Office of Student Affairs",
            "role": "Complainant",
            "action_type": "CASE_DOCKET_CREATED",
            "category": "Disciplinary",
            "details": f"Created case docket {case_id} for student {display_num}. (RA10627: {ra_10627_flag}).",
            "target_id": case_id
        }, batch=batch)
        
        batch.commit()
        invalidate_cache("cases", "notifications", "audit_logs")
        if student_notif:
            NotificationRepository.dispatch_email_mirror_async(db, student_notif, explicit_email=doc_data.get("owner_email"))
        NotificationRepository.dispatch_email_mirror_async(db, admin_notif)
        return doc_data

    @staticmethod
    def _get_all_cases_cached(db: firestore.Client) -> List[Dict[str, Any]]:
        """Fetches all cases using short TTL cache to eliminate redundant analytics/list scans."""
        cached = cache_get("cases", "all_cases")
        if cached is not None:
            return cached
        docs = db.collection(CASES_COLLECTION).stream()
        items = [doc.to_dict() for doc in docs]
        cache_set("cases", "all_cases", items)
        return items

    @staticmethod
    def get_by_id(db: firestore.Client, case_id: str) -> Optional[Dict[str, Any]]:
        doc = db.collection(CASES_COLLECTION).document(case_id).get()
        if doc.exists:
            return doc.to_dict()
        return None

    @staticmethod
    def list_cases(
        db: firestore.Client,
        status: Optional[str] = None,
        institute: Optional[str] = None,
        student_number: Optional[str] = None,
        search: Optional[str] = None,
        limit: int = 100,
        cursor: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        all_cases = CaseRepository._get_all_cases_cached(db)
        results = []
        norm_filter = normalize_institute(institute) if institute else None
        allowed_insts = None
        if norm_filter:
            allowed_insts = {norm_filter} | {k for k, v in LEGACY_INSTITUTE_MAP.items() if v == norm_filter}
            if norm_filter == "ITE":
                allowed_insts.add("IEd")

        search_lower = search.lower().strip() if search else None
        status_lower = status.lower().strip() if status else None
        clean_student = student_number.strip() if student_number else None

        for data in all_cases:
            if allowed_insts is not None:
                raw_inst = (data.get("institute") or "ICS").strip()
                norm_doc_inst = normalize_institute(raw_inst)
                if raw_inst not in allowed_insts and norm_doc_inst != norm_filter:
                    continue

            # Status filter
            if status_lower:
                doc_status = (data.get("status") or "").lower()
                if status_lower not in doc_status:
                    continue

            # Student filter (checks public, actual confidential ID, normalized alias, and email/account ID)
            if clean_student:
                clean_low = clean_student.lower()
                from app.repositories.user_repository import normalize_student_number
                norm_target = normalize_student_number(clean_student).lower()
                case_refs = {
                    str(data.get("student_number") or data.get("studentNumber") or "").strip().lower(),
                    str(data.get("actual_student_number") or data.get("actualStudentNumber") or "").strip().lower(),
                    str(data.get("reporter_account_id") or data.get("reporterAccountId") or "").strip().lower(),
                    str(data.get("owner_email") or data.get("ownerEmail") or "").strip().lower(),
                }
                case_refs.discard("")
                case_norms = {normalize_student_number(v).lower() for v in case_refs if "@" not in v}
                if clean_low not in case_refs and norm_target not in case_norms:
                    continue

            # Keyword search
            if search_lower:
                corpus = f"{data.get('id', '')} {data.get('student_name', '')} {data.get('classification', '')} {data.get('description', '')} {data.get('location', '')}".lower()
                if search_lower not in corpus:
                    continue

            results.append(data)
            
        # Sort in memory by case id descending (newest first)
        results.sort(key=lambda x: x.get("id", ""), reverse=True)
        
        # Apply cursor pagination if cursor provided
        if cursor:
            idx = next((i for i, item in enumerate(results) if item.get("id") == cursor), None)
            if idx is not None:
                results = results[idx + 1:]
                
        return results[:limit]

    @staticmethod
    def paginate_cases(
        db: firestore.Client,
        status: Optional[str] = None,
        institute: Optional[str] = None,
        student_number: Optional[str] = None,
        search: Optional[str] = None,
        limit: int = 20,
        cursor: Optional[str] = None
    ) -> Dict[str, Any]:
        """Provides paginated envelope with next_cursor and total count."""
        all_cases = CaseRepository.list_cases(
            db, status=status, institute=institute, student_number=student_number, search=search, limit=1000, cursor=None
        )
        total = len(all_cases)
        
        start_idx = 0
        if cursor:
            idx = next((i for i, item in enumerate(all_cases) if item.get("id") == cursor), None)
            if idx is not None:
                start_idx = idx + 1
                
        paged = all_cases[start_idx:start_idx + limit]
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
    def update_case(db: firestore.Client, case_id: str, update_data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        doc_ref = db.collection(CASES_COLLECTION).document(case_id)
        snap = doc_ref.get()
        if not snap.exists:
            return None
            
        now = datetime.now(timezone.utc)
        payload = {"updated_at": now.isoformat()}
        
        if "status" in update_data and update_data["status"] is not None:
            payload["status"] = update_data["status"]
        if "guidance_endorsed" in update_data and update_data["guidance_endorsed"] is not None:
            payload["guidance_endorsed"] = update_data["guidance_endorsed"]
            payload["guidanceEndorsed"] = update_data["guidance_endorsed"]
        if "sanction_notes" in update_data and update_data["sanction_notes"] is not None:
            payload["sanction_notes"] = update_data["sanction_notes"]
            payload["sanctionNotes"] = update_data["sanction_notes"]
        if "location" in update_data and update_data["location"] is not None:
            payload["location"] = update_data["location"]
        if "classification" in update_data and update_data["classification"] is not None:
            payload["classification"] = update_data["classification"]
        if "is_bullying" in update_data and update_data["is_bullying"] is not None:
            payload["is_bullying"] = update_data["is_bullying"]
            payload["isBullying"] = update_data["is_bullying"]
            payload["ra_10627_flag"] = update_data["is_bullying"]
            payload["ra10627Flag"] = update_data["is_bullying"]
        if "bullying_category" in update_data and update_data["bullying_category"] is not None:
            payload["bullying_category"] = update_data["bullying_category"]
            payload["bullyingCategory"] = update_data["bullying_category"]
        if "target_student_number" in update_data and update_data["target_student_number"] is not None:
            payload["target_student_number"] = update_data["target_student_number"]
            payload["targetStudentNumber"] = update_data["target_student_number"]
            
        batch = db.batch()
        batch.update(doc_ref, payload)
        current_snap = snap.to_dict() or {}
        
        AuditRepository.log_action(db, {
            "actor": "Prefect of Discipline",
            "role": "Administrator",
            "action_type": "CASE_UPDATED",
            "category": "Disciplinary",
            "details": f"Updated case docket {case_id} parameters: {list(payload.keys())}.",
            "target_id": case_id
        }, batch=batch)

        update_notif = None
        if "status" in payload or "sanction_notes" in payload:
            stu_num = current_snap.get("actual_student_number") or current_snap.get("student_number")
            owner_email = current_snap.get("owner_email") or current_snap.get("ownerEmail")
            new_st = payload.get("status") or current_snap.get("status", "Updated")
            if owner_email or (stu_num and not current_snap.get("is_anonymous")):
                update_notif = NotificationRepository.create_notification(db, {
                    "target_role": "student",
                    "student_number": stu_num,
                    "recipient_email": owner_email,
                    "title": f"Docket #{case_id} Status Updated ({new_st})",
                    "message": payload.get("sanction_notes") or f"Your docket #{case_id} has been updated to '{new_st}' by the Prefect of Discipline.",
                    "type": "Status Update",
                    "target_id": case_id
                }, batch=batch)
        
        batch.commit()
        invalidate_cache("cases", "notifications", "audit_logs")
        if update_notif:
            NotificationRepository.dispatch_email_mirror_async(db, update_notif, explicit_email=update_notif.get("recipient_email"))

        updated = current_snap
        updated.update(payload)
        return updated

    @staticmethod
    def delete_case(db: firestore.Client, case_id: str, actor: str = "Prefect of Discipline") -> bool:
        """
        Permanently deletes and expunges a mistakenly filed or draft docket.
        Records an official audit trail log of the deletion.
        """
        doc_ref = db.collection(CASES_COLLECTION).document(case_id)
        snap = doc_ref.get()
        if not snap.exists:
            return False
            
        case_data = snap.to_dict()
        classification = case_data.get("classification", "Unclassified")
        student_num = case_data.get("actual_student_number") or case_data.get("student_number")
        
        batch = db.batch()
        batch.delete(doc_ref)
        
        AuditRepository.log_action(db, {
            "actor": actor,
            "role": "Administrator",
            "action_type": "DOCKET_EXPUNGED",
            "category": "Disciplinary",
            "details": f"Permanently deleted and expunged docket {case_id} ({classification}) for student {student_num}.",
            "target_id": case_id
        }, batch=batch)
        
        batch.commit()
        invalidate_cache("cases", "audit_logs")
        return True

    @staticmethod
    def add_sanction(db: firestore.Client, case_id: str, sanction_data: Dict[str, Any]) -> Dict[str, Any]:
        """Assigns a community service or behavioral sanction to a case docket."""
        doc_ref = db.collection(CASES_COLLECTION).document(case_id)
        snap = doc_ref.get()
        if not snap.exists:
            raise ValueError(f"Case docket '{case_id}' not found.")
            
        case = snap.to_dict()
        sanctions = list(case.get("sanctions") or [])
        now = datetime.now(timezone.utc)
        
        sanction_id = f"SANC-{uuid.uuid4().hex[:6].upper()}"
        req_hours = float(sanction_data.get("required_hours", 0.0))
        new_entry = {
            "id": sanction_id,
            "sanction_type": sanction_data.get("sanction_type", "Community Service"),
            "required_hours": req_hours,
            "rendered_hours": 0.0,
            "supervisor_signoff": None,
            "status": "Pending",
            "notes": sanction_data.get("notes"),
            "completed_at": None,
            "created_at": now.isoformat()
        }
        
        sanctions.append(new_entry)
        
        batch = db.batch()
        batch.update(doc_ref, {
            "sanctions": sanctions,
            "updated_at": now.isoformat()
        })
        
        AuditRepository.log_action(db, {
            "actor": "Prefect of Discipline",
            "role": "Administrator",
            "action_type": "SANCTION_ASSIGNED",
            "category": "Sanctions",
            "details": f"Assigned {new_entry['sanction_type']} ({req_hours} hrs) to case {case_id}.",
            "target_id": case_id
        }, batch=batch)
        
        # Notify student
        sanc_notif = None
        s_num = case.get("actual_student_number") or case.get("student_number")
        owner_email = case.get("owner_email") or case.get("ownerEmail")
        if owner_email or (s_num and not case.get("is_anonymous")):
            sanc_notif = NotificationRepository.create_notification(db, {
                "target_role": "student",
                "student_number": s_num,
                "recipient_email": owner_email,
                "title": "Disciplinary Sanction Assigned",
                "message": f"Sanction '{new_entry['sanction_type']}' ({req_hours} hours) has been assigned for case {case_id}.",
                "type": "sanction",
                "target_id": case_id
            }, batch=batch)
            
        batch.commit()
        invalidate_cache("cases", "notifications", "audit_logs")
        if sanc_notif:
            NotificationRepository.dispatch_email_mirror_async(db, sanc_notif, explicit_email=owner_email)
        return new_entry

    @staticmethod
    def log_sanction_hours(
        db: firestore.Client,
        case_id: str,
        hours_rendered: float,
        supervisor: str,
        notes: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Logs community service hours, validates fulfillment, and auto-completes sanction when requirements are met.
        """
        doc_ref = db.collection(CASES_COLLECTION).document(case_id)
        snap = doc_ref.get()
        if not snap.exists:
            raise ValueError(f"Case docket '{case_id}' not found.")
            
        case = snap.to_dict()
        sanctions = list(case.get("sanctions") or [])
        if not sanctions:
            # Create a default community service sanction if none exists
            sanction_id = f"SANC-{uuid.uuid4().hex[:6].upper()}"
            sanctions.append({
                "id": sanction_id,
                "sanction_type": "Community Service",
                "required_hours": hours_rendered,
                "rendered_hours": 0.0,
                "supervisor_signoff": None,
                "status": "Pending",
                "notes": "Default community service sanction",
                "completed_at": None,
                "created_at": datetime.now(timezone.utc).isoformat()
            })
            
        # Target the first pending or in-progress sanction
        target_sanction = None
        for s in sanctions:
            if s.get("status") in ["Pending", "In Progress"]:
                target_sanction = s
                break
                
        if not target_sanction:
            target_sanction = sanctions[-1]
            
        now = datetime.now(timezone.utc)
        current_rendered = float(target_sanction.get("rendered_hours", 0.0))
        required = float(target_sanction.get("required_hours", 0.0))
        new_rendered = current_rendered + float(hours_rendered)
        target_sanction["rendered_hours"] = new_rendered
        target_sanction["supervisor_signoff"] = supervisor
        
        if notes:
            existing_notes = target_sanction.get("notes") or ""
            target_sanction["notes"] = f"{existing_notes} | [{now.strftime('%Y-%m-%d')}] {hours_rendered}h: {notes}".strip(" |")
            
        if required > 0 and new_rendered >= required:
            target_sanction["status"] = "Completed"
            target_sanction["completed_at"] = now.isoformat()
            status_msg = f"Completed all {required} required service hours."
        else:
            target_sanction["status"] = "In Progress"
            status_msg = f"Rendered {new_rendered} of {required} required hours."
            
        batch = db.batch()
        batch.update(doc_ref, {
            "sanctions": sanctions,
            "updated_at": now.isoformat()
        })
        
        AuditRepository.log_action(db, {
            "actor": supervisor,
            "role": "Supervisor",
            "action_type": "SANCTION_HOURS_LOGGED",
            "category": "Sanctions",
            "details": f"Logged {hours_rendered} hours for case {case_id}. {status_msg}",
            "target_id": case_id
        }, batch=batch)
        
        # Notify student
        hours_notif = None
        s_num = case.get("actual_student_number") or case.get("student_number")
        owner_email = case.get("owner_email") or case.get("ownerEmail")
        if owner_email or (s_num and not case.get("is_anonymous")):
            hours_notif = NotificationRepository.create_notification(db, {
                "target_role": "student",
                "student_number": s_num,
                "recipient_email": owner_email,
                "title": "Sanction Hours Recorded",
                "message": f"Successfully logged {hours_rendered}h by {supervisor}. Status: {target_sanction['status']}.",
                "type": "sanction",
                "target_id": case_id
            }, batch=batch)
            
        batch.commit()
        invalidate_cache("cases", "notifications", "audit_logs")
        if hours_notif:
            NotificationRepository.dispatch_email_mirror_async(db, hours_notif, explicit_email=owner_email)
        return {
            "case_id": case_id,
            "sanction": target_sanction,
            "all_sanctions": sanctions,
            "status_message": status_msg
        }

    @staticmethod
    def add_attachment(db: firestore.Client, case_id: str, attachment_data: Dict[str, Any]) -> Dict[str, Any]:
        """Appends evidence or photo attachment metadata to case docket."""
        doc_ref = db.collection(CASES_COLLECTION).document(case_id)
        snap = doc_ref.get()
        if not snap.exists:
            raise ValueError(f"Case docket '{case_id}' not found.")
            
        case = snap.to_dict()
        attachments = list(case.get("attachments") or [])
        attachments.append(attachment_data)
        
        now = datetime.now(timezone.utc)
        batch = db.batch()
        batch.update(doc_ref, {
            "attachments": attachments,
            "updated_at": now.isoformat()
        })
        
        AuditRepository.log_action(db, {
            "actor": attachment_data.get("uploaded_by") or "Prefect of Discipline",
            "role": "Administrator",
            "action_type": "EVIDENCE_ATTACHED",
            "category": "Evidence",
            "details": f"Attached evidence '{attachment_data.get('original_name')}' to case {case_id}.",
            "target_id": case_id
        }, batch=batch)
        
        batch.commit()
        invalidate_cache("cases", "audit_logs")
        return attachment_data

    @staticmethod
    def detect_repeat_bullying_patterns(db: firestore.Client, student_number: str) -> Dict[str, Any]:
        """
        Republic Act No. 10627 Anti-Bullying pattern detection.
        Identifies repeat perpetrators and repeat victims/targets.
        """
        clean_num = student_number.strip()
        all_cases = CaseRepository._get_all_cases_cached(db)

        offense_cases = []
        victim_cases = []

        for d in all_cases:
            is_bullying = d.get("is_bullying") or d.get("isBullying") or d.get("ra_10627_flag")
            if not is_bullying:
                continue
                
            s_num = d.get("student_number") or d.get("studentNumber")
            act_num = d.get("actual_student_number") or d.get("actualStudentNumber")
            target_num = d.get("target_student_number") or d.get("targetStudentNumber")
            
            if clean_num in (s_num, act_num):
                offense_cases.append({
                    "case_id": d.get("id"),
                    "category": d.get("bullying_category") or d.get("classification"),
                    "date": d.get("date"),
                    "status": d.get("status")
                })
                
            if clean_num == target_num:
                victim_cases.append({
                    "case_id": d.get("id"),
                    "category": d.get("bullying_category") or d.get("classification"),
                    "date": d.get("date"),
                    "status": d.get("status")
                })
                
        offense_count = len(offense_cases)
        victim_count = len(victim_cases)
        
        if offense_count >= 2:
            risk_level = "HIGH_RISK_REPEAT_OFFENDER"
            recommended_action = "Mandatory Prefect Disciplinary Board Hearing and Guidance Intervention per RA 10627 Sec 4."
        elif victim_count >= 2:
            risk_level = "REPEAT_TARGET_VULNERABLE"
            recommended_action = "Immediate Guidance Protection & Anti-Bullying Support Plan per RA 10627."
        elif offense_count == 1:
            risk_level = "FIRST_OFFENSE_MONITORING"
            recommended_action = "Counseling endorsement and close OSAS monitoring."
        else:
            risk_level = "NO_RECORD"
            recommended_action = "Standard student disciplinary standing."
            
        return {
            "student_number": clean_num,
            "offense_count": offense_count,
            "victim_count": victim_count,
            "risk_level": risk_level,
            "offense_cases": offense_cases,
            "victim_cases": victim_cases,
            "ra_10627_cases": offense_cases + victim_cases,
            "recommended_action": recommended_action,
            "evaluated_at": datetime.now(timezone.utc).isoformat()
        }

    @staticmethod
    def get_bullying_analytics(db: firestore.Client) -> Dict[str, Any]:
        """Aggregates Republic Act No. 10627 compliance statistics."""
        all_cases = CaseRepository._get_all_cases_cached(db)
        total_bullying = 0
        categories = {
            "Cyberbullying": 0,
            "Physical Bullying": 0,
            "Verbal Bullying": 0,
            "Social / Relational Exclusion": 0,
            "Gender-Based Harassment": 0,
            "Unspecified": 0
        }
        offender_map = {}
        guidance_referred = 0

        for d in all_cases:
            is_bullying = d.get("is_bullying") or d.get("isBullying") or d.get("ra_10627_flag")
            if is_bullying:
                total_bullying += 1
                cat = d.get("bullying_category") or d.get("bullyingCategory")
                if cat in categories:
                    categories[cat] += 1
                else:
                    categories["Unspecified"] += 1
                    
                s_num = d.get("actual_student_number") or d.get("student_number")
                if s_num:
                    offender_map[s_num] = offender_map.get(s_num, 0) + 1
                    
                if d.get("guidance_endorsed") or d.get("guidanceEndorsed"):
                    guidance_referred += 1
                    
        repeat_offenders_count = sum(1 for cnt in offender_map.values() if cnt >= 2)
        
        return {
            "total_bullying_incidents": total_bullying,
            "categories": categories,
            "repeat_offenders_count": repeat_offenders_count,
            "guidance_referred_count": guidance_referred,
            "compliance_framework": "Republic Act No. 10627 (Anti-Bullying Act of 2013)",
            "generated_at": datetime.now(timezone.utc).isoformat()
        }

    @staticmethod
    def reveal_identity(db: firestore.Client, case_id: str, unmasked_by: str) -> Optional[Dict[str, Any]]:
        case = CaseRepository.get_by_id(db, case_id)
        if not case:
            return None
            
        actual_num = case.get("actual_student_number") or case.get("actualStudentNumber") or case.get("student_number")
        actual_name = case.get("actual_student_name") or case.get("actualStudentName") or case.get("student_name")
        now = datetime.now(timezone.utc)
        
        # Write to audit log atomically
        batch = db.batch()
        AuditRepository.log_action(db, {
            "actor": unmasked_by,
            "role": "Prefect of Discipline",
            "action_type": "IDENTITY_REVEALED",
            "category": "Investigation",
            "details": f"Unmasked student identity for case docket {case_id}: {actual_name} ({actual_num}).",
            "target_id": case_id
        }, batch=batch)
        batch.commit()
        
        return {
            "case_id": case_id,
            "actual_student_number": actual_num,
            "actual_student_name": actual_name,
            "unmasked_by": unmasked_by,
            "timestamp": now.isoformat(),
            "notes": "Identity revealed for official OSAS disciplinary investigation."
        }

    @staticmethod
    def get_student_clearance(db: firestore.Client, student_number: str) -> Dict[str, Any]:
        """
        Evaluates Good Moral Certificate clearance eligibility based on disciplinary records
        AND sanction fulfillment (community service completion).
        """
        clean_num = student_number.strip()
        user = UserRepository.get_by_identifier(db, clean_num)
        
        student_name = user.get("student_name") if user else f"Student ({clean_num})"
        institute = user.get("institute") if user else "ICS"
        
        cases = CaseRepository.list_cases(db, student_number=clean_num, limit=200)
        active_cases = []
        resolved_count = 0
        unfulfilled_sanctions = []
        
        for c in cases:
            c_status = (c.get("status") or "").lower()
            sanctions = c.get("sanctions") or []
            
            # Check for unfulfilled sanctions
            for s in sanctions:
                s_status = s.get("status", "Pending")
                req_h = float(s.get("required_hours", 0.0))
                rend_h = float(s.get("rendered_hours", 0.0))
                if s_status in ["Pending", "In Progress"] or (req_h > 0 and rend_h < req_h):
                    unfulfilled_sanctions.append({
                        "case_id": c.get("id"),
                        "sanction_type": s.get("sanction_type", "Community Service"),
                        "required_hours": req_h,
                        "rendered_hours": rend_h,
                        "remaining_hours": max(0.0, req_h - rend_h),
                        "status": s_status
                    })
                    
            if c_status in ("resolved", "dismissed"):
                resolved_count += 1
            else:
                active_cases.append({
                    "id": c.get("id"),
                    "classification": c.get("classification"),
                    "status": c.get("status"),
                    "date": c.get("date"),
                    "institute": c.get("institute")
                })
                
        has_active_dockets = (len(active_cases) > 0)
        has_pending_sanctions = (len(unfulfilled_sanctions) > 0)
        is_cleared = (not has_active_dockets and not has_pending_sanctions)
        
        if is_cleared:
            status_label = "ELIGIBLE"
            remarks = "No active disciplinary records found. Student is eligible for Good Moral Certificate issuance."
        elif has_active_dockets:
            status_label = "FLAGGED"
            remarks = f"Student has {len(active_cases)} pending disciplinary case(s). Must clear active dockets with OSAS."
        else:
            status_label = "SANCTION_HOLD"
            rem_hrs = sum(s["remaining_hours"] for s in unfulfilled_sanctions)
            remarks = f"Student has unfulfilled community service / sanctions ({rem_hrs} hours remaining across {len(unfulfilled_sanctions)} assignment(s))."
        
        return {
            "student_number": clean_num,
            "student_name": student_name,
            "institute": institute,
            "status": status_label,
            "is_cleared": is_cleared,
            "active_cases_count": len(active_cases),
            "resolved_cases_count": resolved_count,
            "active_cases": active_cases,
            "unfulfilled_sanctions": unfulfilled_sanctions,
            "remarks": remarks,
            "evaluated_at": datetime.now(timezone.utc).isoformat()
        }

    @staticmethod
    def get_analytics(db: firestore.Client) -> Dict[str, Any]:
        """
        Computes real-time KPI totals and institute breakdown for the Executive Dashboard.
        """
        all_cases = CaseRepository._get_all_cases_cached(db)
        total = 0
        pending = 0
        investigation = 0
        guidance = 0
        resolved = 0

        by_inst = {"ICS": 0, "IBE": 0, "ITE": 0}
        by_status = {}

        for d in all_cases:
            total += 1
            status_val = d.get("status", "Pending")
            by_status[status_val] = by_status.get(status_val, 0) + 1
            
            s_lower = status_val.lower()
            if "pending" in s_lower:
                pending += 1
            elif "investigation" in s_lower or "inquiry" in s_lower:
                investigation += 1
            elif "resolved" in s_lower or "dismissed" in s_lower:
                resolved += 1
                
            if d.get("guidance_endorsed") or d.get("guidanceEndorsed"):
                guidance += 1
                
            inst_key = normalize_institute(d.get("institute"))
                
            if inst_key in by_inst:
                by_inst[inst_key] += 1
            else:
                by_inst[inst_key] = 1
                
        return {
            "total_cases": total,
            "pending_cases": pending,
            "investigation_cases": investigation,
            "guidance_referrals": guidance,
            "resolved_cases": resolved,
            "by_institute": by_inst,
            "by_status": by_status,
            "generated_at": datetime.now(timezone.utc).isoformat()
        }
