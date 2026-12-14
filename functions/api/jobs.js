// GET/POST /api/jobs — อ่านงานจาก Google Sheet ผ่าน service account แล้วคืน JSON แบบเดียวกับ getJobsAndMeta
// = "ทางร้อน" ที่เคยช้าเพราะ GAS /exec (~2.3s) + Sheets (~1s) → ตอนนี้ Worker อ่าน Sheets ตรง เร็วขึ้นมาก
import { resolveSession, tokenFromRequest } from './_lib/session.js';
import { parseSA, readValues } from './_lib/sheets.js';
import { buildJobsAndMeta, JOBS_RANGE, AUTH_RANGE } from './_lib/jobs.js';
import { json, options } from './_lib/http.js';

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return options();

  try {
    let body = {};
    if (request.method === 'POST') { try { body = await request.json(); } catch (e) {} }

    const token = tokenFromRequest(request, body);
    const prof = await resolveSession(token, env.SESSION_SECRET);
    if (!prof) return json({ error: 'AUTH_REQUIRED: กรุณาเข้าสู่ระบบใหม่', authRequired: true }, 401);

    const t0 = Date.now();
    const sa = parseSA(env);
    // อ่าน 2 ชีตขนานกัน: งาน (UNFORMATTED เพื่อให้วันที่เป็น serial แปลงตรงกับ GAS) + สิทธิ์ผู้ใช้
    const [jobValues, authValues] = await Promise.all([
      readValues(env.SHEET_ID, JOBS_RANGE, sa, 'UNFORMATTED_VALUE'),
      readValues(env.SHEET_ID, AUTH_RANGE, sa),
    ]);

    const result = buildJobsAndMeta(jobValues, authValues, prof.email, env.ENVIRONMENT);
    result._timing = { totalMs: Date.now() - t0, jobs: result.jobs.length };
    return json(result);
  } catch (err) {
    return json({ error: String((err && err.message) || err) }, 500);
  }
}
