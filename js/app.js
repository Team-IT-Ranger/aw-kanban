  // ═══════════════════════════════════════════════════════════
  //  STATE
  // ═══════════════════════════════════════════════════════════
  // const SERVER_URL = '<?= serverUrl ?>';
  // let   USER_EMAIL = '<?= userEmail ?>';

  let jobs = [];
  let lang = 'th';
  let view = 'kanban';
  let activeStatFilter = null; // for quick stat filter
  let settings = {
    designers: ['Sasitorn','นัท','Designer 3'],
    holidays: [
      "2026-01-01","2026-01-02","2026-02-17","2026-03-03",
      "2026-04-13","2026-04-14","2026-04-15",
      "2026-05-01","2026-06-01","2026-06-03",
      "2026-07-28","2026-07-29",
      "2026-10-13","2026-10-23","2026-12-07","2026-12-31",
    ],
    role: 'manager',
    userName: '',
  };
  let dragJob = null;
  let currentUser = { email: '', accessRight: 'none' };

  const STATUS_FLOW = ['new','Start','Progress50','Progress80','Review','Done'];
  const STATUS_LABELS = {
    th: { new:'งานใหม่', Start:'เริ่มทำ', 'Progress50':'คืบหน้า 50%', 'Progress80':'คืบหน้า 80%', Review:'รอตรวจ', Done:'เสร็จแล้ว', Pending:'รอบรีฟ', Reject:'ยกเลิก' },
    en: { new:'New', Start:'Start', 'Progress50':'Progress 50%', 'Progress80':'Progress 80%', Review:'Review', Done:'Done', Pending:'Pending', Reject:'Reject' }
  };
  const STATUS_COLORS = {
    new:'#2563eb', Start:'#d97706', 'Progress50':'#0ea5e9',
    'Progress80':'#7c3aed', Review:'#7c3aed', Done:'#059669', Pending:'#dc2626', Reject:'#dc2626'
  };
  const PILL_CLASS = {
    new:'pill-new', Start:'pill-start', 'Progress50':'pill-inprogress50',
    'Progress80':'pill-inprogress80', Review:'pill-review', Done:'pill-done',
    Pending:'pill-pending', Reject:'pill-reject'
  };

  // ═══════════════════════════════════════════════════════════
  //  QUICK STAT FILTER — click stat bar to filter by group
  // ═══════════════════════════════════════════════════════════
  function filterByStatus(group) {
    if (activeStatFilter === group) {
      activeStatFilter = null;
    } else {
      activeStatFilter = group;
    }
    // Update active highlight
    ['new','inprogress','review','done','overdue','due-today'].forEach(g => {
      document.getElementById('stat-' + g)?.classList.toggle('active', g === activeStatFilter);
    });
    renderAll();
  }

  function updateStats(filteredJobs) {
    const today = todayStr();
    const overdue = filteredJobs.filter(j => {
      const due = j.estimatedDueDate || j.finalDueDate || j.expectedDate || '';
      return due && due < today && j.status !== 'Done' && j.status !== 'Reject';
    });
    const dueToday = filteredJobs.filter(j => {
      const due = j.estimatedDueDate || j.finalDueDate || j.expectedDate || '';
      return due === today && j.status !== 'Done' && j.status !== 'Reject';
    });
    document.getElementById('sn-new').textContent = jobs.filter(j => j.status === 'new').length;
    document.getElementById('sn-inprogress').textContent = jobs.filter(j => ['Start','Progress50','Progress80'].includes(j.status)).length;
    document.getElementById('sn-review').textContent = jobs.filter(j => j.status === 'Review').length;
    document.getElementById('sn-done').textContent = jobs.filter(j => j.status === 'Done').length;
    document.getElementById('sn-overdue').textContent = overdue.length;
    document.getElementById('sn-due-today').textContent = dueToday.length;
  }

  // ═══════════════════════════════════════════════════════════
  //  SERVER FETCH
  // ═══════════════════════════════════════════════════════════
  function serverFetch(action, extra) {
    const sentToken = SESSION_TOKEN;
    // backend อ่านตัวตนจาก token เท่านั้น (email ส่งไว้ให้เข้ากันได้กับ backend รุ่นเก่า)
    const body = Object.assign({ action, email: USER_EMAIL, token: sentToken }, extra || {});
    // อ่านงาน → Worker อ่าน Sheet ตรง (/api/jobs); การกระทำอื่นๆ (เขียน/อีเมล/แนบไฟล์) → /api/action (proxy ไป GAS)
    const url = (action === 'getJobsAndMeta') ? '/api/jobs' : '/api/action';
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'follow',
    }).then(r => r.json()).then(result => {
      // เช็ค sentToken กันคำตอบเก่าที่มาช้า เด้งผู้ใช้ออกหลังล็อกอินใหม่แล้ว
      if (result && result.authRequired && sentToken === SESSION_TOKEN) onSessionRejected();
      return result;
    });
  }

  // backend ไม่รับ token (หมดอายุ/ปลอม/secret ไม่ตรง) → ล้าง session แล้วให้ล็อกอินใหม่
  function onSessionRejected() {
    try { localStorage.removeItem(SESS_KEY); localStorage.removeItem(CACHE_KEY); } catch (e) {}
    SESSION_TOKEN = '';
    window.__awrmNeedReload = true;
    showSignIn('เซสชันไม่ผ่านการตรวจสอบ กรุณาเข้าสู่ระบบอีกครั้ง');
  }


  // ═══════════════════════════════════════════════════════════
  //  SORTING — pick field + toggle direction (default: Job No, desc)
  // ═══════════════════════════════════════════════════════════
  let currentSortDir = 'desc';

  // 1. ฟังก์ชันโหลดค่าตอนเปิดแอป (อัปเกรด: บังคับรีเซ็ตเป็น Job No. + Desc เสมอ)
  function loadSort() {
    try {
      // 🚨 บังคับทิศทางให้เป็น 'desc' (มาก ➔ น้อย) เสมอ
      currentSortDir = 'desc';
      
      // 🚨 บังคับยัดค่า 'no' ลงกล่อง Dropdown เสมอ
      const sf = document.getElementById('sort-field');
      if (sf) {
        sf.value = 'no';
      }
      
      // 🧹 สั่งล้างความจำเก่าในเบราว์เซอร์ทิ้งให้หมดเกลี้ยง!
      localStorage.removeItem('aw_sort_field');
      localStorage.removeItem('aw_sort_dir');
      
    } catch(e) {
      currentSortDir = 'desc';
    }
    
    // อัปเดตหน้าตาปุ่มให้ตรงกับค่าที่เราเพิ่งบังคับไป
    updateSortButtonUI();
  }

  // 2. ฟังก์ชันเมื่อผู้ใช้กดเปลี่ยนกล่อง Dropdown
  function onSortFieldChange() {
    const field = document.getElementById('sort-field').value;
    try { localStorage.setItem('aw_sort_field', field); } catch(e) {}
    
    renderAll(); // สั่งวาดข้อมูลใหม่ทันที
    toast(lang === 'th' ? 'เปลี่ยนเกณฑ์จัดเรียงแล้ว' : 'Sort field updated', 'info');
  }

  // 3. ฟังก์ชันอัปเดตหน้าตาปุ่ม 3D
  function updateSortButtonUI() {
    const btn = document.getElementById('sort-toggle-btn');
    if (!btn) return;

    if (currentSortDir === 'desc') {
      btn.innerHTML = '⬇️ มาก ➔ น้อย (Desc)';
      btn.className = 'btn-sort-toggle is-desc';
    } else {
      btn.innerHTML = '⬆️ น้อย ➔ มาก (Asc)';
      btn.className = 'btn-sort-toggle is-asc';
    }
  }

  // 4. ฟังก์ชันเมื่อกดปุ่มสลับ
  function toggleSort() {
    currentSortDir = currentSortDir === 'desc' ? 'asc' : 'desc';
    try { localStorage.setItem('aw_sort_dir', currentSortDir); } catch(e) {}
    
    updateSortButtonUI(); 
    renderAll(); 
  }

  // 🚀 5. หัวใจสำคัญ: ลอจิกการจัดเรียงที่รองรับทั้งตัวเลขและวันที่
  function getSorted(arr) {
    const fieldElement = document.getElementById('sort-field');
    const field = fieldElement ? fieldElement.value : 'no'; // Default คือ no เสมอ

    return [...arr].sort((a, b) => {
      
      // 🎯 กรณีที่ 1: เรียงตาม Job Number (แยกเฉพาะตัวเลขมาคำนวณ)
      if (field === 'no') {
        let numA = parseInt(String(a.no || '').replace(/\D/g, ''), 10) || 0;
        let numB = parseInt(String(b.no || '').replace(/\D/g, ''), 10) || 0;
        return currentSortDir === 'asc' ? numA - numB : numB - numA;
      }
      
      // 🎯 กรณีที่ 2 & 3: เรียงตามวันที่
      let valA = '', valB = '';
      if (field === 'agreedDue') {
        valA = a.estimatedDueDate || a.finalDueDate || a.agreedDate || '';
        valB = b.estimatedDueDate || b.finalDueDate || b.agreedDate || '';
      } else if (field === 'expectedDate') {
        valA = a.expectedDate || '';
        valB = b.expectedDate || '';
      }

      // 💡 ทริคพิเศษ: ถ้ามีงานไหน "ไม่มีข้อมูลวันที่" ให้ดันไปอยู่ท้ายสุดเสมอ (จะได้ไม่ขึ้นมาเกะกะข้างบน)
      if (!valA && valB) return 1;
      if (valA && !valB) return -1;
      if (!valA && !valB) return 0;

      // เปรียบเทียบวันที่ (พิกัด String รูปแบบ YYYY-MM-DD เรียงตามตัวอักษรได้เลย)
      return currentSortDir === 'asc' 
        ? String(valA).localeCompare(String(valB)) 
        : String(valB).localeCompare(String(valA));
    });
  }


  // ═══════════════════════════════════════════════════════════
  //  GANTT VIEW
  // ═══════════════════════════════════════════════════════════
  let ganttRange = 'month';

  function renderGantt(filtered) {
    const el = document.getElementById('gantt-view');
    const days = ganttRange === 'week' ? 7 : 30;
    const today = new Date(); today.setHours(0,0,0,0);
    const cols = [];
    for (let i = 0; i < days; i++) {
      const d = new Date(today); d.setDate(today.getDate() + i - (ganttRange==='week'?0:2));
      cols.push(d);
    }
    const colStart = cols[0], colEnd = cols[cols.length-1];
    const groups = {};
    getSorted(filtered).forEach(j => {
      const key = j.assignee || (lang==='th'?'ยังไม่มอบหมาย':'Unassigned');
      if (!groups[key]) groups[key] = [];
      groups[key].push(j);
    });

    const headerHTML = cols.map(d => {
      const isToday = dateToStr(d) === dateToStr(today);
      const isWE = d.getDay()===0 || d.getDay()===6;
      const label = ganttRange==='week'
        ? ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()] + '<br>' + d.getDate()
        : d.getDate();
      return `<div class="gantt-day-label${isToday?' today':''}${isWE?' weekend':''}">${label}</div>`;
    }).join('');

    let rowsHTML = '';
    Object.entries(groups).forEach(([designer, djobs], gi) => {
      const av = `<span class="avatar" style="flex-shrink:0;">${designer.charAt(0)}</span>`;
      const cellsHTML = cols.map(d => {
        const isToday = dateToStr(d) === dateToStr(today);
        const isWE = d.getDay()===0 || d.getDay()===6;
        return `<div class="gantt-cell${isToday?' today-col':''}${isWE?' weekend-col':''}"></div>`;
      }).join('');
      const barsHTML = djobs.map(j => {
        const startStr = j.startedDate || j.requestDate || '';
        const dueStr = j.estimatedDueDate || j.finalDueDate || j.expectedDate || '';
        if (!dueStr) return '';
        const startD = startStr ? new Date(startStr+'T00:00:00') : today;
        const dueD = new Date(dueStr+'T00:00:00');
        if (dueD < colStart || startD > colEnd) return '';
        const clampedStart = startD < colStart ? colStart : startD;
        const clampedEnd = dueD > colEnd ? colEnd : dueD;
        const totalMs = colEnd - colStart || 1;
        const leftPct = ((clampedStart - colStart) / totalMs) * 100;
        const widthPct = Math.max(((clampedEnd - clampedStart) / totalMs) * 100, 2);
        const oc = getOverdueClass(j);
        const barClass = j.status==='Done' ? 'done' : oc==='overdue' ? 'overdue' : oc==='due-today' ? 'due-today' : '';
        return `<div class="gantt-bar ${barClass}" style="left:${leftPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%" onclick="openDetail(${j.rowNum})" title="#${j.no} ${j.projectName} | ${dueStr}">#${j.no} ${j.projectName}</div>`;
      }).join('');
      const totalMs = colEnd - colStart || 1;
      const todayPct = ((today - colStart) / totalMs) * 100;
      const todayLine = todayPct >= 0 && todayPct <= 100 ? `<div class="gantt-today-line" style="left:${todayPct.toFixed(2)}%"></div>` : '';
      rowsHTML += `<div class="gantt-row" style="animation-delay:${gi*0.04}s">
        <div class="gantt-label">${av} ${esc(designer)}</div>
        <div class="gantt-track">${cellsHTML}${barsHTML}${todayLine}</div>
      </div>`;
    });

    if (!rowsHTML) { el.innerHTML = `<div class="gantt-empty">📭 ${lang==='th'?'ไม่มีงานในช่วงนี้':'No jobs in this range'}</div>`; return; }

    el.innerHTML = `<div class="gantt-wrap">
      <div class="gantt-toolbar">
        <strong style="font-size:13px;">${lang==='th'?'📅 ไทม์ไลน์งาน':'📅 Job Timeline'}</strong>
        <button class="gantt-range-btn ${ganttRange==='week'?'active':''}" onclick="setGanttRange('week')">${lang==='th'?'7 วัน':'7 Days'}</button>
        <button class="gantt-range-btn ${ganttRange==='month'?'active':''}" onclick="setGanttRange('month')">${lang==='th'?'30 วัน':'30 Days'}</button>
        <div class="gantt-legend">
          <div class="gantt-legend-item"><div class="gantt-legend-dot" style="background:linear-gradient(90deg,var(--ocean1),var(--ocean2))"></div>${lang==='th'?'กำลังทำ':'In Progress'}</div>
          <div class="gantt-legend-item"><div class="gantt-legend-dot" style="background:#ef4444"></div>${lang==='th'?'เกินกำหนด':'Overdue'}</div>
          <div class="gantt-legend-item"><div class="gantt-legend-dot" style="background:var(--amber)"></div>${lang==='th'?'ครบกำหนดวันนี้':'Due Today'}</div>
          <div class="gantt-legend-item"><div class="gantt-legend-dot" style="background:#34d399;opacity:.65"></div>${lang==='th'?'เสร็จแล้ว':'Done'}</div>
        </div>
      </div>
      <div class="gantt-header-row">${headerHTML}</div>
      ${rowsHTML}
    </div>`;
  }

  function setGanttRange(r) { ganttRange = r; renderAll(); }

  // ═══════════════════════════════════════════════════════════
  //  REVIEW MODAL
  // ═══════════════════════════════════════════════════════════
  function openReview(rowNum) {
    const j = jobs.find(x => x.rowNum === rowNum);
    if (!j) return;
    const existingUrls = [j.outputLink1, j.outputLink2, j.outputLink3, j.outputLink4, j.outputLink5];
    const inputRows = existingUrls.map((url, i) =>
      `<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
        <span style="font-size:11px;color:var(--muted);width:16px;font-family:var(--mono);">${i+1}.</span>
        <input class="modal-input" id="file-url-${i}" type="url" value="${esc(url||'')}" placeholder="วาง Google Drive link ที่นี่..." style="flex:1;font-size:12px;">
        ${url ? `<a href="${url}" target="_blank" title="เปิดไฟล์" style="font-size:18px;text-decoration:none;flex-shrink:0;">👁</a>` : ''}
      </div>`
    ).join('');

    showModal(`
      <div class="modal-title">📤 ${lang==='th'?'ส่งงานให้ตรวจสอบ':'Send for Review'} — #${j.no}</div>
      <div class="modal-section">
        <div class="modal-label">${lang==='th'?'ชื่องาน':'Project'}</div>
        <div class="modal-value">${esc(j.projectName)}</div>
      </div>
      <div class="modal-section">
        <div class="modal-label">📎 ${lang==='th'?'ลิ้งค์ไฟล์งาน (สูงสุด 5 ไฟล์)':'Output file links (max 5)'}
          <span style="font-size:10px;color:var(--muted);margin-left:6px;">(Google Drive → Share → Copy link)</span>
        </div>
        ${inputRows}
      </div>
      <div class="modal-section">
        <div class="modal-label">${lang==='th'?'หมายเหตุถึง Requester':'Note to Requester'}</div>
        <textarea class="modal-input" id="review-note" rows="3" placeholder="${lang==='th'?'หมายเหตุ เช่น จุดที่ต้องการ feedback...':'Notes for reviewer...'}">${esc(j.completionNote||'')}</textarea>
      </div>
      <div class="modal-footer">
        <button class="btn-cancel" onclick="closeModal()">${lang==='th'?'ยกเลิก':'Cancel'}</button>
        <button class="btn-primary" onclick="confirmReview(${j.rowNum})">✅ ${lang==='th'?'บันทึก + เปลี่ยนสถานะ Review':'Save & Set Review'}</button>
      </div>`);
  }

  function confirmReview(rowNum) {
    const j = jobs.find(x => x.rowNum === rowNum);
    const note = document.getElementById('review-note').value;
    const files = [0,1,2,3,4].map(i => {
      const el = document.getElementById('file-url-' + i);
      if (!el) return null;
      const url = (el.value || '').trim();
      if (!url) return null;
      const fileId = extractDriveId(url);
      return fileId ? { fileId, fileName: 'ไฟล์ ' + (i+1), fileUrl: url } : null;
    }).filter(Boolean);
    closeModal();

    serverPost({ action: 'reviewJob', rowNum, completionNote: note }, function() {
      if (files.length > 0) {
        serverPost({ action: 'attachFiles', rowNum, files }, function(attachRes) {
          if (attachRes && attachRes.links) {
            attachRes.links.forEach((l, i) => { j['outputLink' + (i+1)] = l.url; });
          }
          toast(lang==='th'?'บันทึกแล้ว ✅':'Saved ✅', 'success');
          openSendEmailModal(rowNum, attachRes.links || []);
        });
      } else {
        toast(lang==='th'?'เปลี่ยนสถานะ Review แล้ว':'Status set to Review', 'success');
        openSendEmailModal(rowNum, []);
      }
    });
  }

  function openSendEmailModal(rowNum, links) {
    const j = jobs.find(x => x.rowNum === rowNum);
    if (!j) return;
    const toEmail = j.requesterEmail || '';
    const ccEmail = [j.assigneeEmail, USER_EMAIL].filter(Boolean).join(', ');
    const linkPreview = links.map(l =>
      `<div style="margin:4px 0;"><a href="${l.url}" target="_blank" style="color:var(--cyan);font-size:12px;">📄 ${esc(l.fileName)}</a></div>`
    ).join('') || '<span style="color:var(--muted);font-size:12px;">ไม่มีไฟล์แนบ</span>';

    showModal(`
      <div class="modal-title">✉️ ${lang==='th'?'ส่งอีเมลแจ้ง Requester':'Notify Requester'}</div>
      <div class="modal-section">
        <div class="modal-label">To</div>
        <input class="modal-input" id="email-to" type="email" value="${esc(toEmail)}" placeholder="requester@email.com">
      </div>
      <div class="modal-section">
        <div class="modal-label">CC</div>
        <input class="modal-input" id="email-cc" value="${esc(ccEmail)}" placeholder="creator@email.com">
      </div>
      <div class="modal-section">
        <div class="modal-label">📎 ไฟล์ที่แนบ</div>
        <div>${linkPreview}</div>
      </div>
      <div style="background:var(--bg3);border-radius:var(--r);padding:12px;font-size:12px;color:var(--muted);margin-top:8px;border:1px solid var(--line);">
        📧 Subject: <strong style="color:var(--text);">Artwork พร้อมตรวจสอบ #${j.no} ${esc(j.projectName)}</strong>
      </div>
      <div class="modal-footer">
        <button class="btn-cancel" onclick="closeModal()">${lang==='th'?'ข้ามการส่งอีเมล':'Skip email'}</button>
        <button class="btn-primary" onclick="confirmSendEmail(${rowNum})">✉️ ${lang==='th'?'ส่งอีเมล':'Send Email'}</button>
      </div>`);
    window._pendingEmailLinks = links;
    window._pendingEmailJob = j;
  }

  function confirmSendEmail(rowNum) {
    const toEmail = document.getElementById('email-to').value.trim();
    const ccEmail = document.getElementById('email-cc').value.trim();
    const j = window._pendingEmailJob;
    const links = window._pendingEmailLinks || [];
    if (!toEmail) { toast(lang==='th'?'กรุณาใส่ email ผู้รับ':'Please enter recipient email', 'error'); return; }
    closeModal();
    // ส่งผ่าน /api/action → proxy ไป GAS (Gmail ยังอยู่บน GAS)
    serverFetch('sendReviewEmail', { toEmail, ccEmail, jobNo: j.no, jobName: j.projectName, links })
      .then(res => {
        if (res && res.error) toast('Email error: ' + res.error, 'error');
        else toast(lang==='th'?'ส่งอีเมลแล้ว ✉️':'Email sent ✉️', 'success');
      })
      .catch(err => toast('Email error: ' + (err && err.message || err), 'error'));
  }

  function extractDriveId(url) {
    //const m = (url || '').match(/\/d\/([a-zA-Z0-9_-]+)/);
    const m = (url || '').match(/\/(?:d|folders)\/([a-zA-Z0-9_-]+)/);
    return m ? m[1] : '';
  }

  // ═══════════════════════════════════════════════════════════
  //  AUTH — logout
  // ═══════════════════════════════════════════════════════════
  var SESS_KEY = 'awrm_sess';
  var CACHE_KEY = 'aw_jobs_cache_v1';

  // ── Cache ข้อมูลงานไว้ในเครื่อง → เปิดแอปครั้งต่อไปเห็นข้อมูลทันที แล้วค่อยรีเฟรชเบื้องหลัง ──
  function renderFromCache() {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return false;
      var c = JSON.parse(raw);
      if (!c || !c.jobs || c.email !== USER_EMAIL) return false; // ผูกกับอีเมล กันข้อมูลข้ามคน
      jobs = c.jobs;
      if (c.designers) settings.designers = c.designers;
      if (c.holidays)  settings.holidays  = c.holidays;
      var envEl = document.getElementById('env-badge');
      if (envEl) envEl.textContent = c.environment ? '(' + c.environment + ')' : '';
      if (c.userAccess) { currentUser = Object.assign({ email: USER_EMAIL }, c.userAccess); updateAccessBadge(); }
      populateFilters();
      renderAll();
      setApiStatus('loading'); // กำลังดึงข้อมูลสดอยู่เบื้องหลัง
      return true;
    } catch (e) { return false; }
  }
  function saveCache(result) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        email: USER_EMAIL, jobs: result.jobs, designers: result.designers,
        holidays: result.holidays, environment: result.environment,
        userAccess: result.userAccess, ts: Date.now()
      }));
    } catch (e) {}
  }

  function logoutUser() {
    var th = lang === 'th';
    document.getElementById('logout-question').textContent = th ? 'ต้องการออกจากระบบใช่ไหม?' : 'Are you sure you want to logout?';
    document.getElementById('logout-cancel').textContent = th ? 'ยกเลิก' : 'Cancel';
    document.getElementById('logout-ok').textContent = th ? 'ออกจากระบบ' : 'Logout';
    document.getElementById('logout-dialog').style.display = 'flex';
  }

  function closeLogoutDialog() {
    document.getElementById('logout-dialog').style.display = 'none';
  }

  function confirmLogout() {
    // ล้างเฉพาะ session ของแอป (ไม่ logout Google ทุกบัญชี) แล้วปิดแท็บ
    try { localStorage.removeItem(SESS_KEY); localStorage.removeItem(CACHE_KEY); } catch (e) {}
    SESSION_TOKEN = '';
    closeLogoutDialog();
    var th = lang === 'th';
    document.getElementById('signedout-title').textContent = th ? 'ออกจากระบบแล้ว' : 'You are logged out';
    document.getElementById('signedout-hint').textContent = th ? 'ปิดแท็บนี้ได้เลย (Ctrl+W)' : 'You can close this tab (Ctrl+W)';
    document.getElementById('signedout-screen').style.display = 'flex';
    // เบราว์เซอร์ยอมให้สคริปต์ปิดได้เฉพาะแท็บที่เปิดใหม่จากลิงก์ และไม่ได้ฝังใน Google Sites
    try { window.top.close(); } catch (e) {}
  }

  // โชว์ overlay เข้าสู่ระบบ — ให้ผู้ใช้กดปุ่มเอง (ไม่เด้ง top อัตโนมัติ เพราะใน Google Sites embed
  // sandbox จะบล็อก top-navigation → เกิด error; ปุ่มจะเปิด popup แทนผ่าน openLogin)
  function showSignIn(note) {
    var noteEl = document.getElementById('signin-note');
    if (noteEl) noteEl.textContent = note || 'กรุณาเข้าสู่ระบบด้วยบัญชี Google ของบริษัท';
    var link = document.getElementById('signin-link');
    if (link && typeof AUTH_URL === 'string' && AUTH_URL) link.setAttribute('href', AUTH_URL);
    var ov = document.getElementById('signin-overlay');
    if (ov) ov.style.display = 'flex';
  }

  // ตำแหน่ง popup: กลางหน้าต่างเบราว์เซอร์ที่ใช้อยู่ (รองรับหลายจอ)
  function popupFeatures(width, height) {
    var baseW = window.outerWidth  || screen.availWidth;
    var baseH = window.outerHeight || screen.availHeight;
    var left = Math.round((window.screenX || 0) + (baseW - width) / 2);
    var top  = Math.round((window.screenY || 0) + (baseH - height) / 2);
    return 'width=' + width + ',height=' + height + ',left=' + left + ',top=' + top;
  }

  // popup ของ Apps Script ซ้อน iframe หลายชั้น — โค้ดของเราอยู่ชั้นในสุด จึงต้องส่ง ping ให้ถึงทุกชั้น
  function pingFrames(win, depth) {
    try { win.postMessage({ __awrm_ping: 1 }, '*'); } catch (e) {}
    if (depth <= 0) return;
    try {
      for (var i = 0; i < win.length; i++) pingFrames(win[i], depth - 1);
    } catch (e) {}
  }

  // เปิดหน้า "Choose an account" ของ Google เป็น popup (ทำงานในกรอบ sandbox ของ Google Sites ได้
  // เพราะไม่ต้องเด้ง top window) — popup จะ login แล้วส่ง session กลับมาทาง postMessage
  function openLogin(ev) {
    if (typeof POPUP_AUTH_URL !== 'string' || !POPUP_AUTH_URL) return true;
    var w = null;
    try { w = window.open(POPUP_AUTH_URL, 'awrm_login', popupFeatures(480, 660)); } catch (e) {}
    if (w) {
      if (ev && ev.preventDefault) ev.preventDefault();
      try { w.focus(); } catch (e) {}
      // เราเป็นฝ่าย "ping" เข้าไปหา popup เรื่อยๆ แล้ว popup จะตอบ token กลับมาทาง event.source
      window.__awrmPopup = w;
      if (window.__awrmPing) clearInterval(window.__awrmPing);
      var tries = 0;
      window.__awrmPing = setInterval(function () {
        tries++;
        if (w.closed || tries > 360) { clearInterval(window.__awrmPing); return; }
        pingFrames(w, 3);
      }, 500);
      return false; // เปิด popup สำเร็จ ไม่ต้องให้ลิงก์เด้ง top (ซึ่งจะโดนบล็อกใน embed)
    }
    // popup ถูกบล็อก → ปล่อยให้ <a target="_top"> ทำงาน (ใช้ได้กรณีเปิดลิงก์ตรง ไม่ได้ฝังใน Sites)
    return true;
  }

  // รับ session token จาก popup (หลัง login สำเร็จ) — ใช้แทนการเด้ง top ทั้งหน้า
  function initLoginRelay() {
    if (window.__awrmRelay) return; window.__awrmRelay = true;
    window.addEventListener('message', function (e) {
      // callback อยู่ origin เดียวกับหน้าเว็บ (Cloudflare) → รับเฉพาะ same-origin
      if (e.origin !== window.location.origin) return;
      var d = e.data || {};
      if (!d || d.__awrm !== 1 || !d.token || !window.__awrmPopup) return;
      // หยุด ping แล้วปิด popup → ผู้ใช้กลับมาที่หน้าต่างเดิม
      clearInterval(window.__awrmPing);
      try { window.__awrmPopup.close(); } catch (err) {}
      window.__awrmPopup = null;
      try { window.focus(); } catch (err) {}
      try { localStorage.setItem(SESS_KEY, d.token); } catch (err) {}
      SESSION_TOKEN = d.token;
      startApp(d.email || '', d.name || '', d.picture || '');
    }, false);
  }

  // เริ่มโปรแกรมด้วยโปรไฟล์ที่ยืนยันแล้ว (เรียก init ครั้งเดียว)
  function startApp(email, name, picture) {
    var accountChanged = window.__awrmStarted && email !== USER_EMAIL;
    USER_EMAIL = email;
    if (accountChanged) { USER_NAME = ''; USER_PICTURE = ''; currentUser = { email: email, accessRight: 'none' }; }
    if (name) USER_NAME = name;
    if (picture) USER_PICTURE = picture;
    var ov = document.getElementById('signin-overlay');
    if (ov) ov.style.display = 'none';
    populateProfile();
    if (!window.__awrmStarted) { window.__awrmStarted = true; init(); }
    // สลับบัญชี หรือล็อกอินใหม่หลัง backend ไม่รับ token → ดึงข้อมูล/สิทธิ์ใหม่
    else if (accountChanged || window.__awrmNeedReload) { loadData(); }
    window.__awrmNeedReload = false;
  }

  // boot: เลือกทางเข้าแบบเร็ว — ถ้ามี session ใน localStorage ใช้เลย ไม่ต้องวิ่ง OAuth
  function authBoot() {
    initLoginRelay(); // พร้อมรับ token จาก popup (กรณีถูกฝังใน Google Sites)

    // เพิ่งล็อกอินผ่าน OAuth (?code) → เซิร์ฟเวอร์ส่ง profile + token มาแล้ว
    if (USER_EMAIL && USER_EMAIL !== '') {
      // เด้งทั้งหน้า (ไม่ใช่ popup — popup ได้หน้าแยกจาก renderLoginPopup_) → เก็บ token แล้วเข้าแอปเลย
      if (typeof SESSION_TOKEN === 'string' && SESSION_TOKEN) {
        try { localStorage.setItem(SESS_KEY, SESSION_TOKEN); } catch (e) {}
      }
      startApp(USER_EMAIL, USER_NAME, USER_PICTURE);
      return;
    }
    // เปิดแอปปกติ → อ่าน token เดิมจาก localStorage แล้ว decode ฝั่ง client (เซิร์ฟเวอร์ตรวจลายเซ็นอีกชั้นตอนเรียก /api/jobs)
    var token = '';
    try { token = localStorage.getItem(SESS_KEY) || ''; } catch (e) {}
    var prof = token ? decodeSessionToken(token) : null;
    if (prof && prof.email) {
      SESSION_TOKEN = token;
      startApp(prof.email, prof.name, prof.picture);
    } else {
      try { localStorage.removeItem(SESS_KEY); } catch (e) {}
      showSignIn();
    }
  }

  // อ่าน payload ของ session token (base64url JSON ส่วนหน้า "." ) — ไม่ตรวจลายเซ็น (เซิร์ฟเวอร์ทำตอนเรียก API)
  // คืน {email,name,picture} ถ้ายังไม่หมดอายุ ไม่งั้นคืน null
  function decodeSessionToken(token) {
    try {
      var blob = String(token).split('.')[0];
      var b64 = blob.replace(/-/g, '+').replace(/_/g, '/');
      var json = decodeURIComponent(escape(atob(b64))); // รองรับ UTF-8 (ชื่อภาษาไทย)
      var o = JSON.parse(json);
      if (!o.e || !o.x || Date.now() > o.x) return null;
      return { email: String(o.e).toLowerCase().trim(), name: o.n || '', picture: o.p || '' };
    } catch (e) {
      return null;
    }
  }

  // ─── Avatar / profile menu ────────────────────────────────────
  function populateProfile() {
    var name = (typeof USER_NAME === 'string' && USER_NAME) ? USER_NAME : ((currentUser && currentUser.email) || USER_EMAIL || '');
    var email = (currentUser && currentUser.email) || USER_EMAIL || '';
    var pic = (typeof USER_PICTURE === 'string') ? USER_PICTURE : '';
    var img = document.getElementById('profile-img');
    var ini = document.getElementById('profile-initials');
    var pmImg = document.getElementById('pm-img');
    var letter = String(name || email || '?').trim().charAt(0).toUpperCase() || '·';
    if (ini) ini.textContent = letter;
    if (pic) {
      // ถ้ารูปโหลดไม่ได้ (CSP/404) → กลับไปโชว์ตัวอักษรย่อ
      if (img) {
        img.referrerPolicy = 'no-referrer';
        img.onerror = function(){ img.style.display = 'none'; if (ini) ini.style.display = 'flex'; };
        img.onload  = function(){ img.style.display = 'block'; if (ini) ini.style.display = 'none'; };
        img.src = pic;
      }
      if (pmImg) {
        pmImg.referrerPolicy = 'no-referrer';
        pmImg.onerror = function(){ pmImg.style.display = 'none'; };
        pmImg.onload  = function(){ pmImg.style.display = 'block'; };
        pmImg.src = pic;
      }
    } else {
      if (ini)  ini.style.display = 'flex';
      if (img)  img.style.display = 'none';
      if (pmImg) pmImg.style.display = 'none';
    }
    var pmName = document.getElementById('pm-name');
    if (pmName) pmName.textContent = name || '(ผู้ใช้)';
    var pmEmail = document.getElementById('pm-email');
    if (pmEmail) pmEmail.textContent = email;
  }

  function toggleProfileMenu(e) {
    if (e) e.stopPropagation();
    var m = document.getElementById('profile-menu');
    if (!m) return;
    var open = m.classList.toggle('open');
    if (open) setTimeout(function(){ document.addEventListener('click', closeProfileMenuOnce); }, 0);
    else document.removeEventListener('click', closeProfileMenuOnce);
  }
  function closeProfileMenuOnce(e) {
    var m = document.getElementById('profile-menu');
    var btn = document.getElementById('profile-btn');
    if (m && !m.contains(e.target) && (!btn || !btn.contains(e.target))) {
      m.classList.remove('open');
      document.removeEventListener('click', closeProfileMenuOnce);
    }
  }

  // ═══════════════════════════════════════════════════════════
  //  INIT — skeleton + fast parallel load
  // ═══════════════════════════════════════════════════════════
  function init() {
    loadLocalSettings();
    populateSettingsUI();
    loadSort();
    setApiStatus('loading');

    // Show skeleton immediately
    document.getElementById('kanban-view').innerHTML = STATUS_FLOW.map(() =>
      `<div class="kanban-col" style="opacity:.5;">
        <div class="kanban-header">
          <span class="kanban-status-dot" style="background:var(--line2)"></span>
          <span class="kanban-title" style="background:var(--bg4);border-radius:4px;color:transparent;width:80px;">........</span>
        </div>
        <div class="kanban-cards">
          ${[1,2].map(() => `<div class="job-card" style="animation:shimmer 1.5s infinite;">
            <div style="background:var(--bg4);border-radius:4px;height:10px;margin-bottom:8px;"></div>
            <div style="background:var(--bg4);border-radius:4px;height:32px;margin-bottom:8px;"></div>
            <div style="background:var(--bg4);border-radius:4px;height:10px;width:60%;"></div>
          </div>`).join('')}
        </div>
      </div>`
    ).join('');

    // ตัวตนถูกยืนยันแล้วก่อนถึง init() (ผ่าน authBoot/startApp) → แสดงโปรไฟล์
    populateProfile();
    // โชว์ข้อมูลจาก cache ก่อน (ถ้ามี) ให้เห็นทันที แล้วค่อยดึงข้อมูลสดมาอัปเดต
    renderFromCache();
    loadData(); // single call — server returns jobs + userAccess together

    setInterval(checkAlerts, 60000);
  }

  function canEdit() {
    return currentUser.accessRight === 'Editor' || currentUser.accessRight === 'Admin';
  }

  function updateAccessBadge() {
    const badge = document.getElementById('access-badge'); // อยู่ในเมนูโปรไฟล์แล้ว
    if (badge) {
      if (currentUser.accessRight === 'Admin') {
        badge.style.cssText = 'display:inline-block;font-size:11px;padding:3px 10px;border-radius:99px;background:rgba(124,58,237,.18);color:#c4b5fd;border:1px solid rgba(124,58,237,.35);';
        badge.textContent = '👑 Admin';
      } else if (currentUser.accessRight === 'Editor') {
        badge.style.cssText = 'display:inline-block;font-size:11px;padding:3px 10px;border-radius:99px;background:rgba(5,150,105,.16);color:#6ee7b7;border:1px solid rgba(5,150,105,.35);';
        badge.textContent = '✏️ Editor';
      } else {
        badge.style.cssText = 'display:inline-block;font-size:11px;padding:3px 10px;border-radius:99px;background:rgba(217,119,6,.16);color:#fcd34d;border:1px solid rgba(217,119,6,.35);';
        badge.textContent = '👁 View Only';
      }
    }
    populateProfile();

    // บัญชีไม่มีสิทธิ์ (none) = ไม่อยู่ในชีต authorized — มักเพราะหยิบผิดบัญชี Google → แจ้งชัด + ปุ่มสลับบัญชี
    const nb = document.getElementById('noaccess-banner');
    if (nb) {
      if (currentUser.accessRight === 'none') {
        // บัญชีนี้ไม่อยู่ในชีต authorized — มักเพราะเลือกผิดบัญชี → แจ้ง + ปุ่มเลือกบัญชีใหม่ (native chooser)
        const ne = document.getElementById('noaccess-email');
        if (ne) ne.textContent = currentUser.email || USER_EMAIL || '(ไม่ทราบบัญชี)';
        nb.style.display = 'flex';
      } else {
        nb.style.display = 'none';
      }
    }
  }

  // ══ สลับบัญชี / ออกจากระบบ (OAuth แบบ B) ═══════════════════════
  // identity มาจาก OAuth id_token (ฝัง USER_EMAIL จาก template แล้ว)
  // สลับบัญชี = พาไปหน้า "Choose an account" ของ Google จริงอีกครั้ง
  function switchAccount() {
    // เปิด popup เลือกบัญชี (เหมือนปุ่มเข้าสู่ระบบ) — ไม่เด้ง top เพื่อให้ทำงานใน Google Sites embed ได้
    if (openLogin() === false) return;
    // popup ถูกบล็อก → ลอง fallback เด้ง top (ใช้ได้เฉพาะเปิดลิงก์ตรง)
    try {
      if (typeof AUTH_URL === 'string' && AUTH_URL) window.top.location.href = AUTH_URL;
      else window.top.location.reload();
    } catch (e) {}
  }

  // ═══════════════════════════════════════════════════════════
  //  DATA LOAD — single round-trip, returns jobs + userAccess
  // ═══════════════════════════════════════════════════════════
  function loadData() {
    setApiStatus('loading');
    const _t0 = Date.now();
    serverFetch('getJobsAndMeta')
      .then(result => {
        // ตัวช่วยวัดเวลา: ดูได้ที่ Console (F12) ว่าช้าที่ network หรือที่ backend
        const _rt = Date.now() - _t0;
        console.log('[loadData] round-trip ' + _rt + 'ms, jobs=' + ((result && result.jobs) ? result.jobs.length : 0) +
                    ', backend=' + (result && result._timing ? JSON.stringify(result._timing) : 'n/a'));
        if (result && result.jobs) {
          jobs = result.jobs;
          if (result.designers) settings.designers = result.designers;
          if (result.holidays)  settings.holidays  = result.holidays;
          const envEl = document.getElementById('env-badge');
          if (envEl) envEl.textContent = result.environment ? '(' + result.environment + ')' : '';
          if (result.userAccess) {
            currentUser = Object.assign({ email: USER_EMAIL }, result.userAccess);
            updateAccessBadge();
          }
          setApiStatus('connected');
          populateFilters();
          renderAll();
          checkAlerts();
          saveCache(result); // เก็บไว้ให้เปิดครั้งหน้าเห็นทันที
        } else {
          setApiStatus('disconnected');
          const errMsg = (result && result.error) ? result.error : 'Unknown error';
          toast('โหลดข้อมูลไม่สำเร็จ: ' + errMsg, 'error');
        }
      })
      .catch(err => {
        setApiStatus('disconnected');
        toast('เชื่อมต่อ server ไม่ได้: ' + err.message, 'error');
      });
  }

  // ─── server call wrapper ──────────────────────────────────
  function serverPost(payload, onSuccess) {
    if (!canEdit()) {
      toast(lang==='th' ? '🔒 คุณมีสิทธิ์ดูข้อมูลเท่านั้น' : '🔒 View-only access.', 'error');
      return;
    }
    applyLocalChange(payload);
    smartRefreshAfterAction(payload); // อัปเดตเฉพาะการ์ดที่เปลี่ยน ไม่วาดบอร์ดใหม่ (กันจอกระพริบ)

    serverFetch('handleAction', { innerAction: payload.action, payload })
      .then(result => {
        if (result && result.error) {
          toast((lang==='th' ? 'บันทึกล้มเหลว: ' : 'Save failed: ') + result.error, 'error');
          loadData();
        } else if (onSuccess) {
          onSuccess(result);
        }
      })
      .catch(err => {
        toast((lang==='th' ? 'เกิดข้อผิดพลาด: ' : 'Error: ') + err.message, 'error');
        loadData();
      });
  }


