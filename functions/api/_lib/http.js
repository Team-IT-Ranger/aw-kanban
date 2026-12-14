// http.js — helper ตอบ JSON + CORS (frontend เป็น same-origin อยู่แล้ว แต่เผื่อ dev คนละ origin)

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}

export function options() {
  return new Response(null, { status: 204, headers: CORS });
}
