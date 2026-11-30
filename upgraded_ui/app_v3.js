// SafeTrack (Colegio de Montalban) - Multi-Screen SPA Architecture
// Unified Disciplinary Incident, Grievance Intake, and Disciplinary Clearance System

// ========================================================
// STORAGE KEYS & SEED DATA
// ========================================================
const STORAGE_KEY_CASES = 'cdm_safetrack_cases';
const STORAGE_KEY_CASES_ALT = 'safetrack_cases';
const STORAGE_KEY_SESSION = 'safetrack_active_session';
const STORAGE_KEY_TOKEN = 'safetrack_auth_token';
const STORAGE_KEY_ACTIVE_TAB = 'safetrack_active_tab';
const STORAGE_KEY_ACTIVE_DOCKET = 'safetrack_active_docket';
const STORAGE_KEY_MY_REPORTS = 'cdm_safetrack_my_reports';
const STORAGE_KEY_MESSAGES = 'safetrack_messages';
const STORAGE_KEY_DATA_OWNER = 'safetrack_cache_owner';

function isDashboardPageDOM() {
  return Boolean(typeof document !== 'undefined' && (document.getElementById('screen-student') || document.getElementById('screen-admin')));
}

function getRawStoredSessionSafe() {
  try {
    const raw = (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(STORAGE_KEY_SESSION)) ||
      (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY_SESSION));
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function isSeedAllowedForSession(session) {
  const s = session || getRawStoredSessionSafe();
  if (!s) return false;
  const roleType = String(s.roleType || s.role || '').toLowerCase();
  return roleType === 'admin' || roleType === 'prefect' || roleType === 'guidance' || s.role === 'Prefect Desk (Admin)';
}

function getAccountOwnerIdentity(session) {
  const s = session || (typeof getActiveSession === 'function' ? getActiveSession() : null) || getRawStoredSessionSafe();
  if (!s) return { email: '', studentNumber: '', accountId: '' };
  const roleType = String(s.roleType || s.role || '').toLowerCase();
  if (roleType === 'admin' || roleType === 'prefect' || roleType === 'guidance' || s.role === 'Prefect Desk (Admin)' || s.role === 'OSAS Prefect of Discipline' || s.role === 'CGCC College Guidance' || s.role === 'Guidance Counselor Desk') {
    return {
      email: String(s.email || s.username || s.studentNumber || '').trim().toLowerCase(),
      studentNumber: '',
      accountId: '__ADMIN__'
    };
  }
  const rawEmail = String(s.email || (String(s.user || '').includes('@') ? s.user : '') || '').trim().toLowerCase();
  const rawStu = String(s.studentNumber || s.student_number || (!String(s.user || '').includes('@') ? s.user : '') || '').trim().toUpperCase();
  const cleanStu = rawStu === 'ANONYMOUS' ? '' : rawStu;
  const accountId = rawEmail || cleanStu || (rawStu === 'ANONYMOUS' ? '__ANON__' : '');
  return { email: rawEmail, studentNumber: cleanStu, accountId };
}

function getSessionCacheOwnerKey(session) {
  const s = session || getRawStoredSessionSafe();
  if (!s) return '';
  const roleType = String(s.roleType || s.role || '').toLowerCase();
  if (roleType === 'admin' || roleType === 'prefect' || roleType === 'guidance' || s.role === 'Prefect Desk (Admin)') {
    return '__ADMIN__';
  }
  const identity = getAccountOwnerIdentity(s);
  if (identity.email) return `EMAIL:${identity.email}`;
  if (identity.studentNumber) return `STU:${identity.studentNumber}`;
  if (String(s.studentNumber || s.user || '').trim().toUpperCase() === 'ANONYMOUS') return '__ANON__';
  return '';
}

function doesRecordBelongToStudent(record, session, myReportIds = []) {
  if (!record) return false;
  const s = session || (typeof getActiveSession === 'function' ? getActiveSession() : null) || getRawStoredSessionSafe();
  if (!s) return false;
  if (typeof isAdminSession === 'function' && isAdminSession(s)) return true;

  const { email, studentNumber, accountId } = getAccountOwnerIdentity(s);
  const recEmail = String(record.ownerEmail || record.reporterEmail || '').trim().toLowerCase();
  const recAccountId = String(record.reporterAccountId || '').trim().toLowerCase();

  // If the record explicitly carries ownerEmail or reporterAccountId, enforce strict match
  if (recEmail || recAccountId) {
    if (email && (recEmail === email || recAccountId === email)) return true;
    if (accountId && (recAccountId === accountId.toLowerCase() || recEmail === accountId.toLowerCase())) return true;
    return false;
  }

  // Fallback for legacy/seeded records authored without explicit ownerEmail
  const recId = record.id || record.docket || record.threadId;
  if (recId && Array.isArray(myReportIds) && myReportIds.includes(recId)) return true;
  if (studentNumber) {
    const num1 = String(record.studentNumber || record.student_number || record.studentId || '').trim().toUpperCase();
    const num2 = String(record.actualStudentNumber || record.actual_student_number || '').trim().toUpperCase();
    return num1 === studentNumber || num2 === studentNumber;
  }
  return false;
}

function safeStorageSetItem(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    console.warn(`[SafeTrack Storage] Failed to persist "${key}" (${err?.name || err?.message}):`, err);
    return false;
  }
}

function clearScopedRecordCaches() {
  const scopedKeys = [
    STORAGE_KEY_CASES,
    STORAGE_KEY_CASES_ALT,
    STORAGE_KEY_MY_REPORTS,
    STORAGE_KEY_MESSAGES,
    'safetrack_messages_ver',
    'safetrack_messages_schema_v',
    'safetrack_quick_help_requests',
    'safetrack_notifications',
    'safetrack_audit_logs',
    'safetrack_appointments',
    'safetrack_gmc_requests',
    STORAGE_KEY_DATA_OWNER
  ];
  try {
    scopedKeys.forEach((k) => localStorage.removeItem(k));
  } catch (_) { }
}

function syncScopedLocalCacheOwner(session) {
  const ownerKey = getSessionCacheOwnerKey(session);
  if (!ownerKey) return;
  try {
    const prevOwner = localStorage.getItem(STORAGE_KEY_DATA_OWNER);
    if (prevOwner !== ownerKey) {
      if (ownerKey.startsWith('ADMIN:') || session?.roleType === 'admin') {
        localStorage.removeItem(STORAGE_KEY_MY_REPORTS);
      } else {
        clearScopedRecordCaches();
      }
      localStorage.setItem(STORAGE_KEY_DATA_OWNER, ownerKey);
    }
  } catch (_) { }
}

// Consistent Asia/Manila time & date formatters matching backend chat/timestamp format
const SAFETRACK_MANILA_TZ = 'Asia/Manila';
const SAFETRACK_DELETED_MSG_KEY = 'safetrack_deleted_chat_msg_ids';

function getManilaTimeStr(dateObj = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: SAFETRACK_MANILA_TZ,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(dateObj);
  } catch (_) {
    return dateObj.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
  }
}

function getManilaDateStr(dateObj = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: SAFETRACK_MANILA_TZ,
      month: 'short',
      day: '2-digit',
      year: 'numeric'
    }).format(dateObj);
  } catch (_) {
    return dateObj.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
  }
}

function normalizeChatDateLabel(rawDate) {
  const s = String(rawDate || '').trim();
  if (!s || s.toLowerCase() === 'today') return getManilaDateStr();
  return s;
}

function generateClientMsgId() {
  return 'cmsg-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
}

function getDeletedOSASMsgSet() {
  try {
    const raw = sessionStorage.getItem(SAFETRACK_DELETED_MSG_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch (_) {
    return new Set();
  }
}

function markOSASMsgDeletedLocal(msgId) {
  if (!msgId) return;
  try {
    const set = getDeletedOSASMsgSet();
    set.add(String(msgId));
    sessionStorage.setItem(SAFETRACK_DELETED_MSG_KEY, JSON.stringify(Array.from(set).slice(-200)));
  } catch (_) { }
}

function extractApiErrorDetail(data, fallbackMsg = 'Request failed.') {
  if (!data) return fallbackMsg;
  if (typeof data === 'string') return data || fallbackMsg;
  const d = data.detail;
  if (typeof d === 'string' && d.trim()) return d.trim();
  if (Array.isArray(d) && d.length > 0) {
    const formatted = d
      .map((item) => {
        if (typeof item === 'string') return item;
        const msg = item?.msg || item?.message || '';
        const locArr = Array.isArray(item?.loc) ? item.loc.filter((p) => p !== 'body' && p !== 'query') : [];
        const field = locArr.length ? `${locArr.join('.')} ` : '';
        return msg ? `${field}${msg}`.trim() : '';
      })
      .filter(Boolean);
    if (formatted.length > 0) return formatted.join('; ');
  }
  if (d && typeof d === 'object' && d.message) return String(d.message);
  if (typeof data.message === 'string' && data.message.trim()) return data.message.trim();
  return fallbackMsg;
}

let _safeTrackConfirmCallback = null;
function openSafeTrackConfirmModal({ title = 'Confirm Action', message = 'Are you sure you want to proceed?', confirmLabel = 'Confirm', tone = 'danger', onConfirm = null } = {}) {
  const modal = document.getElementById('modal-confirm-safetrack');
  const titleEl = document.getElementById('st-confirm-title');
  const msgEl = document.getElementById('st-confirm-message');
  const proceedBtn = document.getElementById('btn-st-confirm-proceed');
  const iconBox = document.getElementById('st-confirm-icon-box');

  if (!modal || !proceedBtn) {
    if (typeof onConfirm === 'function') onConfirm();
    return;
  }

  if (titleEl) titleEl.textContent = title;
  if (msgEl) msgEl.textContent = message;
  proceedBtn.textContent = confirmLabel;

  if (tone === 'primary' || tone === 'info') {
    proceedBtn.className = 'w-full sm:w-auto px-5 py-2 rounded-xl bg-[#2563eb] hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition cursor-pointer';
    if (iconBox) iconBox.className = 'size-10 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0';
  } else {
    proceedBtn.className = 'w-full sm:w-auto px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm transition cursor-pointer';
    if (iconBox) iconBox.className = 'size-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0';
  }

  _safeTrackConfirmCallback = typeof onConfirm === 'function' ? onConfirm : null;
  proceedBtn.onclick = async () => {
    const cb = _safeTrackConfirmCallback;
    closeSafeTrackConfirmModal();
    if (cb) await cb();
  };

  modal.classList.remove('hidden');
  modal.style.display = 'flex';
}
window.openSafeTrackConfirmModal = openSafeTrackConfirmModal;

function closeSafeTrackConfirmModal() {
  const modal = document.getElementById('modal-confirm-safetrack');
  _safeTrackConfirmCallback = null;
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
}
window.closeSafeTrackConfirmModal = closeSafeTrackConfirmModal;

// 6 Seed Disciplinary Case Records
const INITIAL_CASES = [
  {
    id: 'CDM-2024-001',
    studentNumber: '22-01492',
    studentName: 'Christian Reyes',
    institute: 'ICS',
    classification: 'Article VI, Sec 4.56 — AI Tool Misuse & Generative Academic Fraud',
    date: '2024-09-14',
    location: 'ICS Computer Lab 3',
    description: 'Uncredited code submission and unauthorized collaboration detected during 3rd Year Midterm Systems Analysis examination.',
    complainant: 'Prof. M. Santos (Faculty)',
    isAnonymous: false,
    isAnonymousToPublic: false,
    guidanceEndorsed: true,
    status: 'Resolved',
    sanctionNotes: 'Formal reprimand issued; completed 10 hours laboratory assistant duty; grade penalty applied. Case resolved and cleared.'
  },
  {
    id: 'CDM-2024-002',
    studentNumber: 'Anonymous Montalbano #4812',
    studentName: 'Anonymous Montalbano #4812',
    institute: 'IBE',
    classification: 'Article VI, Sec 4.55 — Online Harassment & Cyberbullying',
    date: '2024-10-02',
    location: 'Business Hall Quadrangle',
    description: 'Verbal intimidation and derogatory social media posts targeting a second-year BSBA student.',
    complainant: 'Confidential OSA Protected Report',
    isAnonymous: true,
    isAnonymousToPublic: true,
    maskedAlias: 'Anonymous Montalbano #4812',
    actualStudentNumber: '24-52097',
    actualStudentName: 'Student Montalbano',
    guidanceEndorsed: true,
    status: 'Pending',
    sanctionNotes: '[CONFIDENTIAL REPORT] Identity securely verified and confirmed by OSA: Student Montalbano (24-52097). Masked from public viewing.'
  },
  {
    id: 'CDM-2024-003',
    studentNumber: '21-00213',
    studentName: 'Mark Joseph Villanueva',
    institute: 'ICS',
    classification: 'Article VI, Sec 4.36 — Defacing Property & Vandalism',
    date: '2024-10-18',
    location: 'Engineering Workshop Building B',
    description: 'Defacement of drafting workstations and unauthorized dismantling of laboratory electronics testing gear.',
    complainant: 'Engr. D. Bautista (Dept Head)',
    isAnonymous: false,
    isAnonymousToPublic: false,
    guidanceEndorsed: false,
    status: 'Investigation',
    sanctionNotes: 'CCTV footage under forensic review. Awaiting official restitution estimate from Campus Property Custodian.'
  },
  {
    id: 'CDM-2024-004',
    studentNumber: '24-03912',
    studentName: 'Alyssa Marie Flores',
    institute: 'ITE',
    classification: 'Article VI, Sec 4.10 — Non-wearing / Improper Uniform & ID Card',
    date: '2024-10-25',
    location: 'Main Campus Entrance Gate',
    description: 'Repeated non-wearing of official institutional ID card and non-adherence to ITE prescribed student uniform guidelines.',
    complainant: 'Campus Security Office',
    isAnonymous: false,
    isAnonymousToPublic: false,
    guidanceEndorsed: false,
    status: 'Resolved',
    sanctionNotes: 'First formal warning issued. Signed promissory agreement with the Office of the Prefect of Discipline.'
  },
  {
    id: 'CDM-2024-005',
    studentNumber: '23-09431',
    studentName: 'Joshua David Aquino',
    institute: 'ICS',
    classification: 'Article VI, Sec 4.5 — Campus Disturbance & Noise Commotion',
    date: '2024-11-01',
    location: 'Audio Visual Room 2',
    description: 'Disruptive altercation and shouting confrontation during an inter-institute tech colloquium session.',
    complainant: "Dean's Office Staff",
    isAnonymous: false,
    isAnonymousToPublic: false,
    guidanceEndorsed: true,
    status: 'Investigation',
    sanctionNotes: 'Summoned for preliminary conciliation conference at the College Guidance & Counseling Center (CGCC).'
  },
  {
    id: 'CDM-2024-006',
    studentNumber: '22-04518',
    studentName: 'Patricia Mae Santos',
    institute: 'ITE',
    classification: 'Article VI, Sec 4.3 — Smoking / Vaping within Campus',
    date: '2024-11-03',
    location: 'Education Wing Restroom Area',
    description: 'Possession and usage of prohibited electronic vaporizing device inside campus academic premises.',
    complainant: 'Maintenance Staff',
    isAnonymous: false,
    isAnonymousToPublic: false,
    guidanceEndorsed: true,
    status: 'Pending',
    sanctionNotes: 'Vape device confiscated. Awaiting conference with parent/guardian and Student Discipline Committee.'
  }
];

// Seeded Two-Way OSAS Consultation & Guidance Messages
const INITIAL_MESSAGES = [
  {
    threadId: 'CDM-2024-002',
    title: 'Bullying / Harassment Inquiry',
    docket: 'CDM-2024-002',
    classification: 'Article VI, Sec 4.55 — Online Harassment & Cyberbullying',
    status: 'Awaiting Student Reply',
    participant: 'Anonymous Montalbano #4812',
    studentNumber: '24-52097',
    actualStudentName: 'Student Montalbano',
    studentName: 'Anonymous Montalbano #4812',
    institute: 'IBE',
    isAnonymous: true,
    isAnonymousToPublic: true,
    maskedAlias: 'Anonymous Montalbano #4812',
    unreadCount: 1,
    lastUpdate: '9:20 AM',
    lastDate: 'Today',
    date: '2024-10-02',
    location: 'Business Hall Quadrangle',
    referral: 'CGCC Guidance Endorsed',
    sanctions: 'Pending formal Board conciliation hearing',
    messages: [
      {
        id: 'msg-2002-1',
        sender: 'osa',
        senderName: 'Office of Student Affairs (Prefect Desk)',
        role: 'OSAS Officer',
        type: 'text',
        text: 'Official Notice: Case Docket #CDM-2024-002 has been docketed with OSAS under RA 10627 (Anti-Bullying Act) provisions. All proceedings and disclosures in this channel remain strictly confidential.',
        timestamp: '1:30 PM',
        date: 'Oct 24, 2026',
        status: 'seen'
      },
      {
        id: 'msg-2002-2',
        sender: 'osa',
        senderName: 'Officer ErNiel',
        role: 'OSAS Officer',
        type: 'text',
        text: 'Good day Montalbano. Here is the institutional copy of your filed incident summary. Please review and confirm your availability for a confidential preliminary conciliation.',
        timestamp: '1:32 PM',
        date: 'Oct 24, 2026',
        status: 'seen'
      },
      {
        id: 'msg-2002-3',
        sender: 'student',
        senderName: 'Anonymous Montalbano #4812',
        role: 'Student (Protected)',
        type: 'text',
        text: 'Noted with thanks, Officer ErNiel. I have received the schedule and documentation. I will be present.',
        timestamp: '1:40 PM',
        date: 'Oct 24, 2026',
        status: 'seen'
      },
      {
        id: 'msg-2002-4',
        sender: 'student',
        senderName: 'Anonymous Montalbano #4812',
        role: 'Student (Protected)',
        type: 'photo',
        text: 'Here is the screenshot of the group chat messages from the quadrangle incident as requested for evidentiary validation.',
        attachment: {
          type: 'image',
          name: 'Harassment_Evidence_Screenshot.png',
          size: '1.2 MB',
          url: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI2MDAiIGhlaWdodD0iMzQwIiB2aWV3Qm94PSIwIDAgNjAwIDM0MCI+PHJlY3Qgd2lkdGg9IjYwMCIgaGVpZ2h0PSIzNDAiIGZpbGw9IiMwZjE3MmEiLz48cmVjdCB4PSIyMCIgeT0iMjAiIHdpZHRoPSI1NjAiIGhlaWdodD0iMzAwIiByeD0iMTYiIGZpbGw9IiMxZTI5M2IiIHN0cm9rZT0iIzMzNDE1NSIgc3Ryb2tlLXdpZHRoPSIyIi8+PHRleHQgeD0iNTAiIHk9IjcwIiBmaWxsPSIjNjBhNWZhIiBmb250LWZhbWlseT0ic2Fucy1zZXJpZiIgZm9udC1zaXplPSIxNSIgZm9udC13ZWlnaHQ9ImJvbGQiPlNBRkUgVFJBQ0sgLSBFVklERU5DRSBDQVBUVVJFICNDRE0tMjAyNC0wMDI8L3RleHQ+PHRleHQgeD0iNTAiIHk9IjEwNSIgZmlsbD0iIzk0YTNiOCIgZm9udC1mYW1pbHk9InNhbnMtc2VyaWYiIGZvbnQtc2l6ZT0iMTMiPlRpbWVzdGFtcDogMjAyNC0xMC0wMiAxNDoxNSBQSFQgfCBMb2NhdGlvbjogUXVhZHJhbmdsZTwvdGV4dD48cmVjdCB4PSI1MCIgeT0iMTMwIiB3aWR0aD0iNTAwIiBoZWlnaHQ9IjE1MCIgcng9IjEwIiBmaWxsPSIjMGIxMzI5Ii8+PHRleHQgeD0iNzAiIHk9IjE3MCIgZmlsbD0iI2NiZDVlMSIgZm9udC1mYW1pbHk9Im1vbm9zcGFjZSIgZm9udC1zaXplPSIxMyI+Jmd0OyBbRGlnaXRhbCBIYXJhc3NtZW50IFRyYW5zY3JpcHQgTG9nc108L3RleHQ+PHRleHQgeD0iNzAiIHk9IjIwMCIgZmlsbD0iIzM4YmRmOCIgZm9udC1mYW1pbHk9Im1vbm9zcGFjZSIgZm9udC1zaXplPSIxMiI+U3ViamVjdDogR3JvdXAgY2hhdCBpbnRpbWlkYXRpb24gYW5kIHVuYXV0aG9yaXplZCByZWNvcmRpbmc8L3RleHQ+PHRleHQgeD0iNzAiIHk9IjIzMCIgZmlsbD0iIzM0ZDM5OSIgZm9udC1mYW1pbHk9Im1vbm9zcGFjZSIgZm9udC1zaXplPSIxMiI+VmVyaWZpZWQgYnkgT1NBUyBJbnRlZ3JpdHkgVmFsaWRhdG9yOiBQQVNTIChFbmNyeXB0ZWQpPC90ZXh0PjxjaXJjbGUgY3g9IjUzNSIgY3k9IjY1IiByPSIxNCIgZmlsbD0iIzEwYjk4MSIvPjxwYXRoIGQ9Ik01MjkgNjVsNCA0IDgtOCIgc3Ryb2tlPSJ3aGl0ZSIgc3Ryb2tlLXdpZHRoPSIyIiBmaWxsPSJub25lIi8+PC9zdmc+'
        },
        timestamp: '3:15 PM',
        date: 'Yesterday',
        status: 'seen'
      },
      {
        id: 'msg-2002-5',
        sender: 'osa',
        senderName: 'Officer ErNiel',
        role: 'OSAS Officer',
        type: 'text',
        text: 'Thank you. Evidence item has been logged into Docket #CDM-2024-002. Please confirm if you are able to attend the conciliation conference tomorrow at 2:00 PM in CGCC Room 201.',
        timestamp: '9:20 AM',
        date: 'Today',
        status: 'delivered'
      }
    ]
  },
  {
    threadId: 'CDM-2024-001',
    title: 'Academic Dishonesty Review',
    docket: 'CDM-2024-001',
    classification: 'Article VI, Sec 4.56 — AI Tool Misuse & Generative Academic Fraud',
    status: 'Resolved / Closed',
    participant: 'Christian Reyes',
    studentNumber: '22-01492',
    actualStudentName: 'Christian Reyes',
    studentName: 'Christian Reyes',
    institute: 'ICS',
    isAnonymous: false,
    isAnonymousToPublic: false,
    maskedAlias: null,
    unreadCount: 0,
    lastUpdate: 'Sep 28',
    lastDate: 'Sep 28, 2026',
    date: '2024-09-14',
    location: 'ICS Computer Lab 3',
    referral: 'Standard Administrative',
    sanctions: 'Completed 10 hours laboratory assistant duty; sanctions cleared.',
    messages: [
      {
        id: 'msg-2001-1',
        sender: 'osa',
        senderName: 'Office of Student Affairs',
        role: 'OSAS Officer',
        type: 'text',
        text: 'Formal Disciplinary Advisory: Review of 3rd Year Midterm Systems Analysis examination submission (Docket #CDM-2024-001).',
        timestamp: '9:00 AM',
        date: 'Sep 25, 2026',
        status: 'seen'
      },
      {
        id: 'msg-2001-2',
        sender: 'student',
        senderName: 'Christian Reyes',
        role: 'Student',
        type: 'text',
        text: 'Good day. I acknowledge the infraction regarding code collaboration without citation and submit myself to the Board disposition.',
        timestamp: '10:15 AM',
        date: 'Sep 25, 2026',
        status: 'seen'
      },
      {
        id: 'msg-2001-3',
        sender: 'osa',
        senderName: 'Office of the Prefect',
        role: 'Prefect Desk',
        type: 'document',
        text: 'Notice of clearance completion: 10 hours laboratory assistant duty verified. Certificate of Good Moral hold has been cleared.',
        attachment: {
          type: 'document',
          name: 'CdM_Clearance_Confirmation_CDM2024-001.pdf',
          size: '185 KB',
          fileExt: 'pdf'
        },
        timestamp: '10:15 AM',
        date: 'Sep 28, 2026',
        status: 'seen'
      },
      {
        id: 'msg-2001-4',
        sender: 'student',
        senderName: 'Christian Reyes',
        role: 'Student',
        type: 'text',
        text: 'Thank you Prefect Office for facilitating my resolution duty. I appreciate the fair process.',
        timestamp: '11:00 AM',
        date: 'Sep 28, 2026',
        status: 'seen'
      },
      {
        id: 'msg-2001-5',
        sender: 'osa',
        senderName: 'Office of Student Affairs',
        role: 'OSAS Officer',
        type: 'text',
        text: 'Case Docket #CDM-2024-001 is officially marked as Resolved and Closed. Your graduation clearance remains in good standing.',
        timestamp: '11:30 AM',
        date: 'Sep 28, 2026',
        status: 'seen'
      }
    ]
  },
  {
    threadId: 'CDM-2024-003',
    title: 'Workshop Property Damage Inquiry',
    docket: 'CDM-2024-003',
    classification: 'Vandalism / Property Damage',
    status: 'Follow-Up Needed',
    participant: 'Mark Joseph Villanueva',
    studentNumber: '21-00213',
    actualStudentName: 'Mark Joseph Villanueva',
    studentName: 'Mark Joseph Villanueva',
    institute: 'ICS',
    isAnonymous: false,
    isAnonymousToPublic: false,
    maskedAlias: null,
    unreadCount: 0,
    lastUpdate: '8:45 AM',
    lastDate: 'Today',
    date: '2024-10-18',
    location: 'Engineering Workshop Building B',
    referral: 'Standard Administrative',
    sanctions: 'Under active equipment liability assessment',
    messages: [
      {
        id: 'msg-2003-1',
        sender: 'osa',
        senderName: 'Office of Student Affairs',
        role: 'OSAS Officer',
        type: 'text',
        text: 'Notice of inquiry regarding equipment failure at Engineering Workshop Building B on 2024-10-18.',
        timestamp: '2:00 PM',
        date: 'Oct 19, 2026',
        status: 'seen'
      },
      {
        id: 'msg-2003-2',
        sender: 'student',
        senderName: 'Mark Joseph Villanueva',
        role: 'Student',
        type: 'text',
        text: 'Sir, I was operating the metal lathe machine when the circuit breaker tripped and the feed handle jammed. It was accidental, not deliberate vandalism.',
        timestamp: '11:30 AM',
        date: 'Oct 20, 2026',
        status: 'seen'
      },
      {
        id: 'msg-2003-3',
        sender: 'osa',
        senderName: 'Prefect Desk',
        role: 'Prefect Desk',
        type: 'document',
        text: 'Please review the Workshop Equipment Damage Assessment Report from the Laboratory Technician.',
        attachment: {
          type: 'document',
          name: 'Workshop_Damage_Assessment_IE.pdf',
          size: '320 KB',
          fileExt: 'pdf'
        },
        timestamp: '9:00 AM',
        date: 'Oct 21, 2026',
        status: 'seen'
      },
      {
        id: 'msg-2003-4',
        sender: 'osa',
        senderName: 'OSAS Prefect Desk',
        role: 'OSAS Officer',
        type: 'followup',
        text: '🔔 OFFICIAL OSAS FOLLOW-UP NOTICE: 48-Hour reminder to submit your formal written incident narrative endorsed by your Department Chair before the hearing.',
        timestamp: '8:45 AM',
        date: 'Today',
        status: 'delivered'
      }
    ]
  },
  {
    threadId: 'CDM-2024-005',
    title: 'Audio Visual Room Disruption Inquiry',
    docket: 'CDM-2024-005',
    classification: 'Campus Disruption',
    status: 'Open / Active',
    participant: 'Joshua David Aquino',
    studentNumber: '23-09431',
    actualStudentName: 'Joshua David Aquino',
    studentName: 'Joshua David Aquino',
    institute: 'ICS',
    isAnonymous: false,
    isAnonymousToPublic: false,
    maskedAlias: null,
    unreadCount: 1,
    lastUpdate: '11:00 AM',
    lastDate: 'Today',
    date: '2024-11-01',
    location: 'Audio Visual Room 2',
    referral: 'CGCC Guidance Endorsed',
    sanctions: 'Under active conciliation & restorative guidance',
    messages: [
      {
        id: 'msg-2005-1',
        sender: 'osa',
        senderName: 'Office of Student Affairs',
        role: 'OSAS Officer',
        type: 'text',
        text: 'Notice of incident consultation regarding Audio Visual Room 2 unauthorized equipment relocation on 2024-11-01.',
        timestamp: '1:15 PM',
        date: 'Nov 2, 2026',
        status: 'seen'
      },
      {
        id: 'msg-2005-2',
        sender: 'student',
        senderName: 'Joshua David Aquino',
        role: 'Student',
        type: 'text',
        text: 'Good afternoon Officer. Our org was rushing the AV setup for the college assembly. We apologize for the disturbance and lack of gate pass.',
        timestamp: '2:30 PM',
        date: 'Nov 2, 2026',
        status: 'seen'
      },
      {
        id: 'msg-2005-3',
        sender: 'osa',
        senderName: 'Officer ErNiel',
        role: 'OSAS Officer',
        type: 'text',
        text: 'Your restorative guidance session with CGCC Counselor Room 201 has been set for this coming Monday at 10:00 AM.',
        timestamp: '4:10 PM',
        date: 'Yesterday',
        status: 'seen'
      },
      {
        id: 'msg-2005-4',
        sender: 'student',
        senderName: 'Joshua David Aquino',
        role: 'Student',
        type: 'text',
        text: 'Received, Officer. I will arrive 15 minutes before the session with our org representative.',
        timestamp: '11:00 AM',
        date: 'Today',
        status: 'delivered'
      }
    ]
  }
];

// 2024 Revised Student Handbook Offenses Registry
const HANDBOOK_OFFENSES = [
  {
    "num": 1,
    "offense": "Loitering especially along the corridors",
    "first": "Counseling",
    "second": "Reprimand and warning",
    "third": "Community service",
    "fourth": "3 to 5 class days suspension",
    "succeeding": "Expulsion"
  },
  {
    "num": 2,
    "offense": "Leaving and entering classrooms without permission from the instructor while classes is going on.",
    "first": "Counseling",
    "second": "Reprimand and warning",
    "third": "Community service",
    "fourth": "3 to 5 class days suspension",
    "succeeding": "Expulsion"
  },
  {
    "num": 3,
    "offense": "Smoking within the institution's premises.",
    "first": "Counseling / summon guardian",
    "second": "Reprimand and warning",
    "third": "3 to 5 class days suspension",
    "fourth": "6 to 8 class days suspension",
    "succeeding": "Expulsion"
  },
  {
    "num": 4,
    "offense": "Littering within the institution's premises.",
    "first": "Counseling",
    "second": "Reprimand and warning",
    "third": "Community service",
    "fourth": "Community service (with additional hours)",
    "succeeding": "3 to 5 class days suspension"
  },
  {
    "num": 5,
    "offense": "Creating unnecessary noise, shouting, Boisterous laughter or causing commotion of any kind which may cause disturbances during programs, convocations, or other activities and functions, or while classes are going on.",
    "first": "Counseling",
    "second": "Reprimand and warning",
    "third": "Community service",
    "fourth": "to 5 class days suspension",
    "succeeding": "Expulsion"
  },
  {
    "num": 6,
    "offense": "Using cell phones or any electronic devices which tend to disrupt/distract ongoing classes or official assemblies or functions.",
    "first": "Counseling / confiscation of item",
    "second": "Reprimand and warning",
    "third": "3 to 5 class days suspension, Confiscation of item",
    "fourth": "6 to 8 class days suspension; Confiscation of item",
    "succeeding": "Expulsion"
  },
  {
    "num": 7,
    "offense": "Possession or use of any alcoholic drinks and/or entering the institution’s premises under its influence.",
    "first": "2 weeks suspension",
    "second": "Expulsion",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 8,
    "offense": "Possession of playing cards or gambling devices or indulging in any form of betting or gambling in the institution’s premises.",
    "first": "3 to 5 class days suspension; Confiscation of item",
    "second": "6 to 8 class days suspension; Confiscation of item",
    "third": "2 weeks suspension",
    "fourth": "Expulsion",
    "succeeding": ""
  },
  {
    "num": 9,
    "offense": "Wearing of attires not befitting a college student such as: untidy, revealing or indecent attires, shorts, slippers, long nails, dyed hair and the like. For boys: wearing of earrings, long hair, ballcaps or other unnecessary body adornments. For girls: single or dangling earrings. or other unnecessary body adornments",
    "first": "Counseling / summon guardian; Confiscation of item",
    "second": "Reprimand and warning; Confiscation of item",
    "third": "3 to 5 class days suspension; Confiscation of item",
    "fourth": "6 to 8 class days suspension; Confiscation of item",
    "succeeding": "Expulsion"
  },
  {
    "num": 10,
    "offense": "Non-wearing or improper use and style of wearing the prescribed uniform, ID card or logo.",
    "first": "Counseling",
    "second": "Reprimand and warning",
    "third": "Community service",
    "fourth": "3 to 5 class days suspension; Community service",
    "succeeding": "Expulsion"
  },
  {
    "num": 11,
    "offense": "Spitting or urinating in the wrong places within the institution’s premises.",
    "first": "Counseling",
    "second": "Reprimand and warning",
    "third": "Community service",
    "fourth": "3 to 5 class days suspension; Community service",
    "succeeding": ""
  },
  {
    "num": 12,
    "offense": "Unauthorized use of classrooms, properties, equipment or facilities.",
    "first": "Counseling / summon guardian",
    "second": "Reprimand and warning",
    "third": "3 to 5 class days suspension",
    "fourth": "6 to 8 class days suspension",
    "succeeding": ""
  },
  {
    "num": 13,
    "offense": "Unauthorized eating or drinking inside the classrooms, library and laboratories.",
    "first": "Counseling",
    "second": "Reprimand and warning",
    "third": "3 to 5 class days suspension: Community service",
    "fourth": "6 to 8 class days suspension; Community service",
    "succeeding": ""
  },
  {
    "num": 14,
    "offense": "Using language and/or committing acts that are offending, vulgar, and indecent, or any manner that may cause molestation or ridicule of students, employees, faculty members or officials of the institution.",
    "first": "Counseling / summon guardian; Community service",
    "second": "2 weeks suspension",
    "third": "Expulsion",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 15,
    "offense": "Writing, drawing, sketching, etching, carving, engraving, printing or painting any indecent, lewd words or figures on blackboards, whiteboards walls or any property of the institution.",
    "first": "Counseling / summon guardian; Reinstitution of damaged property / item",
    "second": "6 to 8 class days suspension; Reinstitution of damaged property / item",
    "third": "Expulsion. Reinstitution of damaged property / item",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 16,
    "offense": "Removing official notices and posters from the bulletin boards without authorization, unauthorized alteration or erasure of official announcements.",
    "first": "2 weeks suspension; Reinstitution of damaged property / item",
    "second": "Expulsion",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 17,
    "offense": "Posting any written or printed material without the approval of the Office of Student Affairs and Services. (announcements of the different colleges concerning only them allege and posted on their respective bulletin boards are excluded from this prohibition).",
    "first": "2 weeks suspension, Reinstitution of damaged property/ item",
    "second": "Expulsion",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 18,
    "offense": "Scandalous public display of affection (ie. kissing, petting, necking, touching of private / sensitive parts of the body, etc )",
    "first": "Reprimand and warning; Counseling / summon guardian",
    "second": "3 to 5 class days suspension",
    "third": "6 to 8 class days suspension",
    "fourth": "9 to 11 class days suspension",
    "succeeding": "Expulsion"
  },
  {
    "num": 19,
    "offense": "Vandalism, defacing, or damage to school property or of any individual in the school community.",
    "first": "Reprimand and warning; Counseling / summon guardian; Reinstitution of damaged property / item",
    "second": "3 to 5-day class suspension; Reinstitution of damaged property / item",
    "third": "Expulsion. Reinstitution of damaged property / item",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 20,
    "offense": "Unauthorized use of electricity by plugging devices and equipment (laptops, cellphones, etc) without the supervision of persons in authority.",
    "first": "Counseling",
    "second": "Reprimand and warning",
    "third": "Community service within the campus",
    "fourth": "3 to 5 class days suspension; Community service",
    "succeeding": ""
  },
  {
    "num": 21,
    "offense": "Unauthorized moving of furniture (tables, chairs, etc.) from one place to another and willful leaving of chairs in disarray after use.",
    "first": "Counseling",
    "second": "Reprimand and warning",
    "third": "Community service within the campus",
    "fourth": "to 5 class days suspension; Community service",
    "succeeding": ""
  },
  {
    "num": 22,
    "offense": "Cheating during any examination, quiz, test, or plagiarism in connection with any academic works. Cheating includes: a) discussion with one another without permission; b) unauthorized possession of materials relative to the exam; c) allowing another to copy; d) copying any other work; e) having somebody else take the exam.",
    "first": "Reprimand and warning; Counseling / summon guardian; Considered failed in that examination",
    "second": "One (1) semester suspension",
    "third": "Expulsion",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 23,
    "offense": "Embezzlement or malversation of institution or organizational funds or property.",
    "first": "Counseling / summon guardian; Reinstitution of damaged property / item",
    "second": "Expulsion",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 24,
    "offense": "Encouraging others to violate institutional rules, regulations or policies.",
    "first": "Reprimand and warning; Counseling / summon guardian;",
    "second": "6 to 8 class days suspension; Community service",
    "third": "Expulsion",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 25,
    "offense": "Lending or borrowing of one's ID card and other forms of misrepresentation",
    "first": "Reprimand and warning; Counseling / summon guardian;",
    "second": "6 to 8 class days suspension; Community service",
    "third": "Expulsion",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 26,
    "offense": "Trespassing, entry and exit through unauthorized areas.",
    "first": "Reprimand and warning; Counseling / summon guardian",
    "second": "2 weeks suspension",
    "third": "Expulsion",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 27,
    "offense": "Use of megaphones or public address systems within the institutions premises without a written permission from the administration.",
    "first": "2 weeks suspension",
    "second": "Expulsion",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 28,
    "offense": "Open insubordination of duly constituted authorities.",
    "first": "Counseling / summon guardian: 6 to 8 class days suspension",
    "second": "Expulsion",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 29,
    "offense": "Habitual disregard or willful violation on established policies and regulations.",
    "first": "Counseling / summon guardian; 6 to 8 class days suspension; Community service",
    "second": "Expulsion",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 30,
    "offense": "Hacking on computer systems, unauthorized installing or uninstalling of programs or applications.",
    "first": "6 to 8 class days suspension; Community service; Reinstitution of damaged property / item",
    "second": "Expulsion, Reinstitution of damaged property / item",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 31,
    "offense": "Dishonesty or lying to a person in authority or act of fraud.",
    "first": "Counseling / summon guardian; 2 weeks suspension",
    "second": "One (1) semester suspension",
    "third": "Expulsion",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 32,
    "offense": "Removing official stickers, codes or other paraphernalia on school properties and equipment.",
    "first": "6 to 8 class days suspension; Community service; Reinstitution of damaged property / item",
    "second": "Expulsion; Reinstitution of damaged property / item",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 33,
    "offense": "Posting, exhibiting, possession, distribution or circulation of unauthorized, subversive, indecent, or morally offensive written, printed material or any objects inside the institution's premises.",
    "first": "Counseling / summon guardian; confiscation of item.",
    "second": "Expulsion",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 34,
    "offense": "Unauthorized solicitation or collection of money or sale of tickets or any article.",
    "first": "Reprimand and warning; Counseling / summon guardian; Confiscation of item",
    "second": "3 to 5 class days suspension; Confiscation of item",
    "third": "3 to 5 class days suspension; Confiscation of item",
    "fourth": "Expulsion",
    "succeeding": ""
  },
  {
    "num": 35,
    "offense": "Frequent or deliberate non-attendance of important and/or institutional assemblies within the semester.",
    "first": "Reprimand and warning; Counseling / summon guardian",
    "second": "2 weeks suspension",
    "third": "One (1) semester suspension",
    "fourth": "Expulsion",
    "succeeding": ""
  },
  {
    "num": 36,
    "offense": "Theft or damage to property of the institution or of an individual or any student of the institution.",
    "first": "6 to 8 class days suspension; Reinstitution of damaged property / item; Police sport.",
    "second": "Expulsion; Reinstitution of damaged property / item; Police report.",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 37,
    "offense": "Submitting false or misleading statement in official documents filed with the institution, publishing or disseminating false and derogatory statements about the",
    "first": "2 weeks suspension",
    "second": "Expulsion",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 38,
    "offense": "Stealing, forgery or tampering with institutional records or credentials, of securing or using forged materials.",
    "first": "Expulsion; Police report",
    "second": "",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 39,
    "offense": "Carrying deadly weapons such as firearms, explosives, ice picks, knives and the likes, within the institution s premises or in any school functions or activities.",
    "first": "2 weeks suspension; Police report; Confiscation of item.",
    "second": "Expulsion; Police repos; Confiscation of item",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 40,
    "offense": "Threats to use deadly weapons, to inflict physical harm or threats to life.",
    "first": "Expulsion; Police report",
    "second": "",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 41,
    "offense": "Participation in any brawl, riot, or infliction of physical injuries on- campus or off- campus school activities.",
    "first": "Expulsion; Police report",
    "second": "",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 42,
    "offense": "Direct assault upon any member of the academic community within the institution.",
    "first": "Expulsion; Police report",
    "second": "",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 43,
    "offense": "Instigating, presenting or threatening students or faculty members or school authorities from attending classes or entering the school premises or from discharging their duties.",
    "first": "Expulsion; Police report",
    "second": "",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 44,
    "offense": "Affiliating with organizations whose aims are contrary to the objectives of the institution and whose activities may put the students or any other person in peril (ie. fraternities, sororities and the like)",
    "first": "Expulsion",
    "second": "",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 45,
    "offense": "Participation in any illegal rites, ceremonies, ordeals which includes hazing and initiations.",
    "first": "Expulsion; Police report",
    "second": "",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 46,
    "offense": "Unauthorized or illegal possession, use or sale of prohibited drugs or chemicals inside the institution's premises or in any school- sponsored activities.",
    "first": "Counseling / Summon guardian; Expulsion; Police report",
    "second": "",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 47,
    "offense": "Commission of crime involving moral turpitude, rape, staffa, acts of lusciousness or moaldepraip.",
    "first": "Expulsion; Police report",
    "second": "",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 48,
    "offense": "Extortion",
    "first": "Expulsion; Police report",
    "second": "",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 49,
    "offense": "Deliberate disruption of academic functions or institutional activities through illegal assemblies, demonstrations, boycotts, pickets or mass actions or related activities which tend to create public disorder or disturbance.",
    "first": "Expulsion; Police report",
    "second": "",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 50,
    "offense": "Acts of subversion, sedition or insurgency.",
    "first": "Expulsion; Police report",
    "second": "",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 51,
    "offense": "Commission of acts involving sexual harassment.",
    "first": "Expulsion; Police report",
    "second": "",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 52,
    "offense": "Committing acts that may embarrass the institution or bring dishonor upon it. (We define acts that may embarrass the institution or bring dishonor upon it as those acts that would go into the moral values of students such as their sense of honesty, justice, virtue, righteousness and ethics).",
    "first": "2 weeks suspension; Counseling / summon guardian",
    "second": "Expulsion",
    "third": "",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 53,
    "offense": "Violation of the provisions of the Institutional Code or other rules and regulations not herein mentioned: violation of the code of conduct.",
    "first": "3 to 5 class days suspension",
    "second": "6 to 8 class days suspension",
    "third": "9 to 11 class days suspension",
    "fourth": "One (1) semester suspension",
    "succeeding": ""
  },
  {
    "num": 54,
    "offense": "Unauthorized Class Recording: Recording audio, video, or screengrabs of lectures/discussions without explicit instructor /peer consent.",
    "first": "Reprimand, counseling, and media deletion",
    "second": "3 –5 days suspension",
    "third": "6–8 days suspension",
    "fourth": "Expulsion",
    "succeeding": ""
  },
  {
    "num": 55,
    "offense": "Online Harassment & Cyberbullying: Targeted online harassment, defamation, or hate speech against peers or faculty on digital platforms.",
    "first": "2 weeks suspension and guardian summons",
    "second": "1 semester suspension",
    "third": "Expulsion",
    "fourth": "",
    "succeeding": ""
  },
  {
    "num": 56,
    "offense": "AI Tool Misuse & Generative Academic Fraud: Submitting AI-generated work as original without authorization or using AI to bypass academic integrity protocols.",
    "first": "1st Offense: Grade of 5.0 or 0 in the specific task, reprimand, and counseling",
    "second": "Failed grade (5.0) in the subject and 3–5 days suspension",
    "third": "1 semester suspension",
    "fourth": "Expulsion",
    "succeeding": ""
  },
  {
    "num": 57,
    "offense": "Unauthorized Financial Solicitation: Conducting unapproved donation drives, solicitations, or financial collections using the institution's name, student government, or peer network without an OSAS permit.",
    "first": "Reprimand; Full turnover/surrender of collected funds; Counseling",
    "second": "3 to 5 class days suspension",
    "third": "1 semester suspension",
    "fourth": "",
    "succeeding": ""
  }
];

function generateHandbookBodyHtml() {
  const rows = HANDBOOK_OFFENSES.map(item => {
    const num = item.num;
    const desc = item.offense || '';
    const first = item.first || '—';
    const second = item.second || '—';
    const third = item.third || '—';
    const fourth = item.fourth || '—';
    const succeeding = item.succeeding || '—';
    const is2024 = [54, 55, 56, 57].includes(num);

    const searchTerms = `${num} ${desc} ${first} ${second} ${third} ${fourth} ${succeeding}`.toLowerCase();
    const badge = is2024
      ? '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 uppercase tracking-wide">2024 Revision</span>'
      : '';

    return `
      <div class="handbook-offense-row p-3.5 rounded-xl border border-[#E3E8EE] bg-white hover:border-[#635BFF]/50 transition space-y-2" data-search="${escapeHtml(searchTerms)}">
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-[#635BFF]/10 text-[#635BFF] border border-[#635BFF]/20">#${num}</span>
            <span class="text-xs font-bold text-[#0A2540]">${escapeHtml(desc)}</span>
          </div>
          ${badge}
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[11px] pt-1">
          <div class="p-2 rounded-lg bg-[#EEF3F8]">
            <div class="text-[9px] font-bold text-[#475569] uppercase tracking-wider">1st Offense</div>
            <div class="text-[#0A2540] font-medium leading-tight mt-0.5">${escapeHtml(first)}</div>
          </div>
          <div class="p-2 rounded-lg bg-[#EEF3F8]">
            <div class="text-[9px] font-bold text-[#475569] uppercase tracking-wider">2nd Offense</div>
            <div class="text-[#0A2540] font-medium leading-tight mt-0.5">${escapeHtml(second)}</div>
          </div>
          <div class="p-2 rounded-lg bg-[#EEF3F8]">
            <div class="text-[9px] font-bold text-[#475569] uppercase tracking-wider">3rd Offense</div>
            <div class="text-[#0A2540] font-medium leading-tight mt-0.5">${escapeHtml(third)}</div>
          </div>
          <div class="p-2 rounded-lg bg-[#EEF3F8]">
            <div class="text-[9px] font-bold text-[#475569] uppercase tracking-wider">4th Offense</div>
            <div class="text-[#0A2540] font-medium leading-tight mt-0.5">${escapeHtml(fourth)}</div>
          </div>
          <div class="p-2 rounded-lg bg-rose-50 border border-rose-100">
            <div class="text-[9px] font-bold text-rose-700 uppercase tracking-wider">Succeeding</div>
            <div class="text-rose-900 font-medium leading-tight mt-0.5">${escapeHtml(succeeding)}</div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  return `
    <!-- Navigation Shortcuts -->
    <div class="policy-tab-strip flex gap-2 pb-3 mb-2 border-b border-[#E3E8EE] pt-1">
      <a href="#handbook-sec-accidents" class="policy-tab-btn px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#EEF3F8] text-[#0A2540] hover:bg-[#635BFF]/10 hover:text-[#635BFF] transition cursor-pointer">Art. V: Accidents &amp; Aid</a>
      <a href="#handbook-sec-uniform" class="policy-tab-btn px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#EEF3F8] text-[#0A2540] hover:bg-[#635BFF]/10 hover:text-[#635BFF] transition cursor-pointer">Art. VI Sec. 3: Uniform &amp; Grooming</a>
      <a href="#handbook-sec-penalties" class="policy-tab-btn px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#635BFF]/10 text-[#635BFF] hover:bg-[#635BFF]/20 transition cursor-pointer">Art. VI Sec. 4: 57 Misdemeanors</a>
      <a href="#handbook-sec-grievances" class="policy-tab-btn px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#EEF3F8] text-[#0A2540] hover:bg-[#635BFF]/10 hover:text-[#635BFF] transition cursor-pointer">Art. VI Sec. 5-6: Grievance Committee</a>
    </div>

    <!-- ARTICLE V, SECTION 1: ACCIDENTS & MEDICAL ASSISTANCE -->
    <div id="handbook-sec-accidents" class="p-4 rounded-2xl bg-[#EEF3F8] border border-[#E3E8EE] space-y-3">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          <span class="text-rose-500 shrink-0 flex items-center justify-center"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg></span>
          <h4 class="text-xs font-bold text-[#0A2540] uppercase tracking-wider">Article V, Section 1: Academic-Related Accidents &amp; Medical Aid</h4>
        </div>
        <span class="px-2.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">24-Hr SLA Window</span>
      </div>
      <div class="text-xs text-[#475569] space-y-2 leading-relaxed">
        <p>Accidents involving bone fracture, internal/external hemorrhage, gunshot wounds, stab wounds, multiple lacerations, or venomous animal bites must be officially reported to the <strong>Medical Clinic Unit (MCU)</strong> and the <strong>Office of Student Affairs and Services (OSAS)</strong> within <strong>twenty-four (24) hours</strong>.</p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
          <div class="p-2.5 rounded-xl bg-white border border-[#E3E8EE]">
            <span class="font-bold text-[#0A2540] mb-0.5 flex items-center gap-1.5"><span class="text-emerald-600 shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/></svg></span> <span>Medical Financial Aid</span></span>
            <span>Qualified beneficiaries may receive medical expense assistance up to <strong class="text-emerald-700">₱5,000.00</strong> upon assessment by the joint MCU-OSAS committee.</span>
          </div>
          <div class="p-2.5 rounded-xl bg-white border border-[#E3E8EE]">
            <span class="font-bold text-[#0A2540] mb-0.5 flex items-center gap-1.5"><span class="text-slate-500 shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg></span> <span>Burial Assistance</span></span>
            <span>In the unfortunate event of student death, legitimate guardians or parents shall receive up to <strong class="text-emerald-700">₱10,000.00</strong> burial grant.</span>
          </div>
        </div>
        <div class="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px]">
          <strong>Required Documentation &amp; Conditions:</strong> Valid medical certificate, police report, and incident report must be submitted to MCU and OSAS. Injuries are covered only if the student was within official class schedule or within 100 meters of school premises. Self-inflicted injuries or fraudulent claims disqualify the student.
        </div>
      </div>
    </div>

    <!-- ARTICLE VI, SECTION 3: SCHOOL UNIFORM & GOOD GROOMING -->
    <div id="handbook-sec-uniform" class="p-4 rounded-2xl bg-white border border-[#E3E8EE] space-y-3">
      <div class="flex items-center gap-2">
        <span class="text-blue-500 shrink-0 flex items-center justify-center"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></span>
        <h4 class="text-xs font-bold text-[#0A2540] uppercase tracking-wider">Article VI, Section 3: School Uniform &amp; Good Grooming Standards</h4>
      </div>
      
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div class="p-3 rounded-xl bg-[#EEF3F8] border border-[#E3E8EE] space-y-1">
          <div class="font-bold text-[#0A2540] flex items-center gap-1.5">
            <span class="inline-flex items-center gap-1.5"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg> <span>Male Students Attire</span></span>
          </div>
          <ul class="list-disc list-inside space-y-0.5 text-[11px] text-[#475569]">
            <li>Green pants, white polo with official CdM embroidered logo</li>
            <li>Plain white undershirt (no colored/printed graphics)</li>
            <li>Black socks and black formal closed leather shoes</li>
            <li>Official CdM Institutional ID visibly worn around neck</li>
            <li><strong>Grooming:</strong> Clean haircut; earrings, body adornments, dyed hair strictly prohibited</li>
          </ul>
        </div>

        <div class="p-3 rounded-xl bg-[#EEF3F8] border border-[#E3E8EE] space-y-1">
          <div class="font-bold text-[#0A2540] flex items-center gap-1.5">
            <span class="inline-flex items-center gap-1.5"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg> <span>Female Students Attire</span></span>
          </div>
          <ul class="list-disc list-inside space-y-0.5 text-[11px] text-[#475569]">
            <li>Green pants, white blouse with official CdM logo and green ribbon</li>
            <li>Black formal closed shoes and socks</li>
            <li>Official CdM Institutional ID visibly worn at all times</li>
            <li>Light makeup and lipstick allowed; single, non-dangling earrings permitted</li>
            <li>No excessive body adornments or brightly dyed hair</li>
          </ul>
        </div>
      </div>

      <!-- Specialized Attire & Grooming Policies -->
      <div class="p-3 rounded-xl bg-[#EEF3F8] border border-[#E3E8EE] space-y-2 text-[11px] text-[#475569]">
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <span class="font-bold text-[#0A2540] mb-0.5 flex items-center gap-1.5"><span class="text-emerald-600 shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg></span> <span>PE Uniform</span></span>
            <span>Official Colegio de Montalban physical education shirt and jogging pants worn exclusively during PE lecture and activity hours.</span>
          </div>
          <div>
            <span class="font-bold text-[#0A2540] mb-0.5 flex items-center gap-1.5"><span class="text-cyan-600 shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg></span> <span>IHCS / Field Study / OJT</span></span>
            <span>Prescribed clinical or pre-service uniform permitted strictly inside assigned Related Learning Experience (RLE) hospital venues and on Dean-approved duty days.</span>
          </div>
          <div>
            <span class="font-bold text-[#0A2540] mb-0.5 flex items-center gap-1.5"><span class="text-red-500 shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg></span> <span>Piercings &amp; Tattoos</span></span>
            <span>Skin piercing is strictly prohibited for all students (female students earrings only). Tattoos or skin markings on exposed body parts are strictly discouraged.</span>
          </div>
        </div>
      </div>
    </div>

    <!-- ARTICLE VI, SECTION 4: TABLE OF PENALTIES FOR STUDENT MISDEMEANOR (57 OFFENSES) -->
    <div id="handbook-sec-penalties" class="space-y-4 p-4 sm:p-5 rounded-2xl">
      <div class="handbook-section-header-card flex flex-wrap items-center justify-between gap-3 p-1 pb-2">
        <div class="flex items-start gap-2.5 min-w-0 flex-1">
          <span class="text-blue-500 shrink-0 flex items-center justify-center mt-0.5"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/></svg></span>
          <div class="min-w-0">
            <h4 class="text-xs font-bold text-[#0A2540] uppercase tracking-wider">Article VI, Section 4: Table of Penalties for Student Misdemeanor</h4>
            <p class="text-[11px] text-[#475569] mt-0.5">Imposed after due process investigation by OSAS, Prefect of Discipline, and Evaluation Committee.</p>
          </div>
        </div>
        <span class="px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#635BFF]/10 text-[#635BFF] border border-[#635BFF]/20 shrink-0 whitespace-nowrap">57 Codified Offenses</span>
      </div>

      <!-- Rendered 57 Offense Cards -->
      <div class="space-y-2">
        ${rows}
      </div>
    </div>

    <!-- ARTICLE VI, SECTIONS 5 & 6: SETTLEMENT OF COMPLAINTS, GRIEVANCES & PRESCRIPTIVE PERIOD -->
    <div id="handbook-sec-grievances" class="p-4 rounded-2xl bg-[#EEF3F8] border border-[#E3E8EE] space-y-3 mt-4">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          <span class="text-emerald-500 shrink-0 flex items-center justify-center"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></span>
          <h4 class="text-xs font-bold text-[#0A2540] uppercase tracking-wider">Article VI, Sections 5 &amp; 6: Settlement of Complaints, Grievances &amp; Prescriptive Period</h4>
        </div>
        <span class="px-2.5 py-0.5 rounded text-[10px] font-bold bg-[#635BFF]/10 text-[#635BFF] border border-[#635BFF]/20">2-Week Prescriptive Resolution</span>
      </div>

      <div class="text-xs text-[#475569] space-y-3 leading-relaxed">
        <p>All grievance proceedings must conform to statutory due process, seeking equitable remedy through counseling, arbitration, and amicable conciliation before punitive sanctions are rendered.</p>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="p-3 rounded-xl bg-white border border-[#E3E8EE] space-y-1 text-[11px]">
            <span class="font-bold text-[#0A2540] mb-1 flex items-center gap-1.5"><span class="text-blue-500 shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg></span> <span>Referral Jurisdiction Guidelines:</span></span>
            <ul class="list-disc list-inside space-y-1">
              <li><strong>Student vs. Student:</strong> Initiated and settled by the <strong>Prefect of Discipline</strong> through conciliation and restorative dialogue.</li>
              <li><strong>Student vs. Faculty / School Personnel:</strong> Referred by the <strong>Guidance Counselor</strong> to the <strong>College Dean</strong> for appropriate administrative proceedings.</li>
              <li><strong>Faculty / Personnel vs. Student:</strong> Directly submitted to the <strong>College Dean</strong> for intake and review.</li>
            </ul>
          </div>

          <div class="p-3 rounded-xl bg-white border border-[#E3E8EE] space-y-1 text-[11px]">
            <span class="font-bold text-[#0A2540] mb-1 flex items-center gap-1.5"><span class="text-purple-500 shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><line x1="2" x2="22" y1="22" y2="22"/><line x1="6" x2="6" y1="18" y2="11"/><line x1="10" x2="10" y1="18" y2="11"/><line x1="14" x2="14" y1="18" y2="11"/><line x1="18" x2="18" y1="18" y2="11"/><polygon points="12 2 20 7 4 7"/></svg></span> <span>5-Member Grievance Committee (GC):</span></span>
            <ol class="list-decimal list-inside space-y-1">
              <li><strong>SSG President</strong> — Student Body Representative</li>
              <li><strong>Faculty Association President</strong> — Faculty Representative</li>
              <li><strong>Prefect of Discipline</strong> — Disciplinary Enforcement</li>
              <li><strong>Guidance Counselor</strong> — Psycho-social &amp; Restorative Advisor</li>
              <li><strong>OSAS Head</strong> — Committee Chairman &amp; Presiding Officer</li>
            </ol>
          </div>
        </div>

        <div class="p-3 rounded-xl bg-white border border-[#E3E8EE] space-y-1 text-[11px]">
          <div class="font-bold text-[#0A2540] flex items-center gap-1.5">
            <span class="inline-flex items-center gap-1.5"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> <span>Section 6: Prescriptive Resolution Period</span></span>
          </div>
          <p><strong>Two (2) Weeks Mandated Resolution:</strong> All disciplinary cases and complaints referred to the Grievance Committee must be fully resolved within two (2) weeks from official docketing. When arbitration cannot reach amicable settlement, findings and final recommendations are submitted to the <strong>Office of the College President</strong> for final approval. The President’s executive disposition is final and executory pursuant to Civil Service regulations.</p>
        </div>
      </div>
    </div>
  `;
}


// ==========================================================================
// INSTITUTIONAL LEGAL FRAMEWORK & USERS' RIGHTS (LAWS REFERENCE)
// ==========================================================================
const LAWS_DATA = [
  {
    key: 'ra11313',
    tabLabel: 'RA 11313 (Safe Spaces Act)',
    badge: 'Republic Act No. 11313',
    title: 'Safe Spaces Act of 2019 (Republic Act No. 11313)',
    overview: 'Also known as the Safe Spaces Act or Bawal Bastos Law, protecting individuals from gender-based sexual harassment in educational institutions, workplaces, public spaces, and online platforms (including peer-to-peer / student-to-student harassment). Requires schools to establish complaint procedures, protect complainants from retaliation, and maintain confidentiality.',
    keyProvisions: 'Section 21 (Gender-Based Sexual Harassment in Educational and Training Institutions) and Section 22 (Duties of School Heads).',
    referenceUrl: 'https://lawphil.net/statutes/repacts/ra2019/ra_11313_2019.html',
    rights: [
      {
        num: 1,
        title: 'Right to Report Harassment',
        desc: 'Report gender-based sexual harassment through the school\'s assigned officer or complaint process.',
        basis: 'Article V, Section 21'
      },
      {
        num: 2,
        title: 'Right to a Safe and Respectful Reporting Environment',
        desc: 'Be treated with respect in a safe environment when reporting.',
        basis: 'Article V, Section 21'
      },
      {
        num: 3,
        title: 'Right to Protection from Retaliation',
        desc: 'Protection from threats, unfair treatment, or retaliation for filing a complaint.',
        basis: 'Article V, Section 22(c)(7)'
      },
      {
        num: 4,
        title: 'Right to Confidentiality',
        desc: 'Keep complaint information private as much as possible during investigation.',
        basis: 'Article V, Section 22(c)(8)'
      },
      {
        num: 5,
        title: 'Right to Proper Investigation',
        desc: 'Complaints investigated and decided within 10 days or less after receipt.',
        basis: 'Article V, Section 22(c)(5)'
      },
      {
        num: 6,
        title: 'Right to Due Process',
        desc: 'Fair treatment and adherence to proper procedures.',
        basis: 'Article V, Section 22(c)(6)'
      },
      {
        num: 7,
        title: 'Right to Appropriate Action',
        desc: 'School action to stop harassment, prevent recurrence, and address its effects.',
        basis: 'Article V, Section 21'
      },
      {
        num: 8,
        title: 'Right to Access Complaint Procedures',
        desc: 'Right to know and access published school complaint procedures.',
        basis: 'Article V, Section 21'
      }
    ]
  },
  {
    key: 'ra7877',
    tabLabel: 'RA 7877 (Anti-Sexual Harassment)',
    badge: 'Republic Act No. 7877',
    title: 'Anti-Sexual Harassment Act of 1995 (Republic Act No. 7877)',
    overview: 'Protects students and individuals from sexual harassment in educational, training, and work environments where a person uses authority, influence, or position (e.g., teacher/staff to student) to demand or request sexual favors. Requires schools to establish rules and a Committee on Decorum and Investigation (CODI).',
    distinction: 'Key Distinction: RA 11313 covers peer-to-peer (student-to-student) harassment both on-campus and online, whereas RA 7877 specifically covers situations involving abuse of position, authority, or moral ascendancy (such as teachers/staff to students).',
    referenceUrl: 'https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/2/2826',
    rights: [
      {
        num: 1,
        title: 'Right to Be Protected from Sexual Harassment',
        desc: 'Protected from people in authority demanding sexual favors for grades, scholarships, or school benefits.',
        basis: 'Section 3(b)(3)'
      },
      {
        num: 2,
        title: 'Right to Report Sexual Harassment',
        desc: 'Report sexual harassment in the educational environment.',
        basis: 'Sections 3 and 4'
      },
      {
        num: 3,
        title: 'Right to a Proper Complaint Process',
        desc: 'Complaints handled through school rules and procedures.',
        basis: 'Section 4(a)'
      },
      {
        num: 4,
        title: 'Right to Have Complaints Investigated',
        desc: 'Handled by the school\'s Committee on Decorum and Investigation (CODI).',
        basis: 'Section 4(b)'
      },
      {
        num: 5,
        title: 'Right to Student Representation',
        desc: 'Student representative in the committee handling sexual harassment cases.',
        basis: 'Section 4(b)'
      },
      {
        num: 6,
        title: 'Right to School Action',
        desc: 'School responsibility to prevent sexual harassment and resolve reported cases.',
        basis: 'Section 4'
      },
      {
        num: 7,
        title: 'Right to Information',
        desc: 'Be informed about the law and school rules on sexual harassment.',
        basis: 'Sections 1 and 4'
      }
    ]
  },
  {
    key: 'ra9995',
    tabLabel: 'RA 9995 (Anti-Voyeurism)',
    badge: 'Republic Act No. 9995',
    title: 'Anti-Photo and Video Voyeurism Act of 2009 (Republic Act No. 9995)',
    overview: 'Protects privacy against unauthorized recording, copying, selling, distributing, or sharing of private photos and videos without required written consent.',
    referenceUrl: 'https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/2/17036',
    rights: [
      {
        num: 1,
        title: 'Right to Privacy',
        desc: 'Right to privacy regarding private photos and videos.',
        basis: 'Section 2'
      },
      {
        num: 2,
        title: 'Right to Protection from Unauthorized Recording',
        desc: 'Protected from private images/videos taken without consent.',
        basis: 'Section 4(a)'
      },
      {
        num: 3,
        title: 'Right to Protection from Unauthorized Copying',
        desc: 'Private photos/videos cannot be copied or reproduced without permission.',
        basis: 'Section 4(b)'
      },
      {
        num: 4,
        title: 'Right to Protection from Unauthorized Distribution',
        desc: 'Protected from sale or distribution without written consent.',
        basis: 'Section 4(c)'
      },
      {
        num: 5,
        title: 'Right to Protection from Unauthorized Sharing',
        desc: 'Protected from publication, broadcast, or showing without written consent.',
        basis: 'Section 4(d)'
      },
      {
        num: 6,
        title: 'Right to Legal Protection',
        desc: 'Report violations and seek legal action against responsible parties.',
        basis: 'Sections 4 and 5'
      }
    ]
  },
  {
    key: 'ra11053',
    tabLabel: 'RA 11053 (Anti-Hazing)',
    badge: 'Republic Act No. 11053',
    title: 'Anti-Hazing Act of 2018 (Republic Act No. 11053)',
    overview: 'Prohibits hazing in fraternities, sororities, and other organizations, protecting students from harmful or humiliating initiation activities and requiring school prevention and monitoring.',
    referenceUrl: 'https://lawphil.net/statutes/repacts/ra2018/ra_11053_2018.html',
    rights: [
      {
        num: 1,
        title: 'Right to Protection from Hazing',
        desc: 'Protected from hazing in fraternities, sororities, and organizations.',
        basis: 'Section 3'
      },
      {
        num: 2,
        title: 'Right to Safe Initiation Activities',
        desc: 'Participate only in lawful, non-hazing initiation activities.',
        basis: 'Section 4'
      },
      {
        num: 3,
        title: 'Right to School Monitoring',
        desc: 'School supervision during approved initiation activities.',
        basis: 'Section 5'
      },
      {
        num: 4,
        title: 'Right to School Protection and Awareness',
        desc: 'Receive information on the dangers and consequences of hazing.',
        basis: 'Section 8'
      },
      {
        num: 5,
        title: 'Right to Report Hazing',
        desc: 'Report hazing incidents to school authorities or law enforcement.',
        basis: 'Sections 5 and 8'
      }
    ]
  },
  {
    key: 'chedcmo9',
    tabLabel: 'CHED CMO 9 (Student Affairs)',
    badge: 'CHED CMO No. 9, s. 2013',
    title: 'CHED Memorandum Order No. 9, Series of 2013',
    overview: 'Enhanced Policies and Guidelines on Student Affairs and Services supporting student welfare, guidance and counseling, student activities, and personal development in colleges and universities.',
    referenceUrl: 'https://cms-cdn.e.gov.ph/CHED/pdf/2013-CMO-NO9.pdf',
    rights: [
      {
        num: 1,
        title: 'Right to Student Welfare and Support',
        desc: 'Proper school support and services for student well-being.',
        basis: 'Article II, Section 4'
      },
      {
        num: 2,
        title: 'Right to Guidance and Counseling Services',
        desc: 'Access to guidance and counseling for personal, academic, or other concerns.',
        basis: 'Article IV, Section 8'
      },
      {
        num: 3,
        title: 'Right to Participate in Student Activities',
        desc: 'Join activities and programs for personal growth.',
        basis: 'Article IV, Section 9'
      },
      {
        num: 4,
        title: 'Right to Organize',
        desc: 'Form or join student organizations supporting student welfare.',
        basis: 'Article IV, Section 9'
      },
      {
        num: 5,
        title: 'Right to Student Representation',
        desc: 'Representation in matters involving student affairs and services.',
        basis: 'Article IV, Section 9'
      },
      {
        num: 6,
        title: 'Right to Information about Student Services',
        desc: 'Be informed about available school services and programs.',
        basis: 'Article III, Section 6'
      },
      {
        num: 7,
        title: 'Right to Fair Student Discipline Procedures',
        desc: 'Fair treatment in disciplinary matters.',
        basis: 'Article IV, Section 9'
      },
      {
        num: 8,
        title: 'Right to Self-Management',
        desc: 'Manage and organize activities improving student welfare and abilities.',
        basis: 'Article II, Section 5'
      }
    ]
  },
  {
    key: 'ra11036',
    tabLabel: 'RA 11036 (Mental Health Act)',
    badge: 'Republic Act No. 11036',
    title: 'Mental Health Act of 2018 (Republic Act No. 11036)',
    overview: 'Promotes mental health, protects against discrimination, and encourages schools to provide accessible mental health programs, support, and referral services.',
    referenceUrl: 'https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/2/83255',
    rights: [
      {
        num: 1,
        title: 'Right to Be Free from Discrimination',
        desc: 'No unfair treatment or judgment due to a mental health condition.',
        basis: 'Section 5(a) and (b)'
      },
      {
        num: 2,
        title: 'Right to Access Mental Health Services',
        desc: 'Access mental health services and support when needed.',
        basis: 'Section 5(d) and (e)'
      },
      {
        num: 3,
        title: 'Right to Proper Mental Health Support',
        desc: 'Access proper care and support for mental health needs.',
        basis: 'Section 5(f)'
      },
      {
        num: 4,
        title: 'Right to Confidentiality',
        desc: 'Mental health records and communications remain private unless written consent or law permits disclosure.',
        basis: 'Section 5(l)'
      },
      {
        num: 5,
        title: 'Right to Information about Mental Health Services',
        desc: 'Receive information about available mental health services.',
        basis: 'Section 5(j)'
      },
      {
        num: 6,
        title: 'Right to Participate in Mental Health Decisions',
        desc: 'Take part in planning one\'s care and treatment.',
        basis: 'Section 5(n)'
      },
      {
        num: 7,
        title: 'Right to Give or Withdraw Consent',
        desc: 'Give consent before treatment and withdraw it as allowed by law.',
        basis: 'Section 5(m)'
      },
      {
        num: 8,
        title: 'Right to School Support and Referral',
        desc: 'Access school programs, support, and referral services to proper care.',
        basis: 'Section 24'
      }
    ]
  }
];

function generateLawsBodyHtml() {
  const tabsHtml = LAWS_DATA.map((law, idx) => {
    const isActive = idx === 0;
    const activeClass = isActive
      ? 'active bg-[#2563eb] text-white border-blue-500 shadow-sm'
      : 'bg-slate-100 dark:bg-[#0c1425] text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-[#1e293b] hover:text-[#0F172A] dark:hover:text-white';
    return `<button type="button" 
      class="laws-tab-btn flex-shrink-0 px-3.5 py-2 rounded-full text-xs font-semibold border transition cursor-pointer whitespace-nowrap ${activeClass}" 
      data-law="${law.key}" 
      onclick="switchLawTab('${law.key}')">
      ${law.tabLabel}
    </button>`;
  }).join('');

  const panesHtml = LAWS_DATA.map((law, idx) => {
    const isHidden = idx !== 0 ? 'hidden' : '';

    const rightsCards = law.rights.map((r) => `
      <div class="policy-card law-right-card p-4 rounded-xl space-y-2 transition">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-3">
          <div class="flex items-center gap-2">
            <span class="law-right-num size-5 rounded-full text-white text-[10px] font-bold flex items-center justify-center shrink-0">${r.num}</span>
            <span class="law-right-title font-bold text-xs sm:text-sm">${escapeHtml(r.title)}</span>
          </div>
          <span class="law-basis-badge text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md shrink-0 self-start sm:self-auto">
            Legal Basis: ${escapeHtml(r.basis)}
          </span>
        </div>
        <p class="law-right-desc text-xs leading-relaxed pl-7">
          ${escapeHtml(r.desc)}
        </p>
      </div>
    `).join('');

    return `
      <div id="law-pane-${law.key}" class="law-pane space-y-4 ${isHidden}">
        <!-- Overview Card -->
        <div class="policy-card law-overview-card p-4 sm:p-5 rounded-2xl space-y-2.5 transition">
          <div class="flex items-center gap-2">
            <span class="law-top-badge text-[10px] font-mono font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full shrink-0 inline-block">
              ${escapeHtml(law.badge)}
            </span>
          </div>
          <h4 class="law-overview-title text-sm sm:text-base font-bold leading-snug">
            ${escapeHtml(law.title)}
          </h4>
          <p class="law-overview-desc text-xs leading-relaxed">
            ${escapeHtml(law.overview)}
          </p>
          ${law.keyProvisions ? `
            <div class="law-key-provisions p-2.5 rounded-lg text-[11px] font-medium leading-relaxed">
              <span class="inline-flex items-center gap-1.5 align-middle mr-1.5 text-amber-500 shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/></svg></span><strong class="law-callout-label">Key Provisions:</strong> <span class="law-callout-text">${escapeHtml(law.keyProvisions)}</span>
            </div>
          ` : ''}
          ${law.distinction ? `
            <div class="law-key-distinction p-2.5 rounded-lg text-[11px] font-medium leading-relaxed">
              <span class="inline-flex items-center gap-1.5 align-middle mr-1.5 text-cyan-400 shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></svg></span><strong class="law-distinction-label">Key Distinction:</strong> <span class="law-distinction-text">${escapeHtml(law.distinction)}</span>
            </div>
          ` : ''}
        </div>

        <!-- Users' Rights Section -->
        <div class="space-y-2.5">
          <div class="law-rights-header flex flex-wrap items-center justify-between gap-1.5 px-1"
            style="display: flex !important; flex-wrap: wrap !important; align-items: center !important; justify-content: space-between !important; gap: 6px !important;">
            <h5 class="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <span class="inline-flex items-center gap-1.5"><span class="text-blue-500 shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></span> <span>Users' Rights When Using SafeTrack</span></span>
            </h5>
            <span class="text-[10px] text-slate-400 font-mono font-medium shrink-0">${law.rights.length} Rights Guaranteed</span>
          </div>
          <div class="space-y-2.5">
            ${rightsCards}
          </div>
        </div>

        <!-- Official External Reference Link -->
        <div class="law-reference-footer px-4 py-3.5 mt-2 rounded-xl border-t flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <span class="text-[11px] text-slate-500 dark:text-slate-400">Official Government Statute / Publication:</span>
          <a href="${law.referenceUrl}" target="_blank" rel="noopener noreferrer" 
            class="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-500 hover:underline transition">
            <span>View Official Publication</span>
            <svg class="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3"/>
            </svg>
          </a>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="space-y-4">
      <!-- Horizontal Tab Bar (6 Laws) -->
      <div class="laws-tab-strip flex items-center gap-2 overflow-x-auto pb-2.5 border-b border-slate-200/80 dark:border-slate-800" 
        style="white-space: nowrap; -webkit-overflow-scrolling: touch;">
        ${tabsHtml}
      </div>

      <!-- Tab Content Panes -->
      <div class="laws-panes-container">
        ${panesHtml}
      </div>
    </div>
  `;
}

function switchLawTab(key) {
  const container = document.getElementById('policy-modal-body');
  if (!container) return;
  const buttons = container.querySelectorAll('.laws-tab-btn');
  buttons.forEach((btn) => {
    const isThis = btn.getAttribute('data-law') === key;
    if (isThis) {
      btn.className = 'laws-tab-btn flex-shrink-0 px-3.5 py-2 rounded-full text-xs font-semibold border transition cursor-pointer whitespace-nowrap active bg-[#2563eb] text-white border-blue-500 shadow-sm';
    } else {
      btn.className = 'laws-tab-btn flex-shrink-0 px-3.5 py-2 rounded-full text-xs font-semibold border transition cursor-pointer whitespace-nowrap bg-slate-100 dark:bg-[#0c1425] text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-[#1e293b] hover:text-[#0F172A] dark:hover:text-white';
    }
  });

  const panes = container.querySelectorAll('.law-pane');
  panes.forEach((pane) => {
    if (pane.id === `law-pane-${key}`) {
      pane.classList.remove('hidden');
    } else {
      pane.classList.add('hidden');
    }
  });
}

window.switchLawTab = switchLawTab;
window.generateLawsBodyHtml = generateLawsBodyHtml;


// Institutional Policy Texts
const POLICY_TEXTS = {
  handbook: {
    icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
    title: 'Colegio de Montalban Student Handbook (2024 Revised Version)',
    body: generateHandbookBodyHtml
  },
  antibullying: {
    icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
    title: 'Republic Act No. 10627 (Anti-Bullying Act) & CdM Zero-Tolerance Framework',
    body: `
      <div class="space-y-4 text-xs text-[#475569] leading-relaxed">
        <div class="policy-card p-4 rounded-2xl bg-[#EEF3F8] border border-[#E3E8EE] space-y-2">
          <p class="font-bold text-sm text-[#0A2540]">Republic Act No. 10627 Institutional Commitment</p>
          <p>Colegio de Montalban strictly enforces a zero-tolerance policy against all forms of bullying, harassment, cyber-defamation, social intimidation, or retaliatory acts committed by or against students on campus or through digital platforms (such as Facebook Messenger, group chats, Discord, or campus online forums).</p>
        </div>

        <div class="policy-card p-4 rounded-2xl bg-white border border-[#E3E8EE] space-y-2">
          <p class="font-bold text-sm text-[#0A2540]">Confidential Whistleblower &amp; Reporter Protection</p>
          <p>The SafeTrack intake system provides cryptographically secure pseudonymization for bullying grievances. Montalbanos filing complaints are protected from retaliation. Identifying student numbers and personal details are strictly shielded behind encrypted token locks.</p>
        </div>

        <div class="policy-card p-4 rounded-2xl bg-[#EEF3F8] border border-[#E3E8EE] space-y-2">
          <p class="font-bold text-sm text-[#0A2540]">Investigation &amp; Due Process Resolution Procedures</p>
          <p>All registered anti-bullying reports are docketed to the Prefect of Discipline and forwarded to the Student Grievance Committee within forty-eight (48) hours of intake for preliminary evaluation.</p>
        </div>
      </div>
    `
  },
  cgcc: {
    icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    title: 'College Guidance & Counseling Center (CGCC) Restorative Support Services',
    body: `
      <div class="space-y-4 text-xs text-[#475569] leading-relaxed">
        <div class="policy-card p-4 rounded-2xl bg-[#EEF3F8] border border-[#E3E8EE] space-y-2">
          <p class="font-bold text-sm text-[#0A2540]">CGCC Restorative Guidance Model</p>
          <p>The College Guidance &amp; Counseling Center (CGCC) provides non-punitive, restorative intervention, psychosocial support, and conciliation for students involved in disciplinary matters, peer disputes, or academic distress.</p>
        </div>

        <div class="policy-card p-4 rounded-2xl bg-white border border-[#E3E8EE] space-y-2">
          <p class="font-bold text-sm text-[#0A2540]">Privileged Confidentiality Guarantee</p>
          <p>All counseling records, psychological intake assessments, and consultation transcripts are classified as strictly privileged communications under Republic Act 10173 (Data Privacy Act) and professional guidance counseling codes.</p>
        </div>

        <div class="policy-card p-4 rounded-2xl bg-[#EEF3F8] border border-[#E3E8EE] space-y-2">
          <p class="font-bold text-sm text-[#0A2540]">Office Location &amp; Contact Schedule</p>
          <p>Office: CGCC Suite, 2nd Floor Student Activity Building, Colegio de Montalban.<br>Operating Hours: Monday – Friday, 8:00 AM – 5:00 PM<br>Direct Email: guidance@cdm.edu.ph</p>
        </div>
      </div>
    `
  },
  laws: {
    icon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/></svg>',
    title: "Laws & User's Rights (Institutional Legal Framework)",
    body: generateLawsBodyHtml
  }
};


// ========================================================
// FASTAPI MICROSERVICE CLIENT (Phase 7 Frontend Integration)
// ========================================================
const SAFETRACK_API_BASE = window.SAFETRACK_API_OVERRIDE || (
  (window.location.protocol === 'file:' || ['5500', '5501', '5173', '3000', '8080'].includes(window.location.port))
    ? `http://${window.location.hostname || '127.0.0.1'}:8000/api/v1`
    : `${window.location.origin}/api/v1`
);
const SAFETRACK_ASSET_ORIGIN = SAFETRACK_API_BASE.replace(/\/api\/v1\/?$/, '');

const SafeTrackAPI = {
  isOnline: false,

  async ping() {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/health`, { signal: AbortSignal.timeout(6000) });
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

  async loginStudent(studentNumber, name, institute, require2fa = false, email = null, password = null) {
    try {
      const cleanEmail = email || (studentNumber && studentNumber.includes('@') ? studentNumber.trim() : null);
      const res = await fetch(`${SAFETRACK_API_BASE}/session/student`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentNumber: studentNumber,
          name: name,
          institute: institute,
          email: cleanEmail,
          password: password,
          require2fa: require2fa
        }),
        signal: AbortSignal.timeout(6000)
      });
      if (res.ok) return await res.json();
      if (res.status === 401 || res.status === 403 || res.status === 400) {
        const errData = await res.json().catch(() => ({}));
        return { error: true, status: res.status, detail: errData.detail || 'Invalid Student Number or PIN / Password.' };
      }
    } catch (e) {
      console.warn('[SafeTrack API] Student auth offline fallback:', e);
    }
    return null;
  },

  async loginAdmin(username, password, require2fa = false) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/session/admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username,
          password: password,
          require2fa: require2fa
        }),
        signal: AbortSignal.timeout(5000)
      });
      if (res.ok) return await res.json();
      if (res.status === 401 || res.status === 403 || res.status === 400 || res.status === 422) {
        const errData = await res.json().catch(() => ({}));
        return { error: true, status: res.status, detail: extractApiErrorDetail(errData, 'Invalid administrative email or password.') };
      }
    } catch (e) {
      console.warn('[SafeTrack API] Admin auth error:', e);
    }
    return null;
  },

  async registerStudent(payload) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/session/register/student`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentNumber: payload.studentNumber,
          studentName: payload.studentName,
          email: payload.email,
          password: payload.password,
          institute: payload.institute,
          require2fa: payload.require2fa !== false
        }),
        signal: AbortSignal.timeout(8000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { error: true, status: res.status, detail: extractApiErrorDetail(data, 'Could not create student account.') };
      }
      return data;
    } catch (e) {
      return { error: true, status: 0, detail: e.message || 'Network error creating student account.' };
    }
  },

  async registerAdmin(payload) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/session/register/admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify({
          email: payload.email,
          studentName: payload.studentName,
          password: payload.password,
          designation: payload.designation || payload.studentName,
          adminAuthCode: payload.adminAuthCode || null,
          require2fa: payload.require2fa !== false
        }),
        signal: AbortSignal.timeout(8000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { error: true, status: res.status, detail: extractApiErrorDetail(data, 'Could not create administrator account.') };
      }
      return data;
    } catch (e) {
      return { error: true, status: 0, detail: e.message || 'Network error creating administrator account.' };
    }
  },

  async verify2FA(tempToken, otp) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/session/verify-2fa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tempToken: tempToken,
          otp: otp
        })
      });
      const data = await res.json();
      return { ok: res.ok, status: res.status, data: data };
    } catch (e) {
      return { ok: false, status: 500, data: { detail: 'Network error connecting to 2FA verification server.' } };
    }
  },

  async resend2FA(tempToken) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/session/resend-2fa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tempToken: tempToken
        })
      });
      const data = await res.json();
      return { ok: res.ok, status: res.status, data: data };
    } catch (e) {
      return { ok: false, status: 500, data: { detail: 'Network error requesting fresh 2FA code.' } };
    }
  },

  async getGoogleAuthConfig() {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/session/google/config`, {
        signal: AbortSignal.timeout(5000)
      });
      const data = await res.json().catch(() => ({}));
      return res.ok ? data : { enabled: false, mode: 'unconfigured', detail: extractApiErrorDetail(data, 'Google Sign-In unavailable.') };
    } catch (e) {
      return { enabled: false, mode: 'unconfigured', detail: 'Unable to reach authentication server.' };
    }
  },

  async loginWithGoogle(idToken, provider = 'auto') {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/session/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id_token: idToken, provider: provider }),
        signal: AbortSignal.timeout(10000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { error: true, status: res.status, detail: extractApiErrorDetail(data, 'Google authentication failed.') };
      }
      return data;
    } catch (e) {
      return { error: true, status: 0, detail: e.message || 'Network error verifying Google sign-in.' };
    }
  },

  async loginWithGoogleEmail(email) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/session/google-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email }),
        signal: AbortSignal.timeout(10000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { error: true, status: res.status, detail: extractApiErrorDetail(data, 'Google authentication failed.') };
      }
      return data;
    } catch (e) {
      return { error: true, status: 0, detail: e.message || 'Network error verifying Google account.' };
    }
  },

  async changePassword(identifier, currentPassword, newPassword, email = null) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/session/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify({
          identifier: identifier || email || '',
          email: email || (String(identifier || '').includes('@') ? identifier : null),
          currentPassword: currentPassword || '',
          newPassword: newPassword
        }),
        signal: AbortSignal.timeout(8000)
      });
      let data = {};
      try { data = await res.json(); } catch (_) { }
      if (!res.ok) {
        return { ok: false, status: res.status, detail: extractApiErrorDetail(data, 'Failed to update password.') };
      }
      return { ok: true, data: data };
    } catch (e) {
      return { ok: false, detail: e.message || 'Network error updating password.' };
    }
  },

  async fetchUserProfile(identifier, email = null, uid = null) {
    if (!identifier && !email && !uid) return null;
    try {
      const lookup = encodeURIComponent(String(identifier || email || uid).trim());
      const qs = new URLSearchParams({ _t: String(Date.now()) });
      if (email) qs.set('email', String(email).trim());
      if (uid) qs.set('uid', String(uid).trim());
      const res = await fetch(`${SAFETRACK_API_BASE}/session/users/${lookup}?${qs.toString()}`, {
        headers: this._authHeaders(),
        cache: 'no-store',
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] fetchUserProfile failed:', e);
    }
    return null;
  },

  async updateUserProfile(payload) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/session/profile`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, detail: data.detail || 'Failed to save profile to database.' };
      }
      return { ok: true, data: data };
    } catch (e) {
      return { ok: false, detail: e.message || 'Network error saving profile.' };
    }
  },

  async fetchUsers(role = null) {
    try {
      const qs = role && role !== 'all' ? `?role=${encodeURIComponent(role)}` : '';
      const res = await fetch(`${SAFETRACK_API_BASE}/session/users${qs}`, {
        headers: this._authHeaders(),
        signal: AbortSignal.timeout(5000)
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, detail: data.detail || 'Unauthorized or failed to load user directory.' };
      }
      return { ok: true, data: data };
    } catch (e) {
      return { ok: false, detail: e.message || 'Network error loading user directory.' };
    }
  },

  async createUserAccount(payload) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/session/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, detail: data.detail || 'Failed to create/update account.' };
      }
      return { ok: true, data: data };
    } catch (e) {
      return { ok: false, detail: e.message || 'Network error saving user account.' };
    }
  },

  async requestPasswordReset(identifier, email = null) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/session/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, email: email || null })
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, detail: data.detail || 'Unable to initiate password reset.' };
      }
      return { ok: true, data: data };
    } catch (e) {
      return { ok: false, detail: e.message || 'Network error requesting reset code.' };
    }
  },

  async confirmPasswordReset(tempToken, otp, newPassword) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/session/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tempToken, otp, newPassword })
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, detail: data.detail || 'Invalid OTP or reset failed.' };
      }
      return { ok: true, data: data };
    } catch (e) {
      return { ok: false, detail: e.message || 'Network error completing password reset.' };
    }
  },

  async fetchCases(studentNumber = null) {
    try {
      const qs = studentNumber ? `?student_number=${encodeURIComponent(studentNumber)}` : '';
      const res = await fetch(`${SAFETRACK_API_BASE}/cases${qs}`, {
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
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
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify({
          studentNumber: caseData.studentNumber || caseData.student_number,
          studentName: caseData.studentName || caseData.student_name,
          institute: caseData.institute,
          classification: caseData.classification,
          date: caseData.date,
          location: caseData.location,
          description: caseData.description,
          complainant: caseData.complainant,
          ownerEmail: caseData.ownerEmail || caseData.owner_email || '',
          reporterAccountId: caseData.reporterAccountId || caseData.reporter_account_id || '',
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
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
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

  async uploadCaseAttachment(caseId, file, uploadedBy = 'User') {
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('uploaded_by', uploadedBy);
      const res = await fetch(`${SAFETRACK_API_BASE}/cases/${encodeURIComponent(caseId)}/attachments`, {
        method: 'POST',
        headers: { ...this._authHeaders() },
        body: formData,
        signal: AbortSignal.timeout(15000)
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, detail: data.detail || 'Attachment upload rejected.' };
      }
      return { ok: true, attachment: data };
    } catch (e) {
      console.warn('[SafeTrack API] Attachment upload error:', e);
      return { ok: false, detail: e.message || 'Network error uploading attachment.' };
    }
  },

  async fetchCaseAttachments(caseId) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/cases/${encodeURIComponent(caseId)}/attachments`, {
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Fetch attachments fallback:', e);
    }
    return null;
  },

  _authHeaders() {
    const token = sessionStorage.getItem(STORAGE_KEY_TOKEN) || localStorage.getItem(STORAGE_KEY_TOKEN) || '';
    return token ? { 'Authorization': `Bearer ${token}` } : {};
  },

  async fetchBullyingPatterns(studentNumber) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/cases/bullying/patterns/${encodeURIComponent(studentNumber)}`, {
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Bullying pattern check fallback:', e);
    }
    return null;
  },

  async assignCaseSanction(caseId, payload) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/cases/${encodeURIComponent(caseId)}/sanctions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify({
          sanctionType: payload.sanctionType || 'Community Service',
          requiredHours: Number(payload.requiredHours || 0),
          notes: payload.notes || ''
        }),
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Assign sanction fallback:', e);
    }
    return null;
  },

  async logCaseSanctionHours(caseId, payload) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/cases/${encodeURIComponent(caseId)}/sanction-hours`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify({
          hoursRendered: Number(payload.hoursRendered || 1),
          supervisor: payload.supervisor || 'OSAS Officer',
          notes: payload.notes || ''
        }),
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Log sanction hours fallback:', e);
    }
    return null;
  },

  async deleteCaseDocket(caseId) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/cases/${encodeURIComponent(caseId)}`, {
        method: 'DELETE',
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data };
    } catch (e) {
      console.warn('[SafeTrack API] Delete case fallback:', e);
      return { ok: false, status: 500, data: { detail: e.message } };
    }
  },

  async revealCaseIdentityRemote(caseId, unmaskedBy = 'Prefect of Discipline') {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/cases/${encodeURIComponent(caseId)}/reveal-identity?unmasked_by=${encodeURIComponent(unmaskedBy)}`, {
        method: 'POST',
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Reveal identity remote fallback:', e);
    }
    return null;
  },

  async fetchQuickHelpTickets(statusFilter = null, studentNumber = null) {
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.append('status', statusFilter);
      if (studentNumber) params.append('student_number', studentNumber);
      const qs = [...params].length ? `?${params.toString()}` : '';
      const res = await fetch(`${SAFETRACK_API_BASE}/quick-help${qs}`, {
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) {
        const data = await res.json();
        return data.items || [];
      }
    } catch (e) {
      console.warn('[SafeTrack API] Fetch quick help fallback:', e);
    }
    return null;
  },

  async updateQuickHelpTicket(ticketId, payload) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/quick-help/${encodeURIComponent(ticketId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Update quick help fallback:', e);
    }
    return null;
  },

  async escalateQuickHelpToChat(ticketId) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/quick-help/${encodeURIComponent(ticketId)}/escalate-chat`, {
        method: 'POST',
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Escalate quick help fallback:', e);
    }
    return null;
  },

  async checkClearance(studentNumber) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/clearance/${encodeURIComponent(studentNumber)}`, {
        headers: { ...this._authHeaders() },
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
      const res = await fetch(`${SAFETRACK_API_BASE}/analytics/summary`, {
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(3000)
      });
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
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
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
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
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
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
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

  async fetchChatThreads(studentNumber = null) {
    try {
      const qs = studentNumber ? `?student_number=${encodeURIComponent(studentNumber)}` : '';
      const res = await fetch(`${SAFETRACK_API_BASE}/chats${qs}`, {
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) {
        const data = await res.json();
        return data.items || [];
      }
    } catch (e) {
      console.warn('[SafeTrack API] Chat threads fetch fallback:', e);
    }
    return null;
  },

  async createOrGetChatThread(thread) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/chats`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify({
          studentNumber: thread.studentNumber || thread.student_number || 'Student',
          studentName: thread.studentName || thread.student_name || thread.participant || 'Student',
          actualStudentNumber: thread.actualStudentNumber || thread.actual_student_number || thread.studentNumber,
          actualStudentName: thread.actualStudentName || thread.actual_student_name || thread.studentName,
          institute: thread.institute || 'ICS',
          title: thread.title || 'OSAS Assistance Channel',
          docket: thread.docket || thread.threadId || null,
          isAnonymous: Boolean(thread.isAnonymous || thread.is_anonymous),
          initialMessage: thread.initialMessage || (Array.isArray(thread.messages) && thread.messages[0]?.text) || null
        }),
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Create thread fallback:', e);
    }
    return null;
  },

  async fetchChatMessages(threadId) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/chats/${encodeURIComponent(threadId)}/messages`, {
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) {
        const data = await res.json();
        return data.items || [];
      }
    } catch (e) {
      console.warn('[SafeTrack API] Chat messages fetch fallback:', e);
    }
    return null;
  },

  async updateChatStatus(threadId, statusVal) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/chats/${encodeURIComponent(threadId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify({ status: statusVal }),
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Chat status update fallback:', e);
    }
    return null;
  },

  async markChatRead(threadId) {
    try {
      await fetch(`${SAFETRACK_API_BASE}/chats/${encodeURIComponent(threadId)}/read`, {
        method: 'POST',
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(3000)
      });
    } catch (e) {
      console.warn('[SafeTrack API] Mark chat read fallback:', e);
    }
  },

  async sendChatMessage(threadId, msg, threadMeta = null) {
    try {
      const payload = {
        sender: msg.sender || 'student',
        senderName: msg.senderName || msg.sender_name || 'User',
        role: msg.role || 'Student',
        text: msg.text || '',
        clientMsgId: msg.clientMsgId || msg.client_msg_id || msg.id || null,
        recipientEmail: threadMeta?.ownerEmail || threadMeta?.email || msg.recipientEmail || '',
        attachments: msg.attachment ? [msg.attachment.name || 'attachment'] : (msg.attachments || []),
        attachment: msg.attachment || null
      };
      const hdrs = { 'Content-Type': 'application/json', ...this._authHeaders() };
      let res = await fetch(`${SAFETRACK_API_BASE}/chats/${encodeURIComponent(threadId)}/messages`, {
        method: 'POST',
        headers: hdrs,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(6000)
      });
      if (res.status === 404 && threadMeta) {
        const created = await this.createOrGetChatThread(threadMeta);
        const resolvedId = (created && (created.threadId || created.id)) || threadId;
        res = await fetch(`${SAFETRACK_API_BASE}/chats/${encodeURIComponent(resolvedId)}/messages`, {
          method: 'POST',
          headers: hdrs,
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(6000)
        });
      }
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Chat message fallback:', e);
    }
    return null;
  },

  async deleteChatMessage(threadId, messageId) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/chats/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}`, {
        method: 'DELETE',
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(5000)
      });
      return { ok: res.ok, status: res.status };
    } catch (e) {
      console.warn('[SafeTrack API] Delete chat message fallback:', e);
      return { ok: false, status: 0 };
    }
  },

  async submitGoodMoralRequest(payload) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/good-moral/requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify({
          studentId: payload.studentId || payload.student_id,
          studentName: payload.studentName || payload.student_name,
          program: payload.program || payload.institute || 'ICS',
          yearLevel: payload.yearLevel || payload.year_level || '4th Year',
          purpose: payload.purpose || 'Employment / On-the-Job Training',
          contactEmail: payload.contactEmail || payload.contact_email,
          contactPhone: payload.contactPhone || payload.contact_phone,
          urgent: Boolean(payload.urgent)
        }),
        signal: AbortSignal.timeout(4000)
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || 'Failed to submit Good Moral request');
      }
      return data;
    } catch (e) {
      console.warn('[SafeTrack API] Submit GMC request error:', e);
      throw e;
    }
  },

  async fetchStudentGoodMoralRequests(studentId) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/good-moral/requests/student/${encodeURIComponent(studentId)}`, {
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Fetch student GMC requests fallback:', e);
    }
    return null;
  },

  async trackGoodMoralRequest(requestId) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/good-moral/requests/${encodeURIComponent(requestId)}/track`, {
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Track GMC request fallback:', e);
    }
    return null;
  },

  async fetchAllGoodMoralRequests(status = null, program = null) {
    try {
      let url = `${SAFETRACK_API_BASE}/good-moral/requests`;
      const params = new URLSearchParams();
      if (status && status !== 'ALL') params.append('status', status);
      if (program) params.append('program', program);
      if ([...params].length > 0) url += `?${params.toString()}`;
      const res = await fetch(url, {
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Fetch all GMC requests fallback:', e);
    }
    return null;
  },

  async auditStudentGoodMoralRecord(requestId) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/good-moral/requests/${encodeURIComponent(requestId)}/audit`, {
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Audit GMC record fallback:', e);
    }
    return null;
  },

  async updateGoodMoralStatus(requestId, status, remarks = null, reviewedBy = 'OSAS Admin') {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/good-moral/requests/${encodeURIComponent(requestId)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify({
          status: status,
          remarks: remarks,
          reviewedBy: reviewedBy
        }),
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Update GMC status fallback:', e);
    }
    return null;
  },

  async printGoodMoralCertificate(requestId, issuedBy = 'OSAS Prefect of Discipline', officialNotes = 'Cleared under official board review.') {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/good-moral/requests/${encodeURIComponent(requestId)}/print`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify({
          issuedBy: issuedBy,
          officialNotes: officialNotes
        }),
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Print GMC certificate fallback:', e);
    }
    return null;
  },

  async fetchAppointments(studentNumber = null) {
    try {
      const qs = studentNumber ? `?student_number=${encodeURIComponent(studentNumber)}` : '';
      const res = await fetch(`${SAFETRACK_API_BASE}/appointments${qs}`, {
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) {
        const data = await res.json();
        return data.items || [];
      }
    } catch (e) {
      console.warn('[SafeTrack API] Fetch appointments fallback:', e);
    }
    return null;
  },

  async fetchAppointmentAvailability(office, date) {
    try {
      const params = new URLSearchParams({ office: office || 'OSAS Prefect Desk', date: date || '' });
      const res = await fetch(`${SAFETRACK_API_BASE}/appointments/availability?${params.toString()}`, { signal: AbortSignal.timeout(4000) });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Slot availability fallback:', e);
    }
    return null;
  },

  async fetchSlotAvailability(office, dateStr) {
    try {
      const url = `${SAFETRACK_API_BASE}/appointments/availability?office=${encodeURIComponent(office)}&date=${encodeURIComponent(dateStr)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Slot availability fallback:', e);
    }
    return null;
  },

  async updateAppointment(aptId, payload) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/appointments/${encodeURIComponent(aptId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Update appointment fallback:', e);
    }
    return null;
  },

  async deleteAppointment(aptId) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/appointments/${encodeURIComponent(aptId)}`, {
        method: 'DELETE',
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Delete appointment fallback:', e);
    }
    return null;
  },

  async fetchWalkInStatus() {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/appointments/walk-in/status`, {
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Walk-in status fallback:', e);
    }
    return null;
  },

  async callNextWalkIn() {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/appointments/walk-in/call-next`, {
        method: 'POST',
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Call next walk-in fallback:', e);
    }
    return null;
  },

  async resetWalkInQueue() {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/appointments/walk-in/reset`, {
        method: 'POST',
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Reset walk-in queue fallback:', e);
    }
    return null;
  },

  async fetchNotifications(targetRole = 'student', studentNumber = null) {
    try {
      const params = new URLSearchParams({ target_role: targetRole || 'student', limit: '30' });
      if (studentNumber && studentNumber !== 'ANONYMOUS') params.append('student_number', studentNumber);
      const res = await fetch(`${SAFETRACK_API_BASE}/notifications?${params.toString()}`, {
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) {
        const data = await res.json();
        return data.items || [];
      }
    } catch (e) {
      console.warn('[SafeTrack API] Fetch notifications fallback:', e);
    }
    return null;
  },

  async createNotification(notif) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/notifications`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify({
          targetRole: notif.targetRole || 'all',
          studentNumber: notif.studentNumber || null,
          recipientEmail: notif.recipientEmail || notif.ownerEmail || null,
          ownerEmail: notif.ownerEmail || notif.recipientEmail || null,
          title: notif.title || 'System Notification',
          message: notif.message || '',
          type: notif.type || 'Status Update',
          targetId: notif.targetId || null
        }),
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Create notification fallback:', e);
    }
    return null;
  },

  async markNotificationRead(notifId) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/notifications/${encodeURIComponent(notifId)}/read`, {
        method: 'PATCH',
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Mark notification read fallback:', e);
    }
    return null;
  },

  async fetchAuditLogs(limit = 100) {
    try {
      const res = await fetch(`${SAFETRACK_API_BASE}/logs?limit=${limit}`, {
        headers: { ...this._authHeaders() },
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) {
        const data = await res.json();
        return data.items || [];
      }
    } catch (e) {
      console.warn('[SafeTrack API] Fetch audit logs fallback:', e);
    }
    return null;
  },

  async createAuditLog(entry) {
    try {
      const sess = typeof getActiveSession === 'function' ? getActiveSession() : null;
      const defaultActor = (sess && (sess.studentName || sess.email)) || 'OSAS Admin';
      const res = await fetch(`${SAFETRACK_API_BASE}/logs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...this._authHeaders() },
        body: JSON.stringify({
          actor: entry.actor || defaultActor,
          role: entry.role || 'Administrator',
          actionType: entry.actionType || 'Record Viewed',
          category: entry.category || 'Access / Views',
          targetId: entry.targetId || 'N/A',
          details: entry.details || ''
        }),
        signal: AbortSignal.timeout(3000)
      });
      if (res.ok) return await res.json();
    } catch (e) {
      console.warn('[SafeTrack API] Create audit log fallback:', e);
    }
    return null;
  }
};
window.SafeTrackAPI = SafeTrackAPI;

// ========================================================
// DATA ACCESS LAYER: SafeTrackStore
// ========================================================
class SafeTrackStore {
  constructor() {
    const sess = getRawStoredSessionSafe();
    if (isDashboardPageDOM() && sess) {
      syncScopedLocalCacheOwner(sess);
    }
    this.cases = this.loadCases();
    this.myReportIds = this.loadMyReportIds();
    this._lastCaseSyncTs = 0;
    this._lastChatSyncTs = 0;
    this._chatSyncInFlight = false;
    // Never hit Firestore on the login page before authentication
    if (isDashboardPageDOM() && sess) {
      this.syncRemoteCases();
    }
  }

  async syncRemoteCases(force = false) {
    try {
      const session = typeof getActiveSession === 'function' ? getActiveSession() : getRawStoredSessionSafe();
      if (!window.SafeTrackAPI || !isDashboardPageDOM() || !session) return;
      const now = Date.now();
      if (!force && (now - (this._lastCaseSyncTs || 0)) < 15000) return;

      const isStudent = typeof isStudentSession === 'function' ? isStudentSession(session) : false;
      const stuNum = String(session.studentNumber || session.student_number || '').trim();
      if (isStudent && stuNum.toUpperCase() === 'ANONYMOUS') return;

      this._lastCaseSyncTs = now;
      const remoteCases = await SafeTrackAPI.fetchCases(isStudent && stuNum ? stuNum : null);
      if (Array.isArray(remoteCases) && remoteCases.length > 0) {
        const localMap = new Map(this.cases.map(c => [c.id, c]));
        let updated = false;
        const acctIdentity = getAccountOwnerIdentity(session);
        for (const rc of remoteCases) {
          if (!localMap.has(rc.id)) {
            this.cases.unshift(rc);
            updated = true;
          } else {
            const local = localMap.get(rc.id);
            const preservedOwnerEmail = local.ownerEmail || rc.ownerEmail || '';
            const preservedReporterId = local.reporterAccountId || rc.reporterAccountId || '';
            const preservedAtts = (Array.isArray(local.attachments) && local.attachments.length > 0 && (!Array.isArray(rc.attachments) || rc.attachments.length === 0))
              ? local.attachments
              : rc.attachments;
            if (
              local.status !== rc.status ||
              local.sanctionNotes !== rc.sanctionNotes ||
              (Array.isArray(rc.attachments) && rc.attachments.length !== (local.attachments || []).length) ||
              (Array.isArray(rc.sanctions) && rc.sanctions.length !== (local.sanctions || []).length)
            ) {
              Object.assign(local, rc);
              if (preservedOwnerEmail) local.ownerEmail = preservedOwnerEmail;
              if (preservedReporterId) local.reporterAccountId = preservedReporterId;
              if (Array.isArray(preservedAtts)) local.attachments = preservedAtts;
              updated = true;
            }
          }
          if (isStudent && doesRecordBelongToStudent(rc, session, this.myReportIds)) {
            if (!this.myReportIds.includes(rc.id)) {
              this.myReportIds.unshift(rc.id);
              this.saveMyReportIds(this.myReportIds);
              updated = true;
            }
            const liveStuId = (session.studentNumber && !String(session.studentNumber).includes('@')) ? normalizeStudentNumberFormat(session.studentNumber) : '';
            const sameStudentName = !rc.studentName || (session.studentName && rc.studentName.trim().toLowerCase() === session.studentName.trim().toLowerCase());
            if (!rc.isAnonymous && liveStuId && sameStudentName && (rc.studentNumber !== liveStuId || rc.actualStudentNumber !== liveStuId)) {
              rc.studentNumber = liveStuId;
              rc.actualStudentNumber = liveStuId;
              updated = true;
            }
          }
        }
        if (updated) {
          this.saveCases(this.cases);
          if (typeof renderIncidentTable === 'function') renderIncidentTable();
          if (typeof renderRegistryTable === 'function') renderRegistryTable();
          if (typeof renderStudentTickets === 'function') renderStudentTickets();
          if (typeof renderStudentClearance === 'function') renderStudentClearance();
          if (typeof renderReportsList === 'function') renderReportsList();
          if (typeof updateKPIs === 'function') updateKPIs();
        }
      }
    } catch (e) {
      console.warn('[SafeTrackStore] Remote case sync error:', e);
    }
  }

  loadCases() {
    const allowSeed = isSeedAllowedForSession();
    const stored = localStorage.getItem(STORAGE_KEY_CASES) || localStorage.getItem(STORAGE_KEY_CASES_ALT);
    if (!stored) {
      if (!allowSeed) return [];
      this.saveCases(INITIAL_CASES);
      return JSON.parse(JSON.stringify(INITIAL_CASES));
    }
    try {
      const parsed = JSON.parse(stored);
      if (!Array.isArray(parsed)) {
        if (!allowSeed) return [];
        this.saveCases(INITIAL_CASES);
        return JSON.parse(JSON.stringify(INITIAL_CASES));
      }
      if (parsed.length === 0) {
        if (!allowSeed) return [];
        this.saveCases(INITIAL_CASES);
        return JSON.parse(JSON.stringify(INITIAL_CASES));
      }
      // Migrate legacy classifications to official 2024 Handbook sections
      const legacyMap = {
        'Academic Dishonesty / Plagiarism': 'Article VI, Sec 4.56 — AI Tool Misuse & Generative Academic Fraud',
        'Academic Dishonesty': 'Article VI, Sec 4.56 — AI Tool Misuse & Generative Academic Fraud',
        'Bullying / Harassment': 'Article VI, Sec 4.55 — Online Harassment & Cyberbullying',
        'Vandalism / Property Damage': 'Article VI, Sec 4.36 — Defacing Property & Vandalism',
        'Vandalism': 'Article VI, Sec 4.36 — Defacing Property & Vandalism',
        'Uniform & Grooming Violation': 'Article VI, Sec 4.10 — Non-wearing / Improper Uniform & ID Card',
        'Campus Disruption': 'Article VI, Sec 4.5 — Campus Disturbance & Noise Commotion',
        'Substance Policy Violation': 'Article VI, Sec 4.3 — Smoking / Vaping within Campus',
        'Cyber-defamation': 'Article VI, Sec 4.55 — Online Harassment & Cyberbullying'
      };
      // Migrate legacy institutes to official CDM 3 Institutes (ICS, IBE, ITE)
      const legacyInstMap = {
        'IBA': 'IBE',
        'IED': 'ITE',
        'IE': 'ICS'
      };
      let changed = false;
      parsed.forEach((c) => {
        if (legacyMap[c.classification]) {
          c.classification = legacyMap[c.classification];
          changed = true;
        }
        if (c.institute) {
          const upInst = c.institute.toUpperCase().trim();
          if (legacyInstMap[upInst]) {
            c.institute = legacyInstMap[upInst];
            changed = true;
          }
        }
        const fallbackNarrative = c.narrative || c.description || c.details || c.notes || '';
        if (fallbackNarrative) {
          if (!c.narrative) { c.narrative = fallbackNarrative; changed = true; }
          if (!c.description) { c.description = fallbackNarrative; changed = true; }
          if (!c.details) { c.details = fallbackNarrative; changed = true; }
        }
      });
      if (changed) {
        this.saveCases(parsed);
      }
      return parsed;
    } catch (e) {
      this.saveCases(INITIAL_CASES);
      return JSON.parse(JSON.stringify(INITIAL_CASES));
    }
  }

  saveCases(cases) {
    this.cases = cases;
    safeStorageSetItem(STORAGE_KEY_CASES, JSON.stringify(cases));
    safeStorageSetItem(STORAGE_KEY_CASES_ALT, JSON.stringify(cases));
  }

  loadMyReportIds() {
    const allowSeed = isSeedAllowedForSession();
    const stored = localStorage.getItem(STORAGE_KEY_MY_REPORTS);
    if (!stored) {
      const defaults = allowSeed ? ['CDM-2024-002'] : [];
      this.saveMyReportIds(defaults);
      return defaults;
    }
    try {
      return JSON.parse(stored) || [];
    } catch (e) {
      return allowSeed ? ['CDM-2024-002'] : [];
    }
  }

  saveMyReportIds(ids) {
    this.myReportIds = ids;
    safeStorageSetItem(STORAGE_KEY_MY_REPORTS, JSON.stringify(ids));
  }

  addMyReportId(id) {
    if (!this.myReportIds.includes(id)) {
      this.myReportIds.unshift(id);
      this.saveMyReportIds(this.myReportIds);
    }
  }

  getMyReports() {
    const session = typeof getActiveSession === 'function' ? getActiveSession() : getRawStoredSessionSafe();
    if (!session) return [];
    const isAdmin = typeof isAdminSession === 'function' ? isAdminSession(session) : false;
    if (isAdmin) return this.cases;
    return this.cases.filter((c) => doesRecordBelongToStudent(c, session, this.myReportIds));
  }

  getAll() {
    return this.cases;
  }

  getById(id) {
    if (!id) return null;
    const cleanId = String(id).trim().toLowerCase();
    return this.cases.find((c) => c.id === id || (c.id && String(c.id).trim().toLowerCase() === cleanId)) || null;
  }

  getByStudentNumber(studentNumber) {
    const cleanId = (studentNumber || '').trim().toUpperCase();
    return this.cases.filter((c) => {
      const num1 = (c.studentNumber || '').trim().toUpperCase();
      const num2 = (c.actualStudentNumber || '').trim().toUpperCase();
      return num1 === cleanId || num2 === cleanId;
    });
  }

  addCase(newCase, isStudentFiler = true) {
    const session = typeof getActiveSession === 'function' ? getActiveSession() : getRawStoredSessionSafe();
    if (isStudentFiler && session) {
      const acct = getAccountOwnerIdentity(session);
      if (!newCase.ownerEmail && acct.email) newCase.ownerEmail = acct.email;
      if (!newCase.reporterAccountId && acct.accountId) newCase.reporterAccountId = acct.accountId;
    }
    this.cases.unshift(newCase);
    this.saveCases(this.cases);
    if (isStudentFiler) {
      this.addMyReportId(newCase.id);
    }
    // Async synchronization with FastAPI + Cloud Firestore
    if (window.SafeTrackAPI) {
      SafeTrackAPI.createCase(newCase).catch(err => console.warn('[SafeTrackStore] Case remote sync offline fallback:', err));
    }
  }

  async createCaseSynced(newCase, isStudentFiler = true) {
    const session = typeof getActiveSession === 'function' ? getActiveSession() : getRawStoredSessionSafe();
    if (isStudentFiler && session) {
      const acct = getAccountOwnerIdentity(session);
      if (!newCase.ownerEmail && acct.email) newCase.ownerEmail = acct.email;
      if (!newCase.reporterAccountId && acct.accountId) newCase.reporterAccountId = acct.accountId;
    }
    const localAttachments = Array.isArray(newCase.attachments) ? newCase.attachments : [];
    const localOwnerEmail = newCase.ownerEmail || '';
    const localReporterId = newCase.reporterAccountId || '';

    if (window.SafeTrackAPI && typeof SafeTrackAPI.createCase === 'function') {
      const remote = await SafeTrackAPI.createCase(newCase);
      if (remote && remote.id) {
        newCase.id = remote.id;
        newCase.maskedAlias = remote.maskedAlias || remote.masked_alias || newCase.maskedAlias;
        newCase.studentNumber = remote.studentNumber || newCase.studentNumber;
        newCase.studentName = remote.studentName || newCase.studentName;
        newCase.ra10627Flag = remote.ra10627Flag;
        if (Array.isArray(remote.attachments) && remote.attachments.length > 0) {
          newCase.attachments = remote.attachments;
        } else if (localAttachments.length > 0) {
          newCase.attachments = localAttachments;
        }
      }
    }
    if (localOwnerEmail) newCase.ownerEmail = localOwnerEmail;
    if (localReporterId) newCase.reporterAccountId = localReporterId;

    this.cases = this.cases.filter((c) => c.id !== newCase.id);
    this.cases.unshift(newCase);
    this.saveCases(this.cases);
    if (isStudentFiler) {
      this.addMyReportId(newCase.id);
    }
    return newCase;
  }

  updateCase(updatedCase, syncRemote = true) {
    const index = this.cases.findIndex((c) => c.id === updatedCase.id);
    if (index !== -1) {
      this.cases[index] = { ...this.cases[index], ...updatedCase };
      this.saveCases(this.cases);
      if (syncRemote && window.SafeTrackAPI && typeof SafeTrackAPI.updateCase === 'function') {
        const hasCoreFields = ('status' in updatedCase) || ('sanctionNotes' in updatedCase) || ('guidanceEndorsed' in updatedCase);
        if (hasCoreFields) {
          SafeTrackAPI.updateCase(updatedCase.id, updatedCase).catch((err) =>
            console.warn('[SafeTrackStore] Case remote update fallback:', err)
          );
        }
      }
    }
  }

  toggleStatus(id) {
    const item = this.getById(id);
    if (!item) return;

    let nextStatus = 'Pending';
    if (item.status === 'Pending') nextStatus = 'Investigation';
    else if (item.status === 'Investigation') nextStatus = 'Resolved';
    else if (item.status === 'Resolved') nextStatus = 'Pending';

    item.status = nextStatus;
    this.saveCases(this.cases);
    return item;
  }

  updateStatus(id, newStatus) {
    const item = this.getById(id);
    if (!item) return;

    let normalized = newStatus;
    if (newStatus === 'Pending Hearing') normalized = 'Pending';
    if (newStatus === 'Under Investigation') normalized = 'Investigation';

    item.status = normalized;
    this.saveCases(this.cases);
    if (window.SafeTrackAPI) {
      SafeTrackAPI.updateCase(id, { status: normalized }).catch(err => console.warn('[SafeTrackStore] Status remote sync offline fallback:', err));
    }
    return item;
  }

  loadMessages() {
    const allowSeed = isSeedAllowedForSession();
    const versionKey = 'safetrack_messages_ver';
    const currentVer = 'osas-chat-v8';
    const storedVer = localStorage.getItem(versionKey);
    const stored = localStorage.getItem(STORAGE_KEY_MESSAGES);
    if (!stored || (allowSeed && storedVer !== currentVer)) {
      if (!allowSeed) return [];
      this.saveMessages(INITIAL_MESSAGES);
      localStorage.setItem(versionKey, currentVer);
      return JSON.parse(JSON.stringify(INITIAL_MESSAGES));
    }
    try {
      const parsed = JSON.parse(stored);
      if (!Array.isArray(parsed) || (allowSeed && (parsed.length === 0 || !parsed.some((t) => t.threadId === 'CDM-2024-002')))) {
        if (!allowSeed) return [];
        this.saveMessages(INITIAL_MESSAGES);
        localStorage.setItem(versionKey, currentVer);
        return JSON.parse(JSON.stringify(INITIAL_MESSAGES));
      }
      return parsed;
    } catch (e) {
      if (!allowSeed) return [];
      this.saveMessages(INITIAL_MESSAGES);
      localStorage.setItem(versionKey, currentVer);
      return JSON.parse(JSON.stringify(INITIAL_MESSAGES));
    }
  }

  async syncRemoteChats(containerId = null, currentRole = null, targetThreadId = null) {
    try {
      const session = typeof getActiveSession === 'function' ? getActiveSession() : getRawStoredSessionSafe();
      if (!window.SafeTrackAPI || typeof SafeTrackAPI.fetchChatThreads !== 'function' || !isDashboardPageDOM() || !session) return;
      if (this._chatSyncInFlight) return;
      const now = Date.now();
      if (!targetThreadId && (now - (this._lastChatSyncTs || 0)) < 12000) return;

      const isStudent = typeof isStudentSession === 'function' ? isStudentSession(session) : false;
      const stuNum = String(session.studentNumber || session.student_number || '').trim();
      if (isStudent && stuNum.toUpperCase() === 'ANONYMOUS') return;

      this._chatSyncInFlight = true;
      this._lastChatSyncTs = now;

      const remoteThreads = await SafeTrackAPI.fetchChatThreads(isStudent && stuNum ? stuNum : null);
      if (!Array.isArray(remoteThreads)) return;

      const localThreads = this.loadMessages();
      let changed = false;

      // Lazy-load subcollection messages ONLY for the active thread (eliminates N+1 Firestore reads)
      const activeTarget = targetThreadId || (typeof activeThreadId !== 'undefined' ? activeThreadId : null);
      let activeMessagesLoaded = null;
      if (activeTarget) {
        const matchThread = remoteThreads.find((rt) => rt.id === activeTarget || rt.threadId === activeTarget || rt.docket === activeTarget);
        if (matchThread) {
          activeMessagesLoaded = {
            id: matchThread.id || matchThread.threadId,
            messages: await SafeTrackAPI.fetchChatMessages(matchThread.id || matchThread.threadId)
          };
        }
      }

      for (const rt of remoteThreads) {
        let existing = localThreads.find(
          (lt) => lt.threadId === rt.id || lt.threadId === rt.threadId || (rt.docket && (lt.docket === rt.docket || lt.threadId === rt.docket))
        );
        const rtLastMsg = rt.last_message || rt.lastMessage || '';
        const isActiveMatch = activeMessagesLoaded && (rt.id === activeMessagesLoaded.id || rt.threadId === activeMessagesLoaded.id);
        const remoteMsgs = isActiveMatch ? activeMessagesLoaded.messages : null;

        if (!existing) {
          existing = {
            threadId: rt.docket || rt.threadId || rt.id,
            remoteThreadId: rt.id,
            title: rt.title || 'OSAS Assistance Channel',
            docket: rt.docket || rt.id,
            classification: rt.title || 'OSAS Direct Consultation',
            institute: rt.institute || 'ICS',
            status: rt.status || 'Open / Active',
            participant: rt.studentName || rt.studentNumber || 'Student',
            studentNumber: rt.studentNumber || '',
            actualStudentNumber: rt.actualStudentNumber || rt.actual_student_number || rt.studentNumber || '',
            studentName: rt.studentName || 'Student',
            actualStudentName: rt.actualStudentName || rt.actual_student_name || rt.studentName || 'Student',
            isAnonymous: Boolean(rt.isAnonymous),
            isAnonymousToPublic: Boolean(rt.isAnonymous),
            unreadCount: rt.unreadCount || 0,
            lastMessage: rtLastMsg,
            lastUpdate: rt.lastUpdate || 'Just now',
            messages: Array.isArray(remoteMsgs) ? remoteMsgs : [],
            _messagesHydrated: Array.isArray(remoteMsgs)
          };
          localThreads.unshift(existing);
          changed = true;
        } else {
          existing.remoteThreadId = rt.id;
          if (rtLastMsg && existing.lastMessage !== rtLastMsg) {
            existing.lastMessage = rtLastMsg;
            changed = true;
          }
          if (rt.status && existing.status !== rt.status) {
            existing.status = rt.status;
            changed = true;
          }
          if (Array.isArray(remoteMsgs)) {
            const deletedSet = getDeletedOSASMsgSet();
            existing._messagesHydrated = true;
            if (!Array.isArray(existing.messages)) existing.messages = [];
            for (const rm of remoteMsgs) {
              if (!rm || (rm.id && deletedSet.has(String(rm.id))) || (rm.clientMsgId && deletedSet.has(String(rm.clientMsgId)))) {
                continue;
              }
              const normRmDate = normalizeChatDateLabel(rm.date);
              const matchedLocal = existing.messages.find((m) => {
                if (!m) return false;
                if (rm.id && m.id === rm.id) return true;
                if (rm.clientMsgId && (m.clientMsgId === rm.clientMsgId || m.id === rm.clientMsgId)) return true;
                return (
                  m.sender === rm.sender &&
                  String(m.text || '').trim() === String(rm.text || '').trim() &&
                  normalizeChatDateLabel(m.date) === normRmDate
                );
              });
              if (matchedLocal) {
                if (rm.id && matchedLocal.id !== rm.id) {
                  matchedLocal.id = rm.id;
                  changed = true;
                }
                if (rm.clientMsgId && !matchedLocal.clientMsgId) matchedLocal.clientMsgId = rm.clientMsgId;
                if (normRmDate && normalizeChatDateLabel(matchedLocal.date) !== normRmDate) {
                  matchedLocal.date = normRmDate;
                  changed = true;
                }
              } else {
                existing.messages.push({ ...rm, date: normRmDate });
                changed = true;
              }
            }
          }
        }
      }

      if (changed) {
        this.saveMessages(localThreads);
        if (containerId && currentRole && typeof renderOSASChatSystem === 'function') {
          const activeEl = document.activeElement;
          const draftText = activeEl && activeEl.id === 'osas-input-text' ? activeEl.value : '';
          renderOSASChatSystem(containerId, currentRole);
          if (draftText) {
            const restoredInput = document.querySelector(`#${containerId} #osas-input-text`);
            if (restoredInput) {
              restoredInput.value = draftText;
              restoredInput.focus();
            }
          }
        }
      }
    } catch (e) {
      console.warn('[SafeTrackStore] Remote chat sync error:', e);
    } finally {
      this._chatSyncInFlight = false;
    }
  }

  updateThreadStatus(threadId, status) {
    const threads = this.loadMessages();
    const thread = threads.find((t) => t.threadId === threadId || t.docket === threadId);
    if (thread) {
      thread.status = status;
      this.saveMessages(threads);
      if (window.SafeTrackAPI && typeof SafeTrackAPI.updateChatStatus === 'function') {
        SafeTrackAPI.updateChatStatus(thread.remoteThreadId || thread.docket || threadId, status);
      }
      return thread;
    }
    return null;
  }

  saveMessages(messages) {
    safeStorageSetItem(STORAGE_KEY_MESSAGES, JSON.stringify(messages));
  }

  getMessages() {
    return this.loadMessages();
  }

  addMessage(threadId, msg) {
    const threads = this.loadMessages();
    const thread = threads.find((t) => t.threadId === threadId || t.docket === threadId);
    if (thread) {
      thread.messages.push(msg);
      thread.lastUpdate = msg.timestamp || 'Just now';
      this.saveMessages(threads);
      return thread;
    }
    return null;
  }

  createThread(newThread) {
    const session = typeof getActiveSession === 'function' ? getActiveSession() : getRawStoredSessionSafe();
    if (session && !(typeof isAdminSession === 'function' && isAdminSession(session))) {
      const acct = getAccountOwnerIdentity(session);
      if (!newThread.ownerEmail && acct.email) newThread.ownerEmail = acct.email;
      if (!newThread.reporterAccountId && acct.accountId) newThread.reporterAccountId = acct.accountId;
    }
    const threads = this.loadMessages();
    const existing = threads.find((t) => t.threadId === newThread.threadId || t.docket === newThread.docket);
    if (!existing) {
      threads.unshift(newThread);
      this.saveMessages(threads);
      if (window.SafeTrackAPI && typeof SafeTrackAPI.createOrGetChatThread === 'function') {
        SafeTrackAPI.createOrGetChatThread(newThread);
      }
    }
    return newThread;
  }

  resetToDefault() {
    this.saveCases(INITIAL_CASES);
    this.saveMyReportIds(['CDM-2024-002']);
    this.saveMessages(INITIAL_MESSAGES);
  }

  getAnalytics() {
    const total = this.cases.length;
    const pending = this.cases.filter((c) => c.status === 'Pending' || c.status === 'Pending Hearing').length;
    const investigation = this.cases.filter((c) => c.status === 'Investigation' || c.status === 'Under Investigation').length;
    const resolved = this.cases.filter((c) => c.status === 'Resolved' || c.status === 'Resolved / Closed').length;
    const dismissed = this.cases.filter((c) => c.status === 'Dismissed').length;
    const guidance = this.cases.filter((c) => c.guidanceEndorsed).length;
    const ra10627Count = this.cases.filter((c) =>
      String(c.classification || '').toLowerCase().includes('bullying') ||
      String(c.classification || '').toLowerCase().includes('10627') ||
      String(c.classification || '').toLowerCase().includes('harass')
    ).length;

    const byInstitute = { ICS: 0, IBE: 0, ITE: 0 };
    this.cases.forEach((c) => {
      const code = typeof normalizeInstituteCode === 'function' ? normalizeInstituteCode(c.institute) : (c.institute || 'ICS');
      if (byInstitute[code] !== undefined) byInstitute[code] += 1;
      else byInstitute[code] = 1;
    });

    return { total, pending, investigation, resolved, dismissed, guidance, ra10627Count, byInstitute };
  }
}

const store = new SafeTrackStore();
window.store = store;

// ========================================================
// UTILITY HELPERS
// ========================================================
function escapeHtml(str) {
  return (str || '')
    .toString()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function getStatusBadge(status) {
  if (status === 'Resolved' || status === 'Resolved / Closed' || status === 'Cleared' || status === 'Online') {
    return `<span class="whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]"><span class="w-1.5 h-1.5 rounded-full bg-[#065F46]"></span>Resolved</span>`;
  } else if (status === 'Pending' || status === 'Pending Hearing' || status === 'Follow-Up') {
    return `<span class="whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]"><span class="w-1.5 h-1.5 rounded-full bg-[#92400E]"></span>Pending Hearing</span>`;
  } else if (status === 'Investigation' || status === 'Under Investigation' || status === 'Guidance') {
    return `<span class="whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#EEF2FF] text-[#3730A3] border border-[#C7D2FE]"><span class="w-1.5 h-1.5 rounded-full bg-[#3730A3]"></span>Under Investigation</span>`;
  } else if (status === 'Dismissed' || status === 'Cancelled' || status === 'Urgent') {
    return `<span class="whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#FFF1F2] text-[#9F1239] border border-[#FECDD3]"><span class="w-1.5 h-1.5 rounded-full bg-[#9F1239]"></span>${escapeHtml(status)}</span>`;
  }
  return `<span class="whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#EEF2FF] text-[#3730A3] border border-[#C7D2FE]"><span class="w-1.5 h-1.5 rounded-full bg-[#3730A3]"></span>${escapeHtml(status)}</span>`;
}

function getInstituteBadge(inst) {
  const code = (inst || '').toUpperCase().trim();
  const styles = {
    'ICS': 'bg-blue-50 text-blue-700 border-blue-200',
    'IBE': 'bg-emerald-50 text-emerald-700 border-emerald-200',
    'ITE': 'bg-amber-50 text-amber-700 border-amber-200'
  };
  const cls = styles[code] || 'bg-slate-100 text-slate-700 border-slate-200';
  return `<span class="inline-flex items-center justify-center px-2.5 py-0.5 rounded-md text-xs font-bold font-mono border ${cls}">${escapeHtml(inst || 'CDM')}</span>`;
}

// ========================================================
// SYNCHRONOUS SESSION HYDRATION & AUTH STORAGE
// ========================================================
function normalizeStudentNumberFormat(value) {
  const raw = String(value || '').trim();
  const m = raw.match(/^20(\d{2})-(\d{4,5})-CM-0$/i);
  if (m) return `${m[1]}-${m[2].padStart(5, '0')}`;
  return raw;
}

function getActiveSession() {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY_SESSION) || localStorage.getItem(STORAGE_KEY_SESSION);
    if (!stored) return null;
    const session = JSON.parse(stored);
    if (!session || (!session.token && !session.role)) {
      return null;
    }
    let changed = false;
    // Upgrade legacy 20YY-XXXXX-CM-0 IDs stored in browser cache to XX-XXXXX
    ['studentNumber', 'student_number'].forEach((k) => {
      if (session[k] && !String(session[k]).includes('@')) {
        const norm = normalizeStudentNumberFormat(session[k]);
        if (norm !== session[k]) {
          session[k] = norm;
          changed = true;
        }
      }
    });
    if (session.user && !String(session.user).includes('@')) {
      const normUser = normalizeStudentNumberFormat(session.user);
      if (normUser !== session.user) {
        session.user = normUser;
        changed = true;
      }
    }
    if (session.studentName) {
      let replacedName = String(session.studentName).replace(/\b20(\d{2})-(\d{4,5})-CM-0\b/gi, (_, yy, seq) => `${yy}-${seq.padStart(5, '0')}`);
      if (replacedName !== session.studentName) {
        session.studentName = replacedName;
        changed = true;
      }
    }
    // Require server-issued token on stored session
    if (!session.token) {
      return null;
    }
    if (changed) {
      try {
        const serialized = JSON.stringify(session);
        sessionStorage.setItem(STORAGE_KEY_SESSION, serialized);
        sessionStorage.setItem(STORAGE_KEY_TOKEN, session.token);
        if (localStorage.getItem(STORAGE_KEY_SESSION)) {
          localStorage.setItem(STORAGE_KEY_SESSION, serialized);
          localStorage.setItem(STORAGE_KEY_TOKEN, session.token);
        }
      } catch (e) { }
    }
    return session;
  } catch (e) {
    return null;
  }
}

// Synchronous initial auth session read during initial script evaluation
let currentSession = getActiveSession();

function isStudentSession(session) {
  if (!session) return false;
  const rt = String(session.roleType || session.role || '').toLowerCase();
  if (rt === 'admin' || rt === 'guidance' || rt === 'prefect' || rt.includes('prefect desk')) return false;
  return session.role === 'Student Portal' || rt === 'student';
}

function isAdminSession(session) {
  if (!session) return false;
  const rt = String(session.roleType || session.role || '').toLowerCase();
  return session.role === 'Prefect Desk (Admin)' || rt === 'admin' || rt === 'guidance' || rt === 'prefect';
}

function setActiveSession(sessionData) {
  if (!sessionData) return;
  syncScopedLocalCacheOwner(sessionData);
  try {
    sessionStorage.removeItem('safetrack_admin_origin');
    localStorage.removeItem('safetrack_admin_origin');
    sessionStorage.removeItem('safetrack_saved_admin_session');
  } catch (_) { }
  if (!sessionData.token) {
    sessionData.token = 'cdm_auth_' + Date.now() + '_' + Math.random().toString(36).substring(2, 10);
  }
  if (!sessionData.loginTimestamp) {
    sessionData.loginTimestamp = Date.now();
  }
  if (!sessionData.loginTime) {
    sessionData.loginTime = new Date().toISOString();
  }
  currentSession = sessionData;
  const serialized = JSON.stringify(sessionData);
  try {
    sessionStorage.setItem(STORAGE_KEY_SESSION, serialized);
    sessionStorage.setItem(STORAGE_KEY_TOKEN, sessionData.token);
    localStorage.setItem(STORAGE_KEY_SESSION, serialized);
    localStorage.setItem(STORAGE_KEY_TOKEN, sessionData.token);
  } catch (e) {
    console.error('Session write error:', e);
  }
  if (typeof store !== 'undefined' && store) {
    store.cases = store.loadCases();
    store.myReportIds = store.loadMyReportIds();
  }
}

function clearActiveSession() {
  currentSession = null;
  try {
    sessionStorage.removeItem(STORAGE_KEY_SESSION);
    sessionStorage.removeItem(STORAGE_KEY_TOKEN);
    sessionStorage.removeItem(STORAGE_KEY_ACTIVE_TAB);
    sessionStorage.removeItem(STORAGE_KEY_ACTIVE_DOCKET);
    sessionStorage.removeItem('safetrack_admin_active_tab');
    sessionStorage.removeItem('osas_auth_session');
    localStorage.removeItem(STORAGE_KEY_SESSION);
    localStorage.removeItem(STORAGE_KEY_TOKEN);
    localStorage.removeItem('osas_auth_session');
    sessionStorage.removeItem('safetrack_admin_origin');
    localStorage.removeItem('safetrack_admin_origin');
    sessionStorage.removeItem('safetrack_saved_admin_session');
    sessionStorage.removeItem(SAFETRACK_DELETED_MSG_KEY);
    clearScopedRecordCaches();
    // CRITICAL: NEVER call localStorage.clear(), preserving user's theme!
  } catch (e) {
    console.error('Session clear error:', e);
  }
  // Re-apply preserved theme immediately
  const savedTheme = localStorage.getItem('safetrack_app_theme') || localStorage.getItem('safetrack_chat_theme') || 'dark';
  setAppTheme(savedTheme);
}

// ========================================================
// URL ROUTING, PROTECTED ROUTE GUARDS & HISTORY MANAGEMENT
// ========================================================
function normalizeAdminTab(tab) {
  if (!tab) return 'home';
  const t = tab.toString().toLowerCase().trim();
  if (t === 'home' || t === 'overview' || t === 'institutional overview') return 'home';
  if (t === 'registry' || t === 'disciplinary case registry' || t === 'cases') return 'registry';
  if (t === 'clearance' || t === 'clearance & good moral verification' || t === 'goodmoral' || t === 'verification') return 'clearance';
  if (t === 'appointments' || t === 'appointment' || t === 'consultation' || t === 'queue' || t === 'appointments & queue') return 'appointments';
  if (t === 'messages' || t === 'chat' || t === 'osas chat') return 'messages';
  return 'home';
}

function normalizeStudentTab(tab) {
  if (!tab) return 'home';
  const t = tab.toString().toLowerCase().trim();
  if (t === 'home' || t === 'home hub') return 'home';
  if (t === 'form' || t === 'submit incident' || t === 'submit' || t === 'report') return 'form';
  if (t === 'tickets' || t === 'my submitted tickets' || t === 'my tickets' || t === 'reports') return 'tickets';
  if (t === 'clearance' || t === 'clearance status') return 'clearance';
  if (t === 'appointments' || t === 'appointment' || t === 'book consultation' || t === 'consultation booking') return 'appointments';
  if (t === 'messages' || t === 'chat' || t === 'osa consultation & messages' || t === 'consultation') return 'messages';
  return 'home';
}

function getCleanPathname() {
  let p = window.location.pathname || '/';
  if (p.length > 1 && p.endsWith('/')) {
    p = p.slice(0, -1);
  }
  return p;
}

function getRouteParams() {
  const hash = window.location.hash || '';
  let qs = window.location.search || '';
  if (hash.includes('?')) {
    qs = hash.substring(hash.indexOf('?'));
  }
  return new URLSearchParams(qs);
}

function isLoginRoute() {
  if (document.getElementById('screen-login')) return true;
  const p = getCleanPathname();
  if (p.endsWith('index.html') || p.endsWith('/index') || p === '/' || p === '') return true;
  return false;
}

const DASHBOARD_URL = './dashboard_v3.html';

function isDashboardRoute() {
  if (document.getElementById('screen-student') || document.getElementById('screen-admin')) return true;
  const p = getCleanPathname();
  if (p.endsWith('dashboard_v3.html') || p.endsWith('dashboard.html') || p.includes('dashboard')) return true;
  return false;
}

function buildDashboardUrl(tab, docketId) {
  const params = new URLSearchParams();
  if (tab) {
    params.set('tab', tab);
  }
  if (docketId) {
    params.set('docket', docketId);
  }
  const qs = params.toString();
  return qs ? '?' + qs : '';
}

// Rule B: ProtectedRoute Guard
function protectedRouteGuard() {
  currentSession = getActiveSession();
  const token = sessionStorage.getItem(STORAGE_KEY_TOKEN) || localStorage.getItem(STORAGE_KEY_TOKEN);
  const unverifiedEmailGate = currentSession && currentSession.requiresVerification && currentSession.verified !== true;
  if (!currentSession || !currentSession.token || !token || currentSession.token !== token || unverifiedEmailGate) {
    clearActiveSession();
    window.location.replace('./index.html');
    return false;
  }
  return true;
}

function navigate(targetUrl, { replace = false } = {}) {
  if (targetUrl === '/login' || targetUrl === '#/login' || targetUrl === './index.html' || targetUrl === 'index.html') {
    window.location.replace('./index.html');
    return;
  }
  if (targetUrl.startsWith('./dashboard_v3.html') || targetUrl.startsWith('/dashboard_v3.html') || targetUrl.startsWith('dashboard_v3.html') || targetUrl.startsWith('./dashboard.html') || targetUrl.includes('dashboard')) {
    window.location.replace(DASHBOARD_URL);
    return;
  }

  if (isLoginRoute()) {
    window.location.replace(DASHBOARD_URL);
    return;
  }

  try {
    let url = targetUrl;
    if (url.startsWith('#/dashboard')) {
      const idx = url.indexOf('?');
      url = idx !== -1 ? url.substring(idx) : '';
    }
    if (replace) {
      window.history.replaceState({ url: url }, '', url || window.location.pathname);
    } else {
      window.history.pushState({ url: url }, '', url || window.location.pathname);
    }
  } catch (e) { }
}

function handleLogout() {
  toggleNavDrawer(false);
  clearActiveSession();
  window.location.replace('./index.html');
}

function resolveCurrentRoute() {
  if (isLoginRoute()) {
    clearActiveSession();
    showScreen('screen-login');
    if (typeof setAuthRole === 'function') { setAuthRole('student'); } else if (window.setAuthRole) { window.setAuthRole('student'); }
    return;
  }

  if (isDashboardRoute()) {
    if (!protectedRouteGuard()) {
      return;
    }

    const routeParams = getRouteParams();
    let tab = routeParams.get('tab') || sessionStorage.getItem(STORAGE_KEY_ACTIVE_TAB) || 'home';
    let docketId = routeParams.get('docket') || sessionStorage.getItem(STORAGE_KEY_ACTIVE_DOCKET);

    if (isAdminSession(currentSession)) {
      showScreen('screen-admin');
      mountAdminDashboard(currentSession);
      const adminTab = normalizeAdminTab(tab);
      switchAdminTab(adminTab, false);
      resetTabVisibility('admin', adminTab);
      if (adminTab === 'registry' && docketId) {
        openInspectorModal(docketId, false);
      } else {
        closeInspector(false);
      }
    } else if (isStudentSession(currentSession)) {
      ['modal-audit-log', 'modal-admin-users', 'modal-case-viewer'].forEach((mid) => {
        const el = document.getElementById(mid);
        if (el) { el.classList.add('hidden'); el.style.display = 'none'; }
      });
      showScreen('screen-student');
      mountStudentDesk(currentSession);
      const studentTab = normalizeStudentTab(tab);
      switchStudentTab(studentTab, false);
      resetTabVisibility('student', studentTab);
    } else {
      clearActiveSession();
      window.location.replace('./index.html');
    }
    return;
  }

  currentSession = getActiveSession();
  if (currentSession && currentSession.token) {
    window.location.replace(DASHBOARD_URL);
  } else {
    window.location.replace('./index.html');
  }
}

// ========================================================
// SCREEN ROUTING ARCHITECTURE
// ========================================================
function showScreen(screenId) {
  // 1. Remove is-dashboard-auth when mounting login so anti-flash CSS never hides screen-login
  if (screenId === 'screen-login') {
    document.documentElement.classList.remove('is-dashboard-auth');
  } else {
    document.documentElement.classList.add('is-dashboard-auth');
  }

  // 2. Hide all screens explicitly
  document.querySelectorAll('.app-screen').forEach((el) => {
    el.classList.add('hidden');
    el.style.setProperty('display', 'none', 'important');
  });

  // 3. Mount requested screen explicitly with display: flex and anchor flush to top
  const target = document.getElementById(screenId);
  if (target) {
    target.classList.remove('hidden');
    target.style.setProperty('display', 'flex', 'important');
    target.style.marginTop = '0px';
    target.style.paddingTop = '0px';
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }

  // 4. Adjust body mode and scrolling
  if (screenId === 'screen-login') {
    document.body.classList.add('is-login');
    document.body.style.backgroundColor = '';
    document.body.style.backgroundColor = '#050811';
    document.body.style.color = '#ffffff';
    document.body.style.overflow = 'auto';
    document.body.style.height = 'auto';
    document.body.style.minHeight = '100vh';
  } else {
    document.body.classList.remove('is-login');
    document.body.style.backgroundColor = '';
    document.body.style.color = '';
    document.body.style.overflow = 'auto';
    document.body.style.height = 'auto';
  }

  // 5. Sync Login screen theme toggle button state
  const currentTheme = localStorage.getItem('safetrack_app_theme') || 'dark';
  updateLoginThemeToggleUI(currentTheme);
}

function navigateTo(target) {
  if (typeof target === 'string') {
    if (target === 'screen-login' || target === '/login' || target === '#/login') {
      window.location.replace('./index.html');
      return;
    }
    if (target === 'screen-admin' || target === 'screen-student' || target === '/dashboard' || target === '#/dashboard') {
      window.location.replace(DASHBOARD_URL);
      return;
    }
    if (target.startsWith('/') || target.startsWith('#')) {
      navigate(target);
      return;
    }
  }
  showScreen(target);
}

window.getActiveSession = getActiveSession;
window.setActiveSession = setActiveSession;
window.clearActiveSession = clearActiveSession;
window.isStudentSession = isStudentSession;
window.isAdminSession = isAdminSession;
window.showScreen = showScreen;
window.navigateTo = navigateTo;
window.navigate = navigate;
window.handleLogout = handleLogout;
window.resolveCurrentRoute = resolveCurrentRoute;
window.buildDashboardUrl = buildDashboardUrl;

// Strict role isolation active: students use Student Portal only; OSAS/Guidance admins use Admin Desk only.

// ========================================================
// OFF-CANVAS HAMBURGER DRAWER CONTROLLER
// ========================================================
function renderDrawerNavLinks(isStudentOverride) {
  const linksContainer = document.getElementById('drawer-nav-links');
  if (!linksContainer) return;

  const session = getActiveSession();
  const isStudent = typeof isStudentOverride === 'boolean' ? isStudentOverride : isStudentSession(session);

  if (isStudent) {
    const activeTab = normalizeStudentTab(sessionStorage.getItem(STORAGE_KEY_ACTIVE_TAB) || 'home');
    const isHome = activeTab === 'home';
    const isForm = activeTab === 'form';
    const isTickets = activeTab === 'tickets';
    const isClearance = activeTab === 'clearance';
    const isAppt = activeTab === 'appointments';
    const isChat = activeTab === 'messages';

    linksContainer.innerHTML = `
      <div class="px-2 py-1 mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 font-mono">
        Navigation Menu
      </div>

      <button onclick="switchStudentTab('home'); toggleNavDrawer(false);" 
        class="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${isHome ? 'bg-[#635BFF] text-white font-bold shadow-xs' : 'text-[#E2E8F0] hover:text-white hover:bg-white/10'}">
        <div class="flex items-center gap-2.5 min-w-0 flex-1">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
          <span class="flex-1 leading-snug">Home</span>
        </div>
        ${isHome ? '<span class="text-[9px] uppercase font-bold opacity-95 shrink-0 px-1.5 py-0.5 rounded bg-white/20 whitespace-nowrap">Current</span>' : ''}
      </button>

      <button onclick="switchStudentTab('form'); toggleNavDrawer(false);" 
        class="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${isForm ? 'bg-[#635BFF] text-white font-bold shadow-xs' : 'text-[#E2E8F0] hover:text-white hover:bg-white/10'}">
        <div class="flex items-center gap-2.5 min-w-0 flex-1">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          <span class="flex-1 leading-snug">Submit Incident</span>
        </div>
        ${isForm ? '<span class="text-[9px] uppercase font-bold opacity-95 shrink-0 px-1.5 py-0.5 rounded bg-white/20 whitespace-nowrap">Current</span>' : ''}
      </button>

      <button onclick="switchStudentTab('tickets'); toggleNavDrawer(false);" 
        class="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${isTickets ? 'bg-[#635BFF] text-white font-bold shadow-xs' : 'text-[#E2E8F0] hover:text-white hover:bg-white/10'}">
        <div class="flex items-center gap-2.5 min-w-0 flex-1">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/></svg>
          <span class="flex-1 leading-snug">My Submitted Tickets</span>
        </div>
        ${isTickets ? '<span class="text-[9px] uppercase font-bold opacity-95 shrink-0 px-1.5 py-0.5 rounded bg-white/20 whitespace-nowrap">Current</span>' : ''}
      </button>

      <button onclick="switchStudentTab('clearance'); toggleNavDrawer(false);" 
        class="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${isClearance ? 'bg-[#635BFF] text-white font-bold shadow-xs' : 'text-[#E2E8F0] hover:text-white hover:bg-white/10'}">
        <div class="flex items-center gap-2.5 min-w-0 flex-1">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>
          <span class="flex-1 leading-snug">Clearance Status</span>
        </div>
        ${isClearance ? '<span class="text-[9px] uppercase font-bold opacity-95 shrink-0 px-1.5 py-0.5 rounded bg-white/20 whitespace-nowrap">Current</span>' : ''}
      </button>

      <button onclick="switchStudentTab('appointments'); toggleNavDrawer(false);" 
        class="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${isAppt ? 'bg-[#635BFF] text-white font-bold shadow-xs' : 'text-[#E2E8F0] hover:text-white hover:bg-white/10'}">
        <div class="flex items-center gap-2.5 min-w-0 flex-1">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          <span class="flex-1 leading-snug">Book Consultation</span>
        </div>
        ${isAppt ? '<span class="text-[9px] uppercase font-bold opacity-95 shrink-0 px-1.5 py-0.5 rounded bg-white/20 whitespace-nowrap">Current</span>' : ''}
      </button>

      <div class="pt-2 mt-2 border-t border-white/10">
        <button onclick="switchStudentTab('messages'); toggleNavDrawer(false);" 
          class="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${isChat ? 'bg-[#635BFF] text-white font-bold shadow-xs' : 'text-[#E2E8F0] hover:text-white hover:bg-white/10'}">
          <div class="flex items-center gap-2.5 min-w-0 flex-1">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            <span class="flex-1 leading-snug">OSAS Chat Desk</span>
          </div>
          ${isChat ? '<span class="text-[9px] uppercase font-bold opacity-95 shrink-0 px-1.5 py-0.5 rounded bg-white/20 whitespace-nowrap">Active</span>' : ''}
        </button>
      </div>
    `;
  } else {
    const activeTab = normalizeAdminTab(sessionStorage.getItem('safetrack_admin_active_tab') || sessionStorage.getItem(STORAGE_KEY_ACTIVE_TAB) || 'home');
    const isHome = activeTab === 'home';
    const isRegistry = activeTab === 'registry';
    const isClearance = activeTab === 'clearance';
    const isAppt = activeTab === 'appointments';
    const isChat = activeTab === 'messages';

    linksContainer.innerHTML = `
      <div class="px-2 py-1 mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 font-mono">
        Admin Management
      </div>

      <button onclick="switchAdminTab('home'); toggleNavDrawer(false);" 
        class="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${isHome ? 'bg-[#635BFF] text-white font-bold shadow-xs' : 'text-[#E2E8F0] hover:text-white hover:bg-white/10'}">
        <div class="flex items-center gap-2.5 min-w-0 flex-1">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></svg>
          <span class="flex-1 leading-snug">Institutional Overview</span>
        </div>
        ${isHome ? '<span class="text-[9px] uppercase font-bold opacity-95 shrink-0 px-1.5 py-0.5 rounded bg-white/20 whitespace-nowrap">Current</span>' : ''}
      </button>

      <button onclick="switchAdminTab('registry'); toggleNavDrawer(false);" 
        class="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${isRegistry ? 'bg-[#635BFF] text-white font-bold shadow-xs' : 'text-[#E2E8F0] hover:text-white hover:bg-white/10'}">
        <div class="flex items-center gap-2.5 min-w-0 flex-1">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="m6 14 1.45-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.55 6a2 2 0 0 1-1.94 1.5H4a2 2 0 0 1-2-2V5c0-1.1.9-2 2-2h3.93a2 2 0 0 1 1.66.9l.82 1.2a2 2 0 0 0 1.66.9H18a2 2 0 0 1 2 2v2"/></svg>
          <span class="flex-1 leading-snug">Disciplinary Case Registry</span>
        </div>
        ${isRegistry ? '<span class="text-[9px] uppercase font-bold opacity-95 shrink-0 px-1.5 py-0.5 rounded bg-white/20 whitespace-nowrap">Current</span>' : ''}
      </button>

      <button onclick="switchAdminTab('clearance'); toggleNavDrawer(false);" 
        class="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${isClearance ? 'bg-[#635BFF] text-white font-bold shadow-xs' : 'text-[#E2E8F0] hover:text-white hover:bg-white/10'}">
        <div class="flex items-center gap-2.5 min-w-0 flex-1">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>
          <span class="flex-1 leading-snug">Clearance Verification</span>
        </div>
        ${isClearance ? '<span class="text-[9px] uppercase font-bold opacity-95 shrink-0 px-1.5 py-0.5 rounded bg-white/20 whitespace-nowrap">Current</span>' : ''}
      </button>

      <button onclick="switchAdminTab('appointments'); toggleNavDrawer(false);" 
        class="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${isAppt ? 'bg-[#635BFF] text-white font-bold shadow-xs' : 'text-[#E2E8F0] hover:text-white hover:bg-white/10'}">
        <div class="flex items-center gap-2.5 min-w-0 flex-1">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          <span class="flex-1 leading-snug">Consultation Appointments</span>
        </div>
        ${isAppt ? '<span class="text-[9px] uppercase font-bold opacity-95 shrink-0 px-1.5 py-0.5 rounded bg-white/20 whitespace-nowrap">Current</span>' : ''}
      </button>

      <div class="pt-2 mt-2 border-t border-white/10">
        <button onclick="switchAdminTab('messages'); toggleNavDrawer(false);" 
          class="w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${isChat ? 'bg-[#635BFF] text-white font-bold shadow-xs' : 'text-[#E2E8F0] hover:text-white hover:bg-white/10'}">
          <div class="flex items-center gap-2.5 min-w-0 flex-1">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            <span class="flex-1 leading-snug">OSAS Chat Desk</span>
          </div>
          ${isChat ? '<span class="text-[9px] uppercase font-bold opacity-95 shrink-0 px-1.5 py-0.5 rounded bg-white/20 whitespace-nowrap">Active</span>' : ''}
        </button>
      </div>
    `;
  }
}

function toggleNavDrawer(open) {
  const drawer = document.getElementById('nav-drawer');
  const backdrop = document.getElementById('drawer-backdrop');
  const nameEl = document.getElementById('drawer-user-name');
  const roleEl = document.getElementById('drawer-user-role');

  if (!drawer || !backdrop) return;

  if (open) {
    const session = getActiveSession();
    const isStudent = isStudentSession(session);

    if (isStudent) {
      applyUserProfileToUI(getUserProfile());
    } else {
      if (nameEl) nameEl.textContent = session ? (session.studentName || session.name || 'OSAS Admin') : 'Guest';
      if (roleEl) roleEl.textContent = session ? (session.designation || 'Office of Student Affairs') : 'SafeTrack Portal';
    }

    renderDrawerNavLinks(isStudent);
    updateDrawerThemeUI(localStorage.getItem('safetrack_app_theme') || 'dark');
    backdrop.classList.remove('hidden');
    drawer.classList.remove('-translate-x-full');
    drawer.classList.add('translate-x-0');
  } else {
    drawer.classList.remove('translate-x-0');
    drawer.classList.add('-translate-x-full');
    backdrop.classList.add('hidden');
  }
}
window.toggleNavDrawer = toggleNavDrawer;

// ========================================================
// GLOBAL APPLICATION THEME ENGINE (DARK / LIGHT MODE)
// ========================================================
function setAppTheme(theme) {
  const targetTheme = (theme === 'light' || theme === 'daylight') ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', targetTheme);
  document.body.setAttribute('data-theme', targetTheme);
  document.documentElement.classList.toggle('dark', targetTheme === 'dark');
  localStorage.setItem('safetrack_app_theme', targetTheme);
  localStorage.setItem('safetrack_chat_theme', targetTheme);

  // Keep OSAS chat synchronized if initialized
  if (typeof osasChatTheme !== 'undefined') {
    osasChatTheme = targetTheme;
    const chatFrame = document.getElementById('osas-chat-frame');
    if (chatFrame) {
      chatFrame.setAttribute('data-theme', targetTheme);
    }
  }

  updateDrawerThemeUI(targetTheme);
  updateLoginThemeToggleUI(targetTheme);
}
window.setAppTheme = setAppTheme;

function toggleLoginTheme() {
  const current = localStorage.getItem('safetrack_app_theme') || 'dark';
  const next = current === 'dark' ? 'light' : 'dark';
  setAppTheme(next);
}
window.toggleLoginTheme = toggleLoginTheme;

function updateLoginThemeToggleUI(theme) {
  const btn = document.getElementById('btn-login-theme-toggle');
  const icon = document.getElementById('login-theme-toggle-icon');
  const text = document.getElementById('login-theme-toggle-text');
  if (!btn) return;
  if (theme === 'light') {
    if (icon) icon.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
    if (text) text.textContent = 'Switch to Dark Mode';
    btn.setAttribute('aria-label', 'Switch to Dark Mode');
    btn.title = 'Switch to Dark Mode';
  } else {
    if (icon) icon.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>';
    if (text) text.textContent = 'Switch to Light Mode';
    btn.setAttribute('aria-label', 'Switch to Light Mode');
    btn.title = 'Switch to Light Mode';
  }
}
window.updateLoginThemeToggleUI = updateLoginThemeToggleUI;

function updateDrawerThemeUI(theme) {
  const badge = document.getElementById('drawer-theme-badge');
  const btnLight = document.getElementById('drawer-theme-btn-light');
  const btnDark = document.getElementById('drawer-theme-btn-dark');

  if (theme === 'light') {
    if (badge) {
      badge.textContent = 'Light Mode';
      badge.className = 'text-[10px] font-semibold px-2 py-0.5 rounded-full border border-amber-300 bg-amber-50 text-amber-700 font-mono';
    }
    if (btnLight) {
      btnLight.className = 'py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer bg-white text-slate-900 shadow-sm border border-slate-300';
    }
    if (btnDark) {
      btnDark.className = 'py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer text-slate-400 hover:text-slate-800 border border-transparent';
    }
  } else {
    if (badge) {
      badge.textContent = 'Dark Mode';
      badge.className = 'text-[10px] font-semibold px-2 py-0.5 rounded-full border border-slate-700 bg-slate-900 text-emerald-400 font-mono';
    }
    if (btnDark) {
      btnDark.className = 'py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer bg-[#2563eb] text-white shadow-sm border border-blue-500';
    }
    if (btnLight) {
      btnLight.className = 'py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer text-slate-400 hover:text-white border border-transparent';
    }
  }
}
window.updateDrawerThemeUI = updateDrawerThemeUI;

// ========================================================
// POLICY MODAL CONTROLLER
// ========================================================
function openPolicyModal(type) {
  if (typeof toggleNavDrawer === 'function') toggleNavDrawer(false);
  const modal = document.getElementById('modal-policy');
  const iconEl = document.getElementById('policy-modal-icon');
  const titleEl = document.getElementById('policy-modal-title');
  const bodyEl = document.getElementById('policy-modal-body');
  const searchContainer = document.getElementById('handbook-search-container');
  const searchInput = document.getElementById('handbook-search-input');
  const countEl = document.getElementById('handbook-filter-count');

  if (!modal) return;
  const policyType = type || 'handbook';
  const data = POLICY_TEXTS[policyType] || POLICY_TEXTS.handbook;

  if (iconEl) iconEl.innerHTML = data.icon;
  if (titleEl) titleEl.textContent = (data.title || '').replace(/&amp;/g, '&');
  if (bodyEl) bodyEl.innerHTML = typeof data.body === 'function' ? data.body() : data.body;

  if (searchContainer) {
    if (policyType === 'handbook') {
      searchContainer.classList.remove('hidden');
      if (searchInput) searchInput.value = '';
      if (countEl) countEl.textContent = `Showing all ${typeof HANDBOOK_OFFENSES !== 'undefined' ? HANDBOOK_OFFENSES.length : 57} offenses`;
    } else {
      searchContainer.classList.add('hidden');
    }
  }

  modal.classList.remove('hidden');
}

function filterHandbookOffenses(query) {
  const q = (query || '').toLowerCase().trim();
  const rows = document.querySelectorAll('.handbook-offense-row');
  const countEl = document.getElementById('handbook-filter-count');
  let visibleCount = 0;

  rows.forEach((row) => {
    const text = row.getAttribute('data-search') || row.innerText.toLowerCase();
    if (!q || text.includes(q)) {
      row.style.display = '';
      visibleCount++;
    } else {
      row.style.display = 'none';
    }
  });

  if (countEl) {
    countEl.textContent = q
      ? `Showing ${visibleCount} of ${rows.length} offenses matching "${query}"`
      : `Showing all ${rows.length} offenses`;
  }
}

function closePolicyModal() {
  const modal = document.getElementById('modal-policy');
  if (modal) modal.classList.add('hidden');
}

function openGoodMoralCertificate(studentId, studentName, institute, docIdOverride = null, verifyToken = null) {
  if (!isAdminSession(getActiveSession())) {
    if (typeof showSafeTrackToast === 'function') {
      showSafeTrackToast('Access Restricted', 'Official Good Moral certificate printing is restricted to OSAS Administrators.', 'warning');
    }
    return;
  }
  const modal = document.getElementById('modal-good-moral-cert');
  const nameEl = document.getElementById('cert-student-name');
  const idEl = document.getElementById('cert-student-id');
  const instEl = document.getElementById('cert-student-institute');
  const dateEl = document.getElementById('cert-issue-date');
  const hashEl = document.getElementById('cert-hash');
  const verifyLink = document.getElementById('cert-verify-link');
  const verifyTokenEl = document.getElementById('cert-verify-token');
  const qrImg = document.getElementById('cert-qr-img');
  const qrFallback = document.getElementById('cert-qr-fallback');

  const instNames = {
    'ICS': 'Institute of Computing Studies',
    'IBE': 'Institute of Business and Entrepreneurship',
    'ITE': 'Institute of Teachers Education'
  };

  const docId = docIdOverride || `CDM-GMC-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 90000)}`;
  const effectiveToken = verifyToken || docId;
  const verifyRel = `verify.html?token=${encodeURIComponent(effectiveToken)}`;
  const verifyAbs = window.location.origin === 'null' ? verifyRel : new URL(verifyRel, window.location.href).href;

  if (nameEl) nameEl.textContent = studentName || 'Student Montalbano';
  if (idEl) idEl.textContent = studentId || '—';
  if (instEl) instEl.textContent = instNames[institute] || `${institute} Academic Institute`;
  if (dateEl) dateEl.textContent = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  if (hashEl) hashEl.textContent = docId;

  if (verifyLink) {
    verifyLink.href = verifyRel;
    verifyLink.textContent = verifyRel;
  }
  if (verifyTokenEl) {
    verifyTokenEl.textContent = verifyToken ? `(${verifyToken})` : '';
    if (verifyToken) verifyTokenEl.classList.remove('hidden');
    else verifyTokenEl.classList.add('hidden');
  }
  if (qrImg) {
    qrFallback?.classList.add('hidden');
    qrImg.classList.remove('hidden');
    qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${encodeURIComponent(verifyAbs)}`;
  }

  if (modal) modal.classList.remove('hidden');
}

function closeGoodMoralCertificate() {
  const modal = document.getElementById('modal-good-moral-cert');
  if (modal) modal.classList.add('hidden');
}

window.openPolicyModal = openPolicyModal;
window.closePolicyModal = closePolicyModal;
window.filterHandbookOffenses = filterHandbookOffenses;
window.openGoodMoralCertificate = openGoodMoralCertificate;
window.closeGoodMoralCertificate = closeGoodMoralCertificate;

// ========================================================
// GOOD MORAL & DISCIPLINARY CLEARANCE STORAGE & STATE
// ========================================================
const STORAGE_KEY_GMC_REQUESTS = 'safetrack_gmc_requests';

const INITIAL_GMC_REQUESTS = [
  {
    id: 'GMC-2026-001',
    studentId: '24-09075',
    studentName: 'Student Montalbano',
    institute: 'IBE',
    verificationCode: 'CdM-VERIFIED-8420',
    purpose: 'Scholarship Application',
    copies: 2,
    date: '2026-11-20 09:30',
    timestamp: Date.now() - 3 * 86400000,
    status: 'Ready for Dry Seal & Pickup',
    notes: 'Provincial tertiary scholarship documentation.'
  },
  {
    id: 'GMC-2026-002',
    studentId: '22-01492',
    studentName: 'Christian Reyes',
    institute: 'ICS',
    verificationCode: 'CdM-VERIFIED-1492',
    purpose: 'OJT / Employment',
    copies: 1,
    date: '2026-11-22 14:15',
    timestamp: Date.now() - 1 * 86400000,
    status: 'Pending OSAS Review',
    notes: 'Required for company internship orientation.'
  },
  {
    id: 'GMC-2026-003',
    studentId: '24-03912',
    studentName: 'Alyssa Marie Flores',
    institute: 'ITE',
    verificationCode: 'CdM-VERIFIED-3912',
    purpose: 'Transfer Credentials',
    copies: 1,
    date: '2026-11-18 11:00',
    timestamp: Date.now() - 5 * 86400000,
    status: 'Released',
    notes: 'Official copy released at OSAS prefect desk.'
  }
];

function getGMCRequests() {
  return ensureSeedStorage(STORAGE_KEY_GMC_REQUESTS, INITIAL_GMC_REQUESTS);
}

function saveGMCRequests(requests) {
  safeStorageSetItem(STORAGE_KEY_GMC_REQUESTS, JSON.stringify(requests));
}

let _lastGMCSyncTs = 0;
async function syncRemoteGMCRequests(force = false) {
  try {
    const session = typeof getActiveSession === 'function' ? getActiveSession() : getRawStoredSessionSafe();
    if (!window.SafeTrackAPI || !isDashboardPageDOM() || !session) return;
    const now = Date.now();
    if (!force && (now - _lastGMCSyncTs) < 15000) return;

    const isStudent = typeof isStudentSession === 'function' ? isStudentSession(session) : false;
    const stuId = String(session.studentNumber || session.student_number || '').trim();
    if (isStudent && (!stuId || stuId.toUpperCase() === 'ANONYMOUS')) return;

    _lastGMCSyncTs = now;
    const remote = isStudent
      ? (typeof SafeTrackAPI.fetchStudentGoodMoralRequests === 'function' ? await SafeTrackAPI.fetchStudentGoodMoralRequests(stuId) : null)
      : (typeof SafeTrackAPI.fetchAllGoodMoralRequests === 'function' ? await SafeTrackAPI.fetchAllGoodMoralRequests() : null);
    if (!Array.isArray(remote)) return;

    const local = getGMCRequests();
    const map = new Map(local.map((r) => [r.id, r]));
    let changed = false;

    for (const rr of remote) {
      const rid = rr.requestId || rr.request_id || rr.id;
      if (!rid) continue;
      const certMeta = rr.certificateMetadata || rr.certificate_metadata || {};
      const mapped = {
        id: rid,
        studentId: rr.studentId || rr.student_id || '',
        studentName: rr.studentName || rr.student_name || 'Student',
        institute: rr.program || rr.institute || 'ICS',
        verificationCode: certMeta.verificationToken || certMeta.verification_token || certMeta.serialNumber || `CdM-VERIFIED-${String(rr.studentId || '').replace(/[^0-9]/g, '').slice(-4) || '8420'}`,
        serialNumber: certMeta.serialNumber || certMeta.serial_number || null,
        verificationToken: certMeta.verificationToken || certMeta.verification_token || null,
        purpose: rr.purpose || 'General Clearance',
        copies: rr.copies || 1,
        date: (rr.createdAt || rr.created_at || '').replace('T', ' ').slice(0, 16) || new Date().toISOString().slice(0, 16),
        timestamp: Date.parse(rr.createdAt || rr.created_at || '') || Date.now(),
        status: rr.status === 'Pending' ? 'Pending OSAS Review' : (rr.status === 'Approved' ? 'Ready for Dry Seal & Pickup' : (rr.status === 'Completed' ? 'Released' : (rr.status || 'Pending OSAS Review'))),
        notes: (rr.reviewDetails && rr.reviewDetails.remarks) || rr.rejectionReason || ''
      };
      const existing = map.get(rid);
      if (!existing) {
        local.unshift(mapped);
        map.set(rid, mapped);
        changed = true;
      } else if (
        existing.status !== mapped.status ||
        existing.serialNumber !== mapped.serialNumber ||
        existing.verificationToken !== mapped.verificationToken
      ) {
        Object.assign(existing, mapped);
        changed = true;
      }
    }

    if (changed) {
      saveGMCRequests(local);
      if (typeof renderStudentClearance === 'function') renderStudentClearance();
      if (typeof renderAdminGMCQueue === 'function') renderAdminGMCQueue();
    }
  } catch (e) {
    console.warn('[SafeTrack] Remote GMC sync error:', e);
  }
}
window.syncRemoteGMCRequests = syncRemoteGMCRequests;

function getGMCStatusPill(status) {
  if (status === 'Pending OSAS Review' || status === 'Pending' || status === 'Under Review') {
    return `<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 inline-flex items-center gap-1.5"><span class="size-1.5 rounded-full bg-amber-600 dark:bg-amber-400 animate-pulse"></span>${escapeHtml(status)}</span>`;
  } else if (status === 'Ready for Dry Seal & Pickup' || status === 'Approved' || status === 'Ready for Pickup') {
    return `
      <div class="flex flex-col sm:items-end gap-1">
        <span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-sky-500/15 text-sky-700 dark:text-sky-400 border border-sky-500/30 inline-flex items-center gap-1.5">
          <span class="size-1.5 rounded-full bg-sky-600 dark:bg-sky-400"></span>Ready for Dry Seal &amp; Pickup
        </span>
        <span class="text-[10px] text-sky-700 dark:text-sky-300 font-medium bg-sky-50 dark:bg-sky-950/40 px-2 py-0.5 rounded border border-sky-200 dark:border-sky-500/20">
          Claim at OSAS Prefect Office with Student ID
        </span>
      </div>`;
  } else if (status === 'Released' || status === 'Completed') {
    return `<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 inline-flex items-center gap-1.5"><span class="size-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400"></span>Released</span>`;
  } else if (status === 'On Hold / Declined' || status === 'Rejected') {
    return `<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30 inline-flex items-center gap-1.5"><span class="size-1.5 rounded-full bg-rose-600 dark:bg-rose-400"></span>${escapeHtml(status)}</span>`;
  }
  return `<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-slate-500/15 text-slate-700 dark:text-slate-300 border border-slate-500/30 inline-flex items-center gap-1.5">${escapeHtml(status)}</span>`;
}

// ========================================================
// STUDENT CLEARANCE STATUS RENDERER
// ========================================================
function renderStudentClearance() {
  const container = document.getElementById('student-clearance-display');
  if (!container) return;
  const session = getActiveSession();
  const profile = typeof getUserProfile === 'function' ? getUserProfile() : null;
  const rawStuId = profile?.studentId || session?.studentId || session?.student_id || session?.studentNumber || session?.student_number || '';
  const studentId = (rawStuId && !String(rawStuId).includes('@')) ? rawStuId : '';

  if (!studentId || studentId === 'ANONYMOUS') {
    container.innerHTML = `
      <div class="bg-[#0c1425] border border-amber-500/30 rounded-2xl p-6 text-amber-200 shadow-xl">
        <div class="flex items-center gap-2 mb-2">
          <span class="text-amber-400 shrink-0 flex items-center justify-center"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></span>
          <h3 class="font-bold text-base text-amber-400">Anonymous Session Active</h3>
        </div>
        <p class="text-xs leading-relaxed text-slate-300 mb-4">
          Institutional clearance verification requires an authenticated student number. Please log in with your official Colegio de Montalban student credentials to view your Good Moral status.
        </p>
        <button onclick="document.getElementById('btn-student-logout')?.click()" class="px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-xs font-semibold cursor-pointer transition">
          Sign In with Student ID
        </button>
      </div>
    `;
    return;
  }

  const allCases = store.getAll();
  const matches = allCases.filter((c) => {
    const num1 = (c.studentNumber || '').trim().toUpperCase();
    const num2 = (c.actualStudentNumber || '').trim().toUpperCase();
    return num1 === studentId.trim().toUpperCase() || num2 === studentId.trim().toUpperCase();
  });

  const activeInfractions = matches.filter((c) => c.status !== 'Resolved');
  const resolvedInfractions = matches.filter((c) => c.status === 'Resolved');
  const timestamp = new Date().toLocaleString();

  // Load student's Good Moral Requests (strictly scoped to signed-in student)
  const allGMC = getGMCRequests();
  const cleanStuUpper = studentId.trim().toUpperCase();
  const myRequests = allGMC.filter((r) => {
    if (doesRecordBelongToStudent(r, session)) return true;
    return Boolean(r.studentId) && cleanStuUpper && cleanStuUpper !== 'ANONYMOUS' && r.studentId.trim().toUpperCase() === cleanStuUpper;
  });

  let clearanceHtml = '';

  if (activeInfractions.length > 0) {
    clearanceHtml = `
      <div class="clearance-hold-advisory rounded-2xl p-6 shadow-xl">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <span class="clearance-hold-advisory-tag text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded inline-block">Action Required</span>
            <h3 class="clearance-hold-advisory-title text-lg font-bold mt-1">Disciplinary Hold Active • Clearance Not Granted</h3>
            <p class="clearance-hold-advisory-sub text-xs mt-0.5">Student ID: <span class="font-mono font-bold">${escapeHtml(studentId)}</span></p>
          </div>
          <span class="clearance-hold-count-badge px-3.5 py-1.5 rounded-full text-xs font-bold self-start">
            ${activeInfractions.length} Active Hold(s)
          </span>
        </div>
        <p class="clearance-hold-advisory-desc text-xs mb-4 leading-relaxed">
          Issuance of Good Moral Character and graduation clearance is currently deferred due to an ongoing administrative review or pending restorative sanction. Please report to the Office of Student Affairs & Discipline to schedule a conference.
        </p>
        <div class="space-y-2.5 mb-4">
          ${activeInfractions.map((c) => `
            <div class="clearance-hold-docket-card rounded-xl p-3.5 text-xs">
              <div class="flex justify-between items-center mb-1">
                <span class="clearance-hold-docket-title font-mono font-semibold">${escapeHtml(c.id)}</span>
                <span class="clearance-hold-badge whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold">
                  <span class="clearance-hold-badge-dot w-1.5 h-1.5 rounded-full"></span>
                  <span>Pending Hearing</span>
                </span>
              </div>
              <div class="clearance-hold-docket-title font-semibold mb-1">${escapeHtml(c.classification)}</div>
              <div class="clearance-hold-docket-meta text-[11px] mb-1.5">${escapeHtml(c.date)} • Location: ${escapeHtml(c.location)}</div>
              <div class="clearance-hold-reason-box p-2 rounded text-[11px]">
                <strong class="clearance-hold-reason-label font-semibold">Hold Reason:</strong> <span class="clearance-hold-reason-text">${escapeHtml(c.sanctionNotes || c.description)}</span>
              </div>
            </div>
          `).join('')}
        </div>
        <div class="clearance-hold-footer pt-3 flex flex-wrap items-center justify-between text-[11px]">
          <span>Office of Student Affairs & Discipline Desk</span>
          <button onclick="switchStudentTab('messages')" class="text-blue-400 hover:text-blue-300 underline font-semibold cursor-pointer">
            Inquire with Guidance Desk →
          </button>
        </div>
      </div>
    `;
  } else {
    clearanceHtml = `
      <div class="bg-[#0c1425] border border-emerald-500/30 rounded-2xl p-6 sm:p-8 text-white shadow-xl space-y-5">
        <!-- Row 1: Verification Header Banner -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#16233b]">
          <div class="flex items-center gap-2.5 flex-wrap">
            <span class="text-[11px] font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 rounded-md">
              Discipline Verified
            </span>
            <span class="text-xs text-slate-400">Institutional Standing: <strong class="text-emerald-400">Exemplary</strong></span>
          </div>
          <div class="self-start sm:self-auto">
            <span class="clearance-badge-pill px-3.5 py-1.5 rounded-full text-xs font-bold bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 inline-flex items-center gap-1.5 shadow-xs">
              <span class="size-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>Cleared for Issuance</span>
            </span>
          </div>
        </div>

        <!-- Row 2: Title and Student Identity (Crisp Theme Contrast) -->
        <div>
          <h3 class="clearance-card-title text-xl font-bold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">Good Moral &amp; Disciplinary Clearance</h3>
          <p class="text-xs text-slate-400 mt-1">Official clearance record for Student ID: <span class="font-mono font-bold text-white bg-[#070d1a] px-2 py-0.5 rounded border border-[#1e293b]">${escapeHtml(studentId)}</span></p>
        </div>

        <!-- Row 3: Official Verification Statement -->
        <p class="text-xs sm:text-sm text-slate-300 leading-relaxed">
          The institutional discipline registry confirms that you are in good disciplinary standing with Colegio de Montalban. No active grievances, unresolved dockets, or outstanding behavioral sanctions are recorded against your student account.
        </p>
        ${resolvedInfractions.length > 0 ? `
          <div class="bg-[#070d1a] border border-emerald-500/20 rounded-xl p-3.5 text-xs text-slate-300">
            <div class="font-bold text-white mb-1">Historical Case Clearance Notes:</div>
            <div class="text-[11px] text-slate-400 leading-relaxed">${resolvedInfractions.length} prior docket(s) fully settled and cleared under official Prefect board disposition.</div>
          </div>
        ` : ''}

        <!-- Row 4: Audit & Verification Identifiers -->
        <div class="pt-4 border-t border-[#16233b] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-400">
          <div class="flex items-center gap-2">
            <span>Verified:</span>
            <span class="font-mono text-slate-300">${timestamp}</span>
          </div>
          <div class="flex items-center gap-2">
            <span>Verification Code:</span>
            <span class="font-mono text-emerald-400 font-bold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/25">CdM-VERIFIED-${studentId.replace(/[^0-9]/g, '').slice(-4)}</span>
          </div>
        </div>

        <!-- Row 5: Action Deck (Replace Print with Request Official Copy) -->
        <div class="pt-4 border-t border-[#16233b] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p class="text-[11px] text-slate-400 leading-snug flex items-center gap-1.5">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0 text-slate-400">
              <circle cx="12" cy="12" r="10"/>
              <line x1="12" y1="16" x2="12" y2="12"/>
              <line x1="12" y1="8" x2="12.01" y2="8"/>
            </svg>
            <span>Official certificates require OSAS verification and institutional dry seal before release.</span>
          </p>
          <button id="btn-request-good-moral" onclick="openRequestGoodMoralModal()"
            class="w-full sm:w-auto px-6 py-3 min-h-[44px] rounded-xl bg-[#2563eb] hover:bg-blue-600 active:scale-[0.99] text-white text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 shadow-[0_4px_16px_rgba(37,99,235,0.35)] shrink-0">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0">
              <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>
              <polyline points="14 2 14 8 20 8"/>
              <path d="m9 15 2 2 4-4"/>
            </svg>
            <span>Request Official Good Moral Copy</span>
          </button>
        </div>
      </div>
    `;
  }

  // Compact "My Good Moral Requests" status card directly below the clearance card
  const requestsHtml = `
    <div class="student-gmc-requests-card bg-[#0c1425] border border-[#1e293b] rounded-2xl p-6 text-white shadow-xl space-y-4">
      <div class="flex items-center justify-between gap-3 border-b border-[#16233b] pb-3">
        <div class="flex items-center gap-2.5">
          <div class="size-8 rounded-lg bg-blue-500/15 border border-blue-500/30 text-blue-400 flex items-center justify-center">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
              <line x1="16" y1="13" x2="8" y2="13"/>
              <line x1="16" y1="17" x2="8" y2="17"/>
            </svg>
          </div>
          <div>
            <h4 class="font-bold text-sm text-[#0F172A] dark:text-[#F8FAFC]">My Good Moral Requests</h4>
            <p class="text-xs text-slate-600 dark:text-slate-300">Track dry-seal processing and OSAS pickup status</p>
          </div>
        </div>
        <span class="text-xs text-slate-400 font-mono">${myRequests.length} Request(s)</span>
      </div>

      ${myRequests.length === 0 ? `
        <div class="p-4 rounded-xl bg-[#070d1a] border border-[#16233b] text-center text-xs text-slate-400">
          No pending or historical Good Moral certificate requests found. Click <strong>Request Official Good Moral Copy</strong> above to submit an issuance request to OSAS.
        </div>
      ` : `
        <div class="space-y-3">
          ${myRequests.map((req) => `
            <div class="student-gmc-request-item bg-[#070d1a] border border-[#1e293b] rounded-xl p-4 text-xs shadow-xs space-y-2">
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="font-mono font-bold text-white text-xs">${escapeHtml(req.id)}</span>
                  <span class="text-slate-400">•</span>
                  <span class="text-slate-200 font-semibold">${escapeHtml(req.purpose)}</span>
                  <span class="text-slate-400">(${req.copies} ${req.copies == 1 ? 'Copy' : 'Copies'})</span>
                </div>
                <div>
                  ${getGMCStatusPill(req.status)}
                </div>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1.5 border-t border-[#16233b]">
                <span>Date Filed: <strong class="font-mono text-slate-300 font-normal">${escapeHtml(req.date)}</strong></span>
                ${req.notes ? `<span class="italic text-slate-400 truncate max-w-xs">"${escapeHtml(req.notes)}"</span>` : ''}
              </div>
            </div>
          `).join('')}
        </div>
      `}
    </div>
  `;

  container.innerHTML = clearanceHtml + requestsHtml;
}

// ========================================================
// GOOD MORAL REQUEST MODAL & HANDLERS
// ========================================================
function openRequestGoodMoralModal() {
  initGMCRequestForm();
  const modal = document.getElementById('modal-request-good-moral');
  if (!modal) return;
  const session = getActiveSession();
  const profile = typeof getUserProfile === 'function' ? getUserProfile() : null;
  const rawId = profile?.studentId || session?.studentId || session?.student_id || session?.studentNumber || session?.student_number || (session?.user && !String(session.user).includes('@') ? session.user : '') || '';
  const studentId = normalizeStudentNumberFormat(rawId);
  const studentName = profile?.fullName || session?.studentName || (session?.email ? session.email.split('@')[0] : 'Student Montalbano');

  const nameEl = document.getElementById('gmc-modal-student-name');
  const idEl = document.getElementById('gmc-modal-student-id');
  const codeEl = document.getElementById('gmc-modal-verification-code');

  if (nameEl) nameEl.textContent = studentName;
  if (idEl) idEl.textContent = studentId || '—';
  if (codeEl) codeEl.textContent = studentId ? `CdM-VERIFIED-${studentId.replace(/[^0-9]/g, '').slice(-4) || '0000'}` : '—';

  modal.classList.remove('hidden');
  modal.style.display = 'flex';
  modal.style.zIndex = '1000';
}

function closeRequestGoodMoralModal() {
  const modal = document.getElementById('modal-request-good-moral');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = '';
  }
  const form = document.getElementById('form-request-good-moral');
  if (form) form.reset();
}

let _isSubmittingGMCRequest = false;
function initGMCRequestForm() {
  const form = document.getElementById('form-request-good-moral');
  if (!form || form.dataset.bound === 'true') return;
  form.dataset.bound = 'true';

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (_isSubmittingGMCRequest) return;

    const session = getActiveSession();
    if (!session) {
      showSafeTrackToast('Session Required', 'Please sign in before requesting a Good Moral certificate.', 'error', 4500);
      return;
    }

    const acctIdentity = getAccountOwnerIdentity(session);
    const profile = typeof getUserProfile === 'function' ? getUserProfile() : null;
    const rawId = profile?.studentId || session?.studentId || session?.student_id || session?.studentNumber || session?.student_number || acctIdentity.studentNumber || '';
    const studentId = normalizeStudentNumberFormat(rawId);
    if (!studentId || studentId.toUpperCase() === 'ANONYMOUS' || studentId.includes('@')) {
      showSafeTrackToast('Student ID Required', 'Please ensure your CDM Student ID is set in your profile before requesting a Good Moral certificate.', 'error', 4500);
      return;
    }
    const studentName = profile?.fullName || session?.studentName || (session?.email ? session.email.split('@')[0] : 'Student Montalbano');
    const institute = profile?.institute || session?.institute || 'ICS';

    const purpose = (document.getElementById('request-gmc-purpose')?.value || 'Graduation / Clearance').trim();
    const copies = Math.max(1, Math.min(10, parseInt(document.getElementById('request-gmc-copies')?.value || '1', 10) || 1));
    const notes = (document.getElementById('request-gmc-notes')?.value || '').trim();

    const submitBtn = document.getElementById('btn-submit-gmc-request') || form.querySelector('button[type="submit"]');
    const originalBtnHtml = submitBtn ? submitBtn.innerHTML : '';
    _isSubmittingGMCRequest = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span>Submitting Request...</span>';
    }

    try {
      const allRequests = getGMCRequests();
      const nextSeq = allRequests.length + 1;
      let requestId = `GMC-2026-${String(nextSeq).padStart(3, '0')}`;
      const verificationCode = `CdM-VERIFIED-${studentId.replace(/[^0-9]/g, '').slice(-4) || '8420'}`;
      const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);

      const newRequest = {
        id: requestId,
        studentId,
        studentName,
        institute,
        program: institute,
        ownerEmail: acctIdentity.email || '',
        reporterAccountId: acctIdentity.accountId || '',
        verificationCode,
        purpose,
        copies,
        date: nowStr,
        timestamp: Date.now(),
        status: 'Pending OSAS Review',
        notes
      };

      if (window.SafeTrackAPI && typeof SafeTrackAPI.submitGoodMoralRequest === 'function') {
        try {
          const remoteRes = await SafeTrackAPI.submitGoodMoralRequest(newRequest);
          if (remoteRes && (remoteRes.requestId || remoteRes.request_id)) {
            requestId = remoteRes.requestId || remoteRes.request_id;
            newRequest.id = requestId;
          }
        } catch (err) {
          if (err && err.message && err.message.toLowerCase().includes('already')) {
            showSafeTrackToast('Active Request Exists', err.message, 'warning', 5000);
            return;
          }
          console.warn('[GMC API] Submit offline fallback:', err);
        }
      }

      const deduped = allRequests.filter((r) => r.id !== requestId);
      deduped.unshift(newRequest);
      saveGMCRequests(deduped);

      // 1. High-contrast success toast notification
      showSafeTrackToast(
        'Good Moral Request Submitted',
        `Reference #${requestId} has been transmitted to OSAS. You will be notified once dry-sealed.`,
        'success',
        5500
      );

      // 2. Role-specific notification bell entries
      addSystemNotification({
        targetRole: 'student',
        studentNumber: studentId,
        ownerEmail: acctIdentity.email || '',
        reporterAccountId: acctIdentity.accountId || '',
        title: `Good Moral Request Submitted (#${requestId})`,
        message: `Your request for ${copies} copy/copies (${purpose}) has been queued with OSAS.`,
        type: 'Clearance',
        targetId: requestId
      });
      addSystemNotification({
        targetRole: 'admin',
        studentNumber: null,
        title: `New Good Moral Request (#${requestId})`,
        message: `${studentName} (${studentId}) requested ${copies} copy/copies for ${purpose}.`,
        type: 'Clearance',
        targetId: requestId
      });

      closeRequestGoodMoralModal();
      renderStudentClearance();
      renderAdminGMCQueue();
    } finally {
      _isSubmittingGMCRequest = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalBtnHtml;
      }
    }
  });
}

// ========================================================
// ADMIN GOOD MORAL REQUESTS QUEUE
// ========================================================
function renderAdminGMCQueue() {
  const container = document.getElementById('admin-gmc-queue-list');
  const counter = document.getElementById('admin-gmc-queue-counter');
  if (!container) return;

  const allRequests = getGMCRequests();
  const pendingCount = allRequests.filter((r) => r.status === 'Pending OSAS Review').length;

  if (counter) {
    if (pendingCount > 0) {
      counter.innerHTML = `<span class="px-3 py-1 rounded-full text-xs font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 inline-flex items-center gap-1.5"><span class="size-1.5 rounded-full bg-amber-600 dark:bg-amber-400 animate-pulse"></span>${pendingCount} Pending OSAS Review</span>`;
    } else {
      counter.innerHTML = `<span class="px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 inline-flex items-center gap-1.5"><span class="size-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400"></span>All Requests Processed</span>`;
    }
  }

  if (allRequests.length === 0) {
    container.innerHTML = `
      <div class="p-6 rounded-2xl bg-[#0c1425] border border-[#1e293b] text-center text-xs text-slate-400">
        No Good Moral requests recorded.
      </div>
    `;
    return;
  }

  container.innerHTML = allRequests.map((req) => `
    <div class="admin-gmc-card bg-[#0c1425] border border-[#1e293b] rounded-2xl p-4 sm:p-5 text-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div class="flex-1 min-w-0 space-y-1.5">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-mono font-bold text-sm text-white">${escapeHtml(req.id)}</span>
          ${getGMCStatusPill(req.status)}
          <span class="text-xs text-slate-400 font-mono">${escapeHtml(req.date)}</span>
        </div>
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <strong class="text-white text-sm">${escapeHtml(req.studentName)}</strong>
          <span class="font-mono text-slate-400">(${escapeHtml(req.studentId)})</span>
          <span class="inline-flex items-center justify-center px-2 py-0.5 rounded text-[10px] font-bold font-mono border bg-blue-500/10 text-blue-400 border-blue-500/30">${escapeHtml(req.institute || 'CDM')}</span>
          <span class="text-slate-400 font-mono text-[11px]">${escapeHtml(req.verificationCode || '')}</span>
        </div>
        <div class="text-xs text-slate-300">
          <strong class="text-slate-400">Purpose:</strong> ${escapeHtml(req.purpose)} • <strong class="text-slate-400">Copies:</strong> ${req.copies}
          ${req.notes ? ` • <span class="italic text-slate-400">"${escapeHtml(req.notes)}"</span>` : ''}
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2 shrink-0">
        ${req.status === 'Pending OSAS Review' ? `
          <button onclick="approveGMCRequest('${escapeHtml(req.id)}')"
            class="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
              <polyline points="22 4 12 14.01 9 11.01"/>
            </svg>
            <span>Approve for Dry Seal</span>
          </button>
        ` : ''}

        <button onclick="printOfficialGMCCopy('${escapeHtml(req.id)}')"
          class="px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-600 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="6 9 6 2 18 2 18 9"/>
            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/>
            <rect x="6" y="14" width="12" height="8"/>
          </svg>
          <span>Print Official Copy (Admin Only)</span>
        </button>

        ${req.status !== 'Released' ? `
          <button onclick="releaseGMCRequest('${escapeHtml(req.id)}')"
            class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="20 6 9 17 4 12"/>
            </svg>
            <span>Mark Released</span>
          </button>
        ` : `
          <span class="text-xs text-emerald-700 dark:text-emerald-400 font-semibold px-2.5 py-1 bg-emerald-500/10 rounded-lg border border-emerald-500/20">
            Archived / Released
          </span>
        `}
      </div>
    </div>
  `).join('');
}

function approveGMCRequest(requestId) {
  const allRequests = getGMCRequests();
  const req = allRequests.find((r) => r.id === requestId);
  if (!req) return;

  req.status = 'Ready for Dry Seal & Pickup';
  saveGMCRequests(allRequests);

  showSafeTrackToast(
    'Request Approved for Dry Seal',
    `Request #${requestId} is marked ready for dry-seal embossing and pickup.`,
    'success',
    5000
  );

  addSystemNotification({
    targetRole: 'student',
    studentNumber: req.studentId,
    title: `Good Moral Certificate Ready for Pickup (#${requestId})`,
    message: `Your requested Good Moral Character certificate (#${requestId}) is ready for dry seal embossing and pickup at the OSAS Prefect Office.`,
    type: 'Clearance',
    targetId: requestId
  });
  if (window.SafeTrackAPI) {
    SafeTrackAPI.updateGoodMoralStatus(requestId, 'Approved', 'Approved by Prefect Desk').catch(err => console.warn('[GMC API] Approve offline fallback:', err));
  }
  renderAdminGMCQueue();
  renderStudentClearance();
}

async function printOfficialGMCCopy(requestId) {
  const allRequests = getGMCRequests();
  const req = allRequests.find((r) => r.id === requestId);
  if (!req) return;

  let certToken = req.verificationToken || req.verificationCode || null;
  let serialNumber = req.serialNumber || null;

  if (window.SafeTrackAPI && typeof SafeTrackAPI.printGoodMoralCertificate === 'function') {
    const remotePrinted = await SafeTrackAPI.printGoodMoralCertificate(requestId).catch((err) => {
      console.warn('[GMC API] Print record offline fallback:', err);
      return null;
    });
    if (remotePrinted && remotePrinted.certificateMetadata) {
      serialNumber = remotePrinted.certificateMetadata.serialNumber || serialNumber;
      certToken = remotePrinted.certificateMetadata.verificationToken || certToken;
      req.serialNumber = serialNumber;
      req.verificationToken = certToken;
      req.verificationCode = certToken || req.verificationCode;
      saveGMCRequests(allRequests);
    }
  }

  openGoodMoralCertificate(req.studentId, req.studentName, req.institute || 'ICS', serialNumber || certToken, certToken);
}

function releaseGMCRequest(requestId) {
  const allRequests = getGMCRequests();
  const req = allRequests.find((r) => r.id === requestId);
  if (!req) return;

  req.status = 'Released';
  saveGMCRequests(allRequests);

  showSafeTrackToast(
    'Certificate Released',
    `Request #${requestId} has been officially recorded as released to student.`,
    'info',
    4000
  );

  addSystemNotification({
    targetRole: 'student',
    studentNumber: req.studentId,
    title: `Certificate Released (#${requestId})`,
    message: `Your Good Moral Character certificate (#${requestId}) has been officially released.`,
    type: 'Clearance',
    targetId: requestId
  });
  if (window.SafeTrackAPI) {
    SafeTrackAPI.updateGoodMoralStatus(requestId, 'Released', 'Certificate Released to Student').catch(err => console.warn('[GMC API] Release offline fallback:', err));
  }
  renderAdminGMCQueue();
  renderStudentClearance();
}

window.getGMCRequests = getGMCRequests;
window.saveGMCRequests = saveGMCRequests;
window.openRequestGoodMoralModal = openRequestGoodMoralModal;
window.closeRequestGoodMoralModal = closeRequestGoodMoralModal;
window.approveGMCRequest = approveGMCRequest;
window.printOfficialGMCCopy = printOfficialGMCCopy;
window.releaseGMCRequest = releaseGMCRequest;
window.renderAdminGMCQueue = renderAdminGMCQueue;

// ========================================================
// TAB SWITCHERS: STUDENT & ADMIN
// ========================================================
function switchStudentTab(tab, updateHistory = true) {
  const curSess = getActiveSession();
  if (isAdminSession(curSess)) {
    if (typeof showSafeTrackToast === 'function') {
      showSafeTrackToast('Admin Session Active', 'OSAS Administrators manage cases from the Admin Desk.', 'info');
    }
    switchAdminTab('home', false);
    return;
  }
  tab = normalizeStudentTab(tab);
  sessionStorage.setItem(STORAGE_KEY_ACTIVE_TAB, tab);

  if (updateHistory && isDashboardRoute()) {
    const targetUrl = buildDashboardUrl(tab, null);
    const curFull = window.location.hash || (window.location.pathname + window.location.search);
    if (curFull !== targetUrl) {
      window.history.pushState({ tab }, '', targetUrl);
    }
  }

  const tabHome = document.getElementById('student-tab-home');
  const tabForm = document.getElementById('student-tab-form');
  const tabTickets = document.getElementById('student-tab-tickets');
  const tabClearance = document.getElementById('student-tab-clearance');
  const tabAppointments = document.getElementById('student-tab-appointments');
  const tabMessages = document.getElementById('student-tab-messages');

  const viewHome = document.getElementById('student-view-home');
  const viewForm = document.getElementById('student-view-form');
  const viewTickets = document.getElementById('student-view-tickets');
  const viewClearance = document.getElementById('student-view-clearance');
  const viewAppointments = document.getElementById('student-view-appointments');
  const viewMessages = document.getElementById('student-view-messages');

  const footer = document.querySelector('#screen-student footer');
  const main = document.querySelector('#screen-student main');
  const screenStudent = document.getElementById('screen-student');

  const allTabs = [tabHome, tabForm, tabTickets, tabClearance, tabAppointments, tabMessages];
  const allViews = [viewHome, viewForm, viewTickets, viewClearance, viewAppointments, viewMessages];

  allTabs.forEach((t) => {
    t?.classList.remove('bg-[#2563eb]', 'text-white', 'shadow-[0_4px_16px_rgba(37,99,235,0.35)]', 'font-bold', 'bg-[#064e3b]', 'shadow-xs');
    t?.classList.remove('bg-white', 'border-slate-200', 'text-slate-700', 'hover:bg-slate-50');
    t?.classList.add('bg-[#0c1425]', 'hover:bg-[#111c33]', 'border', 'border-[#16233b]', 'text-slate-400', 'hover:text-white', 'text-xs', 'font-semibold');
  });
  allViews.forEach((v) => {
    v?.classList.add('hidden');
    if (v) v.style.display = 'none';
  });

  const studentMsgContainer = document.getElementById('student-messaging-container');
  if (studentMsgContainer) {
    studentMsgContainer.classList.add('hidden');
    studentMsgContainer.style.display = 'none';
  }

  const activate = (btnEl, viewEl) => {
    btnEl?.classList.remove('bg-[#0c1425]', 'hover:bg-[#111c33]', 'border', 'border-[#16233b]', 'text-slate-400', 'hover:text-white', 'font-semibold', 'bg-white', 'border-slate-200', 'text-slate-700', 'hover:bg-slate-50');
    btnEl?.classList.add('bg-[#2563eb]', 'text-white', 'text-xs', 'font-bold', 'shadow-[0_4px_16px_rgba(37,99,235,0.35)]');
    if (viewEl) {
      viewEl.classList.remove('hidden');
      if (viewEl === viewMessages) {
        viewEl.style.display = 'flex';
      } else if (viewEl === viewAppointments) {
        viewEl.style.display = 'flex';
        viewEl.style.flexDirection = 'column';
        viewEl.style.gap = '24px';
      } else {
        viewEl.style.display = 'block';
      }
    }
  };

  // Control Secondary Navigation Bar Visibility
  const studentSecondaryNav = document.getElementById('student-secondary-nav-wrapper') || document.querySelector('#screen-student .student-secondary-nav');
  if (studentSecondaryNav) {
    if (tab === 'messages') {
      studentSecondaryNav.classList.add('hidden');
      studentSecondaryNav.style.display = 'none';
    } else {
      studentSecondaryNav.classList.remove('hidden');
      studentSecondaryNav.style.display = '';
    }
  }

  if (tab === 'form') {
    screenStudent?.classList.remove('tab-messages-active');
    document.body.classList.remove('overflow-hidden');
    screenStudent?.classList.remove('h-screen', 'overflow-hidden');
    if (footer) footer.classList.remove('hidden');
    if (main) {
      main.classList.remove('p-0', 'm-0', 'w-screen', 'h-[calc(100dvh-64px)]', 'py-2', 'h-[calc(100vh-120px)]', 'overflow-hidden');
      main.classList.add('max-w-7xl', 'mx-auto', 'px-4', 'sm:px-6', 'lg:px-8', 'space-y-8', 'pt-4', 'pb-12');
    }
    activate(tabForm, viewForm);
    const dateInput = document.getElementById('student-input-date');
    if (dateInput && !dateInput.value) {
      const now = new Date();
      const offset = now.getTimezoneOffset() * 60000;
      dateInput.value = (new Date(now.getTime() - offset)).toISOString().slice(0, 16);
    }
  } else if (tab === 'tickets') {
    screenStudent?.classList.remove('tab-messages-active');
    document.body.classList.remove('overflow-hidden');
    screenStudent?.classList.remove('h-screen', 'overflow-hidden');
    if (footer) footer.classList.remove('hidden');
    if (main) {
      main.classList.remove('p-0', 'm-0', 'w-screen', 'h-[calc(100dvh-64px)]', 'py-2', 'h-[calc(100vh-120px)]', 'overflow-hidden');
      main.classList.add('max-w-7xl', 'mx-auto', 'px-4', 'sm:px-6', 'lg:px-8', 'space-y-8', 'pt-4', 'pb-12');
    }
    activate(tabTickets, viewTickets);
    renderStudentTickets();
  } else if (tab === 'clearance') {
    screenStudent?.classList.remove('tab-messages-active');
    document.body.classList.remove('overflow-hidden');
    screenStudent?.classList.remove('h-screen', 'overflow-hidden');
    if (footer) footer.classList.remove('hidden');
    if (main) {
      main.classList.remove('p-0', 'm-0', 'w-screen', 'h-[calc(100dvh-64px)]', 'py-2', 'h-[calc(100vh-120px)]', 'overflow-hidden');
      main.classList.add('max-w-7xl', 'mx-auto', 'px-4', 'sm:px-6', 'lg:px-8', 'space-y-8', 'pt-4', 'pb-12');
    }
    activate(tabClearance, viewClearance);
    renderStudentClearance();
    if (typeof syncRemoteGMCRequests === 'function') syncRemoteGMCRequests();
  } else if (tab === 'appointments') {
    screenStudent?.classList.remove('tab-messages-active');
    document.body.classList.remove('overflow-hidden');
    screenStudent?.classList.remove('h-screen', 'overflow-hidden');
    if (footer) footer.classList.remove('hidden');
    if (main) {
      main.classList.remove('p-0', 'm-0', 'w-screen', 'h-[calc(100dvh-64px)]', 'py-2', 'h-[calc(100vh-120px)]', 'overflow-hidden');
      main.classList.add('max-w-7xl', 'mx-auto', 'px-4', 'sm:px-6', 'lg:px-8', 'space-y-8', 'pt-4', 'pb-12');
    }
    activate(tabAppointments, viewAppointments);
    updateAppointmentBadges();
    renderStudentAppointments();
    if (typeof syncRemoteAppointments === 'function') syncRemoteAppointments();
    switchAppointmentMode(currentAppointmentMode || 'scheduled');
    if (currentAppointmentMode === 'records') {
      renderStudentAppointments();
    } else if (currentAppointmentMode === 'walkin') {
      renderWalkInTicketView();
    } else {
      updateTimeSlotAvailability();
    }
  } else if (tab === 'messages') {
    // Full Viewport Messaging Workspace: Collapse secondary nav bar and expand chat to 100%
    document.body.classList.add('overflow-hidden');
    screenStudent?.classList.add('h-screen', 'overflow-hidden', 'tab-messages-active');
    if (footer) footer.classList.add('hidden');
    if (main) {
      main.classList.remove('pt-4', 'pb-12', 'py-8', 'py-2', 'max-w-7xl', 'mx-auto', 'px-4', 'sm:px-6', 'lg:px-8', 'space-y-8', 'h-[calc(100dvh-64px)]', 'h-[calc(100vh-120px)]');
      main.classList.add('p-0', 'm-0', 'w-screen', 'flex-1', 'min-h-0', 'h-full', 'overflow-hidden');
      main.style.display = 'flex';
      main.style.flexDirection = 'column';
      main.style.height = 'calc(100dvh - 64px)';
    }
    activate(tabMessages, viewMessages);
    if (viewMessages) {
      viewMessages.classList.remove('hidden');
      viewMessages.style.display = 'flex';
      viewMessages.style.flexDirection = 'column';
      viewMessages.style.flex = '1 1 0%';
      viewMessages.style.width = '100%';
      viewMessages.style.height = '100%';
    }
    if (studentMsgContainer) {
      studentMsgContainer.classList.remove('hidden');
      studentMsgContainer.style.display = 'flex';
      studentMsgContainer.style.flexDirection = 'column';
      studentMsgContainer.style.flex = '1 1 0%';
      studentMsgContainer.style.width = '100%';
      studentMsgContainer.style.height = '100%';
    }
    renderInstagramDMHub('student-messaging-container', 'student');
  } else {
    // Default to 'home'
    screenStudent?.classList.remove('tab-messages-active');
    document.body.classList.remove('overflow-hidden');
    screenStudent?.classList.remove('h-screen', 'overflow-hidden');
    if (footer) footer.classList.remove('hidden');
    if (main) {
      main.classList.remove('p-0', 'm-0', 'w-screen', 'h-[calc(100dvh-64px)]', 'py-2', 'h-[calc(100vh-120px)]', 'overflow-hidden');
      main.classList.add('max-w-7xl', 'mx-auto', 'px-4', 'sm:px-6', 'lg:px-8', 'space-y-8', 'pt-4', 'pb-12');
    }
    activate(tabHome, viewHome);
    const session = getActiveSession();
    const profile = typeof getUserProfile === 'function' ? getUserProfile() : null;
    const badge = document.getElementById('home-student-badge');
    if (badge && session) {
      let badgeId = profile?.studentId || session.studentId || session.student_id || session.studentNumber || session.student_number;
      if (!badgeId || badgeId.includes('@')) {
        badgeId = (session.user && !String(session.user).includes('@')) ? session.user : null;
      }
      badge.textContent = badgeId || 'Student Space';
    }
  }
  if (typeof updateTabScrollIndicators === 'function') {
    setTimeout(updateTabScrollIndicators, 100);
  }
  renderDrawerNavLinks(true);
}

function switchAdminTab(tab, updateHistory = true) {
  const curSess = getActiveSession();
  if (!isAdminSession(curSess)) {
    if (typeof showSafeTrackToast === 'function') {
      showSafeTrackToast('Access Restricted', 'OSAS Admin Desk is restricted to authorized administrators.', 'warning');
    }
    if (isStudentSession(curSess)) {
      switchStudentTab('home', false);
    }
    return;
  }
  tab = normalizeAdminTab(tab);
  sessionStorage.setItem(STORAGE_KEY_ACTIVE_TAB, tab);
  sessionStorage.setItem('safetrack_admin_active_tab', tab);

  const activeDocket = (tab === 'registry') ? sessionStorage.getItem(STORAGE_KEY_ACTIVE_DOCKET) : null;
  if (tab !== 'registry') {
    sessionStorage.removeItem(STORAGE_KEY_ACTIVE_DOCKET);
    const modalInspector = document.getElementById('modal-case-viewer');
    if (modalInspector) modalInspector.classList.add('hidden');
  }

  if (updateHistory && isDashboardRoute()) {
    const targetUrl = buildDashboardUrl(tab, activeDocket);
    const curFull = window.location.hash || (window.location.pathname + window.location.search);
    if (curFull !== targetUrl) {
      window.history.pushState({ tab, docket: activeDocket }, '', targetUrl);
    }
  }

  const tabHome = document.getElementById('admin-tab-home');
  const tabRegistry = document.getElementById('admin-tab-registry');
  const tabClearance = document.getElementById('admin-tab-clearance');
  const tabAppointments = document.getElementById('admin-tab-appointments');
  const tabMessages = document.getElementById('admin-tab-messages');

  const viewHome = document.getElementById('admin-view-home');
  const viewRegistry = document.getElementById('admin-view-registry');
  const viewClearance = document.getElementById('admin-view-clearance');
  const viewAppointments = document.getElementById('admin-view-appointments');
  const viewMessages = document.getElementById('admin-view-messages');

  const footer = document.querySelector('#screen-admin footer');
  const main = document.querySelector('#screen-admin main');
  const screenAdmin = document.getElementById('screen-admin');

  const allTabs = [tabHome, tabRegistry, tabClearance, tabAppointments, tabMessages];
  const allViews = [viewHome, viewRegistry, viewClearance, viewAppointments, viewMessages];

  allTabs.forEach((t) => {
    t?.classList.remove('active', 'bg-[#2563EB]', 'bg-[#2563eb]', 'text-white', 'shadow-[0_4px_16px_rgba(37,99,235,0.35)]', 'font-bold', 'font-semibold', 'bg-[#064e3b]', 'shadow-xs', 'shadow-sm');
    t?.classList.remove('bg-white', 'border-slate-200', 'text-slate-600', 'hover:text-slate-900', 'hover:bg-slate-50', 'shadow-2xs');
    t?.classList.add('bg-white', 'dark:bg-[#0c1425]', 'border', 'border-slate-200/80', 'dark:border-[#16233b]', 'text-[#64748B]', 'dark:text-slate-400', 'hover:text-[#0F172A]', 'dark:hover:text-white', 'text-xs', 'sm:text-[13px]', 'font-medium');
  });
  allViews.forEach((v) => {
    v?.classList.add('hidden');
    if (v) v.style.display = 'none';
  });

  const adminMsgContainer = document.getElementById('admin-messaging-container');
  if (adminMsgContainer) {
    adminMsgContainer.classList.add('hidden');
    adminMsgContainer.style.display = 'none';
  }

  const activate = (btnEl, viewEl) => {
    btnEl?.classList.remove('bg-[#0c1425]', 'hover:bg-[#111c33]', 'border', 'border-[#16233b]', 'text-slate-400', 'hover:text-white', 'font-semibold', 'bg-white', 'border-slate-200', 'border-slate-200/80', 'text-slate-600', 'text-[#64748B]', 'hover:text-slate-900', 'hover:text-[#0F172A]', 'hover:bg-slate-50', 'shadow-2xs', 'font-medium');
    btnEl?.classList.add('active', 'bg-[#2563EB]', 'text-white', 'text-xs', 'sm:text-[13px]', 'font-semibold', 'shadow-sm');
    if (viewEl) {
      viewEl.classList.remove('hidden');
      viewEl.style.display = (viewEl === viewMessages) ? 'flex' : (viewEl === viewHome ? 'flex' : 'block');
    }
  };

  // Control Secondary Navigation Bar Visibility
  const adminSecondaryNav = document.getElementById('admin-secondary-nav-wrapper') || document.querySelector('#screen-admin .admin-secondary-nav');
  if (adminSecondaryNav) {
    if (tab === 'messages') {
      adminSecondaryNav.classList.add('hidden');
      adminSecondaryNav.style.display = 'none';
    } else {
      adminSecondaryNav.classList.remove('hidden');
      adminSecondaryNav.style.display = '';
    }
  }

  if (tab === 'registry') {
    screenAdmin?.classList.remove('tab-messages-active');
    document.body.classList.remove('overflow-hidden');
    screenAdmin?.classList.remove('h-screen', 'overflow-hidden');
    if (footer) footer.classList.remove('hidden');
    if (main) {
      main.classList.remove('p-0', 'm-0', 'w-screen', 'h-[calc(100dvh-64px)]', 'py-2', 'h-[calc(100vh-120px)]', 'overflow-hidden');
      main.classList.add('max-w-7xl', 'mx-auto', 'px-4', 'sm:px-6', 'lg:px-8', 'space-y-8', 'py-8');
    }
    activate(tabRegistry, viewRegistry);
    renderAdminKPIs();
    renderRegistryTable();
  } else if (tab === 'clearance') {
    screenAdmin?.classList.remove('tab-messages-active');
    document.body.classList.remove('overflow-hidden');
    screenAdmin?.classList.remove('h-screen', 'overflow-hidden');
    if (footer) footer.classList.remove('hidden');
    if (main) {
      main.classList.remove('p-0', 'm-0', 'w-screen', 'h-[calc(100dvh-64px)]', 'py-2', 'h-[calc(100vh-120px)]', 'overflow-hidden');
      main.classList.add('max-w-7xl', 'mx-auto', 'px-4', 'sm:px-6', 'lg:px-8', 'space-y-8', 'py-8');
    }
    activate(tabClearance, viewClearance);
    renderAdminGMCQueue();
    if (typeof syncRemoteGMCRequests === 'function') syncRemoteGMCRequests();
  } else if (tab === 'appointments') {
    screenAdmin?.classList.remove('tab-messages-active');
    document.body.classList.remove('overflow-hidden');
    screenAdmin?.classList.remove('h-screen', 'overflow-hidden');
    if (footer) footer.classList.remove('hidden');
    if (main) {
      main.classList.remove('p-0', 'm-0', 'w-screen', 'h-[calc(100dvh-64px)]', 'py-2', 'h-[calc(100vh-120px)]', 'overflow-hidden');
      main.classList.add('max-w-7xl', 'mx-auto', 'px-4', 'sm:px-6', 'lg:px-8', 'space-y-8', 'pt-4', 'pb-12');
    }
    activate(tabAppointments, viewAppointments);
    renderAdminAppointments();
    if (typeof syncRemoteAppointments === 'function') syncRemoteAppointments();
  } else if (tab === 'messages') {
    // Full Viewport Messaging Workspace: Collapse secondary nav bar and expand chat to 100%
    document.body.classList.add('overflow-hidden');
    screenAdmin?.classList.add('h-screen', 'overflow-hidden', 'tab-messages-active');
    if (footer) footer.classList.add('hidden');
    if (main) {
      main.classList.remove('py-8', 'py-2', 'max-w-7xl', 'mx-auto', 'px-4', 'sm:px-6', 'lg:px-8', 'space-y-8', 'h-[calc(100dvh-64px)]', 'h-[calc(100vh-120px)]');
      main.classList.add('p-0', 'm-0', 'w-screen', 'flex-1', 'min-h-0', 'h-full', 'overflow-hidden');
      main.style.display = 'flex';
      main.style.flexDirection = 'column';
      main.style.height = 'calc(100dvh - 64px)';
    }
    activate(tabMessages, viewMessages);
    if (viewMessages) {
      viewMessages.classList.remove('hidden');
      viewMessages.style.display = 'flex';
      viewMessages.style.flexDirection = 'column';
      viewMessages.style.flex = '1 1 0%';
      viewMessages.style.width = '100%';
      viewMessages.style.height = '100%';
    }
    if (adminMsgContainer) {
      adminMsgContainer.classList.remove('hidden');
      adminMsgContainer.style.display = 'flex';
      adminMsgContainer.style.flexDirection = 'column';
      adminMsgContainer.style.flex = '1 1 0%';
      adminMsgContainer.style.width = '100%';
      adminMsgContainer.style.height = '100%';
    }
    renderInstagramDMHub('admin-messaging-container', 'osa');
  } else {
    // Default to 'home'
    screenAdmin?.classList.remove('tab-messages-active');
    document.body.classList.remove('overflow-hidden');
    screenAdmin?.classList.remove('h-screen', 'overflow-hidden');
    if (footer) footer.classList.remove('hidden');
    if (main) {
      main.classList.remove('p-0', 'm-0', 'w-screen', 'h-[calc(100dvh-64px)]', 'py-2', 'h-[calc(100vh-120px)]', 'overflow-hidden');
      main.classList.add('max-w-7xl', 'mx-auto', 'px-4', 'sm:px-6', 'lg:px-8', 'space-y-8', 'py-8');
    }
    activate(tabHome, viewHome);
    renderAdminKPIs();
    if (typeof renderAdminSOSDispatch === 'function') renderAdminSOSDispatch();
    if (typeof syncRemoteQuickHelpTickets === 'function') syncRemoteQuickHelpTickets();
  }
  if (typeof updateTabScrollIndicators === 'function') {
    setTimeout(updateTabScrollIndicators, 100);
  }
  renderDrawerNavLinks(false);
}

window.switchStudentTab = switchStudentTab;
window.switchAdminTab = switchAdminTab;

function resetTabVisibility(role, activeTab) {
  const isStudent = role === 'student' || (!role && document.getElementById('screen-student')?.style.display !== 'none');
  const isAdmin = role === 'admin' || (!role && document.getElementById('screen-admin')?.style.display !== 'none');

  if (isStudent || document.getElementById('student-view-messages')) {
    const isMessages = (activeTab === 'messages');
    const sMsg = document.getElementById('student-view-messages');
    const sCont = document.getElementById('student-messaging-container');
    if (sMsg) {
      if (isMessages) {
        sMsg.classList.remove('hidden');
        sMsg.style.display = 'flex';
      } else {
        sMsg.classList.add('hidden');
        sMsg.style.display = 'none';
      }
    }
    if (sCont) {
      if (isMessages) {
        sCont.classList.remove('hidden');
        sCont.style.display = 'flex';
      } else {
        sCont.classList.add('hidden');
        sCont.style.display = 'none';
      }
    }
    const isApt = (activeTab === 'appointments');
    const sApt = document.getElementById('student-view-appointments');
    if (sApt) {
      if (isApt) {
        sApt.classList.remove('hidden');
        sApt.style.display = 'block';
      } else {
        sApt.classList.add('hidden');
        sApt.style.display = 'none';
      }
    }
  }

  if (isAdmin || document.getElementById('admin-view-messages')) {
    const isMessages = (activeTab === 'messages');
    const aMsg = document.getElementById('admin-view-messages');
    const aCont = document.getElementById('admin-messaging-container');
    if (aMsg) {
      if (isMessages) {
        aMsg.classList.remove('hidden');
        aMsg.style.display = 'flex';
      } else {
        aMsg.classList.add('hidden');
        aMsg.style.display = 'none';
      }
    }
    if (aCont) {
      if (isMessages) {
        aCont.classList.remove('hidden');
        aCont.style.display = 'flex';
      } else {
        aCont.classList.add('hidden');
        aCont.style.display = 'none';
      }
    }
    const isApt = (activeTab === 'appointments');
    const aApt = document.getElementById('admin-view-appointments');
    if (aApt) {
      if (isApt) {
        aApt.classList.remove('hidden');
        aApt.style.display = 'block';
      } else {
        aApt.classList.add('hidden');
        aApt.style.display = 'none';
      }
    }
  }
}
window.resetTabVisibility = resetTabVisibility;

// ========================================================
// KPI METRICS GENERATOR
// ========================================================
function getKPICardsHTML(stats) {
  return `
    <!-- Card 1: TOTAL INQUIRIES -->
    <div class="bg-[#0c1425] rounded-2xl border border-[#1e293b] p-5 shadow-[0_10px_30px_rgba(0,0,0,0.35)] flex items-center justify-between min-h-[105px] hover:border-slate-700 transition">
      <div class="flex flex-col justify-center min-w-0 flex-1 pr-3">
        <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 leading-none">Total Inquiries</span>
        <span class="text-3xl font-extrabold text-white tracking-tight leading-tight tabular-nums">${stats.total}</span>
        <span class="text-[11px] text-slate-400 mt-1 leading-snug">AY 2024–2025 Registry</span>
      </div>
      <div class="size-11 rounded-xl bg-[#070d1a] border border-[#1e293b] text-slate-300 flex items-center justify-center shrink-0">
        <svg class="size-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
        </svg>
      </div>
    </div>

    <!-- Card 2: PENDING HEARING -->
    <div class="bg-[#0c1425] rounded-2xl border border-[#1e293b] p-5 shadow-[0_10px_30px_rgba(0,0,0,0.35)] flex items-center justify-between min-h-[105px] hover:border-slate-700 transition">
      <div class="flex flex-col justify-center min-w-0 flex-1 pr-3">
        <span class="text-[10px] font-bold uppercase tracking-wider text-amber-400 mb-1 leading-none">Pending Hearing</span>
        <span class="text-3xl font-extrabold text-white tracking-tight leading-tight tabular-nums">${stats.pending}</span>
        <span class="text-[11px] text-slate-400 mt-1 leading-snug">Awaiting Board Disposition</span>
      </div>
      <div class="size-11 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
        <svg class="size-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
        </svg>
      </div>
    </div>

    <!-- Card 3: UNDER INVESTIGATION -->
    <div class="bg-[#0c1425] rounded-2xl border border-[#1e293b] p-5 shadow-[0_10px_30px_rgba(0,0,0,0.35)] flex items-center justify-between min-h-[105px] hover:border-slate-700 transition">
      <div class="flex flex-col justify-center min-w-0 flex-1 pr-3">
        <span class="text-[10px] font-bold uppercase tracking-wider text-blue-400 mb-1 leading-none">Under Investigation</span>
        <span class="text-3xl font-extrabold text-blue-400 tracking-tight leading-tight tabular-nums">${stats.investigation}</span>
        <span class="text-[11px] text-slate-400 mt-1 leading-snug">Active Inquiry &amp; Conciliation</span>
      </div>
      <div class="size-11 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-400 flex items-center justify-center shrink-0">
        <svg class="size-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <circle cx="11" cy="11" r="8"/><path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-4.35-4.35"/>
        </svg>
      </div>
    </div>

    <!-- Card 4: GUIDANCE REFERRALS -->
    <div class="bg-[#0c1425] rounded-2xl border border-[#1e293b] p-5 shadow-[0_10px_30px_rgba(0,0,0,0.35)] flex items-center justify-between min-h-[105px] hover:border-slate-700 transition">
      <div class="flex flex-col justify-center min-w-0 flex-1 pr-3">
        <span class="text-[10px] font-bold uppercase tracking-wider text-emerald-400 mb-1 leading-none">Guidance Referrals</span>
        <span class="text-3xl font-extrabold text-emerald-400 tracking-tight leading-tight tabular-nums">${stats.guidance}</span>
        <span class="text-[11px] text-slate-400 mt-1 leading-snug">Endorsed to CGCC Desk</span>
      </div>
      <div class="size-11 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
        <svg class="size-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"/>
        </svg>
      </div>
    </div>
  `;
}

let _lastAnalyticsFetchTs = 0;

function renderAdminKPIs() {
  const stats = store.getAnalytics();
  const homeDeck = document.getElementById('admin-home-kpi-deck');
  const regDeck = document.getElementById('admin-registry-kpi-deck');
  const html = getKPICardsHTML(stats);
  if (homeDeck) homeDeck.innerHTML = html;
  if (regDeck) regDeck.innerHTML = html;
  renderAdminAnalyticsCharts(stats);

  // Sync live Firestore summary with a 20-second throttle when online (Admin only)
  const now = Date.now();
  const activeSess = typeof getActiveSession === 'function' ? getActiveSession() : getRawStoredSessionSafe();
  if (isDashboardPageDOM() && typeof isAdminSession === 'function' && isAdminSession(activeSess) && now - _lastAnalyticsFetchTs > 20000 && window.SafeTrackAPI && typeof window.SafeTrackAPI.fetchAnalytics === 'function') {
    _lastAnalyticsFetchTs = now;
    window.SafeTrackAPI.fetchAnalytics().then((remote) => {
      if (!remote || typeof remote.totalCases !== 'number') return;
      if (store.cases && store.cases.length === remote.totalCases) {
        const mergedStats = {
          total: remote.totalCases,
          pending: remote.pendingCases ?? stats.pending,
          investigation: remote.investigationCases ?? stats.investigation,
          resolved: remote.resolvedCases ?? stats.resolved,
          guidance: remote.guidanceReferrals ?? stats.guidance,
          ra10627Count: stats.ra10627Count,
          dismissed: stats.dismissed || 0,
          byInstitute: remote.byInstitute || stats.byInstitute
        };
        const remoteHtml = getKPICardsHTML(mergedStats);
        if (homeDeck) homeDeck.innerHTML = remoteHtml;
        if (regDeck) regDeck.innerHTML = remoteHtml;
        renderAdminAnalyticsCharts(mergedStats);
      }
    }).catch(() => { });
  }
}

function renderAdminAnalyticsCharts(stats) {
  const container = document.getElementById('admin-analytics-charts');
  if (!container || !stats) return;

  const byInst = stats.byInstitute || { ICS: 0, IBE: 0, ITE: 0 };
  const total = Math.max(stats.total || 0, 1);
  const instMeta = [
    { code: 'ICS', label: 'Institute of Computing Studies', count: byInst.ICS || 0, color: '#2563EB' },
    { code: 'IBE', label: 'Institute of Business & Entrepreneurship', count: byInst.IBE || 0, color: '#0EA5E9' },
    { code: 'ITE', label: 'Institute of Teachers Education', count: byInst.ITE || 0, color: '#8B5CF6' }
  ];
  const maxInst = Math.max(...instMeta.map((m) => m.count), 1);

  const pendingVal = stats.pending || 0;
  const invVal = stats.investigation || 0;
  const resVal = stats.resolved || 0;
  const otherVal = Math.max(0, (stats.total || 0) - pendingVal - invVal - resVal);

  // SVG Donut math (radius = 40, circumference ~ 251.33)
  const C = 251.33;
  const segments = [
    { label: 'Pending Hearing', value: pendingVal, color: '#F59E0B' },
    { label: 'Under Investigation', value: invVal, color: '#3B82F6' },
    { label: 'Resolved / Closed', value: resVal, color: '#10B981' },
    { label: 'Other / Dismissed', value: otherVal, color: '#94A3B8' }
  ];
  let cumulativeOffset = 0;
  const arcsHtml = (stats.total || 0) === 0
    ? `<circle cx="50" cy="50" r="40" fill="none" stroke="#E2E8F0" stroke-width="14" />`
    : segments.filter(s => s.value > 0).map((seg) => {
      const dashLen = (seg.value / total) * C;
      const arc = `<circle cx="50" cy="50" r="40" fill="none" stroke="${seg.color}" stroke-width="14" stroke-dasharray="${dashLen.toFixed(2)} ${(C - dashLen).toFixed(2)}" stroke-dashoffset="${(-cumulativeOffset).toFixed(2)}" transform="rotate(-90 50 50)" />`;
      cumulativeOffset += dashLen;
      return arc;
    }).join('');

  container.innerHTML = `
    <div class="admin-analytics-card shadow-sm">
      <div class="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div class="min-w-0 flex-1">
          <h3 class="text-sm sm:text-base font-bold text-[#0F172A] dark:text-white leading-snug">Cases by Academic Institute</h3>
          <p class="text-xs text-[#64748B] dark:text-slate-400 mt-0.5 leading-relaxed">Distribution across CDM institutes (ICS, IBE, ITE)</p>
        </div>
        <span class="px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 text-[11px] font-bold whitespace-nowrap shrink-0">RA 10627 Flags: ${stats.ra10627Count || 0}</span>
      </div>
      <div class="space-y-3.5 w-full">
        ${instMeta.map((m) => {
    const widthPct = Math.round((m.count / maxInst) * 100);
    const sharePct = stats.total > 0 ? Math.round((m.count / stats.total) * 100) : 0;
    return `
            <div class="w-full">
              <div class="flex items-center justify-between gap-3 text-xs mb-1.5">
                <span class="font-semibold text-[#0F172A] dark:text-slate-200"><span class="font-mono font-bold">${m.code}</span> · ${escapeHtml(m.label)}</span>
                <span class="font-mono font-bold text-[#0F172A] dark:text-white whitespace-nowrap shrink-0">${m.count} <span class="text-[#64748B] font-normal">(${sharePct}%)</span></span>
              </div>
              <div class="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div class="h-full rounded-full transition-all duration-300" style="width: ${Math.max(widthPct, m.count > 0 ? 6 : 0)}%; background-color: ${m.color};"></div>
              </div>
            </div>
          `;
  }).join('')}
      </div>
    </div>

    <div class="admin-analytics-card shadow-sm">
      <div class="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div class="min-w-0 flex-1">
          <h3 class="text-sm sm:text-base font-bold text-[#0F172A] dark:text-white leading-snug">Disposition &amp; Resolution Breakdown</h3>
          <p class="text-xs text-[#64748B] dark:text-slate-400 mt-0.5 leading-relaxed">Active case statuses &amp; CGCC guidance endorsements</p>
        </div>
        <span class="px-2.5 py-1 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 text-[11px] font-bold whitespace-nowrap shrink-0">CGCC Referrals: ${stats.guidance || 0}</span>
      </div>
      <div class="flex flex-wrap items-center gap-6 w-full">
        <div class="relative w-28 h-28 shrink-0">
          <svg viewBox="0 0 100 100" class="w-full h-full">
            ${arcsHtml}
          </svg>
          <div class="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <span class="text-lg font-extrabold text-[#0F172A] dark:text-white leading-none">${stats.total || 0}</span>
            <span class="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold mt-0.5">Total</span>
          </div>
        </div>
        <div class="flex-1 min-w-[180px] space-y-2.5">
          ${segments.map((s) => `
            <div class="flex items-center justify-between gap-3 text-xs">
              <div class="flex items-center gap-2">
                <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background-color: ${s.color};"></span>
                <span class="text-[#334155] dark:text-slate-300 font-medium">${s.label}</span>
              </div>
              <span class="font-mono font-bold text-[#0F172A] dark:text-white">${s.value}</span>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}
window.renderAdminAnalyticsCharts = renderAdminAnalyticsCharts;

function exportCasesRegistryCSV() {
  const query = (document.getElementById('input-search')?.value || '').trim().toLowerCase();
  const selectedInst = document.getElementById('filter-institute')?.value || 'ALL';
  const selectedStat = document.getElementById('filter-status')?.value || 'ALL';

  const rows = store.getAll().filter((item) => {
    const matchInst = selectedInst === 'ALL' || item.institute === selectedInst;
    const matchStat = selectedStat === 'ALL' || item.status === selectedStat;
    const matchQuery =
      !query ||
      (item.id || '').toLowerCase().includes(query) ||
      (item.studentName || '').toLowerCase().includes(query) ||
      (item.studentNumber || '').toLowerCase().includes(query) ||
      (item.classification || '').toLowerCase().includes(query);
    return matchInst && matchStat && matchQuery;
  });

  if (!rows.length) {
    if (typeof showSafeTrackToast === 'function') {
      showSafeTrackToast('Nothing to Export', 'No disciplinary cases match the current filters.', 'warning', 3500);
    }
    return;
  }

  const csvEscape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = [
    'Docket ID',
    'Student Number',
    'Student Name',
    'Institute',
    'Classification',
    'Location',
    'Incident Date',
    'Status',
    'Guidance Endorsed',
    'Sanction / Notes'
  ];

  const lines = [headers.map(csvEscape).join(',')];
  rows.forEach((c) => {
    const isAnon = c.isAnonymousToPublic && !revealedDockets.has(c.id);
    const displayId = isAnon ? (c.maskedAlias || 'Confidential') : c.studentNumber;
    const displayName = isAnon ? (c.maskedAlias || 'Anonymous Montalbano') : c.studentName;
    lines.push([
      c.id,
      displayId,
      displayName,
      c.institute || 'ICS',
      c.classification || '',
      c.location || '',
      c.date || '',
      c.status || '',
      c.guidanceEndorsed ? 'Yes' : 'No',
      c.sanctionNotes || ''
    ].map(csvEscape).join(','));
  });

  const csvContent = lines.join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `SafeTrack_Cases_Registry_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  if (typeof logAuditAction === 'function') {
    const sess = getActiveSession();
    logAuditAction('Case Registry CSV Exported', sess?.studentName || 'OSAS Admin', 'Administrator', 'CASES-CSV', `Exported ${rows.length} disciplinary case record(s) to CSV.`);
  }
  if (typeof showSafeTrackToast === 'function') {
    showSafeTrackToast('CSV Export Complete', `Downloaded ${rows.length} case record(s).`, 'success', 3500);
  }
}
window.exportCasesRegistryCSV = exportCasesRegistryCSV;

// ========================================================
// RENDER STUDENT SUBMITTED TICKETS
// ========================================================
function renderStudentTickets() {
  const listBody = document.getElementById('student-tickets-table-body');
  const emptyNotice = document.getElementById('student-tickets-empty');
  if (!listBody) return;

  const myReports = store.getMyReports();
  if (myReports.length === 0) {
    listBody.innerHTML = '';
    emptyNotice?.classList.remove('hidden');
    return;
  }

  emptyNotice?.classList.add('hidden');
  listBody.innerHTML = myReports
    .map((item) => {
      const guidancePill = item.guidanceEndorsed
        ? `<span class="whitespace-nowrap inline-flex items-center justify-center px-3 py-1 rounded-full text-[11px] font-semibold bg-[#EEF2FF] text-[#3730A3] border border-[#C7D2FE] shrink-0">Guidance Referral</span>`
        : `<span class="text-[#64748B] text-xs">Standard</span>`;

      return `
        <tr class="st-ticket-row hover:bg-[#F6F9FC] transition border-b border-[#E3E8EE]">
          <td data-label="Docket #" class="p-4 text-xs font-bold font-mono text-[#533AFD] whitespace-nowrap">${escapeHtml(item.id)}</td>
          <td data-label="Classification" class="p-4">
            <div class="font-bold text-xs text-[#0A2540]">${escapeHtml(item.classification)}</div>
            <div class="text-[11px] text-[#64748B] mt-0.5">${escapeHtml(item.date)} • ${escapeHtml(item.location)}</div>
          </td>
          <td data-label="Involved Student" class="p-4">
            <div class="text-xs font-semibold text-[#0A2540]">${escapeHtml(item.studentName)}</div>
            <div class="text-[11px] text-[#64748B] font-mono mt-0.5">${escapeHtml(item.studentNumber)} (${escapeHtml(item.institute)})</div>
          </td>
          <td data-label="Referral" class="p-4 text-center whitespace-nowrap">
            ${guidancePill}
          </td>
          <td data-label="Live Status" class="p-4 text-center whitespace-nowrap">
            ${getStatusBadge(item.status)}
          </td>
          <td data-label="Resolution Notes" class="p-4 text-xs text-[#334155] leading-relaxed">
            <div>${escapeHtml(item.sanctionNotes || 'Pending initial review by Prefect of Discipline.')}</div>
            ${Array.isArray(item.attachments) && item.attachments.length > 0 ? `
              <div class="mt-2 flex flex-wrap gap-1.5">
                ${item.attachments.map((att) => {
        const rawUrl = att.url || '';
        const href = rawUrl.startsWith('http') || rawUrl.startsWith('data:') ? rawUrl : `${SAFETRACK_ASSET_ORIGIN}${rawUrl}`;
        return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-semibold hover:bg-blue-100 transition"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="shrink-0"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg><span>${escapeHtml(att.originalName || att.original_name || att.filename || 'Evidence')}</span></a>`;
      }).join('')}
              </div>
            ` : ''}
          </td>
        </tr>
      `;
    })
    .join('');
}

// ========================================================
// RENDER ADMIN DISCIPLINARY CASE REGISTRY TABLE
// ========================================================
function renderRegistryTable() {
  const inputSearch = document.getElementById('input-search');
  const selectInstitute = document.getElementById('filter-institute');
  const selectStatus = document.getElementById('filter-status');
  const tableBody = document.getElementById('registry-table-body');
  const emptyState = document.getElementById('registry-empty-state');
  const countIndicator = document.getElementById('filter-count');

  if (!tableBody) return;

  const query = (inputSearch?.value || '').trim().toLowerCase();
  const selectedInst = selectInstitute?.value || 'ALL';
  const selectedStat = selectStatus?.value || 'ALL';

  const allCases = store.getAll();
  const filtered = allCases.filter((item) => {
    const matchInst = selectedInst === 'ALL' || item.institute === selectedInst;
    const matchStat = selectedStat === 'ALL' || item.status === selectedStat;
    const matchQuery =
      !query ||
      item.id.toLowerCase().includes(query) ||
      item.studentName.toLowerCase().includes(query) ||
      item.studentNumber.toLowerCase().includes(query) ||
      item.classification.toLowerCase().includes(query) ||
      item.location.toLowerCase().includes(query) ||
      (item.actualStudentName && item.actualStudentName.toLowerCase().includes(query)) ||
      (item.actualStudentNumber && item.actualStudentNumber.toLowerCase().includes(query));

    return matchInst && matchStat && matchQuery;
  });

  if (countIndicator) {
    countIndicator.textContent = `${filtered.length} of ${allCases.length} records`;
  }

  if (filtered.length === 0) {
    tableBody.innerHTML = '';
    emptyState?.classList.remove('hidden');
    return;
  }

  emptyState?.classList.add('hidden');
  tableBody.innerHTML = filtered
    .map((item) => {
      const docket = item;
      const guidancePill = item.guidanceEndorsed
        ? `<span class="registry-referral-pill guidance-pill whitespace-nowrap inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0">Guidance</span>`
        : `<span class="registry-referral-pill standard-pill whitespace-nowrap inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0">Standard</span>`;

      // Identity Visibility: Sensitive/anonymous records default to [🔒 AES-256 Confidential Record]
      let studentDisplayHtml = '';
      if (item.isAnonymousToPublic || item.isAnonymous) {
        const isRevealed = (typeof revealedDockets !== 'undefined' && revealedDockets.has(item.id));
        studentDisplayHtml = `
          <div class="flex flex-col gap-1 min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="font-bold text-[#0F172A] dark:text-[#F8FAFC] text-xs truncate max-w-[140px]">${escapeHtml(item.maskedAlias || item.studentName || 'Anonymous Montalbano #4812')}</span>
              <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-[#CBD5E1] whitespace-nowrap shrink-0">Protected Identity</span>
            </div>
            <div class="mt-0.5">
              ${isRevealed ? `
                <span class="inline-block px-2 py-0.5 rounded text-[11px] font-mono bg-amber-950/40 border border-amber-500/40 text-amber-300 font-semibold tabular-nums whitespace-nowrap">
                  <span class="inline-flex items-center gap-1.5"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg> <span>Unmasked: ${escapeHtml(item.actualStudentName || item.studentName)} (${escapeHtml(item.actualStudentNumber || item.studentNumber)})</span></span>
                </span>
              ` : `
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="prefect-confidential-badge inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold whitespace-nowrap shrink-0">
                    <svg class="confidential-lock-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg> <span>Confidential Record</span>
                  </span>
                  <button type="button" onclick="requestRevealIdentity('${escapeHtml(item.id)}')"
                    class="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline font-semibold cursor-pointer whitespace-nowrap shrink-0">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg> <span>Reveal</span>
                  </button>
                </div>
              `}
            </div>
          </div>
        `;
      } else {
        studentDisplayHtml = `
          <div class="font-bold text-[#0F172A] dark:text-[#F8FAFC] text-xs truncate max-w-[180px]">${escapeHtml(item.studentName)}</div>
          <div class="text-[11px] text-slate-600 dark:text-[#94A3B8] font-mono mt-0.5 tabular-nums whitespace-nowrap">${escapeHtml(item.studentNumber)}</div>
        `;
      }

      return `
        <tr class="hover:bg-slate-50/60 dark:hover:bg-white/[0.03] transition border-b border-slate-100 dark:border-white/5">
          <!-- Col 1: Student / Docket ID -->
          <td class="py-3 px-3 align-middle text-left min-w-[175px]">
            <div class="flex flex-col gap-1 min-w-0">
              <span class="font-mono text-xs font-bold text-blue-600 dark:text-blue-400 tabular-nums whitespace-nowrap">${escapeHtml(item.id)}</span>
              ${studentDisplayHtml}
            </div>
          </td>

          <!-- Col 2: Institute -->
          <td class="w-[78px] py-3 px-2.5 text-center align-middle whitespace-nowrap">
            ${getInstituteBadge(item.institute)}
          </td>

          <!-- Col 3: Incident / Violation -->
          <td class="min-w-[185px] py-3 px-3 align-middle">
            <div class="font-semibold text-xs text-slate-900 dark:text-[#F8FAFC] leading-snug">${escapeHtml(item.classification)}</div>
            <div class="text-xs text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums font-sans">${escapeHtml(item.date)} • ${escapeHtml(item.location)}</div>
          </td>

          <!-- Col 4: Classification -->
          <td class="w-[96px] py-3 px-2.5 text-center align-middle whitespace-nowrap">
            ${guidancePill}
          </td>

          <!-- Col 5: Status -->
          <td class="w-[125px] py-3 px-2.5 text-center align-middle whitespace-nowrap">
            ${getStatusBadge(item.status)}
          </td>

          <!-- Col 6: Actions -->
          <td class="py-3 px-3 text-right align-middle whitespace-nowrap w-[155px] min-w-[155px]">
            <div class="inline-flex items-center rounded-xl border border-slate-200/80 dark:border-slate-700/60 bg-slate-50 dark:bg-white/5 p-0.5 relative group">
              <!-- Primary Action: Inspect -->
              <button 
                type="button" 
                onclick="openInspectorModal('${escapeHtml(item.id)}')" 
                class="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white transition rounded-l-xl cursor-pointer">
                Inspect
              </button>

              <!-- Dropdown Trigger: Options ▾ -->
              <button 
                type="button" 
                onclick="toggleCaseActionMenu(event, '${escapeHtml(item.id)}')" 
                class="action-menu-btn px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white transition rounded-r-xl flex items-center gap-1 cursor-pointer">
                <span>Options</span>
                <svg class="size-3 text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white transition" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7"/>
                </svg>
              </button>

              <!-- Floating Dropdown Menu -->
              <div 
                id="dropdown-menu-${escapeHtml(item.id)}" 
                class="case-dropdown-menu hidden absolute right-0 top-full mt-1.5 w-52 bg-white dark:bg-[#0c1425] border border-slate-200 dark:border-[#1e293b] rounded-xl shadow-xl py-1.5 z-50 text-left font-sans text-slate-900 dark:text-white">
                
                <div class="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-[#16233b] mb-1">
                  Update Docket Status
                </div>

                <button 
                  type="button" 
                  onclick="updateDocketStatus('${escapeHtml(item.id)}', 'Resolved')" 
                  class="w-full px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center gap-2 transition text-left cursor-pointer">
                  <span class="size-2 rounded-full bg-emerald-500 shrink-0"></span>
                  Mark as Resolved
                </button>

                <button 
                  type="button" 
                  onclick="updateDocketStatus('${escapeHtml(item.id)}', 'Pending Hearing')" 
                  class="w-full px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-amber-600 dark:hover:text-amber-400 flex items-center gap-2 transition text-left cursor-pointer">
                  <span class="size-2 rounded-full bg-amber-500 shrink-0"></span>
                  Pending Hearing
                </button>

                <button 
                  type="button" 
                  onclick="updateDocketStatus('${escapeHtml(item.id)}', 'Under Investigation')" 
                  class="w-full px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-blue-600 dark:hover:text-blue-400 flex items-center gap-2 transition text-left cursor-pointer">
                  <span class="size-2 rounded-full bg-blue-500 shrink-0"></span>
                  Under Investigation
                </button>

                <div class="border-t border-slate-100 dark:border-[#16233b] my-1"></div>

                <div class="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Actions
                </div>

                <button 
                  type="button" 
                  onclick="openInspectorModal('${escapeHtml(item.id)}')" 
                  class="w-full px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition text-left cursor-pointer">
                  <svg class="size-3.5 text-slate-400 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path stroke-linecap="round" stroke-linejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                  </svg>
                  Inspect Case Dossier
                </button>

                <button 
                  type="button" 
                  onclick="toggleDocketReferral('${escapeHtml(item.id)}')" 
                  class="w-full px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition text-left cursor-pointer">
                  <svg class="size-3.5 text-slate-400 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"/>
                  </svg>
                  Toggle CGCC Guidance
                </button>

                <button 
                  type="button" 
                  onclick="openDirectConsultation('${escapeHtml(item.id)}')" 
                  class="w-full px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white flex items-center gap-2 transition text-left cursor-pointer">
                  <svg class="size-3.5 text-slate-400 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/>
                  </svg>
                  Open Consultation DM
                </button>
              </div>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

// ========================================================
// CASE REGISTRY ACTIONS & DROPDOWN MENU CONTROLLER
// ========================================================
function toggleCaseActionMenu(event, docketId) {
  if (event) {
    event.stopPropagation();
    event.preventDefault();
  }
  const targetMenu = document.getElementById(`dropdown-menu-${docketId}`);
  if (!targetMenu) return;

  const isCurrentlyOpen = !targetMenu.classList.contains('hidden');
  closeAllCaseActionMenus();

  if (!isCurrentlyOpen) {
    targetMenu.classList.remove('hidden');
  }
}

function closeAllCaseActionMenus() {
  document.querySelectorAll('.case-dropdown-menu').forEach((menu) => {
    menu.classList.add('hidden');
  });
}

function updateDocketStatus(docketId, newStatus) {
  closeAllCaseActionMenus();
  let normalized = newStatus;
  if (newStatus === 'Pending Hearing') normalized = 'Pending';
  if (newStatus === 'Under Investigation') normalized = 'Investigation';

  store.updateStatus(docketId, normalized);
  renderRegistryTable();
  renderAdminKPIs();
}

function toggleDocketReferral(docketId) {
  closeAllCaseActionMenus();
  const item = store.getById(docketId);
  if (!item) return;

  item.guidanceEndorsed = !item.guidanceEndorsed;
  store.saveCases(store.cases);
  renderRegistryTable();
  renderAdminKPIs();
}

function openDirectConsultation(docketId) {
  closeAllCaseActionMenus();
  let threads = store.getMessages();
  let thread = threads.find((t) => t.docket === docketId || t.threadId === docketId);

  if (!thread) {
    const docketItem = store.getById(docketId);
    if (docketItem) {
      const pName = docketItem.isAnonymousToPublic
        ? `${docketItem.maskedAlias || 'Anonymous'} (${docketItem.actualStudentName || docketItem.studentName})`
        : docketItem.studentName;
      thread = {
        threadId: docketId,
        title: `${docketItem.classification} Consultation`,
        docket: docketId,
        classification: docketItem.classification,
        institute: docketItem.institute,
        status: 'Open / Active',
        participant: pName,
        studentNumber: docketItem.studentNumber || 'Student',
        studentName: docketItem.studentName,
        actualStudentName: docketItem.actualStudentName || docketItem.studentName,
        isAnonymous: !!docketItem.isAnonymousToPublic,
        isAnonymousToPublic: !!docketItem.isAnonymousToPublic,
        maskedAlias: docketItem.maskedAlias,
        referral: docketItem.guidanceEndorsed ? 'CGCC Guidance Endorsed' : 'Direct OSAS Disciplinary Desk',
        sanctions: docketItem.sanctions || 'Under active administrative review.',
        unreadCount: 0,
        lastUpdate: 'Just now',
        messages: [
          {
            id: 'msg-' + Date.now(),
            sender: 'osa',
            senderName: 'Office of Student Affairs (Prefect Desk)',
            role: 'OSAS Officer',
            type: 'text',
            text: `Initiated direct administrative consultation regarding Docket #${docketId} (${docketItem.classification}).`,
            timestamp: new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
            date: 'Today',
            status: 'delivered'
          }
        ]
      };
      store.createThread(thread);
    }
  }

  if (thread) {
    activeThreadId = thread.threadId;
  }
  switchAdminTab('messages');
}

function openInspectModal(docketId) {
  closeAllCaseActionMenus();
  openInspectorModal(docketId);
}

// Global exposure
window.toggleCaseActionMenu = toggleCaseActionMenu;
window.closeAllCaseActionMenus = closeAllCaseActionMenus;
window.updateDocketStatus = updateDocketStatus;
window.toggleDocketReferral = toggleDocketReferral;
window.openDirectConsultation = openDirectConsultation;
window.openInspectModal = openInspectModal;

// ========================================================
// ADMIN CASE INSPECTOR MODAL
// ========================================================
function openInspectorModal(id, updateHistory = true) {
  if (!isAdminSession(getActiveSession())) {
    if (typeof showSafeTrackToast === 'function') {
      showSafeTrackToast('Access Restricted', 'Case inspection is restricted to OSAS Administrators.', 'warning');
    }
    return;
  }
  const modalInspector = document.getElementById('modal-case-viewer');
  const modalDetails = document.getElementById('modal-case-details');
  if (!modalInspector || !modalDetails) return;

  const item = store.getById(id);
  if (!item) return;

  sessionStorage.setItem(STORAGE_KEY_ACTIVE_DOCKET, id);
  if (typeof logAuditAction === 'function') {
    logAuditAction(
      'Record Viewed',
      'Prefect Desk (Admin)',
      'Administrator',
      item.id,
      `Inspected case dossier and evidentiary logs for docket #${item.id}`
    );
  }
  if (updateHistory && isDashboardRoute()) {
    const curTab = sessionStorage.getItem(STORAGE_KEY_ACTIVE_TAB) || 'registry';
    const targetUrl = buildDashboardUrl(curTab, id);
    const curFull = window.location.hash || (window.location.pathname + window.location.search);
    if (curFull !== targetUrl) {
      window.history.replaceState({ tab: curTab, docket: id }, '', targetUrl);
    }
  }

  const isGuaranteedEndorsed = Boolean(item.guidanceEndorsed);

  modalDetails.innerHTML = `
    <!-- Modal Fixed Header -->
    <div class="px-6 py-4.5 border-b border-[#16233b] flex items-center justify-between bg-[#070d1a] shrink-0">
      <div class="flex items-center gap-2.5">
        <h3 class="text-base font-extrabold text-white tracking-tight">Case Inspection &amp; Disposition</h3>
        <span class="px-2.5 py-0.5 rounded-md bg-[#0c1425] border border-[#1e293b] font-mono text-xs font-bold text-blue-400">${escapeHtml(item.id)}</span>
      </div>
      <button 
        type="button" 
        id="btn-close-modal"
        onclick="closeInspector()" 
        class="p-1.5 rounded-xl text-slate-400 hover:text-white bg-[#0c1425] hover:bg-[#16233b] border border-[#1e293b] transition cursor-pointer"
        title="Close modal"
        aria-label="Close modal">
        <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/>
        </svg>
      </button>
    </div>

    <!-- Modal Scrollable Body -->
    <div class="flex-1 overflow-y-auto p-6 space-y-4 bg-[#0c1425]">
      <div id="inspector-ra10627-banner" class="hidden"></div>
      <!-- Card 1: Involved Student & Offense Metadata -->
      <div class="p-5 rounded-2xl border border-[#1e293b] bg-[#070d1a] grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div class="space-y-1">
          <span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">INVOLVED STUDENT</span>
          ${item.isAnonymous && !(typeof revealedDockets !== 'undefined' && revealedDockets.has(item.id)) ? `
            <div class="text-sm font-bold text-slate-300">${escapeHtml(item.maskedAlias || 'Anonymous Montalbano #4812')}</div>
            <div class="text-xs text-slate-400 font-mono">Protected Identity • ${escapeHtml(item.institute)}</div>
            <div class="mt-1 flex items-center gap-2 flex-wrap">
              <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10.5px] font-mono font-bold bg-purple-100 dark:bg-purple-900/50 border border-purple-300 dark:border-purple-400/60 text-purple-900 dark:text-purple-200"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="shrink-0 text-purple-700 dark:text-purple-300"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg> <span>AES-256 Confidential Record</span></span>
              <button type="button" onclick="requestRevealIdentity('${escapeHtml(item.id)}')" class="inline-flex items-center gap-1 text-[10px] text-blue-400 hover:text-blue-300 font-semibold underline cursor-pointer"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg> <span>Reveal Confidential Identity</span></button>
            </div>
          ` : `
            <div class="text-sm font-bold text-white">${escapeHtml(item.actualStudentName || item.studentName)}</div>
            <div class="text-xs text-slate-400 font-mono">${escapeHtml(item.actualStudentNumber || item.studentNumber)} • ${escapeHtml(item.institute)}</div>
            ${item.isAnonymous ? `<div class="text-[10px] text-amber-400 font-semibold mt-1 inline-flex items-center gap-1"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg> <span>Unmasked: Confidential filing under masked alias "${escapeHtml(item.maskedAlias)}"</span></div>` : ''}
          `}
        </div>
        <div class="space-y-1">
          <span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">OFFENSE / PARAMETERS</span>
          <div class="text-sm font-bold text-white flex items-center gap-2 flex-wrap">
            <span>${escapeHtml(item.classification)}</span>
            <span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#635BFF]/20 text-[#a5b4fc] border border-[#635BFF]/30">Handbook Policy Ref</span>
          </div>
          <div class="text-xs text-slate-400">${escapeHtml(item.date)} • ${escapeHtml(item.location)}</div>
          <div class="text-xs text-slate-400">Complainant: <span class="font-medium text-slate-300">${item.isAnonymous ? 'Confidential Protected Filing' : escapeHtml(item.complainant)}</span></div>
        </div>
      </div>

      <!-- Card 2: Official Incident Narrative -->
      <div class="p-5 rounded-2xl border border-[#1e293b] bg-[#070d1a] space-y-2 official-narrative-container">
        <label for="modal-narrative" class="block text-[11px] font-bold tracking-wider text-slate-400 uppercase">OFFICIAL INCIDENT NARRATIVE</label>
        <textarea 
          id="modal-narrative" 
          rows="3" 
          class="w-full p-3.5 text-xs text-white bg-[#0c1425] border border-[#1e293b] rounded-xl focus:border-[#635BFF] focus:ring-2 focus:ring-[#635BFF]/20 focus:outline-none transition leading-relaxed resize-y placeholder:text-slate-500 official-narrative-box" 
          style="pointer-events: auto !important; min-height: 80px !important;"
          placeholder="Detailed narrative of what transpired, persons involved, and safety concerns...">${escapeHtml(item.narrative || item.description || item.details || item.notes || 'No incident narrative recorded.')}</textarea>
      </div>

      <!-- Card 3: Guidance & Counseling Endorsement -->
      <div class="p-4 rounded-2xl border border-[#1e293b] bg-[#070d1a] flex items-center justify-between gap-4">
        <div class="space-y-0.5">
          <span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase">GUIDANCE ENDORSEMENT</span>
          <p class="text-xs text-slate-400 leading-relaxed">${isGuaranteedEndorsed
      ? 'Endorsed to the College Guidance & Counseling Center (CGCC) for restorative behavioral counseling and psycho-social mediation.'
      : 'Direct administrative discipline case without immediate guidance counseling requirement.'
    }</p>
        </div>
        <div class="shrink-0">
          ${isGuaranteedEndorsed
      ? `<span class="bg-[#635BFF]/15 text-[#a5b4fc] border border-[#635BFF]/30 px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap">Active CGCC Referral</span>`
      : `<span class="text-xs text-slate-500 font-normal whitespace-nowrap">Not Referred</span>`
    }
        </div>
      </div>

      <!-- Card 4: Sanctions & Administrative Disciplinary Notes -->
      <div class="p-5 rounded-2xl border border-[#1e293b] bg-[#070d1a] space-y-3">
        <div>
          <label for="modal-notes" class="block text-[11px] font-bold tracking-wider text-slate-400 uppercase mb-1.5">SANCTIONS / ADMINISTRATIVE DISCIPLINARY NOTES</label>
          <textarea 
            id="modal-notes" 
            rows="3" 
            class="w-full p-3.5 text-xs text-white bg-[#0c1425] border border-[#1e293b] rounded-xl focus:border-[#635BFF] focus:ring-2 focus:ring-[#635BFF]/20 focus:outline-none transition leading-relaxed resize-y placeholder:text-slate-500" 
            placeholder="Record sanctions, hearing outcomes, community service, or administrative remarks...">${escapeHtml(item.sanctionNotes || '')}</textarea>
        </div>

        <!-- Community Service & Behavioral Sanction Fulfillment Ledger -->
        <div class="pt-3 border-t border-[#16233b] space-y-2.5" id="inspector-sanctions-card">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-[11px] font-bold tracking-wider text-amber-300 uppercase">COMMUNITY SERVICE &amp; SANCTION LEDGER (${(item.sanctions || []).length})</span>
            <button type="button" onclick="toggleAssignSanctionForm()" class="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-[11px] font-semibold cursor-pointer transition">+ Assign Sanction</button>
          </div>
          <div id="assign-sanction-form" class="hidden p-3 rounded-xl bg-[#0c1425] border border-[#1e293b] grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input type="text" id="new-sanction-type" value="Community Service" placeholder="Sanction type" class="px-2.5 py-1.5 rounded-lg bg-[#070d1a] border border-[#1e293b] text-xs text-white">
            <input type="number" id="new-sanction-hours" value="10" min="0" step="0.5" placeholder="Required hours" class="px-2.5 py-1.5 rounded-lg bg-[#070d1a] border border-[#1e293b] text-xs text-white">
            <button type="button" onclick="handleAssignCaseSanction('${escapeHtml(item.id)}')" class="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer">Save Sanction</button>
          </div>
          ${(Array.isArray(item.sanctions) && item.sanctions.length > 0) ? `
            <div class="space-y-2">
              ${item.sanctions.map((s) => {
      const reqH = Number(s.requiredHours ?? s.required_hours ?? 0);
      const renH = Number(s.renderedHours ?? s.rendered_hours ?? 0);
      const pct = reqH > 0 ? Math.min(100, Math.round((renH / reqH) * 100)) : 100;
      const sStatus = s.status || 'Pending';
      return `
                  <div class="p-3 rounded-xl bg-[#0c1425] border border-[#1e293b] space-y-1.5">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <span class="text-xs font-bold text-white">${escapeHtml(s.sanctionType || s.sanction_type || 'Community Service')}</span>
                      <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${sStatus === 'Completed' ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'}">${escapeHtml(sStatus)}</span>
                    </div>
                    ${reqH > 0 ? `
                      <div class="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                        <span>Hours Rendered: <strong class="text-white">${renH}</strong> / ${reqH} hrs (${pct}%)</span>
                        ${sStatus !== 'Completed' ? `<button type="button" onclick="handleLogSanctionHours('${escapeHtml(item.id)}')" class="px-2 py-0.5 rounded bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/30 text-emerald-300 font-sans font-semibold cursor-pointer">+ Log Hours</button>` : ''}
                      </div>
                      <div class="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden"><div class="h-full bg-emerald-500 rounded-full" style="width:${pct}%"></div></div>
                    ` : ''}
                  </div>
                `;
    }).join('')}
            </div>
          ` : `<p class="text-[11px] text-slate-400 italic">No formal community service or structured sanctions assigned yet.</p>`}
        </div>
      </div>

      <!-- Card 5: Evidentiary Attachments & Photos -->
      <div class="p-5 rounded-2xl border border-[#1e293b] bg-[#070d1a] space-y-3" id="inspector-attachments-card">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-[11px] font-bold tracking-wider text-slate-400 uppercase" id="inspector-attachments-title">EVIDENTIARY ATTACHMENTS &amp; PHOTOS (${(item.attachments || []).length})</span>
          <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-blue-300 text-xs font-semibold cursor-pointer transition">
            <span>+ Attach Evidence (IMG / PDF)</span>
            <input type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf" class="hidden st-hidden-file-input" style="display: none !important;" onchange="handleInspectorEvidenceUpload('${escapeHtml(item.id)}', this)">
          </label>
        </div>
        <div id="inspector-attachments-list">
          ${renderInspectorAttachmentsHTML(item.attachments)}
        </div>
      </div>
    </div>

    <!-- Modal Fixed Footer -->
    <div class="px-6 py-4 bg-[#070d1a] border-t border-[#16233b] flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
      <div class="flex items-center gap-3">
        <span class="text-xs font-semibold text-slate-400 whitespace-nowrap">Update Status:</span>
        <select id="modal-status-select" class="h-10 px-3.5 text-xs font-semibold rounded-xl border border-[#1e293b] bg-[#0c1425] text-white focus:outline-none focus:ring-2 focus:ring-[#635BFF]/20 focus:border-[#635BFF] transition cursor-pointer">
          <option value="Pending" ${item.status === 'Pending' || item.status === 'Pending Hearing' ? 'selected' : ''}>Pending Hearing</option>
          <option value="Investigation" ${item.status === 'Investigation' || item.status === 'Under Investigation' ? 'selected' : ''}>Under Investigation</option>
          <option value="Resolved" ${item.status === 'Resolved' ? 'selected' : ''}>Resolved</option>
          <option value="Dismissed" ${item.status === 'Dismissed' ? 'selected' : ''}>Dismissed</option>
        </select>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button 
          type="button" 
          id="btn-delete-case-modal" 
          onclick="handleDeleteCaseDocket('${escapeHtml(item.id)}')"
          class="h-10 px-3.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-semibold transition cursor-pointer whitespace-nowrap">
          Delete Docket
        </button>
        <button 
          type="button" 
          id="btn-modal-verify-clearance" 
          data-student="${escapeHtml(item.actualStudentNumber || item.studentNumber)}"
          class="h-10 px-4 rounded-xl border border-[#1e293b] bg-[#0c1425] hover:bg-[#16233b] text-slate-300 hover:text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap">
          Verify Clearance
        </button>
        <button 
          type="button" 
          id="btn-save-case-modal" 
          data-id="${escapeHtml(item.id)}"
          class="h-10 px-5 rounded-xl bg-[#635BFF] hover:bg-[#533AFD] text-white font-bold text-xs shadow-[0_4px_16px_rgba(99,91,255,0.35)] transition cursor-pointer whitespace-nowrap">
          Save Changes
        </button>
      </div>
    </div>
  `;

  modalInspector.classList.remove('hidden');
  modalInspector.style.setProperty('display', 'flex', 'important');
  modalInspector.style.zIndex = '9999';

  // Backdrop click closes inspector
  modalInspector.onclick = (e) => {
    if (e.target === modalInspector) closeInspector();
  };

  // Re-bind close button and modal actions
  document.getElementById('btn-close-modal')?.addEventListener('click', () => closeInspector());

  document.getElementById('btn-save-case-modal')?.addEventListener('click', () => {
    const updatedStatus = document.getElementById('modal-status-select')?.value || item.status;
    const updatedNotes = document.getElementById('modal-notes')?.value || '';
    const updatedNarrative = document.getElementById('modal-narrative')
      ? document.getElementById('modal-narrative').value.trim()
      : (item.narrative || item.description || item.details || item.notes || '');

    store.updateCase({
      id: item.id,
      status: updatedStatus,
      sanctionNotes: updatedNotes,
      narrative: updatedNarrative,
      description: updatedNarrative,
      details: updatedNarrative
    });

    closeInspector(true);
    renderRegistryTable();
    renderAdminKPIs();
    if (typeof renderStudentTickets === 'function') renderStudentTickets();
    if (typeof showSafeTrackToast === 'function') {
      showSafeTrackToast('Changes Saved', `Docket #${item.id} updated cleanly.`, 'success', 3500);
    }
  });

  document.getElementById('btn-modal-verify-clearance')?.addEventListener('click', () => {
    const studentToVerify = item.actualStudentNumber || item.studentNumber || '';
    closeInspector(false);
    switchAdminTab('clearance');
    const clearanceInput = document.getElementById('input-verify-id');
    if (clearanceInput) {
      clearanceInput.value = studentToVerify;
    }
    performClearanceVerification(studentToVerify);
    document.getElementById('clearance-result')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  // Hydrate attachments asynchronously from backend if local cache has none or stale metadata
  if (window.SafeTrackAPI && typeof SafeTrackAPI.fetchCaseAttachments === 'function') {
    SafeTrackAPI.fetchCaseAttachments(item.id).then((remoteAtts) => {
      if (!Array.isArray(remoteAtts) || remoteAtts.length === 0) return;
      const existingAtts = Array.isArray(item.attachments) ? item.attachments : [];
      const mergedMap = new Map();
      existingAtts.forEach((a) => {
        const key = a.id || a.filename || a.originalName || a.url;
        if (key) mergedMap.set(key, a);
      });
      remoteAtts.forEach((ra) => {
        const key = ra.id || ra.filename || ra.originalName || ra.url;
        if (key) mergedMap.set(key, ra);
      });
      const merged = Array.from(mergedMap.values());
      item.attachments = merged;
      store.updateCase({ id: item.id, attachments: merged }, false);
      const listEl = document.getElementById('inspector-attachments-list');
      const titleEl = document.getElementById('inspector-attachments-title');
      if (titleEl) titleEl.textContent = `EVIDENTIARY ATTACHMENTS & PHOTOS (${merged.length})`;
      if (listEl) listEl.innerHTML = renderInspectorAttachmentsHTML(merged);
    }).catch(() => { });
  }

  // Check RA 10627 Repeat-Bullying Pattern asynchronously
  const targetStuNum = item.actualStudentNumber || item.studentNumber;
  if (targetStuNum && !String(targetStuNum).includes('Anonymous') && window.SafeTrackAPI && typeof SafeTrackAPI.fetchBullyingPatterns === 'function') {
    SafeTrackAPI.fetchBullyingPatterns(targetStuNum).then((pattern) => {
      const bannerEl = document.getElementById('inspector-ra10627-banner');
      if (!bannerEl || !pattern) return;
      const isBullyingCase = Boolean(item.isBullying || item.is_bullying || item.ra10627Flag || (item.classification || '').toLowerCase().includes('bullying'));
      if (pattern.repeatPerpetrator || pattern.repeatTarget || isBullyingCase) {
        bannerEl.innerHTML = `
          <div class="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-200 text-xs flex items-start gap-2.5">
            <span class="font-bold text-rose-400 shrink-0">RA 10627 ALERT:</span>
            <div>
              <strong>${escapeHtml(pattern.complianceRecommendation || 'Monitor closely under Republic Act No. 10627 Anti-Bullying Protocol.')}</strong>
              <div class="text-[11px] text-rose-300/80 mt-0.5">Recorded incidents involving student: ${pattern.perpetratorCount || 0} as respondent, ${pattern.targetCount || 0} as target.</div>
            </div>
          </div>
        `;
        bannerEl.classList.remove('hidden');
      }
    }).catch(() => { });
  }
}

function toggleAssignSanctionForm() {
  document.getElementById('assign-sanction-form')?.classList.toggle('hidden');
}
window.toggleAssignSanctionForm = toggleAssignSanctionForm;

async function handleAssignCaseSanction(caseId) {
  const typeVal = (document.getElementById('new-sanction-type')?.value || '').trim() || 'Community Service';
  const hrsVal = parseFloat(document.getElementById('new-sanction-hours')?.value || '0') || 0;
  const item = store.getById(caseId);
  if (!item) return;

  let created = { id: 'SANC-' + Date.now(), sanctionType: typeVal, requiredHours: hrsVal, renderedHours: 0, status: 'Pending' };
  if (window.SafeTrackAPI && typeof SafeTrackAPI.assignCaseSanction === 'function') {
    const remote = await SafeTrackAPI.assignCaseSanction(caseId, { sanctionType: typeVal, requiredHours: hrsVal });
    if (remote) created = remote;
  }
  const sanctions = Array.isArray(item.sanctions) ? [...item.sanctions, created] : [created];
  store.updateCase({ id: caseId, sanctions }, false);
  showSafeTrackToast('Sanction Assigned', `${typeVal} (${hrsVal} hrs) added to ${caseId}.`, 'success');
  openInspectorModal(caseId, false);
}
window.handleAssignCaseSanction = handleAssignCaseSanction;

async function handleLogSanctionHours(caseId) {
  const hrsStr = prompt('Enter community service hours rendered in this session:', '2');
  if (!hrsStr) return;
  const hrs = parseFloat(hrsStr);
  if (isNaN(hrs) || hrs <= 0) {
    showSafeTrackToast('Invalid Hours', 'Please enter a positive number of hours.', 'warning');
    return;
  }
  const supervisor = prompt('Signing Supervisor Name:', 'Prefect of Discipline') || 'Prefect of Discipline';
  const item = store.getById(caseId);
  if (!item) return;

  if (window.SafeTrackAPI && typeof SafeTrackAPI.logCaseSanctionHours === 'function') {
    const remoteRes = await SafeTrackAPI.logCaseSanctionHours(caseId, { hoursRendered: hrs, supervisor });
    if (remoteRes && Array.isArray(remoteRes.sanctions)) {
      store.updateCase({ id: caseId, sanctions: remoteRes.sanctions }, false);
      showSafeTrackToast('Hours Logged', `${hrs} service hour(s) verified by ${supervisor}.`, 'success');
      openInspectorModal(caseId, false);
      return;
    }
  }

  const sanctions = Array.isArray(item.sanctions) ? [...item.sanctions] : [];
  const active = sanctions.find((s) => (s.status || 'Pending') !== 'Completed') || sanctions[0];
  if (active) {
    const nextRen = Number(active.renderedHours ?? active.rendered_hours ?? 0) + hrs;
    const req = Number(active.requiredHours ?? active.required_hours ?? 0);
    active.renderedHours = nextRen;
    active.rendered_hours = nextRen;
    active.status = req > 0 && nextRen >= req ? 'Completed' : 'In Progress';
    store.updateCase({ id: caseId, sanctions }, false);
  }
  openInspectorModal(caseId, false);
}
window.handleLogSanctionHours = handleLogSanctionHours;

function handleDeleteCaseDocket(caseId) {
  openSafeTrackConfirmModal({
    title: 'Delete & Expunge Docket',
    message: `Permanently delete and expunge docket #${caseId}? This action cannot be undone.`,
    confirmLabel: 'Delete Docket',
    tone: 'danger',
    onConfirm: async () => {
      if (window.SafeTrackAPI && typeof SafeTrackAPI.deleteCaseDocket === 'function') {
        const res = await SafeTrackAPI.deleteCaseDocket(caseId);
        if (res.status === 401 || res.status === 403) {
          showSafeTrackToast('Authorization Required', res.data?.detail || 'Please sign in as an Administrator to delete dockets.', 'error');
          return;
        }
      }
      store.cases = store.cases.filter((c) => c.id !== caseId);
      store.saveCases(store.cases);
      closeInspector();
      renderRegistryTable();
      renderAdminKPIs();
      showSafeTrackToast('Docket Deleted', `Case ${caseId} removed from registry.`, 'info');
    }
  });
}
window.handleDeleteCaseDocket = handleDeleteCaseDocket;

function compressImageFileToDataUrl(file, maxDim = 1280, quality = 0.78) {
  return new Promise((resolve, reject) => {
    if (!file || !String(file.type || '').startsWith('image/')) {
      reject(new Error('Not an image file'));
      return;
    }
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        let width = img.naturalWidth || img.width || 1;
        let height = img.naturalHeight || img.height || 1;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const outType = file.type === 'image/png' ? 'image/jpeg' : (file.type === 'image/webp' ? 'image/webp' : 'image/jpeg');
        const dataUrl = canvas.toDataURL(outType, quality);
        resolve({ dataUrl, mimeType: outType });
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objUrl);
      reject(err);
    };
    img.src = objUrl;
  });
}

async function prepareCompressedFileForUpload(file, maxDim = 1280, quality = 0.78) {
  if (!file) return { file: null, dataUrl: null };
  const isImage = String(file.type || '').startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name || '');
  if (!isImage) {
    return { file, dataUrl: null };
  }
  try {
    const { dataUrl, mimeType } = await compressImageFileToDataUrl(file, maxDim, quality);
    const arr = dataUrl.split(',');
    const bstr = atob(arr[1] || '');
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) u8arr[n] = bstr.charCodeAt(n);
    const baseName = (file.name || 'evidence').replace(/\.[^.]+$/, '');
    const ext = mimeType === 'image/webp' ? 'webp' : 'jpg';
    const compressedFile = new File([u8arr], `${baseName}.${ext}`, { type: mimeType });
    return {
      file: compressedFile.size <= file.size || file.size > 4.5 * 1024 * 1024 ? compressedFile : file,
      dataUrl
    };
  } catch (err) {
    console.warn('[SafeTrack Compression] Falling back to raw file:', err);
    return { file, dataUrl: null };
  }
}

function renderInspectorAttachmentsHTML(attachments) {
  const list = Array.isArray(attachments) ? attachments : [];
  if (list.length === 0) {
    return `<p class="text-xs text-slate-400 italic">No evidentiary photos or PDF documents attached to this docket yet.</p>`;
  }
  return `
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3" id="inspector-attachments-grid">
      ${list.map((att) => {
    const rawUrl = att.url || att.dataUrl || '';
    const fullUrl = rawUrl.startsWith('http') || rawUrl.startsWith('data:') ? rawUrl : `${SAFETRACK_ASSET_ORIGIN}${rawUrl}`;
    const fname = att.originalName || att.original_name || att.filename || 'Evidence File';
    const ctype = (att.contentType || att.content_type || '').toLowerCase();
    const isImg = ctype.startsWith('image/') || rawUrl.startsWith('data:image/') || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(fname);
    return `
          <a href="${escapeHtml(fullUrl)}" target="_blank" rel="noopener" class="flex flex-col gap-2 p-2.5 rounded-xl bg-[#0c1425] border border-[#1e293b] hover:border-blue-500/50 transition group">
            ${isImg
        ? `<div class="w-full h-36 rounded-lg overflow-hidden bg-slate-900/60 border border-[#1e293b]"><img src="${escapeHtml(fullUrl)}" alt="${escapeHtml(fname)}" class="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"></div>`
        : ''
      }
            <div class="flex items-center gap-2.5 min-w-0">
              ${!isImg ? `<div class="size-9 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 flex items-center justify-center text-[10px] font-bold shrink-0">PDF</div>` : ''}
              <div class="min-w-0 flex-1">
                <div class="text-xs font-semibold text-white truncate group-hover:text-blue-300">${escapeHtml(fname)}</div>
                <div class="text-[10px] text-slate-400 font-mono">${att.sizeBytes || att.size_bytes ? formatBytes(att.sizeBytes || att.size_bytes) : 'Stored in Evidence Locker'}</div>
              </div>
            </div>
          </a>
        `;
  }).join('')}
    </div>
  `;
}

const _EVIDENCE_ALLOWED_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']);
const _EVIDENCE_ALLOWED_EXTS = /\.(jpe?g|png|webp|pdf)$/i;
const _EVIDENCE_MAX_BYTES = 5 * 1024 * 1024;

function _syncInputFileList(inputEl, files) {
  if (!inputEl) return;
  try {
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    inputEl.files = dt.files;
  } catch (_) {
    inputEl._stSelectedFiles = files;
  }
}

function _getInputFileList(inputEl) {
  if (!inputEl) return [];
  if (Array.isArray(inputEl._stSelectedFiles)) return inputEl._stSelectedFiles;
  return Array.from(inputEl.files || []);
}

function _renderEvidencePreviewList(inputEl, summaryId, previewId) {
  const files = _getInputFileList(inputEl);
  const sumEl = document.getElementById(summaryId);
  const prevEl = document.getElementById(previewId);

  if (files.length === 0) {
    if (sumEl) sumEl.textContent = 'No files selected yet';
    if (prevEl) {
      prevEl.innerHTML = '';
      prevEl.classList.add('hidden');
    }
    return;
  }

  if (sumEl) sumEl.textContent = `${files.length} file(s) ready to attach`;
  if (!prevEl) return;

  prevEl.innerHTML = '';
  files.forEach((f, idx) => {
    const isPdf = (f.type || '').toLowerCase() === 'application/pdf' || /\.pdf$/i.test(f.name || '');
    const card = document.createElement('div');
    card.className = 'st-ev-card';

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'st-ev-remove-btn';
    removeBtn.setAttribute('aria-label', `Remove ${f.name}`);
    removeBtn.title = `Remove ${f.name}`;
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      removeSelectedEvidenceFile(inputEl.id, idx, summaryId, previewId);
    });
    card.appendChild(removeBtn);

    const thumb = document.createElement('div');
    thumb.className = 'st-ev-thumb';
    if (isPdf) {
      thumb.innerHTML = '<span class="st-ev-pdf-badge">PDF</span>';
    } else {
      const img = document.createElement('img');
      const objUrl = URL.createObjectURL(f);
      img.src = objUrl;
      img.alt = f.name || 'Evidence preview';
      img.onload = () => { try { URL.revokeObjectURL(objUrl); } catch (_) { } };
      thumb.appendChild(img);
    }
    card.appendChild(thumb);

    const meta = document.createElement('div');
    meta.className = 'st-ev-meta';
    meta.innerHTML = `<div class="st-ev-name" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</div><div class="st-ev-size">${formatBytes(f.size)}</div>`;
    card.appendChild(meta);

    prevEl.appendChild(card);
  });
  prevEl.classList.remove('hidden');
}

function removeSelectedEvidenceFile(inputId, index, summaryId, previewId) {
  const inputEl = document.getElementById(inputId);
  if (!inputEl) return;
  const current = _getInputFileList(inputEl);
  const next = current.filter((_, i) => i !== index);
  inputEl._stSelectedFiles = next;
  _syncInputFileList(inputEl, next);
  _renderEvidencePreviewList(inputEl, summaryId, previewId);
}
window.removeSelectedEvidenceFile = removeSelectedEvidenceFile;

function previewSelectedEvidenceFiles(inputEl, summaryId, previewId) {
  const rawFiles = Array.from(inputEl?.files || []);
  const validFiles = [];
  const rejected = [];

  for (const f of rawFiles) {
    const mime = (f.type || '').toLowerCase();
    const validType = _EVIDENCE_ALLOWED_TYPES.has(mime) || _EVIDENCE_ALLOWED_EXTS.test(f.name || '');
    if (!validType) {
      rejected.push(`${f.name}: unsupported format (use JPG, PNG, WebP, or PDF).`);
      continue;
    }
    if (f.size > _EVIDENCE_MAX_BYTES) {
      rejected.push(`${f.name}: exceeds 5 MB limit.`);
      continue;
    }
    validFiles.push(f);
  }

  if (inputEl) {
    inputEl._stSelectedFiles = validFiles;
    _syncInputFileList(inputEl, validFiles);
  }

  _renderEvidencePreviewList(inputEl, summaryId, previewId);

  if (rejected.length > 0 && typeof showSafeTrackToast === 'function') {
    showSafeTrackToast('Unsupported File', rejected[0], 'warning', 4500);
  }
  if (validFiles.length > 0 && typeof showSafeTrackToast === 'function') {
    showSafeTrackToast(
      'File uploaded successfully!',
      `${validFiles.length} supporting file(s) ready to attach.`,
      'success',
      3500
    );
  }
}
window.previewSelectedEvidenceFiles = previewSelectedEvidenceFiles;

async function uploadFilesToCase(caseId, fileList, uploadedBy = 'User') {
  const uploaded = [];
  for (const rawFile of Array.from(fileList || [])) {
    const { file: uploadFile, dataUrl } = await prepareCompressedFileForUpload(rawFile, 1280, 0.78);
    if (!uploadFile) continue;
    if (uploadFile.size > 5 * 1024 * 1024) {
      if (typeof showSafeTrackToast === 'function') {
        showSafeTrackToast('File Too Large', `${rawFile.name}: Exceeds maximum 5 MB limit even after optimization.`, 'warning', 5000);
      }
      continue;
    }

    let remoteResult = null;
    if (window.SafeTrackAPI && typeof SafeTrackAPI.uploadCaseAttachment === 'function') {
      remoteResult = await SafeTrackAPI.uploadCaseAttachment(caseId, uploadFile, uploadedBy);
    }
    if (remoteResult && remoteResult.ok && remoteResult.attachment) {
      uploaded.push(remoteResult.attachment);
    } else if (dataUrl && dataUrl.length <= 350000) {
      uploaded.push({
        id: 'att-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
        originalName: uploadFile.name || rawFile.name,
        filename: uploadFile.name || rawFile.name,
        contentType: uploadFile.type || 'image/jpeg',
        sizeBytes: uploadFile.size,
        url: dataUrl,
        uploadedBy: uploadedBy || 'User'
      });
    } else if (typeof showSafeTrackToast === 'function') {
      showSafeTrackToast('Attachment Skipped', `${rawFile.name}: ${remoteResult?.detail || 'Upload failed or exceeds storage capacity.'}`, 'warning', 4500);
    }
  }
  return uploaded;
}

async function handleInspectorEvidenceUpload(caseId, inputEl) {
  const files = inputEl?.files;
  if (!files || files.length === 0) return;
  const session = getActiveSession();
  const actor = session?.studentName || 'Prefect of Discipline';
  const uploaded = await uploadFilesToCase(caseId, files, actor);
  if (uploaded.length > 0) {
    const item = store.getById(caseId);
    const existing = Array.isArray(item?.attachments) ? item.attachments : [];
    store.updateCase({ id: caseId, attachments: [...existing, ...uploaded] }, false);
    if (typeof showSafeTrackToast === 'function') {
      showSafeTrackToast('Evidence Uploaded', `${uploaded.length} evidentiary file(s) saved to ${caseId}.`, 'success', 4000);
    }
    openInspectorModal(caseId, false);
  }
  if (inputEl) inputEl.value = '';
}
window.handleInspectorEvidenceUpload = handleInspectorEvidenceUpload;

function closeInspector(updateHistory = true) {
  const modalInspector = document.getElementById('modal-case-viewer');
  if (modalInspector) {
    modalInspector.classList.add('hidden');
    modalInspector.style.setProperty('display', 'none', 'important');
  }
  sessionStorage.removeItem(STORAGE_KEY_ACTIVE_DOCKET);
  if (updateHistory && isDashboardRoute()) {
    const curTab = sessionStorage.getItem(STORAGE_KEY_ACTIVE_TAB) || 'registry';
    const targetUrl = buildDashboardUrl(curTab, null);
    const curFull = window.location.hash || (window.location.pathname + window.location.search);
    if (curFull !== targetUrl) {
      window.history.replaceState({ tab: curTab }, '', targetUrl);
    }
  }
}

window.closeInspector = closeInspector;
window.openInspectorModal = openInspectorModal;
window.openInspectModal = openInspectorModal;
window.openCaseDossierViewer = openInspectorModal;
window.openAdminCaseViewer = openInspectorModal;

// ========================================================
// CLEARANCE & GOOD MORAL VERIFICATION (ADMIN DESK)
// ========================================================
function handleVerifyClearanceSubmit() {
  const inputEl = document.getElementById('input-verify-id');
  const studentId = (inputEl?.value || '').trim();
  if (!studentId) {
    if (typeof showSafeTrackToast === 'function') {
      showSafeTrackToast('Student ID Required', 'Enter a Colegio de Montalban Student ID (e.g. 24-30190) before verifying status.', 'warning', 4000);
    }
    inputEl?.focus();
    return;
  }
  performClearanceVerification(studentId);
}
window.handleVerifyClearanceSubmit = handleVerifyClearanceSubmit;

function performClearanceVerification(idToVerify) {
  const clearanceResult = document.getElementById('clearance-result');
  if (!clearanceResult) return;

  const studentId = normalizeStudentNumberFormat((idToVerify || '').trim());
  if (!studentId) {
    clearanceResult.classList.add('hidden');
    return;
  }

  // Trigger non-blocking remote sync so newly registered/filed cases reflect cleanly
  if (window.SafeTrackAPI && typeof store !== 'undefined' && typeof store.syncRemoteCases === 'function') {
    const beforeCount = store.getByStudentNumber(studentId).length;
    store.syncRemoteCases(false).then(() => {
      const afterCount = store.getByStudentNumber(studentId).length;
      if (afterCount !== beforeCount) {
        const curInput = normalizeStudentNumberFormat((document.getElementById('input-verify-id')?.value || '').trim());
        if (curInput.toUpperCase() === studentId.toUpperCase()) {
          performClearanceVerification(studentId);
        }
      }
    }).catch(() => { });
  }

  const matches = store.getByStudentNumber(studentId);
  clearanceResult.classList.remove('hidden');

  const pendingCases = matches.filter((c) => c.status === 'Pending' || c.status === 'Investigation');
  const resolvedCases = matches.filter((c) => c.status === 'Resolved');
  const timestamp = new Date().toLocaleString();

  if (matches.length === 0) {
    clearanceResult.innerHTML = `
      <div class="bg-[#0c1425] border border-emerald-500/30 rounded-2xl p-6 sm:p-8 shadow-xl text-white space-y-5">
        <!-- Row 1: Status & Eligibility Badges -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#16233b]">
          <div class="flex items-center gap-2.5 flex-wrap">
            <span class="text-[11px] font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 rounded-md">
              Discipline Verified
            </span>
            <span class="text-xs text-slate-400">Status: <strong class="text-emerald-400">Clean Disciplinary Record</strong></span>
          </div>
          <div class="self-start sm:self-auto">
            <span class="clearance-badge-pill px-3.5 py-1.5 rounded-full text-xs font-bold bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 inline-flex items-center gap-1.5 shadow-xs">
              <span class="size-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>Cleared for Issuance</span>
            </span>
          </div>
        </div>

        <!-- Row 2: Title and Student Identity -->
        <div>
          <h3 class="text-xl font-bold text-white tracking-tight">CdM Clearance &amp; Good Moral Eligibility</h3>
          <p class="text-xs text-slate-400 mt-1">Verified record for Student ID: <span class="font-mono font-bold text-white bg-[#070d1a] px-2 py-0.5 rounded border border-[#1e293b]">${escapeHtml(studentId)}</span></p>
        </div>

        <!-- Row 3: Narrative Text -->
        <p class="text-xs sm:text-sm text-slate-300 leading-relaxed">
          No disciplinary violations, active grievances, or behavioral sanctions exist for this student ID in the SafeTrack institutional database. The student is in good standing and cleared for the issuance of the <strong>Certificate of Good Moral Character</strong> and enrollment credential release.
        </p>

        <!-- Row 4: Audit Verification Identifiers -->
        <div class="pt-4 border-t border-[#16233b] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-400">
          <div class="flex items-center gap-2">
            <span>Verified:</span>
            <span class="font-mono text-slate-300">${timestamp}</span>
          </div>
          <div class="flex items-center gap-2">
            <span>Verification Code:</span>
            <span class="font-mono text-slate-500">Ref: CdM-CLR-${Date.now().toString().slice(-6)}</span>
          </div>
        </div>

        <!-- Row 5: Action Deck (Full-width on mobile) -->
        <div class="pt-3 border-t border-[#16233b] flex flex-col sm:flex-row justify-end">
          <button onclick="openGoodMoralCertificate('${escapeHtml(studentId)}', '${escapeHtml((Array.isArray(_cachedAdminUsers) && _cachedAdminUsers.find(u => (u.studentNumber || u.id) === studentId)?.studentName) || studentId)}', '${escapeHtml((Array.isArray(_cachedAdminUsers) && _cachedAdminUsers.find(u => (u.studentNumber || u.id) === studentId)?.institute) || 'ICS')}')"
            class="w-full sm:w-auto px-6 py-3 min-h-[44px] rounded-xl bg-[#2563eb] hover:bg-blue-600 active:scale-[0.99] text-white text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 shadow-[0_4px_16px_rgba(37,99,235,0.35)]">
            <svg class="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
            <span>Print Certificate of Good Moral</span>
          </button>
        </div>
      </div>
    `;
  } else if (pendingCases.length > 0) {
    const caseListHtml = pendingCases
      .map(
        (c) => `
          <div class="clearance-hold-docket-card rounded-xl p-4 text-xs mb-2.5">
            <div class="flex items-center justify-between mb-2">
              <span class="clearance-hold-docket-title font-mono font-semibold">${escapeHtml(c.id)} • ${escapeHtml(c.classification)}</span>
              <span class="clearance-hold-badge whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold">
                <span class="clearance-hold-badge-dot w-1.5 h-1.5 rounded-full"></span>
                <span>Pending Hearing</span>
              </span>
            </div>
            <div class="clearance-hold-docket-meta mb-1.5">Date: ${escapeHtml(c.date)} | Institute: ${escapeHtml(c.institute)} | Location: ${escapeHtml(c.location)}</div>
            <div class="clearance-hold-reason-box p-2.5 rounded-lg">
              <strong class="clearance-hold-reason-label font-semibold">Hold Reason:</strong> <span class="clearance-hold-reason-text">${escapeHtml(c.sanctionNotes || c.description)}</span>
            </div>
          </div>
        `
      )
      .join('');

    clearanceResult.innerHTML = `
      <div class="clearance-hold-advisory rounded-2xl p-6 shadow-xl">
        <div class="flex flex-col sm:flex-row items-start justify-between gap-4 mb-4">
          <div>
            <div class="clearance-hold-advisory-tag text-xs font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded inline-block">Disciplinary Hold Advisory</div>
            <div class="clearance-hold-advisory-title text-xl font-bold mt-1">HOLD - NOT ELIGIBLE FOR CLEARANCE</div>
            <div class="clearance-hold-advisory-sub text-xs mt-0.5">Student ID: <span class="font-semibold font-mono">${escapeHtml(studentId)}</span> (${escapeHtml(matches[0].actualStudentName || matches[0].studentName)})</div>
          </div>
          <span class="clearance-hold-count-badge px-4 py-2 rounded-full text-xs font-bold self-start">
            ${pendingCases.length} Active Hold(s)
          </span>
        </div>

        <p class="clearance-hold-advisory-desc text-sm leading-relaxed mb-3">
          Issuance of the <strong>Certificate of Good Moral Character</strong> and Clearance is strictly held due to unresolved disciplinary proceedings or unfulfilled sanctions. The student must report to the Office of the Prefect of Discipline to resolve the following docket(s):
        </p>

        <div class="mb-4">
          ${caseListHtml}
        </div>

        <div class="clearance-hold-footer flex flex-wrap items-center justify-between text-xs pt-4 gap-2">
          <span>Action Required: Fulfill sanctions with Student Discipline Board</span>
          <span class="font-mono opacity-70">Ref: CdM-HOLD-${Date.now().toString().slice(-6)} • ${timestamp}</span>
        </div>
      </div>
    `;
  } else {
    const resolvedListHtml = resolvedCases
      .map(
        (c) => `
          <div class="bg-[#070d1a] border border-[#1e293b] rounded-xl p-3.5 text-xs mb-2">
            <div class="flex items-center justify-between mb-1">
              <span class="font-bold text-white font-mono">${escapeHtml(c.id)} • ${escapeHtml(c.classification)}</span>
              ${getStatusBadge(c.status)}
            </div>
            <div class="text-slate-400">Resolution: <span class="text-slate-300">${escapeHtml(c.sanctionNotes || 'Completed')}</span></div>
          </div>
        `
      )
      .join('');

    clearanceResult.innerHTML = `
      <div class="bg-[#0c1425] border border-emerald-500/30 rounded-2xl p-6 shadow-xl text-white">
        <div class="flex flex-col sm:flex-row items-start justify-between gap-4 mb-4">
          <div>
            <div class="text-xs text-emerald-400 font-semibold uppercase tracking-wider">CdM Disciplinary Verification</div>
            <div class="text-xl font-bold text-emerald-400">ELIGIBLE - PREVIOUS INFRACTIONS RESOLVED</div>
            <div class="text-xs text-slate-400 mt-0.5">Student ID: <span class="font-semibold text-white font-mono">${escapeHtml(studentId)}</span> (${escapeHtml(matches[0].actualStudentName || matches[0].studentName)})</div>
          </div>
          <span class="bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 px-4 py-2 rounded-full text-xs font-bold">
            Sanctions Completed
          </span>
        </div>

        <p class="text-sm text-slate-300 leading-relaxed mb-3">
          Prior disciplinary cases on record have all been formally marked as <strong>Resolved</strong> with all required counseling or sanctions completed. Good Moral Character certification is cleared for processing.
        </p>

        <div class="mb-4">
          ${resolvedListHtml}
        </div>

        <div class="text-xs text-slate-400 border-t border-[#16233b] pt-4 flex flex-wrap items-center justify-between gap-2">
          <span>Disciplinary Record Cleared</span>
          <span class="font-mono text-slate-500">Ref: CdM-CLR-RES-${Date.now().toString().slice(-6)} • ${timestamp}</span>
        </div>

        <div class="mt-4 pt-3 border-t border-[#16233b] flex justify-end">
          <button onclick="openGoodMoralCertificate('${escapeHtml(studentId)}', '${escapeHtml(matches[0]?.actualStudentName || matches[0]?.studentName || 'Student Montalbano')}', '${escapeHtml(matches[0]?.institute || 'ICS')}')" class="px-5 py-2.5 rounded-xl bg-[#2563eb] hover:bg-blue-600 text-white text-xs font-bold transition cursor-pointer flex items-center gap-2 shadow-[0_4px_16px_rgba(37,99,235,0.35)]">
            <svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
            <span>Print Certificate of Good Moral</span>
          </button>
        </div>
      </div>
    `;
  }
}

// ========================================================
// ========================================================
// ========================================================
// TWO-WAY FORMAL INSTITUTIONAL MESSAGING HUB (MODULE 6)
// OFFICE OF STUDENT AFFAIRS SERVICES (OSAS) CHAT SYSTEM
// ========================================================
let activeThreadId = null;
let osasSearchQuery = '';
let osasActiveFilter = 'all'; // 'all' | 'active' | 'followup' | 'resolved'
let osasInfoDrawerOpen = typeof window !== 'undefined' ? window.innerWidth >= 1280 : true;
let osasQuickTemplatesOpen = false;
let osasStagedAttachment = null;
let osasMobileView = 'list'; // 'list' | 'chat' (Mobile PWA single-pane state)

// Initialize theme: support migration from legacy daylight/softdark, default to dark
let savedTheme = localStorage.getItem('safetrack_chat_theme');
let osasChatTheme = (savedTheme === 'light' || savedTheme === 'daylight') ? 'light' : 'dark';

function toggleOSASChatTheme(containerId, currentRole) {
  osasChatTheme = osasChatTheme === 'dark' ? 'light' : 'dark';
  setAppTheme(osasChatTheme);
  renderOSASChatSystem(containerId, currentRole);
}
window.toggleOSASChatTheme = toggleOSASChatTheme;

function setOSASMobileView(view, containerId, currentRole) {
  osasMobileView = view;
  renderOSASChatSystem(containerId, currentRole);
}
window.setOSASMobileView = setOSASMobileView;

let _osasChatPollTimer = null;

function getRoleScopedChatThreads(allThreads, currentRole) {
  if (!Array.isArray(allThreads)) return [];
  if (currentRole !== 'student') return allThreads;
  const session = typeof getActiveSession === 'function' ? getActiveSession() : getRawStoredSessionSafe();
  if (!session) return [];
  const myReportIds = (typeof store !== 'undefined' && Array.isArray(store.myReportIds)) ? store.myReportIds : [];
  return allThreads.filter((t) => doesRecordBelongToStudent(t, session, myReportIds));
}

function renderInstagramDMHub(containerId, currentRole) {
  renderOSASChatSystem(containerId, currentRole);
  if (store && typeof store.syncRemoteChats === 'function') {
    store.syncRemoteChats(containerId, currentRole, typeof activeThreadId !== 'undefined' ? activeThreadId : null);
  }
  if (_osasChatPollTimer) clearInterval(_osasChatPollTimer);
  _osasChatPollTimer = setInterval(() => {
    const el = document.getElementById(containerId);
    if (!el || el.classList.contains('hidden') || el.style.display === 'none') {
      clearInterval(_osasChatPollTimer);
      _osasChatPollTimer = null;
      return;
    }
    if (typeof document !== 'undefined' && document.hidden) return;
    store.syncRemoteChats(containerId, currentRole, typeof activeThreadId !== 'undefined' ? activeThreadId : null);
  }, 25000);
}
window.renderInstagramDMHub = renderInstagramDMHub;

/**
 * Modern Messenger-style Avatar Generator
 * Renders compact circular profile avatars (36px list, 34px header, 26px received messages)
 * with online indicator dot positioned at bottom-right of avatar.
 */
function renderOSASAvatar(options) {
  const {
    name = 'Student',
    classification = '',
    isAnonymous = false,
    isOSA = false,
    avatarUrl = null,
    sizePx = 36,
    showOnline = true,
    status = 'active',
    extraClass = ''
  } = options;

  const dotSize = Math.max(7, Math.round(sizePx * 0.24));
  let dotColor = '#10b981'; // green
  if (status === 'followup' || status === 'Follow-Up Needed') dotColor = '#f59e0b';
  else if (status === 'resolved' || status === 'Resolved / Closed') dotColor = '#94a3b8';

  let bg = 'linear-gradient(135deg, #047857, #065f46)';
  let content = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><line x1="2" x2="22" y1="22" y2="22"/><line x1="6" x2="6" y1="18" y2="11"/><line x1="10" x2="10" y1="18" y2="11"/><line x1="14" x2="14" y1="18" y2="11"/><line x1="18" x2="18" y1="18" y2="11"/><polygon points="12 2 20 7 4 7"/></svg>';
  let fontSize = `${Math.round(sizePx * 0.44)}px`;

  if (isOSA) {
    // Differentiate student's case avatars by classification for visual recognition
    const classLower = (classification || '').toLowerCase();
    if (classLower.includes('bullying') || classLower.includes('harassment')) {
      bg = 'linear-gradient(135deg, #0d9488, #0f766e)';
      content = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>';
    } else if (classLower.includes('academic') || classLower.includes('dishonesty')) {
      bg = 'linear-gradient(135deg, #6366f1, #4338ca)';
      content = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>';
    } else if (classLower.includes('workshop') || classLower.includes('property')) {
      bg = 'linear-gradient(135deg, #f59e0b, #d97706)';
      content = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>';
    } else if (classLower.includes('audio') || classLower.includes('disruption')) {
      bg = 'linear-gradient(135deg, #06b6d4, #0891b2)';
      content = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 3v18"/><path d="M3 7.5h4"/><path d="M3 12h18"/><path d="M3 16.5h4"/><path d="M17 3v18"/><path d="M17 7.5h4"/><path d="M17 16.5h4"/></svg>';
    } else {
      bg = 'linear-gradient(135deg, #047857, #065f46)';
      content = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><line x1="2" x2="22" y1="22" y2="22"/><line x1="6" x2="6" y1="18" y2="11"/><line x1="10" x2="10" y1="18" y2="11"/><line x1="14" x2="14" y1="18" y2="11"/><line x1="18" x2="18" y1="18" y2="11"/><polygon points="12 2 20 7 4 7"/></svg>';
    }
    fontSize = `${Math.round(sizePx * 0.44)}px`;
  } else if (isAnonymous) {
    bg = 'linear-gradient(135deg, #1e293b, #0f172a)';
    content = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>';
    fontSize = `${Math.round(sizePx * 0.42)}px`;
  } else {
    const parts = (name || 'Student').trim().split(/\s+/);
    const initials = (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
    content = initials || 'S';
    fontSize = `${Math.round(sizePx * 0.38)}px`;

    const gradients = [
      'linear-gradient(135deg, #6366f1, #4338ca)',
      'linear-gradient(135deg, #f59e0b, #d97706)',
      'linear-gradient(135deg, #06b6d4, #0891b2)',
      'linear-gradient(135deg, #ec4899, #be185d)',
      'linear-gradient(135deg, #10b981, #047857)',
      'linear-gradient(135deg, #8b5cf6, #6d28d9)'
    ];
    let hash = 0;
    for (let i = 0; i < (name || '').length; i++) hash += name.charCodeAt(i);
    bg = gradients[Math.abs(hash) % gradients.length];
  }

  const onlineDotHTML = showOnline
    ? `<span class="absolute bottom-0 right-0 rounded-full ring-2 ring-white dark:ring-[#1f2937] shrink-0 pointer-events-none" style="width: ${dotSize}px; height: ${dotSize}px; background-color: ${dotColor};"></span>`
    : '';

  if (avatarUrl) {
    return `
      <div class="relative shrink-0 select-none ${extraClass}" style="width: ${sizePx}px; height: ${sizePx}px; min-width: ${sizePx}px; min-height: ${sizePx}px;">
        <img src="${avatarUrl}" alt="${escapeHtml(name)}" class="w-full h-full rounded-full object-cover shrink-0" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
        <div class="hidden w-full h-full rounded-full items-center justify-center font-bold text-white shadow-xs shrink-0" style="background: ${bg}; font-size: ${fontSize};">
          ${content}
        </div>
        ${onlineDotHTML}
      </div>
    `;
  }

  return `
    <div class="relative shrink-0 select-none ${extraClass}" style="width: ${sizePx}px; height: ${sizePx}px; min-width: ${sizePx}px; min-height: ${sizePx}px;">
      <div class="w-full h-full rounded-full flex items-center justify-center font-bold text-white shadow-xs shrink-0" style="background: ${bg}; font-size: ${fontSize};">
        ${content}
      </div>
      ${onlineDotHTML}
    </div>
  `;
}

function handleOSASTextareaInput(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = Math.min(Math.max(el.scrollHeight, 34), 100) + 'px';

  // Real-time update send button enabled/disabled state
  const sendBtn = el.form ? el.form.querySelector('.osas-send-circle-btn') : document.querySelector('.osas-send-circle-btn');
  if (sendBtn) {
    const hasContent = Boolean(el.value.trim().length > 0 || osasStagedAttachment);
    sendBtn.disabled = !hasContent;
    sendBtn.style.opacity = hasContent ? '1' : '0.35';
    sendBtn.style.cursor = hasContent ? 'pointer' : 'not-allowed';
    sendBtn.style.pointerEvents = hasContent ? 'auto' : 'none';
  }
}
window.handleOSASTextareaInput = handleOSASTextareaInput;

function handleOSASTextareaKeydown(event, threadId, containerId, currentRole) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    handleOSASMessageSubmit(event, threadId, containerId, currentRole);
  }
}
window.handleOSASTextareaKeydown = handleOSASTextareaKeydown;

function handleOSASStreamScroll(e) {
  const el = e.target;
  if (!el) return;
  const isScrolledUp = el.scrollHeight - el.scrollTop - el.clientHeight > 140;
  const pill = document.getElementById('osas-scroll-bottom-btn');
  if (pill) {
    if (isScrolledUp) {
      pill.classList.remove('hidden');
    } else {
      pill.classList.add('hidden');
    }
  }
}
window.handleOSASStreamScroll = handleOSASStreamScroll;

function scrollOSASMessagesToBottom(smooth = false) {
  const el = document.getElementById('osas-messages-stream');
  if (el) {
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }
  const pill = document.getElementById('osas-scroll-bottom-btn');
  if (pill) pill.classList.add('hidden');
}
window.scrollOSASMessagesToBottom = scrollOSASMessagesToBottom;

function renderOSASChatSystem(containerId, currentRole) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const isDark = osasChatTheme === 'dark';
  let allThreads = getRoleScopedChatThreads(store.getMessages(), currentRole);

  if (activeThreadId && !allThreads.some((t) => t.threadId === activeThreadId || t.docket === activeThreadId)) {
    const docketItem = store.getById(activeThreadId);
    if (docketItem) {
      const session = typeof getActiveSession === 'function' ? getActiveSession() : getRawStoredSessionSafe();
      const stuId = String(session?.studentNumber || '').trim().toUpperCase();
      const ownsDocket = currentRole !== 'student' ||
        String(docketItem.studentNumber || '').trim().toUpperCase() === stuId ||
        String(docketItem.actualStudentNumber || '').trim().toUpperCase() === stuId ||
        (store.myReportIds || []).includes(docketItem.id);
      if (ownsDocket) {
        const pName = docketItem.isAnonymousToPublic
          ? `${docketItem.maskedAlias || 'Anonymous'} (${docketItem.actualStudentName || docketItem.studentName})`
          : docketItem.studentName;
        const newThread = {
          threadId: activeThreadId,
          title: `${docketItem.classification} Consultation`,
          docket: activeThreadId,
          classification: docketItem.classification,
          institute: docketItem.institute,
          status: 'Open / Active',
          participant: pName,
          studentNumber: docketItem.actualStudentNumber || docketItem.studentNumber || 'Student',
          studentName: docketItem.studentName,
          actualStudentNumber: docketItem.actualStudentNumber || docketItem.studentNumber || 'Student',
          actualStudentName: docketItem.actualStudentName || docketItem.studentName,
          isAnonymous: !!docketItem.isAnonymousToPublic,
          isAnonymousToPublic: !!docketItem.isAnonymousToPublic,
          maskedAlias: docketItem.maskedAlias,
          referral: docketItem.guidanceEndorsed ? 'CGCC Guidance Endorsed' : 'Direct OSAS Disciplinary Desk',
          sanctions: docketItem.sanctions || 'Under active administrative review.',
          unreadCount: 0,
          lastUpdate: 'Just now',
          messages: [
            {
              id: 'msg-' + Date.now(),
              sender: currentRole,
              senderName: currentRole === 'student' ? (docketItem.isAnonymousToPublic ? (docketItem.maskedAlias || 'Anonymous Student') : docketItem.studentName) : 'Office of Student Affairs (Prefect Desk)',
              role: currentRole === 'student' ? 'Student' : 'OSAS Officer',
              type: 'text',
              text: `Initiated direct consultation inquiry for Docket #${activeThreadId} (${docketItem.classification}).`,
              timestamp: new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
              date: 'Today',
              status: 'delivered'
            }
          ]
        };
        store.createThread(newThread);
        allThreads = getRoleScopedChatThreads(store.getMessages(), currentRole);
      } else {
        activeThreadId = null;
      }
    }
  }

  // Default active thread only within visible role-scoped threads
  if (!activeThreadId && allThreads.length > 0) {
    const preferredThread = allThreads.find((t) => t.docket === 'CDM-2024-002' || t.threadId === 'CDM-2024-002');
    activeThreadId = preferredThread ? preferredThread.threadId : allThreads[0].threadId;
  } else if (allThreads.length === 0) {
    activeThreadId = null;
  }

  if (activeThreadId && !allThreads.some((t) => t.threadId === activeThreadId || t.docket === activeThreadId)) {
    activeThreadId = allThreads.length > 0 ? allThreads[0].threadId : null;
  }

  // Ensure current active thread unread count is cleared
  const currentActiveThread = allThreads.find((t) => t.threadId === activeThreadId);
  if (currentActiveThread && currentActiveThread.unreadCount) {
    currentActiveThread.unreadCount = 0;
    store.saveMessages(allThreads);
  }

  container.innerHTML = `
    <div id="osas-chat-frame" data-theme="${osasChatTheme}" class="osas-chat-wrapper ${osasMobileView === 'chat' ? 'osas-mobile-chat' : 'osas-mobile-list'}">
      
      <!-- ZONE 1: MESSENGER LEFT PANEL (310px Desktop) -->
      <aside class="osas-left-pane">
        
        <!-- Messenger "Chats" Header (Accessible WCAG AA Contrast) -->
        <header class="h-[62px] px-4 border-b flex items-center justify-between shrink-0" style="border-color: var(--osas-border); background-color: var(--osas-header-bg);">
          <div class="flex items-center gap-2 min-w-0">
            <h1 class="text-[21px] font-bold tracking-tight" style="color: var(--osas-text-primary);">Chats</h1>
          </div>

          <div class="flex items-center gap-1.5 shrink-0">
            <button 
              type="button" 
              onclick="toggleOSASChatTheme('${containerId}', '${currentRole}')" 
              aria-label="Toggle dark mode"
              title="Switch to ${isDark ? 'Light' : 'Dark'} theme"
              class="size-9 rounded-full flex items-center justify-center text-sm font-semibold cursor-pointer transition hover:bg-black/5 dark:hover:bg-white/10"
              style="color: var(--osas-text-primary);">
              ${isDark ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>' : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>'}
            </button>
          </div>
        </header>

        <!-- Messenger Search Field (Single centered pill container) -->
        <div class="shrink-0" style="background-color: var(--osas-sidebar-bg);">
          <div class="osas-search-pill-container mx-4 my-3 px-3.5 h-10 rounded-full flex items-center gap-2.5 ${isDark ? 'bg-slate-800/80 border border-slate-700/70 text-slate-100' : 'bg-slate-100 border border-slate-200/80 text-slate-800'} transition">
            <svg class="size-4 opacity-60 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8"/>
              <line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input 
              id="osas-search-input"
              type="text" 
              value="${escapeHtml(osasSearchQuery)}"
              class="w-full bg-transparent border-0 outline-none p-0 text-sm"
              style="background: transparent !important; border: 0 !important; outline: none !important; padding: 0 !important; min-height: unset !important; height: auto !important; color: ${isDark ? '#F1F5F9' : '#0F172A'} !important;"
              placeholder="Search Message">
            ${osasSearchQuery ? `
              <button type="button" onclick="clearOSASSearch('${containerId}', '${currentRole}')" class="size-4 rounded-full hover:bg-black/10 dark:hover:bg-white/20 flex items-center justify-center text-[10px] opacity-70 hover:opacity-100 cursor-pointer shrink-0">✕</button>
            ` : ''}
          </div>
        </div>

        <!-- 4 Status Filter Tabs: [ All ] [ Active ] [ Follow-Up ] [ Resolved ] (Wrap cleanly or scroll without clipping) -->
        <nav aria-label="Status Filters" class="px-4 pb-3 flex items-center gap-1.5 flex-wrap overflow-x-auto no-scrollbar shrink-0" style="background-color: var(--osas-sidebar-bg);">
          ${renderFilterPill('all', 'All', allThreads, isDark, containerId, currentRole)}
          ${renderFilterPill('active', 'Active', allThreads, isDark, containerId, currentRole)}
          ${renderFilterPill('followup', 'Follow-Up', allThreads, isDark, containerId, currentRole)}
          ${renderFilterPill('resolved', 'Resolved', allThreads, isDark, containerId, currentRole)}
        </nav>

        <!-- Scrollable Conversation Threads (Spacious 10-12px padding, 8px spacing between items) -->
        <div id="osas-threads-container" class="flex-1 overflow-y-auto osas-scrollbar">
          ${renderThreadsListHTML(allThreads, currentRole, isDark, containerId)}
        </div>

      </aside>

      <!-- ZONE 2: ACTIVE PRIVATE CHAT VIEWPORT -->
      <section class="osas-right-pane">
        ${renderChatViewportHTML(containerId, currentRole, isDark)}
      </section>

      <!-- ZONE 3: COLLAPSIBLE CASE INFO & STATUS DRAWER -->
      ${renderCaseInfoDrawerHTML(containerId, currentRole, isDark)}

    </div>
  `;

  // Attach search listener
  const searchEl = container.querySelector('#osas-search-input');
  searchEl?.addEventListener('input', (e) => {
    osasSearchQuery = e.target.value;
    const threadsCont = container.querySelector('#osas-threads-container');
    if (threadsCont) {
      threadsCont.innerHTML = renderThreadsListHTML(getRoleScopedChatThreads(store.getMessages(), currentRole), currentRole, isDark, containerId);
    }
  });

  // Attach messages stream scroll listener
  const msgsStream = container.querySelector('#osas-messages-stream');
  if (msgsStream) {
    msgsStream.addEventListener('scroll', handleOSASStreamScroll);
    msgsStream.scrollTop = msgsStream.scrollHeight;
    setTimeout(() => {
      if (msgsStream) msgsStream.scrollTop = msgsStream.scrollHeight;
    }, 60);
  }
}
window.renderOSASChatSystem = renderOSASChatSystem;

function clearOSASSearch(containerId, currentRole) {
  osasSearchQuery = '';
  renderOSASChatSystem(containerId, currentRole);
}
window.clearOSASSearch = clearOSASSearch;

function setOSASFilter(filterKey, containerId, currentRole) {
  osasActiveFilter = filterKey;
  renderOSASChatSystem(containerId, currentRole);
}
window.setOSASFilter = setOSASFilter;

function renderFilterPill(key, label, threads, isDark, containerId, currentRole) {
  const isSelected = osasActiveFilter === key;
  let count = 0;

  if (key === 'all') {
    count = threads.length;
  } else if (key === 'active') {
    count = threads.filter((t) => t.status === 'Open / Active' || t.status === 'Awaiting Student Reply').length;
  } else if (key === 'followup') {
    count = threads.filter((t) => t.status === 'Follow-Up Needed').length;
  } else if (key === 'resolved') {
    count = threads.filter((t) => t.status === 'Resolved / Closed').length;
  }

  return `
    <button 
      type="button" 
      role="tab"
      aria-selected="${isSelected ? 'true' : 'false'}"
      aria-pressed="${isSelected ? 'true' : 'false'}"
      onclick="setOSASFilter('${key}', '${containerId}', '${currentRole}')"
      class="osas-filter-pill text-[11px] font-medium shrink-0 whitespace-nowrap ${isSelected ? 'active' : ''}" style="padding: 4px 8px !important;">
      <span>${escapeHtml(label)}</span>
      <span class="count">${count}</span>
    </button>
  `;
}

function getFilteredThreads(threads) {
  return threads.filter((thread) => {
    if (osasActiveFilter === 'active') {
      if (thread.status !== 'Open / Active' && thread.status !== 'Awaiting Student Reply') return false;
    } else if (osasActiveFilter === 'followup') {
      if (thread.status !== 'Follow-Up Needed') return false;
    } else if (osasActiveFilter === 'resolved') {
      if (thread.status !== 'Resolved / Closed') return false;
    }

    if (osasSearchQuery.trim()) {
      const q = osasSearchQuery.toLowerCase();
      const inDocket = (thread.docket || '').toLowerCase().includes(q);
      const inStudent = (thread.studentName || '').toLowerCase().includes(q);
      const inAlias = (thread.maskedAlias || '').toLowerCase().includes(q);
      const inActual = (thread.actualStudentName || '').toLowerCase().includes(q);
      const inClassification = (thread.classification || '').toLowerCase().includes(q);
      const inMsgs = (thread.messages || []).some((m) => (m.text || '').toLowerCase().includes(q));
      return inDocket || inStudent || inAlias || inActual || inClassification || inMsgs;
    }

    return true;
  });
}

function renderThreadsListHTML(allThreads, currentRole, isDark, containerId) {
  const filtered = getFilteredThreads(allThreads);

  if (filtered.length === 0) {
    return `
      <div class="p-6 text-center text-xs opacity-60" style="font-family: Arial, sans-serif;">
        No conversations found.
      </div>
    `;
  }

  return filtered.map((thread) => {
    const isSelected = activeThreadId === thread.threadId;
    const lastMsg = thread.messages && thread.messages.length > 0
      ? thread.messages[thread.messages.length - 1]
      : null;

    let snippet = 'No messages yet';
    if (lastMsg) {
      if (lastMsg.isFollowUpNotice) {
        snippet = '🔔 Notice: Action required';
      } else if (lastMsg.attachment) {
        snippet = `📎 ${lastMsg.attachment.name || 'Attachment'}`;
      } else {
        const prefix = lastMsg.sender === currentRole ? 'You: ' : (lastMsg.senderName ? `${lastMsg.senderName.split(' ')[0]}: ` : '');
        snippet = `${prefix}${lastMsg.text}`;
      }
    }

    const displayName = currentRole === 'student'
      ? (thread.title ? thread.title : 'Office of Student Affairs')
      : (thread.isAnonymous ? (thread.maskedAlias || 'Anonymous Montalbano #4812') : (thread.studentName || 'Student Montalbano'));

    const statusMeta = getStatusBadgeInfo(thread.status, isDark);
    const isUnread = !!(thread.unreadCount && thread.unreadCount > 0);

    return `
      <div 
        tabindex="0"
        role="button"
        aria-selected="${isSelected ? 'true' : 'false'}"
        onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault(); selectOSASThread('${thread.threadId}', '${containerId}', '${currentRole}');}"
        onclick="selectOSASThread('${thread.threadId}', '${containerId}', '${currentRole}')"
        class="osas-convo-row px-4 py-3.5 ${isSelected ? 'active' : ''}">
        
        <!-- Row 1: Title on the Left, Timestamp on the Right -->
        <div class="flex items-center justify-between gap-2 w-full">
          <span class="convo-title text-[13.5px] font-semibold tracking-tight truncate leading-tight flex-1 min-w-0" style="color: var(--osas-text-primary);">
            ${escapeHtml(displayName)}
          </span>
          <span class="text-[11px] font-medium whitespace-nowrap shrink-0" style="color: var(--osas-text-secondary);">
            ${escapeHtml(thread.lastUpdate || '')}
          </span>
        </div>

        <!-- Row 2: Message Preview Snippet -->
        <div class="w-full">
          <p class="text-xs leading-relaxed truncate mt-0.5 font-normal" style="color: var(--osas-text-secondary);">
            ${escapeHtml(snippet)}
          </p>
        </div>

        <!-- Row 3: Meta: Docket ID on Left, Status Chip Aligned Right -->
        <div class="flex items-center justify-between gap-2 w-full mt-2">
          <span class="font-mono text-[11px] tabular-nums truncate" style="color: var(--osas-text-muted);">
            #${escapeHtml(thread.docket || '')}
          </span>

          <div class="flex items-center gap-1.5 shrink-0">
            <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full ${statusMeta.badgeClass}">
              ${statusMeta.shortLabel}
            </span>
            ${isUnread ? `
              <span class="size-2 rounded-full bg-emerald-500 shrink-0" title="Unread Message"></span>
            ` : ''}
          </div>
        </div>

      </div>
    `;
  }).join('');
}

function selectOSASThread(threadId, containerId, currentRole) {
  activeThreadId = threadId;
  osasMobileView = 'chat';
  const threads = store.getMessages();
  const thread = threads.find((t) => t.threadId === threadId);
  if (thread && thread.unreadCount) {
    thread.unreadCount = 0;
    store.saveMessages(threads);
    if (window.SafeTrackAPI && typeof SafeTrackAPI.markChatRead === 'function') {
      SafeTrackAPI.markChatRead(thread.remoteThreadId || thread.docket || threadId);
    }
  }
  renderOSASChatSystem(containerId, currentRole);
  if (thread && !thread._messagesHydrated && store && typeof store.syncRemoteChats === 'function') {
    store.syncRemoteChats(containerId, currentRole, thread.remoteThreadId || thread.threadId);
  }
}
window.selectOSASThread = selectOSASThread;

function getStatusBadgeInfo(status, isDark) {
  switch (status) {
    case 'Awaiting Student Reply':
      return {
        shortLabel: 'Awaiting',
        badgeClass: isDark
          ? 'bg-[rgba(245,158,11,0.16)] text-[#FCD34D] border border-amber-500/30 osas-status-pill-awaiting'
          : 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A] osas-status-pill-awaiting',
        dotColor: isDark ? 'bg-[#FCD34D]' : 'bg-[#B45309]',
        classes: isDark
          ? 'bg-[rgba(245,158,11,0.16)] text-[#FCD34D] border-amber-500/30 osas-status-pill-awaiting'
          : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] osas-status-pill-awaiting'
      };
    case 'Follow-Up Needed':
      return {
        shortLabel: 'Follow-Up',
        badgeClass: 'bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]',
        dotColor: 'bg-[#92400E]',
        classes: 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]'
      };
    case 'Resolved / Closed':
      return {
        shortLabel: 'Resolved',
        badgeClass: 'bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]',
        dotColor: 'bg-[#065F46]',
        classes: 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]'
      };
    case 'Open / Active':
    default:
      return {
        shortLabel: 'Active',
        badgeClass: 'bg-[#EEF2FF] text-[#3730A3] border border-[#C7D2FE]',
        dotColor: 'bg-[#3730A3]',
        classes: 'bg-[#EEF2FF] text-[#3730A3] border-[#C7D2FE]'
      };
  }
}

function renderChatViewportHTML(containerId, currentRole, isDark) {
  const allThreads = getRoleScopedChatThreads(store.getMessages(), currentRole);
  const thread = allThreads.find((t) => t.threadId === activeThreadId);

  // Polished Messenger Empty State
  if (!thread) {
    const canShowDemoLatest = isSeedAllowedForSession();
    return `
      <div class="flex-1 flex flex-col items-center justify-center p-6 text-center my-auto" style="font-family: Arial, sans-serif;">
        <div class="size-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-3 shadow-xs shrink-0">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        </div>
        <h3 class="text-sm font-bold mb-1.5" style="color: var(--osas-text-primary);">${allThreads.length === 0 ? 'No Conversations Yet' : 'Select a Conversation'}</h3>
        <p class="text-xs opacity-70 max-w-sm mb-4 leading-relaxed">
          ${allThreads.length === 0
        ? 'Your OSAS chat inbox is empty. Submit an incident report or open a Quick Help ticket to start a confidential consultation thread.'
        : 'Choose a conversation from the left sidebar to read official messages or review case documentation.'}
        </p>
        ${canShowDemoLatest && allThreads.length > 0 ? `
          <button 
            type="button" 
            onclick="selectOSASThread('CDM-2024-002', '${containerId}', '${currentRole}')"
            class="px-3.5 py-2 rounded-xl bg-[#047857] hover:bg-emerald-700 text-white text-xs font-bold transition shadow-xs flex items-center gap-1.5 cursor-pointer">
            <span class="inline-flex items-center gap-1.5"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="m6 14 1.45-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.55 6a2 2 0 0 1-1.94 1.5H4a2 2 0 0 1-2-2V5c0-1.1.9-2 2-2h3.93a2 2 0 0 1 1.66.9l.82 1.2a2 2 0 0 0 1.66.9H18a2 2 0 0 1 2 2v2"/></svg> <span>Open Latest Docket (CDM-2024-002)</span></span>
          </button>
        ` : (currentRole === 'student' ? `
          <div class="flex flex-wrap items-center justify-center gap-2">
            <button type="button" onclick="switchStudentTab('form')"
              class="px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold transition shadow-xs cursor-pointer">
              Submit Incident Report
            </button>
            <button type="button" onclick="openQuickHelpModal()"
              class="px-3.5 py-2 rounded-xl border border-slate-500/30 text-xs font-semibold transition cursor-pointer hover:bg-white/10">
              Open Quick Help
            </button>
          </div>
        ` : '')}
      </div>
    `;
  }

  const contactName = currentRole === 'student'
    ? 'Office of Student Affairs & Services (Prefect Desk)'
    : (thread.isAnonymous ? `${thread.maskedAlias || 'Anonymous Montalbano #4812'}` : thread.studentName);

  const statusMeta = getStatusBadgeInfo(thread.status, isDark);
  const isResolved = thread.status === 'Resolved / Closed';

  const contactAvatarHTML = renderOSASAvatar({
    name: thread.actualStudentName || thread.studentName,
    classification: thread.classification,
    isAnonymous: !!thread.isAnonymous,
    isOSA: currentRole === 'student',
    sizePx: 40,
    showOnline: true,
    status: thread.status
  });

  return `
    <!-- Top Active Contact Header -->
    <header class="osas-chat-header min-h-[64px] h-auto py-3 px-4 sm:px-5 border-b flex items-center justify-between shrink-0" style="border-color: var(--osas-border); background-color: var(--osas-header-bg);">
      
      <!-- Contact Avatar & Details Card -->
      <div class="osas-chat-header-left flex items-center gap-3 min-w-0 flex-1 mr-2">
        <!-- Mobile Back to Chats button -->
        <button 
          type="button" 
          onclick="setOSASMobileView('list', '${containerId}', '${currentRole}')"
          class="osas-chat-back-btn md:hidden w-9 h-9 rounded-full flex items-center justify-center text-lg cursor-pointer transition hover:bg-black/5 dark:hover:bg-white/10 shrink-0 mr-1"
          style="color: var(--osas-text-primary);"
          aria-label="Back to chats list">
          <span>←</span>
        </button>

        ${contactAvatarHTML}

        <div class="osas-chat-header-info min-w-0 flex-1">
          <!-- Line 1: Office/Contact Name + Protected Badge -->
          <div class="osas-chat-title-row flex items-center gap-2 min-w-0">
            <h2 class="text-sm font-semibold tracking-tight leading-snug truncate" style="color: var(--osas-text-primary);">
              ${escapeHtml(contactName)}
            </h2>
            ${thread.isAnonymous ? `
              <span class="osas-chat-protected-badge text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-teal-500/15 text-teal-400 border-teal-500/30 shrink-0">Protected</span>
            ` : ''}
          </div>

          <!-- Line 2: Docket Number + Category + Status Chip -->
          <div class="osas-chat-subtitle-row flex items-center gap-2 text-xs font-mono tabular-nums mt-0.5 min-w-0 overflow-hidden flex-nowrap" style="color: var(--osas-text-secondary);">
            <span class="font-mono font-medium shrink-0">#${escapeHtml(thread.docket)}</span>
            <span class="opacity-40 shrink-0">•</span>
            <span class="font-sans font-normal truncate min-w-0 flex-1 max-w-[140px] sm:max-w-[260px] md:max-w-[340px]">${escapeHtml(thread.classification)}</span>
            <span class="opacity-40 shrink-0">•</span>
            <span class="osas-status-pill font-sans inline-flex items-center self-start gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold ${statusMeta.badgeClass} shrink-0 w-auto max-w-fit whitespace-nowrap">
              <span class="osas-status-dot size-1.5 rounded-full ${statusMeta.dotColor}"></span>
              <span class="osas-status-text" style="background: transparent !important; background-color: transparent !important; padding: 0 !important; box-shadow: none !important; border: none !important;">${statusMeta.shortLabel}</span>
            </span>
          </div>
        </div>
      </div>

      <!-- Header Actions: Icon-Only Case Dossier Toggle -->
      <div class="osas-chat-header-right flex items-center gap-2 shrink-0">
        <button 
          type="button" 
          onclick="toggleOSASCaseDrawer('${containerId}', '${currentRole}')"
          title="${osasInfoDrawerOpen ? 'Hide Case Dossier' : 'Case Dossier Details & Evidentiary Archive'}"
          aria-label="Toggle Case Dossier Info"
          class="osas-dossier-btn inline-flex items-center justify-center w-9 h-9 rounded-full text-xs font-medium shrink-0 cursor-pointer transition border"
          style="background-color: ${osasInfoDrawerOpen ? 'var(--osas-row-active)' : 'var(--osas-pill-bg)'}; border-color: var(--osas-border); color: var(--osas-text-primary);">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
        </button>
      </div>

    </header>

    <!-- Pinned Confidentiality Banner (Balanced px-5 py-2 text-xs) -->
    <div class="px-5 py-2 text-xs border-b flex items-center justify-between shrink-0" style="border-color: var(--osas-border); background-color: var(--osas-chat-bg); color: var(--osas-text-secondary);">
      <div class="flex items-center gap-1.5">
        <span class="text-[11px] shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></span>
        <span class="font-normal opacity-90">Confidential Disciplinary Channel — Official Record</span>
      </div>
      <span class="text-[10px] font-mono opacity-65 hidden md:inline">256-Bit Encrypted</span>
    </div>

    <!-- Scrollable Messages Stream -->
    <div id="osas-messages-stream" class="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 pt-4 pb-3 space-y-2.5 osas-scrollbar relative" style="font-family: Arial, sans-serif; padding-top: 1.25rem !important;">
      ${(() => { _lastOSASContextContainer = containerId; _lastOSASContextRole = currentRole; return renderOSASMessagesStream((thread.messages || []).map((m) => ({ ...m, _threadId: thread.threadId })), currentRole, isDark); })()}
      
      <!-- Floating "New message ↓" Scroll Pill -->
      <button 
        id="osas-scroll-bottom-btn" 
        type="button" 
        onclick="scrollOSASMessagesToBottom(true)"
        class="osas-scroll-bottom-btn hidden"
        aria-label="Scroll to newest message">
        <span>New message ↓</span>
      </button>
    </div>

    <!-- Quick Directives / Clipboard Templates Bar (Collapsible) -->
    ${!isResolved && osasQuickTemplatesOpen ? `
      <div class="px-3 py-1.5 border-t text-xs shrink-0" style="border-color: var(--osas-border); background-color: var(--osas-sidebar-bg); font-family: Arial, sans-serif;">
        <div class="flex items-center justify-between mb-1">
          <span class="text-[10px] font-bold opacity-70 uppercase tracking-wider inline-flex items-center gap-1"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> <span>Quick Follow-Up Directives</span></span>
          <button 
            type="button" 
            onclick="toggleOSASQuickTemplates('${containerId}', '${currentRole}')"
            class="text-[10px] text-emerald-600 font-semibold hover:underline cursor-pointer">
            Close ▲
          </button>
        </div>

        <div class="flex items-center gap-1.5 overflow-x-auto pb-0.5 osas-scrollbar">
          ${currentRole === 'osa' ? `
          <button 
            type="button" 
            onclick="insertOSASTemplate('conference', '${escapeHtml(thread.docket)}')"
            class="px-2 py-0.5 rounded-lg border text-[11px] font-medium transition cursor-pointer whitespace-nowrap"
            style="background-color: var(--osas-card-bg); border-color: var(--osas-border); color: var(--osas-text-primary);">
            <span class="inline-flex items-center gap-1"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> <span>Conference</span></span>
          </button>

          <button 
            type="button" 
            onclick="insertOSASTemplate('evidence', '${escapeHtml(thread.docket)}')"
            class="px-2 py-0.5 rounded-lg border text-[11px] font-medium transition cursor-pointer whitespace-nowrap"
            style="background-color: var(--osas-card-bg); border-color: var(--osas-border); color: var(--osas-text-primary);">
            <span class="inline-flex items-center gap-1"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="m6 14 1.45-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.55 6a2 2 0 0 1-1.94 1.5H4a2 2 0 0 1-2-2V5c0-1.1.9-2 2-2h3.93a2 2 0 0 1 1.66.9l.82 1.2a2 2 0 0 0 1.66.9H18a2 2 0 0 1 2 2v2"/></svg> <span>Evidence</span></span>
          </button>

          <button 
            type="button" 
            onclick="insertOSASTemplate('followup', '${escapeHtml(thread.docket)}')"
            class="px-2 py-0.5 rounded-lg border text-[11px] font-medium transition cursor-pointer whitespace-nowrap"
            style="background-color: var(--osas-card-bg); border-color: var(--osas-border); color: var(--osas-text-primary);">
            <span class="inline-flex items-center gap-1"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> <span>48hr Check</span></span>
          </button>

          <button 
            type="button" 
            onclick="insertOSASTemplate('clearance', '${escapeHtml(thread.docket)}')"
            class="px-2 py-0.5 rounded-lg border text-[11px] font-medium transition cursor-pointer whitespace-nowrap"
            style="background-color: var(--osas-card-bg); border-color: var(--osas-border); color: var(--osas-text-primary);">
            <span class="inline-flex items-center gap-1"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg> <span>Clearance</span></span>
          </button>
          ` : `
          <button 
            type="button" 
            onclick="insertOSASTemplate('student_followup', '${escapeHtml(thread.docket)}')"
            class="px-2.5 py-1 rounded-lg border text-[11px] font-medium transition cursor-pointer whitespace-nowrap"
            style="background-color: var(--osas-card-bg); border-color: var(--osas-border); color: var(--osas-text-primary);">
            <span>Status Follow-Up</span>
          </button>
          <button 
            type="button" 
            onclick="insertOSASTemplate('student_evidence', '${escapeHtml(thread.docket)}')"
            class="px-2.5 py-1 rounded-lg border text-[11px] font-medium transition cursor-pointer whitespace-nowrap"
            style="background-color: var(--osas-card-bg); border-color: var(--osas-border); color: var(--osas-text-primary);">
            <span>Attaching Evidence</span>
          </button>
          <button 
            type="button" 
            onclick="document.getElementById('osas-file-doc-input')?.click()"
            class="px-2.5 py-1 rounded-lg border text-[11px] font-medium transition cursor-pointer whitespace-nowrap"
            style="background-color: var(--osas-card-bg); border-color: var(--osas-border); color: var(--osas-text-primary);">
            <span>Attach Document</span>
          </button>
          `}
        </div>
      </div>
    ` : ''}

    <!-- Bottom Composer or Closed Banner -->
    ${isResolved ? `
      <!-- Resolved / Closed State Banner -->
      <div class="p-3 border-t shrink-0" style="border-color: var(--osas-border); background-color: var(--osas-sidebar-bg); font-family: Arial, sans-serif;">
        <div class="rounded-xl p-3 border flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs" style="border-color: var(--osas-border); background-color: var(--osas-card-bg); color: var(--osas-text-primary);">
          <div class="flex items-center gap-2">
            <span class="shrink-0 flex items-center justify-center"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></span>
            <div>
              <p class="font-bold text-xs">Consultation Docket #${escapeHtml(thread.docket)} Marked Resolved</p>
              <p class="text-[11px] opacity-70">Messaging is archived. Reopen if further review is needed.</p>
            </div>
          </div>
          ${currentRole === 'osa' ? `
            <button 
              type="button" 
              onclick="reopenOSASThread('${thread.threadId}', '${containerId}', '${currentRole}')"
              class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-xs transition cursor-pointer shrink-0">
              Reopen Docket
            </button>
          ` : `
            <span class="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">Archived Record</span>
          `}
        </div>
      </div>
    ` : `
      <!-- Dedicated Staged Attachment Bar & Floating Island Composer -->
      <div id="osas-chat-composer-container" class="osas-chat-composer-container mx-2 sm:mx-4 mb-2 sm:mb-3 shrink-0 z-20">
        
        <!-- Staged Attachment Preview Bar (ABOVE Input Row) -->
        ${osasStagedAttachment ? `
          <div class="mb-2 px-3 py-2 rounded-xl border flex items-center justify-between gap-3 shadow-xs" style="background-color: var(--osas-card-bg); border-color: var(--osas-border); color: var(--osas-text-primary);">
            <div class="flex items-center gap-2.5 min-w-0 flex-1">
              ${osasStagedAttachment.type === 'image' ? `
                <img src="${osasStagedAttachment.dataUrl}" alt="Attachment preview" class="size-8 rounded-lg object-cover border border-slate-300 dark:border-slate-700 shrink-0">
              ` : `
                <div class="size-8 rounded-lg ${osasStagedAttachment.ext === 'pdf' ? 'bg-red-500/20 text-red-500' : 'bg-blue-500/20 text-blue-500'} flex items-center justify-center font-bold text-[11px] uppercase shrink-0">
                  ${(osasStagedAttachment.ext || 'DOC').toUpperCase()}
                </div>
              `}
              <div class="min-w-0 flex-1">
                <p class="text-xs font-semibold truncate leading-tight">${escapeHtml(osasStagedAttachment.name)}</p>
                <p class="text-[10px] opacity-65 font-mono mt-0.5">${escapeHtml(osasStagedAttachment.size)} • Ready to send</p>
              </div>
            </div>
            <button 
              type="button" 
              onclick="clearOSASStagedAttachment('${containerId}', '${currentRole}')" 
              class="size-6 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 opacity-70 hover:opacity-100 flex items-center justify-center transition cursor-pointer text-xs shrink-0"
              title="Remove attachment"
              aria-label="Remove attachment">
              ✕
            </button>
          </div>
        ` : ''}

        <!-- Active Message Input Row Pill -->
        <div id="osas-chat-composer" class="relative px-2.5 py-2 rounded-full flex items-center gap-2 border" style="border-color: var(--osas-border); background-color: var(--osas-composer-bg);">
          <form onsubmit="handleOSASMessageSubmit(event, '${thread.threadId}', '${containerId}', '${currentRole}')" class="flex items-center gap-2 w-full">
          
          <!-- Single (+) Expandable Attachment Menu Trigger -->
          <div class="relative flex items-center shrink-0">
            <input 
              type="file" 
              id="osas-file-doc-input" 
              accept=".pdf,.docx,.doc,.txt,image/*" 
              class="hidden st-hidden-file-input"
              style="display: none !important;"
              onchange="handleOSASFileChange(event, 'file', '${containerId}', '${currentRole}')">
            <input 
              type="file" 
              id="osas-file-photo-input" 
              accept="image/*" 
              class="hidden st-hidden-file-input"
              style="display: none !important;"
              onchange="handleOSASFileChange(event, 'image', '${containerId}', '${currentRole}')">
            <input 
              type="file" 
              id="osas-file-camera-input" 
              accept="image/*" 
              capture="environment"
              class="hidden st-hidden-file-input"
              style="display: none !important;"
              onchange="handleOSASFileChange(event, 'image', '${containerId}', '${currentRole}')">

            <button 
              type="button" 
              id="osas-composer-plus-btn"
              onclick="toggleOSASComposerMenu(event, '${containerId}', '${currentRole}')" 
              title="Add Picture, Camera, or Attachment"
              aria-label="Add Attachment"
              aria-expanded="false"
              aria-haspopup="menu"
              class="osas-composer-action-btn w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="shrink-0 transition-transform duration-200"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            </button>

            <div id="osas-composer-menu" role="menu" class="osas-composer-popover">
              <button type="button" role="menuitem" onclick="triggerOSASPhotoUpload('${containerId}', '${currentRole}')" class="osas-composer-popover-item">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0 text-blue-500"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>
                <div class="min-w-0 text-left">
                  <div class="font-semibold text-xs leading-tight">Upload Picture</div>
                  <div class="text-[10px] opacity-70 leading-tight mt-0.5">Select photo or screenshot</div>
                </div>
              </button>
              <button type="button" role="menuitem" onclick="triggerOSASCameraCapture('${containerId}', '${currentRole}')" class="osas-composer-popover-item">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0 text-indigo-500"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>
                <div class="min-w-0 text-left">
                  <div class="font-semibold text-xs leading-tight">Camera</div>
                  <div class="text-[10px] opacity-70 leading-tight mt-0.5">Take a photo now</div>
                </div>
              </button>
              <button type="button" role="menuitem" onclick="triggerOSASDocUpload('${containerId}', '${currentRole}')" class="osas-composer-popover-item">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0 text-emerald-500"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
                <div class="min-w-0 text-left">
                  <div class="font-semibold text-xs leading-tight">List / Attachment</div>
                  <div class="text-[10px] opacity-70 leading-tight mt-0.5">Attach PDF, document, or file</div>
                </div>
              </button>
            </div>
          </div>

          <!-- Seamless Input Wrapper (no inner border, no emoji icon) -->
          <div class="osas-composer-pill flex-1 flex items-center min-w-0 bg-transparent border-0">
            <textarea 
              id="osas-input-text"
              rows="1"
              placeholder="Type a message..."
              class="w-full bg-transparent border-0 outline-none text-sm resize-none"
              style="background: transparent; border: 0; outline: none;"
              oninput="handleOSASTextareaInput(this)"
              onkeydown="handleOSASTextareaKeydown(event, '${thread.threadId}', '${containerId}', '${currentRole}')"></textarea>
          </div>

          <!-- Right Send Button (w-9 h-9 Circular Royal Blue Button, single submit path via form) -->
          <button 
            type="submit" 
            ${osasStagedAttachment ? '' : 'disabled'}
            id="osas-btn-send"
            class="osas-send-circle-btn w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition"
            style="${osasStagedAttachment ? 'opacity: 1 !important; pointer-events: auto !important; cursor: pointer !important;' : ''}"
            title="Send Message"
            aria-label="Send Message">
            <svg class="size-4 rotate-45 -mr-0.5" viewBox="0 0 24 24" fill="currentColor">
              <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/>
            </svg>
          </button>

        </form>
      </div>
    `}
  `;
}

function renderOSASMessagesStream(messages, currentRole, isDark) {
  if (!messages || messages.length === 0) {
    return `
      <div class="p-6 text-center text-xs opacity-60" style="font-family: Arial, sans-serif;">
        No messages in this conversation yet. Send a message to begin.
      </div>
    `;
  }

  // Group messages consecutively by date and sender
  const groups = [];
  let currentGroup = null;

  messages.forEach((msg) => {
    const msgDate = normalizeChatDateLabel(msg.date);
    const isSpecialNotice = !!msg.isFollowUpNotice;

    if (
      !currentGroup ||
      currentGroup.date !== msgDate ||
      currentGroup.sender !== msg.sender ||
      isSpecialNotice ||
      currentGroup.isSpecialNotice
    ) {
      currentGroup = {
        date: msgDate,
        sender: msg.sender,
        senderName: msg.senderName,
        role: msg.role,
        isSpecialNotice,
        messages: [msg]
      };
      groups.push(currentGroup);
    } else {
      currentGroup.messages.push(msg);
    }
  });

  let lastDateRendered = '';

  return groups.map((group) => {
    let dateDividerHTML = '';
    if (group.date !== lastDateRendered) {
      lastDateRendered = group.date;
      dateDividerHTML = `
        <div class="flex items-center justify-center my-2">
          <span class="text-[10px] font-semibold px-2.5 py-0.5 rounded-full border shadow-2xs" style="background-color: var(--osas-pill-bg); border-color: var(--osas-border); color: var(--osas-text-secondary); font-family: Arial, sans-serif;">
            ${escapeHtml(group.date)}
          </span>
        </div>
      `;
    }

    // Special Official Follow-Up Notice Banner
    if (group.isSpecialNotice) {
      const msg = group.messages[0];
      return `
        ${dateDividerHTML}
        <div class="my-2 p-3 rounded-xl border shadow-xs max-w-md mx-auto bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200" style="font-family: Arial, sans-serif;">
          <div class="flex items-center gap-1.5 font-bold text-xs mb-1 text-sky-700 dark:text-sky-300">
            <span class="size-1.5 rounded-full bg-sky-500 animate-ping"></span>
            <span class="inline-flex items-center gap-1.5"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg> <span>OFFICIAL OSAS DIRECTIVE</span></span>
          </div>
          <p class="text-[12px] leading-relaxed font-normal">${escapeHtml(msg.text)}</p>
          <div class="mt-2 pt-1.5 border-t flex items-center justify-between text-[10px] opacity-75 border-sky-200 dark:border-sky-800/60 font-mono">
            <span>Prefect Desk</span>
            <span>${escapeHtml(msg.timestamp || 'Now')}</span>
          </div>
        </div>
      `;
    }

    const isOutgoing = group.sender === currentRole;
    const msgCount = group.messages.length;
    const lastMsg = group.messages[msgCount - 1];

    if (isOutgoing) {
      // Outgoing Group (Right-aligned, w-fit max-w-[75%], hugging right edge directly above timestamp)
      const bubblesHTML = group.messages.map((m, idx) => {
        let shapeClass = 'single-bubble';
        if (msgCount > 1) {
          if (idx === 0) shapeClass = 'first-of-group';
          else if (idx === msgCount - 1) shapeClass = 'last-of-group';
          else shapeClass = 'middle-of-group';
        }

        const safeMsgId = escapeHtml(m.id || '');
        const safeThreadId = escapeHtml(m._threadId || '');
        return `
          <div class="osas-msg-bubble-wrap group relative inline-flex items-center gap-1.5 max-w-full"
            data-msg-id="${safeMsgId}"
            ontouchstart="startOSASMsgLongPress(event, '${safeThreadId}', '${safeMsgId}')"
            ontouchend="cancelOSASMsgLongPress()"
            ontouchmove="cancelOSASMsgLongPress()"
            ontouchcancel="cancelOSASMsgLongPress()"
            oncontextmenu="showOSASMessageDeleteMenu(event, '${safeThreadId}', '${safeMsgId}')">
            <button type="button"
              onclick="confirmDeleteOSASMessage('${safeThreadId}', '${safeMsgId}')"
              class="osas-msg-delete-btn opacity-0 group-hover:opacity-100 focus:opacity-100 px-2 py-1 rounded-lg text-[11px] font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 dark:text-rose-300 border border-rose-500/30 transition cursor-pointer shrink-0"
              title="Delete message" aria-label="Delete message">Delete</button>
            <div class="osas-bubble-outgoing ${shapeClass} px-4 py-2.5 text-[14px] leading-[1.55] tracking-normal rounded-2xl w-fit max-w-full select-none sm:select-text">
              ${m.text ? `<p class="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">${escapeHtml(m.text)}</p>` : ''}
              ${renderMessageAttachment(m.attachment, true, isDark)}
            </div>
          </div>
        `;
      }).join('');

      return `
        ${dateDividerHTML}
        <div class="osas-msg-group flex flex-col items-end w-full">
          <div class="flex flex-col items-end w-fit max-w-[88%] sm:max-w-[75%] min-w-0">
            <div class="osas-msg-group-outgoing flex flex-col items-end gap-1 w-fit max-w-full min-w-0">
              ${bubblesHTML}
            </div>
            <div class="text-[11px] font-mono tabular-nums mt-1 mr-0.5 text-right flex items-center justify-end gap-1 opacity-65" style="color: var(--osas-text-secondary);">
              <span>${escapeHtml(lastMsg.timestamp || 'Now')}</span>
              <span>•</span>
              <span class="text-blue-600 dark:text-blue-400 font-semibold">${lastMsg.status === 'seen' ? 'Seen' : 'Delivered'}</span>
            </div>
          </div>
        </div>
      `;
    } else {
      // Incoming Group (Left-aligned, max-w-[88%] sm:max-w-[75%], sender name above bubble, timestamp underneath)
      const senderDisplayName = group.senderName || (group.sender === 'osa' ? 'Office of Student Affairs' : 'Student');

      const avatarHTML = renderOSASAvatar({
        name: group.senderName || (group.sender === 'osa' ? 'Office of Student Affairs' : 'Student'),
        isAnonymous: group.role && group.role.includes('Protected'),
        isOSA: group.sender === 'osa',
        sizePx: 26,
        showOnline: false,
        extraClass: 'self-end mb-0.5 shrink-0'
      });

      const bubblesHTML = group.messages.map((m, idx) => {
        let shapeClass = 'single-bubble';
        if (msgCount > 1) {
          if (idx === 0) shapeClass = 'first-of-group';
          else if (idx === msgCount - 1) shapeClass = 'last-of-group';
          else shapeClass = 'middle-of-group';
        }

        return `
          <div class="osas-bubble-incoming ${shapeClass} px-4 py-2.5 text-[14px] leading-[1.55] tracking-normal rounded-2xl w-fit max-w-full">
            ${m.text ? `<p class="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">${escapeHtml(m.text)}</p>` : ''}
            ${renderMessageAttachment(m.attachment, false, isDark)}
          </div>
        `;
      }).join('');

      return `
        ${dateDividerHTML}
        <div class="osas-msg-group flex flex-col items-start w-full">
          <!-- Sender Name above the bubble -->
          <div class="text-xs font-medium mb-1 ml-10" style="color: var(--osas-text-secondary);">
            ${escapeHtml(senderDisplayName)}
          </div>
          <!-- Avatar beside bubble -->
          <div class="flex items-end gap-2.5 max-w-[88%] sm:max-w-[75%] min-w-0">
            ${avatarHTML}
            <div class="flex flex-col gap-1 w-fit min-w-0 max-w-full">
              ${bubblesHTML}
            </div>
          </div>
          <!-- Timestamp neatly aligned underneath -->
          <div class="text-[11px] font-mono tabular-nums mt-1.5 ml-10 opacity-65" style="color: var(--osas-text-secondary);">
            <span>${escapeHtml(lastMsg.timestamp || 'Now')}</span>
          </div>
        </div>
      `;
    }
  }).join('');
}

/**
 * Compact Evidence & Attachment Card
 * Replaces oversized terminal blocks with a compact, clean media card (~250px)
 * that fits neatly inside bubbles without breaking layout.
 */
function renderMessageAttachment(att, isOutgoing, isDark) {
  if (!att) return '';

  if (att.type === 'image') {
    return `
      <!-- Messenger Discord-Style Server / Media Embed Card -->
      <div class="osas-attachment-media-card text-left" onclick="openOSASLightbox('${encodeURI(att.url)}', '${escapeHtml(att.name)}')">
        <div class="relative w-full overflow-hidden bg-slate-900" style="height: 150px; max-height: 150px;">
          <img src="${att.url}" alt="${escapeHtml(att.name)}" class="w-full h-full object-cover object-top hover:scale-[1.02] transition duration-200 cursor-pointer">
          <div class="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none"></div>
          <span class="absolute top-2 right-2 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-black/70 text-white backdrop-blur-xs flex items-center gap-1 shadow-xs">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            <span>View</span>
          </span>
        </div>
        <div class="p-3.5 sm:p-4" style="background-color: var(--osas-card-bg); color: var(--osas-text-primary);">
          <div class="flex items-center justify-between gap-2.5 mb-1.5">
            <h4 class="text-xs sm:text-[13px] font-bold truncate leading-tight flex-1 min-w-0" style="color: var(--osas-text-primary);">
              ${escapeHtml(att.name)}
            </h4>
            <span class="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
              Verified
            </span>
          </div>
          <p class="text-[11px] leading-relaxed mb-3" style="color: var(--osas-text-secondary);">
            Evidentiary screen capture logged into Docket #CDM-2024-002 • <span class="font-mono">${escapeHtml(att.size || '1.2 MB')} PNG</span>
          </p>
          <div class="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-700/40 text-[11px]">
            <span class="text-[10px] font-mono opacity-70 truncate" style="color: var(--osas-text-muted);">Confidential Case File</span>
            <button type="button" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition shadow-xs text-xs cursor-pointer shrink-0">
              Inspect Evidence
            </button>
          </div>
        </div>
      </div>
    `;
  }

  // Document / PDF compact card
  const ext = (att.ext || 'doc').toUpperCase();
  return `
    <div class="osas-attachment-doc-card text-left" onclick="downloadOSASFile('${escapeHtml(att.name)}', '${att.ext || 'doc'}')">
      <div class="flex items-center gap-2.5 min-w-0">
        <div class="size-8 rounded-lg ${ext === 'PDF' ? 'bg-red-500/20 text-red-500' : 'bg-blue-500/20 text-blue-500'} flex items-center justify-center font-bold text-[11px] uppercase shrink-0">
          ${ext}
        </div>
        <div class="min-w-0">
          <p class="text-[11.5px] font-semibold truncate leading-tight" style="font-family: Arial, sans-serif;">${escapeHtml(att.name)}</p>
          <p class="text-[10px] opacity-65 font-mono">${escapeHtml(att.size || 'Document')} • Official Dossier Item</p>
        </div>
      </div>
      <button 
        type="button" 
        class="text-[10.5px] font-semibold px-2.5 py-1 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white transition shrink-0 shadow-xs cursor-pointer">
        Download
      </button>
    </div>
  `;
}

function renderCaseInfoDrawerHTML(containerId, currentRole, isDark) {
  if (!osasInfoDrawerOpen) return '';

  const allThreads = store.getMessages();
  const thread = allThreads.find((t) => t.threadId === activeThreadId);
  if (!thread) return '';

  // Aggregate attachments across all messages in this thread
  const attachments = [];
  if (thread.messages) {
    thread.messages.forEach((m) => {
      if (m.attachment) attachments.push(m.attachment);
    });
  }

  return `
    <!-- Mobile/Tablet Backdrop Overlay (Closes drawer on tap) -->
    <div class="fixed inset-0 bg-black/40 z-40 xl:hidden" onclick="toggleOSASCaseDrawer('${containerId}', '${currentRole}')"></div>

    <!-- ZONE 3: CASE INFO & STATUS DRAWER (300px Desktop / Overlay on Tablet) -->
    <aside class="osas-drawer-pane">
      
      <!-- Drawer Header -->
      <div class="h-[50px] px-3.5 border-b flex items-center justify-between shrink-0" style="border-color: var(--osas-border); background-color: var(--osas-header-bg);">
        <div class="flex items-center gap-1.5">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/></svg>
          <h3 class="font-bold text-xs uppercase tracking-wider" style="color: var(--osas-text-primary); font-family: Arial, sans-serif;">Case Dossier</h3>
        </div>
        <button 
          type="button" 
          onclick="toggleOSASCaseDrawer('${containerId}', '${currentRole}')"
          class="size-7 rounded-full flex items-center justify-center cursor-pointer transition hover:bg-black/5 dark:hover:bg-white/10"
          title="Close Dossier"
          aria-label="Close Case Dossier">
          ✕
        </button>
      </div>

      <!-- Drawer Scrollable Content -->
      <div class="flex-1 overflow-y-auto p-3 space-y-3 osas-scrollbar text-xs" style="font-family: Arial, sans-serif;">
        
        <!-- Case Status Directive -->
        <div class="p-3 rounded-xl border" style="background-color: var(--osas-card-bg); border-color: var(--osas-border);">
          <span class="text-[10px] font-bold opacity-60 uppercase tracking-wider block mb-1.5">Docket Status</span>
          
          <div class="space-y-1.5">
            ${currentRole === 'osa' ? `
              <!-- Admin Can Update Docket Status -->
              <div>
                <label class="block text-[10.5px] opacity-75 mb-1 font-semibold">Prefect Status Override:</label>
                <select 
                  onchange="handleOSASStatusChange(event, '${thread.threadId}', '${containerId}', '${currentRole}')"
                  class="w-full text-[11.5px] py-2 px-2.5 rounded-lg border font-medium cursor-pointer focus:outline-none"
                  style="background-color: var(--osas-pill-bg); border-color: var(--osas-border); color: var(--osas-text-primary); width: 100% !important;">
                  <option value="Open / Active" ${thread.status === 'Open / Active' ? 'selected' : ''}>🟢 Open / Active</option>
                  <option value="Awaiting Student Reply" ${thread.status === 'Awaiting Student Reply' ? 'selected' : ''}>🔵 Awaiting Student Reply</option>
                  <option value="Follow-Up Needed" ${thread.status === 'Follow-Up Needed' ? 'selected' : ''}>🟡 Follow-Up Needed</option>
                  <option value="Resolved / Closed" ${thread.status === 'Resolved / Closed' ? 'selected' : ''}>⚪ Resolved / Closed</option>
                </select>
              </div>

              <button 
                type="button" 
                onclick="sendOSASFollowUpReminder('${thread.threadId}', '${containerId}', '${currentRole}')"
                class="w-full py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-700 dark:text-amber-300 font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1">
                <span class="inline-flex items-center gap-1"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> <span>Transmit 48hr Directive</span></span>
              </button>
            ` : `
              <div class="flex items-center justify-between">
                <span class="font-bold">${escapeHtml(thread.status)}</span>
                <span class="text-[10px] px-2 py-0.5 rounded-full font-semibold ${getStatusBadgeInfo(thread.status, isDark).badgeClass}">
                  ${getStatusBadgeInfo(thread.status, isDark).shortLabel}
                </span>
              </div>
            `}
          </div>
        </div>

        <!-- Student Profile Card -->
        <div class="p-3 rounded-xl border" style="background-color: var(--osas-card-bg); border-color: var(--osas-border);">
          <span class="text-[10px] font-bold opacity-60 uppercase tracking-wider block mb-1.5">Involved Student</span>
          
          ${thread.isAnonymous ? `
            <div class="space-y-1.5">
              <div class="flex items-center gap-2.5 min-w-0">
                <span class="shrink-0 flex items-center justify-center text-teal-400"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg></span>
                <div class="min-w-0 flex-1">
                  <p class="font-bold text-xs truncate">${escapeHtml(thread.maskedAlias || 'Anonymous Montalbano #4812')}</p>
                  <p class="text-[10px] text-teal-600 dark:text-teal-400 font-semibold truncate">Protected Student Reporter</p>
                </div>
              </div>

              ${currentRole === 'osa' ? `
                <!-- Admin Revealed Identity Box -->
                <div class="mt-1.5 p-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10">
                  <div class="flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 mb-0.5">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                    <span>Prefect Verified Identity</span>
                  </div>
                  <p class="font-bold text-xs truncate" style="color: var(--osas-text-primary);">${escapeHtml(thread.actualStudentName || 'Verified Student Reporter')}</p>
                  <p class="text-[10.5px] opacity-70 font-mono truncate">ID: ${escapeHtml(thread.actualStudentNumber || thread.studentNumber || 'N/A')}</p>
                </div>
              ` : `
                <div class="mt-1.5 p-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-[10.5px] text-teal-800 dark:text-teal-200">
                  Your identity is protected under OSAS confidential protocols.
                </div>
              `}
            </div>
          ` : `
            <div class="min-w-0 flex-1">
              <p class="font-bold text-xs truncate" style="color: var(--osas-text-primary);">${escapeHtml(thread.studentName || 'Student Montalbano')}</p>
              <p class="text-[10.5px] opacity-70 font-mono truncate mt-0.5">ID: ${escapeHtml(thread.studentNumber || 'N/A')}</p>
              <p class="text-[10.5px] opacity-70 truncate">Institute: ${escapeHtml(thread.institute || 'CdM')}</p>
            </div>
          `}
        </div>

        <!-- Evidentiary Attachments Archive -->
        <div class="p-3 rounded-xl border" style="background-color: var(--osas-card-bg); border-color: var(--osas-border);">
          <div class="flex items-center justify-between mb-1.5">
            <span class="text-[10px] font-bold opacity-60 uppercase tracking-wider">Evidentiary Archive</span>
            <span class="font-mono text-[10px] opacity-60 font-semibold">${attachments.length} Item(s)</span>
          </div>
          
          ${attachments.length === 0 ? `
            <p class="text-[10.5px] opacity-60 italic">No files transmitted in this channel yet.</p>
          ` : `
            <div class="space-y-1.5">
              ${attachments.map((att) => `
                <div class="p-1.5 rounded-lg border flex items-center justify-between gap-1.5" style="background-color: var(--osas-pill-bg); border-color: var(--osas-border);">
                  <div class="flex items-center gap-1.5 min-w-0">
                    <span class="text-xs shrink-0 flex items-center justify-center">${att.type === 'image' ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>' : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>'}</span>
                    <div class="min-w-0">
                      <p class="text-[10.5px] font-semibold truncate leading-tight">${escapeHtml(att.name)}</p>
                      <p class="text-[9.5px] opacity-60 font-mono">${escapeHtml(att.size)}</p>
                    </div>
                  </div>
                  <button 
                    type="button" 
                    onclick="${att.type === 'image' ? `openOSASLightbox('${att.url}', '${escapeHtml(att.name)}')` : `downloadOSASFile('${escapeHtml(att.name)}', '${att.ext || 'doc'}')`}"
                    class="text-[9.5px] font-semibold px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white transition cursor-pointer shrink-0">
                    View
                  </button>
                </div>
              `).join('')}
            </div>
          `}
        </div>

        <!-- Sanctions & Administrative Disciplinary Directive -->
        <div class="p-3 rounded-xl border" style="background-color: var(--osas-card-bg); border-color: var(--osas-border);">
          <span class="text-[10px] font-bold opacity-60 uppercase tracking-wider block mb-1">Prefect Disciplinary Directive</span>
          <p class="text-[11px] leading-relaxed opacity-85 font-medium">
            ${escapeHtml(thread.sanctions || 'Under active administrative review by OSAS Board.')}
          </p>
        </div>

      </div>

    </aside>
  `;
}

function toggleOSASCaseDrawer(containerId, currentRole) {
  osasInfoDrawerOpen = !osasInfoDrawerOpen;
  renderOSASChatSystem(containerId, currentRole);
}
window.toggleOSASCaseDrawer = toggleOSASCaseDrawer;

function toggleOSASQuickTemplates(containerId, currentRole) {
  osasQuickTemplatesOpen = !osasQuickTemplatesOpen;
  renderOSASChatSystem(containerId, currentRole);
}
window.toggleOSASQuickTemplates = toggleOSASQuickTemplates;

function insertOSASTemplate(templateType, docket) {
  const input = document.getElementById('osas-input-text');
  if (!input) return;

  let text = '';
  switch (templateType) {
    case 'conference':
      text = `Good day. Please report to the Office of Student Affairs & Services (Room 204, Administration Bldg) for an official disciplinary conference regarding Docket #${docket}. Please bring your valid CdM student ID and any relevant documentation.`;
      break;
    case 'evidence':
      text = `Greetings. Kindly submit any supporting documents, incident photographs, or written statements related to Docket #${docket} to this channel within 48 hours for administrative evaluation.`;
      break;
    case 'followup':
      text = `This is an official 48-hour follow-up check regarding your pending case under Docket #${docket}. Please confirm if you have complied with the initial guidance directives issued by the Prefect Desk.`;
      break;
    case 'clearance':
      text = `Your case docket #${docket} has been reviewed. Disciplinary requirements are fully fulfilled and your student record has been updated for Good Moral / Clearance issuance.`;
      break;
    case 'student_followup':
      text = `Good day OSAS Prefect Desk. I am following up regarding any next steps or conference schedule for Docket #${docket}. Thank you.`;
      break;
    case 'student_evidence':
      text = `Good day. I am submitting additional supporting details and evidence for Docket #${docket}.`;
      break;
  }

  input.value = text;
  handleOSASTextareaInput(input);
  input.focus();
}
window.insertOSASTemplate = insertOSASTemplate;

function handleOSASStatusChange(event, threadId, containerId, currentRole) {
  const newStatus = event.target.value;
  store.updateThreadStatus(threadId, newStatus);
  renderOSASChatSystem(containerId, currentRole);
}
window.handleOSASStatusChange = handleOSASStatusChange;

function reopenOSASThread(threadId, containerId, currentRole) {
  store.updateThreadStatus(threadId, 'Open / Active');
  renderOSASChatSystem(containerId, currentRole);
}
window.reopenOSASThread = reopenOSASThread;

function sendOSASFollowUpReminder(threadId, containerId, currentRole) {
  const threads = store.getMessages();
  const thread = threads.find((t) => t.threadId === threadId);
  if (!thread) return;

  const clientId = generateClientMsgId();
  const followUpMsg = {
    id: clientId,
    clientMsgId: clientId,
    sender: 'osa',
    senderName: 'Office of Student Affairs (Prefect Desk)',
    role: 'OSAS Officer',
    type: 'text',
    isFollowUpNotice: true,
    text: `OFFICIAL OSAS FOLLOW-UP NOTICE: You have an outstanding compliance requirement for Docket #${thread.docket}. Please respond to this official inquiry immediately to avoid administrative holds on your student account.`,
    timestamp: getManilaTimeStr(),
    date: getManilaDateStr(),
    status: 'delivered'
  };

  thread.messages.push(followUpMsg);
  thread.status = 'Follow-Up Needed';
  thread.lastUpdate = 'Just now';
  store.saveMessages(threads);

  if (window.SafeTrackAPI && typeof SafeTrackAPI.sendChatMessage === 'function') {
    const targetId = thread.remoteThreadId || thread.docket || threadId;
    SafeTrackAPI.updateChatStatus(targetId, 'Follow-Up Needed');
    SafeTrackAPI.sendChatMessage(targetId, followUpMsg, thread);
  }

  renderOSASChatSystem(containerId, currentRole);
}
window.sendOSASFollowUpReminder = sendOSASFollowUpReminder;

async function handleOSASFileChange(event, type, containerId, currentRole) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  const isImg = String(file.type || '').startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name || '');
  if (!isImg && file.size > 1.5 * 1024 * 1024) {
    if (typeof showSafeTrackToast === 'function') {
      showSafeTrackToast('Document Too Large', 'Chat documents must be under 1.5 MB. For larger evidence files, attach them to the case docket.', 'warning', 4500);
    }
    event.target.value = '';
    return;
  }

  if (isImg) {
    const { file: optFile, dataUrl } = await prepareCompressedFileForUpload(file, 1024, 0.78);
    if (!dataUrl || dataUrl.length > 450000) {
      if (typeof showSafeTrackToast === 'function') {
        showSafeTrackToast('Image Too Large', 'Compressed image still exceeds chat quota. Please select a smaller screenshot or attach to the case docket.', 'warning', 4500);
      }
      event.target.value = '';
      return;
    }
    const ext = (optFile?.name || file.name).split('.').pop().toLowerCase();
    osasStagedAttachment = {
      type: 'image',
      name: optFile?.name || file.name,
      size: formatBytes(optFile?.size || file.size),
      dataUrl,
      ext
    };
    renderOSASChatSystem(containerId, currentRole);
    setTimeout(() => {
      const sendBtn = document.querySelector('.osas-send-circle-btn');
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.style.opacity = '1';
        sendBtn.style.cursor = 'pointer';
        sendBtn.style.pointerEvents = 'auto';
      }
    }, 20);
    return;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    const ext = file.name.split('.').pop().toLowerCase();
    osasStagedAttachment = {
      type: 'file',
      name: file.name,
      size: formatBytes(file.size),
      dataUrl: e.target.result,
      ext
    };
    renderOSASChatSystem(containerId, currentRole);
    setTimeout(() => {
      const sendBtn = document.querySelector('.osas-send-circle-btn');
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.style.opacity = '1';
        sendBtn.style.cursor = 'pointer';
        sendBtn.style.pointerEvents = 'auto';
      }
    }, 20);
  };
  reader.readAsDataURL(file);
}
window.handleOSASFileChange = handleOSASFileChange;

function clearOSASStagedAttachment(containerId, currentRole) {
  osasStagedAttachment = null;
  renderOSASChatSystem(containerId, currentRole);
}
window.clearOSASStagedAttachment = clearOSASStagedAttachment;

let _osasSendingMessage = false;
let _lastOSASContextContainer = null;
let _lastOSASContextRole = null;
let _osasLongPressTimer = null;

function toggleOSASComposerMenu(event, containerId, currentRole) {
  if (event) event.stopPropagation();
  const container = document.getElementById(containerId) || document;
  const menu = container.querySelector('#osas-composer-menu') || document.getElementById('osas-composer-menu');
  const btn = container.querySelector('#osas-composer-plus-btn') || document.getElementById('osas-composer-plus-btn');
  if (!menu) return;
  const willOpen = !menu.classList.contains('is-open');
  document.querySelectorAll('#osas-composer-menu').forEach((el) => el.classList.remove('is-open'));
  document.querySelectorAll('#osas-composer-plus-btn').forEach((b) => {
    b.setAttribute('aria-expanded', 'false');
    b.classList.remove('is-open');
  });
  if (willOpen) {
    menu.classList.add('is-open');
    if (btn) {
      btn.setAttribute('aria-expanded', 'true');
      btn.classList.add('is-open');
    }
  }
}
window.toggleOSASComposerMenu = toggleOSASComposerMenu;

function closeOSASComposerMenu() {
  document.querySelectorAll('#osas-composer-menu').forEach((el) => el.classList.remove('is-open'));
  document.querySelectorAll('#osas-composer-plus-btn').forEach((btn) => {
    btn.setAttribute('aria-expanded', 'false');
    btn.classList.remove('is-open');
  });
}
window.closeOSASComposerMenu = closeOSASComposerMenu;

function triggerOSASPhotoUpload(containerId, currentRole) {
  closeOSASComposerMenu();
  const container = document.getElementById(containerId) || document;
  const photoInput = container.querySelector('#osas-file-photo-input') || container.querySelector('#osas-file-doc-input');
  if (photoInput) photoInput.click();
}
window.triggerOSASPhotoUpload = triggerOSASPhotoUpload;

function triggerOSASCameraCapture(containerId, currentRole) {
  closeOSASComposerMenu();
  const container = document.getElementById(containerId) || document;
  const camInput = container.querySelector('#osas-file-camera-input') || container.querySelector('#osas-file-photo-input');
  if (camInput) camInput.click();
}
window.triggerOSASCameraCapture = triggerOSASCameraCapture;

function triggerOSASDocUpload(containerId, currentRole) {
  closeOSASComposerMenu();
  const container = document.getElementById(containerId) || document;
  const docInput = container.querySelector('#osas-file-doc-input');
  if (docInput) docInput.click();
}
window.triggerOSASDocUpload = triggerOSASDocUpload;

async function handleOSASClipboardAction(containerId, currentRole) {
  closeOSASComposerMenu();
  const container = document.getElementById(containerId) || document;
  const input = container.querySelector('#osas-input-text');
  let pasted = false;
  if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
    try {
      const clipText = await navigator.clipboard.readText();
      if (clipText && clipText.trim() && input) {
        const cur = input.value || '';
        input.value = cur ? `${cur} ${clipText.trim()}` : clipText.trim();
        handleOSASTextareaInput(input);
        input.focus();
        pasted = true;
        if (typeof showSafeTrackToast === 'function') {
          showSafeTrackToast('Clipboard Pasted', 'Clipboard text inserted into your message.', 'info', 2200);
        }
      }
    } catch (_) { }
  }
  if (!pasted) {
    toggleOSASQuickTemplates(containerId, currentRole);
  }
}
window.handleOSASClipboardAction = handleOSASClipboardAction;

function startOSASMsgLongPress(event, threadId, msgId) {
  cancelOSASMsgLongPress();
  if (!msgId || !threadId) return;
  _osasLongPressTimer = setTimeout(() => {
    _osasLongPressTimer = null;
    confirmDeleteOSASMessage(threadId, msgId);
  }, 520);
}
window.startOSASMsgLongPress = startOSASMsgLongPress;

function cancelOSASMsgLongPress() {
  if (_osasLongPressTimer) {
    clearTimeout(_osasLongPressTimer);
    _osasLongPressTimer = null;
  }
}
window.cancelOSASMsgLongPress = cancelOSASMsgLongPress;

function showOSASMessageDeleteMenu(event, threadId, msgId) {
  if (event && event.preventDefault) event.preventDefault();
  if (!msgId || !threadId) return;
  confirmDeleteOSASMessage(threadId, msgId);
}
window.showOSASMessageDeleteMenu = showOSASMessageDeleteMenu;

function confirmDeleteOSASMessage(threadId, msgId) {
  const activeRole = _lastOSASContextRole || (isAdminSession(getActiveSession()) ? 'osa' : 'student');
  const activeContainer = _lastOSASContextContainer || (activeRole === 'osa' ? 'admin-messaging-container' : 'student-messaging-container');
  openSafeTrackConfirmModal({
    title: 'Delete Message',
    message: 'Remove this message permanently from this conversation?',
    confirmLabel: 'Delete Message',
    tone: 'danger',
    onConfirm: async () => {
      const allThreads = store.getMessages();
      const thread = allThreads.find((t) => t.threadId === threadId || t.docket === threadId);
      if (!thread || !Array.isArray(thread.messages)) return;
      const targetMsg = thread.messages.find((m) => String(m.id) === String(msgId) || String(m.clientMsgId) === String(msgId));
      const backendMsgId = (targetMsg && targetMsg.id) ? targetMsg.id : msgId;
      const targetThreadId = thread.remoteThreadId || thread.docket || threadId;

      markOSASMsgDeletedLocal(backendMsgId);
      if (targetMsg?.clientMsgId) markOSASMsgDeletedLocal(targetMsg.clientMsgId);

      thread.messages = thread.messages.filter((m) => String(m.id) !== String(msgId) && String(m.clientMsgId) !== String(msgId));
      thread.lastMessage = thread.messages.length ? (thread.messages[thread.messages.length - 1].text || '[Attachment]') : '';
      store.saveMessages(allThreads);

      if (window.SafeTrackAPI && typeof SafeTrackAPI.deleteChatMessage === 'function') {
        await SafeTrackAPI.deleteChatMessage(targetThreadId, backendMsgId);
      }

      renderOSASChatSystem(activeContainer, activeRole);
      if (typeof showSafeTrackToast === 'function') {
        showSafeTrackToast('Message Deleted', 'The selected message has been removed.', 'info', 2500);
      }
    }
  });
}
window.confirmDeleteOSASMessage = confirmDeleteOSASMessage;

async function handleOSASMessageSubmit(event, threadId, containerId, currentRole) {
  if (event && event.preventDefault) event.preventDefault();
  if (event && event.stopPropagation) event.stopPropagation();
  if (_osasSendingMessage) return;

  _lastOSASContextContainer = containerId;
  _lastOSASContextRole = currentRole;

  const container = document.getElementById(containerId);
  const input = container
    ? container.querySelector('#osas-input-text')
    : (event?.target?.querySelector ? event.target.querySelector('#osas-input-text') : document.getElementById('osas-input-text'));
  const sendBtn = container ? container.querySelector('#osas-btn-send') : document.getElementById('osas-btn-send');
  const text = (input?.value || '').trim();

  if (!text && !osasStagedAttachment) return;

  const allThreads = store.getMessages();
  const thread = allThreads.find((t) => t.threadId === threadId || t.docket === threadId);
  if (!thread) return;

  _osasSendingMessage = true;
  if (sendBtn) sendBtn.disabled = true;

  try {
    const session = getActiveSession();
    let senderName = 'Student Montalbano';
    let senderRole = 'Student';

    if (currentRole === 'osa') {
      senderName = 'Office of Student Affairs (Prefect Desk)';
      senderRole = 'OSAS Officer';
    } else {
      if (thread.isAnonymous) {
        senderName = thread.maskedAlias || 'Anonymous Montalbano #4812';
        senderRole = 'Student (Protected)';
      } else {
        senderName = session?.studentName || thread.studentName || 'Student Montalbano';
        senderRole = 'Student';
      }
    }

    const clientMsgId = generateClientMsgId();
    const newMsg = {
      id: clientMsgId,
      clientMsgId: clientMsgId,
      _createdMs: Date.now(),
      sender: currentRole,
      senderName,
      role: senderRole,
      type: osasStagedAttachment ? (osasStagedAttachment.type === 'image' ? 'photo' : 'file') : 'text',
      text,
      attachment: osasStagedAttachment ? {
        type: osasStagedAttachment.type,
        name: osasStagedAttachment.name,
        size: osasStagedAttachment.size,
        url: osasStagedAttachment.dataUrl,
        ext: osasStagedAttachment.ext
      } : null,
      timestamp: getManilaTimeStr(),
      date: getManilaDateStr(),
      status: 'delivered'
    };

    if (!Array.isArray(thread.messages)) thread.messages = [];
    thread.messages.push(newMsg);
    thread.lastUpdate = 'Just now';
    thread.lastMessage = text || `[Attachment] ${osasStagedAttachment?.name || ''}`;

    // If student replied and status was awaiting student reply, advance it
    if (currentRole === 'student' && thread.status === 'Awaiting Student Reply') {
      thread.status = 'Open / Active';
    }

    store.saveMessages(allThreads);

    const pendingAttachment = osasStagedAttachment;
    if (input) {
      input.value = '';
      input.style.height = 'auto';
    }
    osasStagedAttachment = null;
    renderOSASChatSystem(containerId, currentRole);
    setTimeout(() => {
      scrollOSASMessagesToBottom(true);
    }, 40);

    // Sync with FastAPI backend & reconcile server ID + Manila timestamp in place
    if (window.SafeTrackAPI && typeof SafeTrackAPI.sendChatMessage === 'function') {
      const targetId = thread.remoteThreadId || thread.docket || threadId;
      const saved = await SafeTrackAPI.sendChatMessage(targetId, newMsg, thread);
      if (saved && saved.id) {
        const refreshedThreads = store.getMessages();
        const tRef = refreshedThreads.find((t) => t.threadId === threadId || t.docket === threadId);
        const mRef = tRef?.messages?.find((m) => m.id === clientMsgId || m.clientMsgId === clientMsgId);
        if (mRef) {
          mRef.id = saved.id;
          mRef.clientMsgId = saved.clientMsgId || clientMsgId;
          if (saved.timestamp) mRef.timestamp = saved.timestamp;
          if (saved.date) mRef.date = normalizeChatDateLabel(saved.date);
          store.saveMessages(refreshedThreads);
        }
      } else if (pendingAttachment) {
        // Offline attachment preserved locally
      }
    }
  } finally {
    _osasSendingMessage = false;
  }
}
window.handleOSASMessageSubmit = handleOSASMessageSubmit;

function openOSASLightbox(url, title) {
  const modal = document.getElementById('osas-lightbox-modal');
  const img = document.getElementById('osas-lightbox-img');
  const titleEl = document.getElementById('osas-lightbox-title');
  const downloadEl = document.getElementById('osas-lightbox-download');

  if (modal && img) {
    img.src = decodeURI(url);
    if (titleEl) titleEl.textContent = title ? `— ${title}` : '';
    if (downloadEl) {
      downloadEl.href = decodeURI(url);
      downloadEl.download = title || 'evidence.png';
    }
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }
}
window.openOSASLightbox = openOSASLightbox;

function closeOSASLightbox() {
  const modal = document.getElementById('osas-lightbox-modal');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }
}
window.closeOSASLightbox = closeOSASLightbox;

function downloadOSASFile(fileName, ext) {
  const dummyContent = `Colegio de Montalban - Office of Student Affairs & Services (OSAS)\n\nOfficial Digital Document: ${fileName}\nFormat: ${ext}\nDate: ${new Date().toLocaleDateString()}\nStatus: Verified Institutional Record\nSecurity Hash: CDM-DOC-${Math.floor(Math.random() * 89999 + 10000)}\n\nThis record is protected under the Colegio de Montalban Student Discipline Policy.`;
  const blob = new Blob([dummyContent], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
window.downloadOSASFile = downloadOSASFile;

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}


// AUTHENTICATION CONTROLLER & DOM INITIALIZATION
// ========================================================

// ========================================================
// TWO-FACTOR AUTHENTICATION (2FA) CONTROLLER
// Set to true to require 2FA OTP verification
// Set to false for direct instant 1-click login
// ========================================================
let ENABLE_2FA_LOGIN = true;
window.ENABLE_2FA_LOGIN = ENABLE_2FA_LOGIN;
window.toggle2FA = function (enable) {
  ENABLE_2FA_LOGIN = (enable !== undefined) ? !!enable : !ENABLE_2FA_LOGIN;
  window.ENABLE_2FA_LOGIN = ENABLE_2FA_LOGIN;
  console.log(`[SafeTrack 2FA] Status: ${ENABLE_2FA_LOGIN ? 'ENABLED (OTP Required)' : 'DISABLED (Direct Login Active)'}`);
  return ENABLE_2FA_LOGIN;
};

let _current2FAChallenge = null;
let _twofaCountdownInterval = null;
let _twofaResendInterval = null;

function open2FAModal(challengeData) {
  _current2FAChallenge = {
    ...challengeData,
    verified: false,
    expiresAt: Date.now() + ((Number(challengeData?.expiresInSeconds) || 300) * 1000)
  };
  const modal = document.getElementById('modal-2fa');
  const targetEmailEl = document.getElementById('twofa-target-email');
  const errorAlert = document.getElementById('twofa-error-alert');
  const statusAlert = document.getElementById('twofa-status-alert');
  const attemptsText = document.getElementById('twofa-attempts-text');
  const verifyBtn = document.getElementById('btn-verify-2fa');

  if (targetEmailEl) targetEmailEl.textContent = challengeData.maskedEmail || challengeData.targetEmail || 'your email';
  if (errorAlert) errorAlert.classList.add('hidden');
  if (statusAlert) statusAlert.classList.add('hidden');
  if (attemptsText) attemptsText.textContent = '3 attempts remaining';
  if (verifyBtn) verifyBtn.disabled = false;

  // Clear digit inputs and require explicit manual entry & submit
  const digits = document.querySelectorAll('.twofa-digit');
  digits.forEach(d => { d.value = ''; d.disabled = false; });
  if (digits[0]) setTimeout(() => digits[0].focus(), 150);

  // Start 5-minute countdown (300s)
  start2FACountdown(challengeData.expiresInSeconds || 300);
  start2FAResendCooldown(60);

  if (modal) modal.classList.remove('hidden');
}

function close2FAModal() {
  const modal = document.getElementById('modal-2fa');
  if (modal) modal.classList.add('hidden');
  if (_twofaCountdownInterval) clearInterval(_twofaCountdownInterval);
  if (_twofaResendInterval) clearInterval(_twofaResendInterval);
  _current2FAChallenge = null;
}

function start2FACountdown(seconds) {
  if (_twofaCountdownInterval) clearInterval(_twofaCountdownInterval);
  const timerEl = document.getElementById('twofa-timer');
  let remaining = seconds;

  function update() {
    const mins = Math.floor(remaining / 60);
    const secs = remaining % 60;
    if (timerEl) {
      timerEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    if (remaining <= 0) {
      clearInterval(_twofaCountdownInterval);
      if (_current2FAChallenge) _current2FAChallenge.expired = true;
      show2FAError('Verification code has expired. Please request a new code or log in again.');
      const digits = document.querySelectorAll('.twofa-digit');
      digits.forEach(d => d.disabled = true);
    }
    remaining--;
  }
  update();
  _twofaCountdownInterval = setInterval(update, 1000);
}

function start2FAResendCooldown(seconds) {
  if (_twofaResendInterval) clearInterval(_twofaResendInterval);
  const resendBtn = document.getElementById('btn-resend-2fa');
  const resendTimerEl = document.getElementById('twofa-resend-timer');
  if (!resendBtn) return;

  resendBtn.disabled = true;
  if (resendTimerEl) resendTimerEl.classList.remove('hidden');

  let remaining = seconds;
  function update() {
    if (resendTimerEl) resendTimerEl.textContent = `(${remaining}s)`;
    if (remaining <= 0) {
      clearInterval(_twofaResendInterval);
      resendBtn.disabled = false;
      if (resendTimerEl) resendTimerEl.classList.add('hidden');
    }
    remaining--;
  }
  update();
  _twofaResendInterval = setInterval(update, 1000);
}

function show2FAError(msg) {
  const errorAlert = document.getElementById('twofa-error-alert');
  const errorMsg = document.getElementById('twofa-error-msg');
  if (errorMsg) errorMsg.textContent = msg;
  if (errorAlert) errorAlert.classList.remove('hidden');
  const statusAlert = document.getElementById('twofa-status-alert');
  if (statusAlert) statusAlert.classList.add('hidden');
}

function show2FAStatus(msg) {
  const statusAlert = document.getElementById('twofa-status-alert');
  const statusMsg = document.getElementById('twofa-status-msg');
  if (statusMsg) statusMsg.textContent = msg;
  if (statusAlert) statusAlert.classList.remove('hidden');
  const errorAlert = document.getElementById('twofa-error-alert');
  if (errorAlert) errorAlert.classList.add('hidden');
}

function handle2FAFormSubmit(event) {
  if (event && event.preventDefault) event.preventDefault();
  executeVerify2FA();
}
window.handle2FAFormSubmit = handle2FAFormSubmit;

let _verifying2FAInFlight = false;
function setup2FAEventListeners() {
  const form2FA = document.getElementById('form-2fa-verify');
  if (form2FA && form2FA.dataset.bound !== 'true') {
    form2FA.dataset.bound = 'true';
    form2FA.addEventListener('submit', handle2FAFormSubmit);
  }

  const digits = document.querySelectorAll('.twofa-digit');
  digits.forEach((input, idx) => {
    if (input.dataset.bound === 'true') return;
    input.dataset.bound = 'true';

    input.addEventListener('input', (e) => {
      const val = e.target.value.replace(/[^0-9]/g, '');
      e.target.value = val;
      if (val && idx < digits.length - 1) {
        digits[idx + 1].focus();
      }
      // Keep verified=false until the user manually submits via button or Enter
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !e.target.value && idx > 0) {
        digits[idx - 1].focus();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        executeVerify2FA();
      }
    });

    input.addEventListener('paste', (e) => {
      e.preventDefault();
      const pasteData = (e.clipboardData || window.clipboardData).getData('text').replace(/[^0-9]/g, '');
      if (pasteData) {
        for (let i = 0; i < digits.length; i++) {
          digits[i].value = pasteData[i] || '';
        }
        const nextIdx = Math.min(pasteData.length, digits.length - 1);
        if (digits[nextIdx]) digits[nextIdx].focus();
      }
    });
  });

  const btnClose = document.getElementById('btn-close-2fa-modal');
  const btnCancel = document.getElementById('btn-cancel-2fa');
  const btnResend = document.getElementById('btn-resend-2fa');
  if (btnClose && btnClose.dataset.bound !== 'true') {
    btnClose.dataset.bound = 'true';
    btnClose.addEventListener('click', close2FAModal);
  }
  if (btnCancel && btnCancel.dataset.bound !== 'true') {
    btnCancel.dataset.bound = 'true';
    btnCancel.addEventListener('click', close2FAModal);
  }
  if (btnResend && btnResend.dataset.bound !== 'true') {
    btnResend.dataset.bound = 'true';
    btnResend.addEventListener('click', executeResend2FA);
  }
}

async function executeVerify2FA() {
  if (!_current2FAChallenge || _verifying2FAInFlight) return;
  _current2FAChallenge.verified = false;

  if (_current2FAChallenge.expired || (_current2FAChallenge.expiresAt && Date.now() > _current2FAChallenge.expiresAt)) {
    show2FAError('Verification code has expired. Please request a fresh code or log in again.');
    return;
  }

  const digits = document.querySelectorAll('.twofa-digit');
  const code = Array.from(digits).map(d => d.value.trim()).join('');
  if (!code) {
    show2FAError('Please enter the 6-digit verification code sent to your email.');
    if (digits[0]) digits[0].focus();
    return;
  }
  if (code.length < 6 || !/^\d{6}$/.test(code)) {
    show2FAError('Please enter all 6 numeric digits of the verification code.');
    return;
  }

  const spinner = document.getElementById('twofa-verify-spinner');
  const verifyBtn = document.getElementById('btn-verify-2fa');
  if (spinner) spinner.classList.remove('hidden');
  if (verifyBtn) verifyBtn.disabled = true;
  _verifying2FAInFlight = true;

  try {
    const result = await SafeTrackAPI.verify2FA(_current2FAChallenge.tempToken, code);
    if (result.ok && result.data && result.data.token) {
      _current2FAChallenge.verified = true;
      show2FAStatus('Verification successful! Access granted.');
      if (!result.data.email && _current2FAChallenge.targetEmail) {
        result.data.email = _current2FAChallenge.targetEmail;
      }
      const verifiedId = result.data.studentId || result.data.student_id || result.data.studentNumber || result.data.student_number || '';
      if (verifiedId && !String(verifiedId).includes('@')) {
        result.data.studentNumber = verifiedId;
        result.data.studentId = verifiedId;
      }
      result.data.verified = true;
      result.data.requiresVerification = true;
      setActiveSession(result.data);
      sessionStorage.setItem(STORAGE_KEY_ACTIVE_TAB, 'home');
      setTimeout(() => {
        window.location.replace(DASHBOARD_URL);
      }, 350);
    } else {
      _current2FAChallenge.verified = false;
      const errorDetail = (result.data && result.data.detail) ? result.data.detail : 'Invalid or expired verification code.';
      show2FAError(errorDetail);
      const match = errorDetail.match(/(\d+)\s+attempt/i);
      if (match) {
        const attemptsText = document.getElementById('twofa-attempts-text');
        if (attemptsText) attemptsText.textContent = `${match[1]} attempt(s) remaining`;
      }
      digits.forEach(d => d.value = '');
      if (digits[0]) digits[0].focus();
    }
  } finally {
    _verifying2FAInFlight = false;
    if (spinner) spinner.classList.add('hidden');
    if (verifyBtn) verifyBtn.disabled = false;
  }
}

async function executeResend2FA() {
  if (!_current2FAChallenge) return;
  const result = await SafeTrackAPI.resend2FA(_current2FAChallenge.tempToken);
  if (result.ok) {
    _current2FAChallenge.verified = false;
    _current2FAChallenge.expired = false;
    _current2FAChallenge.expiresAt = Date.now() + 300000;
    show2FAStatus(result.data.message || 'Fresh code dispatched.');
    start2FACountdown(300);
    start2FAResendCooldown(60);
    const digits = document.querySelectorAll('.twofa-digit');
    digits.forEach(d => { d.value = ''; d.disabled = false; });
    if (digits[0]) digits[0].focus();
  } else {
    show2FAError(result.data.detail || 'Failed to resend code. Please wait.');
  }
}

async function handleAuthSubmit(event) {
  if (event && event.preventDefault) event.preventDefault();
  const studentPanel = document.getElementById('student-portal-auth-panel');
  const fStudent = document.getElementById('form-student-login');
  const studentErrBox = document.getElementById('student-login-error');
  const studentErrText = document.getElementById('student-login-error-text');
  if (studentErrBox) { studentErrBox.classList.add('hidden'); studentErrBox.style.display = 'none'; }

  const isStudentActive = studentPanel ? !studentPanel.classList.contains('hidden') : (fStudent && !fStudent.classList.contains('hidden'));
  if (isStudentActive && fStudent && !fStudent.classList.contains('hidden')) {
    const studentIdInput = document.getElementById('auth-input-user') || document.getElementById('input-student-auth-id');
    const passInput = document.getElementById('auth-input-pass') || document.getElementById('input-student-auth-pass') || document.getElementById('input-student-auth-pin');
    const studentId = (studentIdInput?.value || '').trim();
    const password = (passInput?.value || '').trim() || null;
    if (!studentId) {
      if (studentErrText) studentErrText.textContent = 'Please enter your Student Number or Email Address.';
      if (studentErrBox) { studentErrBox.classList.remove('hidden'); studentErrBox.style.display = 'flex'; }
      return;
    }
    if (!password) {
      if (studentErrText) studentErrText.textContent = 'Please enter your password or PIN.';
      if (studentErrBox) { studentErrBox.classList.remove('hidden'); studentErrBox.style.display = 'flex'; }
      return;
    }
    const emailOverride = studentId.includes('@') ? studentId : null;

    if (!window.SafeTrackAPI) {
      if (studentErrText) studentErrText.textContent = 'SafeTrack authentication server is unavailable. Please try again.';
      if (studentErrBox) { studentErrBox.classList.remove('hidden'); studentErrBox.style.display = 'flex'; }
      return;
    }

    const res = await SafeTrackAPI.loginStudent(studentId, null, null, ENABLE_2FA_LOGIN, emailOverride, password);
    if (res && res.error) {
      if (studentErrText) studentErrText.textContent = res.detail || 'Invalid Student Number or Password.';
      if (studentErrBox) { studentErrBox.classList.remove('hidden'); studentErrBox.style.display = 'flex'; }
      return;
    }
    if (res && res.require2fa) {
      open2FAModal(res);
      return;
    }
    if (res && res.token && (!ENABLE_2FA_LOGIN || res.verified === true)) {
      res.verified = true;
      setActiveSession(res);
      sessionStorage.setItem(STORAGE_KEY_ACTIVE_TAB, 'home');
      window.location.replace(DASHBOARD_URL);
      return;
    }

    if (studentErrText) studentErrText.textContent = 'Unable to sign in right now. Ensure the SafeTrack backend server is running and try again.';
    if (studentErrBox) { studentErrBox.classList.remove('hidden'); studentErrBox.style.display = 'flex'; }
  } else {
    const username = (document.getElementById('input-admin-auth-user')?.value || '').trim();
    const password = (document.getElementById('input-admin-auth-pass')?.value || '').trim();
    await executeAdminLogin(username, password);
  }
}
window.handleAuthSubmit = handleAuthSubmit;

function openGoogleNotRegisteredModal(message) {
  const modal = document.getElementById('modal-google-not-registered');
  const msgEl = document.getElementById('google-not-reg-message');
  if (msgEl) {
    msgEl.textContent = message || "This Google account doesn't exist in our system. Please use a registered account.";
  }
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
  }
}
window.openGoogleNotRegisteredModal = openGoogleNotRegisteredModal;

function closeGoogleNotRegisteredModal() {
  const modal = document.getElementById('modal-google-not-registered');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
}
window.closeGoogleNotRegisteredModal = closeGoogleNotRegisteredModal;

function retryGoogleLogin() {
  closeGoogleNotRegisteredModal();
  startGoogleLoginFlow();
}
window.retryGoogleLogin = retryGoogleLogin;

function openGoogleEmailFallbackModal() {
  const modal = document.getElementById('modal-google-email-fallback');
  const input = document.getElementById('google-fallback-email');
  const errBox = document.getElementById('google-fallback-error');
  if (errBox) { errBox.textContent = ''; errBox.classList.add('hidden'); }
  if (input) input.value = '';
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
    setTimeout(() => input?.focus(), 60);
  }
}
window.openGoogleEmailFallbackModal = openGoogleEmailFallbackModal;

function closeGoogleEmailFallbackModal() {
  const modal = document.getElementById('modal-google-email-fallback');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
}
window.closeGoogleEmailFallbackModal = closeGoogleEmailFallbackModal;

async function handleGoogleEmailFallbackSubmit(event) {
  if (event && event.preventDefault) event.preventDefault();
  const input = document.getElementById('google-fallback-email');
  const errBox = document.getElementById('google-fallback-error');
  const btn = document.getElementById('btn-google-fallback-submit');
  const email = (input?.value || '').trim();
  if (!email) return;

  if (errBox) { errBox.textContent = ''; errBox.classList.add('hidden'); }
  if (btn) btn.disabled = true;
  try {
    const res = await SafeTrackAPI.loginWithGoogleEmail(email);
    if (res && res.error) {
      if (res.status === 404 || res.status === 403) {
        closeGoogleEmailFallbackModal();
        openGoogleNotRegisteredModal(res.detail);
        return;
      }
      if (errBox) {
        errBox.textContent = res.detail || 'Unable to verify Google account.';
        errBox.classList.remove('hidden');
      }
      return;
    }
    if (res && res.require2fa) {
      closeGoogleEmailFallbackModal();
      open2FAModal(res);
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}
window.handleGoogleEmailFallbackSubmit = handleGoogleEmailFallbackSubmit;

function _loadExternalScriptOnce(src) {
  if (document.querySelector(`script[src="${src}"]`)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

async function _verifyGoogleTokenWithBackend(idToken, providerMode) {
  const res = await SafeTrackAPI.loginWithGoogle(idToken, providerMode);
  if (res && res.error) {
    if (res.status === 404 || res.status === 403) {
      openGoogleNotRegisteredModal(res.detail);
      return;
    }
    const errBox = document.getElementById('student-login-error');
    const errText = document.getElementById('student-login-error-text');
    if (errText) errText.textContent = res.detail || 'Google authentication failed.';
    if (errBox) { errBox.classList.remove('hidden'); errBox.style.display = 'flex'; }
    return;
  }
  if (res && res.require2fa) {
    open2FAModal(res);
  }
}

async function startGoogleLoginFlow() {
  const btn = document.getElementById('btn-gmail-login');
  const errBox = document.getElementById('student-login-error');
  const errText = document.getElementById('student-login-error-text');
  if (errBox) { errBox.classList.add('hidden'); errBox.style.display = 'none'; }
  if (btn) btn.disabled = true;

  try {
    const cfg = await SafeTrackAPI.getGoogleAuthConfig();
    if (!cfg || !cfg.enabled) {
      openGoogleEmailFallbackModal();
      return;
    }

    if (cfg.mode === 'firebase' && cfg.firebaseConfig) {
      await _loadExternalScriptOnce('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
      await _loadExternalScriptOnce('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js');
      if (!window.firebase.apps.length) {
        window.firebase.initializeApp(cfg.firebaseConfig);
      }
      const provider = new window.firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await window.firebase.auth().signInWithPopup(provider);
      const idToken = await cred.user.getIdToken();
      await window.firebase.auth().signOut().catch(() => {});
      await _verifyGoogleTokenWithBackend(idToken, 'firebase');
      return;
    }

    if (cfg.mode === 'google_gis' && cfg.googleClientId) {
      await _loadExternalScriptOnce('https://accounts.google.com/gsi/client');
      await new Promise((resolve) => {
        window.google.accounts.id.initialize({
          client_id: cfg.googleClientId,
          callback: async (response) => {
            if (response && response.credential) {
              await _verifyGoogleTokenWithBackend(response.credential, 'google_gis');
            }
            resolve();
          },
          cancel_on_tap_outside: true,
        });
        window.google.accounts.id.prompt((notification) => {
          if (notification.isNotDisplayed() || notification.isSkippedMoment()) {
            resolve();
          }
        });
      });
    }
  } catch (e) {
    if (e && (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request')) return;
    if (errText) errText.textContent = (e && e.message) || 'Google sign-in popup failed. Please try again.';
    if (errBox) { errBox.classList.remove('hidden'); errBox.style.display = 'flex'; }
  } finally {
    if (btn) btn.disabled = false;
  }
}
window.startGoogleLoginFlow = startGoogleLoginFlow;

async function handleGmailAuthSubmit(event) {
  if (event && event.preventDefault) event.preventDefault();
  const emailInput = document.getElementById('input-gmail-email');
  const idInput = document.getElementById('input-gmail-id');
  const nameInput = document.getElementById('input-gmail-name');
  const instInput = document.getElementById('select-gmail-institute');
  const errorAlert = document.getElementById('gmail-login-error');
  const spinner = document.getElementById('gmail-auth-spinner');
  const btnText = document.getElementById('gmail-auth-btn-text');

  if (errorAlert) {
    errorAlert.classList.add('hidden');
    errorAlert.style.display = 'none';
  }

  const email = (emailInput?.value || '').trim().toLowerCase();
  const rawStudentId = (idInput?.value || '').trim();
  let studentId = normalizeStudentNumberFormat(rawStudentId);
  const name = (nameInput?.value || '').trim() || (email.split('@')[0] || 'Student User');
  const institute = instInput?.value || 'ICS';

  const showGmailError = (msg, focusEl = null) => {
    if (errorAlert) {
      errorAlert.classList.remove('hidden');
      errorAlert.style.display = 'flex';
      const errText = document.getElementById('gmail-login-error-text');
      if (errText) errText.textContent = msg;
    }
    if (focusEl && typeof focusEl.focus === 'function') focusEl.focus();
  };

  if (!email || !email.includes('@')) {
    showGmailError('Please enter a valid Gmail address.', emailInput);
    return;
  }

  // Strictly require Student ID on Gmail Sign-In (never generate random IDs)
  if (!studentId) {
    showGmailError('Student ID is required for Gmail sign-in. Please enter your CDM Student Number (e.g. 24-30190).', idInput);
    return;
  }
  if (studentId.includes('@')) {
    showGmailError('Please enter your numeric CDM Student ID (e.g. 24-30190), not an email address.', idInput);
    return;
  }

  if (spinner) spinner.classList.remove('hidden');
  if (btnText) btnText.textContent = 'Dispatching Verification Code...';

  try {
    if (!window.SafeTrackAPI) {
      throw new Error('Authentication API is unavailable. Verification code cannot be bypassed.');
    }
    const res = await SafeTrackAPI.loginStudent(studentId, name, institute, true, email);
    if (res && res.error) {
      throw new Error(res.detail || 'Verification request rejected.');
    }
    if (res && res.require2fa && res.tempToken) {
      document.getElementById('modal-gmail-login')?.classList.add('hidden');
      res.targetEmail = email;
      open2FAModal(res);
      return;
    }
    if (res && res.token && res.verified === true) {
      if (!res.email) res.email = email;
      if (!res.studentNumber || res.studentNumber.includes('@')) res.studentNumber = studentId;
      setActiveSession(res);
      sessionStorage.setItem(STORAGE_KEY_ACTIVE_TAB, 'home');
      window.location.replace(DASHBOARD_URL);
      return;
    }
    throw new Error('Unable to dispatch email verification code. Ensure the SafeTrack backend is running and try again.');
  } catch (err) {
    if (errorAlert) {
      errorAlert.classList.remove('hidden');
      errorAlert.style.display = 'flex';
      const errText = document.getElementById('gmail-login-error-text');
      if (errText) errText.textContent = err.message || 'Error connecting to authentication service.';
    }
  } finally {
    if (spinner) spinner.classList.add('hidden');
    if (btnText) btnText.textContent = 'Send Verification Code';
  }
}
window.handleGmailAuthSubmit = handleGmailAuthSubmit;

async function executeAdminLogin(username, password) {
  const errorAlert = document.getElementById('admin-login-error');
  const errorText = document.getElementById('admin-login-error-text');
  const u = (username || '').toLowerCase().trim();
  const p = (password || '').trim();

  if (!u || !p) {
    if (errorText) errorText.textContent = 'Please enter both your authorized OSAS admin email and password.';
    if (errorAlert) { errorAlert.classList.remove('hidden'); errorAlert.style.display = 'flex'; }
    return false;
  }

  if (!window.SafeTrackAPI) {
    if (errorText) errorText.textContent = 'SafeTrack authentication server is unavailable.';
    if (errorAlert) { errorAlert.classList.remove('hidden'); errorAlert.style.display = 'flex'; }
    return false;
  }

  const res = await SafeTrackAPI.loginAdmin(u, p, ENABLE_2FA_LOGIN);
  if (res && res.error) {
    if (errorText) errorText.textContent = res.detail || 'Invalid administrative email or password.';
    if (errorAlert) { errorAlert.classList.remove('hidden'); errorAlert.style.display = 'flex'; }
    return false;
  }
  if (res && res.require2fa) {
    if (errorAlert) { errorAlert.classList.add('hidden'); errorAlert.style.display = 'none'; }
    open2FAModal(res);
    return true;
  }
  if (res && res.token && (!ENABLE_2FA_LOGIN || res.verified === true)) {
    if (errorAlert) { errorAlert.classList.add('hidden'); errorAlert.style.display = 'none'; }
    setActiveSession(res);
    sessionStorage.setItem(STORAGE_KEY_ACTIVE_TAB, 'home');
    window.location.replace(DASHBOARD_URL);
    return true;
  }

  if (errorText) errorText.textContent = 'Unable to reach SafeTrack authentication service. Start the backend server and try again.';
  if (errorAlert) { errorAlert.classList.remove('hidden'); errorAlert.style.display = 'flex'; }
  return false;
}

function setStudentAuthSubMode(mode = 'signin') {
  const isSignup = mode === 'signup';
  const btnSignIn = document.getElementById('btn-mode-student-signin');
  const btnSignUp = document.getElementById('btn-mode-student-signup');
  const formSignIn = document.getElementById('form-student-login');
  const formSignUp = document.getElementById('form-student-register');
  const formGmail = document.getElementById('form-gmail-login');
  const modeTabs = document.getElementById('student-auth-mode-tabs');

  if (modeTabs) modeTabs.classList.remove('hidden');
  formGmail?.classList.add('hidden');
  document.getElementById('student-login-error')?.classList.add('hidden');
  document.getElementById('student-register-error')?.classList.add('hidden');

  if (btnSignIn) btnSignIn.classList.toggle('active', !isSignup);
  if (btnSignUp) btnSignUp.classList.toggle('active', isSignup);
  if (formSignIn) formSignIn.classList.toggle('hidden', isSignup);
  if (formSignUp) formSignUp.classList.toggle('hidden', !isSignup);
}
window.setStudentAuthSubMode = setStudentAuthSubMode;

function setAdminAuthSubMode(mode = 'signin') {
  const isSignup = mode === 'signup';
  const btnSignIn = document.getElementById('btn-mode-admin-signin');
  const btnSignUp = document.getElementById('btn-mode-admin-signup');
  const formSignIn = document.getElementById('form-admin-login');
  const formSignUp = document.getElementById('form-admin-register');

  document.getElementById('admin-login-error')?.classList.add('hidden');
  document.getElementById('admin-register-error')?.classList.add('hidden');

  if (btnSignIn) btnSignIn.classList.toggle('active', !isSignup);
  if (btnSignUp) btnSignUp.classList.toggle('active', isSignup);
  if (formSignIn) formSignIn.classList.toggle('hidden', isSignup);
  if (formSignUp) formSignUp.classList.toggle('hidden', !isSignup);
}
window.setAdminAuthSubMode = setAdminAuthSubMode;

async function handleStudentRegisterSubmit(event) {
  if (event && event.preventDefault) event.preventDefault();
  const errBox = document.getElementById('student-register-error');
  const errText = document.getElementById('student-register-error-text');
  const submitBtn = document.getElementById('btn-register-student-submit');
  const showRegError = (msg) => {
    if (errText) errText.textContent = msg;
    if (errBox) { errBox.classList.remove('hidden'); errBox.style.display = 'flex'; }
  };
  if (errBox) { errBox.classList.add('hidden'); errBox.style.display = 'none'; }

  const rawId = (document.getElementById('reg-student-id')?.value || '').trim();
  const studentNumber = typeof normalizeStudentNumberFormat === 'function' ? normalizeStudentNumberFormat(rawId) : rawId;
  const studentName = (document.getElementById('reg-student-name')?.value || '').trim();
  const email = (document.getElementById('reg-student-email')?.value || '').trim().toLowerCase();
  const institute = (document.getElementById('reg-student-institute')?.value || '').trim();
  const password = (document.getElementById('reg-student-pass')?.value || '').trim();
  const confirmPassword = (document.getElementById('reg-student-pass-confirm')?.value || '').trim();

  if (!studentNumber || studentNumber.includes('@')) {
    showRegError('Please enter a valid CDM Student Number (e.g. 24-30190).');
    return;
  }
  if (!studentName) {
    showRegError('Full Name is required.');
    return;
  }
  if (!email || !email.includes('@')) {
    showRegError('Please enter a valid Email / Gmail address.');
    return;
  }
  if (!institute) {
    showRegError('Please select your Academic Institute (ICS, IBE, or ITE).');
    return;
  }
  if (password.length < 6) {
    showRegError('Password must be at least 6 characters.');
    return;
  }
  if (password !== confirmPassword) {
    showRegError('Passwords do not match.');
    return;
  }
  if (!window.SafeTrackAPI) {
    showRegError('SafeTrack registration service is unavailable.');
    return;
  }

  if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Creating Student Account...'; }
  try {
    const res = await SafeTrackAPI.registerStudent({
      studentNumber,
      studentName,
      email,
      password,
      institute,
      require2fa: ENABLE_2FA_LOGIN
    });
    if (res && res.error) {
      showRegError(res.detail || 'Could not create student account.');
      return;
    }
    if (res && res.require2fa) {
      open2FAModal(res);
      return;
    }
    if (res && res.token) {
      res.verified = true;
      setActiveSession(res);
      sessionStorage.setItem(STORAGE_KEY_ACTIVE_TAB, 'home');
      window.location.replace(DASHBOARD_URL);
      return;
    }
    showRegError('Registration response invalid. Please try again.');
  } finally {
    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Create Student Account'; }
  }
}
window.handleStudentRegisterSubmit = handleStudentRegisterSubmit;

async function handleAdminRegisterSubmit(event) {
  if (event && event.preventDefault) event.preventDefault();
  const errBox = document.getElementById('admin-register-error');
  const errText = document.getElementById('admin-register-error-text');
  const submitBtn = document.getElementById('btn-register-admin-submit');
  const showRegError = (msg) => {
    if (errText) errText.textContent = msg;
    if (errBox) { errBox.classList.remove('hidden'); errBox.style.display = 'flex'; }
  };
  if (errBox) { errBox.classList.add('hidden'); errBox.style.display = 'none'; }

  const adminAuthCode = (document.getElementById('reg-admin-code')?.value || '').trim();
  const email = (document.getElementById('reg-admin-email')?.value || '').trim().toLowerCase();
  const studentName = (document.getElementById('reg-admin-name')?.value || '').trim();
  const password = (document.getElementById('reg-admin-pass')?.value || '').trim();
  const confirmPassword = (document.getElementById('reg-admin-pass-confirm')?.value || '').trim();

  if (!adminAuthCode) {
    showRegError('Admin Authorization Code is required to enroll an OSAS administrator.');
    return;
  }
  if (!email || !email.includes('@')) {
    showRegError('Please enter a valid Official Admin Email address.');
    return;
  }
  if (!studentName) {
    showRegError('Officer Name / Desk Title is required.');
    return;
  }
  if (password.length < 6) {
    showRegError('Password must be at least 6 characters.');
    return;
  }
  if (password !== confirmPassword) {
    showRegError('Passwords do not match.');
    return;
  }
  if (!window.SafeTrackAPI) {
    showRegError('SafeTrack administrator enrollment service is unavailable.');
    return;
  }

  if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Creating Admin Account...'; }
  try {
    const res = await SafeTrackAPI.registerAdmin({
      email,
      studentName,
      password,
      designation: studentName,
      adminAuthCode,
      require2fa: ENABLE_2FA_LOGIN
    });
    if (res && res.error) {
      showRegError(res.detail || 'Could not create administrator account.');
      return;
    }
    if (res && res.require2fa) {
      open2FAModal(res);
      return;
    }
    if (res && res.token) {
      res.verified = true;
      setActiveSession(res);
      sessionStorage.setItem(STORAGE_KEY_ACTIVE_TAB, 'home');
      window.location.replace(DASHBOARD_URL);
      return;
    }
    showRegError('Administrator registration response invalid. Please try again.');
  } finally {
    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Create Admin Account'; }
  }
}
window.handleAdminRegisterSubmit = handleAdminRegisterSubmit;

function mountStudentDesk(session) {
  const displayStudentId = document.getElementById('student-header-id');
  const profile = typeof getUserProfile === 'function' ? getUserProfile() : null;
  if (displayStudentId && session) {
    let headerId = profile?.studentId || session.studentId || session.student_id || session.studentNumber || session.student_number;
    if (!headerId || headerId.includes('@')) {
      headerId = (session.user && !String(session.user).includes('@')) ? session.user : null;
    }
    displayStudentId.textContent = headerId || 'Student User';
  }
  const curTab = sessionStorage.getItem(STORAGE_KEY_ACTIVE_TAB) || 'home';
  resetTabVisibility('student', curTab);
  if (typeof syncRemoteUserProfile === 'function') syncRemoteUserProfile(true);
  if (typeof startLiveFirestoreProfileSync === 'function') startLiveFirestoreProfileSync();
  if (store && typeof store.syncRemoteCases === 'function') store.syncRemoteCases();
  if (typeof updateNotificationBadges === 'function') updateNotificationBadges();
  if (typeof updateQuickHelpBadge === 'function') updateQuickHelpBadge();
  if (typeof renderStudentTickets === 'function') renderStudentTickets();
  if (typeof renderStudentAppointments === 'function') renderStudentAppointments();
}

function mountAdminDashboard(session) {
  const adminHeaderId = document.getElementById('admin-header-id');
  if (adminHeaderId && session) {
    adminHeaderId.textContent = session.studentName || session.name || session.email || session.user || 'OSAS Admin';
  }
  if (store && typeof store.syncRemoteCases === 'function') store.syncRemoteCases(true);
  if (typeof syncRemoteNotifications === 'function') syncRemoteNotifications();
  if (typeof syncRemoteAppointments === 'function') syncRemoteAppointments();
  if (typeof syncRemoteQuickHelpTickets === 'function') syncRemoteQuickHelpTickets();
  if (typeof syncRemoteGMCRequests === 'function') syncRemoteGMCRequests();
  renderAdminKPIs();
  renderRegistryTable();
  const curTab = sessionStorage.getItem(STORAGE_KEY_ACTIVE_TAB) || 'home';
  resetTabVisibility('admin', curTab);
}

// Main Boot Lifecycle

// ========================================================
// HCI USABILITY MODULES 1, 2, & 3 INTEGRATION
// (Quick Help, System Notifier, Security Audit Log, Appointments)
// ========================================================

const STORAGE_KEY_QUICK_HELP = 'safetrack_quick_help_requests';
const STORAGE_KEY_NOTIFICATIONS = 'safetrack_notifications';
const STORAGE_KEY_AUDIT_LOGS = 'safetrack_audit_logs';
const STORAGE_KEY_APPOINTMENTS = 'safetrack_appointments';

// Revealed Confidential Dockets Set (In-Session Authorization)
const revealedDockets = new Set();
let pendingUnmaskDocketId = null;

// Module 1 State
let currentQHCategory = 'Bullying';

// Module 3 State
let currentAppointmentMode = 'scheduled';
let selectedConsultOffice = 'OSAS Prefect Desk';
let selectedConsultSlot = '08:30 AM - 09:15 AM';

const CONSULT_SLOTS = [
  '08:30 AM - 09:15 AM',
  '09:30 AM - 10:15 AM',
  '10:30 AM - 11:15 AM',
  '01:00 PM - 01:45 PM',
  '02:00 PM - 02:45 PM',
  '03:00 PM - 03:45 PM'
];

// --------------------------------------------------------
// SEED DATA INITIALIZERS
// --------------------------------------------------------
const INITIAL_QUICK_HELP = [
  {
    id: 'QHB-2026-1042',
    category: 'Bullying',
    urgency: 'Urgent',
    location: 'Quadrangle Near Library Walkway',
    description: 'Report of aggressive taunting and group harassment observed after dismissal.',
    isAnonymous: true,
    studentNumber: '24-09075',
    studentName: 'Anonymous Montalbano #4812',
    timestamp: '2026-11-16 09:30 AM',
    status: 'Action in Progress',
    stepIndex: 2
  },
  {
    id: 'QHB-2026-0891',
    category: 'Academic',
    urgency: 'Standard',
    location: 'ICS Computer Lab 2',
    description: 'Urgent request for consultation regarding midterm programming project dispute.',
    isAnonymous: false,
    studentNumber: '24-09075',
    studentName: 'Christian Reyes',
    timestamp: '2026-11-14 02:15 PM',
    status: 'Resolved',
    stepIndex: 3
  }
];

const INITIAL_NOTIFICATIONS = [
  {
    id: 'notif-1',
    targetRole: 'student',
    studentNumber: '24-09075',
    title: 'Docket Status Updated',
    message: 'Docket #CDM-2024-002 status is currently set to Open / Active with Prefect desk.',
    type: 'Status Update',
    timeAgo: '10 mins ago',
    timestamp: Date.now() - 600000,
    read: false,
    targetId: 'CDM-2024-002'
  },
  {
    id: 'notif-2',
    targetRole: 'student',
    studentNumber: '24-09075',
    title: 'Consultation Confirmed',
    message: 'Face-to-face consultation confirmed for Nov 18, 10:00 AM at OSAS Prefect Desk.',
    type: 'Appointment',
    timeAgo: '1 hr ago',
    timestamp: Date.now() - 3600000,
    read: false,
    targetId: 'APT-2026-0814'
  },
  {
    id: 'notif-3',
    targetRole: 'admin',
    studentNumber: null,
    title: 'Urgent Quick Help Dispatched',
    message: 'New bullying incident flagged near library quadrangle [Ref: QHB-2026-1042].',
    type: 'Quick Help',
    timeAgo: '25 mins ago',
    timestamp: Date.now() - 1500000,
    read: false,
    targetId: 'QHB-2026-1042'
  },
  {
    id: 'notif-4',
    targetRole: 'admin',
    studentNumber: null,
    title: 'Walk-In Student Waiting',
    message: 'Walk-in Ticket #W-03 queued for CGCC Room 201 (Peer Dispute).',
    type: 'Walk-In Queue',
    timeAgo: '45 mins ago',
    timestamp: Date.now() - 2700000,
    read: true,
    targetId: 'WALK-IN #W-03'
  }
];

const INITIAL_AUDIT_LOGS = [
  {
    id: 'AUD-2026-0091',
    timestamp: '2026-11-16 10:15:22',
    actor: 'Prefect Desk (Admin)',
    role: 'Administrator',
    actionType: 'Record Viewed',
    category: 'Access / Views',
    targetId: 'CDM-2024-002',
    ip: '127.0.0.1 (Prefect Station)',
    details: 'Viewed Case Dossier and evidentiary logs for docket #CDM-2024-002'
  },
  {
    id: 'AUD-2026-0090',
    timestamp: '2026-11-16 09:45:10',
    actor: 'Prefect Desk (Admin)',
    role: 'Administrator',
    actionType: 'Status Updated',
    category: 'Status Changes',
    targetId: 'CDM-2024-001',
    ip: '127.0.0.1 (Prefect Station)',
    details: 'Case disposition updated to Resolved upon completion of conciliation'
  },
  {
    id: 'AUD-2026-0089',
    timestamp: '2026-11-16 09:30:05',
    actor: 'Student Montalbano',
    role: 'Student Portal',
    actionType: 'New Report Submitted',
    category: 'Intake / Reports',
    targetId: 'QHB-2026-1042',
    ip: '127.0.0.1 (Campus Wi-Fi)',
    details: 'Quick Help request filed (Bullying, Quadrangle Near Library Walkway)'
  },
  {
    id: 'AUD-2026-0088',
    timestamp: '2026-11-16 09:15:40',
    actor: 'Prefect Desk (Admin)',
    role: 'Administrator',
    actionType: 'Appointment Approved',
    category: 'Appointments',
    targetId: 'APT-2026-0814',
    ip: '127.0.0.1 (Prefect Station)',
    details: 'Confirmed face-to-face consultation booking for 2026-11-18 10:00 AM'
  },
  {
    id: 'AUD-2026-0087',
    timestamp: '2026-11-16 08:50:11',
    actor: 'Prefect Desk (Admin)',
    role: 'Administrator',
    actionType: 'Walk-In Called',
    category: 'Appointments',
    targetId: 'WALK-IN #W-02',
    ip: '127.0.0.1 (Prefect Station)',
    details: 'Dispatched next queue ticket #W-02 to OSAS Prefect Desk'
  }
];

const INITIAL_APPOINTMENTS = [
  {
    id: 'APT-2026-0814',
    type: 'Face-to-Face',
    office: 'OSAS Prefect Desk',
    category: 'Disciplinary Conciliation & Appeal',
    date: '2026-11-18',
    slot: '10:00 AM - 10:45 AM',
    studentNumber: '24-09075',
    studentName: 'Student Montalbano',
    notes: 'Preliminary case conciliation regarding Docket #CDM-2024-002.',
    status: 'Confirmed',
    created: '2026-11-15 03:20 PM'
  },
  {
    id: 'APT-2026-0815',
    type: 'Face-to-Face',
    office: 'CGCC Room 201',
    category: 'Restorative Guidance Session',
    date: '2026-11-19',
    slot: '02:00 PM - 02:45 PM',
    studentNumber: '24-09075',
    studentName: 'Student Montalbano',
    notes: 'Mental health and wellness check-in.',
    status: 'Pending',
    created: '2026-11-16 08:30 AM'
  },
  {
    id: 'APT-2026-0810',
    type: 'Face-to-Face',
    office: 'OSAS Prefect Desk',
    category: 'Clearance & Good Moral Inquiries',
    date: '2026-11-16',
    slot: '01:00 PM - 01:45 PM',
    studentNumber: '22-01492',
    studentName: 'Christian Reyes',
    notes: 'Good moral clearance verification review.',
    status: 'Pending',
    created: '2026-11-16 09:15 AM'
  },
  {
    id: 'WALK-IN #W-02',
    type: 'Walk-In',
    office: 'OSAS Prefect Desk',
    category: 'Emergency Clearance Signing',
    date: '2026-11-16',
    slot: 'Immediate Walk-In',
    studentNumber: '21-00213',
    studentName: 'Mark Joseph Villanueva',
    notes: 'Walk-in inquiry regarding workshop equipment restitution hold.',
    status: 'Serving',
    created: '2026-11-16 10:00 AM',
    queueNumber: 'W-02'
  },
  {
    id: 'WALK-IN #W-03',
    type: 'Walk-In',
    office: 'CGCC Room 201',
    category: 'Peer Dispute Mediation',
    date: '2026-11-16',
    slot: 'Immediate Walk-In',
    studentNumber: '24-03912',
    studentName: 'Alyssa Marie Flores',
    notes: 'Walk-in guidance consultation.',
    status: 'Waiting',
    created: '2026-11-16 10:15 AM',
    queueNumber: 'W-03'
  },
  {
    id: 'WALK-IN #W-04',
    type: 'Walk-In',
    office: 'OSAS Prefect Desk',
    category: 'Student Welfare',
    date: '2026-11-16',
    slot: 'Immediate Walk-In',
    studentNumber: '24-09075',
    studentName: 'Student Montalbano',
    notes: 'Walk-in ticket claimed by student.',
    status: 'Waiting',
    created: '2026-11-16 10:20 AM',
    queueNumber: 'W-04'
  }
];

// Helper to seed localStorage cleanly (demo seed strictly restricted to Admin sessions)
function ensureSeedStorage(key, initialData) {
  const allowSeed = isSeedAllowedForSession();
  const fallback = allowSeed ? initialData : [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      localStorage.setItem(key, JSON.stringify(fallback));
      return fallback;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || (allowSeed && parsed.length === 0)) {
      localStorage.setItem(key, JSON.stringify(fallback));
      return fallback;
    }
    return parsed;
  } catch (e) {
    localStorage.setItem(key, JSON.stringify(fallback));
    return fallback;
  }
}


// ========================================================
// 1. QUICK HELP BUTTON & REQUEST TRACKER ENGINE
// ========================================================
function getQuickHelpRequests() {
  return ensureSeedStorage(STORAGE_KEY_QUICK_HELP, INITIAL_QUICK_HELP);
}

function saveQuickHelpRequests(items) {
  localStorage.setItem(STORAGE_KEY_QUICK_HELP, JSON.stringify(items));
}

let _lastQHSyncTs = 0;
async function syncRemoteQuickHelpTickets(force = false) {
  try {
    const session = typeof getActiveSession === 'function' ? getActiveSession() : getRawStoredSessionSafe();
    if (!window.SafeTrackAPI || typeof SafeTrackAPI.fetchQuickHelpTickets !== 'function' || !isDashboardPageDOM() || !session) return;
    const now = Date.now();
    if (!force && (now - _lastQHSyncTs) < 15000) return;

    const isStudent = typeof isStudentSession === 'function' ? isStudentSession(session) : false;
    const stuNum = String(session.studentNumber || session.student_number || '').trim();
    if (isStudent && stuNum.toUpperCase() === 'ANONYMOUS') return;

    _lastQHSyncTs = now;
    const remote = await SafeTrackAPI.fetchQuickHelpTickets(null, isStudent && stuNum ? stuNum : null);
    if (!Array.isArray(remote)) return;

    const local = getQuickHelpRequests();
    const map = new Map(local.map((t) => [t.id, t]));
    let changed = false;

    for (const rt of remote) {
      const mapped = {
        id: rt.id,
        category: rt.category || 'Immediate Assistance',
        urgency: rt.urgency || 'Urgent',
        location: rt.location || 'Campus Grounds',
        description: rt.description || '',
        isAnonymous: Boolean(rt.isAnonymous || rt.is_anonymous),
        studentNumber: rt.studentNumber || rt.student_number || '',
        studentName: rt.studentName || rt.student_name || 'Student',
        timestamp: (rt.createdAt || rt.created_at || '').slice(0, 16).replace('T', ' ') || 'Recent',
        status: rt.status || 'Submitted',
        stepIndex: typeof rt.stepIndex === 'number' ? rt.stepIndex : (typeof rt.step_index === 'number' ? rt.step_index : 0),
        chatThreadId: rt.chatThreadId || rt.chat_thread_id || null,
        responderNotes: rt.responderNotes || rt.responder_notes || ''
      };
      const existing = map.get(mapped.id);
      if (!existing) {
        local.unshift(mapped);
        map.set(mapped.id, mapped);
        changed = true;
      } else if (existing.stepIndex !== mapped.stepIndex || existing.status !== mapped.status) {
        Object.assign(existing, mapped);
        changed = true;
      }
    }

    if (changed) {
      saveQuickHelpRequests(local);
      updateQuickHelpBadge();
      if (typeof renderQuickHelpTracker === 'function') renderQuickHelpTracker();
    }
    if (typeof renderAdminSOSDispatch === 'function') renderAdminSOSDispatch();
  } catch (e) {
    console.warn('[SafeTrack] Remote Quick Help sync error:', e);
  }
}
window.syncRemoteQuickHelpTickets = syncRemoteQuickHelpTickets;

function renderAdminSOSDispatch() {
  const container = document.getElementById('admin-sos-dispatch-list');
  const badge = document.getElementById('admin-sos-count-badge');
  if (!container) return;

  const allReqs = getQuickHelpRequests();
  const activeCount = allReqs.filter((r) => (r.stepIndex || 0) < 3 && r.status !== 'Resolved' && r.status !== 'Completed').length;
  if (badge) {
    badge.textContent = `${activeCount} Active Alert${activeCount === 1 ? '' : 's'}`;
  }

  if (allReqs.length === 0) {
    container.innerHTML = `<p class="text-xs text-slate-500 py-4 text-center">No Quick Help (SOS) alerts recorded.</p>`;
    return;
  }

  const stepLabels = ['Submitted', 'Reviewed by OSAS', 'Action in Progress', 'Resolved'];
  container.innerHTML = allReqs.slice(0, 6).map((req) => {
    const idx = typeof req.stepIndex === 'number' ? req.stepIndex : 0;
    const isUrgent = (req.urgency || '').toLowerCase() === 'urgent';
    const isResolved = idx >= 3 || req.status === 'Resolved' || req.status === 'Completed';
    return `
      <div class="p-4 rounded-xl border ${isUrgent && !isResolved ? 'border-rose-500/40 bg-rose-500/5' : 'border-slate-200 dark:border-[#1e293b] bg-slate-50 dark:bg-[#070d1a]'} flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div class="space-y-1 min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-mono text-xs font-bold text-blue-500">${escapeHtml(req.id)}</span>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${isUrgent ? 'bg-rose-500/15 text-rose-500 border border-rose-500/30' : 'bg-blue-500/15 text-blue-500 border border-blue-500/30'}">${escapeHtml(req.urgency || 'Standard')}</span>
            <span class="text-xs font-bold text-[#0F172A] dark:text-white">${escapeHtml(req.category)}</span>
            <span class="text-[11px] font-mono text-slate-400">${escapeHtml(stepLabels[idx] || req.status || 'Submitted')}</span>
          </div>
          <p class="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">${escapeHtml(req.description)}</p>
          <div class="text-[11px] text-slate-500 dark:text-slate-400">
            Student: <strong class="text-slate-700 dark:text-slate-200">${escapeHtml(req.studentName)}</strong> &bull; Location: ${escapeHtml(req.location)}
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2 shrink-0">
          ${!isResolved ? `
            <button type="button" onclick="adminAdvanceSOS('${escapeHtml(req.id)}', ${Math.min(3, idx + 1)})" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer transition">
              Advance Step (${stepLabels[Math.min(3, idx + 1)]})
            </button>
          ` : `<span class="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 text-xs font-bold">Resolved ✓</span>`}
          <button type="button" onclick="adminEscalateSOSToChat('${escapeHtml(req.id)}')" class="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-600 text-white text-xs font-semibold cursor-pointer transition">
            Open Chat
          </button>
        </div>
      </div>
    `;
  }).join('');
}
window.renderAdminSOSDispatch = renderAdminSOSDispatch;

async function adminAdvanceSOS(ticketId, nextStep) {
  const stepLabels = ['Submitted', 'Reviewed by OSAS', 'Action in Progress', 'Resolved'];
  const allReqs = getQuickHelpRequests();
  const req = allReqs.find((r) => r.id === ticketId);
  if (!req) return;
  req.stepIndex = nextStep;
  req.status = stepLabels[nextStep] || 'Action in Progress';
  saveQuickHelpRequests(allReqs);

  if (window.SafeTrackAPI && typeof SafeTrackAPI.updateQuickHelpTicket === 'function') {
    await SafeTrackAPI.updateQuickHelpTicket(ticketId, { stepIndex: nextStep, status: req.status });
  }
  showSafeTrackToast('SOS Ticket Updated', `${ticketId} advanced to "${req.status}".`, 'success');
  renderAdminSOSDispatch();
  if (typeof renderQuickHelpTracker === 'function') renderQuickHelpTracker();
}
window.adminAdvanceSOS = adminAdvanceSOS;

async function adminEscalateSOSToChat(ticketId) {
  let targetThreadId = ticketId;
  if (window.SafeTrackAPI && typeof SafeTrackAPI.escalateQuickHelpToChat === 'function') {
    const res = await SafeTrackAPI.escalateQuickHelpToChat(ticketId);
    if (res && (res.threadId || res.thread_id)) {
      targetThreadId = res.threadId || res.thread_id;
    }
  }
  activeThreadId = targetThreadId;
  switchAdminTab('messages');
}
window.adminEscalateSOSToChat = adminEscalateSOSToChat;

function openQuickHelpModal() {
  const modal = document.getElementById('modal-quick-help');
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
  }
  switchQuickHelpTab('submit');
  updateQuickHelpBadge();
}
window.openQuickHelpModal = openQuickHelpModal;

function closeQuickHelpModal() {
  const modal = document.getElementById('modal-quick-help');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
}
window.closeQuickHelpModal = closeQuickHelpModal;

function switchQuickHelpTab(tab) {
  const btnSubmit = document.getElementById('btn-qh-tab-submit');
  const btnTrack = document.getElementById('btn-qh-tab-track');
  const paneSubmit = document.getElementById('pane-qh-submit');
  const paneTrack = document.getElementById('pane-qh-track');

  if (tab === 'track') {
    btnTrack?.classList.remove('bg-[#070d1a]', 'text-slate-400', 'border', 'border-[#16233b]');
    btnTrack?.classList.add('qh-tab-active', 'bg-[#2563eb]', 'text-white', 'font-bold', 'shadow-[0_4px_16px_rgba(37,99,235,0.35)]');
    btnTrack?.setAttribute('aria-selected', 'true');
    btnSubmit?.classList.remove('qh-tab-active', 'bg-[#2563eb]', 'text-white', 'font-bold', 'shadow-[0_4px_16px_rgba(37,99,235,0.35)]');
    btnSubmit?.classList.add('bg-[#070d1a]', 'text-slate-400');
    btnSubmit?.setAttribute('aria-selected', 'false');

    paneSubmit?.classList.add('hidden');
    if (paneSubmit) paneSubmit.style.display = 'none';
    paneTrack?.classList.remove('hidden');
    if (paneTrack) paneTrack.style.display = 'block';

    renderQuickHelpTracker();
  } else {
    btnSubmit?.classList.remove('bg-[#070d1a]', 'text-slate-400', 'border', 'border-[#16233b]');
    btnSubmit?.classList.add('qh-tab-active', 'bg-[#2563eb]', 'text-white', 'font-bold', 'shadow-[0_4px_16px_rgba(37,99,235,0.35)]');
    btnSubmit?.setAttribute('aria-selected', 'true');
    btnTrack?.classList.remove('qh-tab-active', 'bg-[#2563eb]', 'text-white', 'font-bold', 'shadow-[0_4px_16px_rgba(37,99,235,0.35)]');
    btnTrack?.classList.add('bg-[#070d1a]', 'text-slate-400');
    btnTrack?.setAttribute('aria-selected', 'false');

    paneTrack?.classList.add('hidden');
    if (paneTrack) paneTrack.style.display = 'none';
    paneSubmit?.classList.remove('hidden');
    if (paneSubmit) paneSubmit.style.display = 'block';
  }
}
window.switchQuickHelpTab = switchQuickHelpTab;

function selectQuickHelpCategory(catName, cardEl) {
  currentQHCategory = catName;
  document.querySelectorAll('.qh-category-card').forEach((card) => {
    card.classList.remove('selected');
    card.style.border = '';
    card.style.background = '';
    const chk = card.querySelector('.check-indicator');
    if (chk) {
      chk.classList.add('hidden');
      chk.classList.remove('flex');
    }
  });
  if (cardEl) {
    cardEl.classList.add('selected');
    const chk = cardEl.querySelector('.check-indicator');
    if (chk) {
      chk.classList.remove('hidden');
      chk.classList.add('flex');
    }
  }
}
window.selectQuickHelpCategory = selectQuickHelpCategory;

async function submitQuickHelpRequest() {
  const locationInput = document.getElementById('qh-input-location');
  const descInput = document.getElementById('qh-input-desc');
  const isAnonCheck = document.getElementById('qh-check-anonymous');
  const urgencyRadio = document.querySelector('input[name="qh-urgency"]:checked');

  const loc = (locationInput?.value || '').trim() || 'Campus Grounds / Main Quadrangle';
  const desc = (descInput?.value || '').trim();
  const urgency = urgencyRadio?.value || 'Standard';
  const isAnon = isAnonCheck ? isAnonCheck.checked : false;

  if (!desc) {
    showSafeTrackToast('Description Required', 'Please provide a brief description of the situation so OSAS can provide proper assistance.', 'warning');
    descInput?.focus();
    return;
  }

  const session = getActiveSession();
  const acctIdentity = getAccountOwnerIdentity(session);
  const profile = typeof getUserProfile === 'function' ? getUserProfile() : null;
  const studentNum = profile?.studentId || session?.studentId || session?.studentNumber || acctIdentity.studentNumber || '';
  const studentName = isAnon ? 'Anonymous Montalbano #4812' : (session?.studentName || 'Student Montalbano');

  let refCode = 'QHB-2026-' + Math.floor(1000 + Math.random() * 9000);
  const now = new Date();
  const timeStr = now.toLocaleDateString() + ' ' + now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const newRequest = {
    id: refCode,
    category: currentQHCategory || 'Bullying',
    urgency: urgency,
    location: loc,
    description: desc,
    isAnonymous: isAnon,
    studentNumber: studentNum,
    actualStudentNumber: studentNum,
    studentName: studentName,
    ownerEmail: acctIdentity.email || '',
    reporterAccountId: acctIdentity.accountId || '',
    institute: session?.institute || 'ICS',
    timestamp: timeStr,
    status: 'Submitted',
    stepIndex: 0
  };

  if (window.SafeTrackAPI && typeof SafeTrackAPI.submitQuickHelp === 'function') {
    const remoteTicket = await SafeTrackAPI.submitQuickHelp(newRequest);
    if (remoteTicket && remoteTicket.id) {
      refCode = remoteTicket.id;
      newRequest.id = refCode;
      newRequest.studentName = remoteTicket.studentName || newRequest.studentName;
    }
  }

  const allReqs = getQuickHelpRequests().filter((r) => r.id !== refCode);
  allReqs.unshift(newRequest);
  saveQuickHelpRequests(allReqs);
  if (typeof renderAdminSOSDispatch === 'function') renderAdminSOSDispatch();

  // Link to OSAS Chat thread so student & OSAS can communicate directly
  const chatThread = {
    threadId: refCode,
    title: `[Quick Help] ${newRequest.category} - ${refCode}`,
    docket: refCode,
    classification: `Quick Help: ${newRequest.category}`,
    status: 'Open / Active',
    participant: studentName,
    studentNumber: studentNum,
    actualStudentNumber: studentNum,
    actualStudentName: session?.studentName || 'Student Montalbano',
    studentName: studentName,
    ownerEmail: acctIdentity.email || '',
    reporterAccountId: acctIdentity.accountId || '',
    institute: session?.institute || 'ICS',
    isAnonymous: isAnon,
    isAnonymousToPublic: isAnon,
    maskedAlias: isAnon ? 'Anonymous Montalbano #4812' : null,
    unreadCount: 0,
    lastUpdate: 'Just now',
    lastDate: 'Today',
    location: loc,
    referral: urgency === 'Urgent' ? 'Immediate OSAS Intervention' : 'Standard Student Assistance',
    sanctions: 'Under immediate intake assessment.',
    messages: [
      {
        id: 'msg-qh-' + Date.now(),
        sender: 'student',
        senderName: studentName,
        role: 'Student',
        type: 'text',
        text: `🆘 [QUICK HELP DISPATCH - ${refCode}]\nCategory: ${newRequest.category} (${urgency})\nLocation: ${loc}\n\nDescription: ${desc}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        date: 'Today',
        status: 'delivered'
      },
      {
        id: 'msg-qh-ack-' + Date.now(),
        sender: 'osa',
        senderName: 'Office of Student Affairs',
        role: 'OSAS Duty Officer',
        type: 'text',
        text: `Official acknowledgment: Quick Help request ${refCode} received. A guidance officer has been assigned to monitor your case.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        date: 'Today',
        status: 'delivered'
      }
    ]
  };
  store.createThread(chatThread);

  // Trigger Notifications & Audit Log
  addSystemNotification({
    targetRole: 'student',
    studentNumber: studentNum,
    title: 'Quick Help Request Transmitted',
    message: `Your Quick Help ticket [${refCode}] was sent to the OSAS Duty Desk.`,
    type: 'Quick Help',
    targetId: refCode
  });

  addSystemNotification({
    targetRole: 'admin',
    studentNumber: null,
    title: `Quick Help Alert (${urgency})`,
    message: `New request: ${newRequest.category} at ${loc} [${refCode}].`,
    type: 'Quick Help',
    targetId: refCode
  });

  logAuditAction(
    'New Report Submitted',
    studentName,
    'Student Portal',
    refCode,
    `Quick Help Request filed (${newRequest.category}, Urgency: ${urgency}, Loc: ${loc})`
  );

  showSafeTrackToast(
    'Quick Help Transmitted',
    `Request ${refCode} successfully routed to OSAS Duty Officer.`,
    urgency === 'Urgent' ? 'warning' : 'success'
  );

  // Clear inputs
  if (descInput) descInput.value = '';
  if (locationInput) locationInput.value = '';

  // Switch to Track tab to see the visual stepper
  switchQuickHelpTab('track');
  updateQuickHelpBadge();
}
window.submitQuickHelpRequest = submitQuickHelpRequest;

function updateQuickHelpBadge() {
  const session = getActiveSession();
  const cleanId = (session?.studentNumber || '').trim().toUpperCase();
  const allReqs = getQuickHelpRequests();
  const myCount = allReqs.filter((r) => {
    const rStu = (r.studentNumber || r.student_number || '').trim().toUpperCase();
    const rAct = (r.actualStudentNumber || r.actual_student_number || '').trim().toUpperCase();
    if (!cleanId) return false;
    if (cleanId === 'ANONYMOUS') return rStu === 'ANONYMOUS' || Boolean(r.isAnonymous);
    return rStu === cleanId || rAct === cleanId;
  }).length;

  const badge = document.getElementById('badge-qh-track-count');
  if (badge) badge.textContent = String(myCount);
}

function renderQuickHelpTracker() {
  const container = document.getElementById('qh-tracking-list');
  if (!container) return;

  const session = getActiveSession();
  const cleanId = (session?.studentNumber || '').trim().toUpperCase();
  const allReqs = getQuickHelpRequests();
  const myReqs = allReqs.filter((r) => {
    const rStu = (r.studentNumber || r.student_number || '').trim().toUpperCase();
    const rAct = (r.actualStudentNumber || r.actual_student_number || '').trim().toUpperCase();
    if (!cleanId) return false;
    if (cleanId === 'ANONYMOUS') return rStu === 'ANONYMOUS' || Boolean(r.isAnonymous);
    return rStu === cleanId || rAct === cleanId;
  });

  if (myReqs.length === 0) {
    container.innerHTML = `
      <div class="text-center py-8 text-slate-500 bg-[#070d1a] rounded-2xl border border-[#1e293b]">
        <div class="size-10 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center mx-auto mb-2 shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/></svg></div>
        <div class="text-xs font-semibold text-slate-400">No Quick Help requests submitted yet.</div>
        <div class="text-[11px] text-slate-500 mt-1">When you submit an immediate concern, track real-time resolution progress here.</div>
      </div>
    `;
    return;
  }

  const steps = ['Submitted', 'Reviewed by OSAS', 'Action in Progress', 'Resolved'];

  container.innerHTML = myReqs.map((req) => {
    const stepIdx = typeof req.stepIndex === 'number' ? req.stepIndex : 0;
    const isUrgent = req.urgency === 'Urgent';

    const stepperHtml = steps.map((stepName, idx) => {
      const isCompleted = idx < stepIdx;
      const isCurrent = idx === stepIdx;

      let circleClass = 'qh-step-pending bg-slate-200 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-bold';
      let textClass = 'text-slate-700 dark:text-slate-400 font-medium';
      let icon = idx + 1;

      if (isCompleted) {
        circleClass = 'bg-emerald-600 border-emerald-500 text-white font-bold';
        textClass = 'text-emerald-700 dark:text-emerald-400 font-semibold';
        icon = '✓';
      } else if (isCurrent) {
        circleClass = 'bg-blue-600 border-blue-400 text-white font-bold shadow-[0_0_12px_rgba(37,99,235,0.6)] animate-pulse';
        textClass = 'text-blue-600 dark:text-blue-300 font-bold';
      }

      return `
        <div class="flex-1 flex flex-col items-center text-center relative z-10">
          <div class="size-7 rounded-full border-2 flex items-center justify-center text-xs ${circleClass}">
            ${icon}
          </div>
          <span class="text-[10px] mt-1.5 leading-tight ${textClass}">${stepName}</span>
        </div>
      `;
    }).join('');

    return `
      <div class="qh-track-card p-4 rounded-2xl bg-white dark:bg-[#070d1a] border border-slate-200 dark:border-[#1e293b] space-y-3.5 shadow-md">
        <!-- Header -->
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="font-mono text-xs font-bold text-blue-400">${escapeHtml(req.id)}</span>
            <span class="text-[10px] font-semibold px-2.5 py-0.5 rounded-full ${isUrgent ? 'bg-red-500/20 text-red-700 dark:text-red-300 border border-red-500/30 font-bold' : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 font-semibold'}">${escapeHtml(req.urgency)}</span>
            <span class="text-[10px] px-2 py-0.5 rounded bg-blue-500/10 text-blue-300 border border-blue-500/20">${escapeHtml(req.category)}</span>
          </div>
          <span class="text-[11px] text-slate-400">${escapeHtml(req.timestamp)}</span>
        </div>

        <p class="text-xs text-slate-300 leading-relaxed">${escapeHtml(req.description)}</p>
        <div class="text-[11px] text-slate-500 flex items-center gap-1"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg> <span>${escapeHtml(req.location)}</span> ${req.isAnonymous ? '• <span class="text-blue-400">Identity Protected</span>' : ''}</div>

        <!-- 4-Step Progress Stepper (Visibility of System Status) -->
        <div class="py-2.5 px-3 bg-[#0c1425] rounded-xl border border-[#16233b] relative">
          <div class="flex items-center justify-between relative">
            <div class="absolute left-6 right-6 top-3.5 h-0.5 bg-slate-800 -z-0"></div>
            ${stepperHtml}
          </div>
        </div>

        <!-- 1-Click Action to OSAS Chat -->
        <div class="flex items-center justify-between pt-2 border-t border-[#16233b]">
          <span class="text-[11px] text-slate-400">Current Status: <strong class="text-white">${escapeHtml(req.status)}</strong></span>
          <button onclick="openQuickHelpInChat('${escapeHtml(req.id)}')"
            class="px-3.5 py-1.5 rounded-xl bg-[#2563eb] hover:bg-blue-600 text-white text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 shadow-[0_4px_12px_rgba(37,99,235,0.3)]">
            <svg class="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            <span>Open in OSAS Chat</span>
          </button>
        </div>
      </div>
    `;
  }).join('');
}
window.renderQuickHelpTracker = renderQuickHelpTracker;

function openQuickHelpInChat(reqId) {
  closeQuickHelpModal();
  switchStudentTab('messages');
  if (typeof activeThreadId !== 'undefined') {
    activeThreadId = reqId;
  }
  renderInstagramDMHub('student-messaging-container', 'student');
}
window.openQuickHelpInChat = openQuickHelpInChat;

// Keyboard shortcut: Alt+Q for Quick Help
window.addEventListener('keydown', (e) => {
  if (e.altKey && (e.key === 'q' || e.key === 'Q')) {
    e.preventDefault();
    openQuickHelpModal();
  }
});

// ========================================================
// 2. SYSTEM NOTIFIER, CONFIDENTIALITY & AUDIT LOG ENGINE
// ========================================================
function classifyNotificationRole(n) {
  const raw = (n.targetRole || n.target_role || 'student').toLowerCase();
  if (raw === 'admin' || raw === 'prefect' || raw === 'guidance') return 'admin';
  if (raw === 'student') return 'student';
  // Legacy 'all' items that carry a studentNumber or 2nd-person student wording stay student-only
  if (n.studentNumber || /^(Your |You )/i.test(n.message || '')) return 'student';
  return 'broadcast';
}

function getNotifications(role, studentNumber) {
  const all = ensureSeedStorage(STORAGE_KEY_NOTIFICATIONS, INITIAL_NOTIFICATIONS);
  if (!role) return all;
  const cleanStu = (studentNumber || '').trim().toUpperCase();

  return all.filter((n) => {
    const effRole = classifyNotificationRole(n);
    if (role === 'admin') {
      return effRole === 'admin' || effRole === 'broadcast';
    }
    // Student View: strictly student notifications addressed to this student (or explicit announcements)
    if (effRole === 'admin') return false;
    const nStu = (n.studentNumber || n.student_number || '').trim().toUpperCase();
    if (!cleanStu || cleanStu === 'ANONYMOUS') {
      return nStu === 'ANONYMOUS';
    }
    if (nStu) return nStu === cleanStu;
    return effRole === 'broadcast';
  });
}

function addSystemNotification(notif) {
  const all = ensureSeedStorage(STORAGE_KEY_NOTIFICATIONS, INITIAL_NOTIFICATIONS);
  const newNotif = {
    id: 'notif-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
    timestamp: Date.now(),
    timeAgo: 'Just now',
    read: false,
    ...notif
  };
  all.unshift(newNotif);
  localStorage.setItem(STORAGE_KEY_NOTIFICATIONS, JSON.stringify(all));
  updateNotificationBadges();

  if (window.SafeTrackAPI && typeof SafeTrackAPI.createNotification === 'function') {
    SafeTrackAPI.createNotification(newNotif).then((remote) => {
      if (remote && remote.id) {
        newNotif.remoteId = remote.id;
        localStorage.setItem(STORAGE_KEY_NOTIFICATIONS, JSON.stringify(all));
      }
    }).catch(() => { });
  }
  return newNotif;
}
window.addSystemNotification = addSystemNotification;

let _lastNotifSyncTs = 0;
async function syncRemoteNotifications(force = false) {
  try {
    const session = typeof getActiveSession === 'function' ? getActiveSession() : getRawStoredSessionSafe();
    if (!window.SafeTrackAPI || typeof SafeTrackAPI.fetchNotifications !== 'function' || !isDashboardPageDOM() || !session) return;
    const now = Date.now();
    if (!force && (now - _lastNotifSyncTs) < 15000) return;

    const roleType = (session?.roleType || '').toLowerCase();
    const isAdmin = roleType === 'admin' || roleType === 'guidance' || roleType === 'prefect';
    const rawStuNum = String(session?.studentNumber || session?.student_number || '').trim();
    const validStudentNum = rawStuNum && !/prefect/i.test(rawStuNum) ? rawStuNum : null;
    if (!isAdmin && (!validStudentNum || validStudentNum.toUpperCase() === 'ANONYMOUS')) return;

    _lastNotifSyncTs = now;
    // Fetch strictly role-separated notifications
    const batches = isAdmin
      ? [{ targetRole: 'admin', studentNum: null }]
      : [{ targetRole: 'student', studentNum: validStudentNum }];

    const all = ensureSeedStorage(STORAGE_KEY_NOTIFICATIONS, INITIAL_NOTIFICATIONS);
    const seen = new Set(all.map((n) => n.remoteId || n.id));
    let changed = false;

    for (const batch of batches) {
      const remoteItems = await SafeTrackAPI.fetchNotifications(batch.targetRole, batch.studentNum);
      if (!Array.isArray(remoteItems)) continue;

      for (const rn of remoteItems) {
        const rid = rn.id;
        const rawRole = rn.targetRole || rn.target_role || batch.targetRole;
        const existing = all.find((n) => n.id === rid || n.remoteId === rid || (n.targetId && n.targetId === rn.targetId && n.title === rn.title && classifyNotificationRole(n) === rawRole));
        if (!existing && !seen.has(rid)) {
          all.unshift({
            id: rid,
            remoteId: rid,
            targetRole: rawRole,
            studentNumber: rn.studentNumber || rn.student_number || null,
            title: rn.title || 'System Notification',
            message: rn.message || '',
            type: rn.type || 'Status Update',
            targetId: rn.targetId || rn.target_id || null,
            read: Boolean(rn.read),
            timestamp: Date.parse(rn.createdAt || rn.created_at || '') || Date.now(),
            timeAgo: (rn.createdAt || rn.created_at || '').slice(0, 16).replace('T', ' ') || 'Recent'
          });
          seen.add(rid);
          changed = true;
        } else if (existing && rn.read && !existing.read) {
          existing.read = true;
          changed = true;
        }
      }
    }

    if (changed) {
      localStorage.setItem(STORAGE_KEY_NOTIFICATIONS, JSON.stringify(all));
      updateNotificationBadges();
    }
  } catch (e) {
    console.warn('[SafeTrack] Remote notifications sync error:', e);
  }
}
window.syncRemoteNotifications = syncRemoteNotifications;

function showSafeTrackToast(title, message, type = 'info', duration = 4000) {
  const container = document.getElementById('safetrack-toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  const typeIcons = {
    success: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>',
    error: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    warning: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    info: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>'
  };
  const typeStyles = {
    success: 'border-emerald-500/40 bg-[#0c1425] text-white shadow-[0_8px_25px_rgba(16,185,129,0.25)]',
    error: 'border-red-500/40 bg-[#0c1425] text-white shadow-[0_8px_25px_rgba(239,68,68,0.25)]',
    warning: 'border-amber-500/40 bg-[#0c1425] text-white shadow-[0_8px_25px_rgba(245,158,11,0.25)]',
    info: 'border-blue-500/40 bg-[#0c1425] text-white shadow-[0_8px_25px_rgba(37,99,235,0.25)]'
  };
  const iconColors = {
    success: 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40',
    error: 'bg-red-500/20 text-red-400 border border-red-500/40',
    warning: 'bg-amber-500/20 text-amber-400 border border-amber-500/40',
    info: 'bg-blue-500/20 text-blue-400 border border-blue-500/40'
  };

  const formattedMessage = escapeHtml(message).replace(
    /#([A-Z0-9-]+)/g,
    '<strong class="font-mono font-bold text-blue-500 dark:text-blue-300 bg-blue-500/10 px-1.5 py-0.5 rounded">#$1</strong>'
  );

  toast.className = `safetrack-toast safetrack-toast-${type} p-4.5 rounded-2xl border ${typeStyles[type] || typeStyles.info} flex items-start gap-3.5 pointer-events-auto toast-animate-in transition-all`;
  toast.innerHTML = `
    <div class="size-8 rounded-xl flex items-center justify-center text-sm shrink-0 font-bold ${iconColors[type] || iconColors.info}">
      ${typeIcons[type] || '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>'}
    </div>
    <div class="flex-1 min-w-0 pr-2">
      <div class="toast-title font-bold text-[15px] text-white leading-snug">${escapeHtml(title)}</div>
      <div class="toast-message text-[13.5px] text-slate-300 mt-1 leading-relaxed">${formattedMessage}</div>
    </div>
    <button type="button" aria-label="Close notification" class="toast-close-btn text-slate-400 hover:text-white p-1.5 rounded-lg text-sm cursor-pointer leading-none">&times;</button>
  `;

  const closeBtn = toast.querySelector('button');
  const dismiss = () => {
    toast.classList.remove('toast-animate-in');
    toast.classList.add('toast-animate-out');
    setTimeout(() => {
      toast.remove();
    }, 300);
  };

  closeBtn?.addEventListener('click', dismiss);
  container.appendChild(toast);

  if (duration > 0) {
    setTimeout(dismiss, duration);
  }
}
window.showSafeTrackToast = showSafeTrackToast;

function toggleNotificationDropdown(role, e) {
  if (e && typeof e.stopPropagation === 'function') {
    e.stopPropagation();
  } else if (typeof window !== 'undefined' && window.event && typeof window.event.stopPropagation === 'function') {
    window.event.stopPropagation();
  }

  const dropdownId = role === 'admin' ? 'dropdown-notifications-admin' : 'dropdown-notifications-student';
  const dropdown = document.getElementById(dropdownId);
  if (!dropdown) return;

  // Also close the other role's dropdown if open
  const otherDropdownId = role === 'admin' ? 'dropdown-notifications-student' : 'dropdown-notifications-admin';
  const otherDropdown = document.getElementById(otherDropdownId);
  if (otherDropdown) {
    otherDropdown.classList.add('hidden');
    otherDropdown.style.display = 'none';
  }

  const isHidden = dropdown.classList.contains('hidden') || dropdown.style.display === 'none';
  if (isHidden) {
    renderNotificationDropdown(role);
    if (typeof syncRemoteNotifications === 'function') {
      syncRemoteNotifications().then(() => renderNotificationDropdown(role));
    }
    dropdown.classList.remove('hidden');
    dropdown.style.display = 'block';

    const handleOutsideClick = (evt) => {
      if (!dropdown.contains(evt.target) && !evt.target.closest(`#btn-notifications-${role}`)) {
        dropdown.classList.add('hidden');
        dropdown.style.display = 'none';
        document.removeEventListener('click', handleOutsideClick);
      }
    };
    setTimeout(() => {
      document.removeEventListener('click', handleOutsideClick);
      document.addEventListener('click', handleOutsideClick);
    }, 10);
  } else {
    dropdown.classList.add('hidden');
    dropdown.style.display = 'none';
  }
}
window.toggleNotificationDropdown = toggleNotificationDropdown;

function updateNotificationBadges() {
  const session = getActiveSession();
  const studentNum = session?.studentNumber;

  const studentNotifs = getNotifications('student', studentNum);
  const studentUnread = studentNotifs.filter((n) => !n.read).length;
  const badgeStudent = document.getElementById('badge-notifications-student');
  if (badgeStudent) {
    if (studentUnread > 0) {
      badgeStudent.textContent = String(studentUnread);
      badgeStudent.dataset.count = String(studentUnread);
      badgeStudent.classList.remove('hidden');
      badgeStudent.style.setProperty('display', 'flex', 'important');
    } else {
      badgeStudent.textContent = '';
      badgeStudent.dataset.count = '0';
      badgeStudent.classList.add('hidden');
      badgeStudent.style.setProperty('display', 'none', 'important');
    }
  }

  const adminNotifs = getNotifications('admin', null);
  const adminUnread = adminNotifs.filter((n) => !n.read).length;
  const badgeAdmin = document.getElementById('badge-notifications-admin');
  if (badgeAdmin) {
    if (adminUnread > 0) {
      badgeAdmin.textContent = String(adminUnread);
      badgeAdmin.dataset.count = String(adminUnread);
      badgeAdmin.classList.remove('hidden');
      badgeAdmin.style.setProperty('display', 'flex', 'important');
    } else {
      badgeAdmin.textContent = '';
      badgeAdmin.dataset.count = '0';
      badgeAdmin.classList.add('hidden');
      badgeAdmin.style.setProperty('display', 'none', 'important');
    }
  }
}
window.updateNotificationBadges = updateNotificationBadges;

function markAllNotificationsRead(role) {
  const session = getActiveSession();
  const studentNum = session?.studentNumber;
  const all = ensureSeedStorage(STORAGE_KEY_NOTIFICATIONS, INITIAL_NOTIFICATIONS);

  all.forEach((n) => {
    const effRole = classifyNotificationRole(n);
    if (role === 'admin' && (effRole === 'admin' || effRole === 'broadcast')) {
      n.read = true;
    } else if (role === 'student' && (effRole === 'student' || effRole === 'broadcast')) {
      if (!studentNum || !n.studentNumber || (n.studentNumber || '').toUpperCase() === (studentNum || '').toUpperCase()) {
        n.read = true;
      }
    }
  });

  localStorage.setItem(STORAGE_KEY_NOTIFICATIONS, JSON.stringify(all));
  updateNotificationBadges();
  renderNotificationDropdown(role);
  showSafeTrackToast('Notifications Cleared', `All ${role === 'admin' ? 'Prefect Desk' : 'Student'} notifications marked as read.`, 'info', 2000);
}
window.markAllNotificationsRead = markAllNotificationsRead;

function renderNotificationDropdown(role) {
  const dropdown = document.getElementById(role === 'admin' ? 'dropdown-notifications-admin' : 'dropdown-notifications-student');
  if (!dropdown) return;

  const session = getActiveSession();
  const studentNum = session?.studentNumber;
  const notifs = getNotifications(role, studentNum);

  const unreadCount = notifs.filter(n => !n.read).length;

  const headerHtml = `
    <div class="flex items-center justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-[#16233b] mb-3 px-0.5">
      <div class="flex items-center gap-2 min-w-0">
        <span class="text-blue-500 dark:text-blue-400 shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg></span>
        <span class="font-bold text-[#0F172A] dark:text-white text-sm whitespace-nowrap">Notifications</span>
        <span class="text-[11px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400 font-mono font-bold whitespace-nowrap">${unreadCount} Unread</span>
      </div>
      <button onclick="markAllNotificationsRead('${role}')" 
        class="text-xs text-blue-600 dark:text-blue-400 hover:text-blue-500 dark:hover:text-blue-300 font-semibold cursor-pointer px-2.5 py-1 rounded-lg hover:bg-blue-500/10 transition whitespace-nowrap shrink-0">
        Mark all read
      </button>
    </div>
  `;

  if (notifs.length === 0) {
    dropdown.innerHTML = headerHtml + `
      <div class="text-center py-8 text-slate-400 text-xs">
        <div class="size-10 rounded-xl bg-slate-800 text-slate-500 flex items-center justify-center mx-auto mb-2 shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5"/><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><line x1="2" x2="22" y1="2" y2="22"/></svg></div>
        <div class="font-medium">No notifications at this time.</div>
        <div class="text-[11px] text-slate-500 mt-0.5">All official OSAS records are up to date.</div>
      </div>
    `;
    return;
  }

  const listHtml = notifs.map((n) => {
    const isUnread = !n.read;
    let notifIcon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';
    if ((n.type || '').includes('Appointment') || (n.title || '').includes('Appointment')) notifIcon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>';
    else if ((n.type || '').includes('Status') || (n.title || '').includes('Docket')) notifIcon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/></svg>';
    else if ((n.type || '').includes('Clearance')) notifIcon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>';

    return `
      <div onclick="handleNotificationClick('${role}', '${escapeHtml(n.targetId || '')}', '${escapeHtml(n.id)}')"
        class="notif-card-item ${isUnread ? 'is-unread' : ''}">
        
        <!-- Left: Icon & Unread Dot -->
        <div class="relative shrink-0 mt-0.5">
          <div class="size-8 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-sm">
            ${notifIcon}
          </div>
          ${isUnread ? `
            <span class="absolute -top-1 -right-1 size-2.5 rounded-full bg-blue-500 ring-2 ring-[#0c1425] animate-pulse"></span>
          ` : ''}
        </div>

        <!-- Right Content Body -->
        <div class="flex-1 min-w-0">
          <!-- Top Row: Bold Title (Wraps cleanly) & Relative Time -->
          <div class="flex items-start justify-between gap-2 mb-1">
            <span class="font-bold text-xs text-[#0F172A] dark:text-white leading-snug break-words flex-1 min-w-0">${escapeHtml(n.title)}</span>
            <span class="text-[11px] text-slate-500 dark:text-slate-400 font-medium whitespace-nowrap shrink-0 pt-0.5">${escapeHtml(n.timeAgo || 'Just now')}</span>
          </div>

          <!-- Middle Row: Message text -->
          <p class="text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words mb-2">${escapeHtml(n.message)}</p>

          <!-- Bottom Row: Type Tag & Monospace Ref Line -->
          <div class="flex flex-wrap items-center gap-2 pt-0.5">
            <span class="text-[11px] px-2 py-0.5 rounded font-medium bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/25">${escapeHtml(n.type || 'Status Update')}</span>
            ${n.targetId ? `<span class="text-[11px] text-slate-500 dark:text-slate-400 font-mono">Ref: ${escapeHtml(n.targetId)}</span>` : ''}
          </div>
        </div>

      </div>
    `;
  }).join('');

  dropdown.innerHTML = headerHtml + `<div class="space-y-3 max-h-[380px] overflow-y-auto px-1 pb-2 osas-scrollbar">${listHtml}</div>`;
}

function handleNotificationClick(role, targetId, notifId) {
  // Mark clicked as read
  const all = ensureSeedStorage(STORAGE_KEY_NOTIFICATIONS, INITIAL_NOTIFICATIONS);
  const found = all.find((n) => n.id === notifId || n.remoteId === notifId);
  if (found) {
    found.read = true;
    if (window.SafeTrackAPI && typeof SafeTrackAPI.markNotificationRead === 'function') {
      SafeTrackAPI.markNotificationRead(found.remoteId || notifId);
    }
  }
  localStorage.setItem(STORAGE_KEY_NOTIFICATIONS, JSON.stringify(all));
  updateNotificationBadges();

  const dropdown = document.getElementById(role === 'admin' ? 'dropdown-notifications-admin' : 'dropdown-notifications-student');
  if (dropdown) {
    dropdown.classList.add('hidden');
    dropdown.style.display = 'none';
  }

  if (!targetId) return;

  if (targetId.startsWith('CDM-')) {
    if (role === 'admin') {
      switchAdminTab('registry');
      if (typeof openInspectorModal === 'function') openInspectorModal(targetId);
    } else {
      switchStudentTab('tickets');
    }
  } else if (targetId.startsWith('GMC-')) {
    if (role === 'admin') {
      switchAdminTab('clearance');
      renderAdminGMCQueue();
    } else {
      switchStudentTab('clearance');
    }
  } else if (targetId.startsWith('QHB-')) {
    if (role === 'admin') {
      switchAdminTab('messages');
      if (typeof activeThreadId !== 'undefined') activeThreadId = targetId;
      renderInstagramDMHub('admin-messaging-container', 'osa');
    } else {
      openQuickHelpModal();
      switchQuickHelpTab('track');
    }
  } else if (targetId.startsWith('APT-') || targetId.startsWith('WALK-IN')) {
    if (role === 'admin') {
      switchAdminTab('appointments');
    } else {
      switchStudentTab('appointments');
      switchAppointmentMode('records');
    }
  }
}
window.handleNotificationClick = handleNotificationClick;

// ========================================================
// 2B. SECURITY & CONFIDENTIALITY: IDENTITY UNMASKING
// ========================================================
function requestRevealIdentity(docketId) {
  pendingUnmaskDocketId = docketId;
  const modal = document.getElementById('modal-confirm-unmask');
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
  }
}
window.requestRevealIdentity = requestRevealIdentity;

function closeConfirmUnmaskModal() {
  pendingUnmaskDocketId = null;
  const modal = document.getElementById('modal-confirm-unmask');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
}
window.closeConfirmUnmaskModal = closeConfirmUnmaskModal;

function executeConfirmUnmask() {
  if (!pendingUnmaskDocketId) return;

  const docketId = pendingUnmaskDocketId;
  revealedDockets.add(docketId);
  closeConfirmUnmaskModal();

  if (window.SafeTrackAPI && typeof SafeTrackAPI.revealCaseIdentityRemote === 'function') {
    const sess = getActiveSession();
    SafeTrackAPI.revealCaseIdentityRemote(docketId, sess?.studentName || 'Prefect Desk (Admin)');
  }

  logAuditAction(
    'Identity Unmasked',
    'Prefect Desk (Admin)',
    'Administrator',
    docketId,
    `Authorized unmasking of confidential student identity for formal disciplinary inquiry.`
  );

  showSafeTrackToast(
    'Identity Unmasked',
    `Confidential identity revealed for Docket #${docketId}. Action permanently recorded in Audit Log.`,
    'warning'
  );

  renderRegistryTable();
  const modalInspector = document.getElementById('modal-case-viewer');
  if (modalInspector && !modalInspector.classList.contains('hidden')) {
    openInspectorModal(docketId, false);
  }
}
window.executeConfirmUnmask = executeConfirmUnmask;

// ========================================================
// 2C. ADMIN-ONLY SECURITY AUDIT LOG
// ========================================================
function getAuditLogs() {
  return ensureSeedStorage(STORAGE_KEY_AUDIT_LOGS, INITIAL_AUDIT_LOGS);
}

function logAuditAction(actionType, actorName, actorRole, targetId, details) {
  const all = getAuditLogs();
  const now = new Date();
  const dateStr = now.getFullYear() + '-' +
    String(now.getMonth() + 1).padStart(2, '0') + '-' +
    String(now.getDate()).padStart(2, '0') + ' ' +
    now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  let category = 'Access / Views';
  if (actionType.includes('Status') || actionType.includes('Update')) category = 'Status Changes';
  else if (actionType.includes('Identity') || actionType.includes('Security') || actionType.includes('Auth')) category = 'Security';
  else if (actionType.includes('Appointment') || actionType.includes('Walk-In') || actionType.includes('Queue')) category = 'Appointments';

  const entry = {
    id: 'AUD-2026-' + String(all.length + 1).padStart(4, '0'),
    timestamp: dateStr,
    actor: actorName || 'Prefect Desk (Admin)',
    role: actorRole || 'Administrator',
    actionType: actionType,
    category: category,
    targetId: targetId || 'N/A',
    ip: '127.0.0.1 (Prefect Station)',
    details: details || ''
  };

  all.unshift(entry);
  localStorage.setItem(STORAGE_KEY_AUDIT_LOGS, JSON.stringify(all));
  if (window.SafeTrackAPI && typeof SafeTrackAPI.createAuditLog === 'function') {
    SafeTrackAPI.createAuditLog(entry);
  }
  return entry;
}
window.logAuditAction = logAuditAction;

async function syncRemoteAuditLogs() {
  try {
    if (!window.SafeTrackAPI || typeof SafeTrackAPI.fetchAuditLogs !== 'function') return;
    const remoteLogs = await SafeTrackAPI.fetchAuditLogs(100);
    if (!Array.isArray(remoteLogs) || remoteLogs.length === 0) return;

    const all = getAuditLogs();
    const seen = new Set(all.map((l) => l.id));
    let changed = false;

    for (const rl of remoteLogs) {
      const rid = rl.id;
      if (rid && !seen.has(rid)) {
        all.push({
          id: rid,
          timestamp: (rl.timestamp || rl.createdAt || '').replace('T', ' ').slice(0, 19),
          actor: rl.actor || 'OSAS System',
          role: rl.role || 'System',
          actionType: rl.actionType || rl.action_type || 'Audit Event',
          category: rl.category || 'System',
          targetId: rl.targetId || rl.target_id || 'N/A',
          ip: rl.ip || 'Cloud Firestore',
          details: rl.details || ''
        });
        seen.add(rid);
        changed = true;
      }
    }

    if (changed) {
      all.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
      localStorage.setItem(STORAGE_KEY_AUDIT_LOGS, JSON.stringify(all));
    }
  } catch (e) {
    console.warn('[SafeTrack] Remote audit log sync error:', e);
  }
}
window.syncRemoteAuditLogs = syncRemoteAuditLogs;

async function openAuditLogModal() {
  if (!isAdminSession(getActiveSession())) {
    if (typeof showSafeTrackToast === 'function') {
      showSafeTrackToast('Access Restricted', 'Security Audit Log is restricted to OSAS Administrators.', 'warning');
    }
    return;
  }
  const modal = document.getElementById('modal-audit-log');
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
  }
  renderAuditLogs('ALL', '');
  await syncRemoteAuditLogs();
  renderAuditLogs(currentAuditCategory || 'ALL', currentAuditSearch || '');
}
window.openAuditLogModal = openAuditLogModal;

function closeAuditLogModal() {
  const modal = document.getElementById('modal-audit-log');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
}
window.closeAuditLogModal = closeAuditLogModal;

let currentAuditCategory = 'ALL';
let currentAuditSearch = '';

function filterAuditLogs(cat, btnEl) {
  currentAuditCategory = cat;
  document.querySelectorAll('.audit-pill').forEach((b) => {
    b.classList.remove('active', 'bg-purple-600', 'border-purple-500', 'text-white', 'text-[#0F172A]', 'font-bold');
    b.classList.add('bg-[#070d1a]', 'border-[#1e293b]', 'text-slate-400', 'font-semibold');
  });
  if (btnEl) {
    btnEl.classList.remove('bg-[#070d1a]', 'border-[#1e293b]', 'text-slate-400');
    btnEl.classList.add('active', 'bg-purple-600', 'border-purple-500', 'text-white', 'font-semibold');
  }
  renderAuditLogs(currentAuditCategory, currentAuditSearch);
}
window.filterAuditLogs = filterAuditLogs;

function searchAuditLogs(val) {
  currentAuditSearch = (val || '').toLowerCase().trim();
  renderAuditLogs(currentAuditCategory, currentAuditSearch);
}
window.searchAuditLogs = searchAuditLogs;

function renderAuditLogs(cat = 'ALL', search = '') {
  const tbody = document.getElementById('audit-table-body');
  const countIndicator = document.getElementById('audit-count-indicator');
  if (!tbody) return;

  const allLogs = getAuditLogs();
  const filtered = allLogs.filter((l) => {
    const matchCat = cat === 'ALL' || l.category === cat || l.actionType === cat;
    const matchSearch =
      !search ||
      l.id.toLowerCase().includes(search) ||
      l.actor.toLowerCase().includes(search) ||
      l.actionType.toLowerCase().includes(search) ||
      l.targetId.toLowerCase().includes(search) ||
      (l.details && l.details.toLowerCase().includes(search));
    return matchCat && matchSearch;
  });

  if (countIndicator) {
    countIndicator.textContent = `Showing ${filtered.length} of ${allLogs.length} immutable events`;
  }

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="py-8 text-center text-slate-500">No audit log records matching the selected criteria.</td>
      </tr>
    `;
    return;
  }

  const getAuditActionBadgeClass = (actionType) => {
    const raw = String(actionType || '').trim();
    const norm = raw.toUpperCase();
    if (/UNMASK|DELETE|REVOK|FAIL|LOCK|REJECT|BREACH/.test(norm)) {
      return 'st-audit-badge st-audit-badge--danger font-bold';
    }
    if (/2FA|VERIFIED|SUBMITTED|APPROVED|CREATED_ACCOUNT|ENROLL|RESOLVED|CLEARED/.test(norm)) {
      return 'st-audit-badge st-audit-badge--success';
    }
    if (/WALK[- ]?IN|CALLED|SOS|WARNING|FOLLOW/.test(norm)) {
      return 'st-audit-badge st-audit-badge--warning';
    }
    if (/CASE_DOCKET|DOCKET_CREATED|EXPORT/.test(norm)) {
      return 'st-audit-badge st-audit-badge--purple';
    }
    if (/EVIDENCE|VIEWED|STATUS|UPDATED|PROFILE|PASSWORD|UPLOAD/.test(norm)) {
      return 'st-audit-badge st-audit-badge--info';
    }
    return 'st-audit-badge st-audit-badge--neutral';
  };

  tbody.innerHTML = filtered.map((l) => {
    const pillClass = getAuditActionBadgeClass(l.actionType);
    return `
      <tr class="hover:bg-slate-50 dark:hover:bg-white/5 transition border-b border-slate-200/70 dark:border-[#16233b]">
        <td class="py-2.5 px-3 font-mono text-[11px] font-bold text-purple-600 dark:text-purple-400 tabular-nums whitespace-nowrap">${escapeHtml(l.id)}</td>
        <td class="py-2.5 px-3 text-[11px] text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap tabular-nums">${escapeHtml(l.timestamp)}</td>
        <td class="py-2.5 px-3 text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC] whitespace-normal min-w-[110px] leading-snug">${escapeHtml(l.actor)}</td>
        <td class="py-2.5 px-3 whitespace-nowrap"><span class="${pillClass}">${escapeHtml(l.actionType)}</span></td>
        <td class="py-2.5 px-3 font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400 tabular-nums whitespace-nowrap">${escapeHtml(l.targetId)}</td>
        <td class="py-2.5 px-3 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] whitespace-normal min-w-[125px] leading-snug">${escapeHtml(l.ip)}</td>
        <td class="py-2.5 px-3 text-xs text-[#334155] dark:text-[#CBD5E1] whitespace-normal min-w-[180px] max-w-[260px] leading-snug">${escapeHtml(l.details)}</td>
      </tr>
    `;
  }).join('');
}
window.renderAuditLogs = renderAuditLogs;

function exportAuditLogs() {
  const logs = getAuditLogs();
  let csv = 'Log ID,Timestamp,Actor,Role,Action Type,Category,Target,IP,Details\n';
  logs.forEach((l) => {
    csv += `"${l.id}","${l.timestamp}","${l.actor}","${l.role}","${l.actionType}","${l.category}","${l.targetId}","${l.ip}","${(l.details || '').replace(/"/g, '""')}"\n`;
  });
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `SafeTrack_Security_Audit_Log_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  showSafeTrackToast('Audit Log Exported', 'Audit ledger successfully downloaded as CSV.', 'success');
}
window.exportAuditLogs = exportAuditLogs;

// ========================================================
// 3. APPOINTMENT BOOKING & QUEUE MANAGEMENT ENGINE
// ========================================================
function getAppointments() {
  return ensureSeedStorage(STORAGE_KEY_APPOINTMENTS, INITIAL_APPOINTMENTS);
}

function saveAppointments(items) {
  localStorage.setItem(STORAGE_KEY_APPOINTMENTS, JSON.stringify(items));
  try {
    if (typeof renderStudentAppointments === 'function') renderStudentAppointments();
    if (typeof updateAppointmentBadges === 'function') updateAppointmentBadges();
  } catch (err) {
    console.error('Error auto-rendering student appointments on save:', err);
  }
}

let _lastApptSyncTs = 0;
async function syncRemoteAppointments(force = false) {
  try {
    const session = typeof getActiveSession === 'function' ? getActiveSession() : getRawStoredSessionSafe();
    if (!window.SafeTrackAPI || typeof SafeTrackAPI.fetchAppointments !== 'function' || !isDashboardPageDOM() || !session) return;
    const now = Date.now();
    if (!force && (now - _lastApptSyncTs) < 15000) return;

    const isStudent = typeof isStudentSession === 'function' ? isStudentSession(session) : false;
    const stuNum = String(session.studentNumber || session.student_number || '').trim();
    if (isStudent && stuNum.toUpperCase() === 'ANONYMOUS') return;

    _lastApptSyncTs = now;
    const [remoteApts, walkInState] = await Promise.all([
      SafeTrackAPI.fetchAppointments(isStudent && stuNum ? stuNum : null),
      !isStudent && typeof SafeTrackAPI.fetchWalkInStatus === 'function' ? SafeTrackAPI.fetchWalkInStatus() : Promise.resolve(null)
    ]);

    const local = getAppointments();
    let changed = false;

    if (Array.isArray(remoteApts)) {
      const map = new Map(local.map((a) => [a.id, a]));
      for (const ra of remoteApts) {
        const mapped = {
          id: ra.id,
          type: ra.type || 'Face-to-Face',
          office: ra.office || 'OSAS Prefect Desk',
          category: ra.category || 'General Consultation',
          date: ra.date || new Date().toISOString().split('T')[0],
          slot: ra.slot || '',
          studentNumber: ra.studentNumber || ra.student_number || '',
          studentName: ra.studentName || ra.student_name || 'Student',
          notes: ra.notes || '',
          status: ra.status || 'Pending',
          created: (ra.createdAt || ra.created_at || '').slice(0, 16).replace('T', ' ') || 'Recent'
        };
        const existing = map.get(mapped.id);
        if (!existing) {
          local.unshift(mapped);
          map.set(mapped.id, mapped);
          changed = true;
        } else if (existing.status !== mapped.status || existing.date !== mapped.date || existing.slot !== mapped.slot) {
          Object.assign(existing, mapped);
          changed = true;
        }
      }
    }

    if (walkInState && Array.isArray(walkInState.waitingQueue)) {
      const allQueue = [];
      if (walkInState.nowServing) allQueue.push(walkInState.nowServing);
      allQueue.push(...walkInState.waitingQueue);
      for (const qt of allQueue) {
        const qId = qt.id || `WALK-IN #${qt.queueNumber || qt.queue_number}`;
        const existing = local.find((a) => a.id === qId || (a.queueNumber && a.queueNumber === (qt.queueNumber || qt.queue_number)));
        const mappedWalkIn = {
          id: qId,
          type: 'Walk-In',
          office: qt.office || 'OSAS Prefect Desk',
          category: qt.category || 'Walk-In Assistance',
          date: qt.date || new Date().toISOString().split('T')[0],
          slot: 'Immediate Walk-In',
          studentNumber: qt.studentNumber || qt.student_number || '',
          studentName: qt.studentName || qt.student_name || 'Student',
          notes: qt.notes || 'Walk-in queue ticket',
          status: qt.status || 'Waiting',
          queueNumber: qt.queueNumber || qt.queue_number || '',
          created: qt.createdAt || qt.created_at || 'Today'
        };
        if (!existing) {
          local.unshift(mappedWalkIn);
          changed = true;
        } else if (existing.status !== mappedWalkIn.status) {
          Object.assign(existing, mappedWalkIn);
          changed = true;
        }
      }
    }

    if (changed) {
      saveAppointments(local);
      if (typeof renderAdminAppointments === 'function') renderAdminAppointments();
      if (typeof renderWalkInTicketView === 'function') renderWalkInTicketView();
      if (typeof updateTimeSlotAvailability === 'function') updateTimeSlotAvailability();
    }
  } catch (e) {
    console.warn('[SafeTrack] Remote appointments sync error:', e);
  }
}
window.syncRemoteAppointments = syncRemoteAppointments;


function switchAppointmentMode(mode) {
  currentAppointmentMode = mode;
  const btnScheduled = document.getElementById('btn-mode-face-to-face');
  const btnWalkin = document.getElementById('btn-mode-walkin');
  const btnRecords = document.getElementById('btn-mode-my-bookings');

  const paneScheduled = document.getElementById('pane-appointment-scheduled');
  const paneWalkin = document.getElementById('pane-appointment-walkin');
  const paneRecords = document.getElementById('pane-appointment-records');

  const allBtns = [
    { el: btnScheduled, key: 'scheduled' },
    { el: btnWalkin, key: 'walkin' },
    { el: btnRecords, key: 'records' }
  ];
  const allPanes = [paneScheduled, paneWalkin, paneRecords];

  allPanes.forEach((p) => {
    p?.classList.add('hidden');
    if (p) p.style.display = 'none';
  });

  allBtns.forEach(({ el, key }) => {
    if (!el) return;
    if (key === mode) {
      el.classList.add('active-mode', 'bg-[#2563eb]', 'text-white', 'shadow-[0_4px_16px_rgba(37,99,235,0.35)]', 'font-bold');
      el.classList.remove('text-[#64748B]', 'dark:text-slate-400', 'bg-white', 'dark:bg-[#0c1425]');
      el.style.backgroundColor = '#2563EB';
      el.style.color = '#FFFFFF';
      el.style.borderColor = '#2563EB';
    } else {
      el.classList.remove('active-mode', 'bg-[#2563eb]', 'text-white', 'shadow-[0_4px_16px_rgba(37,99,235,0.35)]', 'font-bold');
      el.classList.add('bg-white', 'dark:bg-[#0c1425]', 'text-[#64748B]', 'dark:text-slate-400');
      el.style.backgroundColor = '';
      el.style.color = '';
      el.style.borderColor = '';
    }
  });

  if (mode === 'walkin') {
    paneWalkin?.classList.remove('hidden');
    if (paneWalkin) paneWalkin.style.display = 'block';
    renderWalkInTicketView();
  } else if (mode === 'records') {
    paneRecords?.classList.remove('hidden');
    if (paneRecords) paneRecords.style.display = 'block';
    renderStudentAppointments();
    updateAppointmentBadges();
  } else {
    // default scheduled
    paneScheduled?.classList.remove('hidden');
    if (paneScheduled) paneScheduled.style.display = 'block';
    updateTimeSlotAvailability();
  }
}
window.switchAppointmentMode = switchAppointmentMode;
window.renderMyAppointmentsTable = renderStudentAppointments;

function normalizeOfficeName(off) {
  if (!off) return 'OSAS Prefect Desk';
  const str = off.toString().toLowerCase().trim();
  if (str.includes('cgcc') || str.includes('guidance') || str.includes('counseling')) {
    return 'CGCC Room 201';
  }
  return 'OSAS Prefect Desk';
}
window.normalizeOfficeName = normalizeOfficeName;

function selectConsultationOffice(office) {
  selectedConsultOffice = office;
  const cardOsas = document.getElementById('card-office-osas');
  const cardCgcc = document.getElementById('card-office-cgcc');
  const checkOsas = cardOsas?.querySelector('.check-indicator');
  const checkCgcc = cardCgcc?.querySelector('.check-indicator');

  const norm = normalizeOfficeName(office);
  if (norm === 'OSAS Prefect Desk') {
    cardOsas?.classList.add('selected');
    cardCgcc?.classList.remove('selected');
    if (checkOsas) {
      checkOsas.classList.remove('hidden');
      checkOsas.classList.add('flex');
    }
    if (checkCgcc) {
      checkCgcc.classList.add('hidden');
      checkCgcc.classList.remove('flex');
    }
  } else {
    cardCgcc?.classList.add('selected');
    cardOsas?.classList.remove('selected');
    if (checkCgcc) {
      checkCgcc.classList.remove('hidden');
      checkCgcc.classList.add('flex');
    }
    if (checkOsas) {
      checkOsas.classList.add('hidden');
      checkOsas.classList.remove('flex');
    }
  }
  updateTimeSlotAvailability();
}
window.selectConsultationOffice = selectConsultationOffice;

function formatLocalDateISO(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getConsultationPresetDates() {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const nextWeekday = new Date(today);
  const day = today.getDay();
  // Jump to upcoming weekday after tomorrow or Monday if weekend/Friday
  const addDays = day === 5 ? 3 : (day === 6 ? 2 : (day === 0 ? 1 : 2));
  nextWeekday.setDate(today.getDate() + addDays);
  return {
    today: formatLocalDateISO(today),
    tomorrow: formatLocalDateISO(tomorrow),
    nextWeekday: formatLocalDateISO(nextWeekday)
  };
}

function openAptDatePicker() {
  const dateInput = document.getElementById('apt-input-date');
  if (!dateInput) return;
  try {
    if (typeof dateInput.showPicker === 'function') {
      dateInput.showPicker();
      return;
    }
  } catch (_) { }
  dateInput.focus();
}
window.openAptDatePicker = openAptDatePicker;

function setQuickConsultationDate(preset) {
  const dateInput = document.getElementById('apt-input-date');
  if (!dateInput) return;
  const presets = getConsultationPresetDates();
  const target = preset === 'tomorrow' ? presets.tomorrow : (preset === 'next-weekday' ? presets.nextWeekday : presets.today);
  if (dateInput.min && target < dateInput.min) {
    dateInput.min = presets.today;
  }
  dateInput.value = target;
  updateTimeSlotAvailability();
}
window.setQuickConsultationDate = setQuickConsultationDate;

function updateTimeSlotAvailability() {
  const container = document.getElementById('apt-slots-container');
  const dateInput = document.getElementById('apt-input-date');
  if (!container) return;

  const presets = getConsultationPresetDates();
  const todayStr = presets.today;
  if (dateInput && !dateInput.value) {
    dateInput.value = todayStr;
  }
  if (dateInput && !dateInput.min) {
    dateInput.min = todayStr;
  }

  const selectedDate = dateInput?.value || todayStr;
  const btnToday = document.getElementById('btn-apt-date-today');
  const btnTomorrow = document.getElementById('btn-apt-date-tomorrow');
  const btnNextWeekday = document.getElementById('btn-apt-date-nextweekday');
  btnToday?.classList.toggle('active', selectedDate === presets.today);
  btnTomorrow?.classList.toggle('active', selectedDate === presets.tomorrow);
  btnNextWeekday?.classList.toggle('active', selectedDate === presets.nextWeekday && selectedDate !== presets.tomorrow);

  const readout = document.getElementById('apt-date-human-readout');
  if (readout && selectedDate) {
    const parts = selectedDate.split('-').map(Number);
    if (parts.length === 3) {
      const localDate = new Date(parts[0], parts[1] - 1, parts[2]);
      if (!Number.isNaN(localDate.getTime())) {
        readout.textContent = 'Selected: ' + localDate.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
      }
    }
  }
  const allApts = getAppointments();
  const normSelectedOffice = normalizeOfficeName(selectedConsultOffice);

  // Find booked slots for this date and office matching stored bookings + remote availability cache
  const availKey = `${normSelectedOffice}|${selectedDate}`;
  window._aptSlotAvailCache = window._aptSlotAvailCache || {};
  const cachedAvail = window._aptSlotAvailCache[availKey];
  if ((!cachedAvail || (Date.now() - cachedAvail.ts) > 15000) && isDashboardPageDOM() && window.SafeTrackAPI && typeof SafeTrackAPI.fetchAppointmentAvailability === 'function') {
    window._aptSlotAvailCache[availKey] = { ts: Date.now(), slots: cachedAvail ? cachedAvail.slots : [] };
    SafeTrackAPI.fetchAppointmentAvailability(selectedConsultOffice, selectedDate).then((res) => {
      if (res && Array.isArray(res.booked_slots || res.bookedSlots)) {
        window._aptSlotAvailCache[availKey] = { ts: Date.now(), slots: res.booked_slots || res.bookedSlots };
        updateTimeSlotAvailability();
      }
    }).catch(() => { });
  }

  const bookedSlots = new Set([
    ...allApts
      .filter((a) => a.date === selectedDate && normalizeOfficeName(a.office) === normSelectedOffice && a.status !== 'Cancelled')
      .map((a) => a.slot),
    ...((window._aptSlotAvailCache[availKey] && window._aptSlotAvailCache[availKey].slots) || [])
  ]);

  // If the currently selected slot is now booked, auto-advance to next available or clear
  if (selectedConsultSlot && bookedSlots.has(selectedConsultSlot)) {
    const nextAvail = CONSULT_SLOTS.find((s) => !bookedSlots.has(s));
    selectedConsultSlot = nextAvail || null;
  }

  container.innerHTML = CONSULT_SLOTS.map((slot) => {
    const isBooked = bookedSlots.has(slot);
    const isSelected = !isBooked && selectedConsultSlot === slot;

    let baseClass = 'slot-pill px-3.5 py-2.5 rounded-xl text-xs font-semibold transition flex items-center justify-between border ';
    if (isBooked) {
      baseClass += 'bg-slate-900/40 border-slate-800 text-slate-500 cursor-not-allowed opacity-50 ';
    } else if (isSelected) {
      baseClass += 'bg-blue-600 border-blue-400 text-white shadow-[0_4px_12px_rgba(37,99,235,0.35)] cursor-pointer selected ';
    } else {
      baseClass += 'bg-[#070d1a] border-[#1e293b] text-slate-300 hover:border-slate-400 hover:text-white cursor-pointer ';
    }

    const disabledAttr = isBooked ? 'disabled' : '';
    const clickAttr = isBooked ? '' : `onclick="selectAppointmentSlot('${slot}')"`;
    const checkBadge = isSelected ? '<span class="text-[11px] font-bold ml-1.5">✓</span>' : '';
    const statusText = isBooked
      ? '<span class="text-[10px] text-red-400 font-mono font-bold">Booked</span>'
      : (isSelected
        ? '<span class="text-[10px] text-blue-100 font-mono font-bold">Selected ✓</span>'
        : '<span class="text-[10px] text-emerald-400 font-mono font-medium">Available</span>');

    return `<button type="button" class="${baseClass}" ${disabledAttr} ${clickAttr} ${isBooked ? 'style="cursor: not-allowed !important; pointer-events: none;"' : ''}>
      <span class="flex items-center gap-1 ${isBooked ? 'line-through text-slate-500' : ''}">${slot} ${checkBadge}</span>
      ${statusText}
    </button>`;
  }).join('');
}
window.updateTimeSlotAvailability = updateTimeSlotAvailability;

function selectAppointmentSlot(slot) {
  const dateInput = document.getElementById('apt-input-date');
  const selectedDate = dateInput?.value || formatLocalDateISO(new Date());
  const allApts = getAppointments();
  const normSelectedOffice = normalizeOfficeName(selectedConsultOffice);

  const isBooked = allApts.some(
    (a) => a.date === selectedDate && normalizeOfficeName(a.office) === normSelectedOffice && a.status !== 'Cancelled' && a.slot === slot
  );

  if (isBooked) return;

  selectedConsultSlot = slot;
  updateTimeSlotAvailability();
}
window.selectAppointmentSlot = selectAppointmentSlot;
window.selectConsultationSlot = selectAppointmentSlot;

async function submitScheduledAppointment() {
  const dateInput = document.getElementById('apt-input-date');
  const catInput = document.getElementById('apt-input-category');
  const notesInput = document.getElementById('apt-input-notes');

  const dateVal = dateInput?.value;
  if (!dateVal) {
    showSafeTrackToast('Date Required', 'Please select an appointment date.', 'warning');
    dateInput?.focus();
    return;
  }

  const allApts = getAppointments();
  const normSelectedOffice = normalizeOfficeName(selectedConsultOffice);
  const isBooked = allApts.some(
    (a) => a.date === dateVal && normalizeOfficeName(a.office) === normSelectedOffice && a.status !== 'Cancelled' && a.slot === selectedConsultSlot
  );

  if (!selectedConsultSlot || isBooked) {
    showSafeTrackToast('Time Slot Required', 'Please select an available consultation time slot.', 'warning');
    updateTimeSlotAvailability();
    return;
  }

  const session = getActiveSession();
  const profile = typeof getUserProfile === 'function' ? getUserProfile() : null;
  const studentNum = profile?.studentId || session?.studentId || session?.studentNumber || '';
  const studentName = session?.studentName || 'Student Montalbano';
  const category = catInput?.value || 'Disciplinary Conciliation & Appeal';
  const notes = (notesInput?.value || '').trim();

  let refCode = 'APT-2026-' + Math.floor(1000 + Math.random() * 9000);
  const now = new Date();
  const createdStr = now.toLocaleDateString() + ' ' + now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const newApt = {
    id: refCode,
    type: 'Face-to-Face',
    office: selectedConsultOffice,
    category: category,
    date: dateVal,
    slot: selectedConsultSlot,
    studentNumber: studentNum,
    studentName: studentName,
    notes: notes,
    status: 'Pending',
    created: createdStr
  };

  if (window.SafeTrackAPI && typeof SafeTrackAPI.scheduleAppointment === 'function') {
    const remoteApt = await SafeTrackAPI.scheduleAppointment(newApt);
    if (remoteApt && remoteApt.id) {
      refCode = remoteApt.id;
      newApt.id = refCode;
      newApt.status = remoteApt.status || 'Confirmed';
    }
  }

  const deduped = allApts.filter((a) => a.id !== refCode);
  deduped.unshift(newApt);
  saveAppointments(deduped);

  // Immediately refresh time slots so newly booked slot switches to Booked in real time
  updateTimeSlotAvailability();

  // Trigger Notifications & Audit Log
  addSystemNotification({
    targetRole: 'student',
    studentNumber: studentNum,
    title: 'Consultation Appointment Requested',
    message: `Appointment ${refCode} booked for ${dateVal} at ${selectedConsultSlot} (${selectedConsultOffice}). Awaiting Prefect confirmation.`,
    type: 'Appointment',
    targetId: refCode
  });

  addSystemNotification({
    targetRole: 'admin',
    studentNumber: null,
    title: 'New Consultation Booking',
    message: `${studentName} (${studentNum}) booked ${category} on ${dateVal} (${selectedConsultOffice}).`,
    type: 'Appointment',
    targetId: refCode
  });

  logAuditAction(
    'New Report Submitted',
    studentName,
    'Student Portal',
    refCode,
    `Scheduled face-to-face consultation (${category}, Office: ${selectedConsultOffice}, Date: ${dateVal}, Slot: ${selectedConsultSlot})`
  );

  showSafeTrackToast(
    'Appointment Booked',
    `Consultation request [${refCode}] submitted. OSAS Prefect will confirm availability.`,
    'success'
  );

  if (notesInput) notesInput.value = '';
  switchAppointmentMode('records');
  updateAppointmentBadges();
}
window.submitScheduledAppointment = submitScheduledAppointment;

async function generateWalkInTicket() {
  const officeInput = document.getElementById('walkin-input-office');
  const concernInput = document.getElementById('walkin-input-concern');

  const office = officeInput?.value || 'OSAS Prefect Desk';
  const concern = concernInput?.value || 'Student Welfare & Urgent Inquiry';

  const session = getActiveSession();
  const profile = typeof getUserProfile === 'function' ? getUserProfile() : null;
  const studentNum = profile?.studentId || session?.studentId || session?.studentNumber || '';
  const studentName = session?.studentName || 'Student Montalbano';

  const allApts = getAppointments();
  const walkinCount = allApts.filter((a) => a.type === 'Walk-In').length + 1;
  let ticketNum = 'W-' + String(walkinCount).padStart(2, '0');
  let ticketId = `WALK-IN #${ticketNum}`;

  const now = new Date();
  const createdStr = now.toLocaleDateString() + ' ' + now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const newTicket = {
    id: ticketId,
    type: 'Walk-In',
    office: office,
    category: concern,
    date: typeof getManilaDateStr === 'function' ? getManilaDateStr() : new Date().toISOString().split('T')[0],
    slot: 'Immediate Walk-In',
    studentNumber: studentNum,
    studentName: studentName,
    notes: 'Walk-in ticket generated by student.',
    status: 'Waiting',
    created: createdStr,
    queueNumber: ticketNum
  };

  if (window.SafeTrackAPI && typeof SafeTrackAPI.issueWalkIn === 'function') {
    const remoteTicket = await SafeTrackAPI.issueWalkIn(newTicket);
    if (remoteTicket && (remoteTicket.id || remoteTicket.queueNumber || remoteTicket.queue_number)) {
      ticketNum = remoteTicket.queueNumber || remoteTicket.queue_number || ticketNum;
      ticketId = remoteTicket.id || `WALK-IN #${ticketNum}`;
      newTicket.id = ticketId;
      newTicket.queueNumber = ticketNum;
    }
  }

  const deduped = allApts.filter((a) => a.id !== ticketId);
  deduped.unshift(newTicket);
  saveAppointments(deduped);

  addSystemNotification({
    targetRole: 'student',
    studentNumber: studentNum,
    title: 'Walk-In Ticket Generated',
    message: `Queue Ticket ${ticketId} issued for ${office}. Please proceed to the waiting area.`,
    type: 'Queue Ticket',
    targetId: ticketId
  });

  addSystemNotification({
    targetRole: 'admin',
    studentNumber: null,
    title: 'Walk-In Student Arrived',
    message: `New Walk-In ticket ${ticketId} queued for ${office} (${concern}).`,
    type: 'Queue Ticket',
    targetId: ticketId
  });

  logAuditAction(
    'Walk-In Called',
    studentName,
    'Student Portal',
    ticketId,
    `Digital queue pass issued: ${ticketId} for ${office}`
  );

  showSafeTrackToast(
    'Ticket Issued',
    `Digital Pass ${ticketId} active. Estimated wait time ~12 minutes.`,
    'info'
  );

  renderWalkInTicketView();
  renderStudentAppointments();
  updateAppointmentBadges();
}
window.generateWalkInTicket = generateWalkInTicket;

function renderWalkInTicketView() {
  const session = getActiveSession();
  const studentNum = (session?.studentNumber || '').trim().toUpperCase();

  const allApts = getAppointments();
  const myTicket = allApts.find((a) => {
    const aStu = (a.studentNumber || a.student_number || '').trim().toUpperCase();
    return a.type === 'Walk-In' && (a.status === 'Waiting' || a.status === 'Serving') &&
      Boolean(studentNum) && aStu === studentNum;
  });

  const card = document.getElementById('walkin-ticket-active-card');
  const nowServingEl = document.getElementById('walkin-now-serving');
  const ticketNumEl = document.getElementById('walkin-ticket-number');
  const ticketStatusEl = document.getElementById('walkin-ticket-status');
  const assignedOfficeEl = document.getElementById('walkin-assigned-office');
  const estimatedWaitEl = document.getElementById('walkin-estimated-wait');

  // Currently serving walk-in
  const currentlyServing = allApts.find((a) => a.type === 'Walk-In' && a.status === 'Serving');
  const nowServingText = currentlyServing ? currentlyServing.queueNumber || currentlyServing.id.replace('WALK-IN #', '') : '#W-02';
  if (nowServingEl) nowServingEl.textContent = '#' + nowServingText.replace('#', '');

  if (myTicket) {
    if (card) {
      card.classList.remove('hidden');
      card.style.display = 'block';
    }
    if (ticketNumEl) ticketNumEl.textContent = myTicket.id;
    if (ticketStatusEl) {
      ticketStatusEl.textContent = myTicket.status.toUpperCase();
      ticketStatusEl.className = myTicket.status === 'Serving' ?
        'px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 animate-pulse' :
        'px-3 py-1 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40';
    }
    if (assignedOfficeEl) assignedOfficeEl.textContent = myTicket.office;
    if (estimatedWaitEl) estimatedWaitEl.textContent = myTicket.status === 'Serving' ? 'Now at Desk' : '~10-15 mins';
  } else {
    if (card) {
      card.classList.add('hidden');
      card.style.display = 'none';
    }
  }
}

function updateAppointmentBadges() {
  const session = getActiveSession();
  const studentNum = (session?.studentNumber || '').trim().toUpperCase();

  const allApts = getAppointments();
  const myApts = allApts.filter((a) => {
    const aStu = (a.studentNumber || a.student_number || '').trim().toUpperCase();
    if (!studentNum) return false;
    return aStu === studentNum;
  });

  const badgeCount = document.getElementById('badge-my-appointments-count');
  if (badgeCount) badgeCount.textContent = String(myApts.length);

  // Admin stats
  const statConfirmed = document.getElementById('stat-apt-confirmed');
  const statPending = document.getElementById('stat-apt-pending');
  const statCompleted = document.getElementById('stat-apt-completed');
  const queueCount = document.getElementById('admin-waiting-queue-count');
  const nowServingAdmin = document.getElementById('admin-now-serving-badge');

  const confirmedCount = allApts.filter((a) => a.status === 'Confirmed').length;
  const pendingCount = allApts.filter((a) => a.status === 'Pending').length;
  const completedCount = allApts.filter((a) => a.status === 'Completed').length;
  const waitingWalkins = allApts.filter((a) => a.type === 'Walk-In' && a.status === 'Waiting').length;
  const servingWalkin = allApts.find((a) => a.type === 'Walk-In' && a.status === 'Serving');

  if (statConfirmed) statConfirmed.textContent = String(confirmedCount);
  if (statPending) statPending.textContent = String(pendingCount);
  if (statCompleted) statCompleted.textContent = String(completedCount);
  if (queueCount) queueCount.textContent = String(waitingWalkins);
  if (nowServingAdmin) {
    const sId = servingWalkin ? (servingWalkin.queueNumber || servingWalkin.id.replace('WALK-IN ', '')) : '#W-02';
    nowServingAdmin.textContent = sId.startsWith('#') ? sId : `#${sId}`;
  }
}

function renderStudentAppointments() {
  const container = document.getElementById('student-appointments-list');
  if (!container) return;

  const session = getActiveSession();
  const studentNum = (session?.studentNumber || '').trim().toUpperCase();

  const allApts = getAppointments();
  const myApts = allApts.filter((a) => {
    const aStu = (a.studentNumber || a.student_number || '').trim().toUpperCase();
    if (!studentNum) return false;
    return aStu === studentNum;
  });

  updateAppointmentBadges();

  if (myApts.length === 0) {
    container.innerHTML = `
      <div class="text-center py-10 bg-[#070d1a] border border-[#1e293b] rounded-2xl text-slate-500">
        <div class="size-12 rounded-2xl bg-blue-500/10 text-blue-400 flex items-center justify-center mx-auto mb-2 shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></div>
        <div class="text-xs font-semibold text-slate-400">No scheduled consultations or walk-in tickets.</div>
        <div class="text-[11px] text-slate-500 mt-1">Book a consultation above or generate a walk-in digital pass to consult with OSAS.</div>
      </div>
    `;
    return;
  }

  const statusStyles = {
    Confirmed: 'bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]',
    Resolved: 'bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]',
    Pending: 'bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]',
    Serving: 'bg-[#EEF2FF] text-[#3730A3] border border-[#C7D2FE] font-bold animate-pulse',
    Waiting: 'bg-[#EEF2FF] text-[#3730A3] border border-[#C7D2FE]',
    Completed: 'bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]',
    Cancelled: 'bg-[#FFF1F2] text-[#9F1239] border border-[#FECDD3]'
  };

  container.innerHTML = myApts.map((apt) => {
    const isWalkIn = apt.type === 'Walk-In';
    return `
      <div class="p-4 rounded-2xl bg-white dark:bg-[#070d1a] border border-[#E3E8EE] dark:border-[#1e293b] space-y-3 hover:border-slate-300 dark:hover:border-slate-700 transition">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="font-mono text-xs font-bold text-[#533AFD] dark:text-blue-400">${escapeHtml(apt.id)}</span>
            <span class="px-2 py-0.5 rounded text-[10px] font-semibold ${isWalkIn ? 'bg-[#EEF2FF] text-[#3730A3] border border-[#C7D2FE] dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/40' : 'bg-[#EEF3F8] text-[#475569] border border-[#E3E8EE] dark:bg-[#0c1425] dark:text-slate-300 dark:border-[#1e293b]'}">${escapeHtml(apt.type)}</span>
            <span class="px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${statusStyles[apt.status] || 'bg-[#EEF3F8] text-[#475569] border border-[#E3E8EE]'}">${escapeHtml(apt.status)}</span>
          </div>
          <span class="text-[11px] text-[#64748B] dark:text-slate-400 font-mono">${escapeHtml(apt.date)} • ${escapeHtml(apt.slot)}</span>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
          <div>
            <span class="text-[#64748B] dark:text-slate-400 text-[11px]">Office / Location:</span>
            <div class="text-[#0A2540] dark:text-white font-bold mt-0.5 flex items-center gap-1.5"><span class="text-blue-500 shrink-0"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><line x1="2" x2="22" y1="22" y2="22"/><line x1="6" x2="6" y1="18" y2="11"/><line x1="10" x2="10" y1="18" y2="11"/><line x1="14" x2="14" y1="18" y2="11"/><line x1="18" x2="18" y1="18" y2="11"/><polygon points="12 2 20 7 4 7"/></svg></span> <span>${escapeHtml(apt.office)}</span></div>
          </div>
          <div>
            <span class="text-[#64748B] dark:text-slate-400 text-[11px]">Nature of Consultation:</span>
            <div class="text-[#334155] dark:text-slate-300 mt-0.5">${escapeHtml(apt.category)}</div>
          </div>
        </div>

        ${apt.notes ? `<div class="text-[11px] text-[#334155] dark:text-slate-300 bg-[#EEF3F8] dark:bg-[#0c1425] p-2.5 rounded-xl border border-[#E3E8EE] dark:border-[#1e293b]"><strong>Notes:</strong> ${escapeHtml(apt.notes)}</div>` : ''}

        <div class="flex items-center justify-between pt-2 border-t border-[#E3E8EE] dark:border-[#1e293b] text-[11px] text-[#64748B] dark:text-slate-400">
          <span>Booked on: ${escapeHtml(apt.created || 'Recent')}</span>
          ${apt.status === 'Pending' || apt.status === 'Waiting' ? `
            <button onclick="cancelStudentAppointment('${escapeHtml(apt.id)}')"
              class="text-[#9F1239] hover:underline font-semibold cursor-pointer">
              Cancel Booking &times;
            </button>
          ` : ''}
        </div>
      </div>
    `;
  }).join('');
}
window.renderStudentAppointments = renderStudentAppointments;

function cancelStudentAppointment(aptId) {
  openSafeTrackConfirmModal({
    title: 'Cancel Consultation Booking',
    message: `Are you sure you want to cancel appointment ${aptId}?`,
    confirmLabel: 'Cancel Booking',
    tone: 'danger',
    onConfirm: () => {
      const allApts = getAppointments();
      const apt = allApts.find((a) => a.id === aptId);
      if (apt) {
        apt.status = 'Cancelled';
        saveAppointments(allApts);
        if (window.SafeTrackAPI && typeof SafeTrackAPI.deleteAppointment === 'function') {
          SafeTrackAPI.deleteAppointment(aptId);
        }

        showSafeTrackToast('Appointment Cancelled', `Booking ${aptId} has been cancelled.`, 'info');
        renderStudentAppointments();
        updateAppointmentBadges();

        logAuditAction(
          'Status Updated',
          'Student Portal',
          'Student',
          aptId,
          `Student cancelled consultation appointment ${aptId}`
        );
      }
    }
  });
}
window.cancelStudentAppointment = cancelStudentAppointment;

function renderAdminAppointments() {
  const tbody = document.getElementById('admin-appointments-table-body');
  if (!tbody) return;

  const filterType = document.getElementById('admin-filter-apt-type')?.value || 'ALL';
  const filterStatus = document.getElementById('admin-filter-apt-status')?.value || 'ALL';

  const allApts = getAppointments();
  const filtered = allApts.filter((a) => {
    const matchType = filterType === 'ALL' || a.type === filterType;
    const matchStatus = filterStatus === 'ALL' || a.status === filterStatus;
    return matchType && matchStatus;
  });

  updateAppointmentBadges();

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="py-8 text-center text-slate-500">No appointments or tickets matching the selected filters.</td>
      </tr>
    `;
    return;
  }

  const statusStyles = {
    Confirmed: 'bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]',
    Resolved: 'bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]',
    Pending: 'bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]',
    Serving: 'bg-[#EEF2FF] text-[#3730A3] border border-[#C7D2FE] font-bold animate-pulse',
    Waiting: 'bg-[#EEF2FF] text-[#3730A3] border border-[#C7D2FE]',
    Completed: 'bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]',
    Cancelled: 'bg-[#FFF1F2] text-[#9F1239] border border-[#FECDD3]'
  };

  tbody.innerHTML = filtered.map((a) => {
    const isWalkIn = a.type === 'Walk-In';
    const canConfirm = a.status === 'Pending';
    const canComplete = a.status === 'Confirmed' || a.status === 'Serving';

    return `
      <tr class="hover:bg-slate-50 dark:hover:bg-white/5 transition border-b border-slate-200/70 dark:border-[#16233b]">
        <td class="py-3.5 px-4">
          <div class="font-mono text-xs font-bold text-blue-600 dark:text-blue-400 tabular-nums whitespace-nowrap">${escapeHtml(a.id)}</div>
          <span class="apt-type-badge ${isWalkIn ? 'type-walkin' : 'type-scheduled'}">${escapeHtml(a.type)}</span>
        </td>
        <td class="py-3.5 px-4 min-w-[165px]">
          <div class="text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC]">${escapeHtml(a.studentName)}</div>
          <div class="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums mt-0.5">${escapeHtml(a.studentNumber)}</div>
        </td>
        <td class="py-3.5 px-4 min-w-[165px]">
          <div class="text-xs text-[#0F172A] dark:text-[#CBD5E1] font-semibold">${escapeHtml(a.category)}</div>
          <div class="text-[11px] text-[#64748B] dark:text-[#94A3B8] flex items-center gap-1.5 mt-0.5"><span class="shrink-0"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="shrink-0"><line x1="2" x2="22" y1="22" y2="22"/><line x1="6" x2="6" y1="18" y2="11"/><line x1="10" x2="10" y1="18" y2="11"/><line x1="14" x2="14" y1="18" y2="11"/><line x1="18" x2="18" y1="18" y2="11"/><polygon points="12 2 20 7 4 7"/></svg></span> <span>${escapeHtml(a.office)}</span></div>
        </td>
        <td class="py-3.5 px-4 font-mono text-xs text-[#334155] dark:text-[#CBD5E1] whitespace-nowrap tabular-nums">
          <div class="font-semibold text-[#0F172A] dark:text-[#F8FAFC]">${escapeHtml(a.date)}</div>
          <div class="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">${escapeHtml(a.slot)}</div>
        </td>
        <td class="py-3.5 px-4 text-center">
          <span class="px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap ${statusStyles[a.status] || 'bg-slate-800 text-slate-300 border border-slate-700'}">${escapeHtml(a.status)}</span>
        </td>
        <td class="py-3.5 px-4 text-xs text-[#475569] dark:text-[#94A3B8] max-w-[190px] truncate" title="${escapeHtml(a.notes || '')}">
          ${escapeHtml(a.notes || '—')}
        </td>
        <td class="py-3.5 px-4 text-right whitespace-nowrap">
          <div class="flex flex-wrap items-center justify-end gap-1.5 min-w-[165px]">
            ${canConfirm ? `
              <button onclick="adminConfirmAppointment('${escapeHtml(a.id)}')"
                class="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-600 text-white text-xs font-semibold cursor-pointer shadow-xs transition">
                Confirm
              </button>
            ` : ''}
            ${canComplete ? `
              <button onclick="adminMarkCompletedAppointment('${escapeHtml(a.id)}')"
                class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer shadow-xs transition">
                Complete
              </button>
            ` : ''}
            ${a.status !== 'Cancelled' && a.status !== 'Completed' ? `
              <button onclick="adminRescheduleAppointment('${escapeHtml(a.id)}')"
                class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#070d1a] dark:hover:bg-white/10 border border-slate-200 dark:border-[#1e293b] text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer transition">
                Reschedule
              </button>
            ` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}
window.renderAdminAppointments = renderAdminAppointments;

function adminConfirmAppointment(aptId) {
  const allApts = getAppointments();
  const apt = allApts.find((a) => a.id === aptId);
  if (!apt) return;

  apt.status = 'Confirmed';
  saveAppointments(allApts);
  if (window.SafeTrackAPI && typeof SafeTrackAPI.updateAppointment === 'function') {
    SafeTrackAPI.updateAppointment(aptId, { status: 'Confirmed' });
  }

  addSystemNotification({
    targetRole: 'student',
    studentNumber: apt.studentNumber,
    title: 'Consultation Confirmed',
    message: `Your appointment ${apt.id} on ${apt.date} at ${apt.slot} has been confirmed by the Prefect Desk.`,
    type: 'Appointment',
    targetId: apt.id
  });

  logAuditAction(
    'Appointment Approved',
    'Prefect Desk (Admin)',
    'Administrator',
    apt.id,
    `Prefect confirmed appointment for ${apt.studentName} (${apt.category})`
  );

  showSafeTrackToast('Appointment Confirmed', `Appointment ${apt.id} marked as Confirmed. Student notified.`, 'success');
  renderAdminAppointments();
}
window.adminConfirmAppointment = adminConfirmAppointment;

function adminMarkCompletedAppointment(aptId) {
  const allApts = getAppointments();
  const apt = allApts.find((a) => a.id === aptId);
  if (!apt) return;

  apt.status = 'Completed';
  saveAppointments(allApts);
  if (window.SafeTrackAPI && typeof SafeTrackAPI.updateAppointment === 'function') {
    SafeTrackAPI.updateAppointment(aptId, { status: 'Completed' });
  }

  addSystemNotification({
    targetRole: 'student',
    studentNumber: apt.studentNumber,
    title: 'Consultation Completed',
    message: `Consultation session ${apt.id} with ${apt.office} has concluded.`,
    type: 'Appointment',
    targetId: apt.id
  });

  logAuditAction(
    'Status Updated',
    'Prefect Desk (Admin)',
    'Administrator',
    apt.id,
    `Consultation ${apt.id} marked as Completed`
  );

  showSafeTrackToast('Consultation Completed', `Record ${apt.id} updated to Completed.`, 'info');
  renderAdminAppointments();
}
window.adminMarkCompletedAppointment = adminMarkCompletedAppointment;

const _ADMIN_RESCHED_SLOTS = [
  '09:00 AM - 09:45 AM',
  '10:00 AM - 10:45 AM',
  '11:00 AM - 11:45 AM',
  '01:00 PM - 01:45 PM',
  '02:00 PM - 02:45 PM',
  '03:00 PM - 03:45 PM'
];
let _reschedState = null;

function _renderReschedCalendar() {
  if (!_reschedState) return;
  const monthSel = document.getElementById('resched-cal-month');
  const yearSel = document.getElementById('resched-cal-year');
  const grid = document.getElementById('resched-cal-grid');
  if (!grid) return;

  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const curYear = new Date().getFullYear();
  if (monthSel && monthSel.options.length === 0) {
    monthSel.innerHTML = monthNames.map((m, i) => `<option value="${i}">${m}</option>`).join('');
  }
  if (yearSel && yearSel.options.length === 0) {
    yearSel.innerHTML = [curYear - 1, curYear, curYear + 1, curYear + 2].map((y) => `<option value="${y}">${y}</option>`).join('');
  }
  if (monthSel) monthSel.value = String(_reschedState.viewMonth);
  if (yearSel) yearSel.value = String(_reschedState.viewYear);

  const firstDay = new Date(_reschedState.viewYear, _reschedState.viewMonth, 1).getDay();
  const daysInMonth = new Date(_reschedState.viewYear, _reschedState.viewMonth + 1, 0).getDate();
  const todayStr = typeof getManilaDateStr === 'function' ? getManilaDateStr() : new Date().toISOString().split('T')[0];

  let html = '';
  for (let i = 0; i < firstDay; i++) {
    html += '<span class="h-8"></span>';
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${_reschedState.viewYear}-${String(_reschedState.viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const isPast = dateStr < todayStr;
    const isToday = dateStr === todayStr;
    const isSelected = dateStr === _reschedState.selectedDate;
    const cls = [
      'st-gcal-day',
      isSelected ? 'is-selected' : '',
      isToday ? 'is-today' : '',
      isPast ? 'is-past' : ''
    ].filter(Boolean).join(' ');
    html += `<button type="button" class="${cls}" ${isPast ? 'disabled' : ''} onclick="selectReschedDate('${dateStr}')">${day}</button>`;
  }
  grid.innerHTML = html;
}

async function _renderReschedSlots() {
  if (!_reschedState) return;
  const label = document.getElementById('resched-selected-date-label');
  const grid = document.getElementById('resched-slots-grid');
  if (!grid) return;

  if (label) label.textContent = `Selected Date: ${_reschedState.selectedDate}`;
  const booked = new Set(
    getAppointments()
      .filter((a) => a.id !== _reschedState.aptId && a.office === _reschedState.office && a.date === _reschedState.selectedDate && String(a.status || '').toLowerCase() !== 'cancelled')
      .map((a) => a.slot)
  );
  if (window.SafeTrackAPI && typeof SafeTrackAPI.fetchSlotAvailability === 'function') {
    try {
      const remote = await SafeTrackAPI.fetchSlotAvailability(_reschedState.office, _reschedState.selectedDate);
      if (remote && Array.isArray(remote.bookedSlots)) {
        remote.bookedSlots.forEach((s) => {
          if (!(_reschedState.selectedDate === _reschedState.origDate && s === _reschedState.origSlot)) booked.add(s);
        });
      }
    } catch (_) { }
  }

  grid.innerHTML = _ADMIN_RESCHED_SLOTS.map((slot) => {
    const isBooked = booked.has(slot);
    const isSelected = slot === _reschedState.selectedSlot;
    return `
      <button type="button" ${isBooked ? 'disabled' : ''}
        onclick="selectReschedSlot('${escapeHtml(slot)}')"
        class="st-resched-slot-btn ${isSelected ? 'is-selected' : ''} ${isBooked ? 'is-booked' : ''}">
        <span>${escapeHtml(slot)}</span>
        <span class="text-[10px] font-semibold uppercase">${isBooked ? 'Booked' : (isSelected ? 'Selected' : 'Available')}</span>
      </button>
    `;
  }).join('');
}

function selectReschedDate(dateStr) {
  if (!_reschedState) return;
  _reschedState.selectedDate = dateStr;
  _renderReschedCalendar();
  _renderReschedSlots();
}
window.selectReschedDate = selectReschedDate;

function selectReschedSlot(slot) {
  if (!_reschedState) return;
  _reschedState.selectedSlot = slot;
  _renderReschedSlots();
}
window.selectReschedSlot = selectReschedSlot;

function shiftReschedCalendarMonth(delta) {
  if (!_reschedState) return;
  const d = new Date(_reschedState.viewYear, _reschedState.viewMonth + delta, 1);
  _reschedState.viewYear = d.getFullYear();
  _reschedState.viewMonth = d.getMonth();
  _renderReschedCalendar();
}
window.shiftReschedCalendarMonth = shiftReschedCalendarMonth;

function onReschedMonthYearChange() {
  if (!_reschedState) return;
  const m = parseInt(document.getElementById('resched-cal-month')?.value || '', 10);
  const y = parseInt(document.getElementById('resched-cal-year')?.value || '', 10);
  if (!Number.isNaN(m)) _reschedState.viewMonth = m;
  if (!Number.isNaN(y)) _reschedState.viewYear = y;
  _renderReschedCalendar();
}
window.onReschedMonthYearChange = onReschedMonthYearChange;

function closeAdminRescheduleModal() {
  const modal = document.getElementById('modal-admin-reschedule');
  if (!modal) return;
  modal.classList.remove('is-open');
  modal.classList.add('hidden');
  modal.style.display = 'none';
  _reschedState = null;
}
window.closeAdminRescheduleModal = closeAdminRescheduleModal;

function adminRescheduleAppointment(aptId) {
  const allApts = getAppointments();
  const apt = allApts.find((a) => a.id === aptId);
  if (!apt) return;

  const initDate = (apt.date && /^\d{4}-\d{2}-\d{2}$/.test(apt.date))
    ? apt.date
    : (typeof getManilaDateStr === 'function' ? getManilaDateStr() : new Date().toISOString().split('T')[0]);
  const [yr, mo] = initDate.split('-').map((n) => parseInt(n, 10));

  _reschedState = {
    aptId,
    office: apt.office || 'OSAS Prefect Desk',
    origDate: apt.date || initDate,
    origSlot: apt.slot || _ADMIN_RESCHED_SLOTS[0],
    selectedDate: initDate,
    selectedSlot: apt.slot || _ADMIN_RESCHED_SLOTS[0],
    viewYear: yr || new Date().getFullYear(),
    viewMonth: (mo ? mo - 1 : new Date().getMonth())
  };

  const sub = document.getElementById('resched-modal-subtitle');
  if (sub) sub.textContent = `${apt.id} • ${apt.studentName || apt.studentNumber} (${_reschedState.office})`;

  _renderReschedCalendar();
  _renderReschedSlots();

  const modal = document.getElementById('modal-admin-reschedule');
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
    requestAnimationFrame(() => modal.classList.add('is-open'));
  }
}
window.adminRescheduleAppointment = adminRescheduleAppointment;

async function saveAdminReschedule() {
  if (!_reschedState) return;
  const { aptId, selectedDate, selectedSlot } = _reschedState;
  const allApts = getAppointments();
  const apt = allApts.find((a) => a.id === aptId);
  if (!apt) { closeAdminRescheduleModal(); return; }

  apt.date = selectedDate;
  apt.slot = selectedSlot;
  apt.status = 'Confirmed';
  saveAppointments(allApts);

  if (window.SafeTrackAPI && typeof SafeTrackAPI.updateAppointment === 'function') {
    await SafeTrackAPI.updateAppointment(aptId, { date: selectedDate, slot: selectedSlot, status: 'Confirmed' });
  }

  addSystemNotification({
    targetRole: 'student',
    studentNumber: apt.studentNumber,
    title: 'Appointment Rescheduled',
    message: `Your appointment ${apt.id} was rescheduled to ${selectedDate} at ${selectedSlot}.`,
    type: 'Appointment',
    targetId: apt.id
  });

  logAuditAction(
    'Status Updated',
    'Prefect Desk (Admin)',
    'Administrator',
    apt.id,
    `Rescheduled to ${selectedDate} (${selectedSlot})`
  );

  closeAdminRescheduleModal();
  showSafeTrackToast('Appointment Rescheduled', `Updated to ${selectedDate} (${selectedSlot}). Student notified.`, 'success');
  renderAdminAppointments();
}
window.saveAdminReschedule = saveAdminReschedule;

function adminCallNextWalkIn() {
  const allApts = getAppointments();

  // Mark current serving as completed
  const currentServing = allApts.find((a) => a.type === 'Walk-In' && a.status === 'Serving');
  if (currentServing) {
    currentServing.status = 'Completed';
  }

  // Find next waiting walk-in ticket
  const nextWaiting = allApts
    .filter((a) => a.type === 'Walk-In' && a.status === 'Waiting')
    .sort((a, b) => (a.created || '').localeCompare(b.created || ''))[0];

  if (!nextWaiting) {
    saveAppointments(allApts);
    showSafeTrackToast('Queue Empty', 'No more walk-in students waiting in the queue.', 'info');
    renderAdminAppointments();
    return;
  }

  nextWaiting.status = 'Serving';
  saveAppointments(allApts);
  if (window.SafeTrackAPI && typeof SafeTrackAPI.callNextWalkIn === 'function') {
    SafeTrackAPI.callNextWalkIn();
  }

  addSystemNotification({
    targetRole: 'student',
    studentNumber: nextWaiting.studentNumber,
    title: '🔔 Your Ticket is Being Called!',
    message: `Ticket ${nextWaiting.id} is now being served at ${nextWaiting.office}. Please enter immediately.`,
    type: 'Walk-In Call',
    targetId: nextWaiting.id
  });

  logAuditAction(
    'Walk-In Called',
    'Prefect Desk (Admin)',
    'Administrator',
    nextWaiting.id,
    `Called next walk-in ticket ${nextWaiting.id} to ${nextWaiting.office}`
  );

  showSafeTrackToast(
    'Next Walk-In Called',
    `Now Serving: ${nextWaiting.id} (${nextWaiting.studentName}). Notification sent.`,
    'warning'
  );

  renderAdminAppointments();
}
window.adminCallNextWalkIn = adminCallNextWalkIn;

function adminResetQueue() {
  openSafeTrackConfirmModal({
    title: 'Reset Walk-In Queue',
    message: 'Reset the walk-in queue for the day? All remaining waiting tickets will be marked Completed.',
    confirmLabel: 'Reset Queue',
    tone: 'danger',
    onConfirm: () => {
      const allApts = getAppointments();
      allApts.forEach((a) => {
        if (a.type === 'Walk-In' && (a.status === 'Waiting' || a.status === 'Serving')) {
          a.status = 'Completed';
        }
      });
      saveAppointments(allApts);
      if (window.SafeTrackAPI && typeof SafeTrackAPI.resetWalkInQueue === 'function') {
        SafeTrackAPI.resetWalkInQueue();
      }

      logAuditAction(
        'Status Updated',
        'Prefect Desk (Admin)',
        'Administrator',
        'QUEUE-RESET',
        'Daily walk-in queue cleared and reset'
      );

      showSafeTrackToast('Queue Reset', 'Walk-in queue has been cleared for the day.', 'info');
      renderAdminAppointments();
    }
  });
}
window.adminResetQueue = adminResetQueue;


function bootSafeTrackApp() {
  if (window.__safeTrackBooted) return;
  window.__safeTrackBooted = true;
  const clearLoginInputs = () => {
    ['auth-input-user', 'auth-input-pass', 'input-admin-auth-user', 'input-admin-auth-pass'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
  };
  clearLoginInputs();
  window.addEventListener('pageshow', clearLoginInputs);
  // Setup Role Switcher
  const toggleStudent = document.getElementById('toggle-role-student');
  const toggleAdmin = document.getElementById('toggle-role-admin');
  const studentPanel = document.getElementById('student-portal-auth-panel');
  const adminPanel = document.getElementById('admin-portal-auth-panel');
  const formStudent = document.getElementById('form-student-login');
  const formStudentReg = document.getElementById('form-student-register');
  const formAdmin = document.getElementById('form-admin-login');
  const formAdminReg = document.getElementById('form-admin-register');
  const formGmail = document.getElementById('form-gmail-login');
  const studentModeTabs = document.getElementById('student-auth-mode-tabs');

  function setAuthRole(role) {
    document.getElementById('student-login-error')?.classList.add('hidden');
    document.getElementById('student-register-error')?.classList.add('hidden');
    document.getElementById('admin-login-error')?.classList.add('hidden');
    document.getElementById('admin-register-error')?.classList.add('hidden');
    document.getElementById('gmail-login-error')?.classList.add('hidden');
    formGmail?.classList.add('hidden');
    if (role === 'student') {
      toggleStudent?.classList.add('active', 'role-active', 'bg-[#2563eb]', 'text-white', 'shadow-sm');
      toggleStudent?.classList.remove('text-slate-400', 'hover:text-white', 'bg-transparent');
      toggleAdmin?.classList.remove('active', 'role-active', 'bg-[#2563eb]', 'text-white', 'shadow-sm');
      toggleAdmin?.classList.add('text-slate-400', 'hover:text-white', 'bg-transparent');
      studentPanel?.classList.remove('hidden');
      adminPanel?.classList.add('hidden');
      setStudentAuthSubMode('signin');
    } else {
      toggleAdmin?.classList.add('active', 'role-active', 'bg-[#2563eb]', 'text-white', 'shadow-sm');
      toggleAdmin?.classList.remove('text-slate-400', 'hover:text-white', 'bg-transparent');
      toggleStudent?.classList.remove('active', 'role-active', 'bg-[#2563eb]', 'text-white', 'shadow-sm');
      toggleStudent?.classList.add('text-slate-400', 'hover:text-white', 'bg-transparent');
      adminPanel?.classList.remove('hidden');
      studentPanel?.classList.add('hidden');
      setAdminAuthSubMode('signin');
    }
  }
  window.setAuthRole = setAuthRole;

  toggleStudent?.addEventListener('click', () => setAuthRole('student'));
  toggleAdmin?.addEventListener('click', () => setAuthRole('admin'));

  // Gmail Account In-Card Sign-In Handlers
  const btnGmailLogin = document.getElementById('btn-gmail-login');
  const btnBackToStudent = document.getElementById('btn-back-to-student');
  const btnCancelGmailInline = document.getElementById('btn-cancel-gmail-inline');

  const showGmailForm = () => {
    studentPanel?.classList.remove('hidden');
    adminPanel?.classList.add('hidden');
    studentModeTabs?.classList.add('hidden');
    formStudent?.classList.add('hidden');
    formStudentReg?.classList.add('hidden');
    formAdmin?.classList.add('hidden');
    formAdminReg?.classList.add('hidden');
    formGmail?.classList.remove('hidden');
    setTimeout(() => document.getElementById('input-gmail-email')?.focus(), 120);
  };

  btnGmailLogin?.addEventListener('click', startGoogleLoginFlow);

  const returnToStudent = () => {
    setAuthRole('student');
  };

  btnBackToStudent?.addEventListener('click', returnToStudent);
  btnCancelGmailInline?.addEventListener('click', returnToStudent);

  // Backward compatibility fallback for anonymous bypass -> routes to official Google Sign-In
  document.getElementById('btn-anonymous-bypass')?.addEventListener('click', startGoogleLoginFlow);

  // Navigation Drawer Wiring
  document.getElementById('btn-hamburger-student')?.addEventListener('click', () => toggleNavDrawer(true));
  document.getElementById('btn-hamburger-admin')?.addEventListener('click', () => toggleNavDrawer(true));
  document.getElementById('btn-close-drawer')?.addEventListener('click', () => toggleNavDrawer(false));
  document.getElementById('drawer-backdrop')?.addEventListener('click', () => toggleNavDrawer(false));

  // Initialize App Theme (Dark Mode default / persisted preference)
  const savedAppTheme = localStorage.getItem('safetrack_app_theme') || localStorage.getItem('safetrack_chat_theme') || 'dark';
  setAppTheme(savedAppTheme);

  // Drawer Theme Buttons Wiring
  document.getElementById('drawer-theme-btn-light')?.addEventListener('click', () => setAppTheme('light'));
  document.getElementById('drawer-theme-btn-dark')?.addEventListener('click', () => setAppTheme('dark'));

  document.getElementById('btn-drawer-logout')?.addEventListener('click', handleLogout);

  // Policy Modal Wiring
  document.getElementById('btn-close-policy-modal')?.addEventListener('click', closePolicyModal);
  document.getElementById('btn-policy-modal-ok')?.addEventListener('click', closePolicyModal);
  document.getElementById('modal-policy')?.addEventListener('click', (e) => {
    if (e.target === document.getElementById('modal-policy')) closePolicyModal();
  });

  // Certificate Modal Wiring
  document.getElementById('btn-close-cert')?.addEventListener('click', closeGoodMoralCertificate);
  document.getElementById('modal-good-moral-cert')?.addEventListener('click', (e) => {
    if (e.target === document.getElementById('modal-good-moral-cert')) closeGoodMoralCertificate();
  });

  document.getElementById('btn-policy-handbook')?.addEventListener('click', () => openPolicyModal('handbook'));
  document.getElementById('btn-policy-antibullying')?.addEventListener('click', () => openPolicyModal('antibullying'));
  document.getElementById('btn-policy-cgcc')?.addEventListener('click', () => openPolicyModal('cgcc'));
  document.getElementById('btn-policy-laws')?.addEventListener('click', () => openPolicyModal('laws'));

  // Student Tab Click Listeners (buttons without inline onclick)
  document.getElementById('student-tab-home')?.addEventListener('click', () => switchStudentTab('home'));
  document.getElementById('student-tab-form')?.addEventListener('click', () => switchStudentTab('form'));
  document.getElementById('student-tab-tickets')?.addEventListener('click', () => switchStudentTab('tickets'));
  document.getElementById('student-tab-clearance')?.addEventListener('click', () => switchStudentTab('clearance'));
  document.getElementById('student-tab-appointments')?.addEventListener('click', () => switchStudentTab('appointments'));
  document.getElementById('student-tab-messages')?.addEventListener('click', () => switchStudentTab('messages'));

  // HCI Usability FAB Wiring (nav quick-help, logout, back-home, admin tabs, audit log already bind inline onclick)
  document.getElementById('btn-quick-help-fab')?.addEventListener('click', () => openQuickHelpModal());

  // Initialize HCI Seed Data & Badges (only sync from Firestore when signed in on dashboard)
  const bootSession = getActiveSession();
  ensureSeedStorage(STORAGE_KEY_QUICK_HELP, INITIAL_QUICK_HELP);
  ensureSeedStorage(STORAGE_KEY_NOTIFICATIONS, INITIAL_NOTIFICATIONS);
  ensureSeedStorage(STORAGE_KEY_AUDIT_LOGS, INITIAL_AUDIT_LOGS);
  ensureSeedStorage(STORAGE_KEY_APPOINTMENTS, INITIAL_APPOINTMENTS);
  updateNotificationBadges();
  updateAppointmentBadges();
  renderStudentAppointments();
  updateQuickHelpBadge();
  if (isDashboardPageDOM() && bootSession) {
    if (typeof syncRemoteNotifications === 'function') syncRemoteNotifications();
    if (typeof syncRemoteAppointments === 'function') syncRemoteAppointments();
    if (typeof syncRemoteGMCRequests === 'function') syncRemoteGMCRequests();
    if (typeof syncRemoteQuickHelpTickets === 'function') syncRemoteQuickHelpTickets();
  }

  // Student Complaint Form Submit & Identity Mode Logic
  const formStudentComplaint = document.getElementById('student-complaint-form');
  const checkStudentAnon = document.getElementById('student-check-anonymous');
  const wrapperStudentComplainant = document.getElementById('student-complainant-wrapper');
  const bannerStudentSuccess = document.getElementById('student-form-success');
  const radioModeAnon = document.getElementById('mode-anonymous');
  const radioModeVerified = document.getElementById('mode-verified');
  const cardModeAnon = document.getElementById('card-mode-anonymous');
  const cardModeVerified = document.getElementById('card-mode-verified');

  function initDateTimeInput() {
    const dateInput = document.getElementById('student-input-date');
    if (dateInput && !dateInput.value) {
      const now = new Date();
      const offset = now.getTimezoneOffset() * 60000;
      const localISOTime = (new Date(now.getTime() - offset)).toISOString().slice(0, 16);
      dateInput.value = localISOTime;
    }
  }

  function updateIdentityModeUI(isAnon) {
    if (isAnon) {
      cardModeAnon?.classList.add('border-2', 'border-blue-500', 'bg-blue-50/50', 'shadow-xs');
      cardModeAnon?.classList.remove('border', 'border-slate-200', 'bg-white', 'border-[#1e293b]', 'bg-[#0c1425]', 'border-[#047857]', 'bg-[#f0fdf4]');
      cardModeVerified?.classList.remove('border-2', 'border-blue-500', 'bg-blue-50/50', 'shadow-xs', 'border-[#047857]', 'bg-[#f0fdf4]');
      cardModeVerified?.classList.add('border', 'border-slate-200', 'bg-white');
      wrapperStudentComplainant?.classList.add('hidden');
      if (checkStudentAnon) checkStudentAnon.checked = true;
    } else {
      cardModeVerified?.classList.add('border-2', 'border-blue-500', 'bg-blue-50/50', 'shadow-xs');
      cardModeVerified?.classList.remove('border', 'border-slate-200', 'bg-white', 'border-[#1e293b]', 'bg-[#0c1425]', 'border-[#047857]', 'bg-[#f0fdf4]');
      cardModeAnon?.classList.remove('border-2', 'border-blue-500', 'bg-blue-50/50', 'shadow-xs', 'border-[#047857]', 'bg-[#f0fdf4]');
      cardModeAnon?.classList.add('border', 'border-slate-200', 'bg-white');
      wrapperStudentComplainant?.classList.remove('hidden');
      if (checkStudentAnon) checkStudentAnon.checked = false;
    }
  }

  radioModeAnon?.addEventListener('change', () => updateIdentityModeUI(true));
  radioModeVerified?.addEventListener('change', () => updateIdentityModeUI(false));

  document.getElementById('btn-clear-student-form')?.addEventListener('click', () => {
    formStudentComplaint?.reset();
    if (radioModeAnon) radioModeAnon.checked = true;
    updateIdentityModeUI(true);
    setTimeout(initDateTimeInput, 50);
  });

  checkStudentAnon?.addEventListener('change', () => {
    updateIdentityModeUI(checkStudentAnon.checked);
  });

  initDateTimeInput();

  let _isSubmittingStudentComplaint = false;
  if (formStudentComplaint && formStudentComplaint.dataset.bound !== 'true') {
    formStudentComplaint.dataset.bound = 'true';
    formStudentComplaint.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (_isSubmittingStudentComplaint) return;

      const classification = (document.getElementById('student-select-classification')?.value || '').trim();
      const isAnonymousToPublic = checkStudentAnon ? checkStudentAnon.checked : false;
      const complainantInput = document.getElementById('student-input-complainant');
      const complainant = isAnonymousToPublic ? 'Confidential OSA Protected Report' : (complainantInput?.value.trim() || 'Undisclosed Complainant');

      const studentNumber = (document.getElementById('student-input-student-number')?.value || '').trim();
      const studentName = (document.getElementById('student-input-student-name')?.value || '').trim();
      const institute = (document.getElementById('student-select-institute')?.value || '').trim();
      const rawDate = document.getElementById('student-input-date')?.value || '';
      const date = rawDate ? rawDate.replace('T', ' ') : new Date().toISOString().replace('T', ' ').slice(0, 16);
      const location = (document.getElementById('student-input-location')?.value || '').trim();
      const guidanceEndorsed = document.getElementById('student-check-guidance')?.checked || false;
      const description = (document.getElementById('student-textarea-description')?.value || '').trim();

      // 1. Never fail silently: Validate all required fields
      const missing = [];
      if (!studentNumber) missing.push('Student ID Number');
      if (!studentName) missing.push('Full Student Name');
      if (!classification) missing.push('Incident Classification');
      if (!institute) missing.push('Academic Institute');
      if (!location) missing.push('Incident Location');
      if (!description) missing.push('Incident Description');

      if (missing.length > 0) {
        showSafeTrackToast(
          'Required Information Missing',
          `Please complete the following required field(s): ${missing.join(', ')}.`,
          'error',
          5000
        );
        return;
      }

      if (description.length < 20) {
        showSafeTrackToast(
          'Description Too Brief',
          'Please provide a detailed incident narrative (minimum 20 characters) to ensure the Prefect of Discipline can take appropriate action.',
          'warning',
          5000
        );
        document.getElementById('student-textarea-description')?.focus();
        return;
      }

      const submitBtn = document.getElementById('btn-submit-student-report') || formStudentComplaint.querySelector('button[type="submit"]');
      const originalBtnHtml = submitBtn ? submitBtn.innerHTML : '';
      _isSubmittingStudentComplaint = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span>Submitting Report...</span>';
      }

      const preservedStudentSession = getActiveSession() ? { ...getActiveSession() } : null;
      try {
        const session = preservedStudentSession;
        const acctIdentity = getAccountOwnerIdentity(session);
        const allCases = store.getAll();
        const nextSeq = allCases.length + 1;
        const newId = `CDM-2024-${String(nextSeq).padStart(3, '0')}`;

        const maskedAlias = isAnonymousToPublic ? `Anonymous Montalbano #${Math.floor(1000 + Math.random() * 9000)}` : '';
        const actualStudentNumber = studentNumber;
        const actualStudentName = studentName;

        const rawCase = {
          id: newId,
          studentNumber: isAnonymousToPublic ? maskedAlias : studentNumber,
          studentName: isAnonymousToPublic ? maskedAlias : studentName,
          institute,
          classification,
          date,
          location,
          complainant,
          isAnonymous: isAnonymousToPublic,
          isAnonymousToPublic: isAnonymousToPublic,
          maskedAlias: maskedAlias,
          actualStudentNumber: actualStudentNumber,
          actualStudentName: actualStudentName,
          ownerEmail: acctIdentity.email || '',
          reporterAccountId: acctIdentity.accountId || '',
          guidanceEndorsed,
          status: 'Pending',
          description: description,
          narrative: description,
          details: description,
          attachments: [],
          sanctionNotes: isAnonymousToPublic
            ? `[CONFIDENTIAL REPORT] Identity securely verified and confirmed by OSA: ${actualStudentName} (${actualStudentNumber}). Masked from public viewing.`
            : 'Submitted via SafeTrack Student Portal. Queued for Prefect of Discipline docket review.'
        };

        const newCase = await store.createCaseSynced(rawCase, true);
        const syncedId = newCase.id;

        // Upload any attached evidence photos/PDFs to FastAPI backend & compressed local fallback
        const evidenceInput = document.getElementById('student-input-evidence');
        if (evidenceInput && evidenceInput.files && evidenceInput.files.length > 0) {
          const uploadedAtts = await uploadFilesToCase(
            syncedId,
            evidenceInput.files,
            isAnonymousToPublic ? (newCase.maskedAlias || 'Anonymous Reporter') : complainant
          );
          if (uploadedAtts.length > 0) {
            newCase.attachments = uploadedAtts;
            store.updateCase({ id: syncedId, attachments: uploadedAtts }, false);
          }
        }

        // Auto-create consultation chat thread scoped strictly to the submitting account
        store.createThread({
          threadId: syncedId,
          title: `${classification} Consultation`,
          docket: syncedId,
          classification: classification,
          participant: isAnonymousToPublic ? `${newCase.maskedAlias || maskedAlias} (${actualStudentName})` : actualStudentName,
          maskedAlias: newCase.maskedAlias || maskedAlias || actualStudentName,
          studentNumber: actualStudentNumber,
          actualStudentNumber: actualStudentNumber,
          studentName: actualStudentName,
          actualStudentName: actualStudentName,
          ownerEmail: acctIdentity.email || '',
          reporterAccountId: acctIdentity.accountId || '',
          institute: institute,
          isAnonymous: isAnonymousToPublic,
          lastUpdate: 'Just now',
          unread: true,
          messages: [
            {
              id: generateClientMsgId(),
              sender: 'student',
              senderName: isAnonymousToPublic ? (newCase.maskedAlias || maskedAlias) : actualStudentName,
              text: `[Incident Filed: ${classification}] ${description.slice(0, 160)}${description.length > 160 ? '...' : ''} (Location: ${location})`,
              timestamp: getManilaTimeStr(),
              date: getManilaDateStr()
            },
            {
              id: generateClientMsgId(),
              sender: 'osa',
              senderName: 'Office of Student Affairs (Prefect)',
              text: `Hello ${isAnonymousToPublic ? 'Montalbano' : actualStudentName}. Your confidential report has been officially logged under docket ${syncedId}. A counselor or hearing officer is reviewing your submission. You can message here anytime.`,
              timestamp: getManilaTimeStr(),
              date: getManilaDateStr()
            }
          ]
        });

        // 1. Enlarged confirmation announcement below navbar
        showSafeTrackToast(
          'Incident Report Submitted',
          `Docket #${syncedId} has been officially logged with the Prefect of Discipline.`,
          'success',
          6000
        );

        // 2. Push role-separated notification bell entries for Student and Prefect Desk
        addSystemNotification({
          targetRole: 'student',
          studentNumber: actualStudentNumber,
          ownerEmail: acctIdentity.email || '',
          reporterAccountId: acctIdentity.accountId || '',
          title: `New Incident Report Logged (#${syncedId})`,
          message: `Your report (${classification}) has been officially registered under docket #${syncedId}.`,
          type: 'Incident',
          targetId: syncedId
        });
        addSystemNotification({
          targetRole: 'admin',
          studentNumber: null,
          title: `Incoming Incident Report (#${syncedId})`,
          message: `${isAnonymousToPublic ? maskedAlias : actualStudentName} (${institute}) filed: ${classification} at ${location}.`,
          type: 'Incident',
          targetId: syncedId
        });

        formStudentComplaint.reset();
        if (typeof syncCustomArticlePickerLabel === 'function') syncCustomArticlePickerLabel();
        // Guarantee active authenticated student session & UI remain intact
        if (preservedStudentSession && isStudentSession(preservedStudentSession) && !preservedStudentSession.isAdminPreview) {
          setActiveSession(preservedStudentSession);
          try { if (typeof applyUserProfileToUI === 'function') applyUserProfileToUI(getUserProfile()); } catch (_) { }
        }
        const evSum = document.getElementById('student-evidence-summary');
        const evPrev = document.getElementById('student-evidence-preview');
        if (evSum) evSum.textContent = 'No files selected yet';
        if (evPrev) { evPrev.innerHTML = ''; evPrev.classList.add('hidden'); }
        if (radioModeAnon) radioModeAnon.checked = true;
        updateIdentityModeUI(true);
        setTimeout(initDateTimeInput, 50);

        if (bannerStudentSuccess) {
          bannerStudentSuccess.innerHTML = `
            <div class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div class="flex items-center gap-2">
                <span class="font-bold text-sm text-emerald-400">Disciplinary Docket Created:</span>
                <span class="text-sm text-slate-300">Ticket <strong class="text-white font-mono">${escapeHtml(syncedId)}</strong> has been logged with the Prefect of Discipline.</span>
              </div>
              <div class="flex items-center gap-2">
                <button id="btn-shortcut-view-ticket" class="bg-[#070d1a] hover:bg-[#111c33] border border-[#1e293b] text-slate-200 hover:text-white px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition">
                  View My Tickets
                </button>
                <button id="btn-shortcut-view-chat" class="bg-[#2563eb] hover:bg-blue-600 text-white px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition shadow-[0_4px_16px_rgba(37,99,235,0.35)]">
                  Open Consultation Chat
                </button>
              </div>
            </div>
          `;
          bannerStudentSuccess.classList.remove('hidden');

          document.getElementById('btn-shortcut-view-ticket')?.addEventListener('click', () => {
            bannerStudentSuccess.classList.add('hidden');
            switchStudentTab('tickets');
          });

          document.getElementById('btn-shortcut-view-chat')?.addEventListener('click', () => {
            bannerStudentSuccess.classList.add('hidden');
            activeThreadId = syncedId;
            switchStudentTab('messages');
          });
        }

        renderStudentTickets();
      } finally {
        _isSubmittingStudentComplaint = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = originalBtnHtml;
        }
      }
    });
  }

  // Admin Case Registry Filters
  document.getElementById('input-search')?.addEventListener('input', renderRegistryTable);
  document.getElementById('filter-institute')?.addEventListener('change', renderRegistryTable);
  document.getElementById('filter-status')?.addEventListener('change', renderRegistryTable);

  document.getElementById('btn-reset-filter')?.addEventListener('click', () => {
    const sInput = document.getElementById('input-search');
    const sInst = document.getElementById('filter-institute');
    const sStat = document.getElementById('filter-status');
    if (sInput) sInput.value = '';
    if (sInst) sInst.value = 'ALL';
    if (sStat) sStat.value = 'ALL';
    renderRegistryTable();
  });

  // Close case action dropdown menus when clicking outside
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.action-menu-btn') && !e.target.closest('.case-dropdown-menu')) {
      closeAllCaseActionMenus();
    }
  });

  document.getElementById('registry-table-body')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const action = btn.getAttribute('data-action');
    const id = btn.getAttribute('data-id');

    if (action === 'inspect') {
      openInspectorModal(id);
    } else if (action === 'toggle') {
      store.toggleStatus(id);
      renderRegistryTable();
      renderAdminKPIs();
    }
  });

  // Admin Case Inspector Modal Close
  document.getElementById('btn-close-modal')?.addEventListener('click', closeInspector);
  document.getElementById('modal-case-viewer')?.addEventListener('click', (e) => {
    if (e.target === document.getElementById('modal-case-viewer')) closeInspector();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (typeof closeInspector === 'function') closeInspector();
      if (typeof closeUserProfileModal === 'function') closeUserProfileModal();
      if (typeof toggleNavDrawer === 'function') toggleNavDrawer(false);
      if (typeof closeQuickHelpModal === 'function') closeQuickHelpModal();
      if (typeof closePolicyModal === 'function') closePolicyModal();
      if (typeof closeRequestGoodMoralModal === 'function') closeRequestGoodMoralModal();
      if (typeof closeGoodMoralCertificate === 'function') closeGoodMoralCertificate();
      document.getElementById('modal-admin-docket')?.classList.add('hidden');
      document.getElementById('modal-case-viewer')?.classList.add('hidden');
      document.getElementById('modal-user-profile')?.classList.add('hidden');
      document.getElementById('modal-quick-help')?.classList.add('hidden');
    }
  });

  // Admin Quick Docket Modal ("+ New Incident")
  const modalAdminDocket = document.getElementById('modal-admin-docket');
  const btnOpenAdminDocket = document.getElementById('btn-open-admin-docket');
  const btnCloseAdminDocket = document.getElementById('btn-close-admin-docket');
  const formAdminDocket = document.getElementById('admin-docket-form');

  btnOpenAdminDocket?.addEventListener('click', () => {
    modalAdminDocket?.classList.remove('hidden');
  });

  btnCloseAdminDocket?.addEventListener('click', () => {
    modalAdminDocket?.classList.add('hidden');
  });

  modalAdminDocket?.addEventListener('click', (e) => {
    if (e.target === modalAdminDocket) modalAdminDocket.classList.add('hidden');
  });

  let _isSubmittingAdminDocket = false;
  if (formAdminDocket && formAdminDocket.dataset.bound !== 'true') {
    formAdminDocket.dataset.bound = 'true';
    formAdminDocket.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (_isSubmittingAdminDocket) return;

      const submitBtn = document.getElementById('btn-submit-admin-docket') || formAdminDocket.querySelector('button[type="submit"]');
      const originalBtnHtml = submitBtn ? submitBtn.innerHTML : '';
      _isSubmittingAdminDocket = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Creating Docket...';
      }

      try {
        const studentNumber = document.getElementById('docket-student-number').value.trim();
        const studentName = document.getElementById('docket-student-name').value.trim();
        const institute = document.getElementById('docket-institute').value || 'ICS';
        const classification = document.getElementById('docket-classification').value;
        const date = document.getElementById('docket-date').value || new Date().toISOString().split('T')[0];
        const location = document.getElementById('docket-location').value.trim();
        const guidanceEndorsed = document.getElementById('docket-guidance').checked;
        const description = document.getElementById('docket-description').value.trim();
        const sanctionNotes = document.getElementById('docket-sanctions').value.trim() || 'Awaiting initial board hearing.';

        const allCases = store.getAll();
        const nextSeq = allCases.length + 1;
        const newId = `CDM-2024-${String(nextSeq).padStart(3, '0')}`;

        const rawCase = {
          id: newId,
          studentNumber,
          studentName,
          institute,
          classification,
          date,
          location,
          complainant: 'Prefect of Discipline / OSA Intake',
          isAnonymous: false,
          isAnonymousToPublic: false,
          guidanceEndorsed,
          status: 'Pending',
          description: description,
          narrative: description,
          details: description,
          attachments: [],
          sanctionNotes
        };

        const newCase = await store.createCaseSynced(rawCase, false);
        const syncedId = newCase.id;

        const docketEvInput = document.getElementById('docket-input-evidence');
        if (docketEvInput && docketEvInput.files && docketEvInput.files.length > 0) {
          const uploadedAtts = await uploadFilesToCase(syncedId, docketEvInput.files, 'Prefect of Discipline');
          if (uploadedAtts.length > 0) {
            newCase.attachments = uploadedAtts;
            store.updateCase({ id: syncedId, attachments: uploadedAtts }, false);
          }
        }

        formAdminDocket.reset();
        const dockSum = document.getElementById('docket-evidence-summary');
        const dockPrev = document.getElementById('docket-evidence-preview');
        if (dockSum) dockSum.textContent = 'No files selected yet';
        if (dockPrev) { dockPrev.innerHTML = ''; dockPrev.classList.add('hidden'); }
        modalAdminDocket?.classList.add('hidden');

        // High-contrast confirmation toast & bell notification for admin
        showSafeTrackToast(
          'Incident Docket Logged',
          `Official case docket #${syncedId} has been registered in the disciplinary registry.`,
          'success',
          5500
        );

        addSystemNotification({
          targetRole: 'admin',
          studentNumber: studentNumber,
          title: `Official Docket #${syncedId} Registered`,
          message: `${classification} logged for ${studentName} (${institute}).`,
          type: 'Incident',
          targetId: syncedId
        });

        renderAdminKPIs();
        renderRegistryTable();
      } finally {
        _isSubmittingAdminDocket = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = originalBtnHtml;
        }
      }
    });
  }

  // Admin Clearance Verification Tool
  const verifyBtn = document.getElementById('btn-verify-clearance');
  if (verifyBtn && verifyBtn.dataset.bound !== 'true') {
    verifyBtn.dataset.bound = 'true';
    verifyBtn.addEventListener('click', handleVerifyClearanceSubmit);
  }
  const verifyInput = document.getElementById('input-verify-id');
  if (verifyInput && verifyInput.dataset.bound !== 'true') {
    verifyInput.dataset.bound = 'true';
    verifyInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleVerifyClearanceSubmit();
      }
    });
  }

  document.querySelectorAll('[data-test-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-test-id');
      const input = document.getElementById('input-verify-id');
      if (input) input.value = id;
      performClearanceVerification(id);
    });
  });

  // Reset Sample Records (custom SafeTrack confirm modal)
  document.getElementById('btn-reset-data')?.addEventListener('click', () => {
    openSafeTrackConfirmModal({
      title: 'Reset Sample Records',
      message: 'Restore SafeTrack records to the initial Colegio de Montalban baseline dataset?',
      confirmLabel: 'Reset Records',
      tone: 'danger',
      onConfirm: () => {
        store.resetToDefault();
        renderAdminKPIs();
        renderRegistryTable();
        renderStudentTickets();
        document.getElementById('clearance-result')?.classList.add('hidden');
        showSafeTrackToast('Records Restored', 'SafeTrack sample dataset restored cleanly.', 'success');
      }
    });
  });

  // Network online/offline status
  function updateNetworkStatus() {
    const badgeAdmin = document.getElementById('network-badge-admin');
    const badgeStudent = document.getElementById('network-badge-student');

    const content = navigator.onLine
      ? `<span class="network-pwa-badge"><span class="network-pwa-dot"></span>Online (PWA Ready)</span>`
      : `<span class="network-offline-badge"><span class="network-offline-dot"></span>Offline Mode (Cached)</span>`;

    if (badgeAdmin) badgeAdmin.innerHTML = content;
    if (badgeStudent) badgeStudent.innerHTML = content;
  }

  window.addEventListener('online', updateNetworkStatus);
  window.addEventListener('offline', updateNetworkStatus);
  updateNetworkStatus();

  initGMCRequestForm();
  try { initCustomArticlePicker(); } catch (e) { console.warn(e); }
  try { initCustomAptCategoryMenu(); } catch (e) { console.warn(e); }

  // Apply user profile to UI & hydrate saved profile from Cloud Firestore (only on dashboard)
  try { applyUserProfileToUI(getUserProfile()); } catch (e) { console.warn(e); }
  if (isDashboardPageDOM() && typeof syncRemoteUserProfile === 'function') syncRemoteUserProfile();

  // Auto-render student appointments on initial load
  try {
    if (typeof renderStudentAppointments === 'function') renderStudentAppointments();
    if (typeof updateAppointmentBadges === 'function') updateAppointmentBadges();
    if (typeof switchAppointmentMode === 'function') switchAppointmentMode(currentAppointmentMode || 'scheduled');
  } catch (err) {
    console.error('Error during initial appointments render:', err);
  }

  // Initialize Two-Factor Authentication Modal Listeners
  try { setup2FAEventListeners(); } catch (e) { console.warn(e); }

  // Synchronous Routing & Route Guard Initialization
  resolveCurrentRoute();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootSafeTrackApp);
} else {
  bootSafeTrackApp();
}

// Rule C: Disable Back-Forward Cache (bfcache) & re-verify storage token on every history traversal
window.addEventListener('pageshow', (event) => {
  const isLogin = isLoginRoute();
  const storedSession = getActiveSession();

  if (isLogin) {
    clearActiveSession();
    return;
  }

  if (isDashboardRoute()) {
    if (!storedSession || !storedSession.token || (storedSession.requiresVerification && storedSession.verified !== true)) {
      clearActiveSession();
      window.location.replace('./index.html');
      return;
    }
  }
});

window.addEventListener('popstate', (event) => {
  const isLogin = isLoginRoute();
  const storedSession = getActiveSession();

  if (isLogin) {
    clearActiveSession();
    showScreen('screen-login');
    if (typeof setAuthRole === 'function') { setAuthRole('student'); } else if (window.setAuthRole) { window.setAuthRole('student'); }
    return;
  }

  if (isDashboardRoute()) {
    if (!storedSession || !storedSession.token || (storedSession.requiresVerification && storedSession.verified !== true)) {
      clearActiveSession();
      window.location.replace('./index.html');
      return;
    }
    resolveCurrentRoute();
  }
});

window.addEventListener('hashchange', () => {
  resolveCurrentRoute();
});

// PWA Service Worker Registration & Live Cache Invalidation
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js?v=20261129-v3fix5')
      .then((reg) => {
        reg.update();
        console.log('SafeTrack Service Worker active:', reg.scope);
      })
      .catch((err) => {
        console.warn('SafeTrack Service Worker bypassed:', err);
      });
  });
}

// ==========================================================================
// AUTO-HIDING HORIZONTAL SWIPE BAR INDICATOR (3px, ROUNDED)
// ==========================================================================
const tabSwipeTimeouts = { student: null, admin: null };

function updateTabSwipeIndicator(role) {
  const bar = document.querySelector('.' + role + '-tabs-nav-bar');
  const track = document.querySelector('.tab-swipe-track[data-role="' + role + '"]');
  if (!bar || !track) return;
  const thumb = track.querySelector('.tab-swipe-thumb');
  if (!thumb) return;

  const scrollWidth = bar.scrollWidth;
  const clientWidth = bar.clientWidth;
  const scrollLeft = bar.scrollLeft;

  // Only activate when content actually overflows (scrollWidth > clientWidth + 2)
  if (window.innerWidth >= 1024 || scrollWidth <= clientWidth + 2) {
    track.style.opacity = '0';
    track.classList.remove('is-active');
    return;
  }

  const trackWidth = track.clientWidth || clientWidth;
  if (trackWidth > 0) {
    const thumbWidth = Math.max(24, (clientWidth / scrollWidth) * trackWidth);
    const maxScroll = scrollWidth - clientWidth;
    const maxTranslate = trackWidth - thumbWidth;
    const translateX = maxScroll > 0 ? (scrollLeft / maxScroll) * maxTranslate : 0;

    thumb.style.width = thumbWidth + 'px';
    thumb.style.transform = 'translateX(' + translateX + 'px)';
  }

  // On scroll (or touchmove), set opacity: 1 immediately
  track.style.opacity = '1';
  track.classList.add('is-active');

  // Clear and reset 700ms timeout so bar smoothly fades back to opacity: 0
  if (tabSwipeTimeouts[role]) {
    clearTimeout(tabSwipeTimeouts[role]);
  }
  tabSwipeTimeouts[role] = setTimeout(() => {
    track.style.opacity = '0';
    track.classList.remove('is-active');
  }, 700);
}
window.updateTabSwipeIndicator = updateTabSwipeIndicator;
window.updateTabScrollIndicators = function () {
  updateTabSwipeIndicator('student');
  updateTabSwipeIndicator('admin');
};

function initTabSwipeIndicators() {
  ['student', 'admin'].forEach((role) => {
    const bar = document.querySelector('.' + role + '-tabs-nav-bar');
    if (bar) {
      bar.addEventListener('scroll', () => updateTabSwipeIndicator(role), { passive: true });
      bar.addEventListener('touchmove', () => updateTabSwipeIndicator(role), { passive: true });
    }
  });
  window.addEventListener('resize', () => {
    updateTabSwipeIndicator('student');
    updateTabSwipeIndicator('admin');
  });

  // Attach appointment date listener
  const dateInput = document.getElementById('apt-input-date');
  if (dateInput) {
    const todayStr = typeof getManilaDateStr === 'function' ? getManilaDateStr() : new Date().toISOString().split('T')[0];
    if (!dateInput.value) {
      dateInput.value = todayStr;
    }
    dateInput.min = todayStr;
    dateInput.addEventListener('change', updateTimeSlotAvailability);
    dateInput.addEventListener('input', updateTimeSlotAvailability);
  }
}
window.initTabSwipeIndicators = initTabSwipeIndicators;

// ==========================================================================
// INVISIBLE SAFETRACK LOGO & BRAND NAME HOME TRIGGER
// ==========================================================================
function navigateHome(role) {
  const targetRole = role || (typeof getCurrentRole === 'function' ? getCurrentRole() : 'student');
  if (targetRole === 'admin') {
    if (typeof switchAdminTab === 'function') switchAdminTab('home');
  } else {
    if (typeof switchStudentTab === 'function') switchStudentTab('home');
  }
  if (typeof toggleNavDrawer === 'function') toggleNavDrawer(false);

  // Close any open notification dropdowns
  ['dropdown-notifications-student', 'dropdown-notifications-admin'].forEach((ddId) => {
    const dd = document.getElementById(ddId);
    if (dd) {
      dd.classList.add('hidden');
      dd.style.display = 'none';
    }
  });

  // Smooth scroll to top
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
window.navigateHome = navigateHome;

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initTabSwipeIndicators);
} else {
  initTabSwipeIndicators();
}


// ==========================================================================
// AUTOMATIC MOBILE PLATFORM DETECTION (iOS / ANDROID / DESKTOP)
// ==========================================================================
function detectSafeTrackPlatform() {
  try {
    const ua = navigator.userAgent || navigator.vendor || window.opera || '';
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const platform = isIOS ? 'ios' : (isAndroid ? 'android' : 'desktop');
    document.documentElement.dataset.platform = platform;
    document.documentElement.classList.add('platform-' + platform);
    window.safetrackPlatform = platform;
    return platform;
  } catch (e) {
    document.documentElement.dataset.platform = 'desktop';
    return 'desktop';
  }
}
window.detectSafeTrackPlatform = detectSafeTrackPlatform;
window.getSafeTrackPlatform = function () {
  return document.documentElement.dataset.platform || detectSafeTrackPlatform();
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', detectSafeTrackPlatform);
} else {
  detectSafeTrackPlatform();
}


// Live Cross-Tab & Cross-Portal Storage Synchronization for Appointments
window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEY_APPOINTMENTS) {
    if (typeof renderStudentAppointments === 'function') renderStudentAppointments();
    if (typeof updateAppointmentBadges === 'function') updateAppointmentBadges();
    if (typeof renderAdminAppointments === 'function') renderAdminAppointments();
  }
});


// ==========================================================================
// USER PROFILE MANAGEMENT & LOCAL STORAGE SYNCHRONIZATION (PER-USER SCOPED)
// ==========================================================================
const STORAGE_KEY_USER_PROFILE_LEGACY = 'safetrack_user_profile';

function getUserProfileStorageKey(session) {
  if (!session) session = getActiveSession();
  const currentUserId = session
    ? (session.studentNumber || session.student_number || session.user || session.email || session.id || 'default')
    : 'guest';
  const safeUserKey = String(currentUserId).trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '_');
  return `safetrack_user_profile_${safeUserKey}`;
}

function getDefaultProfileForSession(session) {
  if (!session) session = getActiveSession();
  if (!session) {
    return {
      fullName: 'SafeTrack Student',
      studentId: '',
      institute: 'ICS',
      programSection: '',
      email: '',
      phone: '',
      emergencyContactName: '',
      emergencyContactPhone: '',
      avatarUrl: ''
    };
  }

  const email = session.email || (String(session.user || '').includes('@') ? session.user : '') || (String(session.studentNumber || '').includes('@') ? session.studentNumber : '');

  // Single source of truth: read Student ID strictly from session / Firestore (never generate random IDs)
  let studentId = '';
  if (session.studentId && !String(session.studentId).includes('@')) {
    studentId = session.studentId;
  } else if (session.student_id && !String(session.student_id).includes('@')) {
    studentId = session.student_id;
  } else if (session.studentNumber && !String(session.studentNumber).includes('@')) {
    studentId = session.studentNumber;
  } else if (session.student_number && !String(session.student_number).includes('@')) {
    studentId = session.student_number;
  } else if (session.id && !String(session.id).includes('@')) {
    studentId = session.id;
  } else if (session.user && !String(session.user).includes('@')) {
    studentId = session.user;
  }
  if (studentId) studentId = normalizeStudentNumberFormat(studentId);

  let fullName = session.studentName || session.student_name || session.name;
  if (fullName && new RegExp('Prefect Officer Sam' + 'antha Nicole Cruz', 'i').test(fullName)) {
    fullName = 'Prefect of Discipline (OSAS)';
  }
  if (!fullName && email) {
    fullName = email.split('@')[0];
  }
  if (!fullName) {
    fullName = studentId ? `Student User (${studentId})` : 'SafeTrack Student';
  }

  const rawInst = String(session.institute || '').trim().toUpperCase();
  const validInstitutes = ['ICS', 'IBE', 'ITE'];
  return {
    fullName: fullName,
    studentId: studentId,
    institute: validInstitutes.includes(rawInst) ? rawInst : '',
    programSection: session.program || session.section || '',
    email: email || '',
    phone: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    avatarUrl: ''
  };
}

function getUserProfile() {
  const session = getActiveSession();
  const defaultProfile = getDefaultProfileForSession(session);
  const key = getUserProfileStorageKey(session);

  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      let mutatedCache = false;
      if (parsed.fullName && new RegExp('Prefect Officer Sam' + 'antha Nicole Cruz', 'i').test(parsed.fullName)) {
        parsed.fullName = 'Prefect of Discipline (OSAS)';
        mutatedCache = true;
      }
      // Clean legacy/corrupted studentId if it was set to an email or old YYYY-XXXXX-CM-0 format
      const normalizedStoredId = normalizeStudentNumberFormat(parsed.studentId);
      if (parsed.studentId && parsed.studentId.includes('@')) {
        if (!parsed.email) parsed.email = parsed.studentId;
        parsed.studentId = defaultProfile.studentId;
        mutatedCache = true;
      } else if (parsed.studentId && normalizedStoredId !== parsed.studentId) {
        parsed.studentId = normalizedStoredId;
        mutatedCache = true;
      }
      if (mutatedCache) {
        try {
          localStorage.setItem(key, JSON.stringify({ ...defaultProfile, ...parsed }));
        } catch (_) { }
      }
      return { ...defaultProfile, ...parsed };
    }
  } catch (e) {
    console.warn(`Error reading ${key}:`, e);
  }

  return defaultProfile;
}
window.getUserProfile = getUserProfile;

function applyUserProfileToUI(profile) {
  const session = getActiveSession();
  if (!profile) profile = getUserProfile();

  const effectiveName = profile.fullName || session?.studentName || session?.student_name || (session?.email ? session.email.split('@')[0] : 'SafeTrack Student');

  // Ensure effectiveId comes strictly from profile or session (never random/generated)
  let effectiveId = profile.studentId;
  if (!effectiveId || String(effectiveId).includes('@')) {
    const sessCand = session?.studentId || session?.student_id || session?.studentNumber || session?.student_number;
    effectiveId = (sessCand && !String(sessCand).includes('@')) ? sessCand : '';
  }
  if (effectiveId) effectiveId = normalizeStudentNumberFormat(effectiveId);

  // Keep session studentNumber aligned with non-email profile ID
  if (session && effectiveId && session.studentNumber !== effectiveId) {
    session.studentNumber = effectiveId;
    session.studentId = effectiveId;
    session.student_number = effectiveId;
    setActiveSession(session);
  }

  // 1. Drawer User Name
  const nameEl = document.getElementById('drawer-user-name');
  if (nameEl) nameEl.textContent = effectiveName;

  // 2. Drawer User Role / ID
  const roleEl = document.getElementById('drawer-user-role');
  if (roleEl) {
    roleEl.textContent = effectiveId
      ? `Student • ${effectiveId}${profile.programSection ? ' (' + profile.programSection + ')' : ''}`
      : `Student Portal${profile.programSection ? ' (' + profile.programSection + ')' : ''}`;
  }

  // 3. Drawer User Avatar
  const avatarEl = document.getElementById('drawer-user-avatar');
  if (avatarEl) {
    if (profile.avatarUrl) {
      avatarEl.innerHTML = `<img src="${profile.avatarUrl}" alt="${escapeHtml(effectiveName)}" class="size-full object-cover rounded-full" />`;
    } else {
      const initials = effectiveName
        .split(' ')
        .map((p) => p[0])
        .filter(Boolean)
        .slice(0, 2)
        .join('')
        .toUpperCase() || 'ST';
      avatarEl.innerHTML = `<span>${escapeHtml(initials)}</span>`;
    }
  }

  // 4. Student Top Navbar Header ID Pill
  const headerIdEl = document.getElementById('student-header-id');
  if (headerIdEl) {
    headerIdEl.textContent = effectiveId || '—';
  }

  // 5. Home Student Badge
  const homeBadge = document.getElementById('home-student-badge');
  if (homeBadge) {
    homeBadge.textContent = effectiveId || 'Student Space';
  }

  // 6. Good Moral Request Modal & Official Certificate Pre-fills
  const gmcName = document.getElementById('gmc-modal-student-name');
  const gmcId = document.getElementById('gmc-modal-student-id');
  const gmcCode = document.getElementById('gmc-modal-verification-code');
  if (gmcName) gmcName.textContent = effectiveName;
  if (gmcId) gmcId.textContent = effectiveId || '—';
  if (gmcCode) {
    gmcCode.textContent = effectiveId ? `CdM-VERIFIED-${effectiveId.replace(/[^0-9]/g, '').slice(-4) || '0000'}` : '—';
  }

  const certIdEl = document.getElementById('cert-student-id');
  const certNameEl = document.getElementById('cert-student-name');
  if (certIdEl) certIdEl.textContent = effectiveId || '—';
  if (certNameEl && effectiveName) certNameEl.textContent = effectiveName;

  // 7. Edit Profile Modal & Incident Report Form ID sync
  const profileModal = document.getElementById('modal-user-profile');
  const profileIdInput = document.getElementById('profile-input-id');
  if (profileIdInput && effectiveId && (!profileModal || !profileModal.classList.contains('hidden'))) {
    profileIdInput.value = effectiveId;
  }
  const reportIdInput = document.getElementById('student-input-student-number');
  if (reportIdInput && effectiveId && (!reportIdInput.value || reportIdInput.dataset.autoSynced === 'true')) {
    reportIdInput.value = effectiveId;
    reportIdInput.dataset.autoSynced = 'true';
  }
}
window.applyUserProfileToUI = applyUserProfileToUI;

let tempProfileAvatarData = null;

function openUserProfileModal() {
  if (typeof toggleNavDrawer === 'function') {
    toggleNavDrawer(false);
  }

  const modal = document.getElementById('modal-user-profile');
  if (!modal) return;

  const profile = getUserProfile();
  const session = getActiveSession();
  const defaultProf = getDefaultProfileForSession(session);
  tempProfileAvatarData = profile.avatarUrl || '';

  const nameInput = document.getElementById('profile-input-name');
  const idInput = document.getElementById('profile-input-id');
  const instInput = document.getElementById('profile-input-institute');
  const progInput = document.getElementById('profile-input-program');
  const emailInput = document.getElementById('profile-input-email');
  const phoneInput = document.getElementById('profile-input-phone');
  const emergNameInput = document.getElementById('profile-input-emergency-name');
  const emergPhoneInput = document.getElementById('profile-input-emergency-phone');

  // Ensure student ID is distinctly populated and never an email address
  let studentIdVal = profile.studentId || '';
  if (!studentIdVal || studentIdVal.includes('@')) {
    studentIdVal = defaultProf.studentId;
  }
  let emailVal = profile.email || defaultProf.email || session?.email || '';

  const validInstitutes = ['ICS', 'IBE', 'ITE'];
  const rawInst = String(profile.institute || defaultProf.institute || '').trim().toUpperCase();
  const selectedInstitute = validInstitutes.includes(rawInst) ? rawInst : '';

  if (nameInput) nameInput.value = profile.fullName || defaultProf.fullName || '';
  if (idInput) idInput.value = studentIdVal;
  if (instInput) instInput.value = selectedInstitute;
  if (progInput) progInput.value = profile.programSection || defaultProf.programSection || '';
  if (emailInput) emailInput.value = emailVal;
  if (phoneInput) phoneInput.value = profile.phone || '';
  if (emergNameInput) emergNameInput.value = profile.emergencyContactName || '';
  if (emergPhoneInput) emergPhoneInput.value = profile.emergencyContactPhone || '';

  updateProfilePreviewAvatar(tempProfileAvatarData, profile.fullName || defaultProf.fullName);

  modal.classList.remove('hidden');
}
window.openUserProfileModal = openUserProfileModal;

function closeUserProfileModal() {
  const modal = document.getElementById('modal-user-profile');
  if (modal) modal.classList.add('hidden');
}
window.closeUserProfileModal = closeUserProfileModal;

function updateProfilePreviewAvatar(urlOrData, name) {
  const preview = document.getElementById('profile-avatar-preview');
  if (!preview) return;
  if (urlOrData) {
    preview.innerHTML = `<img src="${urlOrData}" alt="Profile Preview" class="size-full object-cover rounded-full" />`;
  } else {
    const initials = (name || 'ST')
      .split(' ')
      .map((p) => p[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase();
    preview.innerHTML = `<span>${escapeHtml(initials || 'ST')}</span>`;
  }
}

async function handleProfilePhotoSelected(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;

  if (!String(file.type || '').startsWith('image/')) {
    showSafeTrackToast('Invalid File Type', 'Please select a valid image file (JPG, PNG, or WebP).', 'warning');
    return;
  }

  try {
    const { dataUrl } = await compressImageFileToDataUrl(file, 400, 0.8);
    tempProfileAvatarData = dataUrl;
    const nameInput = document.getElementById('profile-input-name');
    updateProfilePreviewAvatar(tempProfileAvatarData, nameInput ? nameInput.value : '');
  } catch (err) {
    if (file.size > 2 * 1024 * 1024) {
      showSafeTrackToast('Image Too Large', 'Please choose an image under 2MB.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = function (evt) {
      tempProfileAvatarData = evt.target.result;
      const nameInput = document.getElementById('profile-input-name');
      updateProfilePreviewAvatar(tempProfileAvatarData, nameInput ? nameInput.value : '');
    };
    reader.readAsDataURL(file);
  }
}
window.handleProfilePhotoSelected = handleProfilePhotoSelected;

function handleRemoveProfilePhoto() {
  tempProfileAvatarData = '';
  const fileInput = document.getElementById('profile-input-avatar');
  if (fileInput) fileInput.value = '';
  const nameInput = document.getElementById('profile-input-name');
  updateProfilePreviewAvatar('', nameInput ? nameInput.value : '');
}
window.handleRemoveProfilePhoto = handleRemoveProfilePhoto;

async function handleSaveUserProfile(e) {
  if (e && e.preventDefault) e.preventDefault();

  const session = getActiveSession();
  const defaultProfile = getDefaultProfileForSession(session);

  const nameInput = document.getElementById('profile-input-name');
  const idInput = document.getElementById('profile-input-id');
  const instInput = document.getElementById('profile-input-institute');
  const progInput = document.getElementById('profile-input-program');
  const emailInput = document.getElementById('profile-input-email');
  const phoneInput = document.getElementById('profile-input-phone');
  const emergNameInput = document.getElementById('profile-input-emergency-name');
  const emergPhoneInput = document.getElementById('profile-input-emergency-phone');

  const fullName = (nameInput?.value || '').trim() || defaultProfile.fullName;
  let studentId = (idInput?.value || '').trim();
  // Ensure student ID cannot be saved as an email address
  if (!studentId || studentId.includes('@')) {
    studentId = defaultProfile.studentId;
  }
  const institute = instInput?.value || defaultProfile.institute || '';
  const programSection = (progInput?.value || '').trim();
  const email = (emailInput?.value || '').trim() || defaultProfile.email;
  const phone = (phoneInput?.value || '').trim();
  const emergencyContactName = (emergNameInput?.value || '').trim();
  const emergencyContactPhone = (emergPhoneInput?.value || '').trim();

  const newProfile = {
    fullName,
    studentId,
    institute,
    programSection,
    email,
    phone,
    emergencyContactName,
    emergencyContactPhone,
    avatarUrl: tempProfileAvatarData || ''
  };

  const key = getUserProfileStorageKey(session);
  if (!safeStorageSetItem(key, JSON.stringify(newProfile))) {
    // Strip oversized avatar if browser quota is tight and persist core profile cleanly
    newProfile.avatarUrl = '';
    safeStorageSetItem(key, JSON.stringify(newProfile));
  }

  // Sync to session object without mutating identity of another user
  if (session) {
    session.studentName = fullName;
    session.studentNumber = studentId;
    session.institute = institute;
    session.email = email;
    setActiveSession(session);
  }

  // Immediately apply updates to UI
  applyUserProfileToUI(newProfile);

  // Persist profile edits directly to Cloud Firestore
  let syncedToDb = false;
  if (window.SafeTrackAPI && typeof window.SafeTrackAPI.updateUserProfile === 'function' && session) {
    const syncIdentifier = session.username || session.email || session.studentNumber || session.user || studentId;
    const apiRes = await window.SafeTrackAPI.updateUserProfile({
      identifier: syncIdentifier,
      studentNumber: studentId,
      studentName: fullName,
      institute: institute,
      section: programSection,
      email: email,
      phone: phone,
      emergencyContactName: emergencyContactName,
      emergencyContactPhone: emergencyContactPhone,
      avatarUrl: (tempProfileAvatarData && tempProfileAvatarData.length < 700000) ? tempProfileAvatarData : undefined
    });
    if (apiRes && apiRes.ok) syncedToDb = true;
  }

  // If user also typed a new password inside Security & Password before clicking Save Profile Changes, save it instead of silently discarding
  const typedNewPass = (document.getElementById('profile-input-new-pass')?.value || '').trim();
  const typedConfirmPass = (document.getElementById('profile-input-confirm-pass')?.value || '').trim();
  if (typedNewPass || typedConfirmPass) {
    const pwdSaved = await handleChangePasswordSubmit();
    if (!pwdSaved) return;
  }

  closeUserProfileModal();

  if (typeof showSafeTrackToast === 'function') {
    showSafeTrackToast(
      'Profile Updated',
      syncedToDb ? 'Your account information has been saved to Cloud Firestore.' : 'Your profile changes were saved locally.',
      'success',
      4000
    );
  }
}
window.handleSaveUserProfile = handleSaveUserProfile;

function togglePasswordChangeSection() {
  const section = document.getElementById('section-change-password');
  const btn = document.getElementById('pwd-section-toggle-btn');
  if (!section) return;
  const isHidden = section.classList.contains('hidden');
  if (isHidden) {
    section.classList.remove('hidden');
    if (btn) btn.textContent = 'Hide ▴';
  } else {
    section.classList.add('hidden');
    if (btn) btn.textContent = 'Change Password ▾';
  }
}
window.togglePasswordChangeSection = togglePasswordChangeSection;

async function handleChangePasswordSubmit() {
  const session = getActiveSession();
  const profile = typeof getUserProfile === 'function' ? getUserProfile() : null;

  const currentPassInput = document.getElementById('profile-input-current-pass');
  const newPassInput = document.getElementById('profile-input-new-pass');
  const confirmPassInput = document.getElementById('profile-input-confirm-pass');
  const errBox = document.getElementById('pwd-change-error');
  const succBox = document.getElementById('pwd-change-success');
  const submitBtn = document.getElementById('btn-submit-pwd-change');

  if (errBox) { errBox.classList.add('hidden'); errBox.textContent = ''; }
  if (succBox) { succBox.classList.add('hidden'); succBox.textContent = ''; }

  const currentPass = (currentPassInput?.value || '').trim();
  const newPass = (newPassInput?.value || '').trim();
  const confirmPass = (confirmPassInput?.value || '').trim();
  const isFirstPasswordSetup = profile?.hasPassword === false || (Boolean(session?.email) && session?.authProvider === 'gmail' && profile?.hasPassword !== true);

  if (!currentPass && !isFirstPasswordSetup) {
    if (errBox) {
      errBox.textContent = 'Please enter your current password or default PIN (or leave blank only if setting a password for the first time via Gmail).';
      errBox.classList.remove('hidden');
    }
    return false;
  }

  if (!newPass || newPass.length < 6) {
    if (errBox) {
      errBox.textContent = 'New password must be at least 6 characters long.';
      errBox.classList.remove('hidden');
    }
    return false;
  }

  if (newPass !== confirmPass) {
    if (errBox) {
      errBox.textContent = 'New password and confirmation do not match.';
      errBox.classList.remove('hidden');
    }
    return false;
  }

  const email = session?.email || profile?.email || '';
  const identifier = session?.username || session?.studentNumber || session?.user || profile?.studentId || email || '';
  if (!identifier && !email) {
    if (errBox) {
      errBox.textContent = 'Could not determine active account identifier. Please log in again.';
      errBox.classList.remove('hidden');
    }
    return false;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span>Saving to Cloud Database...</span>';
  }

  try {
    if (window.SafeTrackAPI && typeof window.SafeTrackAPI.changePassword === 'function') {
      const result = await window.SafeTrackAPI.changePassword(identifier, currentPass, newPass, email);
      if (result.ok) {
        if (profile) {
          profile.hasPassword = true;
          safeStorageSetItem(getUserProfileStorageKey(session), JSON.stringify(profile));
        }
        if (succBox) {
          succBox.textContent = 'Password successfully updated and saved to Cloud Firestore!';
          succBox.classList.remove('hidden');
        }
        if (currentPassInput) currentPassInput.value = '';
        if (newPassInput) newPassInput.value = '';
        if (confirmPassInput) confirmPassInput.value = '';
        if (typeof showSafeTrackToast === 'function') {
          showSafeTrackToast('Password Updated', 'Your new password has been securely saved to the database.', 'success', 5000);
        }
        return true;
      } else {
        if (errBox) {
          errBox.textContent = result.detail || 'Failed to update password. Please verify your current password.';
          errBox.classList.remove('hidden');
        }
        return false;
      }
    } else {
      if (succBox) {
        succBox.textContent = 'Password updated in local session.';
        succBox.classList.remove('hidden');
      }
      return true;
    }
  } catch (e) {
    if (errBox) {
      errBox.textContent = e.message || 'An unexpected error occurred while saving password.';
      errBox.classList.remove('hidden');
    }
    return false;
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
          <polyline points="17 21 17 13 7 13 7 21"/>
          <polyline points="7 3 7 8 15 8"/>
        </svg>
        <span>Save New Password to Database</span>
      `;
    }
  }
}

// ========================================================
// CUSTOM ACCESSIBLE DROPDOWNS: ARTICLE SELECTION & CONSULTATION CATEGORY
// ========================================================
const SAFETRACK_ARTICLE_META = {
  'Article VI, Sec 4.55': { summary: 'Digital defamation, threats, non-consensual sharing, or repeated online harassment (RA 10627 / RA 10175).' },
  'Article VI, Sec 4.56': { summary: 'Unauthorized generative AI submissions, academic falsification, or fabrication of coursework.' },
  'Article VI, Sec 4.54': { summary: 'Recording lectures, counseling sessions, or campus discussions without express written consent.' },
  'Article VI, Sec 4.57': { summary: 'Unsanctioned fundraising, commercial solicitation, or unauthorized fee collection on campus.' },
  'Article VI, Sec 4.10': { summary: 'Repeated failure to display official Colegio de Montalban student ID or prescribed uniform.' },
  'Article VI, Sec 4.9': { summary: 'Violation of institute dress code, prohibited grooming standards, or restricted accessories.' },
  'Article VI, Sec 4.5': { summary: 'Acts disrupting academic instruction, campus assemblies, or institutional peace and order.' },
  'Article VI, Sec 4.36': { summary: 'Willful damage, graffiti, tampering, or destruction of Colegio facilities and equipment.' },
  'Article VI, Sec 4.3': { summary: 'Use or possession of tobacco, cigarettes, or electronic vaping devices inside campus zones.' },
  'Article VI, Sec 4.7': { summary: 'Bringing intoxicating beverages or entering campus premises under alcoholic influence.' },
  'Article VI, Sec 4.8': { summary: 'Engaging in betting, gambling games, or wagered pools anywhere on college grounds.' },
  'Article VI, Sec 4.39': { summary: 'Possession of bladed items, firearms, explosives, or hazardous weapons on campus.' },
  'Article VI, Sec 4.45': { summary: 'Initiation rites, hazing, or recruitment into unrecognized fraternities/sororities (RA 11053).' },
  'Article VI, Sec 4.51': { summary: 'Unwanted sexual advances, lewd conduct, or gender-based harassment (RA 11313 Safe Spaces).' },
  'Article VI, Sec 4.53': { summary: 'Other general infractions against institutional policies, student decorum, or OSAS directives.' }
};

function syncCustomArticlePickerLabel() {
  const select = document.getElementById('student-select-classification');
  const label = document.getElementById('student-article-trigger-label');
  const listbox = document.getElementById('student-article-listbox');
  if (!select || !label) return;
  const val = select.value || select.options?.[0]?.value || '';
  label.textContent = val;
  if (listbox) {
    listbox.querySelectorAll('[role="option"]').forEach((optEl) => {
      const isActive = optEl.dataset.value === val;
      optEl.classList.toggle('is-selected', isActive);
      optEl.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
  }
}
window.syncCustomArticlePickerLabel = syncCustomArticlePickerLabel;

function initCustomArticlePicker() {
  const select = document.getElementById('student-select-classification');
  const listbox = document.getElementById('student-article-listbox');
  if (!select || !listbox) return;

  listbox.innerHTML = Array.from(select.options).map((opt) => {
    const full = opt.value || opt.textContent.trim();
    const parts = full.split(' — ');
    const code = parts[0] || full;
    const title = parts[1] || '';
    const desc = SAFETRACK_ARTICLE_META[code]?.summary || 'Official Student Handbook Section 4 classification';
    const selected = opt.selected ? 'true' : 'false';
    return `
      <button type="button" role="option" aria-selected="${selected}" data-value="${escapeHtml(full)}"
        class="st-select-option ${opt.selected ? 'is-selected' : ''}">
        <div class="st-select-option-main">
          <div class="st-select-option-header">
            <span class="st-select-code">${escapeHtml(code)}</span>
            ${title ? `<span class="st-select-title">${escapeHtml(title)}</span>` : ''}
          </div>
          <div class="st-select-desc">${escapeHtml(desc)}</div>
        </div>
        <svg class="st-select-check shrink-0" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="20 6 9 17 4 12"/></svg>
      </button>
    `;
  }).join('');

  listbox.querySelectorAll('[role="option"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const chosen = btn.dataset.value || '';
      select.value = chosen;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      syncCustomArticlePickerLabel();
      closeAllSafeTrackSelectMenus();
    });
  });

  if (select.dataset.pickerBound !== 'true') {
    select.dataset.pickerBound = 'true';
    select.addEventListener('change', syncCustomArticlePickerLabel);
  }
  syncCustomArticlePickerLabel();
}
window.initCustomArticlePicker = initCustomArticlePicker;

function toggleArticleSelectionMenu(pickerId = 'student-article-picker') {
  const root = document.getElementById(pickerId);
  const listbox = document.getElementById('student-article-listbox');
  const trigger = document.getElementById('student-article-trigger');
  if (!listbox || !trigger) return;
  const isHidden = listbox.classList.contains('hidden');
  closeAllSafeTrackSelectMenus();
  if (isHidden) {
    if (!listbox.innerHTML.trim()) initCustomArticlePicker();
    syncCustomArticlePickerLabel();
    listbox.classList.remove('hidden');
    trigger.setAttribute('aria-expanded', 'true');
    root?.classList.add('is-open');
  }
}
window.toggleArticleSelectionMenu = toggleArticleSelectionMenu;

const SAFETRACK_APT_CAT_DESC = {
  'Disciplinary Review': 'Discuss pending docket status, summons, or appeal procedures with OSAS.',
  'Guidance Session': 'Confidential wellness counseling & psychosocial support at CGCC Room 201.',
  'Good Moral Clearance': 'Verify disciplinary holds or expedite Certificate of Good Moral issuance.',
  'Peer Dispute Mediation': 'Structured amicable settlement and restorative mediation between students.',
  'General Welfare': 'Academic accommodation, emergency welfare aid, or student concerns.'
};

function syncCustomAptCategoryLabel() {
  const select = document.getElementById('apt-input-category');
  const label = document.getElementById('apt-category-trigger-label');
  const listbox = document.getElementById('apt-category-listbox');
  if (!select || !label) return;
  const opt = select.options[select.selectedIndex] || select.options[0];
  label.textContent = opt ? opt.textContent.trim() : '';
  if (listbox) {
    listbox.querySelectorAll('[role="option"]').forEach((el) => {
      const active = el.dataset.value === select.value;
      el.classList.toggle('is-selected', active);
      el.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }
}

function initCustomAptCategoryMenu() {
  const select = document.getElementById('apt-input-category');
  const listbox = document.getElementById('apt-category-listbox');
  if (!select || !listbox) return;

  listbox.innerHTML = Array.from(select.options).map((opt) => {
    const val = opt.value;
    const text = opt.textContent.trim();
    const desc = SAFETRACK_APT_CAT_DESC[val] || 'Official OSAS & CGCC consultation service.';
    return `
      <button type="button" role="option" aria-selected="${opt.selected ? 'true' : 'false'}" data-value="${escapeHtml(val)}"
        class="st-select-option ${opt.selected ? 'is-selected' : ''}">
        <div class="st-select-option-main">
          <div class="st-select-title">${escapeHtml(text)}</div>
          <div class="st-select-desc">${escapeHtml(desc)}</div>
        </div>
        <svg class="st-select-check shrink-0" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="20 6 9 17 4 12"/></svg>
      </button>
    `;
  }).join('');

  listbox.querySelectorAll('[role="option"]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      select.value = btn.dataset.value || '';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      syncCustomAptCategoryLabel();
      closeAllSafeTrackSelectMenus();
    });
  });

  if (select.dataset.catBound !== 'true') {
    select.dataset.catBound = 'true';
    select.addEventListener('change', syncCustomAptCategoryLabel);
  }
  syncCustomAptCategoryLabel();
}
window.initCustomAptCategoryMenu = initCustomAptCategoryMenu;

function toggleCustomAptCategoryMenu() {
  const listbox = document.getElementById('apt-category-listbox');
  const trigger = document.getElementById('apt-category-trigger');
  const root = document.getElementById('apt-category-dropdown');
  if (!listbox || !trigger) return;
  const isHidden = listbox.classList.contains('hidden');
  closeAllSafeTrackSelectMenus();
  if (isHidden) {
    if (!listbox.innerHTML.trim()) initCustomAptCategoryMenu();
    syncCustomAptCategoryLabel();
    listbox.classList.remove('hidden');
    trigger.setAttribute('aria-expanded', 'true');
    root?.classList.add('is-open');
  }
}
window.toggleCustomAptCategoryMenu = toggleCustomAptCategoryMenu;

function closeAllSafeTrackSelectMenus() {
  document.querySelectorAll('.st-custom-select-menu').forEach((el) => el.classList.add('hidden'));
  document.querySelectorAll('.st-custom-select-trigger').forEach((t) => t.setAttribute('aria-expanded', 'false'));
  document.querySelectorAll('.st-article-picker, .st-custom-dropdown').forEach((w) => w.classList.remove('is-open'));
}

if (!window.__safeTrackDropdownGlobalBound) {
  window.__safeTrackDropdownGlobalBound = true;
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.st-article-picker') && !e.target.closest('.st-custom-dropdown')) {
      closeAllSafeTrackSelectMenus();
    }
    if (!e.target.closest('#osas-composer-plus-btn') && !e.target.closest('#osas-composer-menu')) {
      if (typeof closeOSASComposerMenu === 'function') closeOSASComposerMenu();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllSafeTrackSelectMenus();
      if (typeof closeOSASComposerMenu === 'function') closeOSASComposerMenu();
      closeSafeTrackConfirmModal();
    }
  });
}
window.handleChangePasswordSubmit = handleChangePasswordSubmit;

// ========================================================
// PROFILE FIRESTORE HYDRATION, FORGOT PIN & USER DIRECTORY
// ========================================================
let _lastProfileSyncAt = 0;
let _profileSyncInFlight = null;
let _liveProfilePollTimer = null;
let _liveProfileListenersBound = false;

async function syncRemoteUserProfile(force = false) {
  const session = typeof getActiveSession === 'function' ? getActiveSession() : null;
  if (!session || !isDashboardPageDOM() || !window.SafeTrackAPI || typeof window.SafeTrackAPI.fetchUserProfile !== 'function') return;

  if (_profileSyncInFlight) return _profileSyncInFlight;
  const now = Date.now();
  if (!force && (now - _lastProfileSyncAt) < 4000) return;
  _lastProfileSyncAt = now;

  const runSync = async () => {
    const isAdmin = typeof isAdminSession === 'function' ? isAdminSession(session) : false;
    // Prefer stable authenticated email or UID first so manual Firestore studentId edits are always found
    const lookupId = isAdmin
      ? (session.username || session.email || null)
      : (session.email || session.uid || ((session.studentNumber && !session.studentNumber.includes('@')) ? session.studentNumber : session.user));
    if (!lookupId || lookupId === 'ANONYMOUS' || /prefect of discipline/i.test(lookupId)) return;

    const remote = await window.SafeTrackAPI.fetchUserProfile(lookupId, session.email || null, session.uid || null);
    if (!remote) return;

    const prevKey = getUserProfileStorageKey(session);
    const existingLocal = getUserProfile();
    const prevId = normalizeStudentNumberFormat(existingLocal.studentId || session.studentNumber || '');
    const rawRemoteId = remote.studentId || remote.student_id || remote.studentNumber || remote.student_number || '';
    const liveRemoteId = (rawRemoteId && !String(rawRemoteId).includes('@'))
      ? normalizeStudentNumberFormat(rawRemoteId)
      : existingLocal.studentId;

    const rawInstitute = remote.institute || existingLocal.institute || 'ICS';
    const normalizedInstitute = typeof normalizeInstituteCode === 'function'
      ? normalizeInstituteCode(rawInstitute)
      : String(rawInstitute).trim().toUpperCase();

    const remoteHasPwd = typeof remote.hasPassword === 'boolean'
      ? remote.hasPassword
      : (typeof remote.has_password === 'boolean' ? remote.has_password : existingLocal.hasPassword);
    const merged = {
      ...existingLocal,
      fullName: remote.studentName || remote.student_name || existingLocal.fullName,
      studentId: liveRemoteId,
      institute: normalizedInstitute,
      programSection: remote.section || remote.program || existingLocal.programSection,
      email: remote.email || existingLocal.email,
      phone: remote.phone || existingLocal.phone,
      hasPassword: remoteHasPwd,
      emergencyContactName: remote.emergencyContactName || remote.emergency_contact_name || existingLocal.emergencyContactName,
      emergencyContactPhone: remote.emergencyContactPhone || remote.emergency_contact_phone || existingLocal.emergencyContactPhone,
      avatarUrl: remote.avatarUrl || remote.avatar_url || existingLocal.avatarUrl
    };

    const idChanged = Boolean(liveRemoteId && liveRemoteId !== prevId);

    try {
      session.studentName = merged.fullName;
      if (merged.studentId && !String(merged.studentId).includes('@')) {
        session.studentNumber = merged.studentId;
        session.student_number = merged.studentId;
        session.studentId = merged.studentId;
        if (session.user && !String(session.user).includes('@')) session.user = merged.studentId;
      }
      if (merged.institute) session.institute = merged.institute;
      if (merged.email) session.email = merged.email;

      const newKey = getUserProfileStorageKey(session);
      localStorage.setItem(newKey, JSON.stringify(merged));
      if (prevKey !== newKey) {
        localStorage.removeItem(prevKey);
      }

      // Keep local submitted reports/GMC requests aligned with the updated live Student ID
      let caseOrGmcUpdated = idChanged;
      if ((idChanged || merged.studentId) && !isAdmin && typeof store !== 'undefined' && store) {
        const myReports = store.getMyReports();
        let caseUpdated = false;
        const normFull = String(merged.fullName || '').trim().toLowerCase();
        myReports.forEach((c) => {
          const sameSelfName = !c.studentName || (normFull && String(c.studentName).trim().toLowerCase() === normFull);
          if (!c.isAnonymous && merged.studentId && (!c.studentNumber || c.studentNumber === prevId || c.actualStudentNumber === prevId || sameSelfName)) {
            if (c.studentNumber !== merged.studentId || c.actualStudentNumber !== merged.studentId) {
              c.studentNumber = merged.studentId;
              c.actualStudentNumber = merged.studentId;
              caseUpdated = true;
            }
          } else if (c.actualStudentNumber === prevId && merged.studentId && c.actualStudentNumber !== merged.studentId) {
            c.actualStudentNumber = merged.studentId;
            caseUpdated = true;
          }
        });
        if (caseUpdated) {
          store.saveCases(store.getAll());
          caseOrGmcUpdated = true;
        }
        const gmcList = typeof getGMCRequests === 'function' ? getGMCRequests() : [];
        let gmcChanged = false;
        gmcList.forEach((r) => {
          if (doesRecordBelongToStudent(r, session) && merged.studentId && r.studentId !== merged.studentId) {
            r.studentId = merged.studentId;
            r.verificationCode = `CdM-VERIFIED-${merged.studentId.replace(/[^0-9]/g, '').slice(-4) || '0000'}`;
            gmcChanged = true;
          }
        });
        if (gmcChanged && typeof saveGMCRequests === 'function') {
          saveGMCRequests(gmcList);
          caseOrGmcUpdated = true;
        }
      }

      setActiveSession(session);
      var _shouldRefreshStudentViews = caseOrGmcUpdated;
    } catch (e) {
      console.warn('Could not persist hydrated profile locally:', e);
    }

    applyUserProfileToUI(merged);

    if (!isAdmin && (_shouldRefreshStudentViews || force)) {
      if (typeof renderStudentClearance === 'function') renderStudentClearance();
      if (typeof renderStudentTickets === 'function') renderStudentTickets();
      if (typeof renderStudentAppointments === 'function') renderStudentAppointments();
      if (typeof syncRemoteGMCRequests === 'function') syncRemoteGMCRequests(idChanged);
    }
  };

  _profileSyncInFlight = runSync().finally(() => {
    _profileSyncInFlight = null;
  });
  return _profileSyncInFlight;
}
window.syncRemoteUserProfile = syncRemoteUserProfile;

function startLiveFirestoreProfileSync() {
  if (!isDashboardPageDOM()) return;
  if (!_liveProfileListenersBound) {
    _liveProfileListenersBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') syncRemoteUserProfile();
    });
    window.addEventListener('focus', () => syncRemoteUserProfile());
  }
  if (_liveProfilePollTimer) clearInterval(_liveProfilePollTimer);
  _liveProfilePollTimer = setInterval(() => {
    const sess = typeof getActiveSession === 'function' ? getActiveSession() : null;
    if (sess && isStudentSession(sess) && document.visibilityState === 'visible') {
      syncRemoteUserProfile();
    }
  }, 12000);
}
window.startLiveFirestoreProfileSync = startLiveFirestoreProfileSync;

let _forgotResetTempToken = null;

function openForgotPasswordModal(roleHint = 'student') {
  const modal = document.getElementById('modal-forgot-password');
  if (!modal) return;
  resetForgotPasswordStep();

  const prefill = roleHint === 'admin'
    ? (document.getElementById('input-admin-auth-user')?.value || '')
    : (document.getElementById('auth-input-user')?.value || '');
  const idEl = document.getElementById('forgot-input-identifier');
  if (idEl && prefill) idEl.value = prefill.trim();

  modal.classList.remove('hidden');
  modal.style.display = 'flex';
  setTimeout(() => document.getElementById('forgot-input-identifier')?.focus(), 80);
}
window.openForgotPasswordModal = openForgotPasswordModal;

function closeForgotPasswordModal() {
  const modal = document.getElementById('modal-forgot-password');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
}
window.closeForgotPasswordModal = closeForgotPasswordModal;

function resetForgotPasswordStep() {
  _forgotResetTempToken = null;
  document.getElementById('forgot-step-request')?.classList.remove('hidden');
  document.getElementById('forgot-step-verify')?.classList.add('hidden');
  document.getElementById('forgot-error-alert')?.classList.add('hidden');
  document.getElementById('forgot-status-alert')?.classList.add('hidden');
  const otpEl = document.getElementById('forgot-input-otp');
  const newEl = document.getElementById('forgot-input-new-pass');
  const confEl = document.getElementById('forgot-input-confirm-pass');
  if (otpEl) otpEl.value = '';
  if (newEl) newEl.value = '';
  if (confEl) confEl.value = '';
}
window.resetForgotPasswordStep = resetForgotPasswordStep;

async function handleForgotRequestSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();
  const errBox = document.getElementById('forgot-error-alert');
  const errMsg = document.getElementById('forgot-error-msg');
  const statBox = document.getElementById('forgot-status-alert');
  const statMsg = document.getElementById('forgot-status-msg');
  const btn = document.getElementById('btn-send-reset-otp');

  errBox?.classList.add('hidden');
  statBox?.classList.add('hidden');

  const identifier = (document.getElementById('forgot-input-identifier')?.value || '').trim();
  const email = (document.getElementById('forgot-input-email')?.value || '').trim() || null;
  if (!identifier) return;

  if (btn) { btn.disabled = true; btn.textContent = 'Sending Reset Code...'; }
  try {
    const res = await window.SafeTrackAPI.requestPasswordReset(identifier, email);
    if (!res.ok) {
      if (errMsg) errMsg.textContent = res.detail || 'Could not dispatch reset code.';
      errBox?.classList.remove('hidden');
      return;
    }
    _forgotResetTempToken = res.data.tempToken;
    const maskedEl = document.getElementById('forgot-masked-email');
    if (maskedEl) maskedEl.textContent = res.data.maskedEmail || 'your registered email';
    if (statMsg) statMsg.textContent = res.data.message || 'Verification code sent.';
    statBox?.classList.remove('hidden');
    document.getElementById('forgot-step-request')?.classList.add('hidden');
    document.getElementById('forgot-step-verify')?.classList.remove('hidden');
    setTimeout(() => document.getElementById('forgot-input-otp')?.focus(), 80);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Send 6-Digit Reset Code'; }
  }
}
window.handleForgotRequestSubmit = handleForgotRequestSubmit;

async function handleForgotConfirmSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();
  const errBox = document.getElementById('forgot-error-alert');
  const errMsg = document.getElementById('forgot-error-msg');
  const statBox = document.getElementById('forgot-status-alert');
  const statMsg = document.getElementById('forgot-status-msg');
  const btn = document.getElementById('btn-confirm-reset-pwd');

  errBox?.classList.add('hidden');

  const otp = (document.getElementById('forgot-input-otp')?.value || '').trim();
  const newPass = (document.getElementById('forgot-input-new-pass')?.value || '').trim();
  const confPass = (document.getElementById('forgot-input-confirm-pass')?.value || '').trim();

  if (!_forgotResetTempToken) {
    if (errMsg) errMsg.textContent = 'Reset session expired. Please request a new code.';
    errBox?.classList.remove('hidden');
    return;
  }
  if (newPass.length < 6) {
    if (errMsg) errMsg.textContent = 'Password must be at least 6 characters long.';
    errBox?.classList.remove('hidden');
    return;
  }
  if (newPass !== confPass) {
    if (errMsg) errMsg.textContent = 'Passwords do not match.';
    errBox?.classList.remove('hidden');
    return;
  }

  if (btn) { btn.disabled = true; btn.textContent = 'Verifying & Saving...'; }
  try {
    const res = await window.SafeTrackAPI.confirmPasswordReset(_forgotResetTempToken, otp, newPass);
    if (!res.ok) {
      if (errMsg) errMsg.textContent = res.detail || 'Invalid verification code.';
      errBox?.classList.remove('hidden');
      return;
    }
    if (statMsg) statMsg.textContent = res.data.message || 'Password updated! You may now sign in.';
    statBox?.classList.remove('hidden');
    setTimeout(() => closeForgotPasswordModal(), 1600);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Verify Code & Reset Password'; }
  }
}
window.handleForgotConfirmSubmit = handleForgotConfirmSubmit;

let _cachedAdminUsers = [];

function openAdminUsersModal() {
  if (!isAdminSession(getActiveSession())) {
    if (typeof showSafeTrackToast === 'function') {
      showSafeTrackToast('Access Restricted', 'User Directory & Account Enrollment is restricted to OSAS Administrators.', 'warning');
    }
    return;
  }
  if (typeof toggleNavDrawer === 'function') toggleNavDrawer(false);
  const modal = document.getElementById('modal-admin-users');
  if (!modal) return;
  modal.classList.remove('hidden');
  modal.style.display = 'flex';
  loadAdminUsersDirectory();
}
window.openAdminUsersModal = openAdminUsersModal;

function closeAdminUsersModal() {
  const modal = document.getElementById('modal-admin-users');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
}
window.closeAdminUsersModal = closeAdminUsersModal;

function toggleEnrollUserForm(forceOpen = null) {
  const form = document.getElementById('admin-create-user-form');
  if (!form) return;
  const shouldShow = forceOpen === null ? form.classList.contains('hidden') : Boolean(forceOpen);
  if (shouldShow) {
    form.classList.remove('hidden');
    const bodyEl = form.closest('.st-admin-users-body');
    if (bodyEl) bodyEl.scrollTop = 0;
    setTimeout(() => {
      try { form.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) { }
      document.getElementById('enroll-user-id')?.focus();
    }, 80);
  } else {
    form.classList.add('hidden');
  }
}
window.toggleEnrollUserForm = toggleEnrollUserForm;

async function loadAdminUsersDirectory() {
  const tbody = document.getElementById('admin-users-table-body');
  const banner = document.getElementById('admin-users-status-banner');
  if (banner) banner.classList.add('hidden');
  if (tbody) {
    tbody.innerHTML = '<tr><td colspan="6" class="py-6 text-center text-slate-500 dark:text-slate-400">Loading registered users from Cloud Firestore...</td></tr>';
  }
  const res = await window.SafeTrackAPI.fetchUsers();
  if (!res || !res.ok) {
    const detail = res?.detail || 'Backend API unavailable.';
    const isNetworkErr = /fetch|network|abort|timeout/i.test(detail);
    if (banner) {
      banner.className = 'mt-3 p-3.5 rounded-xl border border-amber-400/50 bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-200 text-xs leading-relaxed shrink-0';
      banner.innerHTML = isNetworkErr
        ? `<strong>Offline / Separate-Port Notice:</strong> Unable to reach the live backend API at <code class="font-mono">${escapeHtml(SAFETRACK_API_BASE)}</code>. Start the FastAPI server (<code class="font-mono">uvicorn main:app --port 8000</code>) or browse via port 8000 to view and enroll live Firestore accounts. Showing active session &amp; reference directory below.`
        : `<strong>Directory Access Notice:</strong> ${escapeHtml(detail)}`;
      banner.classList.remove('hidden');
    }
    const activeSess = typeof getActiveSession === 'function' ? getActiveSession() : null;
    const fallbackUsers = [];
    if (activeSess) {
      fallbackUsers.push({
        studentNumber: activeSess.studentNumber || activeSess.username || activeSess.user,
        studentName: activeSess.studentName || activeSess.user || 'Active User',
        roleType: activeSess.roleType || 'admin',
        institute: activeSess.institute || 'OSAS',
        email: activeSess.email || '—',
        hasPassword: true
      });
    }
    _cachedAdminUsers = fallbackUsers;
    renderAdminUsersTable();
    return;
  }
  _cachedAdminUsers = Array.isArray(res.data?.items) ? res.data.items : [];
  renderAdminUsersTable();
}
window.loadAdminUsersDirectory = loadAdminUsersDirectory;

function renderAdminUsersTable() {
  const tbody = document.getElementById('admin-users-table-body');
  const countBadge = document.getElementById('admin-users-count-badge');
  const roleFilter = document.getElementById('admin-users-role-filter')?.value || 'all';
  const q = (document.getElementById('admin-users-search')?.value || '').trim().toLowerCase();
  if (!tbody) return;

  const filtered = _cachedAdminUsers.filter(u => {
    const rType = (u.roleType || u.role_type || 'student').toLowerCase();
    if (roleFilter === 'student' && rType !== 'student') return false;
    if (roleFilter === 'admin' && rType === 'student') return false;
    if (q) {
      const hay = `${u.studentNumber || u.id || ''} ${u.studentName || ''} ${u.email || ''} ${u.institute || ''} ${u.role || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (countBadge) countBadge.textContent = `${filtered.length} user(s)`;
  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center text-slate-500 dark:text-slate-400">No matching users found in directory.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(u => {
    const uid = u.studentNumber || u.student_number || u.id || '—';
    const name = u.studentName || u.student_name || '—';
    const roleType = (u.roleType || u.role_type || 'student').toLowerCase();
    const roleLabel = roleType === 'prefect' ? 'Prefect' : (roleType === 'guidance' ? 'Guidance' : (roleType === 'admin' ? 'Admin' : 'Student'));
    const isElevated = roleType === 'admin' || roleType === 'prefect' || roleType === 'guidance';
    const roleBadge = isElevated
      ? `<span class="px-2.5 py-0.5 rounded-full bg-purple-100 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-500/30 font-semibold text-[11px]">${roleLabel}</span>`
      : '<span class="px-2.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30 font-semibold text-[11px]">Student</span>';
    const inst = u.institute || '—';
    const email = u.email || '—';
    const pwdBadge = u.hasPassword || u.has_password
      ? '<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 font-semibold text-[11px]">Password Set</span>'
      : '<span class="px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 font-semibold text-[11px]">Default / PIN</span>';
    return `
      <tr class="transition-colors">
        <td class="py-3 px-3.5 font-mono font-semibold text-[#0F172A] dark:text-[#F8FAFC] whitespace-nowrap">${escapeHtml(uid)}</td>
        <td class="py-3 px-3.5 font-medium text-[#0F172A] dark:text-[#F8FAFC]">${escapeHtml(name)}</td>
        <td class="py-3 px-3.5 whitespace-nowrap">${roleBadge}</td>
        <td class="py-3 px-3.5 font-mono text-[#0F172A] dark:text-[#E2E8F0]">${escapeHtml(inst)}</td>
        <td class="py-3 px-3.5 text-[#475569] dark:text-[#CBD5E1]">${escapeHtml(email)}</td>
        <td class="py-3 px-3.5 whitespace-nowrap">${pwdBadge}</td>
      </tr>
    `;
  }).join('');
}
window.renderAdminUsersTable = renderAdminUsersTable;

async function handleEnrollUserSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();
  const btn = document.getElementById('btn-save-enrolled-user');
  const studentNumber = (document.getElementById('enroll-user-id')?.value || '').trim();
  const studentName = (document.getElementById('enroll-user-name')?.value || '').trim();
  const email = (document.getElementById('enroll-user-email')?.value || '').trim() || null;
  const institute = document.getElementById('enroll-user-institute')?.value || 'ICS';
  const roleType = document.getElementById('enroll-user-role')?.value || 'student';
  const password = (document.getElementById('enroll-user-password')?.value || '123456').trim();

  if (!studentNumber || !studentName) return;
  if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
  try {
    const res = await window.SafeTrackAPI.createUserAccount({
      studentNumber,
      studentName,
      email,
      institute,
      roleType,
      password
    });
    if (!res || !res.ok) {
      if (typeof showSafeTrackToast === 'function') {
        showSafeTrackToast('Enrollment Failed', res?.detail || 'Could not save user to Firestore.', 'error', 4500);
      }
      return;
    }
    document.getElementById('admin-create-user-form')?.reset();
    toggleEnrollUserForm(false);
    if (typeof showSafeTrackToast === 'function') {
      showSafeTrackToast('User Enrolled', `${studentName} (${studentNumber}) is now active in Firestore.`, 'success', 4000);
    }
    const sess = typeof getActiveSession === 'function' ? getActiveSession() : null;
    logAuditAction('User Enrolled', sess?.studentName || 'OSAS Admin', 'Administrator', studentNumber, `Enrolled ${roleType} user ${studentName} (${institute})`);
    await loadAdminUsersDirectory();
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Save Account to Firestore'; }
  }
}
window.handleEnrollUserSubmit = handleEnrollUserSubmit;