// Apply optimistic update locally (แก้ไขให้รู้จักกฎ Due Date ล่าสุด!)
  function applyLocalChange(payload) {
    const j = jobs.find(x => x.rowNum === payload.rowNum);
    if (!j) return;

    // 🛠️ 💡 จุดดักช่องโหว่: แสตมป์วันเริ่มทำ
    if (payload.action !== 'updatePriority' && (!j.startedDate || j.startedDate === '—' || j.startedDate === '')) {
      const today = todayStr();
      j.startedDate = today;
      payload.startedDate = today; 
    }

    if (payload.action === 'advanceStatus' || payload.action === 'updateStatus') {
      j.status = payload.status;
      if (payload.assignee)         j.assignee = payload.assignee;
      if (payload.estimatedDueDate) j.estimatedDueDate = payload.estimatedDueDate;
      if (payload.startedDate)      j.startedDate = payload.startedDate;
    }
    
    // 🚀 เพิ่มการดักจับตัวแปรใหม่ที่เพิ่งเพิ่มเข้ามาให้ครบ (Hours, Revised, Final, Note)
    if (payload.action === 'assignJob') { 
      j.status = 'Start'; 
      j.assignee = payload.assignee; 
      if (payload.estimatedWorkhours) j.estimatedWorkhours = payload.estimatedWorkhours;
      if (payload.revisedDueDate) j.revisedDueDate = payload.revisedDueDate; 
      if (payload.completionNote !== undefined) j.completionNote = payload.completionNote;
      j.startedDate = j.startedDate || todayStr(); 
    }
    if (payload.action === 'jobUpdate') { 
      j.status = 'Progress50'; 
      j.assignee = payload.assignee; 
      if (payload.estimatedWorkhours) j.estimatedWorkhours = payload.estimatedWorkhours;
      if (payload.finalDueDate) j.finalDueDate = payload.finalDueDate; 
      if (payload.completionNote !== undefined) j.completionNote = payload.completionNote;
    }
    if (payload.action === 'jobUpdate80') { 
      j.status = 'Progress80'; 
      j.assignee = payload.assignee; 
      if (payload.estimatedWorkhours) j.estimatedWorkhours = payload.estimatedWorkhours;
      if (payload.finalDueDate) j.finalDueDate = payload.finalDueDate; 
      if (payload.completionNote !== undefined) j.completionNote = payload.completionNote;
    }
    if (payload.action === 'reviewJob')   { j.status = 'Review'; }
    if (payload.action === 'completeJob') { 
      j.status = 'Done'; j.deliveredDate = todayStr(); j.completionNote = payload.completionNote || ''; j.completedDate = todayStr(); 
      const due = j.finalDueDate || j.revisedDueDate || j.estimatedDueDate;
      if (due) j.mbo = dayDiff(due, todayStr()); 
    }
    if (payload.action === 'updatePriority') { (payload.updates||[]).forEach(u => { const jj = jobs.find(x=>x.rowNum===u.rowNum); if (jj) jj.priority = u.priority; }); }
  }


  // ═══════════════════════════════════════════════════════════
  //  FILTERS
  // ═══════════════════════════════════════════════════════════
  function populateFilters() {
    fillSelect('f-dept',      [...new Set(jobs.map(j=>j.department).filter(Boolean))].sort());
    fillSelect('f-format',    [...new Set(jobs.map(j=>j.format).filter(Boolean))].sort());
    fillSelect('f-type',      [...new Set(jobs.map(j=>j.type).filter(Boolean))].sort());
    fillSelect('f-requester', [...new Set(jobs.map(j=>j.requestedBy).filter(Boolean))].sort());
    fillSelect('f-assignee',  [...new Set(jobs.map(j=>j.assignee).filter(Boolean))].sort());

    const years = [...new Set(jobs.map(j=>(j.requestDate||'').slice(0,4)).filter(Boolean))].sort().reverse();
    fillSelect('f-year', years);

    const MONTH_NAMES = { th:['','ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'], en:['','Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'] };
    const monthNums = [...new Set(jobs.map(j=>(j.requestDate||'').slice(5,7)).filter(Boolean))].sort();
    const el = document.getElementById('f-month');
    const cur = el.value;
    while(el.options.length>1) el.remove(1);
    monthNums.forEach(m => { const o = document.createElement('option'); o.value = m; o.textContent = MONTH_NAMES[lang][Number(m)] + ' (' + m + ')'; el.appendChild(o); });
    if (monthNums.includes(cur)) el.value = cur;
  }

  function fillSelect(id, vals) {
    const el = document.getElementById(id); const cur = el.value;
    while(el.options.length>1) el.remove(1);
    vals.forEach(v => { const o=document.createElement('option'); o.value=v; o.textContent=v; el.appendChild(o); });
    if (vals.includes(cur)) el.value = cur;
  }

  function getFiltered() {
    const today = todayStr();
    const q = document.getElementById('search').value.toLowerCase();
    const dept = document.getElementById('f-dept').value;
    const fmt = document.getElementById('f-format').value;
    const type = document.getElementById('f-type').value;
    const req = document.getElementById('f-requester').value;
    const asgn = document.getElementById('f-assignee').value;
    const year = document.getElementById('f-year').value;
    const month = document.getElementById('f-month').value;

    return jobs.filter(j => {
      if (q    && !j.projectName.toLowerCase().includes(q)) return false;
      if (dept && j.department !== dept) return false;
      if (fmt  && j.format !== fmt) return false;
      if (type && j.type !== type) return false;
      if (req  && j.requestedBy !== req) return false;
      if (asgn && j.assignee !== asgn) return false;
      if (year  && (j.requestDate||'').slice(0,4) !== year) return false;
      if (month && (j.requestDate||'').slice(5,7) !== month) return false;

      // Quick stat filter
      if (activeStatFilter) {
        const due = j.estimatedDueDate || j.finalDueDate || j.expectedDate || '';
        if (activeStatFilter === 'new' && j.status !== 'new') return false;
        if (activeStatFilter === 'inprogress' && !['Start','Progress50','Progress80'].includes(j.status)) return false;
        if (activeStatFilter === 'review' && j.status !== 'Review') return false;
        if (activeStatFilter === 'done' && j.status !== 'Done') return false;
        if (activeStatFilter === 'overdue' && !(due && due < today && j.status !== 'Done' && j.status !== 'Reject')) return false;
        if (activeStatFilter === 'due-today' && !(due === today && j.status !== 'Done' && j.status !== 'Reject')) return false;
      }
      return true;
    });
  }

  // ═══════════════════════════════════════════════════════════
  //  RENDER
  // ═══════════════════════════════════════════════════════════
  // เรียก fn หลังเบราว์เซอร์ paint เฟรมปัจจุบันเสร็จ (rAF 2 ชั้น) — รวบเป็นคิวเดียว กันเรียกซ้ำถี่ๆ
  function scheduleAfterPaint(fn) {
    if (window.__awrmAfterPaint) cancelAnimationFrame(window.__awrmAfterPaint);
    window.__awrmAfterPaint = requestAnimationFrame(function () {
      window.__awrmAfterPaint = requestAnimationFrame(fn);
    });
  }

  function renderAll() {
    const filtered = getFiltered();
    const tb = document.getElementById('total-badge');
    if (tb) tb.textContent = filtered.length + ' jobs';

    // ⚡ วาดเฉพาะ "view ที่กำลังเปิดดูอยู่" เท่านั้น เพื่อให้จอแรกขึ้นเร็วที่สุด
    //    (เดิมวาด dashboard + KPI (ApexCharts) ทุกครั้งแม้ผู้ใช้ยังไม่ได้เปิดดู → หน่วงจอแรกหนักมาก
    //     ตอนนี้ dashboard/kpi จะถูกวาดก็ต่อเมื่อสลับไปดู view นั้นจริงๆ ผ่าน setView → renderAll)
    if (view === 'kanban')         renderKanban(filtered);
    else if (view === 'list')      renderList(filtered);
    else if (view === 'gantt')     renderGantt(filtered);
    else if (view === 'dashboard') renderDashboard(filtered);
    else if (view === 'kpi')       renderKPIDashboard(filtered);

    // 🕒 งานที่ไม่จำเป็นต้องเสร็จพร้อมจอแรก (ป้ายสถิติด้านบน) → เลื่อนไปทำหลัง paint จอเสร็จ
    scheduleAfterPaint(function () { updateStats(filtered); });
  }

  // drag ของการ์ด = ผูก listener ครั้งเดียวที่ container (event delegation) แทนที่จะผูกทีละใบ
  // (เดิม 463 ใบ × 2 = 926 listeners → เหลือ 2) — หา job จาก data-row-num ของการ์ด
  function bindKanbanDragOnce(kv) {
    if (kv.__awrmDragBound) return;
    kv.__awrmDragBound = true;
    kv.addEventListener('dragstart', function (e) {
      const card = e.target.closest ? e.target.closest('.job-card') : null;
      if (!card || !card.getAttribute('draggable')) return;
      const j = jobs.find(x => String(x.rowNum) === card.dataset.rowNum);
      if (!j) return;
      dragJob = j;
      setTimeout(() => card.classList.add('dragging'), 0);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    });
    kv.addEventListener('dragend', function (e) {
      const card = e.target.closest ? e.target.closest('.job-card') : null;
      if (card && card.classList) card.classList.remove('dragging');
      dragJob = null;
      document.querySelectorAll('.kanban-cards').forEach(c => c.classList.remove('drag-over'));
    });
  }

  // ── KANBAN (lazy chunked render ด้วย HTML string — เร็วกว่าสร้าง DOM node ทีละใบ) ──────
  function renderKanban(filtered) {
    const kv = document.getElementById('kanban-view');
    bindKanbanDragOnce(kv);
    kv.innerHTML = ''; // ล้างกระดานเก่า

    // จัดกลุ่ม+เรียงงานตามสถานะ "รอบเดียว" (เดิมเรียกซ้ำ 3 รอบต่อสถานะ)
    const colJobsByStatus = {};
    STATUS_FLOW.forEach(status => {
      colJobsByStatus[status] = getSorted(filtered.filter(j => j.status === status));
    });

    // 1. วาดโครงกล่องเปล่าก่อน (เสร็จในเสี้ยววินาที)
    STATUS_FLOW.forEach(status => {
      const col = document.createElement('div');
      col.className = 'kanban-col';
      col.dataset.status = status;
      col.innerHTML = `
        <div class="kanban-header">
          <span class="kanban-status-dot" style="background:${STATUS_COLORS[status]||'#888'}"></span>
          <span class="kanban-title">${slabel(status)}</span>
          <span class="kanban-count" id="count-${status.replace(/\s/g,'_')}">
            <span style="font-size:10px; opacity:0.6;">กำลังโหลด... </span>${colJobsByStatus[status].length}
          </span>
        </div>
        <div class="kanban-cards" id="col-${status.replace(/\s/g,'_')}"
            ondragover="onColDragOver(event,'${status}')"
            ondrop="onColDrop(event,'${status}')"
            ondragleave="onColDragLeave(event)">
        </div>`;
      kv.appendChild(col);
    });

    // 2. คิวการ์ดทั้งหมด
    let allCardsToRender = [];
    STATUS_FLOW.forEach(status => {
      colJobsByStatus[status].forEach(j => allCardsToRender.push({ job: j, status: status }));
    });

    let currentIndex = 0;
    const CHUNK_SIZE = 50; // สร้างเป็น string เบากว่า DOM node มาก จึงวาดทีละ 50 ใบได้สบาย

    // 3. ทยอยวาดทีละชุด — สะสมเป็น HTML string ต่อคอลัมน์ แล้ว insertAdjacentHTML ทีเดียว
    function renderNextChunk() {
      const htmlMap = {};
      let renderedCount = 0;
      while (currentIndex < allCardsToRender.length && renderedCount < CHUNK_SIZE) {
        const item = allCardsToRender[currentIndex];
        const colId = 'col-' + item.status.replace(/\s/g,'_');
        htmlMap[colId] = (htmlMap[colId] || '') + makeCardHTML(item.job);
        currentIndex++;
        renderedCount++;
      }
      for (const colId in htmlMap) {
        const cardsDiv = document.getElementById(colId);
        if (cardsDiv) cardsDiv.insertAdjacentHTML('beforeend', htmlMap[colId]);
      }
      if (currentIndex < allCardsToRender.length) {
        requestAnimationFrame(renderNextChunk);
      } else {
        // วาดเสร็จ → เอา "กำลังโหลด..." ออก
        STATUS_FLOW.forEach(status => {
          const countEl = document.getElementById('count-' + status.replace(/\s/g,'_'));
          if (countEl) countEl.textContent = colJobsByStatus[status].length;
        });
      }
    }

    if (allCardsToRender.length > 0) {
      requestAnimationFrame(renderNextChunk);
    }
  }

  // อัปเดต "เฉพาะการ์ดที่เปลี่ยน" หลังทำ action ไม่วาดกระดานใหม่ทั้งใบ → ไม่กระพริบ/ไม่กระตุก
  function smartRefreshAfterAction(payload) {
    if (view !== 'kanban') { renderAll(); return; } // view อื่น (list/gantt) element น้อย วาดใหม่ตามปกติ
    updateCardInPlace(payload && payload.rowNum);
    const filtered = getFiltered();
    const tb = document.getElementById('total-badge');
    if (tb) tb.textContent = filtered.length + ' jobs';
    scheduleAfterPaint(function () { updateStats(filtered); });
  }

  // ย้าย/อัปเดตการ์ดใบเดียวไปคอลัมน์+ตำแหน่งใหม่ตามสถานะและการเรียงล่าสุด (ไม่แตะการ์ดใบอื่น)
  function updateCardInPlace(rowNum) {
    const kv = document.getElementById('kanban-view');
    if (!kv) return;
    if (rowNum == null) { renderKanban(getFiltered()); return; } // ไม่รู้ว่าใบไหน → วาดใหม่ (กันพลาด)

    const old = kv.querySelector('.job-card[data-row-num="' + rowNum + '"]');
    if (old) old.remove();

    const filtered = getFiltered();
    const j = jobs.find(x => x.rowNum === rowNum);
    // งานหาย / ไม่ผ่านฟิลเตอร์ / สถานะไม่มีคอลัมน์ (เช่น Reject) → แค่เอาออกจากบอร์ด + อัปเดตตัวเลข
    const visible = j && filtered.some(x => x.rowNum === rowNum) && STATUS_FLOW.indexOf(j.status) !== -1;
    if (!visible) { updateKanbanCounts(filtered); return; }

    const colDiv = document.getElementById('col-' + j.status.replace(/\s/g, '_'));
    if (!colDiv) { updateKanbanCounts(filtered); return; }

    const colJobs = getSorted(filtered.filter(x => x.status === j.status));
    const idx = colJobs.findIndex(x => x.rowNum === rowNum);

    const tmp = document.createElement('div');
    tmp.innerHTML = makeCardHTML(j);
    const card = tmp.firstElementChild;

    const siblings = colDiv.querySelectorAll('.job-card'); // ตอนนี้คือ colJobs ที่ยังไม่รวมใบนี้
    if (idx >= 0 && idx < siblings.length) colDiv.insertBefore(card, siblings[idx]);
    else colDiv.appendChild(card);

    updateKanbanCounts(filtered);
  }

  // อัปเดตเฉพาะตัวเลขนับหัวคอลัมน์ (ไม่วาดการ์ด)
  function updateKanbanCounts(filtered) {
    const f = filtered || getFiltered();
    STATUS_FLOW.forEach(status => {
      const countEl = document.getElementById('count-' + status.replace(/\s/g, '_'));
      if (countEl) countEl.textContent = f.filter(j => j.status === status).length;
    });
  }


  // คืนการ์ดเป็น HTML string ทั้งใบ (รวม wrapper) — เร็วกว่าสร้าง DOM node ทีละใบหลายเท่า
  // drag ใช้ event delegation ที่ container แทน (ดูใน renderKanban) จึงไม่ต้อง addEventListener ต่อใบ
  function makeCardHTML(j) {
    const {
      rowNum, no, requestDate, projectName, department, format, type,
      referenceLink, outputLink1, outputLink2, outputLink3, outputLink4, outputLink5,
      status, assignee, mbo, estimatedDueDate, finalDueDate, revisedDueDate, expectedDate,
      qtyRequired, qtyCommitted
    } = j;

    const overdueClass = getOverdueClass(j);
    const isDone = (status === 'Done');
    const draggable = canEdit() && !isDone;
    const curClass = draggable ? 'cur-grab' : (isDone ? 'cur-locked' : '');

    const dueStr = finalDueDate || revisedDueDate || estimatedDueDate || expectedDate || '';
    const dueDisp = dueStr ? formatDateDisp(dueStr) : (lang === 'th' ? 'ยังไม่มีกำหนด' : 'No due date');
    const dueClass = dueStr ? overdueClass : 'ok';

    const mboStr = mbo !== '' && mbo !== undefined ? (mbo >= 0 ? `+${mbo}d` : `${mbo}d`) : '';
    const hasRef = !!referenceLink;
    const hasOutput = !!(outputLink1 || outputLink2 || outputLink3 || outputLink4 || outputLink5);

    // 🚀 ลอจิกแสดงจำนวนชิ้นงาน (ถ้าส่งมอบแล้วโชว์ Committed ถ้ายังโชว์ Required)
    const displayQty = qtyCommitted ? qtyCommitted : (qtyRequired || '');
    const qtyTag = displayQty ? `<span class="tag" style="background:#8b5cf6;color:white;border:none;">📦 ${displayQty} ชิ้น</span>` : '';

    return `<div class="job-card ${overdueClass} ${curClass}" data-row-num="${rowNum}"${draggable ? ' draggable="true"' : ''}>
      <div class="card-no">#${no} · ${requestDate || ''}</div>
      <div class="card-name" title="${esc(projectName)}">${esc(projectName)}</div>
      <div class="card-meta">
        ${department ? `<span class="tag tag-dept">${department}</span>` : ''}
        ${format     ? `<span class="tag tag-format">${format}</span>` : ''}
        ${qtyTag} ${hasRef     ? `<span class="ref-indicator">📎 Ref</span>` : ''}
        ${hasOutput  ? `<span class="ref-indicator" style="background:rgba(5,150,105,.10);color:var(--green);border-color:rgba(5,150,105,.2);">📁 ไฟล์งาน</span>` : ''}
      </div>
      ${dueStr ? `<div class="status-flow">${STATUS_FLOW.map(s => `<div class="sf-step ${getStepClass(status, s)}">${slabel(s).charAt(0)}</div>`).join('')}</div>` : ''}
      <div class="card-footer">
        <div class="card-assignee">
          ${assignee ? `<div class="avatar">${assignee.charAt(0)}</div><span>${assignee}</span>` : `<span style="color:var(--muted)">${lang === 'th' ? 'ยังไม่ได้มอบหมาย' : 'Unassigned'}</span>`}
        </div>
        <div class="card-due ${dueClass}">${dueDisp}${mboStr ? ` <small>(${mboStr})</small>` : ''}</div>
      </div>
      <div class="card-actions">${makeCardActions(j)}</div>
    </div>`;
  }


  function makeCardActions(j) {
    let btns = `<button class="card-btn" onclick="openDetail(${j.rowNum})">${lang==='th'?'ดูรายละเอียด':'Detail'}</button>`;
    if (!canEdit()) return btns;
    if (j.status === 'new')         btns += `<button class="card-btn primary" onclick="openAssign(${j.rowNum})">${lang==='th'?'มอบหมาย':'Assign'}</button>`;
    else if (j.status === 'Start')  btns += `<button class="card-btn primary" onclick="updateProgress(${j.rowNum},'Progress50')">${lang==='th'?'คืบหน้า →':'Progress →'}</button>`;
    else if (j.status === 'Progress50') btns += `<button class="card-btn primary" onclick="updateProgress80(${j.rowNum},'Progress80')">${lang==='th'?'80% →':'80% →'}</button>`;
    else if (j.status === 'Progress80') btns += `<button class="card-btn primary" onclick="openReview(${j.rowNum})">${lang==='th'?'ส่งตรวจ →':'Review →'}</button>`;
    else if (j.status === 'Review') btns += `<button class="card-btn primary" onclick="openComplete(${j.rowNum})">${lang==='th'?'✓ เสร็จ':'✓ Done'}</button>`;
    return btns;
  }

  function getStepClass(currentStatus, stepStatus) {
    const ci = STATUS_FLOW.indexOf(currentStatus), si = STATUS_FLOW.indexOf(stepStatus);
    if (si < ci) return 'done'; if (si === ci) return 'active'; return '';
  }

  // ── LIST VIEW ─────────────────────────────────────────────
  function renderList(filtered) {
    const sorted = getSorted(filtered);
    document.getElementById('list-view').innerHTML = `
      <table class="list-table">
        <thead><tr>
          <th>#</th>
          <th>${lang==='th'?'ชื่องาน':'Project Name'}</th>
          <th>Format / Type</th>
          <th>${lang==='th'?'ผู้ของาน':'Requester'}</th>
          <th>${lang==='th'?'วันที่ส่งคำขอ':'Requsted Date'}</th>
          <th>${lang==='th'?'วันใช้งาน':'Expected Date'}</th>
          <th>${lang==='th'?'สถานะงาน':'Job Status'}</th>
          <th>${lang==='th'?'ผู้รับผิดชอบ':'Assignee'}</th>
          <th>${lang==='th'?'กำหนดส่ง':'Agreed Due Date'}</th>
          <th>${lang==='th'?'วันที่ส่งมอบ':'Delivered Date'}</th>
          <th>Worked Days</th>
          <th>KPI (Early+)</th>
          <th>${lang==='th'?'ไฟล์':'Files'}</th>
          <th>${lang==='th'?'Action':'Action'}</th>
        </tr></thead>
        <tbody>${sorted.map(j => listRow(j)).join('')}</tbody>
      </table>`;
  }


  // =========================================================================
  // ⏱️ ฟังก์ชันคำนวณวันทำงานจริง (เอาไปวางไว้ตรงไหนก็ได้ในไฟล์ หรือวางเหนือ listRow)
  // =========================================================================
  function calcActualWorkedDays(startStr, endStr, holidaysArray) {
    if (!startStr || startStr === '—' || startStr === '') return '—';
    try {
      const parseDate = (dStr) => new Date(dStr.includes('T') ? dStr : dStr + 'T00:00:00');
      let start = parseDate(startStr);
      let end = endStr && endStr !== '—' ? parseDate(endStr) : new Date();
      
      if (isNaN(start.getTime())) return 'Err'; // ถ้าขึ้น Err แปลว่ารูปแบบวันที่จากฐานข้อมูลอ่านไม่ได้
      
      start.setHours(0,0,0,0);
      end.setHours(0,0,0,0);
      if (end < start) return 0;
      
      let count = 0;
      let cur = new Date(start);
      while (cur <= end) {
        let dow = cur.getDay();
        let y = cur.getFullYear();
        let m = String(cur.getMonth() + 1).padStart(2, '0');
        let d = String(cur.getDate()).padStart(2, '0');
        let ds = `${y}-${m}-${d}`;
        if (dow !== 0 && dow !== 6 && !(holidaysArray && holidaysArray.includes(ds))) count++;
        cur.setDate(cur.getDate() + 1);
      }
      return count;
    } catch (e) {
      return 'Err';
    }
  }


  function listRow(j) {
    const oc = getOverdueClass(j);
    const mboVal = j.mbo !== '' && j.mbo !== undefined ? j.mbo : '';
    const mboClass = mboVal === '' ? '' : (mboVal > 0 ? 'mbo-pos' : mboVal < 0 ? 'mbo-neg' : 'mbo-zero');

    const outputLinks = [j.outputLink1,j.outputLink2,j.outputLink3,j.outputLink4,j.outputLink5]
      .filter(Boolean)
      .map((url,i) => `<a href="${url}" target="_blank" title="ไฟล์ ${i+1}" style="margin-right:4px;font-size:14px;">📄</a>`)
      .join('');
    const refLink = j.referenceLink ? `<a href="${j.referenceLink}" target="_blank" title="Reference File" style="font-size:14px;">🔗</a>` : '';
    const formatType = `${j.format || '-'} / ${j.type || '-'}`;


    // 🚀 ลอจิกการคำนวณ Worked Days (ดึง requestDate มาใช้ถ้ายอมแพ้ไม่มี startedDate)
    let startDateForCalc = j.startedDate;
    if (!startDateForCalc || startDateForCalc === '—' || startDateForCalc === '') {
      startDateForCalc = j.requestDate; 
    }
    const endDateForCalc = (j.status === 'Done') ? (j.deliveredDate || j.completedDate) : todayStr();
    
    // โยนเข้าเครื่องคิดเลข
    let computedWorkedDays = '—';
    if (j.status !== 'new') { // ถ้าเป็นงานใหม่ ยังไม่นับ
      computedWorkedDays = calcActualWorkedDays(startDateForCalc, endDateForCalc, settings.holidays);
    }

    // สร้าง Tag แจ้งเตือนสีกระพริบถ้าทำนานเกิน 5 วัน
    let workedDaysHTML = '—';
    if (computedWorkedDays !== '—') {
      if (computedWorkedDays > 5 && j.status !== 'Done') {
        workedDaysHTML = `<span style="color:var(--amber); font-weight:bold;">${computedWorkedDays} วัน</span>`;
      } else {
        workedDaysHTML = `${computedWorkedDays} วัน`;
      }
    }

    // สร้างตัวแปรดึงวันที่ตามลำดับ: Final > Revised > Estimated > Expected
    const displayDue = j.finalDueDate || j.revisedDueDate || j.estimatedDueDate || j.expectedDate;

    return `<tr class="${oc}" onclick="openDetail(${j.rowNum})" style="cursor:pointer;">
      <td style="font-family:var(--mono);font-size:11px;color:var(--muted);">${j.no || '-'}</td>
      <td><div class="pname" title="${esc(j.projectName)}">${esc(j.projectName)}</div></td>
      <td>${formatType}</td>
      <td>${j.requestedBy || j.department || '—'}</td>
      <td style="font-family:var(--mono);font-size:12px;">${j.requestDate ? formatDateDisp(j.requestDate) : '—'}</td>
      <td style="font-family:var(--mono);font-size:12px;">${j.expectedDate ? formatDateDisp(j.expectedDate) : '—'}</td>
      <td><span class="status-pill ${PILL_CLASS[j.status]||''}">${slabel(j.status)}</span></td>
      <td>${j.assignee ? `<span style="display:flex;align-items:center;gap:5px;"><span class="avatar">${j.assignee.charAt(0)}</span>${j.assignee}</span>` : '<span style="color:var(--muted)">—</span>'}</td>
     
      <!-- 🚨 เปลี่ยนคอลัมน์ Due Date ให้แสดงค่าจาก displayDue แทน -->
      <td style="font-family:var(--mono);font-size:12px;" class="${oc==='overdue'?'card-due overdue':oc==='due-today'?'card-due due-today':''}">${displayDue ? formatDateDisp(displayDue) : '—'}</td>     

      <td style="font-family:var(--mono);font-size:12px;">${j.deliveredDate ? formatDateDisp(j.deliveredDate) : '—'}</td>
      
      <td style="font-family:var(--mono);font-size:12px;text-align:center;">${workedDaysHTML}</td>
      
      <td class="${mboClass}" style="font-family:var(--mono);font-size:12px;text-align:center;">${mboVal !== '' ? (mboVal>0?'+':'')+mboVal+'d' : '—'}</td>
      <td onclick="event.stopPropagation()" style="white-space:nowrap;">${refLink}${outputLinks}</td>
      <td onclick="event.stopPropagation()">
        ${canEdit() && j.status==='new' ? `<button class="card-btn primary" style="white-space:nowrap;" onclick="openAssign(${j.rowNum})">${lang==='th'?'มอบหมาย':'Assign'}</button>` : ''}
        ${canEdit() && j.status==='Start' ? `<button class="card-btn primary" style="white-space:nowrap;" onclick="updateProgress(${j.rowNum})">${lang==='th'?'คืบหน้า 50%':'Progress 50%'}</button>` : ''}
        ${canEdit() && j.status==='Progress50' ? `<button class="card-btn primary" style="white-space:nowrap;" onclick="updateProgress80(${j.rowNum})">${lang==='th'?'คืบหน้า 80%':'Progress 80%'}</button>` : ''}
        ${canEdit() && j.status==='Progress80' ? `<button class="card-btn primary" style="white-space:nowrap;" onclick="openReview(${j.rowNum})">${lang==='th'?'ส่งตรวจ':'Review'}</button>` : ''}
        ${canEdit() && j.status==='Review' ? `<button class="card-btn primary" style="white-space:nowrap;" onclick="openComplete(${j.rowNum})">${lang==='th'?'เสร็จ':'Done'}</button>` : ''}
      </td>
    </tr>`;
  }




  // ═══════════════════════════════════════════════════════════
  //  DRAG & DROP
  // ═══════════════════════════════════════════════════════════
  function onCardDragStart(e, j) { dragJob = j; setTimeout(() => e.target.classList.add('dragging'), 0); e.dataTransfer.effectAllowed = 'move'; }

  function onCardDragEnd(e) { const card = e.currentTarget; if (card && card.classList) card.classList.remove('dragging'); dragJob = null; document.querySelectorAll('.kanban-cards').forEach(c => c.classList.remove('drag-over')); }

  function onColDragOver(e, status) {
    e.preventDefault();
    document.querySelectorAll('.kanban-cards').forEach(c => c.classList.remove('drag-over'));
    const col = document.getElementById('col-' + status.replace(/\s+/g,'_').replace(/[^a-zA-Z0-9_]/g,''));
    if (col) col.classList.add('drag-over');
  }

  function onColDragLeave(e) { e.currentTarget.querySelector('.kanban-cards')?.classList.remove('drag-over'); }

  function onColDrop(e, status) {
    e.preventDefault();
    if (!dragJob) return;
    if (!canEdit()) { toast(lang==='th'?'🔒 คุณมีสิทธิ์ดูข้อมูลเท่านั้น':'🔒 View-only access', 'error'); return; }

    // 🛑 กฎเหล็ก: ถ้าการ์ดที่กำลังลาก (dragJob) มีสถานะเป็น Done ให้บล็อกทันที
    if (dragJob.status === 'Done') {
      toast(lang==='th'?'🔒 ไม่อนุญาตให้เปลี่ยนสถานะงานที่ "เสร็จสิ้น" ไปแล้ว':'🔒 Cannot move completed jobs', 'warning');
      document.querySelectorAll('.kanban-cards').forEach(c => c.classList.remove('drag-over'));
      return; 
    }

    document.querySelectorAll('.kanban-cards').forEach(c => c.classList.remove('drag-over'));
    const oldStatus = dragJob.status;
    if (status === oldStatus) return;

    if (status === 'Start') { openAssignWithStatus(dragJob.rowNum, status); return; }
    if (status === 'Progress50') { updateProgressWithStatus(dragJob.rowNum, status); return; }
    if (status === 'Progress80') { updateProgress80WithStatus(dragJob.rowNum, status); return; }
    if (status === 'Review') { openReview(dragJob.rowNum); return; }
    if (status === 'Done') { openComplete(dragJob.rowNum); return; }

    const captured = dragJob;
    serverPost({ action: 'advanceStatus', rowNum: captured.rowNum, status }, () => toast(lang==='th'?'อัปเดตสถานะแล้ว':'Status updated', 'success'));
  }  

  // ═══════════════════════════════════════════════════════════
  //  MODALS
  // ═══════════════════════════════════════════════════════════
  function showModal(html) {
    const bd = document.createElement('div');
    bd.className = 'modal-backdrop';
    bd.innerHTML = `<div class="modal">${html}</div>`;
    //bd.addEventListener('click', e => { if (e.target === bd) closeModal(); });
    document.body.appendChild(bd);
    return bd;
  }

  function closeModal() { document.querySelectorAll('.modal-backdrop').forEach(m => m.remove()); }

  // ── DETAIL MODAL — with reference link + output files ─────
  function detailNextAction(j) {
    var r = j.rowNum;
    var s = j.status;
    if (s === 'new')         return 'openAssign(' + r + ')';
    if (s === 'Start')       return 'updateProgress(' + r + ')';
    if (s === 'Progress50')  return 'updateProgress80(' + r + ')';
    if (s === 'Progress80')  return 'openReview(' + r + ')';
    if (s === 'Review')      return 'openComplete(' + r + ')';
    return 'advanceStatus(' + r + ',\'' + nextStatus(s) + '\')';
  }
  function detailNextLabel(j) {
    if (j.status === 'new')    return lang==='th' ? 'มอบหมายงาน' : 'Assign';
    if (j.status === 'Review') return lang==='th' ? 'ทำเครื่องหมายเสร็จ' : 'Mark Complete';
    return lang==='th' ? 'ขั้นต่อไป →' : 'Next Step →';
  }


