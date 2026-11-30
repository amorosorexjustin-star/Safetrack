"""
SafeTrack - Phase 7 Wiring Script
Inserts the SafeTrackAPI client and connects SafeTrackStore, Auth, Appointments,
and Quick Help handlers in app.js without altering any HTML, CSS, or DOM IDs.
"""

from pathlib import Path

app_js_path = Path(__file__).resolve().parent.parent / "app.js"

with open(app_js_path, "r", encoding="utf-8", errors="ignore") as f:
    content = f.read()

# 1. API Client Definition to insert above class SafeTrackStore
API_CLIENT_CODE = '''// ========================================================
// FASTAPI MICROSERVICE CLIENT (Phase 7 Frontend Integration)
// ========================================================
const SAFETRACK_API_BASE = 'http://localhost:8000/api/v1';

const SafeTrackAPI = {
  isOnline: false,

  async ping() {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/health`, { signal: AbortSignal.timeout(1500) });
      if (res.ok) {
        const data = await res.json();
        this.isOnline = (data.status === 'healthy');
        return this.isOnline;
      }
    } catch (e) {
      this.isOnline = false;
    }
    return false;
  },

  async loginStudent(studentNumber, name, institute) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/session/student`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentNumber: studentNumber,
          name: name,
          institute: institute
        }),
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Student auth offline fallback:', e);
    }
    return null;
  },

  async loginAdmin(username, password) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/session/admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username,
          password: password
        }),
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Admin auth offline fallback:', e);
    }
    return null;
  },

  async fetchCases() {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/cases`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        const data = await res.json();
        return data.items || [];
      }
    } catch (e) {
      console.warn('[SafeTrack API] Cases fetch fallback:', e);
    }
    return null;
  },

  async createCase(caseData) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/cases`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentNumber: caseData.studentNumber || caseData.student_number,
          studentName: caseData.studentName || caseData.student_name,
          institute: caseData.institute,
          classification: caseData.classification,
          date: caseData.date,
          location: caseData.location,
          description: caseData.description,
          complainant: caseData.complainant,
          isAnonymous: Boolean(caseData.isAnonymous || caseData.is_anonymous),
          guidanceEndorsed: Boolean(caseData.guidanceEndorsed || caseData.guidance_endorsed),
          evidenceNotes: caseData.sanctionNotes || caseData.sanction_notes
        }),
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Create case fallback:', e);
    }
    return null;
  },

  async updateCase(caseId, updateData) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/cases/${encodeURIComponent(caseId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: updateData.status,
          guidanceEndorsed: updateData.guidanceEndorsed,
          sanctionNotes: updateData.sanctionNotes || updateData.sanction_notes
        }),
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Case update fallback:', e);
    }
    return null;
  },

  async checkClearance(studentNumber) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/clearance/${encodeURIComponent(studentNumber)}`, {
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Clearance check fallback:', e);
    }
    return null;
  },

  async fetchAnalytics() {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/analytics/summary`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Analytics fallback:', e);
    }
    return null;
  },

  async fetchHandbookOffenses() {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/handbook/offenses`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        const data = await res.json();
        return data.items || [];
      }
    } catch (e) {
      console.warn('[SafeTrack API] Handbook fallback:', e);
    }
    return null;
  },

  async submitQuickHelp(ticket) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/quick-help`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: ticket.category || 'Immediate Assistance',
          urgency: ticket.urgency || 'Urgent',
          location: ticket.location || 'Campus Grounds',
          description: ticket.description || 'Quick Help Request',
          studentNumber: ticket.studentNumber || ticket.student_number,
          studentName: ticket.studentName || ticket.student_name,
          institute: ticket.institute || 'ICS',
          isAnonymous: Boolean(ticket.isAnonymous)
        }),
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Quick help fallback:', e);
    }
    return null;
  },

  async scheduleAppointment(appt) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/appointments/schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          office: appt.office || 'OSAS Prefect Desk',
          category: appt.category || 'General Consultation',
          date: appt.date,
          slot: appt.slot,
          studentNumber: appt.studentNumber || appt.student_number,
          studentName: appt.studentName || appt.student_name,
          type: appt.type || 'Face-to-Face',
          notes: appt.notes
        }),
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Appointment scheduling fallback:', e);
    }
    return null;
  },

  async issueWalkIn(ticket) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/appointments/walk-in`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          office: ticket.office || 'OSAS Prefect Desk',
          category: ticket.category || 'Walk-In Assistance',
          studentNumber: ticket.studentNumber,
          studentName: ticket.studentName,
          notes: ticket.notes
        }),
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Walk-in fallback:', e);
    }
    return null;
  },

  async sendChatMessage(threadId, msg) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/chats/${encodeURIComponent(threadId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender: msg.sender || 'student',
          senderName: msg.senderName || msg.sender_name || 'User',
          role: msg.role || 'Student',
          text: msg.text
        }),
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Chat message fallback:', e);
    }
    return null;
  }
};
window.SafeTrackAPI = SafeTrackAPI;

'''

