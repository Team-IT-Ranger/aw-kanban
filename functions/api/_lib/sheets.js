// sheets.js — เข้าถึง Google Sheets จาก Cloudflare Worker ผ่าน service account
//   JWT (RS256) → access_token → Google Sheets API v4
// ต้องแชร์ Sheet ให้ service account (client_email) สิทธิ์ Editor ก่อน

function bytesToB64url(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); // JWT = ตัด padding
}

function pemToDer(pem) {
  const b64 = pem
    .replace(/-----BEGIN [^-]+-----/, '')
    .replace(/-----END [^-]+-----/, '')
    .replace(/\s+/g, '');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

// cache access token ในระดับ isolate (ลดการขอ token ซ้ำ)
let _tok = { value: '', exp: 0 };

// sa = object จาก service account JSON ({client_email, private_key})
export async function getAccessToken(sa, scope = 'https://www.googleapis.com/auth/spreadsheets') {
  const now = Math.floor(Date.now() / 1000);
  if (_tok.value && _tok.exp - 60 > now) return _tok.value;

  const enc = (o) => bytesToB64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned =
    enc({ alg: 'RS256', typ: 'JWT' }) + '.' +
    enc({ iss: sa.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });

  const key = await crypto.subtle.importKey(
    'pkcs8', pemToDer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const jwt = unsigned + '.' + bytesToB64url(new Uint8Array(sig));

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=' + encodeURIComponent(jwt),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error('SA token exchange failed: ' + JSON.stringify(data));
  _tok = { value: data.access_token, exp: now + (data.expires_in || 3600) };
  return _tok.value;
}

// อ่านค่าในช่วง range (เช่น "Job Line 2026!A:AL") → คืน 2D array (เหมือน getValues)
//   valueRenderOption: 'FORMATTED_VALUE' (ดีฟอลต์) หรือ 'UNFORMATTED_VALUE' (วันที่คืนเป็น serial number)
export async function readValues(sheetId, range, sa, valueRenderOption) {
  const token = await getAccessToken(sa);
  let url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(range)}`;
  if (valueRenderOption) url += `?valueRenderOption=${valueRenderOption}`;
  const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
  const data = await res.json();
  if (!res.ok) throw new Error('sheets read failed: ' + JSON.stringify(data));
  return data.values || [];
}

// เขียนทับค่าในช่วง range ด้วย values (2D array)
export async function updateValues(sheetId, range, values, sa) {
  const token = await getAccessToken(sa);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(range)}?valueInputOption=RAW`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ values }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error('sheets update failed: ' + JSON.stringify(data));
  return data;
}

// ต่อท้ายแถว (ใช้ตอน log) — append values ลงท้ายตาราง
export async function appendValues(sheetId, range, values, sa) {
  const token = await getAccessToken(sa);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ values }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error('sheets append failed: ' + JSON.stringify(data));
  return data;
}

// helper: แปลง service account JSON string (env GOOGLE_SA) → object
export function parseSA(env) {
  if (!env.GOOGLE_SA) throw new Error('GOOGLE_SA env not set');
  return typeof env.GOOGLE_SA === 'string' ? JSON.parse(env.GOOGLE_SA) : env.GOOGLE_SA;
}