function openDetail(rowNum) {
    const j = jobs.find(x => x.rowNum === rowNum);
    if (!j) return;
    
    // 🚀 เปลี่ยนแค่บรรทัดนี้: เรียงลำดับ Due Date ตามกฎใหม่เป๊ะๆ
    const due = j.finalDueDate || j.revisedDueDate || j.estimatedDueDate || j.expectedDate || '';

    const fileLinks = [j.outputLink1,j.outputLink2,j.outputLink3,j.outputLink4,j.outputLink5]
      .filter(Boolean)
      .map(function(url, i) {
        return '<a href="' + url + '" target="_blank" class="file-chip" style="text-decoration:none;">' +
          '<span>📄</span><span>' + (lang==='th' ? 'ไฟล์ '+(i+1) : 'File '+(i+1)) + '</span>' +
          '<span style="font-size:10px;color:var(--muted);">↗</span></a>';
      }).join('');

    const refSection = j.referenceLink
      ? '<div class="modal-section">' +
          '<div class="modal-label">🔗 ' + (lang==='th' ? 'ไฟล์ตัวอย่าง / Reference จากผู้ขอ' : 'Requester Reference File') + '</div>' +
          '<div class="ref-link-box"><span style="font-size:20px;">📎</span>' +
          '<a href="' + esc(j.referenceLink) + '" target="_blank">' +
          (lang==='th' ? 'เปิดไฟล์ตัวอย่าง' : 'Open Reference File') + ' ↗</a></div></div>'
      : '';

    const nextBtn = (canEdit() && j.status !== 'Done' && j.status !== 'Reject')
      ? '<button class="btn-primary" onclick="closeModal();' + detailNextAction(j) + '">' + detailNextLabel(j) + '</button>'
      : '';

    showModal(
      '<div class="modal-title">#' + esc(j.no) + ' — ' + esc(j.projectName) + '</div>' +
      '<div class="status-flow" style="margin-bottom:16px;">' +
        STATUS_FLOW.map(function(s) { return '<div class="sf-step ' + getStepClass(j.status,s) + '">' + slabel(s) + '</div>'; }).join('') +
      '</div>' +
      '<div class="info-grid">' +
        '<div class="info-row"><div class="modal-label">' + (lang==='th'?'สถานะ':'Status') + '</div><span class="status-pill ' + (PILL_CLASS[j.status]||'') + '">' + slabel(j.status) + '</span></div>' +
        '<div class="info-row"><div class="modal-label">Priority</div><div class="modal-value">' + (j.priority||5) + '</div></div>' +
        '<div class="info-row"><div class="modal-label">' + (lang==='th'?'ผู้ขอ':'Requested By') + '</div><div class="modal-value">' + (j.requestedBy||'—') + '</div></div>' +
        '<div class="info-row"><div class="modal-label">Department</div><div class="modal-value">' + (j.department||'—') + '</div></div>' +
        '<div class="info-row"><div class="modal-label">Format</div><div class="modal-value">' + (j.format||'—') + '</div></div>' +
        '<div class="info-row"><div class="modal-label">Type</div><div class="modal-value">' + (j.type||'—') + '</div></div>' +

        '<div class="info-row"><div class="modal-label">Qty (ผู้ขอ)</div><div class="modal-value" style="color:var(--ocean1);">' + (j.qtyRequired||'—') + ' ชิ้น</div></div>' +
        '<div class="info-row"><div class="modal-label">Qty (ส่งมอบ)</div><div class="modal-value" style="color:var(--green); font-weight:bold;">' + (j.qtyCommitted||'—') + ' ชิ้น</div></div>' +

        '<div class="info-row"><div class="modal-label">Est. Hours</div><div class="modal-value">' + (j.estimatedWorkhours||'—') + ' hrs</div></div>' +
        '<div class="info-row"><div class="modal-label">' + (lang==='th'?'วันเริ่ม':'Start Date') + '</div><div class="modal-value">' + (j.startedDate||'—') + '</div></div>' +
        '<div class="info-row"><div class="modal-label">' + (lang==='th'?'กำหนดส่ง':'Due Date') + '</div><div class="modal-value" style="color:' + (due&&isOverdue(j)?'var(--red)':'inherit') + '">' + (due?formatDateDisp(due):'—') + '</div></div>' +
        '<div class="info-row"><div class="modal-label">' + (lang==='th'?'ผู้รับผิดชอบ':'Assignee') + '</div><div class="modal-value">' + (j.assignee||'—') + '</div></div>' +
        '<div class="info-row"><div class="modal-label">MBO</div><div class="modal-value ' + (j.mbo>=0?'mbo-pos':j.mbo<0?'mbo-neg':'') + '">' + (j.mbo!==''&&j.mbo!==undefined?(j.mbo>=0?'+':'')+j.mbo+'d':'—') + '</div></div>' +
        ((j.status === 'Review' || j.status === 'Done') ? '<div class="info-row"><div class="modal-label">' + (lang==='th'?'วันที่ส่งมอบ':'Deliver Date') + '</div><div class="modal-value" style="color:var(--green);">' + (j.deliveredDate?formatDateDisp(j.deliveredDate):'—') + '</div></div>' : '') +
        (j.status === 'Done' ? '<div class="info-row"><div class="modal-label">' + (lang==='th'?'วันที่เสร็จงาน':'Completed Date') + '</div><div class="modal-value" style="color:var(--green);">' + (j.completedDate?formatDateDisp(j.completedDate):'—') + '</div></div>' : '') +
      '</div>' +
      (j.jobDetail ? '<div class="modal-section" style="margin-top:14px;"><div class="modal-label">รายละเอียดงาน</div><div class="modal-value" style="background:var(--bg3);padding:10px;border-radius:var(--r);font-size:12px;line-height:1.7;border:1px solid var(--line);">' + esc(j.jobDetail) + '</div></div>' : '') +
      refSection +
      (j.link ? (function(){
        var raw = j.link;
        var urls = raw.split(/[,\n\r]+/).map(function(u){return u.trim();}).filter(Boolean);
        var chips = urls.map(function(u, i){
          return '<a href="' + esc(u) + '" target="_blank" class="file-chip" style="text-decoration:none;max-width:260px;">' +
                '<span>🌐</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(u) + '</span>' +
                '<span style="font-size:10px;flex-shrink:0;">↗</span></a>';
        }).join('');
        return '<div class="modal-section"><div class="modal-label">🌐 ' +
              (lang==='th' ? 'ลิ้งค์ตัวอย่างจาก Requester' : 'Requester Sample Links') +
              '</div><div class="file-chips" style="margin-top:6px;">' + chips + '</div></div>';
      })() : '') +
      (j.completionNote ? '<div class="modal-section"><div class="modal-label">' + (lang==='th'?'หมายเหตุ':'Note') + '</div><div class="modal-value" style="background:var(--bg3);padding:10px;border-radius:var(--r);font-size:12px;border:1px solid var(--line);">' + esc(j.completionNote) + '</div></div>' : '') +
      (fileLinks ? '<div class="modal-section" style="margin-top:14px;"><div class="modal-label">📁 ' + (lang==='th'?'ไฟล์งาน Output':'Output Files') + '</div><div class="file-chips">' + fileLinks + '</div></div>' : '') +
      
      // ✅ เพิ่มกล่องซ่อนประวัติจำลองรอไว้ใต้กล่องข้อมูลอื่นๆ ของโมดอล
      '<div id="history-box-' + j.no + '" style="margin-top:14px; display:none;"></div>' +

      (function(){
        var editBtn = '';
        if ((j.status === 'Done' || j.status === 'Review') && canEdit()) {
          editBtn = '<button class="btn-primary" style="background:linear-gradient(135deg,#059669,#0891b2);" onclick="closeModal();openEditOutputFiles(' + j.rowNum + ')">📁 ' + (lang==='th' ? 'แก้ไขไฟล์แนบ' : 'Edit Output Files') + '</button>';
        }

        // 📅 Admin-only: correct the deliver date of a Done job (e.g. designer forgot to mark it done on time)
        var editDateBtn = '';
        if (j.status === 'Done' && currentUser.accessRight === 'Admin') {
          editDateBtn = '<button class="btn-primary" style="background:linear-gradient(135deg,#d97706,#b45309);" onclick="closeModal();openEditDeliverDate(' + j.rowNum + ')">📅 ' + (lang==='th' ? 'แก้วันส่งมอบ' : 'Edit Deliver Date') + '</button>';
        }

        var rejectBtn = '';
        var userEmail  = (currentUser.email || USER_EMAIL || '').toLowerCase().trim();
        var reqEmail   = (j.requesterEmail  || '').toLowerCase().trim();
        var canReject  = currentUser.accessRight === 'Admin' || (reqEmail && userEmail && reqEmail === userEmail);
        if (j.status !== 'Done' && j.status !== 'Reject' && canReject) {
          rejectBtn = '<button class="btn-danger-full" onclick="closeModal();openRejectModal(' + j.rowNum + ')">🚫 ' + (lang==='th' ? 'ยกเลิกงาน' : 'Reject') + '</button>';
        }

        // 🕒 สร้างปุ่มประวัติงานสีชมพูพาสเทลสวยๆ (เพิ่ม margin-right: auto;)
        // 1. ประกอบแถวปุ่ม Footer ก่อน
        var historyBtn = '<button class="btn-cancel" style="border-color:var(--pink); color:var(--pink); margin-right: auto;" onclick="toggleJobHistory(\'' + j.no + '\')">🕒 ประวัติงาน</button>';

        var footer = '<div class="modal-footer">' + historyBtn + rejectBtn + editDateBtn + editBtn + nextBtn + '<button class="btn-cancel" onclick="closeModal()">' + (lang==='th'?'ปิด':'Close') + '</button></div>';

        // 2. เอาประวัติงานมาต่อท้าย Footer อีกทีหนึ่ง
        var historyBox = '<div id="history-box-' + j.no + '" style="margin-top:14px; display:none; padding-top:14px; border-top:1px dashed var(--line2);"></div>';

        return footer + historyBox;
      })()

    );
  }

  

  // ── EDIT OUTPUT FILES (for Done jobs) ────────────────────
  function openEditOutputFiles(rowNum) {
    const j = jobs.find(x => x.rowNum === rowNum);
    if (!j) return;
    const existingUrls = [j.outputLink1, j.outputLink2, j.outputLink3, j.outputLink4, j.outputLink5];
    const inputRows = existingUrls.map(function(url, i) {
      return '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">' +
        '<span style="font-size:11px;color:var(--muted);width:16px;font-family:var(--mono);">' + (i+1) + '.</span>' +
        '<input class="modal-input" id="edit-file-url-' + i + '" type="url" value="' + esc(url||'') + '" placeholder="วาง Google Drive link..." style="flex:1;font-size:12px;">' +
        (url ? '<a href="' + url + '" target="_blank" title="เปิดไฟล์" style="font-size:18px;text-decoration:none;flex-shrink:0;">👁</a>' : '') +
      '</div>';
    }).join('');

    showModal(
      '<div class="modal-title">📁 ' + (lang==='th' ? 'แก้ไขไฟล์งาน Output' : 'Edit Output Files') + ' — #' + j.no + '</div>' +
      '<div class="modal-section" style="margin-bottom:14px;">' +
        '<div class="modal-label">' + esc(j.projectName) + '</div>' +
      '</div>' +
      '<div class="modal-section">' +
        '<div class="modal-label">📎 ' + (lang==='th' ? 'ลิ้งค์ไฟล์งาน (สูงสุด 5 ไฟล์)' : 'Output file links (max 5)') +
        ' <span style="font-size:10px;color:var(--muted);margin-left:6px;">(Google Drive → Share → Copy link)</span></div>' +
        inputRows +
      '</div>' +
      '<div class="modal-footer">' +
        '<button class="btn-cancel" onclick="closeModal()">' + (lang==='th' ? 'ยกเลิก' : 'Cancel') + '</button>' +
        '<button class="btn-primary" onclick="confirmEditOutputFiles(' + rowNum + ')">💾 ' + (lang==='th' ? 'บันทึก' : 'Save') + '</button>' +
      '</div>'
    );
  }


  function confirmEditOutputFiles(rowNum) {
    const j = jobs.find(x => x.rowNum === rowNum);
    if (!j) return;
    const files = [0,1,2,3,4].map(function(i) {
      const el = document.getElementById('edit-file-url-' + i);
      if (!el) return null;
      const url = (el.value || '').trim();
      return url || null;
    });
    // optimistic update
    files.forEach(function(url, i) { j['outputLink' + (i+1)] = url || ''; });
    closeModal();
    serverPost({ action: 'updateOutputFiles', rowNum: rowNum,
      outputLink1: files[0]||'', outputLink2: files[1]||'', outputLink3: files[2]||'',
      outputLink4: files[3]||'', outputLink5: files[4]||''
    }, function() {
      toast(lang==='th' ? 'บันทึกไฟล์งานแล้ว ✅' : 'Output files saved ✅', 'success');
    });
  }


  // ── EDIT DELIVER DATE (Admin only — correct a late/forgotten Done date) ──
  function agreedDueOf(j) {
    return j.finalDueDate || j.revisedDueDate || j.estimatedDueDate || j.expectedDate || '';
  }

  function openEditDeliverDate(rowNum) {
    const j = jobs.find(x => x.rowNum === rowNum);
    if (!j) return;
    const cur = j.deliveredDate || j.completedDate || todayStr();
    const agreedDue = agreedDueOf(j);
    showModal(
      '<div class="modal-title">📅 ' + (lang==='th' ? 'แก้ไขวันที่ส่งมอบ' : 'Edit Deliver Date') + ' — #' + esc(j.no) + '</div>' +
      '<div class="modal-section"><div class="modal-label">' + (lang==='th'?'ชื่องาน':'Project') + '</div><div class="modal-value">' + esc(j.projectName) + '</div></div>' +
      '<div class="modal-section"><div class="modal-label">' + (lang==='th'?'กำหนดส่ง (Agreed Due)':'Agreed Due') + '</div><div class="modal-value">' + (agreedDue ? formatDateDisp(agreedDue) : '—') + '</div></div>' +
      '<div class="modal-section">' +
        '<div class="modal-label">' + (lang==='th'?'วันที่ส่งมอบจริง (แก้ไขได้)':'Actual Deliver Date') + '</div>' +
        '<input type="date" class="modal-input" id="edit-deliver-date" value="' + cur + '" oninput="previewDeliverMbo(' + rowNum + ')" style="font-family:var(--mono);font-weight:bold;font-size:14px;">' +
      '</div>' +
      '<div class="due-preview" id="deliver-mbo-preview"></div>' +
      '<div style="font-size:11px;color:var(--muted);margin-top:8px;line-height:1.6;">' +
        (lang==='th' ? 'ℹ️ ใช้กรณีน้องลืมกดส่งงานตรงเวลา — ระบบจะอัปเดตวัน Delivered + Completed และคำนวณ MBO ใหม่ให้อัตโนมัติ' : 'ℹ️ Updates Delivered + Completed date and recomputes MBO.') +
      '</div>' +
      '<div class="modal-footer">' +
        '<button class="btn-cancel" onclick="closeModal()">' + (lang==='th'?'ยกเลิก':'Cancel') + '</button>' +
        '<button class="btn-primary" onclick="confirmEditDeliverDate(' + rowNum + ')">💾 ' + (lang==='th'?'บันทึก':'Save') + '</button>' +
      '</div>'
    );
    previewDeliverMbo(rowNum);
  }

  function previewDeliverMbo(rowNum) {
    const j = jobs.find(x => x.rowNum === rowNum);
    const el = document.getElementById('edit-deliver-date');
    const box = document.getElementById('deliver-mbo-preview');
    if (!j || !el || !box) return;
    const d = el.value;
    const agreedDue = agreedDueOf(j);
    if (!d || !agreedDue) { box.innerHTML = ''; return; }
    const mbo = dayDiff(agreedDue, d);
    const color = mbo >= 0 ? 'var(--green)' : 'var(--red)';
    box.innerHTML = 'MBO: <strong style="color:' + color + ';font-family:var(--mono);">' + (mbo>=0?'+':'') + mbo + 'd</strong> ' +
      '<span style="font-size:11px;color:var(--muted);">' + (lang==='th'?'(+ = ก่อนกำหนด, − = เกินกำหนด)':'(+ early, − late)') + '</span>';
  }

  function confirmEditDeliverDate(rowNum) {
    const el = document.getElementById('edit-deliver-date');
    const d = el ? el.value : '';
    if (!d) { toast(lang==='th'?'กรุณาเลือกวันที่':'Please pick a date', 'error'); return; }
    const j = jobs.find(x => x.rowNum === rowNum);
    closeModal();
    // optimistic update
    if (j) {
      j.deliveredDate = d;
      j.completedDate = d;
      const agreedDue = agreedDueOf(j);
      if (agreedDue) j.mbo = dayDiff(agreedDue, d);
    }
    serverPost({ action: 'updateDeliverDate', rowNum: rowNum, deliveredDate: d }, function() {
      toast(lang==='th' ? 'อัปเดตวันที่ส่งมอบแล้ว ✅' : 'Deliver date updated ✅', 'success');
      loadData();
    });
  }


  // ── STAGE MODALS (Assign / Progress 50 / Progress 80) ──────
  //  One shared form. The three stages differ only in the title,
  //  the server action, and which due-date column the value maps to.
  const STAGE_CFG = {
    Start:      { action: 'assignJob',   dueField: 'revisedDueDate',
                  titleTH: 'มอบหมายงาน',         titleEN: 'Assign Job',
                  okTH: 'มอบหมายงานสำเร็จ',       okEN: 'Job assigned!' },
    Progress50: { action: 'jobUpdate',   dueField: 'finalDueDate',
                  titleTH: 'แจ้งงานคืบหน้า ±50%', titleEN: 'Update Progress 50%',
                  okTH: 'อัปเดตแล้ว',            okEN: 'Updated!' },
    Progress80: { action: 'jobUpdate80', dueField: 'finalDueDate',
                  titleTH: 'แจ้งงานคืบหน้า ±80%', titleEN: 'Update Progress 80%',
                  okTH: 'อัปเดตแล้ว',            okEN: 'Updated!' },
  };

  function openStageModal(rowNum, targetStatus) {
    const j = jobs.find(x => x.rowNum === rowNum); if (!j) return;
    const cfg = STAGE_CFG[targetStatus] || STAGE_CFG.Start;
    const hrs = j.estimatedWorkhours || 8;

    // Show the agreed due date by priority: Final > Revised > Estimated > Expected.
    let due = j.finalDueDate || j.revisedDueDate || j.estimatedDueDate || j.expectedDate;
    if (!due) due = calcDueDate(todayStr(), hrs, settings.holidays, null);

    const designerOpts = settings.designers.map(d => `<option value="${d}" ${d===settings.userName?'selected':''}>${d}</option>`).join('');
    const existingRemark = j.completionNote || '';
    const title = lang === 'th' ? cfg.titleTH : cfg.titleEN;

    showModal(`
      <div class="modal-title">🎨 ${title}</div>
      <div class="modal-section"><div class="modal-label">${lang==='th'?'ชื่องาน':'Project'}</div><div class="modal-value">${esc(j.projectName)}</div></div>
      <div class="modal-section">
        <div class="modal-label">${lang==='th'?'มอบหมายให้':'Assign to'}</div>
        <select class="modal-input" id="assign-designer">${designerOpts}</select>
      </div>
      <div class="modal-section">
        <div class="modal-label">${lang==='th'?'ชั่วโมงทำงาน':'Est. Hours'}</div>
        <input type="number" class="modal-input" id="assign-hrs" value="${hrs}" min="1" max="200" oninput="updateDuePreview(${rowNum})">
      </div>
      <div class="modal-section" style="margin-top:14px; background:var(--bg3); padding:12px; border-radius:var(--r); border:1px solid var(--line);">
        <div class="modal-label" style="display:flex; justify-content:space-between;">
          <span style="color:var(--ocean1);">📅 ${lang==='th'?'วันที่กำหนดส่ง (Agreed Due Date)':'Due Date'}</span>
          <span style="font-size:10px; color:var(--muted); font-weight:normal;">(ระบบคำนวณให้ แก้ไขได้)</span>
        </div>
        <input type="date" class="modal-input" id="assign-due-date" value="${due}" style="font-family:var(--mono); font-weight:bold; font-size:14px; color:var(--ocean1);">
      </div>
      <div class="modal-section" style="margin-top:14px;">
        <div class="modal-label">${lang==='th'?'หมายเหตุ (Completion Note)':'Remarks'}</div>
        <textarea class="modal-input" id="assign-remark" rows="2" placeholder="${lang==='th'?'พิมพ์หมายเหตุเพิ่มเติมที่นี่...':'Add remarks...'}">${esc(existingRemark)}</textarea>
      </div>
      <div class="modal-footer">
        <button class="btn-cancel" onclick="closeModal()">${lang==='th'?'ยกเลิก':'Cancel'}</button>
        <button class="btn-primary" onclick="submitStage(${rowNum},'${targetStatus}')">${lang==='th'?'✓ ยืนยัน':'✓ Confirm'}</button>
      </div>`);
  }

  function submitStage(rowNum, targetStatus) {
    const cfg = STAGE_CFG[targetStatus] || STAGE_CFG.Start;
    const designer     = document.getElementById('assign-designer').value;
    const hrs          = Number(document.getElementById('assign-hrs').value) || 8;
    const customDue    = document.getElementById('assign-due-date').value;
    const customRemark = document.getElementById('assign-remark').value;

    closeModal();
    const payload = {
      action: cfg.action,
      rowNum,
      assignee: designer,
      estimatedWorkhours: hrs,
      status: targetStatus,
      completionNote: customRemark,
    };
    payload[cfg.dueField] = customDue;

    serverPost(payload, () => {
      toast(lang === 'th' ? cfg.okTH : cfg.okEN, 'success');
      loadData(); // refresh silently in the background
    });
  }

  // Public entry points (kept for existing callers and drag-and-drop).
  function openAssign(rowNum)                        { openStageModal(rowNum, 'Start'); }
  function openAssignWithStatus(rowNum, status)      { openStageModal(rowNum, status); }
  function updateProgress(rowNum)                    { openStageModal(rowNum, 'Progress50'); }
  function updateProgressWithStatus(rowNum, status)  { openStageModal(rowNum, status); }
  function updateProgress80(rowNum)                  { openStageModal(rowNum, 'Progress80'); }
  function updateProgress80WithStatus(rowNum, status){ openStageModal(rowNum, status); }

  function updateDuePreview(rowNum) {
    const hrs = Number(document.getElementById('assign-hrs').value) || 8;
    const currentJob = jobs.find(j => j.rowNum === rowNum);
    const expDate = currentJob ? currentJob.expectedDate : null;
    const due = calcDueDate(todayStr(), hrs, settings.holidays, expDate);
    const dueInput = document.getElementById('assign-due-date');
    if (dueInput) dueInput.value = due;
  }
  

  // ── COMPLETE MODAL ─────────────────────────────────────────
  function openComplete(rowNum) {
    const j = jobs.find(x=>x.rowNum===rowNum); if (!j) return;
    const due = j.estimatedDueDate||j.finalDueDate||j.expectedDate||'';
    const mbo = due ? dayDiff(due, todayStr()) : null;
    const mboColor = mbo===null?'var(--muted)':mbo>=0?'var(--green)':'var(--red)';
    showModal(`
      <div class="modal-title">✅ ${lang==='th'?'ยืนยันงานเสร็จแล้ว':'Mark as Complete'}</div>
      <div class="modal-section"><div class="modal-label">Project</div><div class="modal-value">${esc(j.projectName)}</div></div>
      ${due?`<div class="due-preview">MBO: <strong style="color:${mboColor};font-family:var(--mono);">${mbo!==null?(mbo>=0?'+':'')+mbo+'d':'—'}</strong><span style="font-size:11px;color:var(--muted);">${lang==='th'?'(+ = ก่อนกำหนด, - = เกินกำหนด)':'(+ = early, - = late)'}</span></div>`:''}
      <div class="modal-section" style="margin-top:12px;">
        <div class="modal-label">${lang==='th'?'หมายเหตุ':'Note'}</div>
        <textarea class="modal-input" id="complete-note" placeholder="${lang==='th'?'หมายเหตุ...':'Notes...'}">${esc(j.completionNote||'')}</textarea>
      </div>
      <div class="modal-footer">
        <button class="btn-cancel" onclick="closeModal()">${lang==='th'?'ยกเลิก':'Cancel'}</button>
        <button class="btn-primary" onclick="confirmComplete(${rowNum})">✅ ${lang==='th'?'ยืนยัน':'Confirm'}</button>
      </div>`);
  }

  function confirmComplete(rowNum) {
    const note = document.getElementById('complete-note').value;
    closeModal();
    serverPost({ action:'completeJob', rowNum, completionNote:note }, () => toast(lang==='th'?'งานเสร็จแล้ว 🎉':'Job completed! 🎉', 'success'));
  }

  function advanceStatus(rowNum, status) {
    serverPost({ action:'advanceStatus', rowNum, status }, () => toast(lang==='th'?'อัปเดตสถานะแล้ว':'Status updated', 'success'));
  }



  function openRejectModal(rowNum) {
    const j = jobs.find(x => x.rowNum === rowNum);
    if (!j) return;
    showModal(
      '<div class="modal-title">🚫 ' + (lang==='th' ? 'ยกเลิกงาน' : 'Reject Job') + ' — #' + esc(j.no) + '</div>' +
      '<div class="modal-section"><div class="modal-label">' + (lang==='th' ? 'ชื่องาน' : 'Project') + '</div><div class="modal-value">' + esc(j.projectName) + '</div></div>' +
      '<div class="modal-section">' +
        '<div class="modal-label">' + (lang==='th' ? 'เหตุผลการยกเลิก' : 'Reason for rejection') + '</div>' +
        '<textarea class="modal-input" id="reject-reason" rows="3" placeholder="' + (lang==='th' ? 'ระบุเหตุผล...' : 'Enter reason...') + '"></textarea>' +
      '</div>' +
      '<div class="modal-footer">' +
        '<button class="btn-cancel" onclick="closeModal()">' + (lang==='th' ? 'ยกเลิก' : 'Cancel') + '</button>' +
        '<button class="btn-danger-full" onclick="confirmReject(' + rowNum + ')">🚫 ' + (lang==='th' ? 'ยืนยันยกเลิกงาน' : 'Confirm Reject') + '</button>' +
      '</div>'
    );
  }

  function confirmReject(rowNum) {
    const reason = document.getElementById('reject-reason').value.trim();
    closeModal();
    serverPost({ action: 'advanceStatus', rowNum, status: 'Reject', completionNote: reason }, function() {
      toast(lang==='th' ? 'ยกเลิกงานแล้ว' : 'Job rejected', 'error');
    });
  }


  // ═══════════════════════════════════════════════════════════
  //  ALERTS
  // ═══════════════════════════════════════════════════════════
  function checkAlerts() {
    const today = todayStr();
    const dueTodayJobs = jobs.filter(j => (j.estimatedDueDate||j.finalDueDate||j.expectedDate||'') === today && j.status !== 'Done' && j.status !== 'Reject');
    const banner = document.getElementById('alert-banner');
    if (dueTodayJobs.length > 0) {
      document.getElementById('alert-text').textContent = (lang==='th'?'⚠ มีงานกำหนดส่งวันนี้ ':'⚠ Jobs due today: ') + dueTodayJobs.map(j=>`#${j.no} ${j.projectName.substring(0,20)}`).join(', ');
      banner.classList.add('show');
    } else {
      banner.classList.remove('show');
    }
  }

  // ═══════════════════════════════════════════════════════════
  //  DUE DATE CALCULATION
  // ═══════════════════════════════════════════════════════════
  // =========================================================================
  // 🗓️ ฟังก์ชันคำนวณวันส่งงาน (อัปเกรดใหม่รองรับ Expected Date)
  // =========================================================================
  function calcDueDate(startDateStr, workhours, holidaysArray, expectedDateRaw) {
    if (!startDateStr || workhours <= 0) return startDateStr;
    
    let d = new Date(startDateStr);
    if (isNaN(d.getTime())) d = new Date();
    d.setHours(0,0,0,0);

    let days = Math.ceil(workhours / 8) + 1; // +1 เผื่อคิวเสมอ
    let safety = 0;
    
    // 1. คำนวณวันส่งตามมาตรฐาน (ข้ามวันหยุด เสาร์-อาทิตย์)
    while (days > 0 && safety < 365) {
      d.setDate(d.getDate() + 1);
      safety++;
      let dow = d.getDay();
      // แปลงวันที่กำลังเช็กเป็น string "YYYY-MM-DD" เพื่อเทียบกับ Array วันหยุด
      let offsetDate = new Date(d.getTime() - (d.getTimezoneOffset() * 60000));
      let ds = offsetDate.toISOString().split('T')[0]; 
      
      if (dow !== 0 && dow !== 6 && !(holidaysArray && holidaysArray.includes(ds))) {
        days--;
      }
    }

    // 🚀 2. ลอจิกใหม่: นำ Expected Date มาเทียบ ถ้าลูกค้าระบุเวลาไว้ให้ยาวกว่า ให้ขยับวันพรีวิวตามลูกค้าระบุเลย
    if (expectedDateRaw) {
      let expDate = new Date(expectedDateRaw);
      expDate.setHours(0,0,0,0);
      if (!isNaN(expDate.getTime()) && expDate > d) {
        // ถ้า Expected ไกลกว่า ให้ใช้วัน Expected
        let offsetExp = new Date(expDate.getTime() - (expDate.getTimezoneOffset() * 60000));
        return offsetExp.toISOString().split('T')[0]; 
      }
    }

    // ถ้า Expected สั้นกว่าหรือไม่มี ให้ใช้วันที่ระบบคำนวณได้
    let finalOffset = new Date(d.getTime() - (d.getTimezoneOffset() * 60000));
    return finalOffset.toISOString().split('T')[0];
  }  

  // ═══════════════════════════════════════════════════════════
  //  SETTINGS
  // ═══════════════════════════════════════════════════════════
  function toggleSettings() { document.getElementById('settings-panel').classList.toggle('open'); }
  function saveSettings() {
    settings.designers = document.getElementById('designers-input').value.split('\n').map(s=>s.trim()).filter(Boolean);
    settings.holidays = document.getElementById('holidays-input').value.split('\n').map(s=>s.trim()).filter(Boolean);
    settings.role = document.getElementById('user-role').value;
    settings.userName = document.getElementById('user-name').value.trim();
    try { localStorage.setItem('artwork_settings', JSON.stringify(settings)); } catch(e) {}
  }
  function loadLocalSettings() {
    try { const s = JSON.parse(localStorage.getItem('artwork_settings')||'{}'); Object.assign(settings, s); } catch(e) {}
  }
  function populateSettingsUI() {
    document.getElementById('designers-input').value = settings.designers.join('\n');
    document.getElementById('holidays-input').value = settings.holidays.join('\n');
    document.getElementById('user-role').value = settings.role||'manager';
    document.getElementById('user-name').value = settings.userName||'';
  }
  function applySettings() { saveSettings(); toggleSettings(); toast(lang==='th'?'บันทึกการตั้งค่าแล้ว':'Settings saved', 'success'); }

  // ═══════════════════════════════════════════════════════════
  //  VIEW / LANG / UI HELPERS
  // ═══════════════════════════════════════════════════════════
  function setView(v) {
    view = v;
    document.getElementById('kanban-view').style.display = v==='kanban'?'flex':'none';
    document.getElementById('list-view').style.display   = v==='list'?'block':'none';
    document.getElementById('gantt-view').style.display  = v==='gantt'?'block':'none';

    // เพิ่มบรรทัดนี้
    document.getElementById('dashboard-view').style.display = v==='dashboard'?'flex':'none';
    document.getElementById('kpi-view').style.display = v==='kpi'?'flex':'none';

    // เพิ่ม 'dashboard' เข้าไปใน loop นี้
    ['kanban','list','gantt','dashboard','kpi'].forEach(vv => document.getElementById('vbtn-'+vv).classList.toggle('active', vv===v));
    //['kanban','list','gantt'].forEach(vv => document.getElementById('vbtn-'+vv).classList.toggle('active', vv===v));
    renderAll();
  }

  function toggleLang() {
    lang = lang==='th'?'en':'th';
    document.getElementById('lang-toggle').textContent = lang==='th'?'EN':'TH';
    document.getElementById('search').placeholder = lang==='th'?'ค้นหาชื่องาน...':'Search job name...';
    renderAll(); checkAlerts();
  }

  function setApiStatus(s) {
    const el = document.getElementById('api-status');
    el.className = s;
    el.id = 'api-status';
    const labels = {
      connected: {th:'● เชื่อมต่อแล้ว', en:'● Connected'},
      disconnected: {th:'✕ ไม่ได้เชื่อมต่อ', en:'✕ Disconnected'},
      loading: {th:'◌ กำลังโหลด...', en:'◌ Loading...'},
    };
    el.textContent = (labels[s]||labels.disconnected)[lang];
    el.id = 'api-status';
    el.className = s;
  }

  function toast(msg, type='info') {
    const c = document.getElementById('toast-container');
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = msg;
    c.appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }


  // ============================================================
  // 📦 HELPER FUNCTION: เตรียมข้อมูลสำหรับ Export (ลดการเขียนโค้ดซ้ำซ้อน)
  // ============================================================
  function getExportData() {
    const dataToExport = getFiltered().filter(j => j.status !== 'Reject'); 
    
    if (dataToExport.length === 0) return null;
    dataToExport.sort(function(a,b) {
      return (Number(a.no) || 0) - (Number(b.no) || 0);
    });

    const headers = [
      'Job No', 'Project Name', 'Status', 'Priority', 'Requested By',
      'Department', 'Type', 'Format', 'Qty Required', 'Est. Hours',
      'Submitted Date', 'Expected Date',
      'Assignee',
      'Start Date', 'Agreed Due Date', 'Delivered Date', 'Completed Date',
      'Days Early+/Late-'
    ];

    const rows = dataToExport.map(function(j) {
      const agreedDue = j.finalDueDate || j.estimatedDueDate || j.expectedDate || '';
      const diffDays = (j.completedDate && agreedDue) ? dayDiff(agreedDue, j.completedDate) : '—';
      
      return [
        j.no, j.projectName, slabel(j.status), j.priority || 5, j.requestedBy,
        j.department, j.type, j.format, j.qtyRequired, j.estimatedWorkhours,
        j.requestDate || '', j.expectedDate || '', 
        j.assignee || '',
        j.startedDate || '', agreedDue, j.deliveredDate || '', j.completedDate || '', 
        diffDays
      ];
    });

    return [headers].concat(rows); // ส่งกลับเป็น Array ก้อนเดียวที่มีทั้งหัวตารางและข้อมูล
  }


  // ═══════════════════════════════════════════════════════════
  //  EXPORT TO GOOGLE SHEET (เวอร์ชันแก้ปัญหา Popup Blocker + ตรวจสอบ Error)
  // ═══════════════════════════════════════════════════════════
  function exportToSheet() {
    const sheetData = getExportData();
    
    if (!sheetData) {
      toast(lang === 'th' ? '❌ ไม่มีข้อมูลให้ Export' : '❌ No data to export', 'error');
      return;
    }

    const newWindow = window.open('', '_blank');
    if (!newWindow) {
      toast(lang === 'th' ? '❌ เบราว์เซอร์บล็อกป็อปอัป กรุณาอนุญาตให้เปิดป็อปอัป' : '❌ Popup blocked! Please allow popups.', 'error');
      return;
    }
    
    newWindow.document.write(`<div style="font-family:sans-serif; text-align:center; padding-top:100px; color:#555;">
      <h2>⏳ กำลังสร้าง Google Sheet...</h2>
      <p>ระบบกำลังประมวลผลข้อมูล โปรดรอสักครู่ หน้าต่างนี้จะเปลี่ยนไปยังไฟล์ชีตโดยอัตโนมัติ</p>
    </div>`);

    toast(lang === 'th' ? '⏳ กำลังสร้าง Google Sheet...' : '⏳ Creating Google Sheet...', 'info');

    // ส่งข้อมูลไปที่ Server เลย ไม่ต้องมานั่ง Map ข้อมูลใหม่แล้ว
    serverFetch('exportToSheet', { sheetData: sheetData })
      .then(function(result) {
        if (result && result.url) {
          toast(lang === 'th' ? '✅ สร้างไฟล์สำเร็จ!' : '✅ Created successfully!', 'success');
          newWindow.location.href = result.url;
        } else {
          const errMsg = result && result.error ? result.error : 'Unknown error';
          toast((lang === 'th' ? '❌ สร้างไม่สำเร็จ: ' : '❌ Error: ') + errMsg, 'error');
          newWindow.close(); 
        }
      })
      .catch(function(err) {
        toast('Error: ' + err.message, 'error');
        newWindow.close();
      });
  }


  // ═══════════════════════════════════════════════════════════
  //  EXPORT TO CSV FUNCTION (สำหรับหัวหน้างานนำไปประมวลผลต่อ)
  // ═══════════════════════════════════════════════════════════
  function exportToCSV() {
    const sheetData = getExportData();
    
    if (!sheetData) {
      toast(lang === 'th' ? '❌ ไม่มีข้อมูลให้ Export' : '❌ No data to export', 'error');
      return;
    }

    let csvContent = "";
    
    // แปลง Array เป็น CSV String
    sheetData.forEach(function(rowArray) {
      let row = rowArray.map(function(v) { 
        return '"' + String(v || '').replace(/"/g, '""') + '"'; 
      }).join(",");
      csvContent += row + "\n";
    });

    const blob = new Blob(["\uFEFF" + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    
    link.setAttribute("href", url);
    const dateStr = new Date().toISOString().slice(0, 10);
    link.setAttribute("download", "artwork_export_" + dateStr + ".csv");
    
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    toast(lang === 'th' ? 'Export ข้อมูลสำเร็จเรียบร้อย! 📥' : 'Data exported successfully! 📥', 'success');
  }

  function slabel(s) { return STATUS_LABELS[lang][s] || s; }
  function nextStatus(s) { const i = STATUS_FLOW.indexOf(s); return i < STATUS_FLOW.length-1 ? STATUS_FLOW[i+1] : s; }
  
  
  function getOverdueClass(j) {
    // 🚀 อัปเดตกฎ Due Date เพื่อให้การแจ้งเตือนสีกระพริบ (แดง/เหลือง) อิงตาม Priority ใหม่
    const due = j.finalDueDate || j.revisedDueDate || j.estimatedDueDate || j.expectedDate || '';
    
    if (!due || j.status === 'Done' || j.status === 'Reject') return '';
    
    const today = todayStr();
    if (due < today) return 'overdue'; 
    if (due === today) return 'due-today'; 
    return '';
  }

  
  function isOverdue(j) { return getOverdueClass(j) === 'overdue'; }
  function todayStr() { return dateToStr(new Date()); }
  function dateToStr(d) { return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
  function dayDiff(dateA, dateB) { return Math.round((new Date(dateA)-new Date(dateB))/86400000); }
  // ค่ากลาง (Median) — ทนต่อ outlier วันที่เพี้ยน ไม่เหมือนค่าเฉลี่ยที่โดนลากดิ่ง
  function medianOf(arr) {
    if (!arr || arr.length === 0) return 0;
    var s = arr.slice().sort(function(a, b) { return a - b; });
    var mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }
  function formatDateDisp(s) {
    if (!s) return '—';
    try {
      const d = new Date(s+'T00:00:00');
      if (lang==='th') {
        const months = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
        return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()+543}`;
      }
      return d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
    } catch(e) { return s; }
  }
  function esc(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

  // ═══════════════════════════════════════════════════════════
  //  THEME
  // ═══════════════════════════════════════════════════════════
  function setTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    ['dark','grey','light'].forEach(function(k) {
      var btn = document.getElementById('tbtn-' + k);
      if (btn) btn.classList.toggle('active', k === t);
    });
    try { localStorage.setItem('aw_theme', t); } catch(e) {}
  }
  function loadTheme() {
    try {
      var t = localStorage.getItem('aw_theme') || 'dark';
      setTheme(t);
    } catch(e) { setTheme('dark'); }
  }

  // ═══════════════════════════════════════════════════════════
  //  START
  // ═══════════════════════════════════════════════════════════
  loadTheme();
  //init();
  document.addEventListener("DOMContentLoaded", function() {
    authBoot();
  });
  
  // ═══════════════════════════════════════════════════════════
  //  DASHBOARD RENDERER
  // ═══════════════════════════════════════════════════════════
  let dashCharts = {}; // เก็บ object กราฟ

  function renderDashboard(filtered) {
    // 1. อัปเดตตัวเลข Top Cards
    const countTotal = filtered.length;
    const countNew = filtered.filter(j => j.status === 'new').length;
    const countProg = filtered.filter(j => ['Start','Progress50','Progress80'].includes(j.status)).length;
    const countRev = filtered.filter(j => j.status === 'Review').length;
    const countDone = filtered.filter(j => j.status === 'Done').length;
    const countRej = filtered.filter(j => j.status === 'Reject').length;

    document.getElementById('d-val-total').textContent = countTotal;
    document.getElementById('d-val-new').textContent = countNew;
    document.getElementById('d-val-prog').textContent = countProg;
    document.getElementById('d-val-review').textContent = countRev;
    document.getElementById('d-val-done').textContent = countDone;
    document.getElementById('d-val-reject').textContent = countRej;

    // วาดกราฟเฉพาะตอนที่กำลังเปิดดูหน้านี้ เพื่อประหยัดทรัพยากรเครื่อง
    if (view !== 'dashboard') return;

    // ลบกราฟเก่าทิ้งก่อนวาดใหม่ (ป้องกันบั๊กเวลากดสลับฟิลเตอร์ไปมา)
    Object.values(dashCharts).forEach(c => c.destroy());
    dashCharts = {};

    // ดึงค่าสีพื้นฐานตาม Theme ปัจจุบัน (Dark/Light)
    const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
    const textColor = isDark ? '#e8eaf0' : '#1a2133';
    const gridColor = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)';
    const themeMode = isDark ? 'dark' : 'light';
    const palette = ['#0ea5e9', '#7c3aed', '#059669', '#d97706', '#dc2626', '#0891b2', '#2563eb', '#ec4899'];

    // ฟังก์ชันช่วยนับจำนวนข้อมูล
    function countBy(data, key) {
      return data.reduce((acc, curr) => {
        const val = curr[key] || 'ไม่ระบุ';
        acc[val] = (acc[val] || 0) + 1;
        return acc;
      }, {});
    }

    // ฟังก์ชันจัดกลุ่มกราฟแท่งซ้อน (Stacked Bar) รองรับการใส่ฟีลด์สำหรับใช้เรียงลำดับ
    function aggStacked(data, xField, seriesField, sortField = null) {
      let xVals = [];
      if (sortField) {
        // 💡 ถ้ามีการระบุฟีลด์สำหรับเรียงลำดับ (เช่น เรียงเดือนตามลำดับเวลาตัวเลข)
        let uniquePairs = [];
        let seen = new Set();
        data.forEach(d => {
          let xVal = d[xField] || (lang === 'th' ? 'ไม่ระบุ' : 'Unknown');
          let sVal = d[sortField] || '9999-99';
          if (!seen.has(xVal)) {
            seen.add(xVal);
            uniquePairs.push({ x: xVal, s: sVal });
          }
        });
        // เรียงลำดับตาม Key ของเวลาแทนตัวอักษร (e.g., "2026-01" มาก่อน "2026-02")
        uniquePairs.sort((a, b) => a.s.localeCompare(b.s));
        xVals = uniquePairs.map(p => p.x);
      } else {
        // ถ้าไม่มี ให้เรียงตามตัวอักษรปกติ (เช่น ชื่อแผนก)
        xVals = [...new Set(data.map(d => d[xField] || (lang === 'th' ? 'ไม่ระบุ' : 'Unknown')))].sort();
      }
      
      let sVals = [...new Set(data.map(d => d[seriesField] || (lang === 'th' ? 'ไม่ระบุ' : 'Unknown')))].sort();
      let series = sVals.map(s => {
        return {
          name: s,
          data: xVals.map(x => data.filter(d => (d[xField]||(lang === 'th' ? 'ไม่ระบุ' : 'Unknown')) === x && (d[seriesField]||(lang === 'th' ? 'ไม่ระบุ' : 'Unknown')) === s).length)
        };
      });
      return { categories: xVals, series: series };
    }


    // สกัดเดือนจาก Request Date พร้อมสร้าง Key สำหรับเรียงตามลำดับเวลา (Chronological Sort Key)
    const filteredWithMonth = filtered.map(j => {
      let m = lang === 'th' ? 'ไม่ระบุ' : 'Unknown';
      let sortKey = '9999-99'; // สำหรับงานที่ไม่มีวันที่ ให้ไปต่อท้ายสุด
      if (j.requestDate && j.requestDate.length >= 7) {
        sortKey = j.requestDate.slice(0, 7); // จะได้ค่าตัวเลข เช่น "2026-01", "2026-02" นำไปเรียงเวลาได้แม่นยำ
        const year = j.requestDate.slice(0, 4);
        const monthNum = parseInt(j.requestDate.slice(5, 7), 10);
        const months = lang === 'th' ? ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'] : ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        m = months[monthNum - 1] + ' ' + year.slice(-2);
      }
      return { ...j, reqMonth: m, monthSortKey: sortKey };
    });


    const commonOptions = {
      chart: { background: 'transparent', foreColor: textColor, toolbar: { show: false }, animations: { speed: 400 } },
      theme: { mode: themeMode, palette: 'palette1' },
      colors: palette,
      dataLabels: { style: { colors: [isDark ? '#fff' : '#000'] } }
    };

    // --- 1. กราฟโดนัท สถานะ ---
    const statusData = countBy(filtered, 'status');
    dashCharts.status = new ApexCharts(document.querySelector("#chart-status"), {
      ...commonOptions, series: Object.values(statusData),
      chart: { type: 'donut', height: 280, background: 'transparent' },
      labels: Object.keys(statusData).map(s => slabel(s)),
      stroke: { colors: [isDark ? '#22262f' : '#ffffff'] }
    });
    dashCharts.status.render();

    // --- 2. กราฟโดนัท Format ---
    const formatData = countBy(filtered, 'format');
    dashCharts.format = new ApexCharts(document.querySelector("#chart-format"), {
      ...commonOptions, series: Object.values(formatData),
      chart: { type: 'donut', height: 280, background: 'transparent' },
      labels: Object.keys(formatData),
      stroke: { colors: [isDark ? '#22262f' : '#ffffff'] }
    });
    dashCharts.format.render();

    // --- 3. กราฟโดนัท Department ---
    const deptData = countBy(filtered, 'department');
    dashCharts.dept = new ApexCharts(document.querySelector("#chart-dept"), {
      ...commonOptions, series: Object.values(deptData),
      chart: { type: 'donut', height: 280, background: 'transparent' },
      labels: Object.keys(deptData),
      stroke: { colors: [isDark ? '#22262f' : '#ffffff'] }
    });
    dashCharts.dept.render();

    // --- 4. กราฟแท่งซ้อน เทรนด์รายเดือน ---
    const monthlyAgg = aggStacked(filteredWithMonth, 'reqMonth', 'type', 'monthSortKey');
    dashCharts.monthly = new ApexCharts(document.querySelector("#chart-monthly"), {
      ...commonOptions, series: monthlyAgg.series,
      chart: { type: 'bar', height: 350, stacked: true, background: 'transparent', toolbar: { show: true } },
      xaxis: { categories: monthlyAgg.categories, labels: { style: { colors: textColor } } },
      yaxis: { labels: { style: { colors: textColor } } },
      grid: { borderColor: gridColor, strokeDashArray: 4 },
      fill: { opacity: 0.9 }
    });
    dashCharts.monthly.render();


    // --- 5. กราฟแท่งซ้อน ปริมาณงานรายแผนก ---
    const deptAgg = aggStacked(filtered, 'department', 'type');
    dashCharts.deptBar = new ApexCharts(document.querySelector("#chart-dept-bar"), {
      ...commonOptions, series: deptAgg.series,
      chart: { type: 'bar', height: 350, stacked: true, background: 'transparent', toolbar: { show: true } },
      xaxis: { categories: deptAgg.categories, labels: { style: { colors: textColor } } },
      yaxis: { labels: { style: { colors: textColor } } },
      grid: { borderColor: gridColor, strokeDashArray: 4 },
      fill: { opacity: 0.9 },
      plotOptions: { bar: { horizontal: false, columnWidth: '40%' } }
    });
    dashCharts.deptBar.render();
  }


  // ============================================================
  // 🧹 FUNCTION: ล้างค่าตัวกรองทั้งหมดกลับเป็นค่าเริ่มต้น (Reset Filters)
  // ============================================================
  function resetFilters() {
    // 1. ล้างช่องค้นหา (Search Box)
    const searchInput = document.getElementById('search');
    if (searchInput) searchInput.value = '';
    
    // 2. รายชื่อ ID ของ Dropdown ฟิลเตอร์ทั้งหมดในระบบ
    const filterIds = ['f-year', 'f-month', 'f-dept', 'f-type', 'f-format', 'f-requester', 'f-assignee'];
    
    // วนลูปตั้งค่า Dropdown ทุกช่องกลับเป็นค่าว่างแรกสุด
    filterIds.forEach(function(id) {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    
    // 3. ล้างค่าการกดฟิลเตอร์กลุ่มด่วนบน Quick Stat Bar (ถ้ามีเลือกไว้)
    activeStatFilter = null;
    ['new','inprogress','review','done','overdue','due-today'].forEach(function(group) {
      const statEl = document.getElementById('stat-' + group);
      if (statEl) statEl.classList.remove('active');
    });
    
    // 4. สั่งประมวลผลวาดการ์ดและแดชบอร์ดใหม่ทั้งหมดทันที
    renderAll();
    
    // 5. พ่นข้อความแจ้งเตือนความสำเร็จสวยๆ ด้านมุมขวา
    toast(lang === 'th' ? '🧹 ล้างตัวกรองทั้งหมดเรียบร้อยแล้ว' : '🧹 All filters cleared', 'info');
  }

  // ═══════════════════════════════════════════════════════════
  //  🎯 KPI PERFORMANCE DASHBOARD RENDERER (ตัดคอลัมน์ REJECT ออก)
  // ═══════════════════════════════════════════════════════════
  let kpiCharts = {}; 

  function renderKPIDashboard(filtered) {
    if (view !== 'kpi') return; 

    Object.values(kpiCharts).forEach(c => c.destroy());
    kpiCharts = {};

    const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
    const textColor = isDark ? '#e8eaf0' : '#1a2133';
    const gridColor = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)';
    const themeMode = isDark ? 'dark' : 'light';

    const designers = [...settings.designers];
    
    const perfData = designers.map(name => {
      const dJobs = filtered.filter(j => j.assignee === name);
      const doneJobs = dJobs.filter(j => j.status === 'Done');
      const activeJobs = dJobs.filter(j => ['Start','Progress50','Progress80','Review'].includes(j.status));
      
      const totalHours = doneJobs.reduce((sum, j) => sum + (Number(j.estimatedWorkhours) || 0), 0);

      // 🚀 คำนวณจำนวนชิ้นงาน (ถ้ามีส่งมอบให้ใช้ส่งมอบ ถ้าไม่มีใช้ตามที่ขอมา)
      const totalQty = doneJobs.reduce((sum, j) => sum + (Number(j.qtyCommitted) || 0), 0);      
      
      const mboValues = doneJobs.map(j => {
        const agreedDue = j.finalDueDate || j.estimatedDueDate || j.expectedDate || '';
        return (j.completedDate && agreedDue) ? dayDiff(agreedDue, j.completedDate) : null;
      }).filter(v => v !== null);

      const avgMBO = mboValues.length > 0 ? medianOf(mboValues).toFixed(1) : 0; // ค่ากลาง (median) ทน outlier
      
      const onTimeCount = mboValues.filter(v => v >= 0).length;
      const onTimeRate = mboValues.length > 0 ? Math.round((onTimeCount / mboValues.length) * 100) : 0;

      const earlyCount = mboValues.filter(v => v > 0).length;
      const earlyRate = mboValues.length > 0 ? Math.round((earlyCount / mboValues.length) * 100) : 0;

      const loadStart = activeJobs.filter(j => j.status === 'Start').length;
      const loadP50 = activeJobs.filter(j => j.status === 'Progress50').length;
      const loadP80 = activeJobs.filter(j => j.status === 'Progress80').length;
      const loadRev = activeJobs.filter(j => j.status === 'Review').length;

      return {
        name, doneCount: doneJobs.length, totalHours, totalQty, avgMBO: Number(avgMBO), onTimeRate, earlyRate,
        activeCount: activeJobs.length,
        load: { loadStart, loadP50, loadP80, loadRev }
      };
    });

    // --- ส่วนคำนวณภาพรวมทีม ---
    const teamDoneJobs = filtered.filter(j => j.status === 'Done');
    const teamMboValues = teamDoneJobs.map(j => {
      const agreedDue = j.finalDueDate || j.estimatedDueDate || j.expectedDate || '';
      return (j.completedDate && agreedDue) ? dayDiff(agreedDue, j.completedDate) : null;
    }).filter(v => v !== null);
    
    // 1. การ์ดใหม่: งานที่ส่งมอบแล้ว (พ่นจำนวนจาก array teamDoneJobs)
    const elDone = document.getElementById('k-val-jobdone');

    // 2. อัตราตรงเวลาภาพรวม (Agreed Due)
    const teamOnTimeRate = teamMboValues.length > 0 ? Math.round((teamMboValues.filter(v => v >= 0).length / teamMboValues.length) * 100) : 0;
    
    // 3. ชั่วโมงสะสมรวม
    const teamTotalHours = teamDoneJobs.reduce((sum, j) => sum + (Number(j.estimatedWorkhours) || 0), 0);
    
    // 🚀 4. อัตราส่งเร็วภาพรวม (MBO > 0)
    const teamEarlyCount = teamMboValues.filter(v => v > 0).length;
    const teamEarlyRate = teamMboValues.length > 0 ? Math.round((teamEarlyCount / teamMboValues.length) * 100) : 0;


    // --- พ่นตัวเลขลงบนการ์ดด้านบน ---
    //document.getElementById('k-val-jobdone').textContent = teamDoneJobs.toLocaleString() + ' งาน';
    if (elDone) elDone.textContent = teamDoneJobs.length.toLocaleString() + ' งาน';
    
    document.getElementById('k-val-hours').textContent = teamTotalHours.toLocaleString() + ' hrs';
    document.getElementById('k-val-ontime').textContent = teamOnTimeRate + '%';
    document.getElementById('k-val-early').textContent = teamEarlyRate + '%'; // พ่นค่า % Early แทน MBO เดิม

    // 3. วาดตาราง Leaderboard (ตัดแถว td ส่วนของ d.rejectCount ออกไป)
    const tbody = document.querySelector('#kpi-table tbody');
    if (tbody) {
      tbody.innerHTML = perfData.map(d => {
        const mboClass = d.avgMBO > 0 ? 'mbo-pos' : d.avgMBO < 0 ? 'mbo-neg' : '';
        const rateClass = d.onTimeRate >= 80 ? 'mbo-pos' : (d.doneCount > 0 && d.onTimeRate < 60) ? 'mbo-neg' : '';
        const earlyClass = d.earlyRate >= 50 ? 'mbo-pos' : ''; 
        const loadPillClass = d.activeCount >= 5 ? 'pill-reject' : d.activeCount > 0 ? 'pill-start' : 'pill-pending';
        
        return `<tr>
          <td><span style="display:flex;align-items:center;gap:6px;"><span class="avatar">${d.name.charAt(0)}</span><strong>${d.name}</strong></span></td>
          <!--td style="font-family:var(--mono);">${d.doneCount} งาน</td-->
          <td style="font-family:var(--mono);">${d.doneCount} งาน<br><span style="font-size:11px; color:#8b5cf6;">📦 ${d.totalQty} ชิ้น</span></td>          
          <td style="font-family:var(--mono); font-weight:500; color:var(--cyan);">${d.totalHours} hrs</td>
          <td class="${mboClass}" style="font-family:var(--mono);">${d.doneCount > 0 ? (d.avgMBO >= 0 ? '+' : '') + d.avgMBO + ' วัน' : '—'}</td>
          <td class="${rateClass}" style="font-family:var(--mono); font-weight:600;">${d.doneCount > 0 ? d.onTimeRate + '%' : '—'}</td>
          <td class="${earlyClass}" style="font-family:var(--mono); font-weight:600; color:var(--ocean1);">${d.doneCount > 0 ? d.earlyRate + '%' : '—'}</td>
          <td style="font-family:var(--mono); text-align:center;"><span class="status-pill ${loadPillClass}">${d.activeCount} งาน</span></td>

          <td style="text-align:right;">
            <button class="card-btn" style="border-color:var(--ocean1); color:var(--ocean1);" onclick="printPerformanceReport('${d.name}')">🖨️ พิมพ์ใบสรุปงาน</button>
          </td>

          </tr>`;
      }).join('');
    }

    // 4. วาดกราฟหลักแบบผสม (Mixed Chart)
    if (document.querySelector("#chart-kpi-main")) {
      kpiCharts.main = new ApexCharts(document.querySelector("#chart-kpi-main"), {
        chart: { height: 320, type: 'line', background: 'transparent', foreColor: textColor, toolbar: { show: false } },
        theme: { mode: themeMode },
        stroke: { width: [0, 4], curve: 'smooth' },
        colors: ['#0ea5e9', '#059669'],
        series: [
          { name: 'จำนวนงานที่เสร็จ (Done Jobs)', type: 'column', data: perfData.map(d => d.doneCount) },
          { name: 'ค่ากลางวันส่งก่อนกำหนด (Median MBO)', type: 'line', data: perfData.map(d => d.avgMBO) }
        ],
        xaxis: { categories: perfData.map(d => d.name) },
        yaxis: [
          { title: { text: 'จำนวนงาน (ปริมาณงาน)' } },
          { opposite: true, title: { text: 'ประสิทธิภาพเวลา MBO (วัน)' } }
        ],
        grid: { borderColor: gridColor, strokeDashArray: 4 }
      });
      kpiCharts.main.render();
    }

    // 5. วาดกราฟแท่งซ้อนแนวนอน
    if (document.querySelector("#chart-kpi-load")) {
      kpiCharts.load = new ApexCharts(document.querySelector("#chart-kpi-load"), {
        chart: { height: 320, type: 'bar', stacked: true, background: 'transparent', foreColor: textColor, toolbar: { show: false } },
        theme: { mode: themeMode },
        plotOptions: { bar: { horizontal: true, barHeight: '40%', borderRadius: 4 } },
        colors: ['#d97706', '#0ea5e9', '#7c3aed', '#ec4899'],
        series: [
          { name: 'เริ่มทำ (Start)', data: perfData.map(d => d.load.loadStart) },
          { name: 'คืบหน้า 50% (P50)', data: perfData.map(d => d.load.loadP50) },
          { name: 'คืบหน้า 80% (P80)', data: perfData.map(d => d.load.loadP80) },
          { name: 'รอตรวจ (Review)', data: perfData.map(d => d.load.loadRev) }
        ],
        xaxis: { categories: perfData.map(d => d.name), labels: { formatter: val => Math.round(val) } },
        grid: { borderColor: gridColor, strokeDashArray: 4 }
      });
      kpiCharts.load.render();
    }
  }


  // ============================================================
  // 🕒 TOGGLE & RENDER JOB HISTORY (AUDIT TRAIL)
  // ============================================================
  function toggleJobHistory(jobNo) {
    const box = document.getElementById('history-box-' + jobNo);
    if (!box) return;
    
    // ถ้าเปิดอยู่แล้วให้กดปิดสลับไปมา
    if (box.style.display === 'block') {
      box.style.display = 'none';
      return;
    }
    
    box.style.display = 'block';
    box.innerHTML = `<div style="color:var(--muted); font-size:12px; padding:10px; text-align:center;">⏳ กำลังดึงประวัติไทม์ไลน์งานจากเซิร์ฟเวอร์...</div>`;
    
    // เรียกใช้ API ข้าม Tier ไปดึงข้อมูล Log สดๆ
    serverFetch('getJobHistory', { jobNo: jobNo })
      .then(function(result) {
        if (result && result.history) {        
          // ✅ 1. ค้นหาข้อมูลตั้งต้นของงานชิ้นนี้จากหน่วยความจำ
          const j = jobs.find(x => String(x.no) === String(jobNo));
          
          // ✅ 2. แทรกลงไปเป็นประวัติบรรทัดแรกสุดเสมอ (จุดเริ่มต้นของไทม์ไลน์)
          if (j) {
            result.history.unshift({
              timestamp: j.requestDate || '-', 
              action: 'ส่งคำของาน (Request Submitted)',
              statusBefore: '-',
              statusAfter: 'new',
              changedBy: j.requestedBy || 'Requester',
              assignee: '',
              note: 'สร้างคำของานใหม่เข้าสู่ระบบ'
            });
          }
          if (result.history.length === 0) {
            box.innerHTML = `<div class="modal-section" style="margin-top:14px;"><div class="modal-label">🕒 ประวัติการแก้ไขงาน</div><div style="color:var(--muted); font-size:12px; background:var(--bg3); padding:12px; border-radius:var(--r); border:1px solid var(--line);">📭 งานชิ้นนี้ยังไม่มีประวัติการบันทึกในระบบภาพรวม</div></div>`;
            return;
          }
          
          // ประกอบร่างรายการไทม์ไลน์เป็น HTML
          let timelineHTML = result.history.map(function(h) {
            let noteHTML = h.note ? `<div class="tl-note">💬 หมายเหตุ: ${esc(h.note)}</div>` : '';
            return `<div class="timeline-item">
              <div class="tl-time">📅 ${h.timestamp} น.</div>
              <div class="tl-action">🎬 ดำเนินการ: <span style="color:var(--accent);">${esc(h.action)}</span> 
                (<span style="color:var(--muted); font-weight:normal;">${slabel(h.statusBefore)}</span> ➡️ <span style="color:var(--green);">${slabel(h.statusAfter)}</span>)
              </div>
              <div class="tl-meta">👤 โดย: <code>${esc(h.changedBy)}</code> ${h.assignee ? `| ผู้รับผิดชอบขณะนั้น: <b>${esc(h.assignee)}</b>` : ''}</div>
              ${noteHTML}
            </div>`;
          }).join('');
          
          box.innerHTML = `<div class="modal-section" style="margin-top:14px;">
            <div class="modal-label">🕒 ประวัติการแก้ไขงาน (Audit Trail)</div>
            <div class="timeline" style="max-height:220px; overflow-y:auto; background:var(--bg3); padding:14px 14px 14px 25px; border-radius:var(--r); border:1px solid var(--line);">
              ${timelineHTML}
            </div>
          </div>`;
          
          // สั่งให้กล่องเลื่อนโฟกัสลงมาให้เห็นชัดๆ ทันทีที่โหลดเสร็จ
          // box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          // เลื่อนหน้าต่าง Modal ลงไปข้างล่างสุดเพื่อให้เห็นประวัติที่เพิ่งโผล่มา
          const modal = box.closest('.modal');
          if (modal) {
            setTimeout(() => {
              modal.scrollTo({ top: modal.scrollHeight, behavior: 'smooth' });
            }, 100);
          }

        } else {
          box.innerHTML = `<div style="color:var(--red); font-size:12px; padding:10px;">❌ เกิดข้อผิดพลาด: ${result.error || 'Unknown error'}</div>`;
        }
      })
      .catch(function(err) {
        box.innerHTML = `<div style="color:var(--red); font-size:12px; padding:10px;">❌ ไม่สามารถเชื่อมต่อระบบได้: ${err.message}</div>`;
      });
  }


  // ============================================================
  // 🖨️ PRINT PERFORMANCE REPORT (อัปเกรด: รองรับ Mac / โชว์เต็มตา)
  // ============================================================
  function printPerformanceReport(designerName) {
    const allAssigned = jobs.filter(function(j) { return j.assignee === designerName && j.status !== 'Reject'; });
    const totalAssigned = allAssigned.length;
    const dJobs = allAssigned.filter(function(j) { return j.status === 'Done'; });
    
    if (totalAssigned === 0) {
      toast(lang==='th' ? 'ไม่มีผลงานให้ปริ้นท์' : 'No jobs to print', 'error');
      return;
    }

    const totalDone = dJobs.length;
    const completionRate = totalAssigned > 0 ? Math.round((totalDone / totalAssigned) * 100) : 0;
    const totalHours = dJobs.reduce(function(sum, j) { return sum + (Number(j.estimatedWorkhours) || 0); }, 0);
    const totalQty = dJobs.reduce(function(sum, j) { return sum + (Number(j.qtyCommitted) || 0); }, 0);
    
    const mboValues = dJobs.map(function(j) {
      const agreedDue = j.finalDueDate || j.estimatedDueDate || j.expectedDate || '';
      return (j.completedDate && agreedDue) ? dayDiff(agreedDue, j.completedDate) : null;
    }).filter(function(v) { return v !== null; });

    const avgMBO = mboValues.length > 0 ? medianOf(mboValues).toFixed(1) : 0; // ค่ากลาง (median) ทน outlier
    const onTimeCount = mboValues.filter(function(v) { return v >= 0; }).length;
    const earlyCount = mboValues.filter(function(v) { return v > 0; }).length;

    // 🧮 KPI เป็น "จำนวนชิ้นงานที่ผลิตได้ (Qty Committed)" — แยก ส่งก่อน / ตรงกำหนด / ล่าช้า (ทั้งชิ้นและงาน)
    var onTimeQty = 0, earlyQty = 0, lateCount = 0, lateQty = 0, onTimeExactCount = 0, onTimeExactQty = 0;
    dJobs.forEach(function(j) {
      var agreedDue = j.finalDueDate || j.estimatedDueDate || j.expectedDate || '';
      if (!j.completedDate || !agreedDue) return;
      var m = dayDiff(agreedDue, j.completedDate);
      var qty = Number(j.qtyCommitted) || 0; // Qty Committed = ผลิตจริง
      if (m >= 0) { onTimeQty += qty; }                          // ตรงเวลา (ก่อน + ตรงเป๊ะ) — ใช้กับช่อง On-Time Rate
      if (m > 0) { earlyQty += qty; }                            // ส่งก่อนกำหนด
      else if (m < 0) { lateCount++; lateQty += qty; }           // ส่งล่าช้า
      else { onTimeExactCount++; onTimeExactQty += qty; }        // ส่งตรงตามกำหนด (เป๊ะวันกำหนด)
    });

    // % แต่ละการ์ด: ส่งก่อน/ตามกำหนด/ล่าช้า เทียบกับชิ้นงานเสร็จ (totalQty); Completed เทียบกับงานที่ขอ = completionRate
    var earlyPct  = totalQty > 0 ? Math.round(earlyQty / totalQty * 100) : 0;
    var onTimePct = totalQty > 0 ? Math.round(onTimeExactQty / totalQty * 100) : 0;
    var latePct   = totalQty > 0 ? Math.round(lateQty / totalQty * 100) : 0;

    // 📊 กล่องบน On-Time Rate / Early Delivery — คิด % เทียบกับ "ชิ้นงานที่ส่งสำเร็จ" (totalQty)
    var onTimeRate = totalQty > 0 ? Math.round(onTimeQty / totalQty * 100) : 0;
    var earlyRate  = totalQty > 0 ? Math.round(earlyQty / totalQty * 100) : 0;

    const currentYear = new Date().getFullYear();
    
    // 🚀 บังคับขนาดหน้าต่างให้ใหญ่พอดีสำหรับอ่านบนหน้าจอ Mac/PC (1024x800)
    const printWin = window.open('', '_blank', 'width=1024,height=800,scrollbars=yes,resizable=yes');
    
    if (!printWin) {
      toast(lang==='th' ? 'เบราว์เซอร์บล็อกหน้าต่าง กรุณาอนุญาต Pop-up' : 'Popup blocked!', 'error');
      return;
    }

    // ── Contribution Matrix: งานเสร็จส่งมอบรายเดือน — เดือนเป็นคอลัมน์ (จำแนกตามวันส่งมอบ) ──
    var monthMap = {}, undatedJobs = 0, undatedQty = 0;
    dJobs.forEach(function(j) {
      var dt = j.deliveredDate || j.completedDate || ''; // จำแนกตามวันส่งมอบ
      var q = Number(j.qtyCommitted) || 0;
      if (!dt || dt.length < 7) { undatedJobs++; undatedQty += q; return; }
      var key = dt.slice(0, 7); // yyyy-MM
      if (!monthMap[key]) monthMap[key] = { jobs: 0, qty: 0 };
      monthMap[key].jobs++;
      monthMap[key].qty += q;
    });
    var thMonths = ['', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    var monthKeys = Object.keys(monthMap).sort();
    var yrs = {}; monthKeys.forEach(function(k) { yrs[k.slice(0, 4)] = 1; });
    var multiYear = Object.keys(yrs).length > 1;
    var maxPct = (monthKeys.reduce(function(mx, k) { return Math.max(mx, monthMap[k].jobs); }, 1) / (totalDone || 1)) * 100;

    var headCells = '', jobCells = '', qtyCells = '', pctCells = '';
    monthKeys.forEach(function(k) {
      var m = monthMap[k];
      var pct = totalDone > 0 ? (m.jobs / totalDone * 100) : 0;
      var lbl = thMonths[parseInt(k.slice(5, 7), 10)] + (multiYear ? ("'" + k.slice(2, 4)) : '');
      var alpha = maxPct > 0 ? (0.06 + (pct / maxPct) * 0.55).toFixed(2) : 0; // heatmap แรเงาตาม contribution
      headCells += '<th>' + lbl + '</th>';
      jobCells  += '<td class="num">' + m.jobs + '</td>';
      qtyCells  += '<td class="num">' + m.qty + '</td>';
      pctCells  += '<td class="num" style="background:rgba(14,165,233,' + alpha + ');-webkit-print-color-adjust:exact;print-color-adjust:exact;">' + pct.toFixed(1) + '%</td>';
    });
    if (undatedJobs > 0) {
      var up = totalDone > 0 ? (undatedJobs / totalDone * 100) : 0;
      headCells += '<th>ไม่ระบุ</th>';
      jobCells  += '<td class="num">' + undatedJobs + '</td>';
      qtyCells  += '<td class="num">' + undatedQty + '</td>';
      pctCells  += '<td class="num">' + up.toFixed(1) + '%</td>';
    }
    var yrTxt = multiYear ? '' : ' (ปี ' + (monthKeys[0] || '').slice(0, 4) + ')';
    var monthlyTableHtml =
      '<h3 style="color:#334155; margin:24px 0 6px; font-size:16px;">📅 Contribution Matrix — งานเสร็จส่งมอบรายเดือน' + yrTxt + '</h3>' +
      '<table class="mtable"><thead><tr><th class="rl">เดือน</th>' + headCells + '<th class="tot">รวม</th></tr></thead><tbody>' +
        '<tr><td class="rl">งานเสร็จ</td>' + jobCells + '<td class="num tot">' + totalDone + '</td></tr>' +
        '<tr><td class="rl">ชิ้นงาน</td>' + qtyCells + '<td class="num tot">' + totalQty + '</td></tr>' +
        '<tr class="pctrow"><td class="rl">สัดส่วน %</td>' + pctCells + '<td class="num tot">100%</td></tr>' +
      '</tbody></table>';

    const htmlContent = '<!DOCTYPE ' + 'html>\n' +
      '<html>\n' +
      '<head>\n' +
        '<meta charset="UTF-8">\n' +
        '<title>ใบสรุปผลงาน - ' + esc(designerName) + '</title>\n' +
        '<style>\n' +
          'body { font-family: "Sarabun", "Segoe UI", sans-serif; color: #333; line-height: 1.6; margin: 0; padding: 0; background: #e2e8f0; }\n' +
          '.a4-container { background: #fff; max-width: 800px; margin: 0 auto; padding: 40px; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1); }\n' +
          
          /* 🚀 แถบเครื่องมือที่ไม่โดนปริ้นท์ติดไปด้วย */
          '.no-print-bar { background: #1e293b; color: #fff; padding: 15px; text-align: center; position: sticky; top: 0; z-index: 100; box-shadow: 0 2px 10px rgba(0,0,0,0.2); }\n' +
          '.no-print-bar button { background: #0ea5e9; color: white; border: none; padding: 8px 24px; border-radius: 6px; font-size: 16px; font-weight: bold; cursor: pointer; margin: 0 10px; transition: 0.2s; }\n' +
          '.no-print-bar button:hover { background: #0284c7; }\n' +
          '.no-print-bar button.btn-close { background: #64748b; }\n' +
          '.no-print-bar button.btn-close:hover { background: #475569; }\n' +

          '.header { text-align: center; margin-bottom: 16px; border-bottom: 2px solid #0ea5e9; padding-bottom: 10px; }\n' +
          '.header h1 { margin: 0; color: #0ea5e9; font-size: 22px; }\n' +
          '.header p { margin: 3px 0 0 0; color: #666; font-size: 14px; }\n' +
          '.profile { display: flex; align-items: center; gap: 14px; margin-bottom: 14px; }\n' +
          '.avatar { width: 44px; height: 44px; background: #0ea5e9; color: white; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 19px; font-weight: bold; }\n' +
          '.name-box h2 { margin: 0; font-size: 19px; }\n' +
          '.name-box p { margin: 0; color: #666; font-size: 13px; }\n' +
          '.grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 14px; }\n' +
          '.stat-box { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; background: #f8fafc; text-align: center; }\n' +
          '.stat-label { font-size: 12px; color: #64748b; margin-bottom: 4px; line-height: 1.3; }\n' +
          '.stat-value { font-size: 22px; font-weight: bold; color: #0f172a; }\n' +
          '.stat-value.good { color: #059669; }\n' +
          '.stat-value.warn { color: #ea580c; }\n' +
          '.signature-section { margin-top: 30px; display: flex; justify-content: space-between; text-align: center; }\n' +
          '.sig-box { width: 250px; }\n' +
          '.sig-line { border-bottom: 1px solid #333; height: 40px; margin-bottom: 10px; }\n' +

          /* 🧊 การ์ด Completed แบบ 3D ยกลอย + กระดาษ 3 ใบไหลออกมาจากใต้การ์ด */
          '.delivery-wrap { position: relative; margin-bottom: 16px; }\n' +
          '.completed-3d { position: relative; z-index: 3; text-align: center; padding: 14px; border-radius: 14px; background: linear-gradient(145deg, #ecfdf5 0%, #d1fae5 100%); border: 1px solid #6ee7b7; box-shadow: 0 2px 0 #a7f3d0, 0 4px 0 #86efac, 0 7px 0 #5ee6a8, 0 10px 0 #34d399, 0 24px 36px -10px rgba(5,150,105,0.5); transform: translateY(-4px); -webkit-print-color-adjust: exact; print-color-adjust: exact; }\n' +
          '.completed-3d .c-title { font-size: 15px; color: #047857; font-weight: 700; }\n' +
          '.completed-3d .c-val { font-size: 28px; font-weight: 800; color: #059669; margin-top: 2px; }\n' +
          '.completed-3d .c-sub { font-size: 14px; color: #475569; }\n' +
          '.paper-row { display: flex; gap: 14px; position: relative; z-index: 1; margin-top: -18px; padding-top: 30px; }\n' +
          '.paper { flex: 1; text-align: center; padding: 12px 10px 10px; border-radius: 9px; background: #fff; box-shadow: 0 8px 16px -6px rgba(15,23,42,0.22), 0 2px 4px rgba(15,23,42,0.08); -webkit-print-color-adjust: exact; print-color-adjust: exact; }\n' +
          '.paper .p-title { font-size: 13px; font-weight: 600; }\n' +
          '.paper .p-val { font-size: 22px; font-weight: 800; margin-top: 3px; }\n' +
          '.paper .p-unit { font-size: 13px; font-weight: normal; color: #666; }\n' +
          '.paper .p-sub { font-size: 13px; color: #475569; }\n' +
          '.paper.early { background: #eff6ff; border: 1px solid #bfdbfe; transform: translateY(8px) rotate(-1.5deg); }\n' +
          '.paper.early .p-title { color: #1d4ed8; } .paper.early .p-val { color: #2563eb; }\n' +
          '.paper.ontime { background: #fefce8; border: 1px solid #fde68a; transform: translateY(13px); z-index: 2; }\n' +
          '.paper.ontime .p-title { color: #a16207; } .paper.ontime .p-val { color: #ca8a04; }\n' +
          '.paper.late { background: #fef2f2; border: 1px solid #fecaca; transform: translateY(8px) rotate(1.5deg); }\n' +
          '.paper.late .p-title { color: #b91c1c; } .paper.late .p-val { color: #dc2626; }\n' +
          '.completed-3d .c-pct { display: inline-block; margin-top: 8px; font-size: 13px; font-weight: 700; color: #047857; background: #a7f3d0; border: 1px solid #6ee7b7; padding: 3px 14px; border-radius: 999px; }\n' +
          '.paper .p-pct { display: inline-block; margin-top: 7px; font-size: 13px; font-weight: 700; padding: 2px 11px; border-radius: 999px; }\n' +
          '.paper.early .p-pct { color: #1d4ed8; background: #dbeafe; }\n' +
          '.paper.ontime .p-pct { color: #a16207; background: #fef3c7; }\n' +
          '.paper.late .p-pct { color: #b91c1c; background: #fee2e2; }\n' +
          /* 📅 Contribution Matrix — เดือนเป็นคอลัมน์ (คอมแพกต์พอดี A4) */
          '.mtable { width: 100%; border-collapse: collapse; margin: 6px 0 10px; font-size: 11px; table-layout: fixed; }\n' +
          '.mtable th, .mtable td { padding: 5px 3px; border: 1px solid #e2e8f0; text-align: right; overflow: hidden; }\n' +
          '.mtable thead th { background: #0ea5e9; color: #fff; font-weight: 600; -webkit-print-color-adjust: exact; print-color-adjust: exact; }\n' +
          '.mtable .rl { width: 92px; text-align: left; background: #f1f5f9; font-weight: 600; color: #334155; white-space: nowrap; -webkit-print-color-adjust: exact; print-color-adjust: exact; }\n' +
          '.mtable .tot { width: 42px; }\n' +
          '.mtable .tot { background: #ecfeff; font-weight: 700; color: #0f172a; -webkit-print-color-adjust: exact; print-color-adjust: exact; }\n' +
          '.mtable .num { color: #334155; }\n' +
          '.mtable .pctrow td { font-weight: 600; }\n' +

          /* 📄 ขอบกระดาษ A4 ทุกด้าน (กันพิมพ์ชิดขอบ) */
          '@page { size: A4; margin: 12mm; }\n' +
          /* 🚀 กฎบังคับเวลาปริ้นท์: ลบเงา/transform + บีบระยะห่างให้พอดี 1 แผ่น */
          '@media print { \n' +
            'body { background: #fff; } \n' +
            '.no-print-bar { display: none !important; } \n' +
            '.a4-container { box-shadow: none; padding: 0 5mm; max-width: 100%; } \n' +
            '.header { margin-bottom: 12px !important; padding-bottom: 8px !important; } \n' +
            '.header h1 { font-size: 20px !important; } \n' +
            '.header p { font-size: 12px !important; } \n' +
            '.profile { margin-bottom: 10px !important; } \n' +
            '.avatar { width: 40px !important; height: 40px !important; font-size: 18px !important; } \n' +
            '.name-box h2 { font-size: 17px !important; } \n' +
            '.grid { margin-bottom: 10px !important; gap: 8px !important; } \n' +
            '.stat-box { -webkit-print-color-adjust: exact; print-color-adjust: exact; background: #f8fafc !important; border: 1px solid #cbd5e1 !important; padding: 7px !important; } \n' +
            '.stat-label { font-size: 11px !important; margin-bottom: 2px !important; line-height: 1.25 !important; } \n' +
            '.stat-value { font-size: 19px !important; } \n' +
            '.delivery-wrap { margin-bottom: 10px !important; } \n' +
            '.completed-3d { box-shadow: none !important; transform: none !important; padding: 9px !important; } \n' +
            '.completed-3d .c-title { font-size: 13px !important; } \n' +
            '.completed-3d .c-val { font-size: 22px !important; } \n' +
            '.completed-3d .c-sub { font-size: 12px !important; } \n' +
            '.completed-3d .c-pct { margin-top: 3px !important; padding: 2px 10px !important; } \n' +
            '.paper-row { margin-top: 6px !important; padding-top: 0 !important; } \n' +
            '.paper { box-shadow: none !important; transform: none !important; padding: 8px 8px 7px !important; } \n' +
            '.paper .p-title { font-size: 11px !important; } \n' +
            '.paper .p-val { font-size: 18px !important; } \n' +
            '.paper .p-sub { font-size: 11px !important; } \n' +
            '.paper .p-pct { margin-top: 3px !important; padding: 1px 9px !important; } \n' +
            '.exec-box { padding: 9px 12px !important; margin-bottom: 6px !important; } \n' +
            '.exec-box h3 { margin: 0 0 4px !important; font-size: 14px !important; } \n' +
            '.exec-box p { font-size: 12px !important; line-height: 1.45 !important; } \n' +
            'h3 { margin: 10px 0 5px !important; font-size: 14px !important; } \n' +
            '.sig-line { height: 26px !important; } \n' +
            '.signature-section { margin-top: 18px !important; } \n' +
          '}\n' +
        '</style>\n' +
      '</head>\n' +
      
      // 🚀 หน่วงเวลาให้โลโก้โหลดเสร็จก่อนค่อยเด้งหน้า Print
      '<body onload="setTimeout(function(){ window.print(); }, 800);">\n' +
        
        '\n' +
        '<div class="no-print-bar">\n' +
          '<span style="margin-right: 20px;">📄 โหมดแสดงตัวอย่าง (Print Preview)</span>\n' +
          '<button onclick="window.print()">🖨️ สั่งพิมพ์ (Print)</button>\n' +
          '<button class="btn-close" onclick="window.close()">❌ ปิด (Close)</button>\n' +
        '</div>\n' +

        '<div class="a4-container">\n' +
          '<div class="header">\n' +
            '<img src="https://i.ibb.co/C3tC37W/Logo-Thanatkorn-and-original-tree-wider.png" alt="Thanatkorn Logo" style="height: 34px; margin-bottom: 4px;">\n' +
            '<h1>ใบสรุปผลงาน (Performance Summary Report)</h1>\n' +
            '<p>เอกสารสรุปผลการปฏิบัติงาน ประจำปี ' + currentYear + '</p>\n' +
          '</div>\n' +
          '<div class="profile">\n' +
            '<div class="avatar">' + esc(designerName.charAt(0)) + '</div>\n' +
            '<div class="name-box">\n' +
              '<h2>' + esc(designerName) + '</h2>\n' +
              '<p>ตำแหน่ง: Graphic Designer</p>\n' +
            '</div>\n' +
          '</div>\n' +
          
          '<div class="grid">\n' +
            '<div class="stat-box">\n' +
              '<div class="stat-label">งานที่รับผิดชอบ<br>(Assigned Jobs)</div>\n' +
              '<div class="stat-value">' + totalAssigned + ' <span style="font-size:14px;font-weight:normal;color:#666;">งาน</span></div>\n' +
            '</div>\n' +
            '<div class="stat-box">\n' +
              '<div class="stat-label">ชิ้นงานที่ส่งสำเร็จ<br>(Completed Jobs)</div>\n' +
              '<div class="stat-value">' + totalDone + ' <span style="font-size:14px;font-weight:normal;color:#666;">งาน</span></div>\n' +
            '</div>\n' +
            '<div class="stat-box">\n' +
              '<div class="stat-label">อัตราความสำเร็จ<br>(Completion Rate)</div>\n' +
              '<div class="stat-value ' + (completionRate >= 90 ? 'good' : '') + '">' + completionRate + '%</div>\n' +
            '</div>\n' +
            '<div class="stat-box">\n' +
              '<div class="stat-label">จำนวนชิ้นงานผลิต<br>(Total Qty)</div>\n' +
              '<div class="stat-value" style="color:#8b5cf6;">' + totalQty + ' <span style="font-size:14px;font-weight:normal;color:#666;">ชิ้น</span></div>\n' +
            '</div>\n' +
            '<div class="stat-box">\n' +
              '<div class="stat-label">ชั่วโมงงานสะสม<br>(Total Hours)</div>\n' +
              '<div class="stat-value" style="color:#0ea5e9;">' + totalHours + ' <span style="font-size:14px;font-weight:normal;color:#666;">ชม.</span></div>\n' +
            '</div>\n' +
            '<div class="stat-box">\n' +
              '<div class="stat-label">อัตราส่งงานตรงเวลา<br>(On-Time Rate)</div>\n' +
              '<div class="stat-value ' + (onTimeRate >= 80 ? 'good' : 'warn') + '">' + onTimeRate + '% <span style="font-size:14px;font-weight:normal;color:#666;">(' + onTimeQty + ' ชิ้น)</span></div>\n' +
            '</div>\n' +
            '<div class="stat-box">\n' +
              '<div class="stat-label">อัตราส่งเร็วกว่ากำหนด<br>(Early Delivery)</div>\n' +
              '<div class="stat-value ' + (earlyRate >= 50 ? 'good' : '') + '">' + earlyRate + '% <span style="font-size:14px;font-weight:normal;color:#666;">(' + earlyQty + ' ชิ้น)</span></div>\n' +
            '</div>\n' +
            '<div class="stat-box">\n' +
              '<div class="stat-label">ประสิทธิภาพเวลา (ค่ากลาง)<br>(Median MBO)</div>\n' +
              '<div class="stat-value ' + (avgMBO >= 0 ? 'good' : 'warn') + '">' + (avgMBO >= 0 ? '+' : '') + avgMBO + ' <span style="font-size:14px;font-weight:normal;color:#666;">วัน</span></div>\n' +
            '</div>\n' +
          '</div>\n' +

          // 🧾 สรุปตามการส่งมอบ — การ์ด Completed 3D ยกลอย + กระดาษ 3 ใบไหลออกจากใต้การ์ด (เน้นชิ้น = Qty Committed)
          '<div class="delivery-wrap">\n' +
            '<div class="completed-3d">\n' +
              '<div class="c-title">✅ ส่งสำเร็จ (Completed)</div>\n' +
              '<div class="c-val">' + totalQty + ' <span style="font-size:15px;font-weight:normal;color:#666;">ชิ้น</span></div>\n' +
              '<div class="c-sub">(' + totalDone + ' งาน)</div>\n' +
              '<div class="c-pct">' + completionRate + '% ของงานที่ขอ</div>\n' +
            '</div>\n' +
            '<div class="paper-row">\n' +
              '<div class="paper early">\n' +
                '<div class="p-title">🚀 ส่งก่อนกำหนด (Early)</div>\n' +
                '<div class="p-val">' + earlyQty + ' <span class="p-unit">ชิ้น</span></div>\n' +
                '<div class="p-sub">(' + earlyCount + ' งาน)</div>\n' +
                '<div class="p-pct">' + earlyPct + '% ของงานเสร็จ</div>\n' +
              '</div>\n' +
              '<div class="paper ontime">\n' +
                '<div class="p-title">✅ ส่งตามกำหนด (On-Time)</div>\n' +
                '<div class="p-val">' + onTimeExactQty + ' <span class="p-unit">ชิ้น</span></div>\n' +
                '<div class="p-sub">(' + onTimeExactCount + ' งาน)</div>\n' +
                '<div class="p-pct">' + onTimePct + '% ของงานเสร็จ</div>\n' +
              '</div>\n' +
              '<div class="paper late">\n' +
                '<div class="p-title">⏰ ส่งล่าช้า (Late)</div>\n' +
                '<div class="p-val">' + lateQty + ' <span class="p-unit">ชิ้น</span></div>\n' +
                '<div class="p-sub">(' + lateCount + ' งาน)</div>\n' +
                '<div class="p-pct">' + latePct + '% ของงานเสร็จ</div>\n' +
              '</div>\n' +
            '</div>\n' +
          '</div>\n' +

          '<div class="exec-box" style="background:#f1f5f9; padding:20px; border-radius:8px; border-left:4px solid #0ea5e9;">\n' +
            '<h3 style="margin-top:0; color:#334155;">💡 สรุปภาพรวม (Executive Summary)</h3>\n' +
            '<p style="margin:0; color:#475569;">\n' +
              'ปี <strong>' + currentYear + '</strong> รับงาน <strong>' + totalAssigned + '</strong> โปรเจกต์ ส่งสำเร็จ <strong>' + totalDone + '</strong> (อัตราสำเร็จ <strong>' + completionRate + '%</strong>) ' +
              'ผลิตรวม <strong>' + totalQty + '</strong> ชิ้น สะสม <strong>' + totalHours + '</strong> ชม. — ' +
              'ส่งตรงเวลา <strong>' + onTimeRate + '%</strong> / เร็วกว่ากำหนด <strong>' + earlyRate + '%</strong> ' +
              '(เร็ว ' + earlyQty + ' ชิ้น, ล่าช้า ' + lateQty + ' ชิ้น) / ค่ากลาง MBO <strong>' + (avgMBO >= 0 ? '+' : '') + avgMBO + '</strong> วัน\n' +
            '</p>\n' +
          '</div>\n' +
          monthlyTableHtml +
          '<div class="signature-section">\n' +
            '<div class="sig-box">\n' +
              '<div class="sig-line"></div>\n' +
              '<div>( ' + esc(designerName) + ' )</div>\n' +
              '<div style="color:#666;font-size:14px;margin-top:4px;">พนักงานผู้รับการประเมิน</div>\n' +
            '</div>\n' +
            '<div class="sig-box">\n' +
              '<div class="sig-line"></div>\n' +
              '<div>( ' + esc(settings.userName || '....................................') + ' )</div>\n' +
              '<div style="color:#666;font-size:14px;margin-top:4px;">หัวหน้างานผู้ประเมิน</div>\n' +
            '</div>\n' +
          '</div>\n' +
        '</div>\n' +
      '</body>\n' +
      '</html>';

    printWin.document.open();
    printWin.document.write(htmlContent);
    printWin.document.close();
  }

