# AW Request CF — คู่มือตั้งค่า (เฟส 1)

> โค้ดฝั่งผมทำให้ แต่ **5 อย่างนี้คุณต้องตั้งค่าเอง** (ทำคู่ขนานไปได้เลยระหว่างผมเขียนโค้ด)
> สถาปัตยกรรม: Cloudflare Pages (frontend) + Pages Functions (API) อ่าน Google Sheets ผ่าน service account; Gmail/Drive คงบน GAS เดิม

---

## ✅ Checklist สิ่งที่คุณต้องทำ

### 1. Cloudflare — สร้าง Pages project
- [ ] มี Cloudflare account (ถ้าทำ Hippo ไว้แล้วใช้อันเดิม)
- [ ] ติดตั้ง CLI: `npm i -g wrangler` แล้ว `wrangler login`
- [ ] (ยังไม่ต้องสร้าง project ตอนนี้ — `wrangler pages deploy` จะสร้างให้ตอน deploy ครั้งแรก)

### 2. Google Cloud — service account (ให้ Worker อ่าน/เขียน Sheet ได้)
- [ ] ไปที่ Google Cloud Console → โปรเจกต์เดียวกับที่ตั้ง OAuth ไว้
- [ ] เปิดใช้ **Google Sheets API** (APIs & Services → Enable APIs)
- [ ] สร้าง **Service Account** (IAM & Admin → Service Accounts → Create)
- [ ] สร้าง **Key** แบบ JSON → ดาวน์โหลดไฟล์ `.json` เก็บไว้ (มี `client_email`, `private_key`)
- [ ] คัดลอก `client_email` (เช่น `aw-cf@xxxx.iam.gserviceaccount.com`)
- [ ] เปิด Google Sheet ของงาน (ตัว `DESTINATION_FILEID`) → **Share** → วาง `client_email` นั้น → ให้สิทธิ์ **Editor**

> ⚠️ ไฟล์ service account JSON = ความลับ **ห้าม commit ลง git** (เดี๋ยวใส่เป็น secret บน Cloudflare)

### 3. OAuth — เพิ่ม redirect URI ของโดเมนใหม่
- [ ] Google Cloud Console → Credentials → OAuth 2.0 Client (ตัวเดิมที่ frontend ใช้)
- [ ] เพิ่ม **Authorized redirect URI**: `https://aw.thanatkorn.com/api/login/callback`
      (รอยืนยัน subdomain — ดูข้อ 5)

### 4. GAS เดิม — เปิดช่องให้ Worker เรียกตอนส่งอีเมล/แชร์ไฟล์
- [ ] คง backend GAS deployment เดิมไว้ (ไม่ลบ)
- [ ] ผมจะเพิ่มฟังก์ชัน `doPost` เล็กๆ รับคำสั่ง `sendReviewEmail` / `shareDriveFile` จาก Worker โดยตรวจ shared secret
- [ ] คุณแค่เตรียม: ตั้ง Script Property ใหม่ `CF_HOOK_SECRET` (สุ่มยาวๆ) ให้ตรงกับที่ตั้งบน Cloudflare

### 5. โดเมน — ยืนยัน subdomain
- [ ] เลือก subdomain สำหรับแอป — **ผมเสนอ `aw.thanatkorn.com`** (ตรงกับ Google Workspace org ที่ใช้ OAuth อยู่)
      โดเมนที่มี: thanatkorn.com / tnk.co.th / tnkm.co.th / tnki.co.th / raknakorn.com
- [ ] domain ต้องอยู่บน Cloudflare DNS (ถ้ายัง ให้เพิ่ม zone ก่อน)

---

## 🔑 Secrets/ตัวแปรที่ต้องตั้งบน Cloudflare (ผมจะบอกค่าที่ต้องใส่ตอนโค้ดเสร็จ)

ตั้งผ่าน `wrangler pages secret put <NAME>` หรือหน้า dashboard → Settings → Environment variables:

