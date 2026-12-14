// jobs.js — port ของ getAllJobs_/toJob_/getDesignerEmailMap_/api_getUserAccess จาก GAS backend
// อ่าน 2D array จาก Google Sheet แล้วสร้าง response รูปแบบเดียวกับ getJobsAndMeta เป๊ะ

export const SHEET_NAME = 'Job Line 2026';
export const JOBS_RANGE = "'Job Line 2026'!A:AL"; // A..AL = คอลัมน์ 1..38
export const AUTH_RANGE = "'authorized user'!A:Z";

// Column map (1-based) — ตรงกับ backend/code.gs
const COL = {
  TIMESTAMP: 1, STATUS: 2, NO: 3, PROJECT_NAME: 4, TYPE: 5, FORMAT: 6,
  QTY_REQUIRED: 7, REQUESTED_BY: 8, DEPARTMENT: 9, REQUEST_SUBMITTED_DATE: 10,
  BRIEF_APPOINTMENT_DATE: 11, BRIEF_COMPLETE_DATE: 12, EXPECTED_DATE: 13,
  QTY_COMMITTED: 14, ESTIMATED_WORKHOURS: 15, ESTIMATED_DUE_DATE: 16,
  ESTIMATED_DUE_AMPM: 17, REVISED_DUE_DATE: 18, REVISED_DUE_AMPM: 19,
  FINAL_DUE_DATE: 20, FINAL_AMPM: 21, MBO: 22, DELIVERED_DATE: 23, LINK: 24,
  NOTE: 25, PRIORITY: 26, REQUESTER_EMAIL: 27, JOB_DETAIL: 28, REFERENCE_LINK: 29,
  ASSIGNEE: 30, STARTED_DATE: 31, COMPLETED_DATE: 32, COMPLETION_NOTE: 33,
  OutputLink_File1: 34, OutputLink_File2: 35, OutputLink_File3: 36,
  OutputLink_File4: 37, OutputLink_File5: 38,
};

export const HOLIDAYS_2026 = [
  "2026-01-01","2026-01-02","2026-02-17","2026-03-03",
  "2026-04-13","2026-04-14","2026-04-15",
  "2026-05-01","2026-06-01","2026-06-03",
  "2026-07-28","2026-07-29",
  "2026-10-13","2026-10-23","2026-12-07","2026-12-31",
];

export const DESIGNERS = ["sasitorn@thanatkorn.com", "Designer2", "Designer3"];

// อ่านด้วย valueRenderOption=UNFORMATTED_VALUE → วันที่มาเป็น serial number (วันนับจาก 1899-12-30)
// แปลงเป็น "yyyy-MM-dd" ให้ตรงกับ fmtDate_ ของ GAS (ซึ่งคืนรูปแบบนี้)
function fmtDate(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (typeof v === 'number') {
    const ms = Math.round((v - 25569) * 86400000); // 25569 = วันจาก 1899-12-30 ถึง 1970-01-01
    const d = new Date(ms);
    const m = d.getUTCMonth() + 1, day = d.getUTCDate();
    return d.getUTCFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }
  return String(v); // เผื่อ cell เป็นข้อความอยู่แล้ว
}

const S = (row, col) => { const v = row[col - 1]; return v === undefined || v === null ? '' : String(v); };
const N = (row, col) => { const v = row[col - 1]; return v === '' || v === undefined || v === null ? 0 : Number(v) || 0; };
const RAW = (row, col) => { const v = row[col - 1]; return v === undefined || v === null ? '' : v; };

