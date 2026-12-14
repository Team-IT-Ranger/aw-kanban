// session.js — stateless HMAC session token (พอร์ตจาก GAS createSessionToken_/verifySessionToken_)
//
// รูปแบบ token ให้ตรงกับของ GAS เป๊ะ เพื่อให้ใช้ SESSION_SECRET ร่วมกันได้ (GAS verify ได้ด้วย):
//   token = base64urlWebSafe(JSON{e,n,p,x}) + '.' + base64urlWebSafe(HMAC_SHA256(blob, secret))
//   - ใช้ base64 web-safe แบบ "คง '=' ไว้" ให้ตรงกับ Utilities.base64EncodeWebSafe ของ GAS
//   - blob ถูก HMAC ในฐานะ "สตริง UTF-8" (เหมือน Utilities.computeHmacSha256Signature(blob, secret))

export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000; // 30 วัน

function bytesToB64urlWebSafe(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
  // คง '=' ไว้ (ต่างจาก JWT ที่ตัดทิ้ง) เพื่อให้ตรงกับ GAS base64EncodeWebSafe
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_');
}

function b64urlWebSafeToBytes(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const utf8 = (s) => new TextEncoder().encode(s);

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', utf8(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

// สร้าง token จากโปรไฟล์ที่ยืนยันแล้ว (email ยืนยันจาก OAuth id_token)
export async function createSessionToken(prof, secret) {
  const payload = { e: prof.email, n: prof.name || '', p: prof.picture || '', x: Date.now() + SESSION_TTL_MS };
  const blob = bytesToB64urlWebSafe(utf8(JSON.stringify(payload)));
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, utf8(blob));
  return blob + '.' + bytesToB64urlWebSafe(new Uint8Array(sig));
}

// ตรวจ token → คืน {email,name,picture} ถ้ายัง valid ไม่งั้น null
export async function resolveSession(token, secret) {
  try {
    if (!token || token.indexOf('.') < 0) return null;
    const parts = token.split('.');
    const key = await hmacKey(secret);
    const ok = await crypto.subtle.verify('HMAC', key, b64urlWebSafeToBytes(parts[1]), utf8(parts[0]));
    if (!ok) return null;
    const obj = JSON.parse(new TextDecoder().decode(b64urlWebSafeToBytes(parts[0])));
    if (!obj.e || !obj.x || Date.now() > obj.x) return null;
    return { email: String(obj.e).toLowerCase().trim(), name: obj.n || '', picture: obj.p || '' };
  } catch (e) {
    return null;
  }
}

// ดึง token จาก request (header Authorization: Bearer <t> หรือ body.token)
export function tokenFromRequest(request, body) {
  const h = request.headers.get('Authorization') || '';
  if (h.startsWith('Bearer ')) return h.slice(7).trim();
  if (body && body.token) return String(body.token);
  return '';
}