| ชื่อ | คืออะไร |
|---|---|
| `SESSION_SECRET` | **ค่าเดียวกับ GAS** (เพื่อให้ token ใช้ร่วมกันได้) |
| `GOOGLE_SA` | เนื้อไฟล์ service account JSON ทั้งก้อน |
| `SHEET_ID` | `DESTINATION_FILEID` (ไอดีของ Google Sheet) |
| `OAUTH_CLIENT_ID` | เดิมจาก frontend GAS |
| `OAUTH_CLIENT_SECRET` | เดิมจาก frontend GAS |
| `GAS_HOOK_URL` | URL ของ backend GAS (ไว้เรียกส่งอีเมล/แชร์ไฟล์) |
| `CF_HOOK_SECRET` | ความลับร่วม Worker↔GAS |

> ตอน dev ในเครื่อง ใส่ค่าพวกนี้ในไฟล์ `.dev.vars` (อยู่ใน .gitignore แล้ว)

---

## 📁 โครงสร้างโปรเจกต์

```
aw-request-cf/
├── public/                 # frontend static (ยกมาจาก GAS frontend)
│   ├── index.html
│   ├── app.js              # = javascript.html เดิม (แก้ google.script.run → fetch)
│   └── styles.css          # = styles.html เดิม
├── functions/              # Cloudflare Pages Functions (= API/Workers)
│   └── api/
│       ├── _lib/
│       │   ├── session.js  # HMAC session (Web Crypto) ✅ เสร็จ
│       │   └── sheets.js   # Sheets API + service account ✅ เสร็จ
│       ├── jobs.js         # GET  /api/jobs      (กำลังทำ)
│       ├── action.js       # POST /api/action    (กำลังทำ)
│       └── login/
│           ├── index.js    # GET /api/login          → redirect ไป Google
│           └── callback.js # GET /api/login/callback → แลก code ออก session
├── wrangler.toml
├── package.json
└── .dev.vars               # secrets ตอน dev (ห้าม commit)
```

---

## ลำดับงาน (เฟส 1)
1. ✅ scaffold + session lib + sheets lib + jobs lib + http helper
2. ✅ `/api/login` + `/api/login/callback` (ย้าย OAuth, callback ส่ง token กลับ opener)
3. ✅ `/api/jobs` (อ่าน Sheet → JSON เหมือน getJobsAndMeta; วันที่ serial→yyyy-MM-dd)
4. ✅ `/api/action` (proxy ไป GAS — เก็บ Drive/Gmail/log บน GAS)
5. ✅ port frontend → static (index.html + css/styles.css + js/app.js; google.script.run → fetch /api/)
6. ⬜ commit → push branch → Cloudflare preview URL + ทดสอบ

## หมายเหตุหลัง port frontend
- **อีเมลตรวจงาน (`sendReviewEmail`)**: ฝั่ง client เรียก `/api/action` → proxy ไป GAS แล้ว แต่ **GAS backend ยังไม่มี route นี้**
  (เดิมอยู่บนโปรเจกต์ frontend GAS ที่มี gmail.send) → ต้องเลือก 1 ใน 2:
  (A) เพิ่ม route `sendReviewEmail` + scope `gmail.send` ใน GAS backend (ส่งเป็นบัญชี deployer), หรือ
  (B) เปิด doPost + route บนโปรเจกต์ frontend GAS แล้วตั้ง env `GAS_EMAIL_URL` แยก (ส่งเป็นบัญชีเดิม)
  — ฟีเจอร์อื่นทำงานครบโดยไม่ต้องรอข้อนี้ (อีเมลใช้ไม่บ่อย)
- **โลโก้ LIFF**: ใส่ค่า `const LIFF_URL` ใน index.html (ตอนนี้เว้นว่าง → โลโก้ลิงก์ `#`)
- **การเขียน (`/api/action`)**: เฟส 1 ยัง proxy ไป GAS (เก็บ Drive/Gmail/log) — เฟสหลังย้ายมาเขียน Sheet ตรงได้โดยไม่ต้องแก้ frontend