function toJob(row, rowNum) {
  return {
    rowNum,
    status: S(row, COL.STATUS) || 'new',
    no: RAW(row, COL.NO),
    projectName: S(row, COL.PROJECT_NAME),
    type: S(row, COL.TYPE),
    format: S(row, COL.FORMAT),
    qtyRequired: RAW(row, COL.QTY_REQUIRED),
    qtyCommitted: RAW(row, COL.QTY_COMMITTED),
    requestedBy: S(row, COL.REQUESTED_BY),
    department: S(row, COL.DEPARTMENT),
    requestDate: fmtDate(RAW(row, COL.REQUEST_SUBMITTED_DATE)),
    briefAppointmentDate: fmtDate(RAW(row, COL.BRIEF_APPOINTMENT_DATE)),
    briefDate: fmtDate(RAW(row, COL.BRIEF_COMPLETE_DATE)),
    expectedDate: fmtDate(RAW(row, COL.EXPECTED_DATE)),
    estimatedWorkhours: N(row, COL.ESTIMATED_WORKHOURS),
    estimatedDueDate: fmtDate(RAW(row, COL.ESTIMATED_DUE_DATE)),
    revisedDueDate: fmtDate(RAW(row, COL.REVISED_DUE_DATE)),
    finalDueDate: fmtDate(RAW(row, COL.FINAL_DUE_DATE)),
    mbo: RAW(row, COL.MBO),
    deliveredDate: fmtDate(RAW(row, COL.DELIVERED_DATE)),
    link: S(row, COL.LINK),
    note: S(row, COL.NOTE),
    priority: N(row, COL.PRIORITY) || 5,
    requesterEmail: S(row, COL.REQUESTER_EMAIL),
    jobDetail: S(row, COL.JOB_DETAIL),
    referenceLink: S(row, COL.REFERENCE_LINK),
    assignee: S(row, COL.ASSIGNEE),
    assigneeEmail: S(row, COL.ASSIGNEE), // แก้เป็น email จริงใน buildJobsAndMeta
    startedDate: fmtDate(RAW(row, COL.STARTED_DATE)),
    completedDate: fmtDate(RAW(row, COL.COMPLETED_DATE)),
    completionNote: S(row, COL.COMPLETION_NOTE),
    outputLink1: S(row, COL.OutputLink_File1),
    outputLink2: S(row, COL.OutputLink_File2),
    outputLink3: S(row, COL.OutputLink_File3),
    outputLink4: S(row, COL.OutputLink_File4),
    outputLink5: S(row, COL.OutputLink_File5),
  };
}

// สร้าง map ชื่อ→email และ email→email จากชีต authorized user
function buildEmailMap(authValues) {
  const map = {};
  if (!authValues || !authValues.length) return map;
  const headers = authValues[0].map(h => String(h).toLowerCase().trim());
  const nameCol = headers.findIndex(h => h.includes('name') || h.includes('ชื่อ'));
  const emailCol = headers.indexOf('email');
  if (emailCol === -1) return map;
  for (let i = 1; i < authValues.length; i++) {
    const email = String(authValues[i][emailCol] || '').trim();
    const name = nameCol !== -1 ? String(authValues[i][nameCol] || '').trim() : email;
    if (name && email) map[name] = email;
    if (email) map[email] = email;
  }
  return map;
}

// สิทธิ์ของผู้ใช้จากชีต authorized user (เหมือน api_getUserAccess)
export function getUserAccess(callerEmail, authValues) {
  if (!callerEmail) return { email: callerEmail, accessRight: 'none' };
  if (!authValues || authValues.length < 2) return { email: callerEmail, accessRight: 'none' };
  const headers = authValues[0].map(h => String(h).toLowerCase().trim());
  const emailCol = headers.indexOf('email');
  const accessCol = headers.findIndex(h => h.includes('access right'));
  if (emailCol === -1 || accessCol === -1) return { email: callerEmail, accessRight: 'none' };
  const target = String(callerEmail).toLowerCase().trim();
  for (let i = 1; i < authValues.length; i++) {
    if (String(authValues[i][emailCol]).toLowerCase().trim() === target) {
      return { email: callerEmail, accessRight: String(authValues[i][accessCol]).trim() };
    }
  }
  return { email: callerEmail, accessRight: 'none' };
}

// สร้าง response เหมือน getJobsAndMeta: { jobs, holidays, designers, environment, userAccess }
export function buildJobsAndMeta(jobValues, authValues, callerEmail, environment) {
  const emailMap = buildEmailMap(authValues);
  const jobs = [];
  // แถวแรก (i=0) เป็น header → เริ่ม i=1; rowNum = index ในชีต (1-based) = i+1
  for (let i = 1; i < jobValues.length; i++) {
    const row = jobValues[i];
    if (!row) continue;
    const hasNo = row[COL.NO - 1] !== undefined && row[COL.NO - 1] !== '';
    const hasName = row[COL.PROJECT_NAME - 1] !== undefined && row[COL.PROJECT_NAME - 1] !== '';
    if (!hasNo && !hasName) continue; // ข้ามแถวว่าง (เหมือน getAllJobs_)
    const j = toJob(row, i + 1);
    j.assigneeEmail = emailMap[j.assignee] || j.assignee || '';
    jobs.push(j);
  }
  return {
    jobs,
    holidays: HOLIDAYS_2026,
    designers: DESIGNERS,
    environment: environment || '',
    userAccess: getUserAccess(callerEmail, authValues),
  };
}
