// POST /api/action — การกระทำที่เขียนข้อมูล (เปลี่ยนสถานะ/มอบหมาย/ส่งตรวจ/แนบไฟล์/ฯลฯ)
//
// เฟส 1: ส่งต่อ (proxy) ไปที่ GAS backend เดิม ซึ่งยังถือ logic ครบ:
//   - เขียน Google Sheet
//   - ตั้งสิทธิ์แชร์ไฟล์ Google Drive (DriveApp)  ← คงไว้บน GAS ตามที่ผู้ใช้เลือก
//   - ส่งอีเมลแจ้งตรวจงาน (Gmail)                 ← คงไว้บน GAS ตามที่ผู้ใช้เลือก
//   - เขียน Progress Log
// การเขียนไม่ใช่คอขวดของ "การเปิดแอป" (ทำนานๆ ที + UI อัปเดตแบบ optimistic อยู่แล้ว)
// → เฟสหลังค่อยย้ายมาเขียน Sheet ตรงใน Worker ได้โดยไม่ต้องแก้ frontend (origin เดียวกัน)
import { resolveSession, tokenFromRequest } from './_lib/session.js';
import { json, options } from './_lib/http.js';

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return options();
  if (request.method !== 'POST') return json({ error: 'POST only' }, 405);

  let body = {};
  try { body = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }

  // ตรวจ token ที่ Worker ก่อน (เด้งเร็ว) — GAS จะตรวจซ้ำอีกชั้นด้วย SESSION_SECRET เดียวกัน
  const token = tokenFromRequest(request, body);
  const prof = await resolveSession(token, env.SESSION_SECRET);
  if (!prof) return json({ error: 'AUTH_REQUIRED: กรุณาเข้าสู่ระบบใหม่', authRequired: true }, 401);

  if (!env.GAS_HOOK_URL) return json({ error: 'GAS_HOOK_URL ยังไม่ได้ตั้งค่า' }, 500);

  // ส่งต่อ body เดิมทั้งก้อน (มี action/innerAction/payload/token) ไป GAS doPost
  try {
    const gasRes = await fetch(env.GAS_HOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // GAS รับ text/plain แล้ว JSON.parse เอง
      body: JSON.stringify(body),
      redirect: 'follow',
    });
    const text = await gasRes.text();
    // GAS คืน JSON อยู่แล้ว → ส่งต่อ body ดิบ (คง error/authRequired ของ GAS ไว้)
    return new Response(text, {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' },
    });
  } catch (err) {
    return json({ error: 'เรียก GAS ไม่สำเร็จ: ' + String((err && err.message) || err) }, 502);
  }
}