# Insertion 1: Add SafeTrackAPI above class SafeTrackStore
target_store_header = """// ========================================================
// DATA ACCESS LAYER: SafeTrackStore
// ========================================================
class SafeTrackStore {"""

replacement_store_header = API_CLIENT_CODE + """// ========================================================
// DATA ACCESS LAYER: SafeTrackStore
// ========================================================
class SafeTrackStore {"""

assert target_store_header in content, "target_store_header not found in app.js"
content = content.replace(target_store_header, replacement_store_header, 1)

# Insertion 2: Add remote sync in SafeTrackStore constructor
target_constructor = """  constructor() {
    this.cases = this.loadCases();
    this.myReportIds = this.loadMyReportIds();
  }"""

replacement_constructor = """  constructor() {
    this.cases = this.loadCases();
    this.myReportIds = this.loadMyReportIds();
    this.syncRemoteCases();
  }

  async syncRemoteCases() {
    try {
      const remoteCases = await SafeTrackAPI.fetchCases();
      if (Array.isArray(remoteCases) && remoteCases.length > 0) {
        const localMap = new Map(this.cases.map(c => [c.id, c]));
        let updated = false;
        for (const rc of remoteCases) {
          if (!localMap.has(rc.id)) {
            this.cases.unshift(rc);
            updated = true;
          } else {
            const local = localMap.get(rc.id);
            if (local.status !== rc.status || local.sanctionNotes !== rc.sanctionNotes) {
              Object.assign(local, rc);
              updated = true;
            }
          }
        }
        if (updated) {
          this.saveCases(this.cases);
          if (typeof renderIncidentTable === 'function') renderIncidentTable();
          if (typeof renderReportsList === 'function') renderReportsList();
          if (typeof updateKPIs === 'function') updateKPIs();
        }
      }
    } catch (e) {
      console.warn('[SafeTrackStore] Remote case sync error:', e);
    }
  }"""

assert target_constructor in content, "target_constructor not found in app.js"
content = content.replace(target_constructor, replacement_constructor, 1)

# Insertion 3: Sync new case in addCase
target_add_case = """  addCase(newCase, isStudentFiler = true) {
    this.cases.unshift(newCase);
    this.saveCases(this.cases);
    if (isStudentFiler) {
      this.addMyReportId(newCase.id);
    }
  }"""

replacement_add_case = """  addCase(newCase, isStudentFiler = true) {
    this.cases.unshift(newCase);
    this.saveCases(this.cases);
    if (isStudentFiler) {
      this.addMyReportId(newCase.id);
    }
    // Async synchronization with FastAPI + Cloud Firestore
    if (window.SafeTrackAPI) {
      SafeTrackAPI.createCase(newCase).catch(err => console.warn('[SafeTrackStore] Case remote sync:', err));
    }
  }"""

assert target_add_case in content, "target_add_case not found in app.js"
content = content.replace(target_add_case, replacement_add_case, 1)

# Insertion 4: Sync case status update
target_update_status = """  updateStatus(id, newStatus) {
    const item = this.getById(id);
    if (!item) return;

    let normalized = newStatus;
    if (newStatus === 'Pending Hearing') normalized = 'Pending';
    if (newStatus === 'Under Investigation') normalized = 'Investigation';

    item.status = normalized;
    this.saveCases(this.cases);
    return item;
  }"""

replacement_update_status = """  updateStatus(id, newStatus) {
    const item = this.getById(id);
    if (!item) return;

    let normalized = newStatus;
    if (newStatus === 'Pending Hearing') normalized = 'Pending';
    if (newStatus === 'Under Investigation') normalized = 'Investigation';

    item.status = normalized;
    this.saveCases(this.cases);
    if (window.SafeTrackAPI) {
      SafeTrackAPI.updateCase(id, { status: normalized }).catch(err => console.warn('[SafeTrackStore] Status remote sync:', err));
    }
    return item;
  }"""

assert target_update_status in content, "target_update_status not found in app.js"
content = content.replace(target_update_status, replacement_update_status, 1)

# Insertion 5: Sync quick help in saveQuickHelpRequests
target_save_qh = """function saveQuickHelpRequests(items) {
  localStorage.setItem(STORAGE_KEY_QUICK_HELP, JSON.stringify(items));
}"""

