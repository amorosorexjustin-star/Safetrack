# SafeTrack Backend — FastAPI & Cloud Firestore

SafeTrack is a Disciplinary Incident Intake, Grievance Tracking, and Good Moral Clearance Verification Microservice built for Colegio de Montalban.

---

## 1. System Architecture

```text
┌──────────────────────────────────────────────┐
│  SafeTrack Frontend (SPA + Vanilla JS)       │
│  - dashboard.html & index.html (port 8080)   │
│  - app.js (SafeTrackStore + SafeTrackAPI)    │
│  - Offline-first cache in localStorage & sw  │
└──────────────────────┬───────────────────────┘
                       │ HTTP / JSON REST APIs (port 8000)
                       ▼
┌──────────────────────────────────────────────┐
│  SafeTrack Backend (FastAPI Microservice)    │
│  - Layered Architecture:                     │
│    ├── routers/     (REST Endpoints)         │
│    ├── services/    (Domain Logic & Auth)    │
│    ├── schemas/     (Pydantic Models)        │
│    └── repositories/(Firestore Transactions) │
└──────────────────────┬───────────────────────┘
                       │ gRPC / Admin SDK (asia-southeast1)
                       ▼
┌──────────────────────────────────────────────┐
│  Google Cloud Firestore Database             │
│  - Project: safetrack-e99fb (Singapore)      │
│  - Collections: cases, handbook, chats, etc. │
└──────────────────────────────────────────────┘
```

---

## 2. Running the Servers Locally

### A. Start the FastAPI Backend Server
```bash
# Option 1: Using the launcher script
python backend/run.py

# Option 2: Using uvicorn directly
uvicorn app.main:app --reload --port 8000 --app-dir backend
```
* Interactive Swagger Documentation: **`http://127.0.0.1:8000/docs`**
* Alternative ReDoc Documentation: **`http://127.0.0.1:8000/redoc`**

### B. Start the Frontend Web Server
```bash
node server.js
```
* SafeTrack Login & Portal: **`http://localhost:8080`**

---

## 3. Database & Credentials Configuration

* **Project ID:** `safetrack-e99fb`
* **Firestore Region:** `asia-southeast1` (Singapore)
* **Credentials Key:** `serviceAccountKey.json` (protected by `.gitignore`)
* **Environment Variables (`.env`):**
  ```env
  FIREBASE_CREDENTIALS_PATH=./serviceAccountKey.json
  FIRESTORE_PROJECT_ID=safetrack-e99fb
  FIRESTORE_REGION=asia-southeast1
  FASTAPI_ENV=development
  FASTAPI_HOST=127.0.0.1
  FASTAPI_PORT=8000
  CORS_ORIGINS=http://localhost:8080,http://127.0.0.1:8080
  ```

---

## 4. API Endpoints Directory

### Health & Diagnostics
* `GET /api/v1/health` — Probes FastAPI status and live Firestore connection.
* `GET /api/v1/counters/status` — Inspects atomic sequential ID counters.

### Authentication & Sessions
* `POST /api/v1/session/student` — Validates/auto-provisions student session by student number.
* `POST /api/v1/session/admin` — Authenticates OSAS Prefect / Counselor credentials.
* `GET /api/v1/session/users/{id}` — Retrieves user profile from Firestore.

### Student Handbook Offenses
* `GET /api/v1/handbook/offenses` — Returns all 57 official CDM handbook offenses (supports `?search=`).
* `GET /api/v1/handbook/offenses/{num}` — Returns single offense details.

### Disciplinary Cases & Clearance
* `POST /api/v1/cases` — Files incident docket with sequential ID (`CDM-YYYY-XXX`) and anonymous masking.
* `GET /api/v1/cases` — Lists cases with multi-field filtering (`status`, `institute`, `student_number`, `search`).
* `GET /api/v1/cases/{id}` — Fetches single case docket.
* `PATCH /api/v1/cases/{id}` — Updates case status, sanction notes, and guidance referral.
* `POST /api/v1/cases/{id}/reveal-identity` — Securely unmasks anonymous student identity and logs an audit trail event.
* `GET /api/v1/clearance/{studentNumber}` — Evaluates student eligibility for Good Moral Certificate.

### Executive Analytics & KPIs
* `GET /api/v1/analytics/summary` — Returns real-time KPI counts and institute breakdown for `ICS`, `IBA`, `IE`, and `IEd`.

