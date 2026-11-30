# SafeTrack — Incident, Grievance & Good Moral Tracking System

SafeTrack is a full-stack **Disciplinary Incident Intake, Grievance Tracking, Consultation Scheduling, and Good Moral Clearance Verification System** built for **Colegio de Montalban (OSAS & CGCC)**.

It pairs a modular **Python FastAPI microservice** backed by **Google Cloud Firestore** and **Gmail SMTP 2FA/Email Alerts** with a responsive Dark/Light web application (`upgraded_ui/`).

---

## Technologies Used

- **Backend Framework:** Python 3.10+, FastAPI, Uvicorn, Pydantic v2, `pydantic-settings`
- **Database & Cloud Services:** Google Cloud Firestore (`firebase-admin`), Gmail SMTP (`smtplib` TLS) for 2FA OTP and status email alerts
- **Security:** HMAC-SHA256 Bearer session tokens, salted password & OTP hashing, Role-Based Access Control (Student vs. OSAS/Guidance Admin), magic-byte upload validation
- **Frontend:** Semantic HTML5, CSS3 (`dashboardv3.css`, `login.css`), Tailwind CSS (`tailwind.min.css`), Vanilla JavaScript (`upgraded_ui/app_v3.js`), Service Worker (`sw.js`)
- **Testing & Deployment:** Pytest, `pytest-asyncio`, `httpx`, Docker & `docker-compose.yml`

---

## System Architecture

```text
SafeTrack/
├── assets/                          # Institutional logos & branding assets
├── backend/
│   ├── app/
│   │   ├── core/                    # Config (.env loader), Firebase init, Bearer auth, TTL cache
│   │   ├── repositories/            # Cloud Firestore data access & atomic batch transactions
│   │   ├── routers/                 # 13 FastAPI REST routers (/api/v1/*)
│   │   ├── schemas/                 # Pydantic request & response contracts (camelCase/snake_case)
│   │   └── services/                # Session, 2FA OTP, and Gmail SMTP email services
│   ├── scripts/                     # Seed & utility scripts
│   ├── tests/                       # Pytest automated API & security test suite
│   └── requirements.txt             # Backend Python dependencies
├── old_ui_backup/                   # Legacy UI snapshot
├── src/                             # Tailwind CSS source input
├── upgraded_ui/                     # Primary v3 web application served by FastAPI
│   ├── assets/                      # Frontend image assets
│   ├── index.html                   # Student & Admin authentication portal
│   ├── dashboard_v3.html            # Main Student & OSAS Admin dashboard
│   ├── dashboardv3.css              # Light/Dark theme stylesheets
│   ├── app_v3.js                    # Frontend API client & interactive views
│   ├── login.css                    # Login screen styling
│   ├── verify.html                  # Public Good Moral certificate verification page
│   ├── sw.js                        # Service worker
│   └── manifest.webmanifest         # PWA manifest
├── uploads/                         # Case evidence attachment storage directory
├── .env.example                     # Sample environment variables (never commit .env)
├── .gitignore                       # Git ignore rules protecting secrets & build artifacts
├── BACKEND.md                       # Detailed backend API documentation
├── Dockerfile                       # Container build definition
├── docker-compose.yml               # Container compose configuration
├── main.py                          # Root FastAPI launcher (`uvicorn main:app --reload`)
├── package.json                     # Optional Node static server & Tailwind CLI scripts
├── pytest.ini                       # Pytest configuration
├── requirements.txt                 # Root Python dependencies
├── server.js                        # Optional standalone Node static server (port 8080)
└── serviceAccountKey.example.json   # Template for Firebase Admin SDK JSON credentials
```

---

## Setup & Installation

### 1. Clone the Repository
```bash
git clone https://github.com/amorosorexjustin-star/Safetrack.git
cd Safetrack
```

### 2. Install Backend Dependencies (Python)
```bash
python -m venv venv
# Windows:
venv\Scripts\activate
# macOS / Linux:
source venv/bin/activate

pip install -r requirements.txt
```

### 3. Install Frontend / Tailwind Build Tools (Optional)
Required only if running the standalone static server (`node server.js`) or rebuilding Tailwind CSS:
```bash
npm install
```

### 4. Configure Environment Variables (`.env`)
Copy `.env.example` to `.env` and fill in your real values (never commit `.env`):
```bash
# Windows PowerShell:
Copy-Item .env.example .env
# macOS / Linux:
cp .env.example .env
```

Key variables in `.env`:
- `FIREBASE_CREDENTIALS_PATH=./serviceAccountKey.json`
- `FIRESTORE_PROJECT_ID`, `FIRESTORE_DATABASE_ID`, `FIRESTORE_REGION`
- `AUTH_TOKEN_SECRET`, `ADMIN_REGISTRATION_CODE`
- `ENABLE_2FA=true`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`
- Optional Google popup keys: `FIREBASE_WEB_API_KEY`, `FIREBASE_AUTH_DOMAIN`, or `GOOGLE_CLIENT_ID`

### 5. Add Firebase Service Account Credentials
1. Download your Firebase Admin SDK private key JSON from the Firebase Console (**Project Settings → Service Accounts**).
2. Save it in the project root as `serviceAccountKey.json` (see `serviceAccountKey.example.json` for structure). Never commit this file to Git.

---

## Running the Application

### Start Backend + Frontend Together (Recommended)
FastAPI serves both the `/api/v1/*` backend endpoints and the `upgraded_ui/` web application:
```bash
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```
- **Web App (Login & Dashboard):** `http://127.0.0.1:8000/`
- **Interactive Swagger API Docs:** `http://127.0.0.1:8000/docs`
- **ReDoc API Docs:** `http://127.0.0.1:8000/redoc`
- **Health Check:** `http://127.0.0.1:8000/api/v1/health`

### Optional: Separate Frontend Static Server
If serving frontend files separately during development:
```bash
node server.js
```
Open `http://localhost:8080` (ensure `http://localhost:8080` is listed in `CORS_ORIGINS` inside `.env`).

---

## Running Backend Tests

```bash
pytest backend/tests -v
```