replacement_save_qh = """function saveQuickHelpRequests(items) {
  localStorage.setItem(STORAGE_KEY_QUICK_HELP, JSON.stringify(items));
  if (window.SafeTrackAPI && Array.isArray(items) && items.length > 0) {
    SafeTrackAPI.submitQuickHelp(items[0]).catch(e => console.warn('[SafeTrack API] SOS remote sync:', e));
  }
}"""

assert target_save_qh in content, "target_save_qh not found in app.js"
content = content.replace(target_save_qh, replacement_save_qh, 1)

# Insertion 6: Sync appointments in saveAppointments
target_save_appt = """function saveAppointments(items) {
  localStorage.setItem(STORAGE_KEY_APPOINTMENTS, JSON.stringify(items));
}"""

replacement_save_appt = """function saveAppointments(items) {
  localStorage.setItem(STORAGE_KEY_APPOINTMENTS, JSON.stringify(items));
  if (window.SafeTrackAPI && Array.isArray(items) && items.length > 0) {
    const latest = items[0];
    if (latest && (latest.id || '').includes('WALK-IN')) {
      SafeTrackAPI.issueWalkIn(latest).catch(e => console.warn('[SafeTrack API] Walk-in sync:', e));
    } else if (latest) {
      SafeTrackAPI.scheduleAppointment(latest).catch(e => console.warn('[SafeTrack API] Appt sync:', e));
    }
  }
}"""

assert target_save_appt in content, "target_save_appt not found in app.js"
content = content.replace(target_save_appt, replacement_save_appt, 1)

# Insertion 7: Auth submit handler with remote authentication & offline fallback
target_auth_submit = """function handleAuthSubmit(event) {
  if (event && event.preventDefault) event.preventDefault();
  const fStudent = document.getElementById('form-student-login');
  if (fStudent && !fStudent.classList.contains('hidden')) {
    const studentIdInput = document.getElementById('auth-input-user') || document.getElementById('input-student-auth-id');
    const studentId = (studentIdInput?.value || '').trim() || '23-01842';
    const session = {
      token: 'cdm_auth_' + Date.now() + '_' + Math.random().toString(36).substring(2, 10),
      role: 'Student Portal',
      roleType: 'student',
      user: studentId,
      studentNumber: studentId,
      studentName: 'Student User (' + studentId + ')',
      loginTimestamp: Date.now(),
      loginTime: new Date().toISOString()
    };
    setActiveSession(session);
    sessionStorage.setItem(STORAGE_KEY_ACTIVE_TAB, 'home');
    window.location.replace('./dashboard.html');
  } else {
    const username = document.getElementById('input-admin-auth-user')?.value.trim() || 'prefect@cdm.edu.ph';
    const password = document.getElementById('input-admin-auth-pass')?.value.trim() || 'cdm_admin_2024';
    executeAdminLogin(username, password);
  }
}"""

replacement_auth_submit = """async function handleAuthSubmit(event) {
  if (event && event.preventDefault) event.preventDefault();
  const fStudent = document.getElementById('form-student-login');
  if (fStudent && !fStudent.classList.contains('hidden')) {
    const studentIdInput = document.getElementById('auth-input-user') || document.getElementById('input-student-auth-id');
    const studentId = (studentIdInput?.value || '').trim() || '23-01842';
    
    let session = null;
    if (window.SafeTrackAPI) {
      const remoteSession = await SafeTrackAPI.loginStudent(studentId);
      if (remoteSession && remoteSession.token) {
        session = remoteSession;
      }
    }
    if (!session) {
      session = {
        token: 'cdm_auth_' + Date.now() + '_' + Math.random().toString(36).substring(2, 10),
        role: 'Student Portal',
        roleType: 'student',
        user: studentId,
        studentNumber: studentId,
        studentName: 'Student User (' + studentId + ')',
        loginTimestamp: Date.now(),
        loginTime: new Date().toISOString()
      };
    }
    setActiveSession(session);
    sessionStorage.setItem(STORAGE_KEY_ACTIVE_TAB, 'home');
    window.location.replace('./dashboard.html');
  } else {
    const username = document.getElementById('input-admin-auth-user')?.value.trim() || 'prefect@cdm.edu.ph';
    const password = document.getElementById('input-admin-auth-pass')?.value.trim() || 'cdm_admin_2024';
    await executeAdminLogin(username, password);
  }
}"""

assert target_auth_submit in content, "target_auth_submit not found in app.js"
content = content.replace(target_auth_submit, replacement_auth_submit, 1)

# Write modified content
with open(app_js_path, "w", encoding="utf-8") as f:
    f.write(content)

print("[OK] app.js successfully patched with SafeTrackAPI and offline-first synchronization!")