### OSAS Direct Messaging & Quick Help (SOS)
* `POST /api/v1/chats` — Creates or retrieves conversation thread.
* `GET /api/v1/chats` — Lists conversation threads with unread counts.
* `GET /api/v1/chats/{thread_id}/messages` — Retrieves subcollection messages.
* `POST /api/v1/chats/{thread_id}/messages` — Sends message into subcollection.
* `POST /api/v1/chats/{thread_id}/read` — Clears thread unread counter.
* `POST /api/v1/quick-help` — Submits emergency SOS ticket (`QHB-YYYY-XXXX`).
* `GET /api/v1/quick-help` — Lists active emergency tickets.
* `PATCH /api/v1/quick-help/{id}` — Updates dispatch step index (0=Received, 1=Dispatched, 2=Intervention, 3=Resolved).
* `POST /api/v1/quick-help/{id}/escalate-chat` — Escalates emergency ticket to direct OSAS chat.

### Appointments & Walk-In Queue
* `GET /api/v1/appointments/availability` — Checks booked vs. available slots.
* `POST /api/v1/appointments/schedule` — Schedules consultation (blocks double-booking collision).
* `GET /api/v1/appointments` — Lists appointments.
* `PATCH /api/v1/appointments/{id}` — Updates appointment status.
* `POST /api/v1/appointments/walk-in` — Issues daily queue ticket (`W-01`, `W-02`...).
* `GET /api/v1/appointments/walk-in/status` — Live queue board status.
* `POST /api/v1/appointments/walk-in/call-next` — Calls next waiting ticket to "Now Serving".
* `POST /api/v1/appointments/walk-in/reset` — Resets daily queue counter.

### Notifications & Audit Trail
* `GET /api/v1/notifications` — Lists recipient notifications.
* `PATCH /api/v1/notifications/{id}/read` — Marks notification as read.
* `GET /api/v1/logs` — Lists chronological audit logs.
* `GET /api/v1/logs/export` — Downloads all audit logs as a CSV spreadsheet.

### Evidence & Photo Upload Pipeline
* `POST /api/v1/cases/{id}/attachments` — Uploads evidence photo/document (JPEG, PNG, WebP, PDF up to 5MB).
* `GET /api/v1/cases/{id}/attachments` — Lists attached evidence files for a docket.

### Sanction & Community Service Ledger
* `POST /api/v1/cases/{id}/sanctions` — Assigns community service or disciplinary sanction.
* `POST /api/v1/cases/{id}/sanction-hours` — Logs rendered hours with supervisor sign-off; auto-completes sanction.
* `GET /api/v1/cases/{id}/sanctions` — Lists sanction ledger for a case.

### Anti-Bullying Protocol (Republic Act No. 10627)
* `GET /api/v1/cases/bullying/patterns/{student_number}` — Detects repeat perpetrators or vulnerable targets.
* `GET /api/v1/analytics/bullying-incidents` — Aggregates RA 10627 compliance metrics and category breakdown.

### Good Moral Certificate Requests & Secure Printing
* `POST /api/v1/good-moral/requests` — [Student] Submits a request for a Good Moral Certificate (`GMC-YYYY-XXXX`). Prevents duplicate active requests.
* `GET /api/v1/good-moral/requests/student/{student_id}` — [Student] Lists past and present requests submitted by the student.
* `GET /api/v1/good-moral/requests/{request_id}/track` — [Student] Safe public status tracking (`Pending`, `Under Review`, `Approved`, `Ready for Pickup`).
* `GET /api/v1/good-moral/requests` — [Admin] Lists all certificate requests with status and program filtering.
* `GET /api/v1/good-moral/requests/{request_id}` — [Admin] Retrieves full request details.
* `GET /api/v1/good-moral/requests/{request_id}/audit` — [Admin] Real-time disciplinary evaluation against cases database (`CLEAR_FOR_ISSUANCE` vs `DISCIPLINARY_HOLD`).
* `PATCH /api/v1/good-moral/requests/{request_id}/status` — [Admin] Updates review status and administrative remarks with automated student alerts.
* `POST /api/v1/good-moral/requests/{request_id}/print` — [Admin Only] Authorizes, generates sequential certificate serial (`CDM-GMC-YYYY-XXXX`), SHA-256 anti-forgery token, marks completed, and logs print audit trail.
* `GET /api/v1/good-moral/verify/{verification_token}` — [Public] Third-party QR-code verification endpoint to authenticate certificate validity.

---

## 5. Running Automated Tests

```bash
python -m pytest backend/tests/ -v
```
All **27 automated tests** run across the test suite validating health, session auth, handbook, case dockets, clearance checks, sanctions ledger, RA 10627 bullying tracking, evidence uploads, cursor pagination, good moral certificate requests and printing, messaging, appointments, walk-in queue, and E2E user journeys.
