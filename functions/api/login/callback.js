// GET /api/login/callback?code=... — แลก code เป็น id_token → อ่านโปรไฟล์ → ออก session token (HMAC)
// แล้วคืนหน้า HTML เล็กๆ ที่ส่ง token กลับไปให้หน้าเดิม (opener) ผ่าน postMessage แล้วปิดตัวเอง
// (frontend กับ callback เป็น same-origin บน Cloudflare → window.opener ใช้ได้ ไม่ติด sandbox เหมือน GAS)
import { createSessionToken } from '../_lib/session.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const redirectUri = url.origin + '/api/login/callback';

  if (!code) return htmlClose('ไม่มีรหัสจาก Google', null);

  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.OAUTH_CLIENT_ID,
        client_secret: env.OAUTH_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    const data = await res.json();
    if (!data.id_token) return htmlClose('แลก token ไม่สำเร็จ', null);

    const payload = decodeJwtPayload(data.id_token);
    if (!payload || !payload.email || payload.email_verified === false) {
      return htmlClose('อีเมลไม่ผ่านการยืนยัน', null);
    }

    const prof = {
      email: String(payload.email).toLowerCase().trim(),
      name: payload.name || '',
      picture: payload.picture || '',
    };
    const token = await createSessionToken(prof, env.SESSION_SECRET);
    return htmlClose(null, { token, ...prof });
  } catch (err) {
    return htmlClose('เกิดข้อผิดพลาด: ' + String((err && err.message) || err), null);
  }
}

// ถอด payload ของ JWT (base64url → JSON, รองรับ UTF-8 เช่นชื่อภาษาไทย)
function decodeJwtPayload(jwt) {
  try {
    let p = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    p += '='.repeat((4 - (p.length % 4)) % 4); // เติม padding ให้ atob
    const bin = atob(p);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) {
    return null;
  }
}

function htmlClose(errMsg, result) {
  const msgJson = result
    ? JSON.stringify({ __awrm: 1, token: result.token, email: result.email, name: result.name, picture: result.picture })
    : 'null';
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="font-family:sans-serif;background:#1a1d24;color:#9fb;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;font-size:15px;">
  <div>${errMsg ? '❌ ' + escapeHtml(errMsg) : '✅ เข้าสู่ระบบสำเร็จ — กำลังปิดหน้าต่าง…'}</div>
  <script>
    (function () {
      var msg = ${msgJson};
      function send(target, origin) { try { target.postMessage(msg, origin || '*'); } catch (e) {} }
      if (msg && window.opener && window.opener !== window) send(window.opener, '*');
      // เผื่อ opener ใช้ไม่ได้ → ตอบ ping จากหน้าเดิมผ่าน event.source
      window.addEventListener('message', function (e) {
        if (e.data && e.data.__awrm_ping === 1 && msg) send(e.source, e.origin);
      }, false);
      setTimeout(function () { try { window.close(); } catch (e) {} }, ${result ? 500 : 2500});
    })();
  </script>
</body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
