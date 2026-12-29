(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var T = function (k) { return I18N.t(k); };
  var CFG = window.CRM_CONFIG || {};
  /* build number: bump together with the ?v= refs in index.html and the cache name in sw.js */
  var BUILD = '157';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  /* one number, two digits: 01 to 09, then 10, 11 — never 010 */
  function pad2(n) { n = Math.max(0, Math.floor(Number(n) || 0)); return n < 10 ? '0' + n : String(n); }
  var ORDER = ['home', 'tasks', 'attend', 'leaves', 'clients', 'materials', 'inbox', 'chat', 'expenses', 'salary', 'points', 'assets', 'resign', 'me'];
  /* wheel order: Home sits in the middle, next pages go right, previous pages go left */
  var DIALORD = ['inbox', 'salary', 'expenses', 'assets', 'resign', 'me', 'home', 'tasks', 'attend', 'leaves', 'clients', 'materials', 'points'];
  function dset(i) { if (dial && i >= 0) dial.set(i); }
  function DI(oi) { return DIALORD.indexOf(ORDER[oi]); }
  var me = null, profiles = [], D = { chat_messages: [], tasks: [], task_comments: [], attendance: [], notifications: [], decisions: [], task_ack: [], stars: [], broadcasts: [], leaves: [], resignations: [], clients: [], retainers: [], expenses: [], assets: [], client_members: [], attendance_required: [] };
  var cur = 0, dial = null, scope = 'mine', filters = { act: 'all', tasks: 'all', leaves: 'all', clients: 'all', q: '', view: 'board' };
  var isMgr = function () { return me && (me.role === 'admin' || me.role === 'manager'); };
  var nameOf = function (id) { var p = profiles.filter(function (x) { return x.id === id; })[0]; return p ? p.name || p.email : '?'; };

  /* ---------- helpers ---------- */
  function toast(m) { var t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove('on'); }, 2200); }
  /* للموديولات المستقلة (زي الصندوق) عشان تعرض رسالة بنفس شكل التطبيق */
  window.CRM_SAY = function (m) { toast(m); };
  function pill(cls, txt) { return '<span class="pill ' + esc(cls) + '">' + esc(txt) + '</span>'; }
  function daysBetween(a, b) { return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5) + 1; }
  function applyText(root) { [].forEach.call((root || document).querySelectorAll('[data-t]'), function (n) { n.textContent = T(n.getAttribute('data-t')); }); }
  function options(list, prefix, sel) { return list.map(function (v) { return '<option value="' + v + '"' + (v === sel ? ' selected' : '') + '>' + esc(T(prefix + v)) + '</option>'; }).join(''); }
  function mineOrAll(rows, key) { return (isMgr() && scope === 'all') ? rows : rows.filter(function (r) { return r[key || 'user_id'] === me.id; }); }
  function scopeBar() { return isMgr() ? '<div class="chips"><button class="chip' + (scope === 'mine' ? ' on' : '') + '" data-scope="mine">' + T('mine') + '</button><button class="chip' + (scope === 'all' ? ' on' : '') + '" data-scope="all">' + T('team') + '</button></div>' : ''; }
  function chipBar(name, vals, prefix) { return '<div class="chips">' + ['all'].concat(vals).map(function (v) { return '<button class="chip' + (filters[name] === v ? ' on' : '') + '" data-f="' + name + ':' + v + '">' + (v === 'all' ? T('all') : T(prefix + v)) + '</button>'; }).join('') + '</div>'; }


  /* ---------- teams, client members, leave calendar ---------- */
  var TEAMS_LIVE = false, NOTES_LIVE = false, SQL16 = false, SQL17 = false, SQL22 = false, SPEC_LIVE = false, NOTIF_TASK = false;   /* true once the teams table exists; the team list is whatever the admin creates, nothing is pre-made */
  /* admins are not team members and take no points, so they are left out of every team list */
  var teamIds = function (tid) { return profiles.filter(function (p) { return p.team === tid && !p.disabled_at && p.role !== 'admin'; }).map(function (p) { return p.id; }); };
  var teamList = function () { return (D.teams || []).slice().sort(function (x, y) { return String(x.created_at || '').localeCompare(String(y.created_at || '')); }); };
  var teamKnown = function (t) { return !!t && teamList().some(function (x) { return x.id === t; }); };
  var PAL = ['#E11827', '#8A8A92', '#A9A9B0', '#55555C', '#6B6B73', '#7A7A82', '#C4C4CA', '#5C6B7A'];
  var colOf = function (id) { var n = 0; String(id).split('').forEach(function (c) { n = (n * 31 + c.charCodeAt(0)) % 997; }); return PAL[n % PAL.length]; };
  var teamLabel = function (t) { var x = t ? teamList().filter(function (y) { return y.id === t; })[0] : null; return x ? x.name : T('team.none'); };

  /* ---------- v141: work types, the delivery gate, a leader per group ---------- */
  var WORK = { reel: ['Reel', 'ريل'], design: ['Design', 'تصميم'], shoot: ['Shoot', 'تصوير'], other: ['Other', 'حاجة تانية'] };
  function workLabel(w) { var x = WORK[w]; return x ? L(x[0], x[1]) : ''; }
  /* The steps a work type has to pass before its task can close. They live on the task's own
     checklist and carry g: true, so an admin can still add or remove a step on the task itself. */
  var DELIV = {
    reel: [
      ['النسخة النهائية بالمقاس المتفق عليه (9:16 أو 1:1)', 'Final cut in the agreed ratio (9:16 or 1:1)'],
      ['الصوت متظبط، مفيش تكسير ولا قطع', 'Sound levelled, nothing clipping or cut'],
      ['الكابشنز مراجعة كلمة كلمة', 'Captions checked word by word'],
      ['اتفرجت عليه من الأول للآخر قبل الإرسال', 'Watched start to end before sending']
    ],
    design: [
      ['الألوان والخطوط من هوية العميل', 'Colours and fonts from the client brand'],
      ['كل المقاسات اللي المنصات محتاجاها', 'Every size the platforms need'],
      ['مفيش نص مؤقت ولا مكان فاضي', 'No placeholder text, no empty slot'],
      ['التصدير بجودة كاملة (PNG/JPG)', 'Exported at full quality (PNG/JPG)']
    ],
    shoot: [
      ['الشوت ليست اتغطت، مفيش لقطة ناقصة', 'Shot list covered, no missing shot'],
      ['الفوتيج متسجل على الدرايف', 'Footage backed up on the drive'],
      ['الصوت متسجل ومتزامن', 'Audio recorded and synced'],
      ['الملفات مسمّاة واتسلّمت', 'Files named and handed over']
    ],
    other: [
      ['اللينك مفتوح وشغال', 'The link opens and works'],
      ['اللي اتسلّم هو النسخة الأخيرة', 'What was handed over is the final version']
    ]
  };
  window.CRM_DELIV = DELIV;   /* the demo seed in store.js copies the same steps */
  function delivSteps(wt) { return (DELIV[wt] || []).map(function (x) { return { t: L(x[1], x[0]), d: false, g: true }; }); }
  function gateSteps(t) { return ((t && t.checklist) || []).filter(function (x) { return x.g; }); }
  function gateLeft(t) { return gateSteps(t).filter(function (x) { return !x.d; }).length; }
  function delivered(t) { return !!(t && t.delivery_link && t.delivery_note); }
  function closeWhy(t) {
    if (!delivered(t)) return L('The delivery is incomplete: a link and a note are required before this task closes.', 'التسليم ناقص: لازم لينك وملاحظة قبل ما الـ Task تتقفل.');
    var left = gateLeft(t);
    return left ? L('فاضل ' + left + (left === 1 ? ' خطوة' : ' خطوات') + ' من خطوات التسليم.', left + ' delivery step' + (left === 1 ? '' : 's') + ' still open.') : '';
  }
  function teamLeader(tid) { var t = (D.teams || []).filter(function (x) { return x.id === tid; })[0]; return t && t.leader_id ? (profiles.filter(function (p) { return p.id === t.leader_id; })[0] || null) : null; }
  /* ---------- v142: one specialism per person, from a list the admins own ---------- */
  function specList() { return (D.specialisms || []).slice().sort(function (x, y) { return String(x.created_at || '').localeCompare(String(y.created_at || '')); }); }
  function specById(id) { return specList().filter(function (x) { return x.id === id; })[0] || null; }
  function specName(p) { var x = p && p.specialism_id ? specById(p.specialism_id) : null; return x ? x.name : ((p && p.specialism) || ''); }
  function specText(p) { return specName(p) || L('Not set yet', 'لسه متحددش'); }
  function leadsTeam(uid) { return teamList().filter(function (t) { return t.leader_id === uid; })[0] || null; }
  function leadChip(uid) { return leadsTeam(uid) ? '<span class="lchip">' + L('Leader', 'ليدر') + '</span>' : ''; }
  function dPlus(day, n) { var d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); }
  /* the automatic star of the week: the highest points of this week, read on the spot */
  var WSTAR = { at: 0, rows: [] };
  function weekStar() {
    if (!WSTAR.week || WSTAR.week !== weekStart()) return null;   /* v155: rows from another week are not this week's star */
    var live = profiles.filter(function (p) { return p.role !== 'admin' && !p.disabled_at; }).map(function (p) { return p.id; });
    var rows = (WSTAR.rows || []).filter(function (r) { return (Number(r.pts) || 0) + (Number(r.dev_pts) || 0) > 0 && live.indexOf(r.user_id) > -1; });
    rows.sort(function (a, b) { return (Number(b.pts) + Number(b.dev_pts || 0)) - (Number(a.pts) + Number(a.dev_pts || 0)); });
    return rows[0] || null;
  }
  /* execution + development counted double, which is the same number as pts + dev_pts */
  function starScore(r) { return Number((r || {}).pts || 0) + Number((r || {}).dev_pts || 0); }
  function starLoad(force) {
    if (!me || (!force && WSTAR.at && WSTAR.week === weekStart() && Date.now() - WSTAR.at < 240000)) return;
    var wk = weekStart();
    Store.points.week(wk).then(function (rows) {
      WSTAR.rows = rows || []; WSTAR.week = wk; WSTAR.at = Date.now();   /* v155: the cache is only good after a read that worked */
      if (inPanel && !sheetOpen && (ORDER[cur] === 'home' || ORDER[cur] === 'points')) render(0);
    }).catch(function () { WSTAR.rows = []; WSTAR.week = ''; WSTAR.at = 0; });   /* v155: a failed read must not block the next try */
  }
  /* v155: the star has one source. Pinning is the admin's explicit override, so it wins; otherwise the
     automatic star. Both screens read this and nothing else, so they cannot name different people. */
  function starNow() {
    var wk = weekStart(), pin = curStar();
    if (pin) {
      var row = (WSTAR.week === wk ? (WSTAR.rows || []) : []).filter(function (r) { return r.user_id === pin.user_id; })[0];
      return { user_id: pin.user_id, score: row ? starScore(row) : 0, source: 'pinned' };
    }
    var ws = weekStar();
    return ws ? { user_id: ws.user_id, score: starScore(ws), source: 'auto' } : null;
  }
  function starWhy(src) { return src === 'pinned' ? L('pinned', 'مثبّت') : L('automatic', 'تلقائي'); }
  function starEmptyTxt() { return L('No star of the week yet: points start it, and an admin can pin one.', 'لسه مفيش نجم للأسبوع: النقاط بتبدأه، والأدمن يقدر يثبّت واحد.'); }
  /* the same card on the dashboard and on the points screen, including the empty state */
  function starCardHtml() {
    var st = starNow();
    if (!st) return '<div class="starcard"><img src="assets/owl-head.webp" alt=""><div><small>' + T('star.badge') + '</small><div class="m" style="color:var(--ash);margin-top:4px">' + starEmptyTxt() + '</div></div></div>';
    return '<div class="starcard"><img src="assets/owl-head.webp" alt=""><div><small>' + T('star.badge') + ' · ' + starWhy(st.source) + '</small><div class="t" style="font-weight:800;font-size:18px">' + esc(nameOf(st.user_id)) + ' ' + OWLM + '</div>' + (st.score > 0 ? '<small style="color:var(--ash)">' + L(st.score + ' points this week', arPts(st.score) + ' الأسبوع ده') + '</small>' : '') + '</div></div>';
  }
  var clientName = function (id) { var c = D.clients.filter(function (x) { return x.id === id; })[0]; return c ? c.name : ''; };
  /* the client's name on a board note. The v142 layer called this and never defined it either, so
     the card threw before it could paint. Name only: the old version printed a bare initial first. */
  function clientChip(id) { var n = clientName(id); return n ? '<span class="ncl">' + esc(n) + '</span>' : ''; }
  var membersOf = function (cid) { var ids = D.client_members.filter(function (m) { return m.client_id === cid; }).map(function (m) { return m.user_id; }); return profiles.filter(function (p) { return ids.indexOf(p.id) > -1; }); };
  var avatar = function (p) { var n = (p.name || p.email || '?').trim(); return '<span class="av" style="background:' + colOf(p.id) + '" title="' + esc(n) + '">' + esc(n.charAt(0).toUpperCase()) + '</span>'; };
  var calM = null, calDay = null;
  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function leaveCal() {
    var loc = I18N.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', today = ymd(new Date());
    if (!calM) { calM = new Date(); calM.setDate(1); } if (!calDay) calDay = today;
    var vis = D.leaves.filter(function (l) { return l.status === 'approved' || (l.status === 'pending' && (isMgr() || l.user_id === me.id)); });
    var first = new Date(calM.getFullYear(), calM.getMonth(), 1), dim = new Date(calM.getFullYear(), calM.getMonth() + 1, 0).getDate();
    var wk = I18N.lang === 'ar' ? 6 : 1, off = (first.getDay() - wk + 7) % 7;
    var h = '<div class="cal"><div class="calh"><button class="calnav" data-cal="prev" aria-label="prev">' + (document.documentElement.dir === 'rtl' ? '&rsaquo;' : '&lsaquo;') + '</button><b>' + first.toLocaleDateString(loc, { month: 'long', year: 'numeric' }) + '</b><button class="calnav" data-cal="next" aria-label="next">' + (document.documentElement.dir === 'rtl' ? '&lsaquo;' : '&rsaquo;') + '</button></div><div class="calg">';
    for (var i = 0; i < 7; i++) { var dd = new Date(2024, 0, 7 + wk + i); h += '<i class="wd">' + dd.toLocaleDateString(loc, { weekday: 'narrow' }) + '</i>'; }
    for (i = 0; i < off; i++) h += '<span class="cd e"></span>';
    for (var day = 1; day <= dim; day++) {
      var key = calM.getFullYear() + '-' + ('0' + (calM.getMonth() + 1)).slice(-2) + '-' + ('0' + day).slice(-2);
      var who = vis.filter(function (l) { return l.start_date <= key && l.end_date >= key; });
      var dots = who.slice(0, 3).map(function (l) { return '<u style="background:' + colOf(l.user_id) + (l.status === 'pending' ? ';opacity:.4' : '') + '"></u>'; }).join('') + (who.length > 3 ? '<em>+</em>' : '');
      h += '<button class="cd' + (key === today ? ' today' : '') + (key === calDay ? ' sel' : '') + '" data-cal="day:' + key + '"><span>' + day + '</span><div class="dots">' + dots + '</div></button>';
    }
    h += '</div>';
    var offs = vis.filter(function (l) { return l.start_date <= calDay && l.end_date >= calDay; });
    h += '<div class="calday"><small>' + I18N.date(calDay) + '</small>' + (offs.length ? offs.map(function (l) { var p = profiles.filter(function (x) { return x.id === l.user_id; })[0] || { id: l.user_id, name: '?' }; return '<div class="calrow">' + avatar(p) + '<b>' + esc(p.name || p.email) + '</b><span>' + T('lt.' + l.type) + (l.status === 'pending' ? ' · ' + T('cal.pending') : '') + '</span></div>'; }).join('') : '<div class="calnone">' + T('cal.none') + '</div>') + '</div></div>';
    return h;
  }
  function clientTeamSheet(cid) {
    var c = D.clients.filter(function (x) { return x.id === cid; })[0]; if (!c) return;
    var on = membersOf(cid).map(function (p) { return p.id; });
    openSheet('<h2>' + T('cl.manage') + '</h2><p class="sub">' + esc(c.name) + '</p>' + teamList().map(function (x) { return x.id; }).concat(['']).map(function (tm) {
      var ps = profiles.filter(function (p) { return (teamKnown(p.team) ? p.team : '') === tm; }); if (!ps.length) return '';
      return '<h2>' + teamLabel(tm) + '</h2><div class="pick">' + ps.map(function (p) { return '<button class="pk' + (on.indexOf(p.id) > -1 ? ' on' : '') + '" data-cm="' + cid + ':' + p.id + '">' + avatar(p) + '<span>' + esc(p.name || p.email) + '</span></button>'; }).join('') + '</div>';
    }).join('') + '<button class="btn big" data-cmdone="' + cid + '">' + T('save') + '</button>');
  }
  function toggleMember(cid, uid) {
    var ex = D.client_members.filter(function (m) { return m.client_id === cid && m.user_id === uid; })[0];
    return act(function () { return ex ? Store.remove('client_members', ex.id) : Store.insert('client_members', { client_id: cid, user_id: uid }); }).then(function () { clientTeamSheet(cid); });
  }
  function toggleMemberFromProfile(cid, uid) {
    var ex = D.client_members.filter(function (m) { return m.client_id === cid && m.user_id === uid; })[0];
    return act(function () { return ex ? Store.remove('client_members', ex.id) : Store.insert('client_members', { client_id: cid, user_id: uid }); }).then(function () { profileSheet(uid); });
  }

  /* ---------- sheet ---------- */
  var sheetOpen = false;
  function openSheet(html) { $('#sheetin').innerHTML = html; $('#sheet').classList.add('on'); $('#sheetbg').classList.add('on'); sheetOpen = true; $('#sheet').scrollTop = 0; }
  function closeSheet() { matView = null; chatView = null; $('#sheet').classList.remove('on'); $('#sheetbg').classList.remove('on'); sheetOpen = false; }
  $('#sheetbg').addEventListener('click', closeSheet);
  (function () { var sh = $('#sheet'), y0 = 0, dy = 0, on = false;
    sh.addEventListener('touchstart', function (e) { if (sh.scrollTop <= 0) { y0 = e.touches[0].clientY; on = true; dy = 0; } }, { passive: true });
    sh.addEventListener('touchmove', function (e) { if (!on) return; dy = e.touches[0].clientY - y0; if (dy > 0) { sh.style.transition = 'none'; sh.style.transform = 'translateY(' + dy + 'px)'; } }, { passive: true });
    sh.addEventListener('touchend', function () { if (!on) return; on = false; sh.style.transition = ''; sh.style.transform = ''; if (dy > 110) closeSheet(); }); })();

  /* ---------- voice, star, broadcast ---------- */
  var MIC = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  var Voice = (function () {
    var rec = null, chunks = [], t0 = 0, timer = null, stream = null;
    return {
      supported: function () { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder); },
      start: function (tick) { return navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) { stream = s; var mt = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].filter(function (m) { return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m); })[0]; rec = new MediaRecorder(s, mt ? { mimeType: mt, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 }); chunks = []; rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); }; rec.start(); t0 = Date.now(); timer = setInterval(function () { tick(Math.round((Date.now() - t0) / 1000)); }, 250); }); },
      stop: function () { return new Promise(function (res) { clearInterval(timer); rec.onstop = function () { stream.getTracks().forEach(function (t) { t.stop(); }); var fr = new FileReader(), secs = Math.round((Date.now() - t0) / 1000); fr.onload = function () { res({ data: fr.result, secs: secs }); }; fr.readAsDataURL(new Blob(chunks, { type: rec.mimeType || 'audio/webm' })); }; rec.stop(); }); }
    };
  })();
  function fmt(s) { return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function voiceBox(id) { return '<div class="vbox" id="' + id + '"><button type="button" class="btn" data-vb>' + MIC + T('voice.rec') + '</button><span class="vt"></span></div>'; }
  function bindVoice(id, onReady) {
    var box = $('#' + id), btn = box.querySelector('[data-vb]'), vt = box.querySelector('.vt'), on = false;
    if (!Voice.supported()) { btn.disabled = true; vt.textContent = T('voice.none'); return; }
    btn.onclick = async function () {
      if (!on) { try { await Voice.start(function (s) { vt.textContent = fmt(s); if (s >= 45) btn.click(); }); } catch (e) { toast(T('voice.deny')); return; } on = true; btn.className = 'btn rec'; btn.textContent = T('voice.stop'); }
      else { on = false; var r = await Voice.stop(); btn.className = 'btn'; btn.innerHTML = MIC + T('voice.rec'); vt.textContent = T('voice.ok') + ' ' + fmt(r.secs); onReady(r); }
    };
  }
  function weekStart() { var x = new Date(); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() - 6 + 7) % 7)); return x.toISOString().slice(0, 10); }
  function curStar() { return D.stars.filter(function (s) { return s.week_start === weekStart(); })[0]; }
  function allIds() { return profiles.map(function (p) { return p.id; }); }
  function banners() {
    var h = '', bc = D.broadcasts.filter(function (b) { return Date.now() - new Date(b.created_at) < 48 * 36e5; })[0], st = curStar();
    if (bc) h += '<div class="bc' + (bc.urgent ? ' urgent' : '') + '"><span class="stamp bcs">' + (bc.urgent ? T('bc.urgent') : T('bc.h')) + '</span><div class="l">' + T('bc.h') + (bc.urgent ? ' · ' + T('bc.urgent') : '') + '</div><div>' + esc(bc.body) + '</div><small style="color:var(--ash)">' + esc(nameOf(bc.from_user)) + ' · ' + I18N.ago(bc.created_at) + '</small></div>';
    if (bc && bc.alert && isMgr()) { var ak = ackStat(bc); h += '<button class="item" data-ackview="' + bc.id + '" style="margin:0 0 12px"><div class="t">' + L('Alert seen by ', 'التنبيه اتشاف من ') + '<span dir="ltr">' + ak.seen.length + ' / ' + ak.all.length + '</span></div></button>'; }
    h += starCardHtml();
    if (isMgr()) h += '<div class="acts" style="margin:0 0 12px"><button class="btn" data-act="bcast">' + T('bc.new') + '</button></div>';
    if (me.role === 'admin' && D.broadcasts.length) h += '<div class="acts" style="margin:0 0 12px"><button class="btn ghost danger" data-act="clr:broadcasts">' + L('Clear broadcasts', 'مسح النداءات') + '</button></div>';
    return h;
  }


  function ackStat(b) {
    var all = profiles.filter(function (p) { return p.id !== b.from_user && !p.disabled_at; });
    var ids = {}; (D.broadcast_acks || []).forEach(function (a) { if (a.broadcast_id === b.id) ids[a.user_id] = a.created_at; });
    return { all: all, seen: all.filter(function (p) { return ids[p.id]; }), unseen: all.filter(function (p) { return !ids[p.id]; }), at: ids };
  }
  function ackSheet(id) {
    var b = (D.broadcasts || []).filter(function (x) { return x.id === id; })[0]; if (!b) return;
    var k = ackStat(b), others = (D.broadcasts || []).filter(function (x) { return x.alert && x.id !== id; }).sort(function (a, c) { return c.created_at.localeCompare(a.created_at); }).slice(0, 8);
    openSheet('<h2>' + L('Alert seen by', 'مين شاف التنبيه') + '</h2><div class="card"><div class="t">' + esc(b.body) + '</div><small style="color:var(--ash)">' + esc(nameOf(b.from_user)) + ' · ' + I18N.ago(b.created_at) + '</small></div>' +
      '<div class="card"><div class="row"><b>' + L('Seen', 'شافوه') + '</b><span dir="ltr"><b>' + k.seen.length + ' / ' + k.all.length + '</b></span></div><div class="bar"><i style="width:' + (k.all.length ? Math.round(k.seen.length / k.all.length * 100) : 0) + '%"></i></div></div>' +
      '<h2>' + L('Seen', 'شافوه') + ' (' + k.seen.length + ')</h2>' + (k.seen.length ? k.seen.map(function (p) { return '<div class="card row"><b>' + esc(p.name || p.email) + '</b><span style="color:var(--ash)" dir="ltr">' + hm(k.at[p.id]) + '</span></div>'; }).join('') : EMPTY('seen')) +
      '<h2>' + L('Not yet', 'لسه') + ' (' + k.unseen.length + ')</h2>' + (k.unseen.length ? k.unseen.map(function (p) { return '<div class="card row"><b>' + esc(p.name || p.email) + '</b><span style="color:var(--ash)">-</span></div>'; }).join('') : EMPTY('notseen')) +
      (others.length ? '<h2>' + L('Other alerts', 'تنبيهات تانية') + '</h2>' + others.map(function (x) { return '<button class="item" data-ackview="' + x.id + '"><div class="t">' + esc(x.body.slice(0, 60)) + '</div><div class="m"><span>' + I18N.ago(x.created_at) + '</span></div></button>'; }).join('') : ''));
  }
  function alertCheck() {
    if (!me || document.getElementById('alertcard')) return;
    var b = (D.broadcasts || []).filter(function (x) { return x.alert && x.from_user !== me.id && !(D.broadcast_acks || []).some(function (a) { return a.broadcast_id === x.id && a.user_id === me.id; }); }).sort(function (a, c) { return c.created_at.localeCompare(a.created_at); })[0];
    if (!b) return;
    var el = document.createElement('div'); el.id = 'alertcard'; el.setAttribute('role', 'alertdialog');
    el.innerHTML = '<div class="acin"><small>' + L('ALERT', 'تنبيه') + '</small><div class="acb">' + esc(b.body) + '</div><div class="acf">' + esc(nameOf(b.from_user)) + ' · ' + I18N.ago(b.created_at) + '</div><button class="btn big" id="acok">' + L('Got it', 'تمام، شفت') + '</button></div>';
    document.body.appendChild(el);
    document.getElementById('acok').onclick = function () { var bt = this; bt.disabled = true; Store.insert('broadcast_acks', { broadcast_id: b.id, user_id: me.id }).catch(function () {}).then(function () { el.remove(); return load(); }).then(function () { alertCheck(); }).catch(function () {}); };
  }
  function bcastSheet() {
    openSheet('<h2>' + T('bc.h') + '</h2><label class="fld"><textarea id="bcb" placeholder="' + T('bc.ph') + '"></textarea></label><label class="row" style="justify-content:flex-start;margin-bottom:12px"><input type="checkbox" id="bcu" style="width:auto"> ' + T('bc.urgent') + '</label><label class="row" style="justify-content:flex-start;margin-bottom:12px"><input type="checkbox" id="bca" style="width:auto"> ' + L('Alert: full-screen card for everyone', 'تنبيه: كارت بملء الشاشة للكل') + '</label><button class="btn big" id="ok">' + T('send') + '</button>');
    $('#ok').onclick = async function () { var body = f('#bcb').trim(); if (!body) return $('#bcb').focus(); var urg = $('#bcu').checked, alr = $('#bca').checked; var ok = await act(async function () { await Store.insert('broadcasts', { from_user: me.id, body: body, urgent: urg, alert: alr }); await notify(allIds(), 'broadcast', 'home', body.slice(0, 90)); }, 'bc.sent'); if (ok) closeSheet(); };
  }
  function starSheet() {
    var st = curStar();
    openSheet('<h2>' + T('star.pick') + '</h2>' + profiles.filter(function (p) { return p.role !== 'admin'; }).map(function (p) { return '<button class="item" data-pickstar="' + p.id + '"><div class="t">' + esc(p.name || p.email) + (st && st.user_id === p.id ? ' ★' : '') + '</div></button>'; }).join('') + (me.role === 'admin' && D.stars.length ? '<div class="acts" style="margin-top:14px"><button class="btn ghost danger" data-act="clr:stars">' + L('Clear stars history', 'مسح تاريخ النجوم') + '</button></div>' : ''));
  }
  async function pickStar(uid) { var old = curStar(); var ok = await act(async function () { if (old) await Store.remove('stars', old.id); await Store.insert('stars', { user_id: uid, week_start: weekStart(), picked_by: me.id }); await notify([uid], 'star', 'home', ''); }, 'star.set'); if (ok) closeSheet(); }

  /* ---------- notifications, decisions, profile, report ---------- */
  var pendReq = function () { return isAdm() ? (D.account_requests || []).filter(function (r) { return r.status === 'pending'; }).length : 0; };
  function accSheet() {
    var rows = (D.account_requests || []).filter(function (r) { return r.status === 'pending'; }).sort(function (a, b) { return a.created_at.localeCompare(b.created_at); });
    var own = (me.email || '').toLowerCase() === 'yvssin.shdw@gmail.com';
    openSheet('<h2>' + T('acc.h') + '</h2>' + (own ? '' : '<p class="sub">' + T('acc.owner') + '</p>') +
      (rows.length ? rows.map(function (r) {
        var nm = String(r.full_name || '').replace(/\s+/g, ' ').trim();
        return '<div class="item" style="cursor:default"><div class="t">' + esc(nm || r.email) + '</div>' + (nm ? '<div class="m"><span dir="ltr" style="text-align:start">' + esc(r.email) + '</span></div>' : '') + '<div class="m"><span>' + T('role.' + r.requested_role) + '</span><span>' + I18N.ago(r.created_at) + '</span></div>' +
          (own ? '<div class="acts" style="margin-top:10px"><button class="btn" data-acc="' + r.id + ':1">' + T('approve') + '</button><button class="btn ghost danger" data-acc="' + r.id + ':0">' + T('reject') + '</button></div>' : '') + '</div>';
      }).join('') : '<div class="chempty">' + T('acc.none') + '</div>'));
    D.notifications.forEach(function (n) { if (n.kind === 'account_request' && !n.read && n.user_id === me.id) { n.read = true; Store.update('notifications', n.id, { read: true }).catch(function () {}); } });
  }
  var admins = function () { return profiles.filter(function (p) { return p.role === 'admin'; }).map(function (p) { return p.id; }); };
  function notify(ids, kind, ref, subject, taskId) {
    var seen = {}, rows = [];
    (ids || []).forEach(function (x) {
      if (!x || x === me.id || seen[x]) return; seen[x] = 1;
      var row = { user_id: x, kind: kind, ref: ref, subject: subject || '', actor: me.id, read: false };
      if (NOTIF_TASK && taskId) row.task_id = taskId;   /* lets the server check who may hear about a task comment */
      rows.push(row);
    });
    if (!rows.length) return Promise.resolve();
    return Store.noteSave(rows).catch(function () {});
  }
  var unread = function () { return D.notifications.filter(function (n) { return n.user_id === me.id && !n.read; }); };
  var overdueInv = function () { return isMgr() ? D.invoices.filter(function (v) { return v.status !== 'paid' && v.due_date && v.due_date < ymd(new Date()); }) : []; };
  var NSEEN = null;
  function osPing() {
    var un = unread(); if (!NSEEN) { NSEEN = {}; un.forEach(function (n) { NSEEN[n.id] = 1; }); return; }
    un.forEach(function (n) { if (NSEEN[n.id]) return; NSEEN[n.id] = 1; try { if (document.hidden && 'Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) navigator.serviceWorker.ready.then(function (r) { r.showNotification('Shadows', { body: notifText(n), tag: 'n-' + n.id }); }); } catch (e) {} });
  }
  function bell() { osPing(); try { if ($('#menu').classList.contains('on')) buildMenu(); } catch (e) {} var n = unread().length + overdueInv().length, b = $('#belln'); b.hidden = !n; b.textContent = n > 9 ? '9+' : n; $('#burgerdot').hidden = !n; chatFab(); }
  function notifText(n) { if (n.kind === 'task_due') return T('n.task_due') + (n.subject ? ': ' + esc(n.subject) : ''); if (n.kind === 'account_request') return T('n.account_request') + (n.subject ? ': ' + esc(n.subject) : ''); var sub = n.subject; if (n.kind === 'leave_req') sub = T('lt.' + n.subject); else if (n.kind === 'leave_decided' || n.kind === 'resign_decided' || n.kind === 'expense_decided') sub = T('d.' + n.subject); return esc(nameOf(n.actor)) + ' ' + T('n.' + n.kind) + (sub ? ': ' + esc(sub) : ''); }
  function notifCenter() {
    if (!me) return;   /* v143: no session, no drawer */
    var rows = D.notifications.filter(function (n) { return n.user_id === me.id; }).slice(0, 40);
    var ovh = overdueInv().map(function (v) { return '<button class="item unread" data-client="' + v.client_id + '"><div class="t">' + L('Invoice overdue', 'فاتورة متأخرة') + ': ' + esc(v.title) + ' · ' + money(v.amount) + '</div><div class="m"><span>' + esc(clientName(v.client_id)) + '</span><span>' + I18N.date(v.due_date) + '</span></div></button>'; }).join('');
    openSheet('<h2>' + T('bell') + '</h2>' + ovh + (rows.length ? rows.map(function (n) { return '<button class="item' + (n.read ? '' : ' unread') + '" data-nref="' + esc(n.ref || 'home') + '"><div class="t">' + notifText(n) + '</div><div class="m"><span>' + I18N.ago(n.created_at) + '</span></div></button>'; }).join('') + (unread().length ? '<button class="btn ghost" id="nread">' + T('n.markread') + '</button>' : '') : (ovh ? '' : '<div class="empty e-bell"><div>' + L('Nothing yet. Everything that needs you shows up here.', 'مفيش إشعارات لسه. أي حاجة محتاجاك هتظهر هنا.') + '</div></div>')));
    if (me.role === 'admin' && rows.length) $('#sheetin').insertAdjacentHTML('beforeend', '<div class="acts" style="margin-top:14px"><button class="btn ghost danger" data-act="clr:notifications">' + L('Clear my notifications', 'مسح إشعاراتي') + '</button></div>');
    if ($('#nread')) $('#nread').onclick = function () { act(function () { return Promise.all(unread().map(function (n) { return Store.update('notifications', n.id, { read: true }); })); }).then(closeSheet); };
  }
  $('#bell').onclick = function () { closeMenu(); notifCenter(); };
  function acked(t, uid) { return D.task_ack.some(function (x) { return x.task_id === t.id && x.user_id === uid; }); }
  /* v144: one definition of what a person's board holds, and one of what is still open on it.
     The dashboard number and the tasks list both come from these, so they cannot disagree about
     the same task: a team task (assigned_to null, team true) is on every teammate's board. */
  /* v154: "mine" is work that is mine: assigned to me, or belonging to my team.
     Who created the task does not make it mine — an admin creates almost every task. */
  function taskMine(t) {
    if (!t) return false;
    if (t.assigned_to === me.id) return true;
    if (t.team && me.team && t.team === me.team) return true;
    /* an admin owns the board they build: the tasks they created are their own work to watch, and
       without this an admin's own tab opens empty. A manager gets no such rule. */
    if (me.role === 'admin' && t.created_by === me.id) return true;
    return false;
  }
  function taskOpenMine(t) { return !!(t && t.status !== 'done' && taskMine(t)); }
  var OWLM = '<svg class="owlm" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M3 5l5 3 4-2 4 2 5-3-1 8-4 7h-8l-4-7z" fill="#e11827"/><circle cx="9" cy="11" r="2.2" fill="#060608"/><circle cx="15" cy="11" r="2.2" fill="#060608"/></svg>';
  function wave(seed) { var w = document.createElement('div'), s = 0, i, h = ''; w.className = 'wv'; String(seed).split('').forEach(function (c) { s = (s * 31 + c.charCodeAt(0)) % 9973; });
    for (i = 0; i < 32; i++) { s = (s * 131 + 17) % 9973; h += '<i style="height:' + (18 + s % 70) + '%"></i>'; } w.innerHTML = h; return w; }
  function stamp(s) { return s === 'approved' || s === 'rejected' ? '<span class="stamp ' + (s === 'approved' ? 'ok' : 'no') + '">' + T('ls.' + s) + '</span>' : ''; }
  function eyeState() {
    if (!dial || !dial.setLid || !me) return;
    var on = !!myCheckin();
    var soon = D.tasks.some(function (t) { return t.status !== 'done' && (t.assigned_to === me.id || t.team) && t.due_date && t.due_date <= new Date(Date.now() + 864e5).toISOString().slice(0, 10); });
    dial.setLid(!on ? .72 : soon ? .3 : 0);
  }
  function isLate(t) { return t.due_date && t.status !== 'done' && t.due_date < new Date().toISOString().slice(0, 10); }
  function isSoon(t) { var d = new Date().toISOString().slice(0, 10), tm = new Date(Date.now() + 864e5).toISOString().slice(0, 10); return t.due_date && t.status !== 'done' && t.due_date >= d && t.due_date <= tm; }
  function logDecision(kind, row, st, note) {
    return Store.insert('decisions', { kind: kind === 'leaves' ? 'leave' : kind === 'expenses' ? 'expense' : 'resignation', ref_id: row.id, subject_user: row.user_id, decided_by: me.id, decision: st, note: note || '' })
      .then(function () { return notify([row.user_id], kind === 'leaves' ? 'leave_decided' : kind === 'expenses' ? 'expense_decided' : 'resign_decided', kind === 'leaves' ? 'leaves' : kind === 'expenses' ? 'expenses' : 'resign', st); });
  }
  function profileSheet(uid) {
    var p = profiles.filter(function (x) { return x.id === uid; })[0]; if (!p) return;
    var since = new Date(Date.now() - 30 * 864e5).toISOString();
    var att = D.attendance.filter(function (r) { return r.user_id === uid && r.check_in >= since; });
    var days = {}; att.forEach(function (r) { days[r.check_in.slice(0, 10)] = 1; });
    var mine = D.tasks.filter(function (t) { return t.assigned_to === uid; });
    var done = mine.filter(function (t) { return t.status === 'done'; }), open = mine.filter(function (t) { return t.status !== 'done'; }), late = open.filter(isLate);
    var used = D.leaves.filter(function (l) { return l.user_id === uid && l.type === 'annual' && (l.status === 'approved' || l.status === 'pending'); }).reduce(function (s, l) { return s + (l.days || 0); }, 0), tot = CFG.annualLeaveDays || 21;
    var sNow = starNow();
    openSheet('<h2>' + esc(p.name || p.email) + '</h2>' + (sNow && sNow.user_id === uid ? '<div class="starcard"><img src="assets/owl-head.webp" alt=""><div><small>' + T('star.badge') + '</small></div></div>' : '') + '<p class="sub" dir="ltr" style="text-align:start">' + esc(p.email) + ' · ' + T('role.' + p.role) + '</p>' + (leadsTeam(uid) ? '<p style="margin:-8px 0 10px">' + leadChip(uid) + '</p>' : '') +
      (me.role === 'admin' || uid === me.id ? '<label class="fld"><span>' + L('Name', 'الاسم') + '</span><input data-pname="' + uid + '" maxlength="60" value="' + esc(p.name || '') + '" autocomplete="off"></label>' + '<label class="fld"><span>' + L('Job title', 'المسمى الوظيفي') + '</span><input data-pjob="' + uid + '" maxlength="60" value="' + esc(p.job_title || '') + '" autocomplete="off"></label>' : (p.job_title ? '<p class="sub">' + esc(p.job_title) + '</p>' : '')) +
      (me.role === 'admin' && SPEC_LIVE ? '<label class="fld"><span>' + L('Specialism', 'التخصص') + '</span><select data-spec="' + uid + '">' + [''].concat(specList().map(function (x) { return x.id; })).map(function (id) { return '<option value="' + id + '"' + ((p.specialism_id || '') === id ? ' selected' : '') + '>' + (id ? esc((specById(id) || {}).name) : L('Not set yet', 'لسه متحددش')) + '</option>'; }).join('') + '</select></label>' : '<p class="sub">' + L('Specialism', 'التخصص') + ': ' + esc(specText(p)) + '</p>') +
      (p.role === 'admin' ? '' : (isMgr() ? '<label class="fld"><span>' + T('team.of') + '</span><select data-team="' + uid + '">' + [''].concat(teamList().map(function (x) { return x.id; })).map(function (tm) { return '<option value="' + tm + '"' + ((teamKnown(p.team) ? p.team : '') === tm ? ' selected' : '') + '>' + esc(teamLabel(tm)) + '</option>'; }).join('') + '</select></label>' : (teamKnown(p.team) ? '<p class="sub">' + esc(teamLabel(p.team)) + '</p>' : ''))) +
      (me.role === 'admin' && uid !== me.id && p.role !== 'admin' ? '<h2>' + L('Access', 'الصلاحيات') + '</h2><div class="chips">' + ['employee', 'manager'].map(function (r) { return '<button class="' + (p.role === r ? 'on' : '') + '" data-setrole="' + uid + ':' + r + '">' + T('role.' + r) + '</button>'; }).join('') + '</div><p class="m" style="color:var(--mut);margin:8px 0 0">' + L('Employee: own tasks, leaves and expenses. Manager: also approves requests, runs the team and clients. The two admins are fixed and see everything, including salaries and roles.', 'موظف: مهامه وإجازاته ومصروفاته. مدير: كمان بيوافق على الطلبات وبيدير الفريق والعملاء. الأدمن اتنين ثابتين وبيشوفوا كل حاجة، ومعاها المرتبات والصلاحيات.') + '</p>' + (p.disabled_at ? '<p style="margin:10px 0 0">' + pill('urgent', T('dis.on')) + '</p>' : '') + '<div class="acts" style="margin:10px 0 0"><button class="btn' + (p.disabled_at ? '' : ' danger') + '" data-dis="' + uid + ':' + (p.disabled_at ? '0' : '1') + '">' + T(p.disabled_at ? 'en.btn' : 'dis.btn') + '</button></div>' : '') +
      '<h2>' + T('prof.clients') + '</h2>' + workLine(uid, clientsOf(uid).length) + (isMgr() ? '<p class="m pickhint" style="color:var(--mut);margin:0 0 8px">' + L('Tap a client to put this person on it, tap again to take them off.', 'دوس على العميل تحطه عليه، ودوس تاني تشيله.') + '</p><div class="pick">' + D.clients.filter(function (c) { return c.status !== 'closed'; }).map(function (c) { var on = clientsOf(uid).some(function (x) { return x.id === c.id; }); return '<button class="pk' + (on ? ' on' : '') + '" data-cmp="' + c.id + ':' + uid + '"><span>' + esc(c.name) + '</span></button>'; }).join('') + '</div>' : clientsOf(uid).map(function (c) { return pill('active', c.name); }).join('')) +
      '<div class="two3" style="margin-top:14px"><div class="kpi"><b>' + done.length + '</b><span>' + T('prof.done') + '</span></div><div class="kpi"><b>' + open.length + '</b><span>' + T('prof.open2') + '</span></div><div class="kpi red"><b>' + late.length + '</b><span>' + T('prof.late') + '</span></div></div>' +
      '<div class="card"><div class="row"><b>' + T('prof.leave') + '</b><span>' + Math.max(0, tot - used) + ' ' + T('balance.of') + ' ' + tot + '</span></div><div class="bar"><i style="width:' + Math.min(100, used / tot * 100) + '%"></i></div></div>' +
      '<div class="card"><b>' + T('prof.att') + '</b><div class="m" style="margin-top:6px;color:var(--ash)">' + Object.keys(days).length + ' ' + T('prof.days') + '</div></div>' +
      '<h2>' + T('prof.tasks') + '</h2>' + (done.length ? done.slice(0, 5).map(function (t) { return '<div class="item" style="cursor:default"><div class="t">' + esc(t.title) + '</div><div class="m"><span>' + I18N.ago(t.updated_at || t.created_at) + '</span></div></div>'; }).join('') : EMPTY('prof')));
  }
  /* ---------- salary: each person sees only their own; admin enters payroll ---------- */
  var payMonth = ymd(new Date()).slice(0, 7);
  var isAdm = function () { return me && me.role === 'admin'; };
  function monthLabel(k) { var p = k.split('-'); return new Date(+p[0], +p[1] - 1, 1).toLocaleDateString(I18N.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', { month: 'long', year: 'numeric' }); }
  function monthShift(k, n) { var p = k.split('-'), d = new Date(+p[0], +p[1] - 1 + n, 1); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); }
  function netOf(r) { return Number(r.base || 0) + Number(r.additions || 0) - Number(r.deductions || 0); }
  function payRow(uid, k) { return (D.payroll || []).filter(function (r) { return r.user_id === uid && r.month === k; })[0]; }
  function payLines(r) {
    return '<div class="card"><div class="row"><span>' + L('Base salary', 'الأساسي') + '</span><b>' + money(r.base) + '</b></div>' +
      '<div class="row" style="margin-top:8px"><span>' + L('Additions', 'إضافات') + '</span><b>+ ' + money(r.additions) + '</b></div>' +
      '<div class="row" style="margin-top:8px"><span>' + L('Deductions', 'خصم') + '</span><b>- ' + money(r.deductions) + '</b></div>' +
      (r.note ? '<p class="m" style="color:var(--ash);margin:10px 0 0">' + esc(r.note) + '</p>' : '') + '</div>';
  }
  function payrollSheet() {
    if (!isAdm()) return;
    var rows = profiles.map(function (p) { var r = payRow(p.id, payMonth); return '<button class="item row" data-act="payedit" data-u="' + p.id + '"><div><div class="t">' + esc(p.name || p.email) + '</div><small style="color:var(--ash)">' + (r ? L('Deductions', 'خصم') + ' ' + money(r.deductions) : L('Not entered', 'لسه ماتسجلش')) + '</small></div><b>' + (r ? money(netOf(r)) : '') + '</b></button>'; }).join('');
    var tot = profiles.reduce(function (s, p) { var r = payRow(p.id, payMonth); return s + (r ? netOf(r) : 0); }, 0);
    openSheet('<h2>' + L('Payroll', 'الرواتب') + '</h2><div class="acts" style="margin:0 0 10px"><button class="btn" data-act="paymonth" data-m="' + monthShift(payMonth, -1) + '">‹</button><button class="btn ghost" style="flex:3;cursor:default">' + monthLabel(payMonth) + '</button><button class="btn" data-act="paymonth" data-m="' + monthShift(payMonth, 1) + '">›</button></div>' +
      '<div class="kpi red" style="margin-bottom:12px"><b>' + money(tot) + '</b><span>' + L('Total net this month', 'إجمالي الصافي الشهر ده') + '</span></div>' + rows);
  }
  function payEdit(uid) {
    var p = profiles.filter(function (x) { return x.id === uid; })[0]; if (!p || !isAdm()) return;
    var r = payRow(uid, payMonth) || { base: (function () { var pr = (D.payroll || []).filter(function (x) { return x.user_id === uid; }).sort(function (a, b) { return b.month.localeCompare(a.month); })[0]; return pr ? pr.base : ''; })(), additions: 0, deductions: 0, note: '' };
    var num = function (id, lbl, v) { return '<label class="fld"><span>' + lbl + '</span><input id="' + id + '" type="number" inputmode="decimal" min="0" step="any" dir="ltr" value="' + (v === '' ? '' : Number(v || 0)) + '"></label>'; };
    openSheet('<h2>' + esc(p.name || p.email) + '</h2><p class="sub">' + monthLabel(payMonth) + '</p>' + num('pb', L('Base salary', 'الأساسي'), r.base) + num('pa', L('Additions', 'إضافات'), r.additions) + num('pd', L('Deductions', 'خصم'), r.deductions) +
      '<label class="fld"><span>' + L('Note', 'ملاحظة') + '</span><textarea id="pn">' + esc(r.note || '') + '</textarea></label><p class="err" id="ferr"></p><button class="btn big" id="ok">' + T('save') + '</button>');
    $('#ok').onclick = async function () {
      var b = parseFloat(f('#pb')), ad = parseFloat(f('#pa') || '0'), de = parseFloat(f('#pd') || '0');
      if (!(b >= 0) || !(ad >= 0) || !(de >= 0) || b > 10000000 || ad > 10000000 || de > 10000000) { $('#ferr').textContent = L('Enter valid amounts.', 'اكتب مبالغ صحيحة.'); return; }
      var row = { base: b, additions: ad, deductions: de, note: f('#pn') }, ex = payRow(uid, payMonth);
      var ok = await act(function () { return ex ? Store.update('payroll', ex.id, row) : Store.insert('payroll', Object.assign({ user_id: uid, month: payMonth }, row)); }, 'saved');
      if (ok) payrollSheet();
    };
  }
  function reportData() {
    var since = new Date(Date.now() - 7 * 864e5).toISOString(), today = new Date().toISOString().slice(0, 10);
    return profiles.map(function (p) {
      var mine = D.tasks.filter(function (t) { return t.assigned_to === p.id; });
      return { name: p.name || p.email, done: mine.filter(function (t) { return t.status === 'done' && (t.updated_at || t.created_at) >= since; }).length, late: mine.filter(isLate).length, open: mine.filter(function (t) { return t.status !== 'done'; }).length,
        lv: D.leaves.filter(function (l) { return l.user_id === p.id && l.status === 'pending'; }).length };
    });
  }
  function reportSheet() {
    var rows = reportData(), today = ymd(new Date());
    var tot = rows.reduce(function (s, r) { return { done: s.done + r.done, late: s.late + r.late, lv: s.lv + r.lv }; }, { done: 0, late: 0, lv: 0 });
    var od = D.tasks.filter(function (t) { return t.status !== 'done' && t.due_date && t.due_date < today; }).sort(function (a, b) { return a.due_date.localeCompare(b.due_date); });
    var line = function (r) { return r.name + ': ' + T('rep.done') + ' ' + r.done + ' · ' + T('prof.late') + ' ' + r.late + ' · ' + T('rep.lv') + ' ' + r.lv; };
    var text = T('report') + ' (' + T('rep.period') + ')\n' + rows.map(line).join('\n') + '\n' + T('rep.tot') + ': ' + T('rep.done') + ' ' + tot.done + ' · ' + T('prof.late') + ' ' + tot.late + '\n' + T('overdue') + ': ' + od.length;
    openSheet('<div class="rp"><small>SHADOWS | WE MOVE IN SILENCE.</small><h2>' + T('report') + '</h2><p class="sub">' + T('rep.period') + '</p></div><div class="two3 rpk"><div class="kpi"><b>' + tot.done + '</b><span>' + T('rep.done') + '</span></div><div class="kpi red"><b>' + tot.late + '</b><span>' + T('prof.late') + '</span></div><div class="kpi"><b>' + tot.lv + '</b><span>' + T('rep.lv') + '</span></div></div>' +
      rows.map(function (r) { return '<div class="card"><div class="row"><b>' + esc(r.name) + '</b><span class="pill ' + (r.late ? 'urgent' : 'done') + '">' + r.late + ' ' + T('prof.late') + '</span></div><div class="m" style="color:var(--ash);margin-top:6px;font-size:13px">' + T('rep.done') + ' ' + r.done + ' · ' + T('rep.lv') + ' ' + r.lv + '</div></div>'; }).join('') +
      '<div id="rpextra"></div>' +
      '<button class="btn big" id="repcopy">' + T('rep.copy') + '</button><button class="btn big" id="repprint" style="margin-top:10px">' + L('Save as PDF', 'احفظ PDF') + '</button>');
    $('#repprint').onclick = function () { window.print(); };
    $('#repcopy').onclick = function () { try { navigator.clipboard.writeText(text).then(function () { toast(T('rep.copied')); }); } catch (e) {} };
    reportExtra(od, text);
  }
  /* the three blocks the weekly report was missing: what is overdue, the company ranking, the star */
  function reportExtra(od, text) {
    var box = $('#rpextra'); if (!box) return;
    var today = ymd(new Date()), days = function (d) { return Math.max(1, Math.round((new Date(today + 'T12:00:00') - new Date(d + 'T12:00:00')) / 864e5)); };
    box.innerHTML = '<h2>' + L('Overdue', 'متأخرة') + ' · ' + od.length + '</h2>' +
      (od.length ? od.slice(0, 12).map(function (t) { return '<div class="payrow late"><div><div class="t">' + esc(t.title) + '</div><div class="m"><span>' + esc(t.team ? T('whole') : nameOf(t.assigned_to)) + '</span><span>' + L(days(t.due_date) + (days(t.due_date) === 1 ? ' day late' : ' days late'), 'متأخر ' + arDays(days(t.due_date))) + '</span></div></div></div>'; }).join('') : '<div class="calnone">' + L('Nothing is overdue.', 'مفيش حاجة متأخرة.') + '</div>') +
      '<div id="rprank"><p class="sub" style="margin:10px 0 0">' + L('Reading the ranking…', 'بيقرأ الترتيب…') + '</p></div>';
    Store.points.board(today.slice(0, 7)).then(function (bd) {
      return Store.points.week(weekStart()).then(function (wk) { return { bd: bd || [], wk: wk || [] }; });
    }).then(function (r) {
      var el = $('#rprank'); if (!el) return;
      var star = r.wk.filter(function (x) { return starScore(x) > 0; }).sort(function (a, b) { return starScore(b) - starScore(a); })[0] || null;
      el.innerHTML = '<h2>' + T('star.h') + '</h2>' +
        (star ? '<div class="starcard"><img src="assets/owl-head.webp" alt=""><div><div class="t" style="font-weight:800">' + esc(ptsName(star.user_id)) + ' ' + OWLM + '</div><small>' + L(starScore(star) + ' points this week', arPts(starScore(star)) + ' الأسبوع ده') + '</small></div></div>' : '<p class="sub">' + L('No points this week yet.', 'لسه مفيش نقاط الأسبوع ده.') + '</p>') +
        '<h2>' + L('Company ranking', 'ترتيب الشركة') + ' · ' + monthLabel(today.slice(0, 7)) + '</h2>' + ptsBoardHtml(r.bd);
      if (text && $('#repcopy')) $('#repcopy').onclick = function () {
        var top = r.bd.slice(0, 3).map(function (x, i) { return (i + 1) + '. ' + ptsName(x.user_id) + ' ' + ptsSigned(x.pts); }).join(' · ');
        var full = text + (star ? '\n' + T('star.h') + ': ' + ptsName(star.user_id) + ' (' + star.pts + ')' : '') + (top ? '\n' + L('Ranking', 'الترتيب') + ': ' + top : '');
        try { navigator.clipboard.writeText(full).then(function () { toast(T('rep.copied')); }); } catch (e) {}
      };
    }).catch(function () { var el = $('#rprank'); if (el) el.innerHTML = '<p class="sub" style="margin:10px 0 0">' + L('Could not read the ranking.', 'معرفتش أجيب الترتيب.') + '</p>'; });
  }
  function logSheet() {
    var rows = D.decisions.slice(0, 60);
    openSheet('<h2>' + T('log') + '</h2>' + (rows.length ? rows.map(function (d) { return '<div class="item dos" style="cursor:default">' + stamp(d.decision) + '<div class="t">' + esc(nameOf(d.decided_by)) + ' ' + T('d.' + d.decision) + ' ' + T('d.' + d.kind) + ' · ' + esc(nameOf(d.subject_user)) + '</div><div class="m"><span>' + I18N.date(d.created_at) + ' ' + hm(d.created_at) + '</span>' + (d.note ? '<span>' + esc(d.note) + '</span>' : '') + '</div></div>'; }).join('') : EMPTY('log')));
  }
  function actLogSheet() {
    if (!isAdm()) return;
    var rows = (D.activity_log || []).slice(0, 60);
    openSheet('<h2>' + T('actlog.h') + '</h2>' + (rows.length ? rows.map(function (r) { return '<div class="item" style="cursor:default"><div class="t">' + (r.actor ? esc(nameOf(r.actor)) + ' ' : '') + T('log.' + r.action) + ' ' + T('log.k.' + r.kind) + (r.label ? ': ' + esc(r.label) : '') + '</div><div class="m"><span>' + I18N.ago(r.created_at) + '</span></div></div>'; }).join('') : '<p class="m" style="padding:14px 0">' + T('actlog.none') + '</p>'));
  }

  /* ---------- data ---------- */
  async function load() {
    profiles = await Store.profiles();
    var names = ['tasks', 'task_comments', 'attendance', 'notifications', 'decisions', 'task_ack', 'stars', 'broadcasts', 'broadcast_acks', 'leaves', 'resignations', 'clients', 'expenses', 'assets', 'client_members', 'client_notes', 'invoices', 'retainers', 'time_entries', 'content_items', 'meeting_notes', 'payroll', 'client_materials', 'chat_messages', 'account_requests', 'activity_log', 'attendance_required', 'dev_notes'];
    var res = await Promise.all(names.map(function (n) { return Store.list(n).catch(function (e) { if (n === 'broadcast_acks' || n === 'client_notes' || n === 'invoices' || n === 'retainers' || n === 'time_entries' || n === 'content_items' || n === 'meeting_notes' || n === 'payroll' || n === 'client_materials' || n === 'chat_messages' || n === 'account_requests' || n === 'activity_log' || n === 'dev_notes') return []; throw e; }); }));
    names.forEach(function (n, i) { D[n] = res[i]; });
    try { D.teams = await Store.list('teams'); TEAMS_LIVE = true; } catch (e) { D.teams = []; TEAMS_LIVE = false; }
    try { D.staff_notes = await Store.list('staff_notes'); NOTES_LIVE = true; } catch (e) { D.staff_notes = []; NOTES_LIVE = false; }
    try { D.specialisms = await Store.list('specialisms'); SPEC_LIVE = true; } catch (e) { D.specialisms = []; SPEC_LIVE = false; }
    SQL16 = await Store.probeCol('tasks', 'drive_link');
    SQL17 = await Store.probeCol('tasks', 'estimate_value');
    PTS_COLS = await Store.probeCol('tasks', 'points_value');
    SQL22 = await Store.probeCol('tasks', 'delivery_link');
    NOTIF_TASK = await Store.probeCol('notifications', 'task_id');
    autoStop();
    starLoad(false);
  }
  function cairoSecs(ms) { try { var p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(ms)), g = function (t) { return Number((p.filter(function (x) { return x.type === t; })[0] || {}).value) || 0; }; return g('hour') * 3600 + g('minute') * 60 + g('second'); } catch (e) { var d = new Date(ms); return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds(); } }
  function autoStop() {
    (D.time_entries || []).forEach(function (e) {
      if (e.ended_at || e.user_id !== me.id) return;
      var st = new Date(e.started_at).getTime(), cap = Math.min(st + 12 * 3600e3, st + (86400 - cairoSecs(st)) * 1000);
      if (Date.now() < cap) return;
      e.ended_at = new Date(cap).toISOString(); e.seconds = Math.round((cap - st) / 1000); e.note = 'auto-stopped';
      Store.update('time_entries', e.id, { ended_at: e.ended_at, seconds: e.seconds, note: 'auto-stopped' }).catch(function () {});
    });
  }
  window.addEventListener('offline', function () { toast(T('offline')); });
  window.addEventListener('online', function () { toast(L('Back online', 'رجع الإنترنت')); });
  function failMsg(e) {
    if (navigator.onLine === false) return L('No internet. Nothing was saved.', 'مفيش إنترنت. محصلش حفظ.');
    /* the server's own delivery gate (sql/round22.sql) */
    if (e && /delivery_link_required/.test(String(e.message))) return L('The delivery link is required before a task closes.', 'لينك التسليم مطلوب قبل ما الـ Task تتقفل.');
    if (e && /delivery_note_required/.test(String(e.message))) return L('The delivery note is required before a task closes.', 'ملاحظة التسليم مطلوبة قبل ما الـ Task تتقفل.');
    var s = e && e.status;
    if (e && e.message === 'nodelete') return L('Nothing was deleted. You are not allowed to delete this.', 'محصلش مسح. مش مسموح لك تمسح ده.');
    if (s === 401) return L('Your session ended. Sign in again.', 'الجلسة انتهت. سجّل دخول تاني.');
    if (s === 403) return L('You are not allowed to do that.', 'مش مسموح لك بالإجراء ده.');
    if (s === 409) return L('That already exists.', 'موجود بالفعل.');
    if (s === 400 || s === 422) return L('Check the fields and try again.', 'راجع البيانات وجرّب تاني.');
    if (s >= 500) return L('The server is not responding. Try again.', 'السيرفر مش راضي يستجيب. جرّب تاني.');
    return T('fail');
  }
  /* ---------- employees hub (admin only): one place to run each person ---------- */
  var specFilter = 'all';
  function staffView() {
    if (!isAdm()) return '';
    var h = '<h1>' + T('staff') + '</h1><button class="item staffact" data-act="teams"><div class="t">' + L('Teams', 'الفرق') + '</div><div class="m"><span>' + teamList().length + ' ' + L('teams', 'فرق') + '</span></div></button>' +
      '<button class="item" data-act="specs"><div class="t">' + L('Specialisms', 'التخصصات') + '</div><div class="m"><span>' + specList().length + ' ' + L('on the list', 'في القايمة') + '</span></div></button>' +
      '<button class="item staffact" data-act="newemp"><div class="t">' + L('Add an employee', 'ضيف موظف') + '</div><div class="m"><span>' + L('Creates the login and the profile', 'بيعمل الحساب والبروفايل') + '</span></div></button>' +
      '<h2>' + L('People', 'الناس') + '</h2>';
    var ls = specList();
    if (ls.length) {
      h += '<div class="chips">' + [['all', T('all')]].concat(ls.map(function (x) { return [x.id, x.name]; })).concat([['__none', L('Not set yet', 'لسه متحددش')]]).map(function (x) {
        return '<button class="chip' + (specFilter === x[0] ? ' on' : '') + '" data-specf="' + x[0] + '">' + esc(x[1]) + '</button>';
      }).join('') + '</div>';
    }
    var rows = profiles.filter(function (p) {
      if (specFilter === 'all') return true;
      if (specFilter === '__none') return !p.specialism_id && !p.specialism;
      return p.specialism_id === specFilter;
    });
    h += rows.length ? rows.map(function (p) {
      var open = D.tasks.filter(function (t) { return t.assigned_to === p.id && t.status !== 'done'; }).length, late = D.tasks.filter(function (t) { return t.assigned_to === p.id && isLate(t); }).length;
      var sp = specText(p), tm = teamKnown(p.team) ? teamLabel(p.team) : '';
      /* the team only shows when it says something the specialism does not already say
         («مونتاج» and «المونتاج» are the same word to a reader) */
      var sub = [sp, p.job_title, (tm && !sameName(tm, sp)) ? tm : ''].filter(Boolean).map(esc).join(' · ');
      return '<button class="item row" data-staff="' + p.id + '"><div><div class="t">' + esc(p.name || p.email) + ' ' + leadChip(p.id) + '</div>' + (sub ? '<small style="color:var(--ash);display:block">' + sub + '</small>' : '') + '</div><div>' + (p.disabled_at ? pill('urgent', T('dis.on')) : late ? pill('urgent', late + ' ' + L('late task', 'Task متأخرة')) : open ? pill('active', open + ' ' + L('open task', 'Task مفتوحة')) : pill(p.role, T('role.' + p.role))) + '</div></button>';
    }).join('') : '<p class="m" style="color:var(--mut);margin:10px 0">' + L('Nobody with that specialism yet.', 'مفيش حد بالتخصص ده لسه.') + '</p>';
    return h;
  }
  /* the list of specialisms, edited the way teams are: add, rename, remove */
  function specSheet() {
    if (me.role !== 'admin') return;
    if (!SPEC_LIVE) { toast(L('Specialisms need the activation step first.', 'التخصصات محتاجة خطوة التفعيل الأول.')); return; }
    var ls = specList();
    openSheet('<h2>' + L('Specialisms', 'التخصصات') + '</h2><p class="sub">' + L('One specialism per person, picked from this list. Renaming keeps everyone who had it. A specialism with people on it cannot be removed until you move them.', 'تخصص واحد لكل شخص، بيتختار من القايمة دي. تغيير الاسم بيسيب كل واحد زي ما هو. التخصص اللي عليه ناس مينفعش يتمسح قبل ما تنقلهم.') + '</p>' +
      (ls.length ? ls.map(function (x) {
        var n = profiles.filter(function (p) { return p.specialism_id === x.id; }).length;
        return '<div class="card"><div class="row" style="margin:0 0 8px"><span style="font-size:13px;color:var(--ash)">' + (n ? n + ' ' + L(n === 1 ? 'person' : 'people', 'شخص') : L('Nobody yet', 'لسه محدش')) + '</span>' +
          (n ? '' : '<button class="btn ghost danger" data-spdel="' + x.id + '" style="width:auto;padding:6px 12px;font-size:12.5px">' + L('Remove', 'مسح') + '</button>') + '</div>' +
          '<input data-spname="' + x.id + '" maxlength="40" value="' + esc(x.name) + '" autocomplete="off"></div>';
      }).join('') : '<div class="chempty">' + L('No specialisms yet.', 'مفيش تخصصات لسه.') + '</div>') +
      '<h2>' + L('New specialism', 'تخصص جديد') + '</h2><div class="row"><input id="spnew" maxlength="40" placeholder="' + L('Name', 'الاسم') + '" autocomplete="off"><button class="btn" id="spadd">' + L('Add', 'ضيف') + '</button></div>');
    $('#spadd').onclick = function () { specAdd($('#spnew').value); };
    $('#spnew').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); specAdd($('#spnew').value); } };
  }
  /* two labels say the same thing when they match once the leading «ال» and spacing are ignored */
  function sameName(a, b) {
    var n = function (x) { return String(x || '').replace(/^ال/, '').replace(/\s+/g, ' ').trim(); };
    return !!n(a) && n(a) === n(b);
  }
  function specClean(v) { return String(v || '').replace(/\s+/g, ' ').trim().slice(0, 40); }
  function specDup(name, except) { return specList().some(function (x) { return x.id !== except && String(x.name).trim().toLowerCase() === name.toLowerCase(); }); }
  function specAdd(v) {
    var name = specClean(v); if (!name) { toast(L('Type a name first.', 'اكتب الاسم الأول.')); return; }
    if (specDup(name)) { toast(L('That one is already on the list.', 'التخصص ده موجود في القايمة.')); return; }
    act(function () { return Store.insert('specialisms', { name: name }); }, 'saved').then(function () { specSheet(); });
  }
  function specRename(id, v) {
    var x = specList().filter(function (y) { return y.id === id; })[0], name = specClean(v); if (!x || name === x.name) return;
    if (!name) { toast(L('The name cannot be empty.', 'الاسم مينفعش يبقى فاضي.')); specSheet(); return; }
    if (specDup(name, id)) { toast(L('That one is already on the list.', 'التخصص ده موجود في القايمة.')); specSheet(); return; }
    act(function () { return Store.update('specialisms', id, { name: name }); }, 'saved').then(function () { specSheet(); });
  }
  function specRemove(id) {
    var x = specList().filter(function (y) { return y.id === id; })[0]; if (!x) return;
    var n = profiles.filter(function (p) { return p.specialism_id === id; }).length;
    if (n) { toast(L('Still on ', 'لسه عليه ') + n + L(' people. Move them first.', ' أشخاص. انقلهم الأول.')); return; }
    delOk(L('Remove ', 'تمسح ') + esc(x.name) + '?').then(function () { return act(function () { return Store.remove('specialisms', id); }, 'saved'); }).then(function () { specSheet(); }, function () {});
  }
  /* ---------- the development record: specialism, work, 8 weeks of points, one note a month ---------- */
  var devMonth = ymd(new Date()).slice(0, 7), devUid = null;
  function onTimeStat(uid) {
    var done = D.tasks.filter(function (t) { return t.assigned_to === uid && t.status === 'done'; });
    var on = done.filter(function (t) { if (!t.due_date) return true; var at = t.done_at || t.updated_at || t.created_at; return String(at).slice(0, 10) <= String(t.due_date).slice(0, 10); });
    return { on: on.length, all: done.length };
  }
  function devBlock(p) {
    var uid = p.id, ot = onTimeStat(uid), mine = D.tasks.filter(function (t) { return t.assigned_to === uid; });
    var note = ((D.dev_notes || []).filter(function (x) { return x.user_id === uid && x.month === devMonth; })[0] || {}).note || '';
    return '<h2>' + L('Development record', 'سجل التطوير') + '</h2>' +
      '<p class="sub">' + L('What they do, what they delivered, their points over the last 8 weeks, and one note a month.', 'تخصصه، شغله، نقاطه على آخر 8 أسابيع، وملاحظة واحدة كل شهر.') + '</p>' +
      (isAdm() ? (SPEC_LIVE ? '<label class="fld"><span>' + L('Specialism', 'التخصص') + '</span><select data-spec="' + uid + '">' + [''].concat(specList().map(function (x) { return x.id; })).map(function (id) { return '<option value="' + id + '"' + ((p.specialism_id || '') === id ? ' selected' : '') + '>' + (id ? esc((specById(id) || {}).name) : L('Not set yet', 'لسه متحددش')) + '</option>'; }).join('') + '</select></label>'
        : '<label class="fld"><span>' + L('Specialism', 'التخصص') + '</span><input data-pspec="' + uid + '" maxlength="60" autocomplete="off" value="' + esc(p.specialism || '') + '" placeholder="' + L('e.g. editing, shooting, design', 'مثال: مونتاج، تصوير، تصميم') + '"></label>')
        : '<p class="sub" style="margin:0 0 10px">' + L('Specialism: ', 'التخصص: ') + esc(specText(p)) + '</p>') +
      '<div class="two3" style="margin:0 0 12px"><div class="kpi"><b>' + mine.filter(function (t) { return t.status === 'done'; }).length + '</b><span>' + T('prof.done') + '</span></div>' +
      '<div class="kpi' + (ot.all && ot.on < ot.all ? ' red' : '') + '"><b>' + ot.on + '/' + ot.all + '</b><span>' + L('on time', 'في الميعاد') + '</span></div>' +
      '<div class="kpi"><b>' + mine.filter(function (t) { return t.status !== 'done'; }).length + '</b><span>' + T('prof.open2') + '</span></div></div>' +
      '<h2>' + L('Points · 8 weeks', 'النقاط · 8 أسابيع') + '</h2><div id="devtrend" class="trend"><p class="sub" style="margin:0">' + L('Reading the points…', 'بيقرأ النقاط…') + '</p></div>' +
      '<h2>' + L('Monthly note', 'ملاحظة الشهر') + '</h2><div class="acts" style="margin:0 0 8px"><button class="btn" data-devmonth="-1">‹</button><button class="btn ghost" style="flex:3;cursor:default">' + monthLabel(devMonth) + '</button><button class="btn" data-devmonth="1"' + (monthShift(devMonth, 1) > ymd(new Date()).slice(0, 7) ? ' disabled' : '') + '>›</button></div>' +
      '<label class="fld"><textarea id="devnote" rows="3" maxlength="2000" placeholder="' + L('One thing that improved, one thing for next month', 'حاجة اتحسنت، وحاجة للشهر الجاي') + '">' + esc(note) + '</textarea></label><button class="btn" id="devsave">' + T('save') + '</button>';
  }
  function devTrend(uid) {
    if (!SQL22) { var z = $('#devtrend'); if (z) z.innerHTML = '<p class="sub" style="margin:0">' + L('The 8-week trend needs the activation step first.', 'النقاط على 8 أسابيع محتاجة خطوة التفعيل الأول.') + '</p>'; return; }
    Store.points.weeks(weekStart(), 8).then(function (rows) {
      var box = $('#devtrend'); if (!box) return;
      var by = {}, weeks = [], k;
      for (k = 7; k >= 0; k--) weeks.push(dPlus(weekStart(), -7 * k));
      (rows || []).forEach(function (r) { if (r.user_id !== uid) return; var w = String(r.wk).slice(0, 10); by[w] = Number(r.pts || 0); });
      var vals = weeks.map(function (w) { return by[w] || 0; });
      var max = Math.max(1, Math.max.apply(null, vals.map(function (v) { return Math.abs(v); })));
      var total = vals.reduce(function (a, b) { return a + b; }, 0);
      var best = Math.max.apply(null, vals);
      var short = function (d) { try { return new Date(d + 'T12:00:00').toLocaleDateString(I18N.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'numeric' }); } catch (e) { return d.slice(5); } };
      box.innerHTML = '<div class="bars">' + vals.map(function (v, i) {
        return '<div class="tbar' + (v < 0 ? ' neg' : v === 0 ? ' zero' : '') + '"><i style="height:' + Math.max(3, Math.round(Math.abs(v) / max * 100)) + '%"></i><b dir="ltr">' + (v > 0 ? '+' : '') + v + '</b><span>' + short(weeks[i]) + '</span></div>';
      }).join('') + '</div><p class="sub" style="margin:8px 0 0">' + L(
        '8 weeks: <bdi dir="ltr">' + total + '</bdi> points · best week <bdi dir="ltr">+' + best + '</bdi>',
        '8 أسابيع: <bdi dir="ltr">' + total + '</bdi> نقطة · أقوى أسبوع <bdi dir="ltr">+' + best + '</bdi>') + '</p>';
    }).catch(function () { var box = $('#devtrend'); if (box) box.innerHTML = '<p class="sub" style="margin:0">' + L('Could not read the points.', 'معرفتش أجيب النقاط.') + '</p>'; });
  }
  function devNoteSave(uid, v) {
    var note = String(v || '').trim().slice(0, 2000), row = (D.dev_notes || []).filter(function (x) { return x.user_id === uid && x.month === devMonth; })[0];
    act(function () { return row ? Store.update('dev_notes', row.id, { note: note, updated_by: me.id }) : Store.insert('dev_notes', { user_id: uid, month: devMonth, note: note, updated_by: me.id }); }, 'saved').then(function () { staffSheet(uid); });
  }
  function staffSheet(uid) {
    var p = profiles.filter(function (x) { return x.id === uid; })[0]; if (!p || !isAdm()) return;
    devUid = uid;
    var since = new Date(Date.now() - 30 * 864e5).toISOString(), mine = D.tasks.filter(function (t) { return t.assigned_to === uid; });
    var open = mine.filter(function (t) { return t.status !== 'done'; }), late = open.filter(isLate), done = mine.filter(function (t) { return t.status === 'done'; });
    var att = D.attendance.filter(function (r) { return r.user_id === uid; }).sort(function (x, y) { return y.check_in.localeCompare(x.check_in); }), days = {}; att.filter(function (r) { return r.check_in >= since; }).forEach(function (r) { days[r.check_in.slice(0, 10)] = 1; });
    var lv = D.leaves.filter(function (l) { return l.user_id === uid; }), used = lv.filter(function (l) { return l.type === 'annual' && (l.status === 'approved' || l.status === 'pending'); }).reduce(function (s, l) { return s + (l.days || 0); }, 0), tot = CFG.annualLeaveDays || 21;
    var rs = D.resignations.filter(function (r) { return r.user_id === uid; }), ex = D.expenses.filter(function (r) { return r.user_id === uid; });
    var pr = payRow(uid, payMonth), clk = function (iso) { try { return new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
    var sec = function (id, title, count, body) { return '<button class="item row" data-sec="' + id + '"><div class="t">' + title + '</div><b>' + count + '</b></button><div id="sec-' + id + '" hidden style="margin:0 0 10px">' + body + '</div>'; };
    var empty = '<p class="m" style="color:var(--mut);margin:4px 0 10px">' + L('Nothing here.', 'مفيش حاجة هنا.') + '</p>';
    var tasksB = (open.concat(done.slice(0, 3))).slice(0, 10).map(function (t) { return '<button class="item" data-task="' + t.id + '"><div class="t">' + esc(t.title) + '</div><div class="m">' + pill(t.status, T('st.' + t.status)) + (isLate(t) ? pill('urgent', T('overdue')) : '') + (t.due_date ? '<span>' + I18N.date(t.due_date) + '</span>' : '') + '</div></button>'; }).join('') || empty;
    var moneyB = '<div class="card"><div class="row"><b>' + monthLabel(payMonth) + '</b><span>' + (pr ? money(netOf(pr)) : L('Not entered', 'لسه ماتسجلش')) + '</span></div>' + (pr ? '<div class="m" style="color:var(--ash);margin-top:6px">' + L('Base', 'الأساسي') + ' ' + money(pr.base) + ' · ' + L('Additions', 'إضافات') + ' ' + money(pr.additions) + ' · ' + L('Deductions', 'خصم') + ' ' + money(pr.deductions) + '</div>' : '') + '<div class="acts" style="margin-top:10px"><button class="btn" data-act="payedit" data-u="' + uid + '">' + L('Edit this month', 'تعديل مرتب الشهر') + '</button></div></div>' + (ex.length ? ex.slice(0, 8).map(function (r) { return '<button class="item" data-expense="' + r.id + '"><div class="t">' + money(r.amount) + ' · ' + T('e.' + r.kind) + '</div><div class="m">' + pill(r.status, T('ls.' + r.status)) + '<span>' + I18N.ago(r.created_at) + '</span></div></button>'; }).join('') : empty);
    var attB = att.length ? att.slice(0, 10).map(function (r) { var d = cairoDay(r.check_in), l = lateMin(r.check_in, d); return '<div class="item" style="cursor:default"><div class="t">' + d + ' · ' + clk(r.check_in) + '</div><div class="m">' + (l ? pill('urgent', L('Late ', 'متأخر ') + l + L(' min', ' د')) : pill('done', L('On time', 'في الميعاد'))) + '</div></div>'; }).join('') : empty;
    var lvB = (lv.slice(0, 6).map(function (l) { return '<button class="item" data-leave="' + l.id + '"><div class="t">' + T('lt.' + l.type) + ' · ' + (l.days || 0) + ' ' + L('d', 'يوم') + '</div><div class="m">' + pill(l.status, T('ls.' + l.status)) + '<span>' + I18N.date(l.start_date) + '</span></div></button>'; }).join('') + rs.slice(0, 3).map(function (r) { return '<div class="item" style="cursor:default"><div class="t">' + L('Resignation · last day ', 'استقالة · آخر يوم ') + I18N.date(r.last_day) + '</div><div class="m">' + pill(r.status, T('ls.' + r.status)) + '</div></div>'; }).join('')) || empty;
    openSheet('<h2>' + esc(p.name || p.email) + (leadsTeam(uid) ? ' ' + leadChip(uid) : '') + '</h2><p class="sub">' + [specText(p), p.job_title, teamKnown(p.team) ? teamLabel(p.team) : '', T('role.' + p.role)].filter(Boolean).map(esc).join(' · ') + (p.disabled_at ? ' · ' + esc(T('dis.on')) : '') + '</p>' +
      '<div class="two3" style="margin:0 0 12px"><div class="kpi"><b>' + open.length + '</b><span>' + T('prof.open2') + '</span></div><div class="kpi red"><b>' + late.length + '</b><span>' + T('prof.late') + '</span></div><div class="kpi"><b>' + Object.keys(days).length + '</b><span>' + T('prof.days') + '</span></div></div>' +
      '<div class="acts" style="margin:0 0 14px"><button class="btn" data-adj="' + uid + '">' + L('Points', 'النقاط') + '</button><button class="btn" data-snt="' + uid + '">' + L('Send a task', 'ابعت Task') + '</button><button class="btn ghost" data-prof="' + uid + '">' + L('Profile and access', 'البروفايل والصلاحيات') + '</button></div>' +
      sec('tasks', L('Tasks', 'المهام'), mine.length, tasksB) + sec('money', L('Money', 'الفلوس'), pr ? money(netOf(pr)) : ex.length, moneyB) + sec('att', T('prof.att'), att.length, attB) + sec('lv', L('Leaves and requests', 'الإجازات والطلبات'), Math.max(0, tot - used) + '/' + tot, lvB) +
      (SQL22 ? devBlock(p) : '<p class="m" style="color:var(--mut);margin-top:14px">' + L('The development record needs the activation step first.', 'سجل التطوير محتاج خطوة التفعيل الأول.') + '</p>') +
      (NOTES_LIVE ? '<h2>' + L('Private note', 'ملاحظة خاصة') + '</h2><p class="sub">' + L('Only the admins see this.', 'الأدمن بس اللي بيشوفها.') + '</p><label class="fld"><textarea id="anote" rows="3" maxlength="2000" placeholder="' + L('Anything worth remembering about ', 'أي حاجة تستاهل تتفتكر عن ') + esc(p.name || '') + '">' + esc(((D.staff_notes || []).filter(function (x) { return x.user_id === uid; })[0] || {}).note || '') + '</textarea></label><button class="btn" id="anotesave" style="margin-top:8px">' + T('save') + '</button>' : '<p class="m" style="color:var(--mut);margin-top:14px">' + L('Private notes need the activation step first.', 'الملاحظات الخاصة محتاجة خطوة التفعيل الأول.') + '</p>'));
    if (NOTES_LIVE) { var nb = $('#anotesave'); if (nb) nb.onclick = function () { noteSave(uid, $('#anote').value); }; }
    if (SQL22) {
      var ds = $('#devsave'); if (ds) ds.onclick = function () { devNoteSave(uid, $('#devnote').value); };
      devTrend(uid);
    }
  }
    function addEmpSheet() {
    if (!isAdm()) return;
    var tl = teamList();
    openSheet('<h2>' + L('Add an employee', 'ضيف موظف') + '</h2><p class="sub">' + L('The login works immediately with the password you type here. Give it to them once, and they can change it later.', 'الحساب بيشتغل على طول بالباسورد اللي هتكتبه هنا. سلّمهوله مرة، ويقدر يغيّره بعدين.') + '</p>' +
      '<label class="fld"><span>' + L('Name', 'الاسم') + '</span><input id="en" maxlength="60" autocomplete="off"></label>' +
      '<label class="fld"><span>' + L('Email', 'الإيميل') + '</span><input id="ee" dir="ltr" inputmode="email" autocomplete="off" placeholder="name@example.com"></label>' +
      '<label class="fld"><span>' + L('Job title', 'المسمى الوظيفي') + '</span><input id="ej" maxlength="60" autocomplete="off"></label>' +
      '<div class="two"><label class="fld"><span>' + L('Role', 'الصلاحية') + '</span><select id="er">' + ['employee', 'manager'].map(function (r) { return '<option value="' + r + '">' + T('role.' + r) + '</option>'; }).join('') + '</select></label>' +
      '<label class="fld"><span>' + T('team.of') + '</span><select id="et"><option value="">' + T('team.none') + '</option>' + tl.map(function (x) { return '<option value="' + x.id + '">' + esc(x.name) + '</option>'; }).join('') + '</select></label></div>' +
      '<label class="fld"><span>' + L('Temporary password', 'باسورد مؤقت') + '</span><input id="ep" dir="ltr" autocomplete="off" minlength="8" placeholder="' + L('At least 8 characters', '٨ حروف على الأقل') + '"></label>' +
      '<button class="btn big" id="eok">' + L('Create the account', 'اعمل الحساب') + '</button>');
    $('#eok').onclick = async function () {
      if (!SQL16) { toast(L('Adding an employee needs the activation step first.', 'إضافة موظف محتاجة خطوة التفعيل الأول.')); return; }
      var nm = $('#en').value.trim(), em = $('#ee').value.trim(), jt = $('#ej').value.trim(), pw = $('#ep').value;
      if (!nm) return $('#en').focus();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return $('#ee').focus();
      if (pw.length < 8) return $('#ep').focus();
      var ok = await act(async function () {
        await Store.rpc('admin_create_account', { p_email: em, p_password: pw, p_name: nm, p_job_title: jt || null, p_role: $('#er').value, p_team: $('#et').value || null });
      }, 'saved');
      if (ok) { closeSheet(); toast(L('Account created. Hand over the password you typed, once - they can change it from their profile.', 'الحساب اتعمل. سلّم الباسورد اللي كتبته مرة واحدة، ويقدر يغيّره من حسابه.')); }
    };
  }
  function attAll() {
    if (!isAdm()) return;
    var t = attToday();
    if (!t.absent.length) { toast(L('Everyone is already recorded today.', 'كل الناس متسجلة النهاردة.')); return; }
    var req = reqFor(t.day) || '09:00', at = cairoAt(t.day, req);
    delOk(L('Record ', 'سجّل حضور ') + t.absent.length + L(' people at ', ' أشخاص الساعة ') + to12(req) + '?', L('Record', 'سجّل'), L('Only people with nothing recorded today are filled. Anyone already recorded stays exactly as they are.', 'اللي متسجل بالفعل هيفضل زي ما هو. اللي بيتسجل هما اللي معندهمش حاجة النهاردة.')).then(function () {
      var n = 0;
      return act(function () { return Store.markAllPresent(t.absent.map(function (p) { return p.id; }), at).then(function (r) { n = r; }); }).then(function () { return n; });
    }).then(function (n) { toast(L('Recorded ', 'اتسجل ') + n + L(' people', ' أشخاص')); load().then(function () { render('open'); }); }, function () {});
  }
  function noteSave(uid, v) {
    var row = (D.staff_notes || []).filter(function (x) { return x.user_id === uid; })[0], note = String(v || '').trim().slice(0, 2000);
    act(function () { return row ? Store.update('staff_notes', row.user_id, { note: note, updated_by: me.id }) : Store.insert('staff_notes', { user_id: uid, note: note, updated_by: me.id }); }, 'saved').then(function () { staffSheet(uid); });
  }
function teamsSheet() {
    if (me.role !== 'admin') return;
    if (!TEAMS_LIVE) { toast(L('Team management is not available yet. The last setup step is still pending.', 'إدارة الفرق مش متاحة لسه. فاضل خطوة تفعيل أخيرة.')); return; }
    var ts = teamList(), people = profiles.filter(function (p) { return p.role !== 'admin' && !p.disabled_at; }), none = people.filter(function (p) { return !teamKnown(p.team); });
    var noOneLine = none.length ? '<p class="m" style="color:var(--mut);margin-top:12px">' + arPeople(none.length) + ' ' + L('have no team yet.', 'من غير فريق لسه.') + '</p>' : '';
    function wire() {
      if ($('#tadd')) $('#tadd').onclick = function () { teamAdd($('#tnew').value); };
      if ($('#tnew')) $('#tnew').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); teamAdd($('#tnew').value); } };
    }
    /* nothing yet: one obvious action instead of an empty list with the button underneath it */
    if (!ts.length) {
      openSheet('<h2>' + L('Teams', 'الفرق') + '</h2>' +
        '<div class="card" style="text-align:center"><b style="display:block;font-size:17px;margin:2px 0 6px">' + L('No teams yet', 'مفيش فرق لسه') + '</b>' +
        '<p class="m" style="color:var(--mut);margin:0 0 14px">' + L('Make the first team, then add people into it and pick its leader.', 'اعمل أول فريق، وبعدين ضيف فيه الناس واختار الليدر.') + '</p>' +
        '<input id="tnew" maxlength="40" placeholder="' + L('Team name', 'اسم الفريق') + '" autocomplete="off" style="margin-bottom:10px">' +
        '<button class="btn" id="tadd" style="width:100%">' + L('Create the team', 'اعمل الفريق') + '</button>' +
        (none.length ? '<p class="m" style="color:var(--mut);margin:12px 0 0">' + arPeople(none.length) + ' ' + L('have no team yet.', 'من غير فريق لسه.') + '</p>' : '') + '</div>');
      wire();
      return;
    }
    openSheet('<h2>' + L('Teams', 'الفرق') + '</h2><p class="sub">' + L('Name them anything. Renaming keeps everyone in place. A team with people in it cannot be removed until you move them.', 'سمّيهم زي ما تحب. تغيير الاسم بيسيب كل واحد في مكانه. الفريق اللي فيه ناس مينفعش يتمسح قبل ما تنقلهم.') + '</p>' +
      ts.map(function (t) {
        var ms = people.filter(function (p) { return p.team === t.id; });
        var pool = people.filter(function (p) { return p.team !== t.id; });
        return '<div class="card"><div class="row" style="justify-content:space-between;align-items:center;margin:0 0 10px"><b style="font-size:16px">' + esc(t.name) + '</b><span class="m" style="color:var(--mut)">' + arPeople(ms.length) + '</span></div>' +
          '<label class="fld" style="margin:0 0 8px"><span>' + L('Team name', 'اسم الفريق') + '</span><input data-tname="' + t.id + '" maxlength="40" value="' + esc(t.name) + '" autocomplete="off"></label>' +
          (ms.length ? '<div class="pick" style="margin-bottom:8px">' + ms.map(function (p) { return '<button class="pk on tmchip" data-prof="' + p.id + '"><span>' + esc(p.name || p.email) + '<small>' + esc(specText(p)) + (t.leader_id === p.id ? ' · ' + L('leader', 'ليدر') : '') + '</small></span></button>'; }).join('') + '</div>' : '<p class="m" style="color:var(--mut);margin:0 0 8px">' + L('Nobody in this team yet.', 'لسه محدش في الفريق ده.') + '</p>') +
          '<label class="fld" style="margin:0 0 8px"><span>' + L('Leader', 'الليدر') + '</span><select data-tlead="' + t.id + '"><option value="">' + L('No leader yet', 'لسه مفيش ليدر') + '</option>' + ms.map(function (p) { return '<option value="' + p.id + '"' + (t.leader_id === p.id ? ' selected' : '') + '>' + esc(p.name || p.email) + '</option>'; }).join('') + '</select></label>' +
          (pool.length ? '<label class="fld" style="margin:0 0 8px"><span>' + L('Add someone to this team', 'ضيف حد للفريق ده') + '</span><select data-tadd="' + t.id + '"><option value="">' + L('Pick a person', 'اختار حد') + '</option>' + pool.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name || p.email) + (teamKnown(p.team) ? ' · ' + esc(teamLabel(p.team)) : ' · ' + L('no team', 'من غير فريق')) + '</option>'; }).join('') + '</select></label>' : '') +
          '<p class="sub" style="margin:-2px 0 10px">' + L('A task sent through the leader lands on him, and he hands it to whoever on the group.', 'التاسك اللي بتيجي عن طريق الليدر بتقف عليه الأول، وهو بيوزّعها على اللي في الفريق.') + '</p>' +
          '<button class="btn ghost danger" data-tdel2="' + t.id + '">' + L('Remove team', 'مسح الفريق') + '</button></div>';
      }).join('') +
      '<h2>' + L('New team', 'فريق جديد') + '</h2><div class="row"><input id="tnew" maxlength="40" placeholder="' + L('Team name', 'اسم الفريق') + '" autocomplete="off"><button class="btn" id="tadd">' + L('Add', 'ضيف') + '</button></div>' + noOneLine);
    wire();
  }
  function teamLeadSet(id, uid) {
    var t = teamList().filter(function (x) { return x.id === id; })[0]; if (!t) return;
    act(function () { return Store.update('teams', id, { leader_id: uid || null }); }, 'saved').then(function () { teamsSheet(); });
  }
  function teamClean(v) { return String(v || '').replace(/\s+/g, ' ').trim().slice(0, 40); }
  function teamDup(name, except) { return teamList().some(function (t) { return t.id !== except && t.name.trim().toLowerCase() === name.toLowerCase(); }); }
  function teamAdd(v) {
    var name = teamClean(v); if (!name) { toast(L('Type a team name first.', 'اكتب اسم الفريق الأول.')); return; }
    if (teamDup(name)) { toast(L('There is already a team with that name.', 'في فريق بنفس الاسم.')); return; }
    act(function () { return Store.insert('teams', { name: name }); }, 'saved').then(function (ok) { teamsSheet(); });
  }
  function teamRename(id, v) {
    var t = teamList().filter(function (x) { return x.id === id; })[0], name = teamClean(v); if (!t || name === t.name) return;
    if (!name) { toast(L('The team name cannot be empty.', 'اسم الفريق مينفعش يبقى فاضي.')); teamsSheet(); return; }
    if (teamDup(name, id)) { toast(L('There is already a team with that name.', 'في فريق بنفس الاسم.')); teamsSheet(); return; }
    act(function () { return Store.update('teams', id, { name: name }); }, 'saved').then(function () { teamsSheet(); });
  }
  function teamRemove(id) {
    var t = teamList().filter(function (x) { return x.id === id; })[0]; if (!t) return;
    var n = profiles.filter(function (p) { return p.team === id; }).length;
    if (n) { toast(n === 1 ? L('This team still has one person. Move them to another team first.', 'الفريق ده لسه فيه شخص واحد. انقله لفريق تاني الأول.') : L('This team still has ', 'الفريق ده لسه فيه ') + n + L(' people. Move them to another team first.', ' أشخاص. انقلهم لفريق تاني الأول.')); return; }
    delOk(L('Remove the team ', 'تمسح فريق ') + esc(t.name) + '?').then(function () { return act(function () { return Store.remove('teams', id); }, 'saved'); }).then(function () { teamsSheet(); }, function () {});
  }
  function delOk(msg, okLabel, subTxt) {
    return new Promise(function (res, rej) {
      var o = document.createElement('div'); o.id = 'askbg';
      o.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:24px';
      o.innerHTML = '<div class="card" style="max-width:340px;width:100%;margin:0"><h2 style="margin:0 0 8px">' + (msg || L('Delete this for good?', 'تمسحه نهائيًا؟')) + '</h2><p class="sub">' + (subTxt || L('This cannot be undone.', 'مفيش رجوع بعد كده.')) + '</p><div class="acts"><button class="btn danger" id="askyes">' + (okLabel || T('delete')) + '</button><button class="btn ghost" id="askno">' + T('cancel') + '</button></div></div>';
      document.body.appendChild(o);
      function done(y) { o.remove(); if (y) res(); else rej({ cancel: true }); }
      o.querySelector('#askyes').onclick = function () { done(true); }; o.querySelector('#askno').onclick = function () { done(false); }; o.onclick = function (e) { if (e.target === o) done(false); };
    });
  }
  var CLEARS = {
    tasks: { ar: 'كل الـ Tasks', en: 'all tasks', also: ['وكل تعليقاتها وتأكيدات الاستلام وتسجيلات الوقت اللي عليها.', 'together with their comments, acknowledgements and time entries.'], read: function () { return Store.list('tasks'); } },
    notifications: { ar: 'إشعاراتك', en: 'your notifications', also: ['إشعاراتك إنت بس. إشعارات باقي الفريق مش بتتأثر.', 'Yours only. Nobody else\'s notifications are touched.'], read: function () { return Store.list('notifications').then(function (r) { return r.filter(function (n) { return n.user_id === me.id; }); }); } },
    broadcasts: { ar: 'كل النداءات', en: 'all broadcasts', also: ['ومعاها بيان مين شافها.', 'together with who has seen them.'], read: function () { return Store.list('broadcasts'); } },
    attendance: { ar: 'كل سجل الحضور', en: 'the whole attendance record', also: ['سجل الحضور والتأخير يبدأ فاضي. المرتبات مش بتتأثر، ومن اتسجّل حضوره النهارده يقدر يسجّل تاني.', 'The roll call and lateness record start empty. Payroll is not affected, and anyone checked in today can check in again.'], read: function () { return Store.list('attendance'); } },
    stars: { ar: 'كل نجوم الأسبوع', en: 'all stars of the week', also: ['', ''], read: function () { return Store.list('stars'); } }
  };
  function snapshotFile(kind, rows) {
    var d = new Date(), pad = function (x) { return (x < 10 ? '0' : '') + x; }, stamp = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes());
    var json = JSON.stringify({ app: 'shadows-crm', page: kind, taken_at: d.toISOString(), taken_by: me.email, count: rows.length, rows: rows }, null, 1);
    var blob = new Blob([json], { type: 'application/json' }); if (!blob.size) throw new Error('empty');
    var u = URL.createObjectURL(blob), l = document.createElement('a'); l.href = u; l.download = 'shadows-' + kind + '-' + stamp + '.json'; document.body.appendChild(l); l.click(); l.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 20000);
  }
  async function clearSheet(kind) {
    var c = CLEARS[kind]; if (!c || me.role !== 'admin') return;
    if (!(await Store.clearAvailable())) { toast(L('Clearing is not available yet. The last setup step is still pending.', 'المسح مش متاح لسه. فاضل خطوة تفعيل أخيرة.')); return; }
    var rows; try { rows = await c.read(); } catch (e) { toast(failMsg(e)); return; }
    var n = rows.length; if (!n) { toast(L('Nothing to clear here.', 'مفيش حاجة تتمسح هنا.')); return; }
    var word = L('clear', 'مسح');
    openSheet('<h2>' + L('Clear ', 'مسح ') + L(c.en, c.ar) + '</h2><p class="sub">' + L('This permanently deletes ', 'ده هيمسح نهائيًا ') + '<b>' + n + '</b> ' + L('rows ', 'عنصر ') + L(c.also[1], c.also[0]) + ' ' + L('There is no way back.', 'ومفيش رجوع.') + '</p><label class="fld"><span>' + L('Type the word to confirm: ', 'اكتب الكلمة للتأكيد: ') + '<b>' + word + '</b></span><input id="clw" autocomplete="off" autocapitalize="off"></label><div class="acts"><button class="btn danger" id="clgo" disabled>' + L('Clear for good', 'امسح نهائي') + '</button><button class="btn ghost" id="clno">' + T('cancel') + '</button></div>');
    $('#clw').oninput = function () { $('#clgo').disabled = $('#clw').value.trim().toLowerCase() !== word; };
    $('#clno').onclick = closeSheet;
    $('#clgo').onclick = async function () {
      if ($('#clw').value.trim().toLowerCase() !== word) return; $('#clgo').disabled = true; var cnt = 0;
      try { snapshotFile(kind, rows); } catch (e) { toast(L('Could not save a backup copy first, so nothing was deleted.', 'مقدرتش أحفظ نسخة احتياطية الأول، فمفيش حاجة اتمسحت.')); $('#clgo').disabled = false; return; }
      var ok = await act(async function () { cnt = await Store.clearPage(kind); });
      if (ok) { closeSheet(); toast(L('Cleared ', 'اتمسح ') + cnt); } else $('#clgo').disabled = false;
    };
  }
  /* a write used to refetch all 25 tables; now only the tables the action actually touched */
  var TOUCH = null;
  function trackWrites() {
    if (window.__writeTracked) return; window.__writeTracked = 1;
    ['insert', 'update', 'remove'].forEach(function (k) { var f = Store[k]; Store[k] = function (t) { if (TOUCH) TOUCH[t] = 1; return f.apply(Store, arguments); }; });
    var ns = Store.noteSave; if (ns) Store.noteSave = function () { if (TOUCH) TOUCH.notifications = 1; return ns.apply(Store, arguments); };
    var rp = Store.rpc; if (rp) Store.rpc = function () { if (TOUCH) TOUCH['__rpc'] = 1; return rp.apply(Store, arguments); };
  }
  async function refreshTables(tabs) {
    var names = Object.keys(tabs || {}).filter(function (x) { return x !== '__rpc'; });
    if (!names.length || tabs['__rpc']) return load();
    await Promise.all(names.map(function (n) { return Store.list(n).then(function (rows) { D[n] = rows; }).catch(function () {}); }));
  }
  async function act(fn, okMsg) {
    try {
      trackWrites(); TOUCH = {}; var tabs;
      try { await fn(); } finally { tabs = TOUCH || {}; TOUCH = null; }
      await refreshTables(tabs); render(0); if (okMsg) toast(T(okMsg)); return true;
    } catch (e) { if (e && e.cancel) return false; toast(failMsg(e)); return false; }
  }

  /* ---------- panels ---------- */
  var EMPTY = function (kind) { return '<div class="empty e-' + (kind || ORDER[cur] || 'home') + '"><svg class="emptyeye" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="15" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="24" cy="24" r="6" fill="none" stroke="currentColor" stroke-width="1.4" opacity=".55"/></svg><div>' + EMPTYTXT(kind) + '</div></div>'; };
  function openLbl(n) { return I18N.lang === 'ar' ? (n ? 'Tasks مفتوحة: ' + n : 'مفيش Tasks مفتوحة') : (n === 0 ? 'No open tasks' : n + (n === 1 ? ' open task' : ' open tasks')); }
  function EMPTYTXT(kind) { var m = { home: ['All quiet. Nothing needs you.', 'هادي. مفيش حاجة محتاجاك.'], tasks: [(isMgr() ? 'No tasks here. Tap + to add one.' : 'No tasks here.'), 'مفيش مهام هنا.'], attend: ['No check-ins yet.', 'مفيش حضور متسجل لسه.'], leaves: ['No leave requests.', 'مفيش طلبات إجازة.'], clients: [(isMgr() ? 'No clients yet. Tap + to add one.' : 'No clients yet.'), 'مفيش عملاء لسه.'], expenses: ['No expenses yet.', 'مفيش مصروفات لسه.'], assets: ['No files yet. Tap New asset to add a link.', 'مفيش ملفات لسه. دوس ملف جديد وضيف لينك.'], resign: ['No resignations.', 'مفيش استقالات.'], materials: ['No clients yet. Admins add clients and their files here.', 'مفيش عملاء لسه. الأدمن بيضيف العملاء وملفاتهم هنا.'], me: ['Nothing here.', 'مفيش حاجة هنا.'],
    notifications: ['Nothing waiting. You are all caught up.', 'مفيش حاجة مستنياك. كله متابع.'],
    log: ['No decisions recorded yet.', 'مفيش قرارات متسجلة لسه.'],
    seen: ['Nobody has seen it yet.', 'لسه محدش شافه.'],
    notseen: ['Everyone has seen it.', 'كله شافه.'],
    prof: ['Nothing done yet.', 'لسه مفيش حاجة خلصت.'],
    chat: ['No messages yet. Say the first word.', 'مفيش رسايل لسه. ابدأ إنت.'],
    staff: ['No employees yet.', 'مفيش موظفين لسه.'],
    inbox: ['The inbox is empty.', 'الصندوق فاضي.'],
    salary: ['No salary is set yet.', 'المرتب لسه متحددش.'],
    points: ['No points yet this month.', 'مفيش نقاط الشهر ده لسه.'],
    attpresent: ['Nobody has checked in for this day.', 'محدش سجّل حضوره في اليوم ده.'],
    attabsent: ['Everyone checked in.', 'كله سجّل حضوره.'],
    atthist: ['No check-ins on your record yet.', 'مفيش حضور متسجل في سجلك لسه.'] }[kind || ORDER[cur] || 'home']; return m ? L(m[0], m[1]) : T('none'); }
  var ENNAME = { inbox: 'INBOX', staff: 'EMPLOYEES', history: 'HISTORY', expenses: 'EXPENSES', salary: 'SALARY', points: 'POINTS', assets: 'ASSETS', home: 'DASHBOARD', tasks: 'TASKS', attend: 'ATTENDANCE', leaves: 'LEAVES', clients: 'CLIENTS', materials: 'MATERIALS', chat: 'CHAT', resign: 'RESIGNATIONS', me: 'PROFILE' };
  var V = {};
  V.staff = staffView;
  /* قسم «الصندوق»: موديول مستقل بيرسم جوه العنصر ده (js/inbox.core.js + js/inbox.ui.js) */
  V.inbox = function () { return '<div id="ibxhost" class="ibx-host"></div>'; };
  V.home = function () {
    var myOpen = D.tasks.filter(taskOpenMine).length;
    var pend = D.leaves.filter(function (l) { return l.status === 'pending' && (isMgr() || l.user_id === me.id); }).length;
    var act = D.clients.filter(function (c) { return c.status === 'active'; }).length;
    var allOpen = D.tasks.filter(function (t) { return t.status !== 'done'; }).length;
    var need = isMgr() ? pend + D.expenses.filter(function (r) { return r.status === 'pending'; }).length + D.resignations.filter(function (r) { return r.status === 'pending'; }).length : 0;
    var used = D.leaves.filter(function (l) { return l.user_id === me.id && l.type === 'annual' && l.status !== 'rejected' && l.status !== 'cancelled'; }).reduce(function (a, l) { return a + (l.days || 0); }, 0);
    var tot = CFG.annualLeaveDays || 21, left = Math.max(0, tot - used);
    var h = '<h1>' + T('hi') + ' ' + esc((me.name || '').split(' ')[0]) + '</h1><button class="item" data-act="gsearch" style="margin:4px 0 14px;color:var(--mut)">' + L('Search tasks, clients, people, files', 'ابحث في المهام والعملاء والفريق والملفات') + '</button>' + '' + (function () { var mc = myCheckin(), off = (mc || !reqFor(cairoDay(Date.now()))); return '<button class="item" id="homeatt"' + (off ? ' disabled' : '') + ' style="margin:0 0 14px"><div class="t">' + (mc ? L('Checked in · ', 'تم تسجيل الحضور · ') + hm12(mc.check_in) : T('att.checkin')) + '</div><div class="m"><span>' + L('Today · Cairo', 'النهاردة · القاهرة') + '</span>' + (mc ? '<span>' + L('On the record', 'متسجل') + '</span>' : '') + '</div></button>'; })() + banners() + (isAdm() && pendReq() ? '<button class="item" data-act="accreq" style="margin:0 0 14px"><div class="t">' + T('acc.h') + ' <span class="cdot">' + pendReq() + '</span></div><div class="m"><span>' + T('acc.line') + '</span></div></button>' : '') + '<div class="grid">' +
      '<div class="kpi red"><b>' + (isMgr() ? need : myOpen) + '</b><span>' + (isMgr() ? T('k.pending') : T('k.tasks')) + '</span></div>' +
      '<div class="kpi"><b>' + (isMgr() ? allOpen : pend) + '</b><span>' + (isMgr() ? T('k.tasks') : T('k.leaves')) + '</span></div>' +
      '<div class="kpi"><b>' + act + '</b><span>' + T('k.clients') + '</span></div>' +
      '<div class="kpi"><b>' + left + '</b><span>' + T('k.balance') + ' (' + T('days') + ')</span></div></div>' + (isMgr() ? (function () { var t2 = attToday(); return '<button class="item row" data-act="attday" style="margin:0 0 14px"><div class="t">' + L('Today at work', 'النهاردة في الشغل') + '<div class="m"><span>' + L('Present ', 'حاضر ') + t2.present.length + (t2.late.length ? ' (' + L(t2.late.length + ' late', t2.late.length + ' منهم متأخر') + ')' : '') + '</span><span>' + L('Absent ', 'غايب ') + t2.absent.length + '</span></div></button>'; })() : '');
    var ev = [];
    D.tasks.forEach(function (t) { if (isMgr() || t.assigned_to === me.id || t.created_by === me.id) ev.push({ at: t.created_at, p: 'tasks', txt: t.title, who: t.assigned_to || t.created_by, st: t.status, k: 'st.' }); });
    D.leaves.forEach(function (l) { if (isMgr() || l.user_id === me.id) ev.push({ at: l.created_at, p: 'leaves', txt: T('lt.' + l.type) + ' · ' + l.days + ' ' + (I18N.lang === 'ar' ? T('dayn') : (Number(l.days) === 1 ? 'day' : 'days')), who: l.user_id, st: l.status, k: 'ls.' }); });
    D.resignations.forEach(function (r) { ev.push({ at: r.created_at, p: 'resign', txt: T('resign'), who: r.user_id, st: r.status, k: 'rs.' }); });
    ev.sort(function (a, b) { return (b.at || '').localeCompare(a.at || ''); });
    var att = D.tasks.filter(function (t) { return (isLate(t) || isSoon(t)) && (isMgr() || t.assigned_to === me.id || (t.team && !acked(t, me.id))); }).sort(function (x, y) { return x.due_date.localeCompare(y.due_date); }).slice(0, 5);
    if (att.length) h += '<h2>' + T('attn') + '</h2>' + att.map(function (t) { var l = isLate(t); return '<button class="item ' + (l ? 'late' : 'soon') + '" data-task="' + t.id + '"><div class="t">' + esc(t.title) + '</div><div class="m">' + pill(l ? 'urgent' : 'high', T(l ? 'overdue' : 'soon')) + '<span>' + (t.team ? T('whole') : esc(nameOf(t.assigned_to))) + '</span><span>' + I18N.date(t.due_date) + '</span></div></button>'; }).join('');
    if (isMgr()) { var ov = D.invoices.filter(function (v) { return v.status !== 'paid' && v.due_date && v.due_date < ymd(new Date()); }); if (ov.length) h += '<button class="item late" data-client="' + ov[0].client_id + '" style="margin-top:12px"><div class="t">' + L('Unpaid and overdue', 'فواتير متأخرة') + ': ' + money(ov.reduce(function (s, v) { return s + Number(v.amount || 0); }, 0)) + '</div><div class="m"><span>' + ov.length + ' ' + L('invoices', 'فواتير') + ' · ' + esc(clientName(ov[0].client_id)) + '</span></div></button>'; }
    if (isMgr()) h += '<button class="item" data-act="report" style="margin-top:12px"><div class="t">' + T('report') + '</div><div class="m"><span>' + T('rep.line') + '</span></div></button>';
    if (isAdm()) h += '<button class="item" data-act="actlog" style="margin-top:12px"><div class="t">' + T('actlog.h') + '</div><div class="m"><span>' + T('actlog.line') + '</span></div></button>';
    h += '<h2>' + T('recent') + '</h2>';
    var kinds = [['all', L('All', 'الكل')], ['tasks', L('Tasks', 'Tasks')], ['leaves', L('Leaves', 'الإجازات')], ['resign', L('Resignations', 'الاستقالات')]].filter(function (k) { return k[0] === 'all' || ev.some(function (e) { return e.p === k[0]; }); });
    if (kinds.length > 2) h += '<div class="chips">' + kinds.map(function (k) { return '<button class="chip' + (filters.act === k[0] ? ' on' : '') + '" data-f="act:' + k[0] + '">' + k[1] + '</button>'; }).join('') + '</div>';
    if (filters.act !== 'all') ev = ev.filter(function (e) { return e.p === filters.act; });
    h += ev.length ? ev.slice(0, 8).map(function (e) { return '<button class="item" data-go="' + e.p + '"><div class="t">' + esc(e.txt) + '</div><div class="m">' + pill(e.st, T(e.k + e.st)) + '<span>' + esc(nameOf(e.who)) + '</span><span>' + I18N.ago(e.at) + '</span></div></button>'; }).join('') : EMPTY();
    return h;
  };
  /* ---------- deadlines view for tasks ---------- */
  function viewBar() { return '<div class="chips"><button class="chip' + (filters.view === 'board' ? ' on' : '') + '" data-f="view:board">' + L('Board', 'اللوحة') + '</button><button class="chip' + (filters.view === 'deadlines' ? ' on' : '') + '" data-f="view:deadlines">' + L('Deadlines', 'المواعيد') + '</button></div>'; }
  function deadlines(rows) {
    var open = rows.filter(function (t) { return t.status !== 'done' && t.due_date; }).sort(function (a, b) { return a.due_date.localeCompare(b.due_date); });
    if (!open.length) return EMPTY();
    var today = ymd(new Date()), tom = ymd(new Date(Date.now() + 864e5)), groups = [], idx = {};
    open.forEach(function (t) {
      var k = t.due_date < today ? 'late' : t.due_date; if (!(k in idx)) { idx[k] = groups.length; groups.push({ k: k, rows: [] }); } groups[idx[k]].rows.push(t);
    });
    var wd = function (d) { return new Date(d + 'T12:00:00').toLocaleDateString(I18N.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'short' }); };
    return groups.map(function (g) {
      var lbl = g.k === 'late' ? L('Overdue', 'متأخرة') : g.k === today ? L('Today', 'النهارده') : g.k === tom ? L('Tomorrow', 'بكرة') : wd(g.k);
      return '<div class="dl' + (g.k === 'late' ? ' late' : g.k === today ? ' today' : '') + '"><h2>' + lbl + '<em>' + g.rows.length + '</em></h2>' + g.rows.map(function (t) {
        return '<button class="item dlrow" data-task="' + t.id + '"><span class="dlbar"></span><div><div class="t">' + esc(t.title) + '</div><div class="m">' + (t.client_id ? '<span>' + esc(clientName(t.client_id)) + '</span>' : '') + '<span>' + (t.team ? T('whole') : esc(nameOf(t.assigned_to))) + '</span>' + (g.k === 'late' ? '<span>' + I18N.date(t.due_date) + '</span>' : '') + ckChip(t) + '</div></div></button>';
      }).join('') + '</div>';
    }).join('');
  }
  var BOARD_PAGE = 60, boardShown = BOARD_PAGE, BOARD_FIRST = 8;
  /* v144: how long a task gets, on the card. The v142 layer called taskDurationLabel and never
     defined it, so every card threw a ReferenceError and the board never painted at all. Arabic
     counts the way the team says it (يوم، يومين، أيام), and a task with no estimate falls back to
     the due date the card used to show. */
  function durWord(n, hours) {
    n = Number(n) || 0;
    if (hours) return L(n === 1 ? '1 hour' : n + ' hours', n === 1 ? 'ساعة' : n === 2 ? 'ساعتين' : n <= 10 ? n + ' ساعات' : n + ' ساعة');
    return L(n === 1 ? '1 day' : n + ' days', n === 1 ? 'يوم' : n === 2 ? 'يومين' : n <= 10 ? n + ' أيام' : n + ' يوم');
  }
  function taskDurationLabel(t) {
    if (!t) return '';
    var v = t.estimate_value, n = Number(v);
    if (v == null || v === '' || !isFinite(n) || n <= 0) return t.due_date ? '<span>' + I18N.date(t.due_date) + '</span>' : '';
    return '<span>' + esc(durWord(n, t.estimate_unit === 'hours')) + '</span>';
  }
  /* one card's markup, so the board can paint the first screenful and fill the rest after paint */
  function taskCard(t) {
    var late = isLate(t), soon = isSoon(t);
    return '<button class="item note ' + (late ? 'nr' : t.status === 'done' ? 'ng' : t.status === 'in_progress' ? 'nb2' : 'ny') + '" data-task="' + t.id + '"><div class="t">' + esc(t.title) + '</div>' + (t.description ? '<p class="nd">' + esc(String(t.description).slice(0, 70)) + '</p>' : '') + '<div class="m">' + pill(t.status, T('st.' + t.status)) + (t.points_value != null ? '<span class="pill pnum" dir="ltr">+' + Number(t.points_value) + '</span>' : '') + (late ? pill('urgent', T('overdue')) : soon ? pill('high', T('soon')) : '') + taskDurationLabel(t) + ckChip(t) + chgTag(t) + '</div>' + (t.client_id || (isMgr() && scope === 'all' && t.assigned_to) ? '<div class="nf">' + (t.client_id ? clientChip(t.client_id) : '') + (isMgr() && scope === 'all' && t.assigned_to ? '<span>' + esc((nameOf(t.assigned_to) || '').split(' ')[0]) + '</span>' : '') + '</div>' : '') + '</button>';
  }
  V.tasks = function () {
    var rows = D.tasks.filter(function (t) { return (isMgr() && scope === 'all') || taskMine(t); }).filter(function (t) { return filters.tasks === 'all' || t.status === filters.tasks; });
    var po = { urgent: 0, high: 1, normal: 2, low: 3 };
    rows.sort(function (a, b) { return (a.status === 'done') - (b.status === 'done') || po[a.priority] - po[b.priority] || (a.due_date || '9').localeCompare(b.due_date || '9'); });
    var h = '<h1>' + T('tasks') + '</h1>' + scopeBar() + chipBar('tasks', ['todo', 'in_progress', 'done'], 'st.');
    h += viewBar();
    if (filters.view === 'deadlines') return h + deadlines(rows);
    var vis = rows.slice(0, boardShown);
    V.lastBoard = vis;
    h += vis.length ? '<div class="board" id="boardgrid">' + vis.slice(0, BOARD_FIRST).map(taskCard).join('') + '</div>' : EMPTY();
    if (rows.length > vis.length) h += '<div class="acts"><button class="btn ghost" data-more="1">' + L('Show more', 'عرض المزيد') + ' (' + (rows.length - vis.length) + ')</button></div>';
    if (me.role === 'admin' && D.tasks.length) h += '<div class="acts" style="margin-top:18px"><button class="btn ghost danger" data-act="clr:tasks">' + L('Clear all tasks', 'مسح كل الـ Tasks') + '</button></div>';
    return h;
  };
  /* formatters built once: these run per task card on every board render */
  var DF_HM = null, DF_CAIRO_DAY = null, DF_HM24 = null;
  try { DF_HM = { ar: new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }), en: new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }) }; } catch (e) { DF_HM = null; }
  /* ---------- the Cairo clock (v145) ----------
     Every attendance time is read and drawn in Cairo, whatever zone the device is set to. Intl with
     the real zone is the source of truth, so a change to Egypt's rules is picked up without a code
     change; it is probed once here, because some builds ship without the IANA database and throw
     for any zone. The old fallbacks then quietly used the device clock, which is how a check-in at
     09:22 Cairo came out as 07:22 on a UTC machine and was then judged on time against a 09:00
     start. When the probe fails the zone is computed from Egypt's own rule: UTC+2, and one hour more
     from the last Friday of April 00:00 to the last Thursday of October 24:00. */
  var CAIRO_F = (function () {
    try {
      var f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
      if (f.format(new Date(Date.UTC(2026, 0, 1, 10, 0))) === '12:00' && f.format(new Date(Date.UTC(2026, 6, 1, 10, 0))) === '13:00') return f;
    } catch (e) {}
    return null;
  })();
  function cairoShift(ms) {
    var y = new Date(ms).getUTCFullYear();
    var a = new Date(Date.UTC(y, 3, 30)), o = new Date(Date.UTC(y, 9, 31));
    var start = Date.UTC(y, 3, 30 - ((a.getUTCDay() + 2) % 7), 0, 0) - 120 * 60000;          /* last Friday of April, 00:00 local */
    var end = Date.UTC(y, 9, 31 - ((o.getUTCDay() + 3) % 7) + 1, 0, 0) - 180 * 60000;       /* last Thursday of October, 24:00 local */
    return (ms >= start && ms < end) ? 180 : 120;
  }
  function cairoParts(ms) {
    var t = (ms instanceof Date) ? ms.getTime() : (typeof ms === 'number' ? ms : new Date(ms).getTime());
    if (!isFinite(t)) return { day: '', hm: '', mins: 0 };
    if (CAIRO_F) {
      var o = {}, parts = CAIRO_F.formatToParts(new Date(t));
      parts.forEach(function (x) { o[x.type] = x.value; });
      var h = (+o.hour) % 24;
      return { day: o.year + '-' + o.month + '-' + o.day, hm: ('0' + h).slice(-2) + ':' + o.minute, mins: h * 60 + (+o.minute) };
    }
    var d = new Date(t + cairoShift(t) * 60000), p2 = function (n) { return ('0' + n).slice(-2); };
    return { day: d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()), hm: p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()), mins: d.getUTCHours() * 60 + d.getUTCMinutes() };
  }
  function hm(s) { try { if (DF_HM) return DF_HM[I18N.lang === 'ar' ? 'ar' : 'en'].format(new Date(s)); } catch (e) {} return new Date(s).toLocaleTimeString(I18N.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit' }); }
  function cairoDay(ms) { return cairoParts(ms).day; }
  function myCheckin() { var d = cairoDay(Date.now()); return D.attendance.filter(function (r) { return r.user_id === me.id && cairoDay(r.check_in) === d; })[0]; }
  /* the line under the check-in button. One builder, so the page and the press handler print
     exactly the same thing. */
  function attLine(r) {
    if (!r || !r.check_in) return '';
    var lm = lateMin(r.check_in, cairoDay(r.check_in));
    return L('You checked in at ', 'سجّلت حضورك الساعة ') + '<span>' + hm12(r.check_in) + '</span>' + (lm === null ? '' : ' · <b style="color:' + (lm > 0 ? 'var(--red)' : 'var(--ash)') + '">' + (lm > 0 ? L(lm + ' min late', 'متأخر ' + lm + ' دقيقة') : L('On time', 'في الميعاد')) + '</b>');
  }
  var attDay = null, reqDay = null;
  function cairoOffMin() { return cairoShift(Date.now()); }
  function cairoAt(day, hm) { var o = cairoOffMin(), s = o < 0 ? '-' : '+', v = Math.abs(o); return day + 'T' + (hm || '09:00') + ':00' + s + ('0' + Math.floor(v / 60)).slice(-2) + ':' + ('0' + (v % 60)).slice(-2); }
  function reqFor(day) { var r = (D.attendance_required || []).filter(function (x) { return x.day === day; })[0]; return r ? String(r.required_time) : null; }
  function hmMins(t) { if (!t) return null; var p = String(t).split(':'); return (+p[0]) * 60 + (+p[1]); }
  function cairoMins(ms) { return cairoParts(ms).mins; }
  function hm24(s) { return cairoParts(s).hm; }
  function to12(t) {
    if (!t) return '';
    var p = String(t).split(':'); var h = +p[0] || 0, m = p[1] || '00';
    var ap = h >= 12 ? L('PM', 'م') : L('AM', 'ص'); var hh = h % 12; if (hh === 0) hh = 12;
    return ('0' + hh).slice(-2) + ':' + String(m).slice(0, 2) + ' ' + ap;
  }
  function from12(v) {
    var s0 = String(v || '').toLowerCase().replace(/\s+/g, ' ');
    var ap = null;
    if (s0.indexOf('م') > -1 || /(^|[^a-z])pm/.test(s0) || s0.indexOf('p.m') > -1) ap = 'pm';
    else if (s0.indexOf('ص') > -1 || /(^|[^a-z])am/.test(s0) || s0.indexOf('a.m') > -1) ap = 'am';
    var d = s0.replace(/[^0-9:]/g, '');
    var m = d.match(/^([0-9]{1,2}):([0-9]{2})$/);
    if (!m) return null;
    var h = +m[1], mi = +m[2];
    if (mi > 59 || h > 23) return null;
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    return ('0' + h).slice(-2) + ':' + ('0' + mi).slice(-2);
  }
  function hm12(ms) { return to12(hm24(ms)); }
  function lateMin(checkIn, day) { var req = hmMins(reqFor(day)); if (req === null) return null; var m = cairoMins(checkIn) - req; return m > 0 ? m : 0; }
  /* one definition of "the team" for every screen: people who work here (managers included),
     never the two admins, never a disabled account */
  function teamPeople() { return profiles.filter(function (p) { return p.role !== 'admin' && !p.disabled_at; }); }
  function staffOnly() { return teamPeople(); }
    function attToday() {
    var d = cairoDay(Date.now()), stf = staffOnly(), first = {};
    D.attendance.filter(function (r) { return cairoDay(r.check_in) === d; }).forEach(function (r) { if (!first[r.user_id] || r.check_in < first[r.user_id].check_in) first[r.user_id] = r; });
    var here = stf.filter(function (p) { return first[p.id]; });
    var late = here.filter(function (p) { var l = lateMin(first[p.id].check_in, d); return l !== null && l > 0; });
    return { day: d, first: first, present: here, late: late, absent: stf.filter(function (p) { return !first[p.id]; }), staff: stf };
  }
  function attDaySheet() {
    var t = attToday(), nm = function (p) { return '<button class="item" data-staff="' + p.id + '"><div class="t">' + esc(p.name || p.email) + '</div><div class="m">' + (t.first[p.id] ? '<span>' + hm12(t.first[p.id].check_in) + '</span>' : '') + '</div></button>'; };
    var sec = function (title, arr, empty) { return '<h2>' + title + ' · ' + arr.length + '</h2>' + (arr.length ? arr.map(nm).join('') : '<p class="m" style="color:var(--mut);margin:4px 0 12px">' + empty + '</p>'); };
    openSheet('<h2>' + L('Today at work', 'النهاردة في الشغل') + '</h2><p class="sub">' + I18N.date(t.day + 'T12:00:00') + '</p>' +
      sec(L('Late', 'متأخر'), t.late, L('Nobody late.', 'مفيش حد متأخر.')) + sec(L('Present', 'حاضر'), t.present.filter(function (p) { return t.late.indexOf(p) < 0; }), L('Nobody yet.', 'لسه محدش.')) + sec(L('Absent', 'غايب'), t.absent, L('Everyone is in.', 'كله حاضر.')));
  }
V.attend = function () {
    var mine = myCheckin();
    var today = cairoDay(Date.now()), reqToday = reqFor(today), lm = mine ? lateMin(mine.check_in, today) : null;
    var h = '<h1>' + T('attend') + '</h1><div class="card" style="text-align:center">' +
      (reqToday ? '<div style="color:var(--ash)">' + L('Check-in time today · Cairo', 'ميعاد حضور النهاردة · القاهرة') + '</div><div style="font:800 44px Archivo;margin:8px 0 16px">' + to12(reqToday) + '</div>'
        : '<h2 style="margin-top:0">' + L('No check-in time set for today', 'ميعاد اليوم لسه متحددش') + '</h2><p class="sub">' + L('You can check in now. Lateness is counted only when a time is set.', 'تقدر تسجّل حضورك. مش هنحسب تأخير من غير ميعاد محدد.') + '</p>') +
      '<button class="btn ' + (isMgr() ? 'ghost' : 'big') + '" id="attbtn"' + (mine || !reqFor(cairoDay(Date.now())) ? ' disabled' : '') + '>' + (mine ? L('Checked in', 'تم تسجيل الحضور') : T('att.checkin')) + '</button>' +
      (!mine && !reqFor(cairoDay(Date.now())) ? '<p class="m" style="color:var(--mut);margin:8px 0 0">' + L('The admins have not set today\'s time yet. Check-in opens when they do.', 'الإدارة لسه محددتش ميعاد النهاردة. الحضور بيفتح أول ما تحدد.') + '</p>' : '') +
      '<div id="attwhen" style="margin-top:12px;color:var(--ash)"' + (mine ? '' : ' hidden') + '>' + (mine ? attLine(mine) : '') + '</div></div>';
    if (isMgr()) {
      var days = []; for (var i = 0; i < 14; i++) days.push(cairoDay(Date.now() - i * 864e5));
      if (!attDay || days.indexOf(attDay) < 0) attDay = days[0];
      if (!reqDay) reqDay = attDay;
      var staff = staffOnly(), rows = D.attendance.filter(function (r) { return cairoDay(r.check_in) === attDay; });
      var first = {}; rows.forEach(function (r) { if (!first[r.user_id] || r.check_in < first[r.user_id].check_in) first[r.user_id] = r; });
      var here = staff.filter(function (p) { return first[p.id]; }), away = staff.filter(function (p) { return !first[p.id]; });
      var pc = staff.length ? Math.round(here.length / staff.length * 100) : 0;
      if (isAdm() && away.length && attDay === cairoDay(Date.now())) h += '<button class="btn" data-act="attall" style="margin:0 0 12px">' + L('Mark everyone present', 'حضّر الكل') + (away.length ? ' · ' + away.length : '') + '</button>';
      h += '<h2>' + L('Roll call', 'كشف الحضور') + '</h2><select id="attd" style="margin-bottom:10px">' + days.map(function (d) { return '<option value="' + d + '"' + (d === attDay ? ' selected' : '') + '>' + I18N.date(d + 'T12:00:00') + '</option>'; }).join('') + '</select>' +
        '<p class="sub" style="margin:0 0 10px">' + (reqFor(attDay) ? L('Required ', 'المطلوب ') + to12(reqFor(attDay)) : L('No time set for this day', 'مفيش ميعاد محدد لليوم ده')) + '</p>' +
        (isAdm() ? '<div class="card"><h2 style="margin-top:0">' + L('Check-in time', 'ميعاد الحضور') + '</h2>' +
          '<label class="fld"><span>' + L('Day', 'اليوم') + '</span><input type="date" id="reqday" dir="ltr" value="' + reqDay + '"></label>' +
          '<p class="sub" style="margin:-6px 0 12px">' + I18N.date(reqDay + 'T12:00:00') + ' · ' + L('Cairo time', 'توقيت القاهرة') + '</p>' +
          '<label class="fld"><span>' + L('Time', 'الميعاد') + '</span><input type="text" id="reqtime" inputmode="text" autocomplete="off" placeholder="' + L('e.g. 6:00 pm', 'مثال 6:00 م') + '" dir="ltr" style="font:800 30px Archivo" value="' + (reqFor(reqDay) ? to12(reqFor(reqDay)) : '') + '"></label>' +
          '<button class="btn big" id="reqsave">' + L('Save time', 'حفظ الميعاد') + '</button>' +
          '<p class="sub" style="margin:12px 0 0">' + L('Applies to the day above. Changes are written to the activity log.', 'الميعاد بيتطبق على اليوم اللي فوق. التغيير بيتسجل في سجل النشاط.') + '</p></div>' : '') +
        '<div class="card"><div class="row"><b>' + L('Attendance', 'نسبة الحضور') + ' · ' + L('the team', 'الفريق') + '</b><span dir="ltr"><b>' + pc + '%</b> · ' + here.length + ' / ' + staff.length + '</span></div><div class="bar"><i style="width:' + pc + '%"></i></div><p class="m" style="color:var(--mut);margin:8px 0 0">' + L('Counts everyone who works here: ' + staff.length + ' people, without the admins.', 'بيتحسب كل اللي بيشتغل هنا: ' + staff.length + ' شخص، من غير الأدمن.') + '</p></div>' +
        '<h2>' + L('Attended', 'حضروا') + ' (' + here.length + ')</h2>' + (here.length ? here.map(function (p) { var l = lateMin(first[p.id].check_in, attDay); return '<div class="card row"><b>' + esc(p.name || p.email) + '</b>' + (l === null ? '' : pill(l > 0 ? 'urgent' : 'done', l > 0 ? L(l + ' min late', 'متأخر ' + l + ' دقيقة') : L('On time', 'في الميعاد'))) + '<span>' + hm12(first[p.id].check_in) + '</span></div>'; }).join('') : EMPTY('attpresent')) +
        '<h2>' + L('Did not attend', 'ما حضروش') + ' (' + away.length + ')</h2>' + (away.length ? away.map(function (p) { return '<div class="card row"><b>' + esc(p.name || p.email) + '</b><span style="color:var(--ash)">-</span></div>'; }).join('') : EMPTY('attabsent'));
    } else {
      var my = D.attendance.filter(function (r) { return r.user_id === me.id; }).sort(function (a, b) { return b.check_in.localeCompare(a.check_in); }).slice(0, 40);
      h += '<h2>' + T('att.hist') + '</h2>' + (my.length ? my.map(function (r) { return '<div class="item" style="cursor:default"><div class="t">' + I18N.date(r.check_in) + '</div><div class="m"><span>' + hm12(r.check_in) + '</span>' + pill('done', T('att.in')) + '</div></div>'; }).join('') : EMPTY('atthist'));
    }
    h += '<div style="height:190px"></div>';
    if (me.role === 'admin' && D.attendance.length) h += '<div class="acts" style="margin-top:18px"><button class="btn ghost danger" data-act="clr:attendance">' + L('Clear attendance record', 'مسح سجل الحضور') + '</button></div>';
    return h;
  };
  V.leaves = function () {
    var used = {}; D.leaves.filter(function (l) { return l.user_id === me.id && l.status !== 'rejected' && l.status !== 'cancelled'; }).forEach(function (l) { used[l.type] = (used[l.type] || 0) + (l.days || 0); });
    var tot = CFG.annualLeaveDays || 21, u = used.annual || 0;
    var h = '<h1>' + T('leaves') + '</h1><div class="card"><div class="row"><b>' + T('lt.annual') + '</b><span>' + Math.max(0, tot - u) + ' ' + T('balance.of') + ' ' + tot + ' ' + T('days') + '</span></div><div class="bar"><i style="width:' + Math.min(100, u / tot * 100) + '%"></i></div><small style="color:var(--ash)">' + u + ' ' + T('days') + ' ' + T('used') + (used.sick ? ' · ' + T('lt.sick') + ' ' + used.sick : '') + (used.unpaid ? ' · ' + T('lt.unpaid') + ' ' + used.unpaid : '') + (used.emergency ? ' · ' + T('lt.emergency') + ' ' + used.emergency : '') + '</small></div>';
    var rows = mineOrAll(D.leaves).filter(function (l) { return filters.leaves === 'all' || l.status === filters.leaves; });
    h += '<h2>' + T('cal.h') + '</h2>' + leaveCal() + '<h2>' + T('leaves') + '</h2>';
    h += scopeBar() + chipBar('leaves', ['pending', 'approved', 'rejected', 'cancelled'], 'ls.');
    h += rows.length ? rows.map(function (l) { return '<button class="item" data-leave="' + l.id + '"><div class="t">' + T('lt.' + l.type) + ' · ' + l.days + ' ' + (I18N.lang === 'ar' ? T('dayn') : (Number(l.days) === 1 ? 'day' : 'days')) + '</div><div class="m">' + pill(l.status, T('ls.' + l.status)) + '<span dir="ltr">' + I18N.date(l.start_date) + ' → ' + I18N.date(l.end_date) + '</span>' + (scope === 'all' && isMgr() ? '<span>' + esc(nameOf(l.user_id)) + '</span>' : '') + chgTag(l) + '</div></button>'; }).join('') : EMPTY();
    return h;
  };
  V.clients = function () {
    var q = filters.q.toLowerCase();
    var rows = D.clients.filter(function (c) { return (filters.clients === 'all' || c.status === filters.clients) && (!q || [c.name, c.contact, c.phone, c.email].join(' ').toLowerCase().indexOf(q) > -1); });
    var h = '<h1>' + T('clients') + '</h1><input id="q" type="search" placeholder="' + T('search') + '" value="' + esc(filters.q) + '" style="margin-bottom:10px">' + chipBar('clients', ['lead', 'active', 'paused', 'closed'], 'cs.');
    h += rows.length ? rows.map(function (c) { return '<button class="item" data-client="' + c.id + '"><div class="t">' + esc(c.name) + '</div><div class="m">' + pill(c.status, T('cs.' + c.status)) + (c.contact ? '<span>' + esc(c.contact) + '</span>' : '') + (c.phone ? '<span dir="ltr">' + esc(c.phone) + '</span>' : '') + chgTag(c) + '</div><div class="cmeta"><div class="avs">' + membersOf(c.id).slice(0, 5).map(avatar).join('') + '</div><span>' + openLbl(D.tasks.filter(function (t) { return t.client_id === c.id && t.status !== 'done'; }).length) + '</span></div></button>'; }).join('') : EMPTY();
    return h;
  };

  /* ---------- client materials: photo / video / link cards. Admins add and remove, everyone else only views ---------- */
  function matHost(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }
  function matGuess(u) {
    if (/\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i.test(u)) return 'photo';
    if (/(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|instagram\.com\/(reel|tv)|\.(mp4|mov|webm)(\?|#|$))/i.test(u)) return 'video';
    return 'link';
  }
  function matThumb(m) {
    var u = m.url || '', id;
    if ((id = (u.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/)([\w-]{11})/) || [])[1])) return 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg';
    if ((id = (u.match(/drive\.google\.com\/file\/d\/([\w-]+)/) || u.match(/drive\.google\.com\/(?:open|uc)\?[^#]*id=([\w-]+)/) || [])[1])) return 'https://drive.google.com/thumbnail?id=' + id + '&sz=w480';
    if (m.kind === 'photo' && /\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i.test(u)) return u;
    return '';
  }
  var MATICON = { photo: '<rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="10.5" r="1.6"/><path d="M4 17l5-4.5 3.5 3L16 12l4.5 4.5"/>', video: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9.5v5l4.5-2.5z"/>', link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>' };
  function matIcon(k) { return '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + MATICON[k] + '</svg>'; }
  function matKindLbl(k) { return k === 'photo' ? L('Photo', 'صورة') : k === 'video' ? L('Video', 'فيديو') : L('Link', 'رابط'); }
  var PLAT = {
    tiktok: { l: 'TikTok', p: 'M14 3v9.2a3.6 3.6 0 1 1-3-3.55V6.1a6.1 6.1 0 1 0 5.6 6.08V8.4a6.4 6.4 0 0 0 3.4 1V7a3.7 3.7 0 0 1-3-1.5A4.2 4.2 0 0 1 16 3z' },
    facebook: { l: 'Facebook', p: 'M14.5 9H17V6h-2.5C12.6 6 11 7.6 11 9.5V11H9v3h2v7h3v-7h2.3l.7-3H14V9.6c0-.4.2-.6.5-.6z' },
    instagram: { l: 'Instagram', p: 'M7.5 3.5h9A4 4 0 0 1 20.5 7.5v9a4 4 0 0 1-4 4h-9a4 4 0 0 1-4-4v-9a4 4 0 0 1 4-4zm4.5 4.6a3.9 3.9 0 1 0 0 7.8 3.9 3.9 0 0 0 0-7.8zm5-1.1a.9.9 0 1 0 0 1.8.9.9 0 0 0 0-1.8z' }
  };
  function socialsOf(cid) { return matsOf(cid).filter(function (m) { return m.kind === 'social'; }); }
  function platIcon(key) {
    var d = PLAT[key];
    if (d) return '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="' + d.p + '"/></svg>';
    return '<b style="font:800 13px Archivo">' + esc(String(key || '?').slice(0, 2).toUpperCase()) + '</b>';
  }
  function platformBlock(c) {
    var rows = socialsOf(c.id), by = {};
    rows.forEach(function (r) { by[String(r.title || '').toLowerCase()] = r; });
    var order = ['tiktok', 'facebook', 'instagram'];
    rows.forEach(function (r) { var k = String(r.title || '').toLowerCase(); if (order.indexOf(k) < 0) order.push(k); });
    var known = order.filter(function (k) { return by[k] || PLAT[k]; });
    var h = '<h2>' + L('Platforms', 'المنصات') + '</h2><div class="pick">' + known.map(function (k) {
      var r = by[k], lbl = (PLAT[k] ? PLAT[k].l : r.title);
      var ic = PLAT[k] ? platIcon(k) : '';
      if (r) return '<a class="pk on" href="' + esc(r.url) + '" target="_blank" rel="noopener" title="' + esc(lbl) + '">' + ic + '<span>' + esc(lbl) + '</span></a>';
      return '<button class="pk' + (isAdm() ? '' : ' off') + '"' + (isAdm() ? ' data-plat="' + k + '"' : ' disabled') + '>' + ic + '<span>' + esc(lbl) + '</span></button>';
    }).join('') + (isAdm() ? '<button class="pk" data-plat="__new"><b style="font:800 18px Archivo">+</b><span>' + L('Add platform', 'ضيف منصة') + '</span></button>' : '') + '</div>';
    if (isAdm()) h += '<div id="platadd" hidden style="margin-top:10px"><label class="fld"><span>' + L('Platform', 'المنصة') + '</span><input id="plname" placeholder="' + L('e.g. LinkedIn', 'مثال: LinkedIn') + '" maxlength="40"></label><label class="fld"><span>' + L('Link', 'اللينك') + '</span><input id="plurl" dir="ltr" inputmode="url" placeholder="https://..." maxlength="600"></label><button class="btn" id="plsave">' + T('save') + '</button></div>';
    return h;
  }
  function bindPlatforms(c, cid) {
    [].slice.call(document.querySelectorAll('#sheetin [data-plat]')).forEach(function (b) {
      b.onclick = function () {
        var k = b.dataset.plat;
        if (k === '__new') { $('#platadd').hidden = false; $('#plname').focus(); return; }
        $('#platadd').hidden = false; $('#plname').value = (PLAT[k] ? PLAT[k].l : k); $('#plurl').focus();
      };
    });
    var sv = $('#plsave'); if (!sv) return;
    sv.onclick = function () {
      if (!SQL16) { toast(L('Platform links need the activation step first.', 'لينكات المنصات محتاجة خطوة التفعيل الأول.')); return; }
      var nm = $('#plname').value.trim(), u = $('#plurl').value.trim();
      if (!nm) return $('#plname').focus();
      if (!goodUrl(u)) return $('#plurl').focus();
      var row = socialsOf(cid).filter(function (r) { return String(r.title || '').toLowerCase() === nm.toLowerCase(); })[0];
      act(function () { return row ? Store.update('client_materials', row.id, { url: u, title: nm }) : Store.insert('client_materials', { client_id: cid, kind: 'social', title: nm.slice(0, 40), url: u }); }).then(function () { var y = $('#sheet').scrollTop; clientDetail(cid); $('#sheet').scrollTop = y; });
    };
  }
  function matsOf(cid) { return (D.client_materials || []).filter(function (m) { return m.client_id === cid; }); }
  var SIGN = {}, matView = null;
  function matSrc(m) { return m.path ? (SIGN[m.path] && SIGN[m.path].exp > Date.now() ? SIGN[m.path].url : '') : m.url; }
  function matCard(m, adm) {
    var th = m.path ? '' : matThumb(m), isF = !!m.path, vid = isF && /^video\//.test(m.mime || ''), src = matSrc(m);
    var media = isF && src ? (vid ? '<video src="' + esc(src) + '#t=0.1" preload="metadata" muted playsinline></video>' : '<img src="' + esc(src) + '" alt="" referrerpolicy="no-referrer">') : (th ? '<img src="' + esc(th) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : '');
    var kind = m.kind;
    return '<div class="mcard"><a class="mtile" ' + (isF ? 'data-mpath="' + esc(m.path) + '" data-mvid="' + (vid ? 1 : 0) + '" href="' + (src ? esc(src) : '#') + '"' : 'href="' + esc(m.url) + '"') + ' target="_blank" rel="noopener noreferrer"><span class="mth">' + matIcon(kind) + media + '</span><b>' + esc(m.title) + '</b><small>' + matKindLbl(kind) + ' · ' + (isF ? (m.bytes ? '<i dir="ltr">' + (m.bytes > 1048576 ? (m.bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(m.bytes / 1024)) + ' KB') + '</i>' : L('File', 'ملف')) : '<i dir="ltr">' + esc(matHost(m.url)) + '</i>') + '</small></a>' + (adm ? '<button type="button" class="mdel" data-mdel2="' + m.id + '" aria-label="' + T('delete') + '">×</button>' : '') + '</div>';
  }
  async function matSign(ms) {
    var need = ms.filter(function (m) { return m.path && !(SIGN[m.path] && SIGN[m.path].exp > Date.now() + 60000); }).map(function (m) { return m.path; });
    if (!need.length) return;
    try { var r = await Store.files.signed(need); Object.keys(r).forEach(function (k) { SIGN[k] = { url: r[k], exp: Date.now() + 50 * 60000 }; }); } catch (e) {}
  }
  var USAGE = null;
  function fmtB(b) { b = Number(b) || 0; return b >= 1073741824 ? (b / 1073741824).toFixed(2) + ' GB' : b >= 1048576 ? (b / 1048576).toFixed(b >= 10485760 ? 0 : 1) + ' MB' : Math.max(0, Math.round(b / 1024)) + ' KB'; }
  function meterRow(label, used, limMB) {
    var lim = limMB * 1048576, pc = Math.min(100, used / lim * 100), warn = pc >= 80;
    return '<div class="umt' + (warn ? ' warn' : '') + '"><div class="umh"><span>' + label + '</span><b dir="ltr">' + fmtB(used) + ' / ' + (limMB >= 1024 ? (limMB / 1024) + ' GB' : limMB + ' MB') + '</b></div><i class="umb"><u style="width:' + Math.max(pc > 0 ? 1.5 : 0, pc).toFixed(1) + '%"></u></i>' + (warn ? '<small>' + (pc >= 100 ? L('Full. Uploads will fail until space is freed or the plan is upgraded.', 'خلص. الرفع هيفشل لحد ما تفضي مساحة أو تغيّر الباقة.') : L('Almost full. Delete old files or upgrade the plan.', 'قربت تخلص. امسح ملفات قديمة أو غيّر الباقة.')) + '</small>' : '') + '</div>';
  }
  function meterHtml() {
    var C = window.CRM_CONFIG || {};
    if (!USAGE) return '<div id="umeter" class="umeter"></div>';
    return '<div id="umeter" class="umeter">' + meterRow(L('File storage', 'مساحة الملفات'), USAGE.files_bytes, C.storageLimitMB || 1024) + meterRow(L('Database', 'قاعدة البيانات'), USAGE.db_bytes, C.dbLimitMB || 500) + '<p class="sub umnote">' + L('Free plan limits. Used space is counted from what is really stored.', 'حدود الباقة المجانية. المساحة المستخدمة محسوبة من الملفات الفعلية.') + '</p></div>';
  }
  function meterLoad(force) {
    if (!force && USAGE && Date.now() - USAGE.t < 30000) return;
    Store.usage().then(function (u) { USAGE = u; USAGE.t = Date.now(); var el = $('#umeter'); if (el) el.outerHTML = meterHtml(); }).catch(function () {});
  }
  /* ---------- chat: one private thread per employee, shared with the admins ---------- */
  var chatView = null;
  function chatBadge() { return isAdm() ? profiles.filter(function (p) { return p.role !== 'admin'; }).reduce(function (a, p) { return a + chatUnread(p.id); }, 0) : chatUnread(me.id); }
  /* v114: fixed chat bubble on the main screen */
  function searchFab() { var b = $('#searchfab'); if (b) b.hidden = !(inPanel && ORDER[cur] !== 'chat'); }
  function chatFab() { var b = $('#chatfab'); if (!b) return; var on = inPanel && ORDER[cur] !== 'chat'; b.hidden = !on; var n = on ? chatBadge() : 0, e = $('#chatfabn'); e.hidden = !n; e.textContent = n > 9 ? '9+' : n; }
  function seenMap() { try { return JSON.parse(localStorage.getItem('crm.chatseen.' + me.id) || '{}'); } catch (e) { return {}; } }
  function threadMsgs(uid) { return (D.chat_messages || []).filter(function (m) { return m.thread_user === uid; }).sort(function (a, b) { return a.created_at.localeCompare(b.created_at); }); }
  function chatUnread(uid) { var seen = seenMap()[uid] || ''; return threadMsgs(uid).filter(function (x) { return x.sender !== me.id && x.created_at > seen; }).length; }
  function chatOwner() { return isAdm() ? chatView : me.id; }
  function bubbles(uid) {
    var ms = threadMsgs(uid);
    if (!ms.length) return '<div class="chempty">' + (isAdm() ? L('No messages yet. Write first if you like.', 'مفيش رسائل لسه. ابدأ إنت لو حابب.') : L('Write to the admins here. Only you and the admins can see this chat.', 'اكتب للأدمنز هنا. إنت والأدمنز بس اللي بيشوفوا الشات ده.')) + '</div>';
    return ms.map(function (m) { var mine = m.sender === me.id; return '<div class="cb ' + (mine ? 'me' : 'th') + '"><small>' + (mine ? '' : esc(nameOf(m.sender)) + ' · ') + I18N.ago(m.created_at) + '</small><p>' + esc(m.body) + '</p></div>'; }).join('');
  }
  function threadHtml(uid) { return '<div id="chmsgs" class="chmsgs">' + bubbles(uid) + '</div><div class="row chrow"><input id="chin" maxlength="2000" autocomplete="off" placeholder="' + L('Write a message', 'اكتب رسالة') + '"><button class="btn" data-act="chsend">' + T('send') + '</button></div>'; }
  function chatPaint(first) {
    var el = $('#chmsgs'), uid = chatOwner(); if (!el || !uid) return;
    var near = first || el.scrollHeight - el.scrollTop - el.clientHeight < 90, was = el.scrollTop;
    el.innerHTML = bubbles(uid); el.scrollTop = near ? el.scrollHeight : was;
    var ms = threadMsgs(uid), last = ms.length ? ms[ms.length - 1].created_at : '';
    if (last) { var sm = seenMap(); if (sm[uid] !== last) { sm[uid] = last; try { localStorage.setItem('crm.chatseen.' + me.id, JSON.stringify(sm)); } catch (e) {} } }
    D.notifications.forEach(function (n) { if (n.kind === 'chat' && !n.read && n.user_id === me.id && (!isAdm() || n.actor === uid)) { n.read = true; Store.update('notifications', n.id, { read: true }).catch(function () {}); } });
    bell();
  }
  function chatSend() {
    var inp = $('#chin'), uid = chatOwner(); if (!inp || !uid) return; var b = inp.value.trim(); if (!b) return; inp.value = '';
    var go = isAdm() ? [uid] : admins();
    Store.insert('chat_messages', { thread_user: uid, sender: me.id, body: b.slice(0, 2000) }).then(function () { return notify(go, 'chat', 'chat', b.slice(0, 90)); }).then(function () { return load(); }).then(function () { chatPaint(true); })
      .catch(function () { inp.value = b; toast(navigator.onLine === false ? L('No internet. Nothing was sent.', 'مفيش إنترنت. الرسالة ما اتبعتتش.') : T('fail')); });
  }
  function chatOpen(uid) { chatView = uid; openSheet('<div class="acts" style="margin:0 0 8px"><button class="btn ghost" data-act="chlist">‹ ' + T('back') + '</button></div><h2>' + esc(nameOf(uid)) + '</h2>' + threadHtml(uid)); setTimeout(function () { chatPaint(true); }, 0); }
  V.chat = function () {
    var h = '<div class="acts" style="margin:0 0 10px"><button class="btn ghost" data-act="chback">‹ ' + T('back') + '</button></div><h1>' + L('Chat', 'المحادثة') + '</h1>';
    if (!isAdm()) { setTimeout(function () { chatPaint(true); }, 0); return h + '<p class="sub">' + L('A private chat between you and the admins.', 'شات خاص بينك وبين الأدمنز.') + '</p>' + threadHtml(me.id); }
    var us = profiles.filter(function (p) { return p.role !== 'admin'; });
    if (!us.length) return h + EMPTY('chat');
    us.sort(function (a, b) { var x = threadMsgs(a.id), y = threadMsgs(b.id), lx = x.length ? x[x.length - 1].created_at : '', ly = y.length ? y[y.length - 1].created_at : ''; return ly.localeCompare(lx) || (a.name || '').localeCompare(b.name || ''); });
    return h + '<p class="sub">' + L('One private chat per employee. Only you and the other admins see them.', 'شات خاص لكل موظف. إنت والأدمنز التانيين بس اللي بيشوفوه.') + '</p>' + us.map(function (p) {
      var ms = threadMsgs(p.id), l = ms[ms.length - 1], u = chatUnread(p.id);
      return '<button class="item" data-chat="' + p.id + '"><div class="t">' + esc(p.name || p.email) + (u ? ' <span class="cdot">' + u + '</span>' : '') + '</div><div class="m"><span>' + (l ? esc(l.body.slice(0, 70)) : L('No messages yet', 'مفيش رسائل لسه')) + '</span>' + (l ? '<span>' + I18N.ago(l.created_at) + '</span>' : '') + '</div></button>';
    }).join('');
  };
  V.materials = function () {
    var cs = D.clients.slice().sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
    var h = '<h1>' + L('Client materials', 'ملفات العملاء') + '</h1>' + meterHtml();
    setTimeout(function () { meterLoad(false); }, 0);
    if (!cs.length) return h + EMPTY();
    return h + '<p class="sub">' + (isAdm() ? L('Photos, videos and links for each client. Tap a client to open.', 'صور وفيديوهات وروابط لكل عميل. دوس على العميل.') : L('Photos, videos and links for each client. View only.', 'صور وفيديوهات وروابط لكل عميل. للعرض فقط.')) + '</p>' + cs.map(function (c) {
      var ms = matsOf(c.id), n = ms.length;
      return '<button class="item" data-mat="' + c.id + '"><div class="t">' + esc(c.name) + '</div><div class="m"><span>' + (n ? n + ' ' + L(n === 1 ? 'item' : 'items', 'ملف') : L('Nothing added yet', 'لسه مفيش ملفات')) + '</span></div></button>';
    }).join('');
  };
  async function matSheet(cid) {
    var c = D.clients.filter(function (x) { return x.id === cid; })[0]; if (!c) return;
    var ms = matsOf(cid).sort(function (a, b) { return (b.created_at || '').localeCompare(a.created_at || ''); }), adm = isAdm();
    await matSign(ms);
    var y = sheetOpen && matView === cid ? $('#sheet').scrollTop : 0;
    openSheet('<h2>' + esc(c.name) + '</h2>' + (ms.length ? '<div class="mgrid">' + ms.map(function (m) { return matCard(m, adm); }).join('') + '</div>' : '<div class="calnone">' + L('No files yet.', 'مفيش ملفات لسه.') + '</div>') + (adm ? '<button class="btn big" id="madd" style="margin-top:16px">' + L('Add material', 'ضيف ملف') + '</button>' : ''));
    matView = cid; if (y) $('#sheet').scrollTop = y;
    if ($('#madd')) $('#madd').onclick = function () { matForm(cid); };
    [].slice.call(document.querySelectorAll('#sheetin [data-mdel2]')).forEach(function (b) {
      b.onclick = function () {
        if (!b.dataset.arm) { b.dataset.arm = '1'; b.textContent = L('Delete?', 'تمسح؟'); b.classList.add('arm'); setTimeout(function () { if (b.isConnected) { b.dataset.arm = ''; b.textContent = '×'; b.classList.remove('arm'); } }, 3500); return; }
        var m = D.client_materials.filter(function (x) { return x.id === b.dataset.mdel2; })[0];
        act(async function () { await delOk(); if (m && m.path) { try { await Store.files.remove(m.path); } catch (e) {} } await Store.remove('client_materials', b.dataset.mdel2); }, 'saved').then(function () { if (USAGE) USAGE.t = 0; matSheet(cid); });
      };
    });
  }
  var MAXMB = 50, OKMIME = /^(image\/(jpeg|png|webp|gif|heic|heif)|video\/(mp4|quicktime|webm))$/;
  /* The ceiling is not a fixed 50 MB: it is whatever is really left in the 1 GB free plan, keeping
     20 MB of headroom so the database never lands on a full bucket. Anything bigger goes to Drive
     and comes back as a link. */
  function uploadCeil() {
    if (!USAGE) return MAXMB;
    var lim = (CFG.storageLimitMB || 1024) * 1048576, used = Number(USAGE.files_bytes || 0);
    var free = Math.max(0, lim - used - 20 * 1048576);
    return Math.max(1, Math.min(MAXMB, Math.floor(free / 1048576)));
  }
  function ceilLine() {
    var c = uploadCeil(), left = USAGE ? Math.max(0, (CFG.storageLimitMB || 1024) - Math.round(Number(USAGE.files_bytes || 0) / 1048576)) : null;
    return '<p class="sub" id="mceil" style="margin:-6px 0 10px">' + L('Biggest file you can upload right now: ' + c + ' MB' + (left !== null ? ' (' + left + ' MB left in the plan)' : '') + '. Anything bigger goes on Drive and comes back as a link.', 'أكبر ملف تقدر ترفعه دلوقتي: ' + c + ' ميجا' + (left !== null ? ' (فاضل ' + left + ' ميجا في الباقة)' : '') + '. أي حاجة أكبر ترفعها على درايف وتلزق اللينك.') + '</p>';
  }
  function matForm(cid) {
    if (!isAdm()) return;
    var cs = D.clients.slice().sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
    if (!cs.length) { toast(L('Add a client first.', 'ضيف عميل الأول.')); return; }
    openSheet('<h2>' + L('Add material', 'ضيف ملف') + '</h2><label class="fld"><span>' + L('Client', 'العميل') + '</span><select id="mc">' + cs.map(function (c) { return '<option value="' + c.id + '"' + (c.id === cid ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></label>' +
      '<label class="fld"><span>' + L('Upload a photo or video', 'ارفع صورة أو فيديو') + '</span><input id="mf" type="file" accept="image/*,video/*"></label>' + ceilLine() +
      '<label class="fld"><span>' + L('Or paste a link (Drive, YouTube)', 'أو حط رابط (درايف، يوتيوب)') + '</span><input id="mu" dir="ltr" inputmode="url" placeholder="https://"></label>' +
      '<div class="two"><label class="fld"><span>' + L('Name', 'الاسم') + '</span><input id="mt" maxlength="120"></label><label class="fld" id="mkw"><span>' + L('Type', 'النوع') + '</span><select id="mk"><option value="photo">' + matKindLbl('photo') + '</option><option value="video">' + matKindLbl('video') + '</option><option value="link" selected>' + matKindLbl('link') + '</option></select></label></div>' +
      '<p class="sub" id="mmsg" style="min-height:1.2em"></p><button class="btn big" id="ok">' + T('save') + '</button>');
    matView = null;
    meterLoad(true);
    setTimeout(function () { var cl = $('#mceil'); if (cl && USAGE) cl.outerHTML = ceilLine(); }, 900);
    var touched = false; $('#mk').onchange = function () { touched = true; };
    $('#mu').oninput = function () { if (!touched) { var u = $('#mu').value.trim(); if (/^https?:\/\//i.test(u)) $('#mk').value = matGuess(u); } };
    $('#mf').onchange = function () {
      var fl = $('#mf').files[0]; if (!fl) return;
      var cap = uploadCeil();
      if (fl.size > cap * 1048576) { $('#mmsg').textContent = L('This file is bigger than the ' + cap + ' MB safe ceiling. Put it on Drive or YouTube and paste the link.', 'الملف أكبر من الحد الآمن (' + cap + ' ميجا). ارفعه على درايف أو يوتيوب وحط الرابط.'); $('#mf').value = ''; return; }
      if (!OKMIME.test(fl.type || '')) { $('#mmsg').textContent = L('Only photos (JPG, PNG, WebP, GIF, HEIC) and videos (MP4, MOV, WebM).', 'صور (JPG, PNG, WebP, GIF, HEIC) وفيديو (MP4, MOV, WebM) بس.'); $('#mf').value = ''; return; }
      $('#mmsg').textContent = ''; $('#mk').value = /^video\//.test(fl.type) ? 'video' : 'photo'; touched = true;
      if (!$('#mt').value) $('#mt').value = fl.name.replace(/\.[^.]+$/, '').slice(0, 120);
    };
    $('#ok').onclick = async function () {
      var fl = $('#mf').files[0], u = f('#mu').trim(), t = f('#mt').trim(), k = f('#mk'), c = f('#mc'), btn = $('#ok');
      if (!fl && !u) { $('#mmsg').textContent = L('Pick a file or paste a link.', 'اختار ملف أو حط رابط.'); return; }
      var row = { client_id: c, kind: k, title: '' }, path = null;
      if (fl) {
        if (fl.size > uploadCeil() * 1048576 || !OKMIME.test(fl.type || '')) return;
        var ext = (fl.name.match(/\.([A-Za-z0-9]{1,5})$/) || [, fl.type.split('/')[1] === 'quicktime' ? 'mov' : fl.type.split('/')[1]])[1].toLowerCase();
        path = c + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '' + Math.random().toString(16).slice(2)) + '.' + ext;
        row.path = path; row.mime = fl.type; row.bytes = fl.size; row.kind = /^video\//.test(fl.type) ? 'video' : 'photo'; row.title = (t || fl.name.replace(/\.[^.]+$/, '') || matKindLbl(row.kind)).slice(0, 120);
      } else {
        if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
        if (!goodUrl(u) || /\s/.test(u)) { toast(T('a.badurl')); return $('#mu').focus(); }
        row.url = u; row.title = (t || matHost(u) || L('Link', 'رابط')).slice(0, 120);
      }
      btn.disabled = true; btn.textContent = fl ? L('Uploading…', 'بيترفع…') : T('save');
      var ok = await act(async function () {
        if (fl) await Store.files.upload(path, fl);
        try { await Store.insert('client_materials', row); } catch (e) { if (fl) { try { await Store.files.remove(path); } catch (e2) {} } throw e; }
      }, 'saved');
      if (ok) { if (USAGE) USAGE.t = 0; if (ORDER[cur] !== 'materials') goto(ORDER.indexOf('materials')); matSheet(c); } else { btn.disabled = false; btn.textContent = T('save'); $('#mmsg').textContent = L('Could not save. Check the connection and try again.', 'محصلش حفظ. اتأكد من الإنترنت وجرّب تاني.'); }
    };
  }
  V.resign = function () {
    var rows = mineOrAll(D.resignations);
    var h = '<h1>' + T('resign') + '</h1><p class="sub">' + T('resign.intro') + '</p>' + scopeBar();
    h += '<button class="btn" data-new="resign" style="margin-bottom:14px">' + T('new.resign') + '</button>';
    h += rows.length ? rows.map(function (r) { return '<button class="item" data-resign="' + r.id + '"><div class="t">' + T('resign.last') + ': ' + I18N.date(r.last_day) + '</div><div class="m">' + pill(r.status, T('rs.' + r.status)) + '<span>' + esc(nameOf(r.user_id)) + '</span><span>' + I18N.ago(r.created_at) + '</span>' + chgTag(r) + '</div></button>'; }).join('') : EMPTY();
    return h;
  };
  /* ---------- global search and CSV export ---------- */
  var L = function (en, ar) { return I18N.lang === 'ar' ? ar : en; };
    function searchSheet(cat) {
    var cats = isMgr() ? ['tasks', 'clients', 'people'] : ['tasks', 'clients'];
    cat = cats.indexOf(cat) > -1 ? cat : cats[0];
    var title = { tasks: L('Tasks', 'المهام'), clients: L('Clients', 'العملاء'), people: L('Employees', 'الموظفين') };
    openSheet('<h2>' + L('Search', 'بحث') + '</h2><div class="chips" style="margin:0 0 12px">' + cats.map(function (c) { return '<button class="' + (c === cat ? 'on' : '') + '" data-scat="' + c + '">' + title[c] + '</button>'; }).join('') + '</div>' +
      '<input id="gq" type="search" placeholder="' + title[cat] + '" autocomplete="off"><div id="gres"></div>');
    var inp = $('#gq'); inp.focus();
    [].slice.call(document.querySelectorAll('#sheetin [data-scat]')).forEach(function (b) { b.onclick = function () { searchSheet(b.dataset.scat); }; });
    var none = '<p class="m" style="color:var(--mut);margin-top:14px">' + L('Nothing found.', 'مفيش نتايج.') + '</p>';
    var draw = function () {
      var q = inp.value.trim().toLowerCase();
      if (!q) { $('#gres').innerHTML = '<p class="m" style="color:var(--mut);margin-top:14px">' + L('Type to search ', 'اكتب عشان تدور في ') + title[cat] + '</p>'; return; }
      var h = '';
      if (cat === 'tasks') {
        var tk = D.tasks.filter(function (t) { return (t.title + ' ' + (t.description || '')).toLowerCase().indexOf(q) > -1; }).slice(0, 20);
        h = tk.length ? tk.map(function (t) { return '<button class="item" data-task="' + t.id + '"><div class="t">' + esc(t.title) + '</div><div class="m">' + pill(t.status, T('st.' + t.status)) + (t.due_date ? '<span>' + I18N.date(t.due_date) + '</span>' : '') + '</div></button>'; }).join('') : none;
      } else if (cat === 'clients') {
        var cl = D.clients.filter(function (c) { return (c.name + ' ' + (c.contact || '')).toLowerCase().indexOf(q) > -1; }).slice(0, 20);
        h = cl.length ? cl.map(function (c) { return '<button class="item" data-client="' + c.id + '"><div class="t">' + esc(c.name) + '</div><div class="m">' + pill(c.status, T('cs.' + c.status)) + '</div></button>'; }).join('') : none;
      } else {
        var pp = profiles.filter(function (p) { return ((p.name || '') + ' ' + (p.email || '') + ' ' + (p.job_title || '')).toLowerCase().indexOf(q) > -1; }).slice(0, 20);
        h = pp.length ? pp.map(function (p) { return '<button class="item" data-staff="' + p.id + '"><div class="t">' + esc(p.name || p.email) + '</div><div class="m">' + (p.job_title ? '<span>' + esc(p.job_title) + '</span>' : '') + pill(p.role, T('role.' + p.role)) + '</div></button>'; }).join('') : none;
      }
      $('#gres').innerHTML = h;
    };
    inp.oninput = draw; draw();
  }

  function exportCSV() {
    var q = function (v) { v = v == null ? '' : String(v); return '"' + v.replace(/"/g, '""') + '"'; };
    var sets = { tasks: ['title', 'status', 'priority', 'due_date', 'assigned_to', 'client_id'], leaves: ['user_id', 'type', 'start_date', 'end_date', 'status'], expenses: ['user_id', 'kind', 'amount', 'note', 'status'], attendance: ['user_id', 'check_in', 'check_out'] };
    var out = '';
    Object.keys(sets).forEach(function (k) { out += k + '\n' + sets[k].map(q).join(',') + '\n' + (D[k] || []).map(function (r) { return sets[k].map(function (c) { return q(r[c]); }).join(','); }).join('\n') + '\n\n'; });
    var b = new Blob(['\ufeff' + out], { type: 'text/csv;charset=utf-8' }), u = URL.createObjectURL(b), a = document.createElement('a');
    a.href = u; a.download = 'shadows-export.csv'; document.body.appendChild(a); a.click(); setTimeout(function () { a.remove(); URL.revokeObjectURL(u); }, 500);
  }
  V.salary = function () {
    var mine = (D.payroll || []).filter(function (r) { return r.user_id === me.id; }).sort(function (a, b) { return b.month.localeCompare(a.month); });
    var cur = mine[0], prev = mine.slice(1);
    return '<h1>' + L('My salary', 'راتبي') + '</h1>' + (cur
        ? '<p class="sub">' + monthLabel(cur.month) + '</p>' + (Number(cur.base) > 0
          ? '<div class="kpi red" style="margin-bottom:12px"><b>' + money(netOf(cur)) + '</b><span>' + L('Net', 'الصافي') + '</span></div>'
          : '<div class="card" style="margin-bottom:12px"><b>' + L('Not set yet', 'لسه متحدش') + '</b><p class="m" style="color:var(--ash);margin:6px 0 0">' + L('There is a row for ' + monthLabel(cur.month) + ' but the amount is not written yet. The admins fill it.', 'فيه سطر لشهر ' + monthLabel(cur.month) + ' بس المبلغ لسه متكتبش. الإدارة هي اللي بتكتبه.') + '</p></div>') + payLines(cur)
        : '<div class="card"><b>' + L('No salary has been entered for you yet.', 'لسه ماتسجلش راتب ليك.') + '</b><p class="m" style="color:var(--ash);margin:6px 0 0">' + L('The admins add it, and it shows here the moment they do. Nothing is missing on your side.', 'الإدارة هي اللي بتضيفه، وبيبان هنا أول ما تضيفه. مفيش حاجة ناقصة من ناحيتك.') + '</p></div>') +
      (isAdm() ? '<button class="btn" data-act="payroll" style="margin:4px 0 14px">' + L('Payroll', 'الرواتب') + '</button>' : '') +
      (prev.length ? '<h2>' + L('Previous months', 'الشهور اللي فاتت') + '</h2>' + prev.map(function (r) { return '<div class="item" style="cursor:default"><div class="t">' + monthLabel(r.month) + ' · ' + money(netOf(r)) + '</div><div class="m"><span>' + L('Base', 'الأساسي') + ' ' + money(r.base) + '</span><span>+ ' + money(r.additions) + '</span><span>' + L('Deductions', 'خصم') + ' - ' + money(r.deductions) + '</span></div></div>'; }).join('') : '') +
      '<p class="m" style="color:var(--mut);margin-top:14px">' + L('Only you and the admins can see this.', 'انت والأدمن بس اللي بيشوفوا ده.') + '</p>';
  };
  function pwSheet() {
    var fl = function (id, lbl, ac) { return '<label class="fld"><span>' + lbl + '</span><input id="' + id + '" type="password" autocomplete="' + ac + '" dir="ltr"></label>'; };
    openSheet('<h2>' + L('Change password', 'تغيير كلمة السر') + '</h2>' + fl('pw0', L('Current password', 'كلمة السر الحالية'), 'current-password') + fl('pw1', L('New password', 'كلمة السر الجديدة'), 'new-password') + fl('pw2', L('Confirm new password', 'تأكيد كلمة السر الجديدة'), 'new-password') + '<p class="err" id="ferr"></p><button class="btn big" id="ok">' + L('Save password', 'احفظ كلمة السر') + '</button>');
    $('#ok').onclick = async function () {
      var c = f('#pw0'), n = f('#pw1'), n2 = f('#pw2'), er = $('#ferr'); er.textContent = '';
      if (!c || !n || !n2) { er.textContent = T('auth.fill'); return; }
      if (n.length < 8) { er.textContent = L('New password needs at least 8 characters.', 'كلمة السر الجديدة لازم 8 حروف على الأقل.'); return; }
      if (n !== n2) { er.textContent = L('The two new passwords do not match.', 'كلمتين السر الجديدتين مش زي بعض.'); return; }
      if (n === c) { er.textContent = L('Pick a password different from the current one.', 'اختار كلمة سر غير الحالية.'); return; }
      $('#ok').disabled = true;
      try { await Store.changePassword(c, n); closeSheet(); toast(L('Password changed.', 'كلمة السر اتغيّرت.')); }
      catch (x) { var m = String(x && x.message || x), lk = /^locked:(\d+)/.exec(m); $('#ok').disabled = false;
        er.textContent = lk ? lockMsg(lk[1]) : /^bad/.test(m) ? L('The current password is wrong.', 'كلمة السر الحالية غلط.') : /same|different/i.test(m) ? L('Pick a password different from the current one.', 'اختار كلمة سر غير الحالية.') : /weak|short|least/i.test(m) ? L('That password is too weak. Try a longer one.', 'كلمة السر ضعيفة. جرّب أطول.') : T('auth.err'); }
    };
  }
  V.me = function () {
    var h = '<h1>' + esc(me.name || me.email) + '</h1>' + (Store.inDemo() ? '<div style="margin:-2px 0 12px;font-size:12px;font-weight:800;letter-spacing:.14em;color:#e0212e">' + L('DEMO · NOTHING HERE IS SAVED', 'تجريبي · مفيش حاجة بتتحفظ') + '</div>' : '') + '<p class="sub" dir="ltr" style="text-align:start">' + esc(me.email) + ' · ' + T('role.' + me.role) + (me.team ? ' · ' + teamLabel(me.team) : '') + '</p>' +
      '<div class="acts" style="margin:0 0 14px"><button class="btn" id="mlang">' + T('lang') + '</button>' + (Store.inDemo() ? '' : '<button class="btn" id="mpw">' + L('Change password', 'تغيير كلمة السر') + '</button>') + '<button class="btn danger" id="mout">' + T('logout') + '</button></div><p class="sub">' + T('install') + '</p>';
    h += '<button class="item" data-prof="' + me.id + '">' + T('prof.open') + '</button><button class="item" data-go="salary">' + L('My salary', 'راتبي') + '</button><button class="item" data-act="gsearch">' + L('Search', 'بحث') + '</button>' + (isAdm() ? '<button class="item" data-act="payroll">' + L('Payroll', 'الرواتب') + '</button>' : '');
    if (isMgr()) {
      h += '<div class="acts" style="margin:0 0 6px"><button class="btn" data-act="report">' + T('report') + '</button><button class="btn" data-act="log">' + T('log') + '</button><button class="btn" data-act="csv">' + L('Export CSV', 'تصدير CSV') + '</button></div>';
      if (me.role === 'admin') h += '<button class="item" data-act="teams">' + L('Teams', 'الفرق') + '</button>';
      h += '<h2>' + T('team.h') + ' · ' + L(teamPeople().length + ' people, without the admins', teamPeople().length + ' شخص، من غير الأدمن') + '</h2>' + teamPeople().map(function (p) {
        var sel = pill(p.role, T('role.' + p.role));
        return '<button class="item row" data-prof="' + p.id + '"><div><div class="t">' + esc(p.name || p.email) + '</div><small dir="ltr" style="color:var(--ash)">' + esc(p.email) + '</small>' + (teamKnown(p.team) ? '<small style="color:var(--ash);display:block">' + esc(teamLabel(p.team)) + '</small>' : '') + '</div>' + sel + '</button>'; }).join('');
    }
    return h;
  };

  /* ---------- points: the rules, the floor, and where each person stands ---------- */
  var ptsMonth = ymd(new Date()).slice(0, 7);
  var PTS = { month: null, at: 0, me: null, board: [], ledger: [], summary: [], rules: [], entries: [], settings: null, busy: false, err: '' };
  var PTS_COLS = false;   /* the round20 task columns (value + duration) are in the database */
  /* the live point_rules check constraint allows these five and nothing else: a task event is refused
     by the database (23514), and task points come from the task's own points_value, not from a rule */
  var PTS_EV = ['att_on_time', 'att_late', 'att_late_grace', 'att_absent', 'suggestion'];
  function ptsEvName(ev) {
    return {
      att_on_time: L('On-time attendance', 'حضور في الميعاد'),
      att_late: L('Late, inside the grace', 'تأخير في حدود السماح'),
      att_late_grace: L('Late, past the grace', 'تأخير بعد السماح'),
      att_absent: L('Absence', 'غياب'),
      task_on_time: L('Task delivered on time', 'Task اتسلّم في الميعاد'),
      task_late: L('Task late, inside the grace', 'Task اتأخر في حدود السماح'),
      task_late_grace: L('Task late, past the grace', 'Task اتأخر بعد السماح'),
      suggestion: L('Suggestion accepted', 'اقتراح مفيد اتقبل'),
      manual: L('Manual adjustment', 'تعديل يدوي')
    }[ev] || ev;
  }
  function ptsTeam() { return profiles.filter(function (p) { return p.role !== 'admin' && !p.disabled_at; }); }
  function ptsName(id) { var p = profiles.filter(function (x) { return x.id === id; })[0]; return p ? (p.name || p.email) : '?'; }
  function ptsSigned(n) { n = Number(n || 0); return (n > 0 ? '+' : n < 0 ? '-' : '') + Math.abs(n); }
  /* Arabic counts the way the team says them: one day, two days, then the plural */
  function arDays(n) { n = Number(n) || 0; return n === 1 ? 'يوم' : n === 2 ? 'يومين' : n <= 10 ? n + ' أيام' : n + ' يوم'; }
  function arPts(n) { n = Number(n) || 0; return n === 1 ? 'نقطة' : n === 2 ? 'نقطتين' : n <= 10 ? n + ' نقاط' : n + ' نقطة'; }
  function arPeople(n) { n = Number(n) || 0; return L(n === 1 ? '1 person' : n + ' people', n === 1 ? 'شخص واحد' : n === 2 ? 'شخصين' : n <= 10 ? n + ' أشخاص' : n + ' شخص'); }
  function arMonths(n) { n = Number(n) || 0; return L(n === 1 ? '1 month' : n + ' months', n === 1 ? 'شهر واحد' : n === 2 ? 'شهرين' : n <= 10 ? n + ' شهور' : n + ' شهر'); }
  /* Arabic reads a month range by name; digits with an arrow come out ambiguous in RTL */
  function arRange(a1, b1) { return L(a1 + ' → ' + b1, 'من ' + monthLabel(a1) + ' لـ ' + monthLabel(b1)); }
  function ptsDay(ts) {
    if (!ts) return '';
    try { return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', day: '2-digit', month: '2-digit' }).format(new Date(ts)); }
    catch (e) { return String(ts).slice(5, 10).split('-').reverse().join('/'); }
  }
  function ptsRuleValue(ev, dflt) {
    var rows = (PTS.rules || []).filter(function (r) { return r.event === ev && r.active; });
    if (!rows.length) return dflt;
    return rows.reduce(function (s, r) { return s + Number(r.points || 0); }, 0);
  }
  function ptsMonthNav() {
    var next = monthShift(ptsMonth, 1) > ymd(new Date()).slice(0, 7);
    return '<div class="acts" style="margin:0 0 14px"><button class="btn" data-act="ptsmonth" data-m="' + monthShift(ptsMonth, -1) + '">‹</button><button class="btn ghost" style="flex:3;cursor:default">' + monthLabel(ptsMonth) + '</button><button class="btn" data-act="ptsmonth" data-m="' + monthShift(ptsMonth, 1) + '"' + (next ? ' disabled' : '') + '>›</button></div>';
  }
  function ptsReload() {
    var m = ptsMonth;
    /* v144: the floor is read for everyone, from the one row that owns it. It used to be read only
       for an admin, and an employee's page showed whatever copy points_me carried in its own row. */
    var jobs = [Store.points.me(m), Store.points.board(m), Store.points.ledger(me.id, m), Store.points.settings()];
    if (isAdm()) jobs = jobs.concat([Store.points.summary(m), Store.list('point_rules'), Store.list('point_entries')]);
    /* v156: an admin earns no points, so the admin's own ledger is always empty — which is why the
       month's section read "nothing recorded" under a top-of-the-month figure. The admin reads the
       team's month here, the same rows the ranking above is built from. */
    var team = isAdm() ? teamPeople() : [];
    if (team.length) jobs = jobs.concat([Promise.all(team.map(function (p) {
      return Store.points.ledger(p.id, m).catch(function () { return []; });
    }))]);
    return Promise.all(jobs).then(function (r) {
      PTS.me = r[0]; PTS.board = r[1] || []; PTS.ledger = r[2] || []; PTS.settings = r[3] || PTS.settings || null;
      if (isAdm()) { PTS.summary = r[4] || []; PTS.rules = r[5] || []; PTS.entries = r[6] || []; }
      PTS.teamLedger = (r[7] || []).map(function (rows, i) { return { user_id: team[i].id, name: ptsName(team[i].id), rows: rows || [] }; });
      PTS.month = m; PTS.at = Date.now(); PTS.err = '';
      if (inPanel && ORDER[cur] === 'points') render(0);
      return true;
    });
  }
  /* the floor is a live setting, not a snapshot: read it again every time the page opens */
  function ptsFloor() { return Math.max(0, Number((PTS.settings || {}).threshold) || 0); }
  function ptsFloorFetch() {
    if (!me) return;
    var m = ptsMonth;
    Store.points.settings().then(function (s) {
      if (m !== ptsMonth) return;
      var was = PTS.settings ? Number(PTS.settings.threshold) || 0 : null;
      PTS.settings = s || null;
      var now = ptsFloor();
      if (was !== now && inPanel && ORDER[cur] === 'points') render(0);
    }).catch(function () {});
  }
  function ptsFetch(force) {
    if (!me) return;
    if (!force && (PTS.month === ptsMonth || PTS.err)) return;
    if (PTS.busy) return;
    PTS.busy = true;
    ptsReload().catch(function (e) {
      PTS.err = String((e && e.message) || e);
      if (inPanel && ORDER[cur] === 'points') render(0);
    }).then(function () { PTS.busy = false; });
  }
  async function ptsAct(fn, okMsg) {
    try { await fn(); PTS.month = null; PTS.at = 0; await load(); await ptsReload(); if (okMsg) toast(T(okMsg)); return true; }
    catch (e) { toast(failMsg(e)); return false; }
  }
  function ptsLedgerHtml(rows, ownerId) {
    rows = rows || [];
    if (!rows.length) return '<p class="sub">' + L('Nothing recorded this month.', 'مفيش حاجة متسجلة الشهر ده.') + '</p>';
    return '<div class="plist">' + rows.map(function (r) {
      var who = r.who ? esc(r.who) : (r.actor && r.actor !== ownerId) ? esc(ptsName(r.actor)) : '';
      var note = r.note ? esc(r.note) : '';
      var dev = r.cat === 'development';
      var title = (dev && r.ev === 'manual') ? L('Development record', 'سجل تطوير') : ptsEvName(r.ev);
      var sub = [note, who, (dev && r.ev !== 'manual') ? L('development', 'تطوير') : ''].filter(function (x) { return x; }).join(' · ');
      return '<div class="prow"><span class="pdt">' + ptsDay(r.ts) + '</span><span class="pnm">' + esc(title) + (sub ? '<small>' + sub + '</small>' : '') + '</span><b class="ppts' + (Number(r.pts) < 0 ? ' neg' : '') + '">' + ptsSigned(r.pts) + '</b></div>';
    }).join('') + '</div>';
  }
  /* equal points share a place and the next place skips; nobody on zero is ranked */
  function ptsRanked(bd) {
    var rows = (bd || []).slice().sort(function (a, b) { return (Number(b.pts) || 0) - (Number(a.pts) || 0); });
    var out = [], prev = null, place = 0;
    rows.forEach(function (r, i) {
      var p = Number(r.pts) || 0;
      if (prev === null || p !== prev) { place = i + 1; prev = p; }
      out.push(Object.assign({}, r, { rk: p > 0 ? place : 0 }));
    });
    return out;
  }
  function ptsBoardHtml(bd) {
    if (!bd || !bd.length) return '<p class="sub">' + L('Nobody on the board yet.', 'لسه مفيش حد على اللوحة.') + '</p>';
    return '<div class="plist">' + ptsRanked(bd).map(function (r) {
      var on = r.user_id === me.id;
      return '<div class="prow' + (on ? ' me' : '') + '"><span class="prk' + (r.rk <= 3 ? ' top' : '') + '">' + r.rk + '</span><span class="pnm">' + esc(ptsName(r.user_id)) + (on ? ' <i>' + L('you', 'انت') + '</i>' : '') + '</span><b class="ppts' + (Number(r.pts) < 0 ? ' neg' : '') + '">' + ptsSigned(r.pts) + '</b></div>';
    }).join('') + '</div>';
  }
  /* the same table, split by group: each group shows its own total and its members, so the groups
     compete like a challenge. Members with no group sit in their own row at the end. */
  function ptsGroups(bd) {
    var byId = {}, groups = [], none = { id: '', name: L('No group', 'من غير فريق'), leader: null, rows: [] };
    (bd || []).forEach(function (r) { byId[r.user_id] = r; });
    teamList().forEach(function (t) { groups.push({ id: t.id, name: t.name, leader: t.leader_id, rows: [] }); });
    ptsTeam().forEach(function (p) {
      var g = groups.filter(function (x) { return x.id === p.team; })[0] || none;
      g.rows.push({ id: p.id, name: p.name || p.email, pts: (byId[p.id] || {}).pts || 0, spec: specName(p) });
    });
    function settle(g) { g.total = g.rows.reduce(function (a, r) { return a + Number(r.pts || 0); }, 0); g.rows.sort(function (a, b) { return b.pts - a.pts; }); }
    var list = groups.filter(function (g) { return g.rows.length; });
    list.forEach(settle);
    list.sort(function (a, b) { return b.total - a.total; });
    list.forEach(function (g, i) { g.place = i + 1; });
    /* people with no team are not a team: they are settled and returned separately, never ranked */
    if (none.rows.length) settle(none);
    return { teams: list, loose: none.rows.length ? none : null };
  }
  function ptsGroupsHtml(bd) {
    var got = ptsGroups(bd), list = got.teams, loose = got.loose;
    /* with no teams at all the section still lists everyone under "no team"; say why that is */
    var note = teamList().length ? '' : '<p class="sub">' + L('No teams yet. An admin creates them in Teams.', 'مفيش فرق لسه. الأدمن بيعملها من صفحة الفرق.') + '</p>';
    if (!list.length && !loose) return note || '<p class="sub">' + L('No groups yet. An admin creates them in Teams.', 'مفيش فرق لسه. الأدمن بيعملها من الفرق.') + '</p>';
    function card(g, i) {
      var lead = g.leader ? (profiles.filter(function (p) { return p.id === g.leader; })[0] || null) : null;
      var mine = g.rows.filter(function (r) { return r.id === me.id; })[0];
      return '<div class="gcard' + (mine ? ' me' : '') + '"><div class="ghead">' + (i === null ? '' : '<span class="grk' + (i < 3 ? ' top' : '') + '">' + (i + 1) + '</span>') + '<b>' + esc(g.name) + '</b><span class="gtot pnum" dir="ltr">' + ptsSigned(g.total) + '</span></div>' +
        '<small class="gsub">' + arPeople(g.rows.length) + (lead ? ' · ' + L('leader', 'الليدر') + ': ' + esc(lead.name || lead.email) : '') + '</small>' +
        '<div class="plist">' + g.rows.map(function (r) {
          return '<div class="prow' + (r.id === me.id ? ' me' : '') + '"><span class="pnm">' + esc(r.name) + (r.id === me.id ? ' <i>' + L('you', 'انت') + '</i>' : '') + (r.spec ? '<small>' + esc(r.spec) + '</small>' : '') + '</span><b class="ppts' + (Number(r.pts) < 0 ? ' neg' : '') + '">' + ptsSigned(r.pts) + '</b></div>';
        }).join('') + '</div></div>';
    }
    return note + (list.length ? '<div class="glist">' + list.map(card).join('') + '</div>' : '') +
      (loose ? '<div class="gsep">' + card(loose, null) + '</div>' : '');
  }
  /* a leader sees his own group: its members, its total, and where it stands */
  function ptsMyGroup(bd) {
    var t = teamList().filter(function (x) { return x.leader_id === me.id; })[0];
    if (!t) return '';
    var list = ptsGroups(bd).teams, g = list.filter(function (x) { return x.id === t.id; })[0];
    if (!g) return '';
    return '<div class="gcard me" style="margin:0 0 12px"><div class="ghead"><span class="grk top">' + g.place + '</span><b>' + esc(g.name) + '</b><span class="gtot pnum" dir="ltr">' + ptsSigned(g.total) + '</span></div>' +
      '<small class="gsub">' + L('Your group · ' + g.place + ' of ' + list.length, 'فريقك · المركز ' + g.place + ' من ' + list.length) + '</small>' +
      '<div class="plist">' + g.rows.map(function (r) {
        return '<div class="prow' + (r.id === me.id ? ' me' : '') + '"><span class="pnm">' + esc(r.name) + (r.id === me.id ? ' <i>' + L('you', 'انت') + '</i>' : '') + (r.spec ? '<small>' + esc(r.spec) + '</small>' : '') + '</span><b class="ppts' + (Number(r.pts) < 0 ? ' neg' : '') + '">' + ptsSigned(r.pts) + '</b></div>';
      }).join('') + '</div></div>';
  }
  /* execution against development, read from the ledger the person is already allowed to see */
  function ptsSplit(rows) {
    var ex = 0, dev = 0;
    (rows || []).forEach(function (r) {
      var v = Number(r.pts || 0);
      if (r.cat === 'development' || r.ev === 'suggestion') dev += v; else ex += v;
    });
    return { ex: ex, dev: dev };
  }
  /* v156: the month, person by person. These rows add up to the total above them, and the top of the
     month is one of these rows, so the section can no longer show a figure with nothing behind it. */
  function ptsByPersonHtml(rows) {
    var by = {};
    (rows || []).forEach(function (r) {
      var k = r.user_id || '?', v = Number(r.pts || 0), dev = (r.cat === 'development' || r.ev === 'suggestion');
      by[k] = by[k] || { ex: 0, dev: 0 };
      if (dev) by[k].dev += v; else by[k].ex += v;
    });
    var list = Object.keys(by).map(function (k) { return { id: k, ex: by[k].ex, dev: by[k].dev, tot: by[k].ex + by[k].dev }; })
      .sort(function (a, b) { return b.tot - a.tot; });
    if (!list.length) return '';
    return '<div class="plist">' + list.map(function (r) {
      return '<div class="prow"><span class="pdt"></span><span class="pnm">' + esc(ptsName(r.id)) +
        '<small>' + L('execution ', 'تنفيذ ') + ptsSigned(r.ex) + ' · ' + L('development ', 'تطوير ') + ptsSigned(r.dev) + '</small></span>' +
        '<b class="ppts' + (r.tot < 0 ? ' neg' : '') + '">' + ptsSigned(r.tot) + '</b></div>';
    }).join('') + '</div>';
  }
  /* the entries the admins recorded this month, with their dates and their reasons */
  function ptsEntriesHtml() {
    var m = ptsMonth;
    var rows = (PTS.entries || []).filter(function (e) { return e.month === m; })
      .sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); }).slice(0, 8);
    if (!rows.length) return '';
    return '<h2 style="margin-top:16px">' + L('The entries recorded this month', 'القيد اللي اتسجل الشهر ده') + '</h2>' +
      '<p class="m" style="color:var(--mut);margin:-6px 0 8px">' + L('Attendance and task points are counted in the figures above too.', 'نقاط الحضور والتاسكات داخلة في الأرقام اللي فوق كمان.') + '</p>' +
      ptsLedgerHtml(rows.map(function (e) {
        return { user_id: e.user_id, who: ptsName(e.user_id), ev: e.kind === 'suggestion' ? 'suggestion' : 'manual', pts: Number(e.points),
          ts: e.created_at, note: e.reason, actor: e.created_by, cat: e.category || (e.kind === 'suggestion' ? 'development' : 'execution') };
      }), null);
  }
  function ptsSplitHtml(rows) {
    if (!rows || !rows.length) return '<p class="m" style="color:var(--mut);margin:0 0 14px">' + L('Nothing recorded this month yet.', 'لسه مفيش حاجة متسجلة الشهر ده.') + '</p>';
    var sp = ptsSplit(rows);
    return '<div class="two3"><div class="kpi"><b class="pnum">' + ptsSigned(sp.ex) + '</b><span>' + L('execution', 'تنفيذ') + '</span></div>' +
      '<div class="kpi"><b class="pnum">' + ptsSigned(sp.dev) + '</b><span>' + L('development', 'تطوير') + '</span></div>' +
      '<div class="kpi red"><b class="pnum">' + ptsSigned(sp.ex + sp.dev) + '</b><span>' + L('total', 'الإجمالي') + '</span></div></div>';
  }
  V.points = function () {
    ptsFetch(false);
    ptsFloorFetch();
    var h = '<h1>' + L('Points', 'النقاط') + '</h1><p class="sub">' + L('Every point comes from a rule the admins set. Attendance and tasks are judged against the grace period.', 'كل نقطة جاية من قاعدة حددتها الإدارة. الحضور والتاسكات بتتحسب على فترة السماح.') + '</p>' + ptsMonthNav();
    if (PTS.err) {
      var need = /could not find|does not exist|schema cache|404/i.test(PTS.err);
      return h + '<div class="card"><b>' + (need ? L('The database needs one step first', 'قاعدة البيانات محتاجة خطوة الأول') : L('Could not load the points', 'معرفتش أجيب النقاط')) + '</b><p class="m" style="color:var(--ash);margin:8px 0 0">' + (need ? L('This page needs the round20 SQL run once in Supabase. Until then it stays empty.', 'الصفحة دي محتاجة round20.sql يتشغل مرة واحدة في سوبابيز. لحد ساعتها هتفضل فاضية.') : esc(PTS.err)) + '</p><button class="btn" data-act="ptsretry" style="margin-top:12px">' + L('Try again', 'جرّب تاني') + '</button></div>';
    }
    var my = PTS.me;
    if (!my) return h + '<p class="sub">' + L('Loading…', 'بيحمّل…') + '</p>';
    /* admins are not in the ranking: they have no team and no points */
    var bd = (PTS.board || []).filter(function (r) {
      var p = profiles.filter(function (x) { return x.id === r.user_id; })[0];
      return !p || p.role !== 'admin';
    });
    h += starCardHtml();
    h += '<p class="m" style="color:var(--mut);margin:0 0 10px">' + L('The star is ranked on execution + development counted double, not on volume.', 'نجم الأسبوع بيتحسب على التنفيذ والتطوير، والتطوير بيتحسب مرتين. مش على كمية الشغل.') + '</p>';
    h += '<p class="m" style="color:var(--mut);margin:0 0 16px">' + L('Points are motivation only: no money, no bonus, no deduction from a salary.', 'النقاط للتحفيز بس: مفيش فلوس، ولا مكافأة، ولا خصم من المرتب.') + '</p>';
    h += ptsMyGroup(bd);
    /* v156: the admin's own ledger is empty by design; on that screen the section is the month across
       the team, and the rows below it are the same rows the figures are summed from. */
    var splitRows = PTS.ledger || [];
    if (isAdm() && (PTS.teamLedger || []).length) {
      splitRows = [];
      PTS.teamLedger.forEach(function (g) { (g.rows || []).forEach(function (x) { x.who = g.name; splitRows.push(x); }); });
      splitRows.sort(function (a, b) { return String(b.ts).localeCompare(String(a.ts)); });
    }
    h += '<h2>' + L('Execution and development', 'تنفيذ وتطوير') + '</h2>' +
      (isAdm() && splitRows.length ? '<p class="m" style="color:var(--mut);margin:-6px 0 8px">' + L('Every point this month, person by person. These are the rows the figures are added from.', 'كل نقطة الشهر ده، شخص بشخص. دي السطور اللي الأرقام بتتحسب منها.') + '</p>' : '') +
      ptsSplitHtml(splitRows) +
      (isAdm() && splitRows.length ? ptsByPersonHtml(splitRows) + ptsEntriesHtml() : '');
    if (isAdm()) {
      var top = bd.length ? bd[0] : null;
      h += '<div class="kpi red" style="margin:0 0 12px"><b class="pnum">' + (top ? ptsSigned(top.pts) : '-') + '</b><span>' + (top ? esc(ptsName(top.user_id)) + ' · ' + L('top of the month', 'أعلى نقاط الشهر') : L('nothing yet this month', 'لسه مفيش حاجة الشهر ده')) + '</span></div>';

      /* one figure per person (the period net). Sort on that exact number, then label the period in each row. */
      var sum = (PTS.summary || []).slice().sort(function (a, b) { return (Number(b.p_net) || 0) - (Number(a.p_net) || 0); });
      var first = sum[0] || null;
      var winTxt = first ? L('last ' + first.months + ' months', 'آخر ' + first.months + ' شهور') : '';
      var fl = ptsFloor();
      h += '<h2>' + (first ? L('Ranking over the last ' + first.months + ' months (' + '<bdi dir="ltr">' + first.first_month + ' → ' + first.last_month + '</bdi>' + ')', 'ترتيب آخر ' + arMonths(first.months) + ' (' + arRange(first.first_month, first.last_month) + ')') : L('Everyone, earned and deducted', 'كل واحد: كسب وخصم')) + '</h2>';
      h += '<p class="m" style="color:var(--mut);margin:-6px 0 10px">' + (first ? L('Each person\'s total over that whole period, highest first.', 'إجمالي نقاط كل واحد على المدة دي كلها، والأعلى الأول.') + (fl > 0 ? L(' The floor is ' + fl + ' points.', ' الحد الأدنى ' + fl + ' نقطة.') : L(' No floor is set.', ' مفيش حد أدنى متحدد.')) : '') + '</p>';
      h += sum.length ? '<div class="plist">' + sum.map(function (r) {
        var on = r.user_id === me.id;
        return '<button class="prow p3' + (on ? ' me' : '') + '" data-ptuser="' + r.user_id + '"><span class="pnm">' + esc(ptsName(r.user_id)) + '<small>' + winTxt + ' · ' + L('earned ', 'كسب ') + '<bdi dir="ltr">+' + r.p_earned + '</bdi> · ' + L('deducted ', 'خصم ') + '<bdi dir="ltr">-' + r.p_deducted + '</bdi></small></span><b class="ppts' + (r.p_net < 0 ? ' neg' : '') + '">' + ptsSigned(r.p_net) + '</b>' + (fl > 0 && (Number(r.p_net) || 0) < fl ? '<span class="pill urgent">' + esc(L('under the floor', 'تحت الحد')) + '</span>' : '') + '</button>';
      }).join('') + '</div>' : '<p class="sub">' + L('Nobody on the team yet.', 'لسه مفيش حد في الفريق.') + '</p>';
      h += '<p class="m" style="color:var(--mut);margin:10px 0 0">' + L('Tap a person for the month, point by point.', 'دوس على أي حد تشوف شهره نقطة بنقطة.') + '</p>';

      h += '<h2>' + L('Team ranking · ' + monthLabel(ptsMonth), 'ترتيب الفريق · ' + monthLabel(ptsMonth)) + '</h2>';
      h += '<p class="m" style="color:var(--mut);margin:-6px 0 10px">' + L('The table above is the whole review period; this is this month on its own.', 'الجدول اللي فوق بيغطي مدة المراجعة كلها، وده الشهر ده لوحده.') + '</p>' + ptsBoardHtml(bd);
      h += '<p class="m" style="color:var(--mut);margin:10px 0 0">' + L('The ranking is for everyone. Nobody sees anyone else\'s detail.', 'الترتيب بيشوفه الكل. إنما تفاصيل نقاط أي حد تاني، محدش بيشوفها غير صاحبها.') + '</p>';
      h += '<h2>' + L('Groups · ' + monthLabel(ptsMonth), 'الفرق · ' + monthLabel(ptsMonth)) + '</h2>';
      h += '<p class="m" style="color:var(--mut);margin:-6px 0 10px">' + L('Every group with its own total, so the groups compete. The leader of each group is set in Teams.', 'كل فريق وله إجمالي نقاطه، والفرق كلها بتتنافس. وليدر كل فريق بيتحدد من صفحة الفرق.') + '</p>' + ptsGroupsHtml(bd);

      var sth = ptsFloor();
      h += '<h2>' + L('The floor', 'الحد الأدنى') + '</h2>' +
        '<div class="card"><div class="row" style="margin:0 0 10px"><span class="pnm">' + L('Minimum points', 'الحد الأدنى من النقاط') + '<small>' + L('Your own number, not a fixed one. It starts at zero and you change it whenever you like.', 'رقمك إنت، مش رقم ثابت. بيبدأ من صفر وتغيّره وقت ما تحب.') + '</small></span></div>' +
        '<div class="row" style="gap:10px;align-items:center"><input id="pfloor" type="number" inputmode="numeric" dir="ltr" min="0" max="100000" value="' + sth + '" style="flex:1 1 auto;min-width:0"><button class="btn" data-act="ptsfloor" style="width:auto;flex:0 0 auto">' + L('Save', 'احفظ') + '</button></div>' +
        '<p class="err" id="pfloorerr"></p></div>';
      h += '<h2>' + L('Admin', 'الإدارة') + '</h2><div class="acts" style="margin:0 0 12px"><button class="btn" data-act="ptsrules">' + L('Rules', 'القواعد') + '</button><button class="btn" data-act="ptsmanual">' + L('Add or take points', 'زوّد أو اخصم') + '</button><button class="btn ghost" data-act="star">' + L('Pin the star by hand', 'ثبّت نجم الأسبوع بيدك') + '</button></div>' + '<p class="m" style="color:var(--mut);margin:-4px 0 0">' + L('The star is automatic. Pinning by hand is only for a week you want to override.', 'نجم الأسبوع تلقائي. التثبيت اليدوي للأسبوع اللي تحب تغيّره بس.') + '</p>';
      return h;
    }

    h += '<div class="kpi red" style="margin:0 0 10px"><b class="pnum">' + ptsSigned(my.pts) + '</b><span>' + L('my points · ', 'نقاطي · ') + monthLabel(ptsMonth) + '</span></div>';
    if (isMgr()) h += '<div class="acts" style="margin:0 0 14px"><button class="btn" data-act="ptsmanual">' + L('Record development', 'سجّل تطوير') + '</button></div>';
    var myRow = ptsRanked(bd).filter(function (r) { return r.user_id === me.id; })[0];
    var myRk = myRow ? myRow.rk : (my.rk || 0);
    h += '<div class="two3"><div class="kpi"><b>' + (myRk ? myRk : '-') + '</b><span>' + L('your place', 'ترتيبك') + '</span></div>' +
      '<div class="kpi"><b class="pnum">' + ptsSigned(Number(my.earned) || 0) + '</b><span>' + L('earned', 'كسبت') + '</span></div>' +
      '<div class="kpi"><b class="pnum">' + (Number(my.deducted) ? '\u2212' + Math.abs(Number(my.deducted)) : '0') + '</b><span>' + L('deducted', 'اتخصم') + '</span></div></div>' +
      '<p class="m" style="color:var(--mut);margin:-4px 0 12px">' + (myRk
        ? L('Place ' + myRk + ' of ' + teamPeople().length + ' in the team · ' + monthLabel(ptsMonth) + ' only.', 'الترتيب ' + myRk + ' من ' + teamPeople().length + ' في الفريق · ' + monthLabel(ptsMonth) + ' بس.')
        : L('Not ranked this month: points come from tasks and attendance, and there are none yet.', 'مش متصنّف الشهر ده: النقاط بتيجي من الـ Tasks والحضور، ولسه مفيش.')) + '</p>';
    var fl2 = ptsFloor(), under = fl2 > 0 && (Number(my.p_net) || 0) < fl2;
    h += '<div class="kpi' + (under ? ' red' : '') + '" style="margin:0 0 6px"><b class="pnum">' + ptsSigned(my.p_net) + '</b><span>' + L('last ' + my.months + ' months (' + my.first_month + ' → ' + my.last_month + ')', 'آخر ' + my.months + ' شهور (' + my.first_month + ' → ' + my.last_month + ')') + '</span></div>';
    h += '<p class="m" style="color:var(--mut);margin:0 0 16px">' + (fl2 > 0
      ? (under
        ? L('You are under the floor of ' + fl2 + ' points. The admins see it too.', 'إنت تحت الحد الأدنى (' + fl2 + ' نقطة). الإدارة شايفاها.')
        : L('You are above the floor of ' + fl2 + ' points.', 'إنت فوق الحد الأدنى (' + fl2 + ' نقطة).'))
      : L('No floor is set right now. The admins set it whenever they like.', 'مفيش حد أدنى متحدد دلوقتي. الإدارة بتحدده وقت ما تحب.')) + '</p>';

    h += '<h2>' + L('Team ranking · ' + monthLabel(ptsMonth), 'ترتيب الفريق · ' + monthLabel(ptsMonth)) + '</h2>';
    h += '<p class="m" style="color:var(--mut);margin:-6px 0 10px">' + L('This month on its own; the card above is the whole review period.', 'ده الشهر ده لوحده، والكارت اللي فوق على مدة المراجعة كلها.') + '</p>' + ptsBoardHtml(bd);
    h += '<h2>' + L('Groups · ' + monthLabel(ptsMonth), 'الفرق · ' + monthLabel(ptsMonth)) + '</h2>' + ptsGroupsHtml(bd);
    h += '<h2>' + L('Where my points came from', 'نقاطي جت من إيه') + '</h2>' + ptsLedgerHtml(PTS.ledger || [], me.id);
    return h;
  };
  function ptsPersonSheet(id) {
    if (!isAdm()) return;
    var r = (PTS.summary || []).filter(function (x) { return x.user_id === id; })[0];
    if (!r) return;
    var head = '<h2>' + esc(ptsName(id)) + '</h2>' +
      '<div class="two3" style="margin:6px 0 4px"><div class="kpi"><b class="pnum">+' + r.p_earned + '</b><span>' + L('earned', 'كسب') + '</span></div>' +
      '<div class="kpi"><b class="pnum">-' + r.p_deducted + '</b><span>' + L('deducted', 'خصم') + '</span></div>' +
      '<div class="kpi' + (r.p_net < 0 ? ' red' : '') + '"><b class="pnum">' + ptsSigned(r.p_net) + '</b><span>' + L('net', 'الصافي') + '</span></div></div>' +
      '<p class="sub">' + L('Over ' + r.months + ' months (' + '<bdi dir="ltr">' + r.first_month + ' → ' + r.last_month + '</bdi>' + ').', 'على مدى ' + arMonths(r.months) + ' (' + arRange(r.first_month, r.last_month) + ').') + ' ' + (Number(r.threshold) > 0 ? L('The floor is ' + r.threshold + ' points.', 'الحد الأدنى ' + r.threshold + ' نقطة.') : L('No floor is set.', 'مفيش حد أدنى متحدد.')) + '</p>';
    openSheet(head + '<p class="sub">' + L('Loading…', 'بيحمّل…') + '</p>');
    Store.points.ledger(id, ptsMonth).then(function (rows) {
      openSheet(head + '<h2>' + L('Execution and development · ' + monthLabel(ptsMonth), 'تنفيذ وتطوير · ' + monthLabel(ptsMonth)) + '</h2>' + ptsSplitHtml(rows) + '<h2>' + monthLabel(ptsMonth) + '</h2>' + ptsLedgerHtml(rows, id));
    }).catch(function (e) { openSheet(head + '<p class="sub">' + esc(String((e && e.message) || e)) + '</p>'); });
  }
  function ptsRulesSheet() {
    if (!isAdm()) return;
    var st = PTS.settings || { att_grace_minutes: 15, task_grace_hours: 24, threshold: 0, review_months: 2 };
    var rules = (PTS.rules || []).slice().sort(function (a, b) { return PTS_EV.indexOf(a.event) - PTS_EV.indexOf(b.event); });
    openSheet('<h2>' + L('Rules', 'القواعد') + '</h2>' +
      '<p class="sub">' + L('The grace periods decide when "late" becomes a deduction. The floor is the number you review people against.', 'السماح هو اللي بيحدد امتى التأخير يبقى خصم. والحد هو الرقم اللي بتراجع بيه على الناس.') + '</p>' +
      '<div class="two"><label class="fld"><span>' + L('Attendance grace (minutes)', 'سماح الحضور (دقايق)') + '</span><input id="psga" type="number" inputmode="numeric" dir="ltr" min="0" max="240" value="' + Number(st.att_grace_minutes) + '"></label>' +
      '<label class="fld"><span>' + L('Task grace (hours)', 'سماح الـ Task (ساعات)') + '</span><input id="psgt" type="number" inputmode="numeric" dir="ltr" min="0" max="720" value="' + Number(st.task_grace_hours) + '"></label></div>' +
      '<label class="fld"><span>' + L('Review period (months)', 'مدة المراجعة (شهور)') + '</span><input id="psrm" type="number" inputmode="numeric" dir="ltr" min="1" max="12" value="' + Number(st.review_months) + '"></label>' +
      '<p class="err" id="ferr"></p><button class="btn" id="pssave" style="display:block;width:100%;margin-bottom:20px">' + L('Save the settings', 'احفظ الإعدادات') + '</button>' +
      '<h2>' + L('The rules', 'القواعد') + '</h2><p class="sub">' + L('Every active rule counts once each time its event happens. Two rules on the same event add up.', 'كل قاعدة مفعّلة بتتحسب مرة كل ما الحدث يحصل. قاعدتين على نفس الحدث بيتجمعوا.') + '</p>' +
      '<p class="sub" style="margin:-6px 0 12px">' + L('A task is worth the value written on the task itself: the full value on time, nothing inside the grace, the value taken back past it.', 'الـ Task بياخد القيمة المكتوبة عليه: القيمة كاملة في الميعاد، صفر في حدود السماح، والقيمة بتتخصم بعد السماح.') + '</p>' +
      (rules.length ? rules.map(function (r) {
        var p = Number(r.points || 0);
        return '<div class="card"><div class="row"><b>' + esc(r.name) + '</b><span class="pill pnum ' + (p < 0 ? 'urgent' : p > 0 ? 'done' : '') + '">' + ptsSigned(p) + '</span></div>' +
          ((r.name === ptsEvName(r.event) && r.active) ? '' : '<small style="color:var(--ash)">' + esc(ptsEvName(r.event)) + (r.active ? '' : ' · ' + L('off', 'متوقفة')) + '</small>') +
          '<div class="acts" style="margin-top:10px"><button class="btn" data-ptrule="' + r.id + '">' + T('edit') + '</button><button class="btn ghost" data-ptruledel="' + r.id + '">' + T('delete') + '</button></div></div>';
      }).join('') : '<p class="sub">' + L('No rules yet.', 'مفيش قواعد لسه.') + '</p>') +
      '<button class="btn big" data-ptrule="new">' + L('New rule', 'قاعدة جديدة') + '</button>');
    $('#pssave').onclick = async function () {
      var ga = parseInt(f('#psga'), 10), gt = parseInt(f('#psgt'), 10), rm = parseInt(f('#psrm'), 10);
      if (isNaN(ga) || ga < 0 || ga > 240) { $('#ferr').textContent = L('Attendance grace goes from 0 to 240 minutes.', 'سماح الحضور من 0 لـ 240 دقيقة.'); return; }
      if (isNaN(gt) || gt < 0 || gt > 720) { $('#ferr').textContent = L('Task grace goes from 0 to 720 hours.', 'سماح الـ Task من 0 لـ 720 ساعة.'); return; }
      if (isNaN(rm) || rm < 1 || rm > 12) { $('#ferr').textContent = L('The review period is 1 to 12 months.', 'مدة المراجعة من شهر لـ 12 شهر.'); return; }
      var ok = await ptsAct(function () { return Store.points.saveSettings({ att_grace_minutes: ga, task_grace_hours: gt, review_months: rm }); }, 'saved');
      if (ok) ptsRulesSheet();
    };
  }
  function ptsRuleForm(id) {
    if (!isAdm()) return;
    var r = id === 'new' ? { name: '', event: 'att_on_time', points: 5, active: true } : (PTS.rules || []).filter(function (x) { return x.id === id; })[0];
    if (!r) return;
    openSheet('<h2>' + (id === 'new' ? L('New rule', 'قاعدة جديدة') : L('Edit rule', 'تعديل القاعدة')) + '</h2>' +
      '<label class="fld"><span>' + L('Name', 'الاسم') + '</span><input id="prn" maxlength="60" autocomplete="off" value="' + esc(r.name || '') + '"></label>' +
      '<label class="fld"><span>' + L('Event', 'الحدث') + '</span><select id="pre">' + (PTS_EV.indexOf(r.event) < 0 && r.event ? [r.event].concat(PTS_EV) : PTS_EV).map(function (e) { return '<option value="' + e + '"' + (e === r.event ? ' selected' : '') + '>' + esc(ptsEvName(e)) + '</option>'; }).join('') + '</select></label>' +
      (r.event && PTS_EV.indexOf(r.event) < 0 ? '<p class="m" style="color:var(--ash);margin:-6px 0 12px">' + L('This rule runs on an event this screen does not list. It is kept as it is unless you change it.', 'القاعدة دي شغالة على حدث الشاشة دي مش بتعرضه. هيفضل زي ما هو إلا لو انت غيّرته.') + '</p>' : '') +
      '<label class="fld"><span>' + L('Points (negative takes away)', 'النقاط (بالسالب بخصم)') + '</span><input id="prp" type="number" inputmode="numeric" dir="ltr" value="' + Number(r.points || 0) + '"></label>' +
      '<label class="row" style="justify-content:flex-start;margin:0 0 14px"><input type="checkbox" id="pra" style="width:auto"' + (r.active ? ' checked' : '') + '> ' + L('Active', 'مفعّلة') + '</label>' +
      '<p class="err" id="ferr"></p><button class="btn big" id="ok">' + T('save') + '</button>');
    $('#ok').onclick = async function () {
      var nm = f('#prn').replace(/\s+/g, ' ').trim(), ev = f('#pre'), pv = parseInt(f('#prp'), 10), act = $('#pra').checked;
      if (!nm) { $('#ferr').textContent = L('Give the rule a name.', 'اكتب اسم للقاعدة.'); return; }
      if (isNaN(pv) || pv < -100 || pv > 100) { $('#ferr').textContent = L('Points go from -100 to 100.', 'النقاط من -100 لـ 100.'); return; }
      var row = { name: nm.slice(0, 60), event: ev, points: pv, active: act };
      try {
        var ok = await ptsAct(function () { return id === 'new' ? Store.insert('point_rules', row) : Store.update('point_rules', id, row); }, 'saved');
        if (ok) ptsRulesSheet();
      } catch (x) {
        var bad = /check constraint|violates|22P02|23514/i.test(String((x && x.message) || x));
        $('#ferr').textContent = bad ? L('The database does not accept this event yet. It needs the round that allows it.', 'قاعدة البيانات لسه مش بتقبل الحدث ده. محتاجة الـ round اللي بيسمح بيه.') : failMsg(x);
      }
    };
  }
  function ptsRuleDelete(id) {
    if (!isAdm()) return;
    var r = (PTS.rules || []).filter(function (x) { return x.id === id; })[0];
    if (!r) return;
    openSheet('<h2>' + T('delete') + '</h2><p class="sub">' + esc(r.name) + '</p><p class="m" style="color:var(--ash)">' + L('The points it already added stay where they are. From now on it stops counting.', 'النقاط اللي اتضافت خلاص بتفضل زي ما هي. من دلوقتي بتبطّل تتحسب.') + '</p><div class="acts"><button class="btn danger" id="ok">' + T('delete') + '</button><button class="btn ghost" id="no">' + T('cancel') + '</button></div>');
    $('#no').onclick = closeSheet;
    $('#ok').onclick = async function () { var ok = await ptsAct(function () { return Store.remove('point_rules', id); }, 'saved'); if (ok) ptsRulesSheet(); };
  }
  function ptsManualSheet() {
    if (!isAdm() && !isMgr()) return;
    var adm = isAdm();
    var team = ptsTeam().filter(function (p) { return adm || p.id !== me.id; });
    if (!team.length) { toast(L('No one on the team yet.', 'مفيش حد في الفريق لسه.')); return; }
    var devVal = ptsRuleValue('suggestion', 10);
    openSheet('<h2>' + (adm ? L('Add or take points', 'زوّد أو اخصم') : L('Record development', 'سجّل تطوير')) + '</h2>' +
      '<p class="sub">' + (adm ? L('You are the one who sees what happens day to day. The reason is required and stays in that person\'s history.', 'انت اللي شايف اللي بيحصل يوم بيوم. السبب إلزامي وبيفضل في سجل الشخص.')
        : L('Development only, and it only ever adds: learning a skill, a new responsibility, a clear quality improvement, or teaching someone else.', 'تطوير بس، وبيزوّد بس: اتعلم مهارة، مسؤولية جديدة، تحسين واضح في الجودة، أو درّب حد تاني.')) + '</p>' +
      '<label class="fld"><span>' + L('Who', 'مين') + '</span><select id="pmu">' + team.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name || p.email) + '</option>'; }).join('') + '</select></label>' +
      (adm ? '<label class="fld"><span>' + L('Category', 'التصنيف') + '</span><select id="pmc"><option value="execution">' + L('Execution', 'تنفيذ') + '</option><option value="development">' + L('Development', 'تطوير') + '</option></select></label>' : '') +
      '<p class="sub" style="margin:-6px 0 12px">' + L('Development: learning a skill, a new responsibility, a clear quality improvement, or teaching someone else. It counts double in the star of the week.', 'تطوير: اتعلم مهارة، مسؤولية جديدة، تحسين واضح في الجودة، أو درّب حد تاني. بيتحسب مرتين في نجم الأسبوع.') + '</p>' +
      '<label class="fld"><span>' + L('Points', 'النقاط') + '</span><input id="pmp" type="number" inputmode="numeric" dir="ltr" placeholder="10 / -5"></label>' +
      '<label class="fld"><span>' + L('Reason (required)', 'السبب (إلزامي)') + '</span><textarea id="pmr" maxlength="300" placeholder="' + L('What it was for', 'اتحسبت على إيه') + '"></textarea></label>' +
      '<p class="sub" style="margin:-6px 0 12px">' + L('It counts in ', 'بتتحسب في ') + monthLabel(ptsMonth) + '</p>' +
      '<p class="err" id="ferr"></p><button class="btn big" id="ok">' + T('save') + '</button>');
    $('#ok').onclick = async function () {
      var u = f('#pmu'), cat = adm ? f('#pmc') : 'development', pv = parseInt(f('#pmp'), 10), rs = f('#pmr').replace(/\s+/g, ' ').trim();
      if (isNaN(pv) || pv === 0) { $('#ferr').textContent = L('Write a number of points, up or down.', 'اكتب عدد النقاط، زيادة أو خصم.'); return; }
      if (cat === 'development' && pv < 0) { $('#ferr').textContent = L('Development only adds. A deduction is an execution note.', 'التطوير بيزوّد بس. الخصم بيتسجل على التنفيذ.'); return; }
      if (!adm && !(pv > 0)) { $('#ferr').textContent = L('Development only adds.', 'التطوير بيزوّد بس.'); return; }
      if (pv < -1000 || pv > 1000) { $('#ferr').textContent = L('That is too many points at once.', 'النقاط كتير أوي مرة واحدة.'); return; }
      if (rs.length < 2) { $('#ferr').textContent = L('The reason is required.', 'السبب إلزامي.'); return; }
      var ok = await ptsAct(function () { return Store.insert('point_entries', { user_id: u, points: pv, kind: 'manual', category: cat, reason: rs.slice(0, 300), month: ptsMonth }); }, 'saved');
      if (ok) closeSheet();
    };
  }

  /* ---------- v153: an admin's points adjustment, and the history screen ---------- */
  var ADJ = { uid: '', busy: false };
  /* the person's own manual entries, out of the ledger the points page already holds for admins */
  function adjList(uid) {
    var box = $('#ajlist'); if (!box) return;
    var rows = (PTS.entries || []).filter(function (r) { return r.user_id === uid && r.kind === 'manual'; })
      .sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); }).slice(0, 8);
    box.innerHTML = rows.length ? rows.map(function (r) {
      var d = Number(r.points) || 0;
      return '<div class="item" style="cursor:default"><div class="t">' + (d > 0 ? '+' : '') + d + ' · ' + esc(r.reason || '') + '</div><div class="m"><span>' + esc(nameOf(r.created_by || r.actor)) + '</span><span>' + I18N.date(r.created_at) + '</span><span>' + I18N.ago(r.created_at) + '</span></div></div>';
    }).join('') : '<p class="sub">' + L('No manual changes yet.', 'مفيش تعديلات يدوية لسه.') + '</p>';
  }
  function adjSheet(uid) {
    if (!isAdm()) return;
    var team = ptsTeam().filter(function (p) { return p.role !== 'admin'; });
    if (!team.length) { toast(L('No one on the team yet.', 'مفيش حد في الفريق لسه.')); return; }
    ADJ.uid = uid || (team[0] && team[0].id) || '';
    openSheet('<h2>' + L('Add or take points', 'زوّد أو اخصم') + '</h2>' +
      '<p class="sub">' + L('It goes into the same points ledger as everything else, with your name and the reason, and the ranking moves at once. A mistake is fixed by a second entry, never by editing the first.', 'بيتسجل في نفس سجل النقاط بتاع كل حاجة، باسمك والسبب، والترتيب بيتحرك على طول. الغلط بيتصلح بقيد تاني، مش بتعديل الأول.') + '</p>' +
      '<label class="fld"><span>' + L('For whom', 'لمين') + '</span><select id="aju">' + team.map(function (p) { return '<option value="' + p.id + '"' + (p.id === ADJ.uid ? ' selected' : '') + '>' + esc(p.name || p.email) + '</option>'; }).join('') + '</select></label>' +
      '<div class="two"><label class="fld"><span>' + L('Points (how many)', 'عدد النقاط') + '</span><input id="ajn" type="number" inputmode="numeric" dir="ltr" min="1" max="1000" placeholder="10"></label>' +
      '<label class="fld"><span>' + L('Add or take', 'زيادة ولا خصم') + '</span><select id="ajd"><option value="1">' + L('Add', 'زيادة') + '</option><option value="-1">' + L('Take', 'خصم') + '</option></select></label></div>' +
      '<label class="fld"><span>' + L('Reason (required)', 'السبب (إلزامي)') + '</span><textarea id="ajr" maxlength="300" placeholder="' + L('What it was for', 'اتحسبت على إيه') + '"></textarea></label>' +
      '<p class="err" id="ajerr"></p><button class="btn big" id="ajok">' + T('save') + '</button>' +
      '<h2 style="margin-top:20px">' + L('Recent changes', 'آخر التعديلات') + '</h2><div id="ajlist"><p class="sub">' + L('Loading…', 'بيحمّل…') + '</p></div>');
    adjList(ADJ.uid);
    $('#aju').onchange = function () { ADJ.uid = this.value; adjList(ADJ.uid); };
    $('#ajok').onclick = async function () {
      var u = $('#aju').value, n = parseInt($('#ajn').value, 10), dir = +$('#ajd').value, rs = $('#ajr').value.replace(/\s+/g, ' ').trim(), err = $('#ajerr');
      err.textContent = '';
      if (!u) { err.textContent = L('Pick a person.', 'اختار حد.'); return; }
      if (!n || n < 1) { err.textContent = L('Write how many points.', 'اكتب عدد النقاط.'); return; }
      if (n > 1000) { err.textContent = L('That is too many points at once.', 'النقاط كتير أوي مرة واحدة.'); return; }
      if (rs.length < 3) { err.textContent = L('The reason is required.', 'السبب إلزامي.'); return; }
      var btn = $('#ajok'); btn.disabled = true;
      try {
        /* the month is the current month in Cairo, not whatever month the points page happens to show */
        await Store.addManualPoints(u, dir * n, rs.slice(0, 300), cairoDay(Date.now()).slice(0, 7));
        $('#ajn').value = ''; $('#ajr').value = '';
        toast(T('saved'));
        PTS.month = null; await load(); await ptsReload(); adjList(u);
      } catch (x) {
        var need = /could not find|does not exist|schema cache|404/i.test(String((x && x.message) || x));
        err.textContent = need ? L('The database needs the round that adds this first.', 'قاعدة البيانات محتاجة الـ round اللي بيضيف ده الأول.') : failMsg(x);
      }
      btn.disabled = false;
    };
  }

  /* the history screen: admin only, paged, and it only reads when the page is opened */
  var AUD = { rows: [], off: 0, more: false, busy: false, kind: '', actor: '', q: '', err: '', loaded: false };
  var AUD_KINDS = [['', 'All', 'الكل'], ['tasks', 'Tasks', 'المهام'], ['clients', 'Clients', 'العملاء'], ['expenses', 'Expenses', 'المصروفات'], ['leaves', 'Leaves', 'الإجازات'], ['attendance', 'Attendance', 'الحضور'], ['point_entries', 'Points', 'النقاط'], ['client_materials', 'Client files', 'ملفات العملاء'], ['assets', 'Files', 'الملفات'], ['broadcasts', 'Broadcast', 'الإعلان']];
  function audKindLabel(k) {
    if (k === '') return L('All', 'الكل');
    if (k === 'point_entries') return L('Points', 'النقاط');
    if (k === 'client_materials') return L('Client files', 'ملفات العملاء');
    if (k === 'assets') return L('Assets', 'الملفات');
    var m = AUD_KINDS.filter(function (x) { return x[0] === k; })[0];
    return m ? L(m[1], m[2] || m[1]) : k;
  }
  function audAction(a) { return a === 'delete' ? L('deleted', 'اتمسح') : a === 'insert' ? L('added', 'اتضاف') : L('changed', 'اتعدل'); }
  /* v153b: the trigger writes its summary in English, so the screen builds its own line from the table,
     the action and the row's own label, in whichever language the person is reading. */
  function audNoun(k) {
    var m = {
      tasks: ['task', 'تاسك'], clients: ['client', 'عميل'], expenses: ['expense', 'مصروف'],
      leaves: ['leave request', 'طلب أجازة'], attendance: ['attendance day', 'يوم حضور'],
      point_entries: ['points entry', 'قيد نقاط'], client_materials: ['client file', 'ملف عميل'],
      assets: ['file', 'ملف'], broadcasts: ['broadcast', 'إعلان'], profiles: ['person', 'شخص'],
      comments: ['comment', 'تعليق'], time_entries: ['time entry', 'تسجيل وقت'],
      account_requests: ['account request', 'طلب حساب'], resignations: ['resignation', 'استقالة']
    }[k];
    return m ? L(m[0], m[1]) : (k || L('record', 'سجل')).replace(/_/g, ' ');
  }
  function audLabel(r) {
    var d = r && r.diff;
    if (d && typeof d === 'object') {
      if (typeof d.audit_label === 'string' && d.audit_label.trim()) return d.audit_label.trim();
      var keys = ['name', 'title', 'description', 'note', 'reason', 'label', 'full_name', 'file_name', 'email', 'summary'];
      for (var i = 0; i < keys.length; i++) { var v = d[keys[i]]; if (typeof v === 'string' && v.trim()) return v.trim(); }
    }
    return '';
  }
  function audLine(r) {
    var verb = r.action === 'delete' ? L('Deleted ', 'مسح ') : r.action === 'insert' ? L('Added ', 'أضاف ') : L('Changed ', 'عدّل ');
    var lb = audLabel(r);
    return verb + audNoun(r.table_name) + (lb ? ' — ' + lb : '');
  }
  function audPill(a) { return a === 'delete' ? 'urgent' : a === 'insert' ? 'ok' : 'soon'; }
  function auditHtml() {
    if (AUD.err === 'need_sql') return '<div class="card"><b>' + L('The history needs its database step first', 'السجل محتاج خطوة قاعدة البيانات الأول') + '</b><p class="m" style="color:var(--ash);margin:8px 0 0">' + L('Once the log table is live this fills itself, and nothing in the app can edit it.', 'أول ما جدول السجل يشتغل، الصفحة بتتملي لوحدها، ومفيش حاجة في التطبيق تقدر تعدله.') + '</p></div>';
    if (AUD.err) return '<div class="card"><b>' + L('Could not load the history', 'معرفتش أجيب السجل') + '</b><p class="m" style="color:var(--ash);margin:8px 0 0">' + esc(AUD.err) + '</p><button class="btn" data-audmore="1" style="margin-top:12px">' + L('Try again', 'جرّب تاني') + '</button></div>';
    if (!AUD.rows.length) return AUD.loaded ? '<p class="sub">' + L('Nothing recorded yet.', 'لسه مفيش حاجة متسجلة.') + '</p>' : '<p class="sub">' + L('Loading…', 'بيحمّل…') + '</p>';
    var out = AUD.rows.map(function (r) {
      var del = r.action === 'delete';
      /* a delete shows both moments, side by side and labelled: the row's own time is the deletion,
         row_created_at is when the record was first written. */
      var when = del
        ? '<div class="m"><span>' + L('Deleted ', 'اتمسح ') + I18N.date(r.at) + '</span>' + (r.row_created_at ? '<span>' + L('Recorded ', 'اتسجل ') + I18N.date(r.row_created_at) + '</span>' : '') + '</div>'
        : '';
      return '<div class="item" style="cursor:default"><div class="t">' + esc(audLine(r)) + '</div>' +
        '<div class="m">' + pill(audPill(r.action), audAction(r.action)) + '<span>' + esc(nameOf(r.actor)) + '</span>' + (del ? '<span>' + I18N.ago(r.at) + '</span>' : '<span>' + I18N.date(r.at) + '</span><span>' + I18N.ago(r.at) + '</span>') + '</div>' +
        when + '</div>';
    }).join('');
    if (AUD.more) out += '<button class="btn ghost" data-audmore="1" style="margin:10px 0 0">' + L('Load more', 'هات أقدم') + '</button>';
    return out;
  }
  async function auditLoad(reset) {
    if (reset) { AUD.rows = []; AUD.off = 0; AUD.more = false; AUD.loaded = false; AUD.err = ''; }
    if (AUD.busy) return;
    AUD.busy = true;
    var box = $('#audlist'); if (box && !AUD.rows.length) box.innerHTML = '<p class="sub">' + L('Loading…', 'بيحمّل…') + '</p>';
    try {
      var rows = await Store.auditPage(AUD.off, 25, AUD.kind, AUD.actor, AUD.q);
      rows = rows || [];
      AUD.rows = AUD.rows.concat(rows); AUD.off += rows.length; AUD.more = rows.length === 25; AUD.loaded = true;
    } catch (x) {
      AUD.err = /could not find|does not exist|schema cache|404/i.test(String((x && x.message) || x)) ? 'need_sql' : String((x && x.message) || x);
    }
    AUD.busy = false;
    var host = $('#audlist'); if (host) host.innerHTML = auditHtml();
  }
  V.history = function () {
    if (!isAdm()) return '<p class="sub">' + L('The history is for admins.', 'السجل للإدارة بس.') + '</p>';
    if (!AUD.loaded && !AUD.busy && !AUD.err) auditLoad(true);
    var people = profiles.filter(function (p) { return !p.disabled_at; }).sort(function (a, b) { return String(a.name || a.email).localeCompare(String(b.name || b.email)); });
    var h = '<h1>' + L('History', 'السجل') + '</h1><p class="sub">' + L('Every change in the app: what happened, to what, who did it and when. Nothing here can be edited, and a deleted row keeps the date it was recorded.', 'كل تغيير في التطبيق: حصل إيه، على إيه، مين عمله وامتى. مفيش حاجة هنا بتتعدل، والسطر المتمسوح بيفضل معاه تاريخ تسجيله.') + '</p>';
    h += '<label class="fld"><span>' + T('search') + '</span><input id="audq" type="search" autocomplete="off" value="' + esc(AUD.q) + '" placeholder="' + L('Search the history', 'دوّر في السجل') + '"></label>';
    h += '<div class="chips wrap" style="margin:0 0 10px">' + AUD_KINDS.map(function (k) { return '<button class="chip' + (AUD.kind === k[0] ? ' on' : '') + '" data-audkind="' + k[0] + '">' + esc(audKindLabel(k[0])) + '</button>'; }).join('') + '</div>';
    h += '<label class="fld"><span>' + L('Who did it', 'مين عمله') + '</span><select id="audwho"><option value="">' + L('Anyone', 'الكل') + '</option>' + people.map(function (p) { return '<option value="' + p.id + '"' + (AUD.actor === p.id ? ' selected' : '') + '>' + esc(p.name || p.email) + '</option>'; }).join('') + '</select></label>';
    h += '<div id="audlist">' + auditHtml() + '</div>';
    return h;
  };

  /* ---------- render + transitions ---------- */
  var inPanel = false, QUICK = { expenses: 1, assets: 1, tasks: 1, leaves: 1, clients: 1, resign: 1, materials: 1 };
  /* the board's remaining cards land after the first paint, so nothing above the fold waits on them */
  function fillBoard(p) {
    var g = p.querySelector('#boardgrid'); if (!g) return;
    var rows = V.lastBoard || [], i = g.children.length;
    var idle = window.requestIdleCallback || function (f) { return setTimeout(f, 16); };
    var chunk = function () {
      if (!g.isConnected || i >= rows.length) return;
      var end = Math.min(i + 12, rows.length), html = '';
      for (; i < end; i++) html += taskCard(rows[i]);
      g.insertAdjacentHTML('beforeend', html);
      if (i < rows.length) idle(chunk, { timeout: 400 });
    };
    idle(chunk, { timeout: 400 });
  }
  function render(dir) {
    if (!inPanel) return;
    if (ORDER[cur] === 'staff' && !isAdm()) cur = 0;
    var stage = $('#stage'), id = ORDER[cur], old = [].slice.call(stage.querySelectorAll('.panel')).pop();
    if (!id || !V[id]) { cur = 0; id = ORDER[0]; }   /* v152: never paint an unknown page over the old one */
    var pnum = pad2(cur + 1), pn = pnum.replace(/[0-9]/g, function (c) { return document.documentElement.lang === 'ar' ? AD[c] : c; });
    var p = document.createElement('div'); p.className = 'panel'; p.setAttribute('data-n', pn); p.innerHTML = '<div class="eyebrow"><span>' + pnum + ' / ' + (document.documentElement.lang === 'ar' ? T(id) : ENNAME[id]) + '</span></div>' + V[id]();
    var keep = old && old.dataset.id === id ? old.scrollTop : 0; p.dataset.id = id; p.dataset.n = pn;
    [].slice.call(stage.querySelectorAll('.panel')).forEach(function (x) { if (x !== old) x.remove(); });
    stage.appendChild(p); p.scrollTop = keep;
    $('#addb').hidden = !QUICK[id] || (id === 'tasks' || id === 'clients' ? !isMgr() : (id === 'materials' && !isAdm()));
    /* v145: the round + never said what it adds. Same size, same place, a name in both languages. */
    var ab = $('#addb'); if (ab) { var albl = L('Add', 'إضافة') + ' · ' + T(id); ab.setAttribute('aria-label', albl); ab.setAttribute('title', albl); }
    bell(); searchFab();
    if (old) {
      if (dir && dir !== 'open' && old.animate) {
        /* page turn: short and snappy, small travel. New page comes from its own side (right = forward, left = back), old one steps back. Transforms and opacity only. */
        var EASE = 'cubic-bezier(.2,.8,.2,1)', DUR = 120, st0 = old.style.transform || 'none', op0 = old.style.opacity || 1;
        old.style.pointerEvents = 'none'; old.style.transform = ''; old.style.opacity = '';
        p.style.zIndex = 2; old.style.zIndex = 1;
        old.animate([{ transform: st0, opacity: op0 }, { transform: 'translate3d(' + (-dir * 18) + 'px,0,0)', opacity: 0 }], { duration: 80, easing: 'ease-out', fill: 'forwards' }).onfinish = function () { old.remove(); };
        var a2 = p.animate([{ transform: 'translate3d(' + (dir * 36) + 'px,0,0)', opacity: 0 }, { transform: 'translate3d(0,0,0)', opacity: 1 }], { duration: DUR, easing: EASE });
        a2.onfinish = function () { p.style.zIndex = ''; old.remove(); };
      } else old.remove();
    } else if (dir === 'open' && p.animate) p.animate([{ transform: 'scale(.94)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.2,.9,.3,1)' });
    fillBoard(p);
    try { document.dispatchEvent(new CustomEvent('crm:render')); } catch (e) {}
    try { if (window.ShadowsInboxAutoMount) window.ShadowsInboxAutoMount(); } catch (e) {}
  }
  /* live drag: the page under the lens leans with the finger while the wheel turns */
  function dragFollow(f) {
    var pn = [].slice.call(document.querySelectorAll('#stage .panel')).pop(); if (!pn) return; pn.style.pointerEvents = 'none';
    var k = Math.max(-1, Math.min(1, f)); pn.style.transition = 'none'; pn.style.transform = 'translate3d(' + (-k * 26).toFixed(1) + 'px,0,0)';
  }
  function dragRelease() {
    [].slice.call(document.querySelectorAll('#stage .panel')).forEach(function (pn) {
      if (!pn.style.transform || pn.style.pointerEvents === '' ) return;
      var st = pn.style.transform, op = pn.style.opacity || 1; pn.style.transform = ''; pn.style.opacity = ''; pn.style.pointerEvents = '';
      if (pn.animate) pn.animate([{ transform: st, opacity: op }, { transform: 'none', opacity: 1 }], { duration: 140, easing: 'cubic-bezier(.2,.9,.3,1)' });
    });
  }
  /* decode the pin and owl art once, up front, so the first page turn never waits on an image */
  ['assets/pin.webp'].forEach(function (u) { var im = new Image(); im.decoding = 'async'; im.src = u; if (im.decode) im.decode().catch(function () {}); });
  function openPanel(anim) { inPanel = true; document.body.classList.add('inpanel'); render(anim || 'open'); }
  /* v152: one door for the wheel and for its preview tiles. A wheel index that has no page behind it
     used to set cur to -1, which painted nothing and left the wheel highlighting a page that never
     opened: the tab looked changed and the content stayed. Now an unknown index is ignored and the
     wheel is put back where the page actually is. */
  function pickFromWheel(i, d) {
    var ni = ORDER.indexOf(DIALORD[i]);
    if (ni < 0 || !ORDER[ni]) { dset(DI(cur)); return; }
    var was = cur; cur = ni; openPanel(was === cur ? 'open' : d || (ni > was ? 1 : -1));
  }
  function showHub() { cur = 0; inPanel = true; document.body.classList.add('inpanel'); render('open'); dset(DI(0)); }
  
  function goto(i, dir) {
    if (!me) { $('#auth').hidden = false; toast(L('Sign in first to open the pages.', 'لازم تدخل الأول عشان تفتح الصفحات.')); return; }
    if (!inPanel) { cur = i; openPanel('open'); dset(DI(i)); return; }
    if (i === cur) return; var d = dir || (DI(i) > DI(cur) ? 1 : -1); cur = i; render(d); dset(DI(i));
  }
  /* v133: the desktop rail in js/desktop.js drives the same pages as the lens wheel */
  window.CRM_DESKTOP_API = {
    order: function () { return ORDER.slice(); },
    signed: function () { return !!me; },
    cur: function () { return cur; },
    label: function (id) { try { return T(id); } catch (e) { return id; } },
    go: function (i) { goto(i); },
    sections: function () { try { return sectionsFor(); } catch (e) { return null; } }
  };

  /* ---------- intro: poster owl, tap to move in until the eye becomes the lens ---------- */
  var AD = '0123456789', intro = { step: 4, N: 4 }, OW = 2064, FACE = [1032, 400], EYE = [959, 519], EYERING = 193;
  /* v152: the attendance filter select assigns this, and it was never declared, so in strict mode that
     change handler threw instead of filtering. */
  var attFilter = 'all';
  function arDig(root) {
    return; var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), n, list = [];
    while ((n = w.nextNode())) { var v = n.nodeValue; if (/[0-9]/.test(v) && v.indexOf('@') < 0 && !/^[\s+\d()-]{7,}$/.test(v) && !(n.parentNode.closest && n.parentNode.closest('script,style,textarea,input'))) list.push(n); }
    list.forEach(function (t) { t.nodeValue = t.nodeValue.replace(/[0-9]/g, function (d) { return AD[d]; }); });
  }
  new MutationObserver(function (ms) { ms.forEach(function (m) { if (m.type === 'characterData') arDig(m.target.parentNode); else m.addedNodes.forEach(function (x) { if (x.nodeType === 1) arDig(x); else if (x.nodeType === 3) arDig(x.parentNode); }); }); }).observe(document.body, { childList: true, subtree: true, characterData: true });
  function owlXf(step, anim) {
    var img = $('#owl'), d = $('#dial').getBoundingClientRect(); if (!d.width) return;
    var cx = d.left + d.width / 2, cy = d.top + d.height / 2, S0 = Math.min(innerWidth * 1.0 / OW, innerHeight * .8 / 1460), Sf = $('#dial').offsetWidth * .5 / EYERING;
    var t = step / intro.N, S = S0 * Math.pow(Sf / S0, t), e = Math.pow(t, 1.6), px = FACE[0] + (EYE[0] - FACE[0]) * e, py = FACE[1] + (EYE[1] - FACE[1]) * e;
    img.style.transition = anim ? 'transform 1.2s cubic-bezier(.45,.05,.25,1)' : 'none';
    img.style.transform = 'translate3d(' + (cx - px * S).toFixed(1) + 'px,' + (cy - py * S).toFixed(1) + 'px,0) scale(' + S.toFixed(4) + ')';
  }
  function introHint() {
    var s = intro.step, dots = ''; for (var i = 0; i < intro.N; i++) dots += '<i' + (i < s ? ' class="on"' : '') + '></i>';
    $('#introhint').innerHTML = '<span>' + T('intro.tap') + '</span><div class="dots">' + dots + '</div>';
    $('#introbrand').style.opacity = s === 0 ? 1 : 0;
  }
  function startIntro() {
    document.body.classList.remove('intro'); cur = 0; inPanel = true; document.body.classList.add('inpanel'); render('open'); dset(DI(0));
  }
  $('#intro').onclick = function () {
    if (intro.step >= intro.N) return; intro.step++; owlXf(intro.step, true); introHint();
    if (intro.step >= intro.N) setTimeout(function () { document.body.classList.remove('intro'); }, 900);
  };
  window.addEventListener('resize', function () { if (!inPanel && me) owlXf(intro.step, false); });

  /* menu */
  /* v145: what is waiting on this person, per screen. The bell has carried a count for a while; the
     navigation now carries the same number on the item it belongs to. */
  function navBadge(id) {
    if (!me) return 0;
    var mine = function (r) { return r.status === 'pending' && (isMgr() || r.user_id === me.id); };
    if (id === 'leaves') return D.leaves.filter(mine).length;
    if (id === 'expenses') return D.expenses.filter(mine).length;
    if (id === 'resign') return D.resignations.filter(mine).length;
    return 0;
  }
  function navBadgeHtml(id) { var n = navBadge(id); return n ? '<span class="cdot" aria-label="' + n + '">' + (n > 9 ? '9+' : n) + '</span>' : ''; }
  /* v148: the fourteen items read as five groups instead of one flat list. Every item stays, and
     inside a group the order is the order they already had. The rail reads the same definition. */
  var SECTIONS = [
    { key: ['Work', 'الشغل'], items: ['home', 'tasks', 'attend', 'leaves'] },
    { key: ['Clients', 'العملاء'], items: ['clients', 'materials'] },
    { key: ['Messages', 'الرسايل'], items: ['inbox', 'chat'] },
    { key: ['Money', 'الفلوس'], items: ['expenses', 'salary', 'points'] },
    { key: ['Account', 'حسابي'], items: ['assets', 'resign', 'me'] },
    { key: ['Admin', 'الإدارة'], items: ['staff', 'history'] }
  ];
  function sectionsFor() {
    return SECTIONS.map(function (sec) {
      return { label: L(sec.key[0], sec.key[1]), items: sec.items.filter(function (id) { return ORDER.indexOf(id) > -1; }).map(function (id) { return { i: ORDER.indexOf(id), id: id, label: T(id) }; }) };
    }).filter(function (sec) { return sec.items.length; });
  }
  function buildMenu() {
    $('#menulist').innerHTML = sectionsFor().map(function (sec) {
      return '<div class="msec" role="presentation">' + esc(sec.label) + '</div>' + sec.items.map(function (it) {
        return '<button class="menuitem' + (inPanel && cur === it.i ? ' on' : '') + '" data-mi="' + it.i + '"><span class="mn">' + pad2(it.i + 1) + '</span><span class="mi">' + esc(it.label) + navBadgeHtml(it.id) + '</span></button>';
      }).join('');
    }).join('');
    $('#bellt').textContent = T('bell'); $('#mout2').textContent = T('logout');
  }
  function openMenu() { buildMenu(); $('#menu').classList.add('on'); $('#menubg').classList.add('on'); }
  function closeMenu() { $('#menu').classList.remove('on'); $('#menubg').classList.remove('on'); }
  /* ---------- internal weekly report per client ---------- */
  function clientWeekly(c) {
    var since = new Date(Date.now() - 7 * 864e5).toISOString(), sd = since.slice(0, 10), mm = ymNow();
    var done = D.tasks.filter(function (t) { return t.client_id === c.id && t.status === 'done' && (t.updated_at || t.created_at) >= since; });
    var open = D.tasks.filter(function (t) { return t.client_id === c.id && t.status !== 'done'; }), late = open.filter(isLate).length;
    var secs = (D.time_entries || []).filter(function (e) { return e.client_id === c.id && (e.started_at || '') >= since; }).reduce(function (a, e) { return a + entSec(e); }, 0);
    var posted = (D.content_items || []).filter(function (x) { return x.client_id === c.id && x.status === 'posted'; });
    var next = (D.content_items || []).filter(function (x) { return x.client_id === c.id && x.status !== 'posted'; }).length;
    var sc = (D.retainers || []).filter(function (r) { return r.client_id === c.id && r.month === mm; });
    var meets = (D.meeting_notes || []).filter(function (x) { return x.client_id === c.id && String(x.meeting_date || x.created_at || '') >= sd; });
    var scTxt = sc.map(function (r) { return r.label + ' ' + (Number(r.delivered) || 0) + '/' + (Number(r.promised) || 0); });
    var text = c.name + ' · ' + L('Weekly report (internal)', 'تقرير الأسبوع (داخلي)') + '\n' + L('Tasks done', 'مهام خلصت') + ': ' + done.length + (done.length ? ' (' + done.map(function (t) { return t.title; }).join(', ') + ')' : '') + '\n' + L('Open', 'مفتوحة') + ': ' + open.length + ' · ' + L('overdue', 'متأخرة') + ': ' + late + '\n' + L('Time', 'الوقت') + ': ' + hms(secs) + '\n' + L('Posted', 'اتنشر') + ': ' + posted.length + ' · ' + L('in pipeline', 'في الطريق') + ': ' + next + (scTxt.length ? '\n' + L('Scope', 'السكوب') + ': ' + scTxt.join(', ') : '') + (meets.length ? '\n' + L('Meetings', 'اجتماعات') + ': ' + meets.length : '');
    var row = function (t, v) { return '<div class="payrow"><div><div class="t">' + t + '</div></div><span class="paytag">' + v + '</span></div>'; };
    openSheet('<div class="rp"><small>' + L('INTERNAL ONLY', 'داخلي فقط') + '</small><h2>' + esc(c.name) + '</h2><p class="sub">' + L('Weekly report, last 7 days', 'تقرير الأسبوع، آخر 7 أيام') + '</p></div><div class="two3 rpk"><div class="kpi"><b>' + done.length + '</b><span>' + L('Done', 'خلصت') + '</span></div><div class="kpi' + (late ? ' red' : '') + '"><b>' + late + '</b><span>' + L('Overdue', 'متأخرة') + '</span></div><div class="kpi"><b>' + hms(secs) + '</b><span>' + L('Time', 'الوقت') + '</span></div></div>' +
      (done.length ? done.slice(0, 8).map(function (t) { return '<div class="item" style="cursor:default"><div class="t">' + esc(t.title) + '</div></div>'; }).join('') : '<div class="calnone">' + L('No tasks finished this week.', 'مفيش مهام خلصت الأسبوع ده.') + '</div>') +
      row(L('Content posted', 'محتوى اتنشر'), posted.length) + row(L('Content in pipeline', 'محتوى في الطريق'), next) + row(L('Meetings', 'اجتماعات'), meets.length) + sc.map(function (r) { return row(esc(r.label), (Number(r.delivered) || 0) + ' / ' + (Number(r.promised) || 0)); }).join('') +
      '<button class="btn big" id="cwcopy" style="margin-top:14px">' + T('rep.copy') + '</button>');
    $('#cwcopy').onclick = function () { try { navigator.clipboard.writeText(text).then(function () { toast(T('rep.copied')); }); } catch (e) {} };
  }
  /* ---------- meeting notes ---------- */
  function meetBlock(c) {
    var rows = (D.meeting_notes || []).filter(function (x) { return x.client_id === c.id; }).sort(function (a, b) { return String(b.meeting_date || b.created_at || '').localeCompare(String(a.meeting_date || a.created_at || '')); });
    return '<h2>' + L('Meeting notes', 'ملاحظات الاجتماعات') + (rows.length ? ' · ' + rows.length : '') + '</h2>' +
      (rows.length ? rows.slice(0, 10).map(function (x) { var acts = x.actions || []; return '<div class="payrow mtg"><div style="flex:1;min-width:0"><div class="t">' + esc(x.title) + '</div><div class="m">' + (x.meeting_date ? '<span>' + I18N.date(x.meeting_date) + '</span>' : '') + '</div>' + (x.body ? '<p class="nd">' + esc(x.body) + '</p>' : '') + acts.map(function (a, i) { return '<div class="mact"><span>' + esc(a.t) + '</span>' + (a.task_id ? '<em>' + L('Task made', 'اتعمل تاسك') + '</em>' : '<button type="button" class="chip on" data-mk="' + x.id + ':' + i + '">' + L('Make task', 'اعمله تاسك') + '</button>') + '</div>'; }).join('') + '</div><button type="button" class="lkdel" data-mdel="' + x.id + '" aria-label="' + T('delete') + '">×</button></div>'; }).join('') : '<div class="calnone">' + L('No meetings logged yet.', 'مفيش اجتماعات متسجلة لسه.') + '</div>') +
      '<div class="two" style="margin-top:8px"><input id="fmt" placeholder="' + L('Meeting title', 'عنوان الاجتماع') + '"><input id="fmd" type="date"></div><textarea id="fmb" style="margin-top:8px" placeholder="' + L('What was said', 'اللي اتقال') + '"></textarea><textarea id="fma" style="margin-top:8px" placeholder="' + L('Action items, one per line', 'المطلوب، كل بند في سطر') + '"></textarea><button class="btn" id="madd" style="margin-top:8px">' + L('Save meeting', 'احفظ الاجتماع') + '</button>';
  }
  function bindMeet(c, reopen) {
    var add = $('#madd'); if (add) add.onclick = function () { var t = f('#fmt').trim(); if (!t) return $('#fmt').focus(); var acts = f('#fma').split('\n').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 20).map(function (x) { return { t: x.slice(0, 120) }; }); act(function () { return Store.insert('meeting_notes', { client_id: c.id, title: t.slice(0, 100), meeting_date: f('#fmd') || null, body: f('#fmb').slice(0, 1000), actions: acts }); }).then(function () { reopen(true); }); };
    [].slice.call(document.querySelectorAll('#sheetin [data-mk]')).forEach(function (b) { b.onclick = function () { var q = b.dataset.mk.split(':'), x = D.meeting_notes.filter(function (r) { return r.id === q[0]; })[0]; if (!x) return; var acts = (x.actions || []).slice(); var a = acts[+q[1]]; if (!a || a.task_id) return; act(async function () { var r = await Store.insert('tasks', { title: a.t, assigned_to: me.id, team: false, priority: 'normal', due_date: null, description: L('From meeting: ', 'من اجتماع: ') + x.title, status: 'todo', client_id: c.id }); acts[+q[1]] = { t: a.t, task_id: r.id }; return Store.update('meeting_notes', x.id, { actions: acts }); }, 'sent').then(function () { reopen(true); }); }; });
    [].slice.call(document.querySelectorAll('#sheetin [data-mdel]')).forEach(function (b) { b.onclick = function () { act(function () { return delOk().then(function () { return Store.remove('meeting_notes', b.dataset.mdel); }); }).then(function () { reopen(true); }); }; });
  }
  $('#burger').onclick = openMenu; $('#menuclose').onclick = closeMenu; $('#menubg').onclick = closeMenu;
  $('#menulist').onclick = function (e) { var b = e.target.closest('[data-mi]'); if (!b) return; closeMenu(); goto(+b.dataset.mi); };
  $('#mout2').onclick = function () { closeMenu(); logout(); };
  $('#addb').onclick = function () { quickAdd(); };
  $('#chatfab').onclick = function () { goto(ORDER.indexOf('chat')); };
  $('#searchfab').onclick = function () { searchSheet(); };

  /* ---------- forms ---------- */
  function f(sel) { return ($(sel, $('#sheetin')) || {}).value || ''; }
  function newTask(cid0, t, uid0) {
    if (!isMgr()) return;
    t = t || null;
    var mgr = isMgr(), pv = null;
    var clSel = '<label class="fld"><span>' + T('f.client') + '</span><select id="fcl"><option value="">' + T('none.client') + '</option>' + D.clients.filter(function (c) { return c.status !== 'closed'; }).map(function (c) { return '<option value="' + c.id + '"' + (c.id === (t ? t.client_id : cid0) ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></label>';
    var tl = teamList();
    var who = mgr ? '<label class="fld"><span>' + T('f.assignee') + '</span><select id="fw">' +
      '<option value="*"' + (t && t.team && !t.team_id ? ' selected' : '') + '>' + T('whole') + '</option>' +
      (tl.length ? '<optgroup label="' + L('A team', 'فريق معيّن') + '">' + tl.map(function (x) { return '<option value="t:' + x.id + '"' + (t && t.team_id === x.id && !t.via_leader ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</optgroup>' : '') +
      (tl.filter(function (x) { return x.leader_id; }).length ? '<optgroup label="' + L('Through the group leader', 'عن طريق ليدر الفريق') + '">' + tl.filter(function (x) { return x.leader_id; }).map(function (x) { var ld = teamLeader(x.id); return '<option value="l:' + x.id + '"' + (t && t.team_id === x.id && t.via_leader ? ' selected' : '') + '>' + esc(x.name) + ' · ' + esc(ld ? (ld.name || ld.email) : '') + '</option>'; }).join('') + '</optgroup>' : '') +
      '<optgroup label="' + L('One person', 'شخص واحد') + '">' + profiles.map(function (p) { return '<option value="' + p.id + '"' + ((t ? t.assigned_to : (uid0 || me.id)) === p.id ? ' selected' : '') + '>' + esc(p.name || p.email) + '</option>'; }).join('') + '</optgroup>' +
      '</select></label>' : '';
    var wtSel = SQL22 ? '<label class="fld"><span>' + L('Work type (it brings its delivery checklist)', 'نوع الشغل (وبيجيب خطوات التسليم بتاعته)') + '</span><select id="fwt"><option value="">' + L('None', 'بدون') + '</option>' + Object.keys(WORK).map(function (w) { return '<option value="' + w + '"' + (t && t.work_type === w ? ' selected' : '') + '>' + workLabel(w) + '</option>'; }).join('') + '</select></label>' : '';
    openSheet('<h2>' + T(t ? 'edit' : 'new.task') + '</h2><label class="fld"><span>' + T('f.title') + '</span><input id="ft" value="' + esc(t ? t.title : '') + '"></label>' + who + clSel + wtSel + '<div class="two"><label class="fld"><span>' + T('f.prio') + '</span><select id="fp">' + options(['low', 'normal', 'high', 'urgent'], 'pr.', t ? t.priority : 'normal') + '</select></label>' +
      (PTS_COLS ? '<label class="fld"><span>' + L('Worth (points)', 'قيمة الـ Task (نقاط)') + '</span><input id="fpts" type="number" min="1" max="100" dir="ltr" inputmode="numeric" value="' + (t && t.points_value != null ? Number(t.points_value) : 5) + '"></label>' : '<label class="fld"><span>' + T('f.due') + '</span><input id="fdu" type="date" dir="ltr" value="' + esc(t && t.due_date ? t.due_date : '') + '"></label>') + '</div>' +
      ((PTS_COLS || SQL17) ? '<label class="fld"><span>' + L('How long it gets (the deadline counts from now)', 'المدة (الديدلاين بيتحسب من دلوقتي)') + '</span><div class="row" style="gap:8px"><input id="fduv" type="number" min="0" step="0.5" dir="ltr" inputmode="decimal" style="flex:1" placeholder="' + L('any number', 'أي رقم') + '" value="' + (t && t.estimate_value != null ? Number(t.estimate_value) : '') + '"><select id="fduu" style="flex:0 0 110px"><option value="days"' + (t && t.estimate_unit === 'hours' ? '' : ' selected') + '>' + L('Days', 'أيام') + '</option><option value="hours"' + (t && t.estimate_unit === 'hours' ? ' selected' : '') + '>' + L('Hours', 'ساعات') + '</option></select></div><div class="chips" id="fdays" style="margin-top:8px">' + [['1', L('Tomorrow', 'بكرة')], ['3', L('3 days', '٣ أيام')], ['7', L('A week', 'أسبوع')], ['14', L('Two weeks', 'أسبوعين')]].map(function (d) { return '<button type="button" data-day="' + d[0] + '">' + d[1] + '</button>'; }).join('') + '</div></label>' : '') + '<label class="fld"><span>' + T('f.desc') + '</span><textarea id="fd">' + esc(t ? (t.description || '') : '') + '</textarea></label>' + '<label class="fld"><span>' + L('Drive link', 'لينك الدرايف') + '</span><input id="fdr" dir="ltr" inputmode="url" autocomplete="off" placeholder="https://drive.google.com/..." value="' + esc(t && t.drive_link ? t.drive_link : '') + '"></label>' + (t ? '' : voiceBox('vb1')) + '<button class="btn big" id="ok">' + T(t ? 'save' : 'send') + '</button>');
    if (!t) bindVoice('vb1', function (r) { pv = r; });
    [].slice.call(document.querySelectorAll('#fdays [data-day]')).forEach(function (b) {
      b.onclick = function () {
        if ($('#fduv')) { $('#fduv').value = b.dataset.day; $('#fduu').value = 'days'; }
        [].slice.call(document.querySelectorAll('#fdays [data-day]')).forEach(function (x) { x.classList.toggle('on', x === b); });
      };
    });
    $('#ok').onclick = async function () {
      if (!f('#ft').trim()) return $('#ft').focus();
      var fwv = mgr ? f('#fw') : me.id;
      var allTeam = fwv === '*', oneTeam = fwv.indexOf('t:') === 0, viaL = fwv.indexOf('l:') === 0;
      var tid = (oneTeam || viaL) ? fwv.slice(2) : null, lead = viaL ? teamLeader(tid) : null;
      if (viaL && !lead) { viaL = false; toast(L('That group has no leader yet, so the task went to the whole group.', 'الفريق ده لسه مفيش ليدر، فالتاسك راحت للفريق كله.')); }
      var team = allTeam || oneTeam || viaL;
      var drv = f('#fdr').trim();
      var row = { title: f('#ft').trim(), assigned_to: team ? (viaL ? lead.id : null) : fwv, team: team, team_id: tid, via_leader: !!viaL, priority: f('#fp'), due_date: f('#fdu') || null, drive_link: drv && goodUrl(drv) ? drv : null, description: f('#fd'), client_id: f('#fcl') || null };
      var wt = SQL22 && f('#fwt') ? f('#fwt') : '';
      row.work_type = wt || null;
      if (wt && (!t || t.work_type !== wt) && !gateSteps(t || {}).length) {
        row.checklist = ((t && t.checklist) || []).concat(delivSteps(wt));
      }
      if (PTS_COLS) {
        var pvN = parseInt(f('#fpts'), 10);
        row.points_value = isNaN(pvN) || pvN < 1 ? 5 : Math.min(100, pvN);
      }
      if (PTS_COLS || SQL17) {
        var durRaw = f('#fduv').trim(), durN = durRaw && Number(durRaw) > 0 ? Number(durRaw) : null;
        row.estimate_value = durN;
        row.estimate_unit = f('#fduu') === 'hours' ? 'hours' : 'days';
        if (PTS_COLS) row.due_date = durN ? null : (t && t.due_date ? t.due_date : null);
      }
      if (!SQL16) { delete row.drive_link; delete row.team_id; if (oneTeam || viaL) { row.team = false; row.assigned_to = me.id; toast(L('Sending to a team needs the activation step. This one went to you.', 'الإرسال لفريق محتاج خطوة التفعيل. التاسك دي راحتلك إنت.')); } }
      if (!SQL22) { delete row.work_type; delete row.via_leader; }
      if (t) {
        var moved = row.assigned_to !== t.assigned_to || !!row.team !== !!t.team;
        var okE = await act(async function () { var r = await Store.update('tasks', t.id, row); if (moved) await notify(row.team ? (row.team_id ? teamIds(row.team_id) : allIds()) : [row.assigned_to], 'task_moved', 'tasks', row.title); return r; }, 'saved');
        if (okE) { closeSheet(); taskDetail(t.id); }
        return;
      }
      row.status = 'todo';
      var ok = await act(async function () { var r = await Store.insert('tasks', row); if (pv) await Store.insert('voice_notes', { task_id: r.id, audio: pv.data, secs: pv.secs }); await notify(team ? (row.team_id ? teamIds(row.team_id) : allIds()) : [row.assigned_to], team ? 'task_team' : 'task_assigned', 'tasks', row.title); return r; }, 'sent');
      if (ok) { closeSheet(); if (uid0) staffSheet(uid0); else goto(ORDER.indexOf('tasks')); }
    };
  }
  /* ---------- checklist and links on a task ---------- */
  function ckChip(t) { var c = t.checklist || []; if (!c.length) return ''; var d = c.filter(function (x) { return x.d; }).length; return '<span class="ckchip">' + d + '/' + c.length + '</span>'; }
  function goodUrl(u) { return /^https?:\/\/[^\s]+\.[^\s]+/i.test(u); }
  function checklistBlock(t, can) {
    var ck = t.checklist || [], d = ck.filter(function (x) { return x.d; }).length;
    return '<h2>' + L('Checklist', 'الخطوات') + (ck.length ? ' · ' + d + '/' + ck.length : '') + '</h2>' + (ck.length ? '<div class="bar"><i style="width:' + Math.round(d / ck.length * 100) + '%"></i></div>' : '') +
      '<div id="cklist">' + ck.map(function (x, i) { return '<button type="button" class="ckrow' + (x.d ? ' on' : '') + '" data-ck="' + i + '"' + (can ? '' : ' disabled') + '><i></i><span>' + esc(x.t) + '</span></button>'; }).join('') + '</div>' +
      (can && isMgr() ? '<div class="row" style="margin-top:8px"><input id="fck" placeholder="' + L('Add a step', 'ضيف خطوة') + '"><button class="btn" id="ckadd">+</button></div>' : '') + (ck.length ? '' : '<div class="calnone">' + L('No steps yet.', 'مفيش خطوات لسه.') + '</div>');
  }
  function linksBlock(t, can, any) {
    if (!any && !isMgr()) can = false;
    var lk = t.links || [];
    return '<h2>' + L('Links', 'الروابط') + '</h2>' + (lk.length ? lk.map(function (x, i) { return '<div class="lkrow"><a href="' + esc(x.u) + '" target="_blank" rel="noopener"><b dir="ltr">' + esc(x.u.replace(/^https?:\/\//, '').replace(/^www\./, '').slice(0, 46)) + '</b></a>' + (can ? '<button type="button" class="lkdel" data-lkdel="' + i + '" aria-label="' + T('delete') + '">×</button>' : '') + '</div>'; }).join('') : '<div class="calnone">' + L('No links yet.', 'مفيش روابط لسه.') + '</div>') +
      (can ? '<div style="margin-top:8px"><input id="flu" dir="ltr" placeholder="' + L('Paste a link', 'الصق الرابط') + '"></div><button class="btn" id="lkadd" style="margin-top:8px">' + L('Add link', 'ضيف رابط') + '</button>' : '');
  }
  /* ---------- payments tracker on a client (managers only) ---------- */
  function invState(v) { return v.status === 'paid' ? 'paid' : (v.due_date && v.due_date < ymd(new Date()) ? 'late' : 'due'); }
  function teamBlock(c) {
    var ms = membersOf(c.id);
    var rows = ms.map(function (p) { var n = D.tasks.filter(function (t) { return t.client_id === c.id && t.assigned_to === p.id && t.status !== 'done'; }).length; return '<div class="payrow"><div><div class="t">' + esc(p.name || p.email) + '</div></div><span class="paytag">' + n + ' ' + L('open', 'مفتوحة') + '</span></div>'; }).join('');
    return '<h2>' + L('Workload on this client', 'الشغل على العميل') + '</h2>' + (rows || '<div class="calnone">' + L('No one is assigned yet.', 'لسه مفيش حد متعين.') + '</div>');
  }
  /* the clients a person is on: one list, used for the number and for the chips */
  function clientsOf(uid) {
    return D.clients.filter(function (c) { return c.status !== 'closed' && D.client_members.some(function (m) { return m.client_id === c.id && m.user_id === uid; }); });
  }
  function workLine(uid, clCount) {
    var cl = clCount == null ? clientsOf(uid).length : clCount;
    var op = D.tasks.filter(function (t) { return t.assigned_to === uid && t.status !== 'done'; });
    var late = op.filter(isLate).length;
    return '<p class="sub">' + cl + ' ' + L(cl === 1 ? 'client' : 'clients', 'عملاء') + ' · ' + op.length + ' ' + L('open tasks', 'مهام مفتوحة') + (late ? ' · ' + late + ' ' + L('overdue', 'متأخرة') : '') + '</p>';
  }
  /* ---------- content calendar ---------- */
  var CSTAT = ['idea', 'design', 'approved', 'posted'], CPLAT = ['Instagram', 'TikTok', 'Facebook', 'LinkedIn', 'YouTube', 'Other'];
  var cstLabel = function (v) { return { idea: L('Idea', 'فكرة'), design: L('In design', 'في التصميم'), approved: L('Approved', 'معتمد'), posted: L('Posted', 'اتنشر') }[v] || v; };
  function contentBlock(c) {
    var rows = (D.content_items || []).filter(function (x) { return x.client_id === c.id; }).sort(function (a, b) { return ((a.status === 'posted') - (b.status === 'posted')) || (a.due_date || '9').localeCompare(b.due_date || '9'); });
    var n = rows.filter(function (x) { return x.status !== 'posted'; }).length;
    return '<h2>' + L('Content calendar', 'كالندر المحتوى') + (rows.length ? ' · ' + n : '') + '</h2>' +
      (rows.length ? rows.slice(0, 40).map(function (x) { var late = x.status !== 'posted' && x.due_date && x.due_date < ymd(new Date()); return '<div class="payrow cnt ' + (x.status === 'posted' ? 'paid' : '') + (late ? ' late' : '') + '"><div><div class="t">' + esc(x.title) + '</div><div class="m"><span>' + esc(x.platform || '') + '</span>' + (x.due_date ? '<span>' + I18N.date(x.due_date) + '</span>' : '') + '</div></div><button type="button" class="chip' + (x.status === 'posted' ? '' : ' on') + '" data-cst="' + x.id + '">' + cstLabel(x.status) + '</button><button type="button" class="lkdel" data-cdel="' + x.id + '" aria-label="' + T('delete') + '">×</button></div>'; }).join('') : '<div class="calnone">' + L('Nothing planned yet.', 'مفيش محتوى مخطط لسه.') + '</div>') +
      '<div class="two" style="margin-top:8px"><input id="fct" placeholder="' + L('Post or reel idea', 'فكرة البوست أو الريل') + '"><select id="fcp">' + CPLAT.map(function (p) { return '<option>' + p + '</option>'; }).join('') + '</select></div><div class="row" style="margin-top:8px"><input id="fcd" type="date"><button class="btn" id="cadd">' + L('Add', 'ضيف') + '</button></div>';
  }
  function bindContent(c, reopen) {
    var add = $('#cadd'); if (add) add.onclick = function () { var t = f('#fct').trim(); if (!t) return $('#fct').focus(); act(function () { return Store.insert('content_items', { client_id: c.id, title: t.slice(0, 100), platform: f('#fcp'), due_date: f('#fcd') || null, status: 'idea' }); }).then(function () { reopen(true); }); };
    [].slice.call(document.querySelectorAll('#sheetin [data-cst]')).forEach(function (b) { b.onclick = function () { var x = D.content_items.filter(function (r) { return r.id === b.dataset.cst; })[0]; if (!x) return; var nx = CSTAT[(CSTAT.indexOf(x.status) + 1) % CSTAT.length]; act(function () { return Store.update('content_items', x.id, { status: nx }); }).then(function () { reopen(true); }); }; });
    [].slice.call(document.querySelectorAll('#sheetin [data-cdel]')).forEach(function (b) { b.onclick = function () { act(function () { return delOk().then(function () { return Store.remove('content_items', b.dataset.cdel); }); }).then(function () { reopen(true); }); }; });
  }
  /* ---------- time tracking ---------- */
  function hms(sec) { sec = Math.max(0, Math.round(sec)); if (sec < 60) return sec + 's'; var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60); return h + 'h ' + ('0' + m).slice(-2) + 'm'; }
  function entSec(e) { return e.ended_at ? Number(e.seconds) || 0 : Math.max(0, (Date.now() - new Date(e.started_at).getTime()) / 1000); }
  function myTimer() { return (D.time_entries || []).filter(function (e) { return e.user_id === me.id && !e.ended_at; })[0]; }
  function timeBlock(t) {
    var es = (D.time_entries || []).filter(function (e) { return e.task_id === t.id; });
    var tot = es.reduce(function (s, e) { return s + entSec(e); }, 0), run = myTimer();
    var mine = run && run.task_id === t.id;
    return '<div class="tmrow"><div><small>' + L('Time on this task', 'الوقت على المهمة') + '</small><b class="tmv" ' + (mine ? 'data-tbase="' + (tot - entSec(run)) + '" data-tstart="' + new Date(run.started_at).getTime() + '"' : '') + '>' + hms(tot) + '</b></div><button type="button" class="btn ' + (mine ? '' : 'ghost') + '" data-tmr="' + t.id + '">' + (mine ? L('Stop', 'وقّف') : L('Start timer', 'ابدأ التايمر')) + '</button></div>';
  }
  function toggleTimer(t) {
    var run = myTimer();
    return act(async function () {
      if (run) await Store.update('time_entries', run.id, { ended_at: new Date().toISOString(), seconds: Math.round(entSec(run)) });
      if (!run || run.task_id !== t.id) await Store.insert('time_entries', { task_id: t.id, client_id: t.client_id || null, started_at: new Date().toISOString(), ended_at: null, seconds: 0 });
    });
  }
  function clientTimeBlock(c) {
    var mm = ymNow(), es = (D.time_entries || []).filter(function (e) { return e.client_id === c.id && (e.started_at || '').slice(0, 7) === mm; });
    if (!es.length) return '';
    var by = {}; es.forEach(function (e) { by[e.user_id] = (by[e.user_id] || 0) + entSec(e); });
    var tot = es.reduce(function (s, e) { return s + entSec(e); }, 0);
    return '<h2>' + L('Time this month', 'وقت الشهر') + ' · ' + hms(tot) + '</h2>' + Object.keys(by).sort(function (a, b) { return by[b] - by[a]; }).map(function (u) { return '<div class="payrow"><div><div class="t">' + esc(nameOf(u)) + '</div></div><span class="paytag">' + hms(by[u]) + '</span></div>'; }).join('');
  }
  setInterval(function () { [].forEach.call(document.querySelectorAll('[data-tstart]'), function (el) { el.textContent = hms(Number(el.dataset.tbase) + (Date.now() - Number(el.dataset.tstart)) / 1000); }); }, 1000);
  /* ---------- monthly scope: promised vs delivered ---------- */
  function ymNow() { return ymd(new Date()).slice(0, 7); }
  function scopeBlock(c) {
    var mm = ymNow(), all = (D.retainers || []).filter(function (r) { return r.client_id === c.id; });
    var cur = all.filter(function (r) { return r.month === mm; }), prev = all.filter(function (r) { return r.month !== mm; });
    var mgr = isMgr();
    var h = '<h2>' + L('Monthly scope', 'سكوب الشهر') + '</h2>';
    if (!cur.length && !prev.length && !mgr) return h + '<div class="calnone">' + L('No scope set yet.', 'لسه مفيش سكوب.') + '</div>';
    h += cur.map(function (r) { var pr = Number(r.promised) || 0, dl = Number(r.delivered) || 0, pc = pr ? Math.min(100, Math.round(dl * 100 / pr)) : 0; return '<div class="scrow' + (dl >= pr && pr ? ' full' : '') + '"><div class="sct"><b>' + esc(r.label) + '</b><span class="scn">' + dl + ' / ' + pr + '</span>' + (mgr || membersOf(c.id).some(function (p) { return p.id === me.id; }) ? '<div class="scbt"><button type="button" class="chip" data-scd="' + r.id + ':-1">−1</button><button type="button" class="chip" data-scd="' + r.id + ':1">+1</button>' + (mgr ? '<button type="button" class="chip" data-scx="' + r.id + '">×</button>' : '') + '</div>' : '') + '</div><i class="scbar"><u style="width:' + pc + '%"></u></i></div>'; }).join('');
    if (!cur.length && prev.length && mgr) h += '<button class="btn ghost" id="scnew">' + L('Start this month from last month', 'ابدأ الشهر من الشهر اللي فات') + '</button>';
    if (!cur.length && !prev.length) h += '<div class="calnone">' + L('No scope set yet.', 'لسه مفيش سكوب.') + '</div>';
    if (mgr) h += '<div class="two" style="margin-top:8px"><input id="fsl" placeholder="' + L('e.g. Instagram posts', 'مثلا: بوستات انستجرام') + '"><input id="fsp" type="number" inputmode="numeric" min="1" placeholder="' + L('Per month', 'في الشهر') + '"></div><button class="btn" id="scadd" style="margin-top:8px">' + L('Add to scope', 'ضيف للسكوب') + '</button>';
    return h;
  }
  function bindScope(c, reopen) {
    var mm = ymNow();
    var add = $('#scadd'); if (add) add.onclick = function () { var l = f('#fsl').trim(), n = parseInt(f('#fsp'), 10); if (!l) return $('#fsl').focus(); if (!(n > 0)) return $('#fsp').focus(); act(function () { return Store.insert('retainers', { client_id: c.id, month: mm, label: l.slice(0, 60), promised: n, delivered: 0 }); }).then(function () { reopen(true); }); };
    var nw = $('#scnew'); if (nw) nw.onclick = function () { var last = (D.retainers || []).filter(function (r) { return r.client_id === c.id; }).sort(function (a, b) { return b.month.localeCompare(a.month); }); var lm = last[0] && last[0].month; var rows = last.filter(function (r) { return r.month === lm; }); act(function () { return Promise.all(rows.map(function (r) { return Store.insert('retainers', { client_id: c.id, month: mm, label: r.label, promised: r.promised, delivered: 0 }); })); }).then(function () { reopen(true); }); };
    [].slice.call(document.querySelectorAll('#sheetin [data-scd]')).forEach(function (b) { b.onclick = function () { var p = b.dataset.scd.split(':'), r = D.retainers.filter(function (x) { return x.id === p[0]; })[0]; if (!r) return; var v = Math.max(0, (Number(r.delivered) || 0) + Number(p[1])); act(function () { return Store.update('retainers', r.id, { delivered: v }); }).then(function () { reopen(true); }); }; });
    [].slice.call(document.querySelectorAll('#sheetin [data-scx]')).forEach(function (b) { b.onclick = function () { act(function () { return delOk().then(function () { return Store.remove('retainers', b.dataset.scx); }); }).then(function () { reopen(true); }); }; });
  }
  function payBlock(c) {
    if (!isMgr()) return '';
    var vs = D.invoices.filter(function (v) { return v.client_id === c.id; }).sort(function (a, b) { return (a.status === 'paid') - (b.status === 'paid') || (a.due_date || '9').localeCompare(b.due_date || '9'); });
    var owed = vs.filter(function (v) { return v.status !== 'paid'; }).reduce(function (s, v) { return s + Number(v.amount || 0); }, 0);
    var paid = vs.filter(function (v) { return v.status === 'paid'; }).reduce(function (s, v) { return s + Number(v.amount || 0); }, 0);
    return '<h2>' + L('Payments', 'المدفوعات') + '</h2>' + (vs.length ? '<div class="two3 payk"><div class="kpi red"><b>' + money(owed) + '</b><span>' + L('Waiting', 'مستني') + '</span></div><div class="kpi"><b>' + money(paid) + '</b><span>' + L('Paid', 'اتدفع') + '</span></div></div>' : '') +
      vs.map(function (v) { var st = invState(v); return '<div class="payrow ' + st + '"><div><div class="t">' + esc(v.title) + '</div><div class="m"><span>' + money(v.amount) + '</span>' + (v.due_date ? '<span>' + I18N.date(v.due_date) + '</span>' : '') + '<span class="paytag">' + (st === 'paid' ? L('Paid', 'اتدفع') : st === 'late' ? L('Overdue', 'متأخرة') : L('Waiting', 'مستني')) + '</span></div></div><button type="button" class="btn ghost paybtn" data-paytog="' + v.id + '">' + (st === 'paid' ? L('Undo', 'تراجع') : L('Mark paid', 'اتدفع')) + '</button><button type="button" class="lkdel" data-paydel="' + v.id + '" aria-label="' + T('delete') + '">×</button></div>'; }).join('') +
      (vs.length ? '' : '<div class="calnone">' + L('No invoices yet.', 'مفيش فواتير لسه.') + '</div>') +
      '<div class="two" style="margin-top:8px"><input id="fpt" placeholder="' + L('Invoice title', 'اسم الفاتورة') + '"><input id="fpa" type="number" inputmode="decimal" min="0" placeholder="' + L('Amount', 'المبلغ') + '"></div><div class="row" style="margin-top:8px"><input id="fpd" type="date"><button class="btn" id="payadd">' + L('Add invoice', 'ضيف فاتورة') + '</button></div>';
  }
  function bindPay(c, reopen) {
    var add = $('#payadd'); if (add) add.onclick = function () {
      var t = f('#fpt').trim(), a = parseFloat(f('#fpa')); if (!t) return $('#fpt').focus(); if (!(a > 0)) return $('#fpa').focus();
      act(function () { return Store.insert('invoices', { client_id: c.id, title: t.slice(0, 80), amount: a, due_date: f('#fpd') || null, status: 'sent' }); }).then(function () { reopen(true); });
    };
    [].slice.call(document.querySelectorAll('#sheetin [data-paytog]')).forEach(function (b) { b.onclick = function () { var v = D.invoices.filter(function (x) { return x.id === b.dataset.paytog; })[0]; if (!v) return; var paid = v.status === 'paid'; act(function () { return Store.update('invoices', v.id, { status: paid ? 'sent' : 'paid', paid_at: paid ? null : new Date().toISOString() }); }).then(function () { reopen(true); }); }; });
    [].slice.call(document.querySelectorAll('#sheetin [data-paydel]')).forEach(function (b) { b.onclick = function () { act(function () { return delOk().then(function () { return Store.remove('invoices', b.dataset.paydel); }); }).then(function () { reopen(true); }); }; });
  }
  /* ---------- notes log on a client ---------- */
  function notesBlock(c) {
    var ns = D.client_notes.filter(function (n) { return n.client_id === c.id; }).sort(function (a, b) { return (b.created_at || '').localeCompare(a.created_at || ''); });
    return '<h2>' + L('Notes', 'الملاحظات') + (ns.length ? ' · ' + ns.length : '') + '</h2><div class="row"><input id="fcn" placeholder="' + L('Call, meeting, decision…', 'مكالمة، اجتماع، قرار…') + '"><button class="btn" id="cnadd">+</button></div>' +
      (ns.length ? ns.slice(0, 30).map(function (n) { return '<div class="cnrow"><div class="cnh"><b>' + esc(nameOf(n.user_id)) + '</b><small>' + I18N.ago(n.created_at) + '</small>' + (isMgr() || n.user_id === me.id ? '<button type="button" class="lkdel" data-cndel="' + n.id + '" aria-label="' + T('delete') + '">×</button>' : '') + '</div><div>' + esc(n.body) + '</div></div>'; }).join('') : '<div class="calnone">' + L('No notes yet.', 'مفيش ملاحظات لسه.') + '</div>');
  }
  function bindTaskExtras(t, id, can, reopen, table) {
    if (!can) return;
    var save = function (patch) { return act(function () { return Store.update(table || 'tasks', id, patch); }); };
    [].slice.call(document.querySelectorAll('#sheetin [data-ck]')).forEach(function (b) {
      b.onclick = function () { var i = +b.dataset.ck, ck = (t.checklist || []).map(function (x) { return { t: x.t, d: x.d }; }); ck[i].d = !ck[i].d; t.checklist = ck; b.classList.toggle('on', ck[i].d); save({ checklist: ck }).then(function () { reopen(true); }); };
    });
    var add = $('#ckadd'); if (add) { var go = function () { var v = f('#fck').trim(); if (!v) return; var ck = (t.checklist || []).concat([{ t: v.slice(0, 120), d: false }]); save({ checklist: ck }).then(function () { reopen(true); }); }; add.onclick = go; $('#fck').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } }; }
    [].slice.call(document.querySelectorAll('#sheetin [data-lkdel]')).forEach(function (b) { b.onclick = function () { var lk = (t.links || []).slice(); lk.splice(+b.dataset.lkdel, 1); save({ links: lk }).then(function () { reopen(true); }); }; });
    var la = $('#lkadd'); if (la) la.onclick = function () { var u = f('#flu').trim(); if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u; if (!goodUrl(u)) { toast(T('a.badurl')); return $('#flu').focus(); } var lk = (t.links || []).concat([{ n: '', u: u }]); save({ links: lk }).then(function () { reopen(true); }); };
  }
  /* ---------- the delivery inside the task, and the leader handing it to the group ---------- */
  function deliveryHtml(t, can) {
    var g = gateSteps(t), gd = g.filter(function (x) { return x.d; }).length;
    var head = '<h2>' + L('Delivery', 'التسليم') + (g.length ? ' · ' + gd + '/' + g.length : '') + '</h2>';
    var done = delivered(t);
    var sub = done
      ? '<p class="sub" style="margin:0 0 8px">' + L('Delivered', 'اتسلّم') + (t.delivered_at ? ' · ' + I18N.date(t.delivered_at) + ' · ' + hm(t.delivered_at) : '') + '</p>'
      : '<p class="sub" style="margin:0 0 8px">' + L('A task does not close without the delivery link and the note.', 'الـ Task مش بتتقفل غير بلينك التسليم والملاحظة.') + '</p>';
    if (!can) return head + sub + (done
      ? '<div class="lkrow"><a href="' + esc(t.delivery_link) + '" target="_blank" rel="noopener"><b dir="ltr">' + esc(String(t.delivery_link).replace(/^https?:\/\//, '').slice(0, 46)) + '</b></a></div><p>' + esc(t.delivery_note) + '</p>'
      : '<div class="calnone">' + L('Not delivered yet.', 'لسه متسلّمش.') + '</div>');
    return head + sub +
      '<label class="fld"><span>' + L('Delivery link', 'لينك التسليم') + '</span><input id="fdl" dir="ltr" inputmode="url" autocomplete="off" placeholder="https://" value="' + esc(t.delivery_link || '') + '"></label>' +
      '<label class="fld"><span>' + L('Delivery note', 'ملاحظة التسليم') + '</span><textarea id="fdn" maxlength="300" placeholder="' + L('What was delivered, where, and anything the client should know', 'اتسلّم إيه، فين، وأي ملاحظة للعميل') + '">' + esc(t.delivery_note || '') + '</textarea></label>' +
      '<button class="btn" id="dlvsave">' + (done ? L('Update the delivery', 'تعديل التسليم') : L('Deliver', 'تسليم')) + '</button>';
  }
  function distributeHtml(t) {
    if (!t.via_leader || !t.team_id) return '';
    var lead = teamLeader(t.team_id);
    if (!lead || lead.id !== me.id) return '<p class="sub">' + L('Sent through the group leader: ', 'ماشية عن طريق ليدر الفريق: ') + esc(lead ? (lead.name || lead.email) : '-') + '</p>';
    var ms = profiles.filter(function (p) { return p.team === t.team_id && p.id !== me.id && !p.disabled_at; });
    return '<h2>' + L('Hand it to your group', 'وزّعها على فريقك') + '</h2><p class="sub">' + L('Pick who does it. It moves to their name and they get a notification.', 'اختار مين ينفّذها. هتتحوّل باسمه وهيوصل إشعار.') + '</p>' +
      (ms.length ? '<div class="pick">' + ms.map(function (p) { return '<button class="pk" data-dst="' + t.id + ':' + p.id + '">' + avatar(p) + '<span>' + esc(p.name || p.email) + '</span></button>'; }).join('') + '</div>'
        : '<div class="calnone">' + L('Nobody else on this group.', 'مفيش حد تاني في الفريق ده.') + '</div>');
  }
  function taskDetail(id) {
    var t = D.tasks.filter(function (x) { return x.id === id; })[0]; if (!t) return;
    var cm = D.task_comments.filter(function (c) { return c.task_id === id; }).sort(function (a, b) { return a.created_at.localeCompare(b.created_at); });
    var canSt = isMgr() || t.assigned_to === me.id || t.created_by === me.id;
    var members = profiles.filter(function (p) { return p.id !== t.created_by; });
    var team = t.team ? '<div class="ack">' + members.map(function (p) { return '<span class="' + (acked(t, p.id) ? 'y' : '') + '">' + (acked(t, p.id) ? '✓ ' : '') + esc(p.name || p.email) + '</span>'; }).join('') + '</div>' + (t.created_by !== me.id && !acked(t, me.id) ? '<button class="btn ok" id="ack" style="width:100%;margin-bottom:10px">' + T('ack.mine') + '</button>' : '') : '';
    openSheet('<h2>' + esc(t.title) + '</h2>' + datesLine(t) + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">' + (t.client_id ? '<button class="pill" data-client="' + t.client_id + '">' + esc(clientName(t.client_id)) + '</button>' : '') + (t.team ? '<span class="pill">' + (t.team_id ? esc(teamLabel(t.team_id)) : T('whole')) + '</span>' : '') + (t.drive_link ? '<a class="pill" href="' + esc(t.drive_link) + '" target="_blank" rel="noopener">Drive ↗</a>' : '') + (t.estimate_value != null ? '<span class="pill">' + esc(String(t.estimate_value)) + ' ' + (t.estimate_unit === 'hours' ? L('h', 'ساعة') : L('d', 'يوم')) + '</span>' : '') + (t.due_time ? '<span class="pill" dir="ltr">' + esc(String(t.due_time).slice(0, 5)) + '</span>' : '') + pill(t.status, T('st.' + t.status)) + pill(t.priority, T('pr.' + t.priority)) + (t.work_type ? '<span class="pill">' + esc(workLabel(t.work_type)) + '</span>' : '') + (t.via_leader ? '<span class="pill">' + L('With the leader', 'مع الليدر') + '</span>' : '') + (isLate(t) ? pill('urgent', T('overdue')) : '') + '</div><p style="color:var(--ash)">' + T('from.admin') + ': ' + esc(nameOf(t.created_by)) + ' · ' + (t.team ? T('whole') : t.assigned_to ? T('to') + ': ' + esc(nameOf(t.assigned_to)) : '') + (t.due_date ? ' · ' + I18N.date(t.due_date) : '') + '</p><p>' + esc(t.description) + '</p>' + team + checklistBlock(t, canSt) + deliveryHtml(t, canSt) + distributeHtml(t) + linksBlock(t, canSt) +
      '<div id="vlist"></div>' + voiceBox('vb2') +
      (canSt ? '<label class="fld"><span>' + T('f.status') + '</span><select id="fs">' + options(['todo', 'in_progress', 'done'], 'st.', t.status) + '</select></label>' : '') +
      (canSt ? timeBlock(t) : '') +
      '<h2>' + T('comments') + '</h2>' + (cm.length ? cm.map(function (c) { return '<div class="cm"><small>' + esc(nameOf(c.user_id)) + ' · ' + I18N.ago(c.created_at) + '</small><div>' + esc(c.body) + '</div></div>'; }).join('') : '<div class="empty" style="padding:8px">' + T('none') + '</div>') +
      '<div class="row" style="margin-top:10px"><input id="fcm" placeholder="' + T('comment.ph') + '"><button class="btn" id="cmok">' + T('send') + '</button></div>' + (isMgr() ? '<div class="acts"><button class="btn" id="ted">' + T('edit') + '</button><button class="btn ghost danger" id="tdel">' + T('delete') + '</button></div>' : ''));
    var tb = document.querySelector('#sheetin [data-tmr]'); if (tb) tb.onclick = function () { toggleTimer(t).then(function () { taskDetail(id); }); };
    var others = function () { return [t.created_by, t.assigned_to].concat(t.team ? allIds() : []); };
    bindTaskExtras(t, id, canSt, function (keep) { var y = $('#sheet').scrollTop; taskDetail(id); if (keep) $('#sheet').scrollTop = y; });
    Store.where('voice_notes', 'task_id', id).then(function (rows) {
      var box = $('#vlist'); if (!box || !rows.length) return;
      box.innerHTML = '<h2>' + T('voice.h') + '</h2>';
      rows.forEach(function (v) { var d = document.createElement('div'); d.className = 'cm'; var sm = document.createElement('small'); sm.textContent = nameOf(v.user_id) + ' · ' + I18N.ago(v.created_at) + ' · ' + fmt(v.secs || 0); var au = document.createElement('audio'); au.controls = true; au.preload = 'none'; au.src = v.audio; d.appendChild(sm); d.appendChild(wave(v.id || v.created_at)); d.appendChild(au); box.appendChild(d); });
    }).catch(function () {});
    bindVoice('vb2', function (r) { act(async function () { await Store.insert('voice_notes', { task_id: id, audio: r.data, secs: r.secs }); await notify(others(), 'task_comment', 'tasks', t.title, id); }).then(function () { taskDetail(id); }); });
    var dsv = $('#dlvsave');
    if (dsv) dsv.onclick = function () {
      var u = f('#fdl').trim(), n = f('#fdn').replace(/\s+/g, ' ').trim();
      if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
      if (!goodUrl(u)) { toast(T('a.badurl')); return $('#fdl').focus(); }
      if (n.length < 2) { toast(L('Write the delivery note.', 'اكتب ملاحظة التسليم.')); return $('#fdn').focus(); }
      act(function () { return Store.update('tasks', id, { delivery_link: u, delivery_note: n.slice(0, 300), delivered_at: new Date().toISOString() }); }, 'saved').then(function () { taskDetail(id); });
    };
    var s = $('#fs');
    if (s) s.onchange = function () {
      if (s.value === 'done' && closeWhy(t)) {
        var why = closeWhy(t);
        s.value = t.status;
        toast(why);
        var dl = $('#fdl'); if (dl) dl.scrollIntoView({ block: 'center' });
        return;
      }
      act(async function () { await Store.update('tasks', id, { status: s.value }); if (s.value === 'done') { window.__fx = 1; await notify([t.created_by], 'task_done', 'tasks', t.title); } }, 'saved').then(function () { taskDetail(id); });
    };
    if ($('#ack')) $('#ack').onclick = function () { act(async function () { await Store.insert('task_ack', { task_id: id }); await notify([t.created_by], 'task_ack', 'tasks', t.title); }, 'ack.ok').then(function () { taskDetail(id); }); };
    $('#cmok').onclick = function () { var b = f('#fcm').trim(); if (!b) return; act(async function () { await Store.insert('task_comments', { task_id: id, body: b }); await notify(others(), 'task_comment', 'tasks', t.title, id); }).then(function () { taskDetail(id); }); };
    if ($('#ted')) $('#ted').onclick = function () { newTask(null, t); };
    if ($('#tdel')) $('#tdel').onclick = function () { act(function () { return delOk().then(function () { return Store.remove('tasks', id); }); }, 'saved').then(function (ok) { if (ok) closeSheet(); }); };
  }
  function newLeave() {
    var today = new Date().toISOString().slice(0, 10);
    openSheet('<h2>' + T('new.leave') + '</h2><label class="fld"><span>' + T('f.type') + '</span><select id="fl">' + options(['annual', 'sick', 'unpaid', 'emergency'], 'lt.', 'annual') + '</select></label><div class="two"><label class="fld"><span>' + T('f.from') + '</span><input id="fa" type="date" value="' + today + '" dir="ltr"></label><label class="fld"><span>' + T('f.to') + '</span><input id="fb" type="date" value="' + today + '" dir="ltr"></label></div><label class="fld"><span>' + T('f.reason') + '</span><textarea id="fr"></textarea></label><p class="err" id="ferr"></p><button class="btn big" id="ok">' + T('send') + '</button>');
    $('#ok').onclick = async function () {
      var a = f('#fa'), b = f('#fb'), err = $('#ferr'); if (!a || !b || b < a) { err.textContent = T('baddates'); return; }
      var clash = D.leaves.some(function (l) { return l.user_id === me.id && (l.status === 'pending' || l.status === 'approved') && !(b < l.start_date || a > l.end_date); });
      if (clash) { err.textContent = T('overlap'); return; }
      var lt = f('#fl'); var ok = await act(async function () { await Store.insert('leaves', { type: lt, start_date: a, end_date: b, days: daysBetween(a, b), reason: f('#fr'), status: 'pending' }); await notify(admins(), 'leave_req', 'leaves', lt); }, 'sent'); if (ok) { closeSheet(); goto(ORDER.indexOf('leaves')); }
    };
  }
  function decideButtons(kind, id, row, yes, no, yesCls) {
    return (isMgr() && row.status === 'pending' ? '<label class="fld"><span>' + T('note') + '</span><input id="fn"></label><div class="acts"><button class="btn ok" id="dy">' + T(yes) + '</button><button class="btn danger" id="dn">' + T(no) + '</button></div>' : '') +
      (row.user_id === me.id && row.status === 'pending' ? '<div class="acts"><button class="btn" id="dc">' + T(kind === 'leaves' ? 'cancelreq' : 'withdraw') + '</button></div>' : '');
  }
  function wireDecide(kind, id, yesSt, noSt, selfSt, reopen) {
    var go = function (st) { return function () { var row = D[kind].filter(function (x) { return x.id === id; })[0], note = f('#fn'); act(async function () { await Store.update(kind, id, { status: st, decided_by: me.id, decision_note: note }); await logDecision(kind, row, st, note); }, 'saved').then(closeSheet); }; };
    if ($('#dy')) { $('#dy').onclick = go(yesSt); $('#dn').onclick = go(noSt); }
    if ($('#dc')) $('#dc').onclick = function () { act(function () { return Store.update(kind, id, { status: selfSt }); }, 'saved').then(closeSheet); };
  }
  /* v153: every record shows when it was written and, when it has been changed since, when */
  function chgTag(row) {
    if (!row || !row.updated_at || !row.created_at) return '';
    if (String(row.updated_at).slice(0, 16) === String(row.created_at).slice(0, 16)) return '';
    return '<span class="chg">' + L('changed ', 'اتعدل ') + I18N.date(row.updated_at) + '</span>';
  }
  function datesLine(row) {
    if (!row) return '';
    var made = row.created_at ? I18N.date(row.created_at) : '';
    var ch = (row.updated_at && row.created_at && String(row.updated_at).slice(0, 16) !== String(row.created_at).slice(0, 16)) ? row.updated_at : '';
    if (!made && !ch) return '';
    return '<p class="m" style="color:var(--ash);margin:2px 0 10px">' + (made ? L('Added ', 'اتضاف ') + made : '') + (ch ? (made ? ' · ' : '') + L('last change ', 'آخر تعديل ') + I18N.date(ch) : '') + '</p>';
  }
  function leaveDetail(id) {
    var l = D.leaves.filter(function (x) { return x.id === id; })[0]; if (!l) return;
    openSheet('<h2>' + T('lt.' + l.type) + ' · ' + l.days + ' ' + (I18N.lang === 'ar' ? T('dayn') : (Number(l.days) === 1 ? 'day' : 'days')) + '</h2>' + datesLine(l) + '<div style="margin-bottom:8px">' + pill(l.status, T('ls.' + l.status)) + '</div><p style="color:var(--ash)">' + esc(nameOf(l.user_id)) + '</p><p dir="ltr" style="text-align:start">' + I18N.date(l.start_date) + ' → ' + I18N.date(l.end_date) + '</p><p>' + esc(l.reason) + '</p>' + (l.decision_note ? '<p class="cm">' + esc(l.decision_note) + '</p>' : '') + decideButtons('leaves', id, l, 'approve', 'reject'));
    wireDecide('leaves', id, 'approved', 'rejected', 'cancelled');
  }
  function newResign() {
    var d = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
    openSheet('<h2>' + T('new.resign') + '</h2><p class="sub">' + T('resign.warn') + '</p><label class="fld"><span>' + T('f.lastday') + '</span><input id="fa" type="date" value="' + d + '" dir="ltr"></label><label class="fld"><span>' + T('f.reason') + '</span><textarea id="fr"></textarea></label><button class="btn big" id="ok">' + T('send') + '</button>');
    $('#ok').onclick = function () {
      openSheet('<h2>' + T('resign.confirm') + '</h2><div class="acts"><button class="btn danger" id="yes">' + T('resign.yes') + '</button><button class="btn" id="no">' + T('cancel') + '</button></div>');
      var last = d, reason = ''; last = null;
    };
    $('#ok').onclick = function () {
      var last = f('#fa'), reason = f('#fr'); if (!last) return;
      openSheet('<h2>' + T('resign.confirm') + '</h2><p class="sub">' + T('resign.last') + ': ' + I18N.date(last) + '</p><div class="acts"><button class="btn danger" id="yes">' + T('resign.yes') + '</button><button class="btn" id="no">' + T('cancel') + '</button></div>');
      $('#no').onclick = closeSheet;
      $('#yes').onclick = async function () { var ok = await act(async function () { await Store.insert('resignations', { last_day: last, reason: reason, status: 'pending' }); await notify(admins(), 'resign_req', 'resign', ''); }, 'sent'); if (ok) { closeSheet(); goto(ORDER.indexOf('resign')); } };
    };
  }
  function resignDetail(id) {
    var r = D.resignations.filter(function (x) { return x.id === id; })[0]; if (!r) return;
    openSheet('<h2>' + T('resign') + '</h2><div style="margin-bottom:8px">' + pill(r.status, T('rs.' + r.status)) + '</div><p style="color:var(--ash)">' + esc(nameOf(r.user_id)) + '</p><p>' + T('resign.last') + ': ' + I18N.date(r.last_day) + '</p><p>' + esc(r.reason) + '</p>' + (r.decision_note ? '<p class="cm">' + esc(r.decision_note) + '</p>' : '') + decideButtons('resignations', id, r, 'accept', 'reject'));
    wireDecide('resignations', id, 'accepted', 'rejected', 'withdrawn');
  }
  function clientForm(c) {
    if (!isMgr()) return;
    c = c || {};
    openSheet('<h2>' + T(c.id ? 'edit' : 'new.client') + '</h2><label class="fld"><span>' + T('f.name') + '</span><input id="fn1" value="' + esc(c.name) + '"></label><div class="two"><label class="fld"><span>' + T('f.contact') + '</span><input id="fc1" value="' + esc(c.contact) + '"></label><label class="fld"><span>' + T('f.phone') + '</span><input id="fp1" type="tel" dir="ltr" value="' + esc(c.phone) + '"></label></div><div class="two"><label class="fld"><span>' + T('f.email') + '</span><input id="fe1" dir="ltr" value="' + esc(c.email) + '"></label><label class="fld"><span>' + T('f.status') + '</span><select id="fs1">' + options(['lead', 'active', 'paused', 'closed'], 'cs.', c.status || 'lead') + '</select></label></div><label class="fld"><span>' + T('f.notes') + '</span><textarea id="fno">' + esc(c.notes) + '</textarea></label><button class="btn big" id="ok">' + T('save') + '</button>' + (c.id && isAdm() ? '<button class="btn ghost danger" id="del">' + T('delete') + '</button>' : ''));
    $('#ok').onclick = async function () {
      if (!f('#fn1').trim()) return $('#fn1').focus();
      var row = { name: f('#fn1').trim(), contact: f('#fc1'), phone: f('#fp1'), email: f('#fe1'), status: f('#fs1'), notes: f('#fno') };
      var ok = await act(function () { return c.id ? Store.update('clients', c.id, row) : Store.insert('clients', row); }, 'saved'); if (ok) { closeSheet(); if (ORDER[cur] !== 'clients') goto(ORDER.indexOf('clients')); }
    };
    if ($('#del')) $('#del').onclick = function () { act(function () { return delOk().then(function () { return Store.remove('clients', c.id); }); }, 'saved').then(function (ok) { if (ok) closeSheet(); }); };
  }
  function clientDetail(id) {
    var c = D.clients.filter(function (x) { return x.id === id; })[0]; if (!c) return;
    var ph = (c.phone || '').replace(/[^\d+]/g, ''), wa = ph.replace(/^\+/, '');
    openSheet('<h2>' + esc(c.name) + '</h2>' + datesLine(c) + '<div style="margin-bottom:8px">' + pill(c.status, T('cs.' + c.status)) + '</div>' + (c.contact ? '<p>' + esc(c.contact) + '</p>' : '') + (c.email ? '<p dir="ltr" style="text-align:start">' + esc(c.email) + '</p>' : '') + (c.notes ? '<p style="color:var(--ash)">' + esc(c.notes) + '</p>' : '') +
      '<div class="acts">' + (ph ? '<a class="btn" href="tel:' + esc(ph) + '">' + T('f.phone') + '</a><a class="btn" target="_blank" rel="noopener" href="https://wa.me/' + esc(wa) + '">WhatsApp</a>' : '') + (isMgr() ? '<button class="btn" id="ed">' + T('edit') + '</button>' : '') + '</div>' + platformBlock(c) +
      teamBlock(c) + scopeBlock(c) + contentBlock(c) + meetBlock(c) + clientTimeBlock(c) + payBlock(c) + linksBlock(c, isMgr() || c.created_by === me.id, true) + notesBlock(c) + '<button class="btn big" id="cwrep" style="margin-top:16px">' + L('Weekly report', 'تقرير الأسبوع') + '</button>' +
      '<h2>' + T('cl.members') + '</h2>' + (function () { var ms = membersOf(id); return (ms.length ? '<div class="avl">' + ms.map(function (p) { return '<button class="pk on" data-prof="' + p.id + '">' + avatar(p) + '<span>' + esc(p.name || p.email) + '<small>' + teamLabel(p.team) + '</small></span></button>'; }).join('') + '</div>' : '<div class="calnone">' + T('cl.nomem') + '</div>') + (isMgr() ? '<button class="btn" data-cmopen="' + id + '" style="margin-top:10px">' + T('cl.manage') + '</button>' : ''); })() +
      '<h2>' + T('cl.tasks') + '</h2>' + (function () { var ts = D.tasks.filter(function (t) { return t.client_id === id; }); return (ts.length ? ts.map(function (t) { return '<button class="item" data-task="' + t.id + '"><div class="t">' + esc(t.title) + '</div><div class="m">' + pill(t.status, T('st.' + t.status)) + '<span>' + esc(t.team ? T('whole') : nameOf(t.assigned_to)) + '</span>' + (t.due_date ? '<span>' + I18N.date(t.due_date) + '</span>' : '') + '</div></button>'; }).join('') : '<div class="calnone">' + T('cl.notask') + '</div>') + (isMgr() ? '<button class="btn" data-newtask="' + id + '" style="margin-top:10px">' + T('cl.addtask') + '</button>' : ''); })());
    if ($('#ed')) $('#ed').onclick = function () { clientForm(c); };
    bindPlatforms(c, id);
    bindTaskExtras(c, id, isMgr() || c.created_by === me.id, function (keep) { var y = $('#sheet').scrollTop; clientDetail(id); if (keep) $('#sheet').scrollTop = y; }, 'clients');
    if ($('#cwrep')) $('#cwrep').onclick = function () { clientWeekly(c); };
    bindMeet(c, function (keep) { var y = $('#sheet').scrollTop; clientDetail(id); if (keep) $('#sheet').scrollTop = y; });
    bindContent(c, function (keep) { var y = $('#sheet').scrollTop; clientDetail(id); if (keep) $('#sheet').scrollTop = y; });
    bindScope(c, function (keep) { var y = $('#sheet').scrollTop; clientDetail(id); if (keep) $('#sheet').scrollTop = y; });
    bindPay(c, function (keep) { var y = $('#sheet').scrollTop; clientDetail(id); if (keep) $('#sheet').scrollTop = y; });
    var na = $('#cnadd'); if (na) { var gon = function () { var v = f('#fcn').trim(); if (!v) return; act(function () { return Store.insert('client_notes', { client_id: id, body: v.slice(0, 600) }); }).then(function () { var y = $('#sheet').scrollTop; clientDetail(id); $('#sheet').scrollTop = y; }); }; na.onclick = gon; $('#fcn').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); gon(); } }; }
    [].slice.call(document.querySelectorAll('#sheetin [data-cndel]')).forEach(function (b) { b.onclick = function () { act(function () { return delOk().then(function () { return Store.remove('client_notes', b.dataset.cndel); }); }).then(function () { clientDetail(id); }); }; });
  }


  /* ---------- expenses and advances ---------- */
  function money(n) { var v = Number(n || 0); var s = v.toLocaleString(I18N.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US'); return s + ' ' + T('e.cur'); }
  V.expenses = function () {
    var rows = mineOrAll(D.expenses), pend = rows.filter(function (r) { return r.status === 'pending'; }).length;
    var tot = rows.filter(function (r) { return r.status === 'approved' || r.status === 'settled'; }).reduce(function (s, r) { return s + Number(r.amount || 0); }, 0);
    var h = '<h1>' + T('expenses') + '</h1><p class="sub">' + T('e.intro') + '</p>' + scopeBar();
    h += '<div class="two3"><div class="kpi red"><b>' + pend + '</b><span>' + T('ls.pending') + '</span></div><div class="kpi"><b>' + money(tot) + '</b><span>' + T('ls.approved') + '</span></div></div>';
    h += '<button class="btn" data-new="expense" style="margin:4px 0 14px">' + T('new.expense') + '</button>';
    var switched = false;
    if (!rows.length && isMgr()) {
      var teamN = D.expenses.filter(function (r) { return r.user_id !== me.id; }).length;
      if (teamN) { switched = true; h += '<div class="card"><b>' + L('Nothing of yours here.', 'مفيش حاجة ليك هنا.') + '</b><p class="m" style="color:var(--ash);margin:6px 0 10px">' + L('The team has ' + teamN + ' expense' + (teamN === 1 ? '' : 's') + ' waiting on this page.', 'الفريق عنده ' + teamN + ' طلب على الصفحة دي.') + '</p><button class="btn" data-scope="all">' + L('Open the team tab', 'افتح تبويب الفريق') + '</button></div>'; }
    }
    h += rows.length ? rows.map(function (r) { return '<button class="item" data-expense="' + r.id + '"><div class="t">' + money(r.amount) + ' · ' + T('e.' + r.kind) + '</div><div class="m">' + pill(r.status, T('ls.' + r.status)) + '<span>' + esc(nameOf(r.user_id)) + '</span><span>' + I18N.ago(r.created_at) + '</span>' + chgTag(r) + '</div></button>'; }).join('') : EMPTY();
    return h;
  };
  function newExpense() {
    openSheet('<h2>' + T('new.expense') + '</h2><label class="fld"><span>' + T('e.kind') + '</span><select id="fk">' + options(['expense', 'advance'], 'e.', 'expense') + '</select></label><label class="fld"><span>' + T('e.amount') + '</span><input id="fm" type="number" inputmode="decimal" min="1" step="any" dir="ltr"></label><label class="fld"><span>' + T('e.note') + '</span><textarea id="fr"></textarea></label><p class="err" id="ferr"></p><button class="btn big" id="ok">' + T('send') + '</button>');
    $('#ok').onclick = async function () {
      var amt = parseFloat(f('#fm')); if (!(amt > 0) || amt > 1000000) { $('#ferr').textContent = T('e.badamt'); return; }
      var k = f('#fk'), note = f('#fr');
      var ok = await act(async function () { await Store.insert('expenses', { kind: k, amount: amt, note: note, status: 'pending' }); await notify(admins(), 'expense_req', 'expenses', ''); }, 'sent'); if (ok) { closeSheet(); goto(ORDER.indexOf('expenses')); }
    };
  }
  function expenseDetail(id) {
    var r = D.expenses.filter(function (x) { return x.id === id; })[0]; if (!r) return;
    openSheet('<h2>' + money(r.amount) + ' · ' + T('e.' + r.kind) + '</h2>' + datesLine(r) + '<div style="margin-bottom:8px">' + pill(r.status, T('ls.' + r.status)) + '</div><p style="color:var(--ash)">' + esc(nameOf(r.user_id)) + '</p><p>' + esc(r.note) + '</p>' + (r.decision_note ? '<p class="cm">' + esc(r.decision_note) + '</p>' : '') + decideButtons('expenses', id, r, 'approve', 'reject') + (isMgr() && r.status === 'approved' ? '<div class="acts"><button class="btn" id="dset">' + T('e.settle') + '</button></div>' : ''));
    wireDecide('expenses', id, 'approved', 'rejected', 'cancelled');
    if ($('#dset')) $('#dset').onclick = function () { act(async function () { await Store.update('expenses', id, { status: 'settled' }); await logDecision('expenses', r, 'settled', ''); }, 'saved').then(closeSheet); };
  }

  /* ---------- asset library (links; company assets are admin only) ---------- */
  function isAdm() { return me && me.role === 'admin'; }
  V.assets = function () {
    var rows = D.assets.filter(function (x) { return x.scope === 'client' || isAdm(); });
    var h = '<h1>' + T('assets') + '</h1><p class="sub">' + T('a.intro') + '</p><button class="btn" data-new="asset" style="margin-bottom:14px">' + T('new.asset') + '</button>';
    ['company', 'client'].forEach(function (sc) {
      var list = rows.filter(function (x) { return x.scope === sc; }); if (!list.length) return;
      h += '<h2 style="margin:18px 0 8px;font-size:15px;color:var(--mut)">' + T('a.' + sc) + '</h2>';
      h += list.map(function (x) { var c = D.clients.filter(function (k) { return k.id === x.client_id; })[0]; return '<button class="item" data-asset="' + x.id + '"><div class="t">' + esc(x.name) + '</div><div class="m">' + (c ? '<span>' + esc(c.name) + '</span>' : '') + '<span>' + I18N.ago(x.created_at) + '</span></div></button>'; }).join('');
    });
    return rows.length ? h : h + EMPTY();
  };
  function newAsset() {
    var scopes = isAdm() ? ['client', 'company'] : ['client'];
    openSheet('<h2>' + T('new.asset') + '</h2><label class="fld"><span>' + T('a.scope') + '</span><select id="fs">' + options(scopes, 'a.', 'client') + '</select></label><label class="fld"><span>' + T('a.client.pick') + '</span><select id="fc">' + D.clients.map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + '</option>'; }).join('') + '</select></label><label class="fld"><span>' + T('a.name') + '</span><input id="fnm"></label><label class="fld"><span>' + T('a.url') + '</span><input id="fu" type="url" dir="ltr" placeholder="https://"></label><label class="fld"><span>' + T('e.note') + '</span><textarea id="fr"></textarea></label><p class="err" id="ferr"></p><button class="btn big" id="ok">' + T('save') + '</button>');
    $('#ok').onclick = async function () {
      var nm = f('#fnm'), u = f('#fu'), sc = f('#fs'); if (!nm || !/^https:\/\/\S+$/i.test(u)) { $('#ferr').textContent = T('a.badurl'); return; }
      if (sc === 'company' && !isAdm()) return;
      var ok = await act(function () { return Store.insert('assets', { scope: sc, client_id: sc === 'client' ? (f('#fc') || null) : null, name: nm, url: u, note: f('#fr') }); }, 'saved'); if (ok) { closeSheet(); goto(ORDER.indexOf('assets')); }
    };
  }
  function assetDetail(id) {
    var x = D.assets.filter(function (r) { return r.id === id; })[0]; if (!x || (x.scope === 'company' && !isAdm())) return;
    var safe = /^https:\/\//i.test(x.url) ? x.url : '#';
    openSheet('<h2>' + esc(x.name) + '</h2><p style="color:var(--ash)">' + T('a.' + x.scope) + ' · ' + esc(nameOf(x.user_id)) + '</p><p>' + esc(x.note) + '</p><a class="btn big" href="' + esc(safe) + '" target="_blank" rel="noopener noreferrer" style="display:block;text-align:center;text-decoration:none">' + T('a.open') + '</a>' + (isAdm() || x.user_id === me.id ? '<div class="acts"><button class="btn danger" id="adel">' + T('delete') + '</button></div>' : ''));
    if ($('#adel')) $('#adel').onclick = function () { act(function () { return delOk().then(function () { return Store.remove('assets', id); }); }, 'saved').then(function (ok) { if (ok) closeSheet(); }); };
  }

  /* ---------- events ---------- */
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-scope],[data-f],[data-go],[data-task],[data-leave],[data-client],[data-mat],[data-chat],[data-acc],[data-resign],[data-expense],[data-asset],[data-new],[data-role],[data-prof],[data-act],[data-nref],[data-pickstar],[data-cal],[data-cm],[data-cmp],[data-cmopen],[data-cmdone],[data-newtask],[data-adj],[data-audmore],[data-audkind],[data-setrole],[data-dis],[data-disgo],[data-tdel2],[data-more],[data-staff],[data-sec],[data-snt],[data-ackview],[data-ptuser],[data-ptrule],[data-ptruledel],[data-dst],[data-devmonth],[data-specf],[data-spdel]'); if (!t) return;
    var d = t.dataset;
    if (d.scope) { scope = d.scope; render(0); }
    else if (d.f) { var p = d.f.split(':'); filters[p[0]] = p[1]; boardShown = BOARD_PAGE; render(0); }
    else if (d.more) { boardShown += BOARD_PAGE; render(0); }
    else if (d.chat) chatOpen(d.chat);
    else if (d.acc) { var qa = d.acc.split(':'); t.disabled = true; act(function () { return Store.decideAccount(qa[0], qa[1] === '1'); }, 'saved').then(function (ok) { if (ok) { var left = pendReq(); if (left) accSheet(); else closeSheet(); } else accSheet(); }); }
    else if (d.go) goto(ORDER.indexOf(d.go));
    else if (d.task) taskDetail(d.task);
    else if (d.leave) leaveDetail(d.leave);
    else if (d.mat) matSheet(d.mat);
    else if (d.client) clientDetail(d.client);
    else if (d.resign) resignDetail(d.resign);
    else if (d.expense) expenseDetail(d.expense);
    else if (d.asset) assetDetail(d.asset);
    else if (d.new === 'resign') newResign();
    else if (d.new === 'expense') newExpense();
    else if (d.new === 'asset') newAsset();
    else if (d.prof) profileSheet(d.prof);
    else if (d.pickstar) pickStar(d.pickstar);
    else if (d.cal) { if (d.cal === 'prev') calM = new Date(calM.getFullYear(), calM.getMonth() - 1, 1); else if (d.cal === 'next') calM = new Date(calM.getFullYear(), calM.getMonth() + 1, 1); else calDay = d.cal.slice(4); render(0); }
    else if (d.dst) {
      var qd2 = d.dst.split(':'); t.disabled = true;
      act(async function () { var tk = D.tasks.filter(function (x) { return x.id === qd2[0]; })[0]; await Store.update('tasks', qd2[0], { assigned_to: qd2[1], via_leader: false }); await notify([qd2[1]], 'task_moved', 'tasks', tk ? tk.title : ''); }, 'saved').then(function (ok) { if (ok) taskDetail(qd2[0]); else t.disabled = false; });
    }
    else if (d.cm) { var q = d.cm.split(':'); toggleMember(q[0], q[1]); }
    else if (d.setrole) { var sr = d.setrole.split(':'); act(function () { return Store.update('profiles', sr[0], { role: sr[1] }); }, 'saved').then(function () { profileSheet(sr[0]); }); }
    else if (d.dis && d.dis.split(':')[1] === '1') { var xp = profiles.filter(function (x) { return x.id === d.dis.split(':')[0]; })[0]; if (xp) openSheet('<h2>' + L('Remove ', 'طرد ') + esc(xp.name || xp.email) + '</h2><p class="sub">' + L('The account closes now and this person cannot sign in. Their tasks, attendance, payroll and requests all stay exactly as they are. You can bring them back any time.', 'الحساب بيتقفل دلوقتي والشخص ده مش هيقدر يدخل. المهام والحضور والمرتبات والطلبات بتاعته كلها بتفضل زي ما هي. تقدر ترجّعه في أي وقت.') + '</p><div class="acts"><button class="btn danger" data-disgo="' + xp.id + '">' + L('Remove', 'طرد') + '</button><button class="btn ghost" data-prof="' + xp.id + '">' + T('cancel') + '</button></div>'); }
    else if (d.staff) staffSheet(d.staff);
    else if (d.sec) { var sb = $('#sec-' + d.sec); if (sb) { var was = sb.hidden; [].slice.call(document.querySelectorAll('#sheetin [id^="sec-"]')).forEach(function (x) { x.hidden = true; }); sb.hidden = !was; if (was) sb.scrollIntoView({ block: 'nearest' }); } }
    else if (d.snt) newTask(null, null, d.snt);
    else if (d.tdel2) teamRemove(d.tdel2);
    else if (d.disgo) { t.disabled = true; act(function () { return Store.setDisabled(d.disgo, true); }, 'saved').then(function (ok) { if (ok) profileSheet(d.disgo); else t.disabled = false; }); }
    else if (d.dis) { var qd = d.dis.split(':'), dis = qd[1] === '1'; t.disabled = true; act(function () { return Store.setDisabled(qd[0], dis); }, 'saved').then(function (ok) { if (ok) profileSheet(qd[0]); }); }
    else if (d.cmp) { var q2 = d.cmp.split(':'); toggleMemberFromProfile(q2[0], q2[1]); }
    else if (d.cmopen) clientTeamSheet(d.cmopen);
    else if (d.cmdone) clientDetail(d.cmdone);
    else if (d.newtask) newTask(d.newtask);
    else if (d.act === 'teams') teamsSheet();
    else if (d.act === 'specs') specSheet();
    else if (d.specf) { specFilter = d.specf; render(0); }
    else if (d.spdel) specRemove(d.spdel);
    else if (/^clr:/.test(d.act || '')) clearSheet(d.act.slice(4));
    else if (d.act === 'bcast') bcastSheet();
    else if (d.ackview) ackSheet(d.ackview);
    else if (d.act === 'star') starSheet();
    else if (d.act === 'gsearch') searchSheet();
    else if (d.act === 'attday') attDaySheet();
    else if (d.act === 'attall') attAll();
    else if (d.act === 'newemp') addEmpSheet();
    else if (d.act === 'accreq') accSheet();
    else if (d.act === 'chsend') chatSend();
    else if (d.act === 'chback') goto(ORDER.indexOf('home'));
    else if (d.act === 'chlist') closeSheet();
    else if (d.act === 'csv') exportCSV();
    else if (d.act === 'report') reportSheet();
    else if (d.act === 'log') logSheet();
    else if (d.act === 'actlog') actLogSheet();
    else if (d.act === 'payroll') { payrollSheet(); }
    else if (d.act === 'paymonth') { payMonth = d.m; payrollSheet(); }
    else if (d.act === 'payedit') payEdit(d.u);
    else if (d.act === 'ptsmonth') { ptsMonth = d.m; PTS.err = ''; PTS.month = null; PTS.at = 0; if (inPanel && ORDER[cur] === 'points') { render(0); ptsFetch(true); } }
    else if (d.act === 'ptsretry') { PTS.err = ''; PTS.month = null; ptsFetch(true); render(0); }
    else if (d.act === 'ptsfloor') {
      var pf = $('#pfloor'), pe = $('#pfloorerr');
      var pv = pf ? parseInt(pf.value, 10) : NaN;
      if (isNaN(pv) || pv < 0 || pv > 100000) { if (pe) pe.textContent = L('Write the floor in points, from 0 to 100000.', 'اكتب الحد الأدنى بالنقاط، من 0 لـ 100000.'); return; }
      if (pe) pe.textContent = '';
      ptsAct(function () { return Store.points.saveSettings({ threshold: pv }); }, 'saved');
    }
    else if (d.act === 'ptsrules') ptsRulesSheet();
    else if (d.act === 'ptsmanual') { if (isAdm()) adjSheet(); else ptsManualSheet(); }
    else if (d.adj) adjSheet(d.adj);
    else if (d.audmore) auditLoad(false);
    else if (d.audkind !== undefined) { AUD.kind = d.audkind; AUD.loaded = false; AUD.err = ''; AUD.rows = []; AUD.off = 0; render(0); }
    else if (d.devmonth) { devMonth = monthShift(devMonth, +d.devmonth); if (devUid) staffSheet(devUid); }
    else if (d.ptuser) ptsPersonSheet(d.ptuser);
    else if (d.ptrule) ptsRuleForm(d.ptrule);
    else if (d.ptruledel) ptsRuleDelete(d.ptruledel);
    else if (d.nref) { closeSheet(); goto(ORDER.indexOf(d.nref)); }
  });
  /* v153: the history filters. The search waits for a pause, and every change starts a fresh page. */
  var audT = null;
  document.addEventListener('input', function (e) {
    if (e.target.id === 'audq') {
      AUD.q = e.target.value.trim();
      clearTimeout(audT); audT = setTimeout(function () { AUD.loaded = false; AUD.err = ''; AUD.rows = []; AUD.off = 0; auditLoad(true); }, 350);
      return;
    }
    if (e.target.id === 'q') { filters.q = e.target.value; var pos = e.target.selectionStart; render(0); var q = $('#q'); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (x) {} } } });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'audwho') { AUD.actor = e.target.value; AUD.loaded = false; AUD.err = ''; AUD.rows = []; AUD.off = 0; render(0); return; }
    if (e.target.dataset && e.target.dataset.spec !== undefined) {
      var sp = e.target.dataset.spec, sv = e.target.value || null, so = profiles.filter(function (x) { return x.id === sp; })[0];
      if (!so || (so.specialism_id || '') === (sv || '')) return;
      act(function () { return Store.update('profiles', sp, { specialism_id: sv }); }, 'saved').then(function () { if ($('#devtrend')) staffSheet(sp); else profileSheet(sp); });
      return;
    }
    if (e.target.dataset && e.target.dataset.spname !== undefined) { specRename(e.target.dataset.spname, e.target.value); return; }
    if (e.target.dataset && e.target.dataset.tlead !== undefined) { teamLeadSet(e.target.dataset.tlead, e.target.value); return; } if (e.target.dataset && e.target.dataset.tadd !== undefined) { var ta = e.target.dataset.tadd, tp = e.target.value; if (!tp) return; act(function () { return Store.setTeam(tp, ta); }, 'saved').then(function () { teamsSheet(); }); return; } if (e.target.dataset && e.target.dataset.pspec !== undefined) { var su = e.target.dataset.pspec, sv = e.target.value.replace(/\s+/g, ' ').trim().slice(0, 60), so = profiles.filter(function (x) { return x.id === su; })[0]; if (!so || sv === (so.specialism || '')) return; act(function () { return Store.update('profiles', su, { specialism: sv || null }); }, 'saved').then(function () { staffSheet(su); }); return; } if (e.target.dataset && e.target.dataset.pjob !== undefined) { var ju = e.target.dataset.pjob, jv = e.target.value.replace(/\s+/g, ' ').trim().slice(0, 60), jo = profiles.filter(function (x) { return x.id === ju; })[0]; if (!jo || jv === (jo.job_title || '')) return; act(function () { return Store.update('profiles', ju, { job_title: jv || null }); }, 'saved').then(function () { profileSheet(ju); }); return; } if (e.target.dataset && e.target.dataset.tname !== undefined) { teamRename(e.target.dataset.tname, e.target.value); return; } if (e.target.dataset && e.target.dataset.pname !== undefined) { var pu = e.target.dataset.pname, pv = e.target.value.replace(/\s+/g, ' ').trim().slice(0, 60), po = profiles.filter(function (x) { return x.id === pu; })[0]; if (!po || pv === (po.name || '')) return; if (!pv) { toast(L('The name cannot be empty.', 'الاسم مينفعش يبقى فاضي.')); profileSheet(pu); return; } act(function () { return Store.update('profiles', pu, { name: pv }); }, 'saved').then(function () { profileSheet(pu); }); return; } if (e.target.id === 'attd') { attDay = e.target.value; if (!reqDay) reqDay = attDay; render(0); return; } if (e.target.id === 'reqday') { reqDay = e.target.value || reqDay; render(0); return; } if (e.target.id === 'attf') { attFilter = e.target.value; render(0); return; } if (e.target.dataset && e.target.dataset.team !== undefined) { var tu = e.target.dataset.team, tv = e.target.value; act(function () { return Store.setTeam(tu, tv); }, 'saved').then(function () { profileSheet(tu); }); return; } var r = e.target.dataset && e.target.dataset.role; if (r) act(function () { return Store.setRole(r, e.target.value); }, 'saved'); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheetOpen) closeSheet(); });
  $('#stage').addEventListener('click', function (e) { var hb = e.target.closest('#homeatt'); if (hb) return toggleAttend(hb); var ab = e.target.closest('#attbtn'); if (ab) return toggleAttend(ab); if (e.target.closest('#reqsave')) return saveReqTime(); var pwb = e.target.closest('#mpw'); if (pwb) return pwSheet(); var b = e.target.closest('#mlang'), o = e.target.closest('#mout'); if (b) toggleLang(); if (o) logout(); });

  function saveReqTime() {
    var el = $('#reqtime'); if (!el) return;
    var v = from12(el.value || '');
    if (!v) { toast(L('Write the time like 6:00 pm.', 'اكتب الميعاد زي 6:00 م.')); return; }
    var day = reqDay || attDay;
    var b = $('#reqsave'); if (b) { b.disabled = true; }
    Store.saveRequired(day, v).then(function () { return load(); }).then(function () {
      render(0); toast(T('saved'));
    }).catch(function (e) {
      if (b) { b.disabled = false; }
      var msg = (e && e.message) ? String(e.message).slice(0, 140) : '';
      toast(L('Could not save: ', 'معرفتش أحفظ: ') + msg);
      try { console.warn('attendance_required save failed', e); } catch (x) {}
    });
  }
  function pushTokenNow() { try { return window.__shadowsPushToken || localStorage.getItem('shadows.pushToken') || ''; } catch (e) { return window.__shadowsPushToken || ''; } }
  function syncPushToken(drop) {
    try {
      var t = pushTokenNow();
      if (!t || !me || Store.mode !== 'live' || Store.inDemo()) return;
      if (drop) Store.pushDrop(t); else Store.pushSave(t);
    } catch (e) {}
  }
  /* v144: the press answers itself. The button goes into a pending state on the tap and settles
     into the confirmed state from the write's own result, so the panel never has to change and
     nobody presses twice waiting for a sign. */
  function attBtns(el) {
    var out = [];
    [el, $('#attbtn'), $('#homeatt')].forEach(function (b) { if (b && out.indexOf(b) < 0) out.push(b); });
    return out;
  }
  function attLabel(b, done, at) {
    if (!done) return T('att.checkin');
    return b.id === 'homeatt' ? L('Checked in · ', 'تم تسجيل الحضور · ') + hm12(at) : L('Checked in', 'تم تسجيل الحضور');
  }
  function toggleAttend(el) {
    if (myCheckin()) return;
    var btns = attBtns(el);
    if (btns.some(function (b) { return b.dataset.state === 'pending'; })) return;   /* a second tap while the write is in flight */
    btns.forEach(function (b) { b.dataset.state = 'pending'; b.disabled = true; b.classList.add('is-pending'); b.textContent = L('Checking in…', 'بنسجّل حضورك…'); });
    Store.insert('attendance', {}).then(function (row) {
      var mine = (row && row.check_in) ? row : { user_id: me.id, check_in: new Date().toISOString() };
      D.attendance = (D.attendance || []).concat([mine]);
      var at = (myCheckin() || mine).check_in;
      attBtns(el).forEach(function (b) { b.dataset.state = 'done'; b.disabled = true; b.classList.remove('is-pending'); b.classList.add('is-done'); b.textContent = attLabel(b, true, at); });
      var line = $('#attwhen');
      if (line) { line.hidden = false; line.innerHTML = attLine(myCheckin() || mine); }
      toast(T('att.hi'));
      /* the roll call and the history read the table itself; they catch up without a repaint */
      Store.list('attendance').then(function (rows) { if (rows) D.attendance = rows; }).catch(function () {});
    }).catch(function (e) {
      attBtns(el).forEach(function (b) { b.dataset.state = ''; b.disabled = b.id === 'attbtn' ? !!myCheckin() : false; b.classList.remove('is-pending'); b.textContent = attLabel(b, false); });
      toast(failMsg(e));
    });
  }
  function quickAdd() { var id = ORDER[cur]; if (id === 'tasks') newTask(); else if (id === 'leaves') newLeave(); else if (id === 'clients') clientForm(); else if (id === 'materials') matForm(); else if (id === 'resign') newResign(); else if (id === 'expenses') newExpense(); else if (id === 'assets') newAsset(); }
  function toggleLang() { I18N.set(I18N.lang === 'ar' ? 'en' : 'ar'); chrome(); if (me) { render(0); buildMenu(); dset(DI(cur)); } }
  function chrome() { document.body.classList.toggle('signedin', !!me); applyText(); try { buildAuthExtras(); } catch (e) {} if (window.__theme) window.__theme(document.documentElement.getAttribute('data-theme') || 'light'); $('#applang').textContent = T('lang'); $('#authlang').textContent = T('lang'); $('#authgo').textContent = T('auth.go.in'); var rg = $('#reqgo'); if (rg) rg.textContent = T('auth.req.send'); var rr = $('#reqrole'); if (rr) { rr.children[0].textContent = T('role.employee'); rr.children[1].textContent = T('role.admin'); } var d = $('#demobar'); $('#bellt').textContent = T('bell'); $('#mout2').textContent = T('logout'); if (Store.mode === 'demo' && me) { d.hidden = false; d.innerHTML = '<span>' + T('demo.bar') + '</span><button id="dreset">' + T('demo.reset') + '</button><button id="dexit">' + L('Exit the demo', 'خروج من التجريبي') + '</button>'; $('#dreset').onclick = function () { Store.resetDemo(); location.reload(); }; $('#dexit').onclick = function () { Store.exitDemo(); location.replace('index.html'); }; } else d.hidden = true; var nab = $('#newaccbtn'); if (nab) nab.hidden = Store.inDemo() && !!me; var db = $('#demobtn'); if (db) db.hidden = Store.inDemo() && !!me; }
  function theme(t) { document.documentElement.setAttribute('data-theme', t); try { localStorage.setItem('crm.theme', t); } catch (e) {} [].forEach.call(document.querySelectorAll('meta[name=theme-color]'), function (m) { m.removeAttribute('media'); m.setAttribute('content', t === 'dark' ? '#0E0E10' : '#FFFFFF'); }); var b = $('#apptheme'); if (b) b.textContent = t === 'dark' ? (I18N.lang === 'ar' ? 'الوضع الفاتح' : 'Light mode') : (I18N.lang === 'ar' ? 'الوضع الليلي' : 'Dark mode'); }
  $('#apptheme').onclick = function () { theme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'); };
  window.__theme = theme; theme(document.documentElement.getAttribute('data-theme') || 'light');
  $('#applang').onclick = toggleLang; $('#authlang').onclick = toggleLang;

  window.addEventListener('shadows-push-token', function () { syncPushToken(false); });

  /* the wait in the lockout message: "2 minutes" reads wrong in Arabic, so the number carries its own word */
  function lockMsg(m) { m = Math.max(1, Math.round(+m) || 1); var w = I18N.lang === 'ar' ? (m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : m + ' دقايق') : (m === 1 ? '1 minute' : m + ' minutes'); return T('auth.locked').replace('{m}', w); }
  /* ---------- auth ---------- */
  /* one message, but the field it is about is marked and focused. This lived inside the login form's
     submit handler, so the sign-up form called a name it could not see and its own checks threw
     silently: an empty or short field produced no message at all. It is one function for both forms. */
  function badFields(list, msg) {
    var first = null;
    [].forEach.call(document.querySelectorAll('#auth input.bad, #auth textarea.bad, #auth select.bad'), function (n) { n.classList.remove('bad'); n.removeAttribute('aria-invalid'); });
    (list || []).forEach(function (n) {
      if (!n) return;
      n.classList.add('bad'); n.setAttribute('aria-invalid', 'true');
      if (!first) first = n;
    });
    /* the message goes on the form the field is on: the sign-up form has its own line, and the
       login form's line is hidden while that form is */
    var host = first && first.closest ? first.closest('form') : null;
    var err = (host && host.querySelector('.err[role=alert]')) || $('#autherr');
    if (err) err.textContent = msg;
    if (first && first.focus) { try { first.focus(); } catch (e) {} }
  }
  [].forEach.call(document.querySelectorAll('#authform input, #reqform input'), function (n) {
    n.addEventListener('input', function () { n.classList.remove('bad'); n.removeAttribute('aria-invalid'); });
  });
  $('#authgo').textContent = T('auth.go.in');
  $('#authform').onsubmit = async function (e) {
    e.preventDefault(); var fm = e.target, em = fm.email.value.trim(), pw = fm.password.value, err = $('#autherr'); err.textContent = '';
    if (!em || !pw) { badFields([fm.email, fm.password], T('auth.fill')); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { badFields([fm.email], L('That email does not look right.', 'الإيميل ده مش مظبوط.')); return; }
    try { me = await Store.signIn({ email: em, password: pw }); if (!me) { err.textContent = T('auth.confirm'); return; } try { if (!Store.inDemo()) localStorage.setItem('crm.entered', '1'); } catch (e0) {} enter(); }
    catch (x) { var m = String(x && x.message || x), lk = /^locked:(\d+)/.exec(m);
      if (lk) err.textContent = lockMsg(lk[1]);
      else if (/^bad:(\d+)/.test(m)) { err.textContent = T('auth.bad') + ' ' + T('auth.left').replace('{n}', /^bad:(\d+)/.exec(m)[1]); try { var rst = await Store.accountRequestStatus(em); if (rst === 'pending') err.textContent = T('auth.pending'); else if (rst === 'rejected') err.textContent = T('auth.rejected'); } catch (e2) {} }
      else err.textContent = /banned/i.test(m) ? T('auth.banned') : /bad|invalid/i.test(m) ? T('auth.bad') : /confirm/i.test(m) ? T('auth.confirm') : /invit|database error/i.test(m) ? T('auth.notinvited') : T('auth.err'); }
  };
  $('#demobtn').hidden = false;
  $('#demobtn').onclick = async function () { me = await Store.demoSeed(); enter(); };
  /* ---------- auth extras: the way in for someone locked out, and a look at the password ---------- */
  var CONTACT = { mail: 'yassin.alrashidi.112@gmail.com', tel: '201157385091', telShow: '+20 115 738 5091' };
  /* the forms stack above the help block and the footer, in one place on the card */
  function authAnchor(card) { return card.querySelector('.authhelp') || card.querySelector('#authlang') || card.querySelector('.foot'); }
  function buildAuthHelp() {
    var card = document.querySelector('#auth .authcard'); if (!card) return;
    var old = card.querySelector('.authhelp'); if (old) old.remove();
    var d = document.createElement('div'); d.className = 'authhelp';
    var wa = 'https://wa.me/' + CONTACT.tel + '?text=' + encodeURIComponent(L('I need help signing in to Shadows CRM', 'محتاج مساعدة أدخل على السي ار ام'));
    d.innerHTML = '<span class="ah-t">' + L("Can't get in?", 'مش قادر تدخل؟') + '</span>' +
      '<a class="ah-l" href="mailto:' + CONTACT.mail + '">' + CONTACT.mail + '</a>' +
      '<a class="ah-l" href="' + wa + '" target="_blank" rel="noopener noreferrer">' + CONTACT.telShow + '</a>';
    var anchor = card.querySelector('#authlang') || card.querySelector('.foot');
    if (anchor) card.insertBefore(d, anchor); else card.appendChild(d);
  }
  function addEye(input) {
    if (!input || input.dataset.eye) return;
    input.dataset.eye = '1';
    var wrap = input.parentNode; if (!wrap) return;
    wrap.classList.add('haseye');
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'eye'; b.tabIndex = 0;
    b.setAttribute('aria-label', L('Show password', 'إظهار كلمة السر'));
    b.setAttribute('aria-pressed', 'false');
    b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/></svg>';
    b.onclick = function () {
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      b.classList.toggle('on', show);
      b.setAttribute('aria-pressed', show ? 'true' : 'false');
      try { input.focus(); } catch (e) {}
    };
    wrap.appendChild(b);
  }
  /* ---------- password recovery: the link from Supabase comes back with a recovery token ---------- */
  var RECOV = { token: '', email: '', blocking: false, done: false };
  function hashPick(s, k) { var m = new RegExp('(?:^|&)' + k + '=([^&]*)').exec(s); return m ? decodeURIComponent(String(m[1]).replace(/\+/g, ' ')) : ''; }
  function recoveryFromUrl() {
    var h = String(location.hash || '').replace(/^#/, ''), q = String(location.search || '').replace(/^\?/, '');
    return {
      type: hashPick(h, 'type') || hashPick(q, 'type'),
      token: hashPick(h, 'access_token') || hashPick(q, 'access_token'),
      code: hashPick(q, 'code') || hashPick(h, 'code'),
      err: hashPick(h, 'error_code') || hashPick(q, 'error_code') || hashPick(h, 'error') || hashPick(q, 'error')
    };
  }
  /* the token never stays in the address bar or in history: it is read once, then kept for this tab only */
  function scrubUrl() { try { history.replaceState(null, '', location.pathname); } catch (e) {} }
  function recovStash(tok) { try { if (tok) sessionStorage.setItem('crm.recov', tok); else sessionStorage.removeItem('crm.recov'); } catch (e) {} }
  function recovStashed() { try { return sessionStorage.getItem('crm.recov') || ''; } catch (e) { return ''; } }

  /* the link on the sign-in screen: ask Supabase for the mail. It sends it, the app never does. */
  function buildForgotForm(card) {
    if (!card || document.getElementById('forgotform')) return;
    var f = document.createElement('form');
    f.id = 'forgotform'; f.noValidate = true; f.hidden = true;
    f.innerHTML = '<p class="sub">' + T('auth.forgot.hint') + '</p>' +
      '<label class="fld"><span>' + T('auth.email') + '</span><input name="femail" type="email" dir="ltr" autocomplete="email" inputmode="email"></label>' +
      '<p class="err" id="forgoterr" role="alert"></p><p class="err" id="forgotok" role="status" style="color:#1B7A3A"></p>' +
      '<button class="btn big" type="submit" id="forgotgo">' + T('auth.forgot.send') + '</button>' +
      '<button class="btn ghost" type="button" id="forgotback">' + T('back') + '</button>';
    var anchor = authAnchor(card);
    if (anchor) card.insertBefore(f, anchor); else card.appendChild(f);
    var fb = document.createElement('button');
    fb.type = 'button'; fb.id = 'forgotbtn'; fb.className = 'btn ghost';
    fb.textContent = T('auth.forgot');
    var na = document.getElementById('newaccbtn');
    if (na && na.parentNode) na.parentNode.insertBefore(fb, na.nextSibling); else (card.querySelector('form') || card).appendChild(fb);
    fb.onclick = function () {
      ['#authform', '#reqform', '#recoverform'].forEach(function (s) { var n = $(s); if (n) n.hidden = true; });
      f.hidden = false;
      document.getElementById('forgoterr').textContent = ''; document.getElementById('forgotok').textContent = '';
      try { f.femail.focus(); } catch (e) {}
    };
    document.getElementById('forgotback').onclick = function () { f.hidden = true; document.getElementById('authform').hidden = false; };
    f.onsubmit = async function (e) {
      e.preventDefault();
      var em = f.femail.value.trim(), err = document.getElementById('forgoterr'), ok = document.getElementById('forgotok'), go = document.getElementById('forgotgo');
      err.textContent = ''; ok.textContent = ''; f.femail.classList.remove('bad');
      if (!em) { err.textContent = L('Write your email.', 'اكتب الإيميل.'); f.femail.classList.add('bad'); f.femail.focus(); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { err.textContent = L('That email does not look right.', 'الإيميل ده مش مظبوط.'); f.femail.classList.add('bad'); f.femail.focus(); return; }
      go.disabled = true;
      try { await Store.sendReset(em); ok.textContent = T('auth.forgot.sent'); }
      catch (x) {
        var m = String((x && x.message) || x);
        err.textContent = /rate|too many|429/i.test(m) ? T('auth.forgot.rate') : failMsg(x);
      }
      go.disabled = false;
    };
  }
  function showForgotOpen(msg) {
    var f = document.getElementById('forgotform'); if (!f) return;
    ['#authform', '#reqform', '#recoverform'].forEach(function (s) { var n = $(s); if (n) n.hidden = true; });
    f.hidden = false;
    var err = document.getElementById('forgoterr'); if (err) err.textContent = msg || '';
    try { f.femail.focus(); } catch (e) {}
  }

  /* the return trip: the token from the link becomes the session the password change is written under */
  function buildRecoverForm() {
    var card = document.querySelector('#auth .authcard'); if (!card) return false;
    if (document.getElementById('recoverform')) return true;
    var f = document.createElement('form');
    f.id = 'recoverform'; f.noValidate = true;
    f.innerHTML = '<p class="sub">' + T('auth.reset.hint') + '</p>' +
      '<p class="sub" id="recovmail" dir="ltr" style="text-align:center;opacity:.7">' + esc(RECOV.email) + '</p>' +
      '<label class="fld"><span>' + T('auth.reset.new') + '</span><input name="np" type="password" dir="ltr" autocomplete="new-password"></label>' +
      '<label class="fld"><span>' + T('auth.pw2') + '</span><input name="np2" type="password" dir="ltr" autocomplete="new-password"></label>' +
      '<p class="err" id="recovErr" role="alert"></p>' +
      '<button class="btn big" type="submit">' + T('auth.reset.save') + '</button>';
    ['#authform', '#reqform', '#forgotform'].forEach(function (s) { var n = $(s); if (n) n.hidden = true; });
    var anchor = authAnchor(card);
    if (anchor) card.insertBefore(f, anchor); else card.appendChild(f);
    [].forEach.call(f.querySelectorAll('input[type=password]'), addEye);
    f.onsubmit = async function (e) {
      e.preventDefault();
      var p1 = f.np.value, p2 = f.np2.value, err = document.getElementById('recovErr');
      err.textContent = '';
      if (!p1 || !p2) { err.textContent = T('auth.fill'); return; }
      if (p1 !== p2) { err.textContent = T('auth.mismatch'); return; }
      if (p1.length < 8) { err.textContent = T('auth.short8'); return; }
      var go = f.querySelector('button[type=submit]'); if (go) go.disabled = true;
      try {
        await Store.setPassword(RECOV.token, p1);
        RECOV.done = true; RECOV.token = ''; recovStash('');
        var back = $('#authform');
        f.innerHTML = '<p class="sub" style="color:#1B7A3A">' + T('auth.reset.ok') + '</p>' +
          '<button class="btn big" type="button" id="recovback">' + T('auth.reset.back') + '</button>';
        var rb = document.getElementById('recovback');
        rb.onclick = function () {
          f.hidden = true;
          if (back) { back.hidden = false; if (RECOV.email) { try { back.email.value = RECOV.email; } catch (e1) {} } try { back.password.focus(); } catch (e2) {} }
          chrome();
        };
        try { rb.focus(); } catch (e3) {}
      } catch (x) {
        if (go) go.disabled = false;
        var m = String((x && x.message) || x);
        err.textContent = /expired|invalid|jwt|token/i.test(m) ? T('auth.reset.expired') : /password|weak|characters/i.test(m) ? T('auth.reset.bad') : failMsg(x);
      }
    };
    return true;
  }

  async function openRecovery() {
    /* a reset link outranks whatever this device was holding: the login screen, not the app */
    if (Store.inDemo()) { try { Store.exitDemo(); } catch (e0) {} }
    try { $('#app').hidden = true; } catch (e) {}
    var au = $('#auth'); if (au) au.hidden = false;
    var card = document.querySelector('#auth .authcard'); if (!card) return;
    buildForgotForm(card);
    if (!buildRecoverForm()) return;
    var err = document.getElementById('recovErr');
    if (err) err.textContent = T('auth.reset.check');
    try {
      var u = await Store.recoveryUser(RECOV.token);
      RECOV.email = (u && u.email) || '';
      var ml = document.getElementById('recovmail'); if (ml) ml.textContent = RECOV.email;
      if (err) err.textContent = '';
      var first = document.querySelector('#recoverform input[name=np]'); if (first) { try { first.focus(); } catch (e) {} }
    } catch (x) {
      /* the link is dead: back to the forgot form with the reason, so a new link is one tap away */
      RECOV.token = ''; recovStash('');
      var f = document.getElementById('recoverform'); if (f) f.remove();
      showForgotOpen(T('auth.reset.expired'));
    }
  }

  function buildAuthExtras() {
    buildAuthHelp();
    [].forEach.call(document.querySelectorAll('#authform input[type=password], #reqform input[type=password], #forgotform input[type=password], #recoverform input[type=password]'), addEye);
    var card = document.querySelector('#auth .authcard'); if (!card) return;
    buildForgotForm(card);
  }
  buildAuthExtras();
  /* the return trip is read before the first render, so a saved session never wins over the link */
  (function recoveryBoot() {
    var r = recoveryFromUrl();
    var tok = r.token || recovStashed();
    var dead = !!r.err || !!r.code;   /* an error fragment, or a PKCE code this app cannot exchange */
    if (!tok && !dead) return;
    RECOV.blocking = true;
    if (tok) { RECOV.token = tok; recovStash(tok); }
    scrubUrl();
    /* this device is being handed to whoever owns the mailbox: drop any saved session first */
    try { Store.forgetLocal(); } catch (e) {}
    var card = document.querySelector('#auth .authcard'); if (!card) return;
    buildForgotForm(card);
    if (!tok) { showForgotOpen(T('auth.reset.expired')); return; }
    openRecovery();
  })();

  /* ---------- new account request (goes to the admins; active only after approval) ---------- */
  var reqRole = 'employee';   /* the applicant never picks a role; an admin sets it after approving */
  $('#newaccbtn').onclick = function () { $('#authform').hidden = true; $('#reqform').hidden = false; $('#reqerr').textContent = ''; $('#reqok').textContent = ''; chrome(); };
  $('#reqback').onclick = function () { $('#reqform').hidden = true; $('#authform').hidden = false; };
  /* the role chips are gone from the request form: a request is always an employee request */
  if ($('#reqrole')) $('#reqrole').onclick = null;
  $('#reqform').onsubmit = async function (e) {
    e.preventDefault(); var fm = e.target, nm = String(fm.rname.value || '').replace(/\s+/g, ' ').trim(), em = fm.remail.value.trim(), p1 = fm.rpw.value, p2 = fm.rpw2.value, err = $('#reqerr'), ok = $('#reqok');
    err.textContent = ''; ok.textContent = '';
    if (!nm) { badFields([fm.rname], T('auth.name.req')); return; }
    if (!em || !p1 || !p2) { badFields([fm.remail, fm.rpw, fm.rpw2], T('auth.fill')); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { badFields([fm.remail], L('That email does not look right.', 'الإيميل ده مش مظبوط.')); return; }
    if (p1 !== p2) { badFields([fm.rpw2], T('auth.mismatch')); return; }
    if (p1.length < 8) { badFields([fm.rpw], T('auth.short8')); return; }
    var btn = $('#reqgo'); btn.disabled = true;
    try { await Store.requestAccount(em, p1, 'employee', nm); fm.reset(); ok.textContent = T('auth.req.sent'); }
    catch (x) { var m = String(x && x.message || x);
      err.textContent = m === 'account_exists' ? T('auth.exists') : m === 'already_pending' ? T('auth.pending') : m === 'short_password' ? T('auth.short8') : T('auth.err'); }
    btn.disabled = false;
  };
  /* v143: nothing from the last session survives a logout: the open sheet, the loaded tables, the points cache */
  function clearSession() {
    try { closeSheet(); } catch (e) {}
    try { closeMenu(); } catch (e) {}
    try { $('#sheetin').innerHTML = ''; } catch (e) {}
    try { Object.keys(D).forEach(function (k) { D[k] = []; }); } catch (e) {}
    profiles = [];
    try { PTS = { month: null, at: 0, me: null, board: [], ledger: [], summary: [], rules: [], entries: [], settings: null, busy: false, err: '' }; } catch (e) {}
    try { Object.keys(NSEEN).forEach(function (k) { delete NSEEN[k]; }); } catch (e) {}
  }
  /* v144: the way out leaves nothing behind, the typed login included. The form used to keep the
     last person's email and password, and the eye button on it would show them again. */
  function clearAuthForms() {
    ['#authform', '#reqform', '#recoverform'].forEach(function (sel) {
      var f = $(sel); if (!f) return;
      try { f.reset(); } catch (e) {}
      [].forEach.call(f.querySelectorAll('input'), function (i) { try { i.value = ''; i.classList.remove('bad'); i.removeAttribute('aria-invalid'); } catch (e) {} });
    });
    var er = $('#autherr'); if (er) er.textContent = '';
  }
  async function logout() {
    syncPushToken(true); document.body.classList.remove('intro'); Store.realtime.stop(); try { localStorage.removeItem('crm.entered'); } catch (e) {}
    /* v151: signing out of the demo leaves the demo. The sticky flag used to survive the sign-out,
       so the person came back to the demo on every reload with New account gone and no way out. */
    if (Store.inDemo()) { try { Store.exitDemo(); } catch (e0) {} } else { await Store.signOut(); }
    me = null; inPanel = false; document.body.classList.remove('inpanel'); clearSession(); $('#stage').innerHTML = ''; $('#app').hidden = true; $('#auth').hidden = false; try { clearAuthForms(); } catch (e) {} chrome(); try { document.dispatchEvent(new CustomEvent('crm:session')); } catch (e) {} }

  /* ---------- first-open gate: notifications + microphone (it can never block the way in) ---------- */
  var gateDenied = {}, GATE_WAIT = 1200;
  function gRace(p, ms, fb) {
    return new Promise(function (res) {
      var done = false, fin = function (v) { if (!done) { done = true; res(v); } };
      setTimeout(function () { fin(fb); }, ms);
      try { Promise.resolve(p).then(fin, function () { fin(fb); }); } catch (e) { fin(fb); }
    });
  }
  /* Web Push subscription helper for Safari iOS 16.4+ PWA, Chrome, and Desktop */
  function urlB64ToBytes(b64) {
    var pad = '='.repeat((4 - b64.length % 4) % 4);
    var s = (b64 + pad).replace(/-/g, '+').replace(/_/g, '/');
    var raw = atob(s), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  async function webPushSync() {
    try {
      if (Store.mode !== 'live' || !me || !me.id) return;
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      var cfg = window.CRM_CONFIG || {};
      var vapid = (cfg.vapidPublicKey || '').trim();
      var sbUrl = (cfg.supabaseUrl || '').replace(/\/+$/, '');
      var sbKey = cfg.supabaseKey || '';
      if (!vapid || !sbUrl || !sbKey) return;
      var reg = await navigator.serviceWorker.ready;
      var sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlB64ToBytes(vapid)
        });
      }
      var tokenStr = JSON.stringify(sub.toJSON ? sub.toJSON() : sub);
      var stamp = me.id + ':' + tokenStr;
      try { if (localStorage.getItem('crm.wpush.saved') === stamp) return; } catch (e) {}
      var tok = null;
      try { tok = JSON.parse(localStorage.getItem('crm.tok') || 'null'); } catch (e) {}
      if (!tok || !tok.access) return;
      var r = await fetch(sbUrl + '/rest/v1/device_tokens?on_conflict=token', {
        method: 'POST',
        headers: {
          'apikey': sbKey,
          'Authorization': 'Bearer ' + tok.access,
          'Content-Type': 'application/json',
          'Prefer': 'resolution=merge-duplicates,return=minimal'
        },
        body: JSON.stringify({ user_id: me.id, token: tokenStr, platform: 'web' })
      });
      if (r.ok) { try { localStorage.setItem('crm.wpush.saved', stamp); } catch (e) {} }
    } catch (e) {}
  }
  function gNotif() {
    try {
      if (window.Android && window.Android.theme) return 'unsupported';
      if (!('Notification' in window) || /; wv\)/.test(navigator.userAgent)) return 'unsupported';
      var p = Notification.permission;
      return p === 'granted' ? 'granted' : p === 'denied' ? 'denied' : 'default';
    } catch (e) { return 'unsupported'; }
  }
  function gMicLocal() { try { return localStorage.getItem('crm.mic') === '1' ? 'granted' : (gateDenied.m ? 'denied' : 'default'); } catch (e) { return 'default'; } }
  function gMic() {
    try { if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) return Promise.resolve('unsupported'); } catch (e) { return Promise.resolve('unsupported'); }
    var fb = gMicLocal();
    try {
      if (navigator.permissions && navigator.permissions.query) {
        var q = navigator.permissions.query({ name: 'microphone' }).then(function (p) { return !p || !p.state ? fb : p.state === 'prompt' ? fb : p.state; });
        return gRace(q, GATE_WAIT, fb);
      }
    } catch (e) {}
    return Promise.resolve(fb);
  }
  var gOk = function (s) { return s === 'granted' || s === 'unsupported'; };
  function gateRun() {
    return new Promise(function (resolve) {
      var box = document.createElement('div'); box.id = 'gate'; document.body.appendChild(box);
      var done = false;
      function finish() { if (done) return; done = true; try { box.remove(); } catch (e) {} document.removeEventListener('visibilitychange', paint); window.removeEventListener('focus', paint); try { localStorage.setItem('crm.gate', '1'); } catch (e) {} resolve(true); }
      function how(kind) { return I18N.lang === 'ar' ? 'متقفّل من المتصفح. دوس على القفل جنب العنوان، افتح الأذونات، خلّي ' + (kind === 'n' ? 'الإشعارات' : 'المايك') + ' "سماح"، وبعدين دوس "اتأكد تاني". لو بتستخدم التطبيق: إعدادات الموبايل > التطبيقات > Shadows > الأذونات.' : 'Blocked in your browser. Tap the lock icon next to the address bar, open Permissions, set ' + (kind === 'n' ? 'Notifications' : 'Microphone') + ' to Allow, then tap Check again. In the app: phone Settings > Apps > Shadows > Permissions.'; }
      function row(kind, st) {
        var t = kind === 'n' ? L('Notifications', 'الإشعارات') : L('Microphone', 'المايك'), why = kind === 'n' ? L('So you hear about tasks, decisions and team messages.', 'عشان توصلك المهام والقرارات ورسايل الفريق.') : L('Only when you press record, for voice notes.', 'بس لما تدوس تسجيل، للملاحظات الصوتية.');
        var right = gOk(st) ? '<span class="gok">✓</span>' : st === 'denied' ? '' : '<button class="btn" data-gbtn="' + kind + '">' + L('Allow', 'سماح') + '</button>';
        var inApp = false; try { inApp = !!(window.Android && window.Android.theme); } catch (e) {}
        var note = st === 'denied' ? '<p class="gerr">' + how(kind) + '</p>' : st === 'unsupported' ? '<p class="gerr">' + (kind === 'n' ? (inApp ? L('Notifications are not in the app yet. Everything still shows up inside the app.', 'الإشعارات لسه مش جوّه التطبيق. وكل حاجة بتظهر جوّه التطبيق.') : L('On iPhone Safari: tap Share then Add to Home Screen, open Shadows from your home screen, and notifications will work for free (iOS 16.4+).', 'على آيفون (Safari): دوس زر المشاركة Share ← Add to Home Screen، وبعدين افتح Shadows من الشاشة الرئيسية عشان الإشعارات تشتغل مجانًا (iOS 16.4+).')) : L('This browser cannot record here.', 'المتصفح ده مش بيسجّل هنا.')) + '</p>' : '';
        return '<div class="grow' + (gOk(st) ? ' done' : '') + '"><div class="gt"><b>' + t + '</b><span>' + why + '</span></div>' + right + '</div>' + note;
      }
      async function paint() {
        if (done) return;
        try {
          var n = gNotif(), m = await gMic();
          if (done) return;
          if (gOk(n) && gOk(m)) { finish(); return; }
          var blocked = n === 'denied' || m === 'denied';
          box.innerHTML = '<div class="gbox"><h1>' + L('Two quick things', 'حاجتين سريعين') + '</h1><p class="sub">' + L('Allow both to get the most out of Shadows. You can carry on without them.', 'اسمح بالاتنين عشان تاخد أكتر من Shadows. وتقدر تكمّل من غيرهم.') + '</p>' + row('n', n) + row('m', m) +
            '<p class="gdnd">' + L('Tip: on Android you can also let Shadows through Do Not Disturb in Settings > Notifications > Do Not Disturb > Apps.', 'نصيحة: على أندرويد تقدر كمان تسمح لـ Shadows تعدّي وضع عدم الإزعاج من الإعدادات > الإشعارات > عدم الإزعاج > التطبيقات.') + '</p>' +
            '<button class="btn big" data-gbtn="go" style="width:100%">' + L('Continue', 'كمّل') + '</button>' +
            (blocked ? '<button class="btn ghost" data-gbtn="re" style="width:100%;margin-top:10px">' + L('Check again', 'اتأكد تاني') + '</button>' : '') + '</div>';
        } catch (e) { finish(); }
      }
      box.addEventListener('click', async function (e) {
        var b = e.target.closest('[data-gbtn]'); if (!b || done) return; var k = b.dataset.gbtn;
        if (k === 'go') { finish(); return; }
        if (k === 're') { paint(); return; }
        b.disabled = true;
        if (k === 'n') { try { var r = Notification.requestPermission(); if (r && r.then) await gRace(r, 5000, 'default'); webPushSync(); } catch (x) {} }
        else if (k === 'm') {
          try {
            var st = await gRace(navigator.mediaDevices.getUserMedia({ audio: true }), 8000, null);
            if (st && st.getTracks) { st.getTracks().forEach(function (t) { t.stop(); }); gateDenied.m = false; try { localStorage.setItem('crm.mic', '1'); } catch (x) {} }
          } catch (x) { if (x && (x.name === 'NotAllowedError' || x.name === 'SecurityError')) gateDenied.m = true; else if (x && x.name === 'NotFoundError') { gateDenied.m = false; try { localStorage.setItem('crm.mic', '1'); } catch (y) {} } }
        }
        paint();
      });
      document.addEventListener('visibilitychange', paint); window.addEventListener('focus', paint);
      paint();
      setTimeout(paint, 2500);
    });
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target && e.target.id === 'chin') { e.preventDefault(); chatSend(); } });
  async function enter() {
    var gateDone = false; try { gateDone = localStorage.getItem('crm.gate') === '1'; } catch (e) {}
    if (Store.mode === 'live' && !gateDone) await gateRun();
    try { if (!Store.inDemo()) localStorage.setItem('crm.entered', '1'); } catch (e) {}
    webPushSync();
    $('#auth').hidden = true; $('#app').hidden = false; var ow = $('#owl'); if (ow && !ow.getAttribute('src') && ow.getAttribute('data-src')) ow.src = ow.getAttribute('data-src'); cur = 0; inPanel = false; document.body.classList.remove('inpanel'); $('#stage').innerHTML = '';
    me = Store.me() || me; await load(); me = (profiles.filter(function (p) { return p.id === me.id; })[0]) || me; chrome(); syncPushToken(false);
    if (me && me.role === 'admin') { ['staff', 'history'].forEach(function (x) { if (ORDER.indexOf(x) < 0) ORDER.push(x); if (DIALORD.indexOf(x) < 0) DIALORD.push(x); }); }
    var items = DIALORD.map(function (id) { return { id: id, label: function () { return T(id); }, sub: function () { return id === 'home' ? '' : id === 'me' ? T('profile') : T('dial.tap'); } }; });
    if (!dial) dial = Dial({ el: $('#dial'), items: items, index: DI(0), onCommit: function (i, d) { pickFromWheel(i, d); },
      onPick: function (i) { pickFromWheel(i, 0); }, onTap: function () { openPanel('open'); }, onDrag: dragFollow, onDragEnd: dragRelease });
    else dset(DI(0));
    eyeState(); alertCheck();
    if (Store.mode === 'live') {
      var dirty = false, busy = false, deb = null;
      var pull = function () {
        if (!me || busy) return;
        if ((sheetOpen && chatView) || (!sheetOpen && inPanel && ORDER[cur] === 'chat' && !isAdm())) { busy = true; load().then(function () { chatPaint(); }).catch(function () {}).then(function () { busy = false; }); return; }
        if (sheetOpen && matView) { busy = true; load().then(function () { if (matView) matSheet(matView); }).catch(function () {}).then(function () { busy = false; }); return; }
        if (sheetOpen) { dirty = true; return; }
        busy = true; dirty = false;
        load().then(function () { bell(); alertCheck(); if (!sheetOpen) render(0); else dirty = true; }).catch(function () {}).then(function () { busy = false; });
      };
      var soon = function () { clearTimeout(deb); deb = setTimeout(pull, 350); };
      Store.realtime.start(soon);
      if (!enter.rt) { enter.rt = 1;
        document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && me) { Store.realtime.ensure(); if (!Store.realtime.connected()) soon(); } });
        window.addEventListener('online', function () { Store.realtime.ensure(); soon(); });
        setInterval(function () { if (me && document.visibilityState === 'visible') { if (dirty && !sheetOpen) soon(); else if (!Store.realtime.connected()) soon(); } }, 60000);
      }
    }
    if (Store.mode === 'live' && !enter.poll) enter.poll = setInterval(function () {
      if (!me || document.visibilityState !== 'visible') return;
      Store.unreadNotifs(me.id).then(function (rows) {
        var now = rows || [], had = unread().length;
        if (now.length > had) { load().then(function () { bell(); var n = unread()[0]; if (n) toast(notifText(n)); if (!sheetOpen && !(inPanel && ORDER[cur] === 'chat' && !isAdm())) render(0); else chatPaint(); }); }
      }).catch(function () {});
    }, 20000);
    $('#dialhint').textContent = T('dial.hint'); dset(DI(0)); buildMenu(); startIntro(); setTimeout(function () { $('#dialhint').textContent = ''; }, 6000);
  }

  /* ---------- boot ---------- */
  (async function () {
    /* v151: whatever happens below, the splash must not stay on the screen. A swap in flight, a stale
       bundle or an error used to leave it sitting over the sign-in card. */
    setTimeout(function () { var b = $('#boot'); if (b) { try { b.remove(); } catch (e) {} } }, 3000);
    chrome();
    var chosen = false, hasTok = false;
    if (Store.inDemo()) {
      /* the demo is sticky: reopen it without touching the backend, and never restore a real session.
         A password-recovery link is the one thing that outranks it. */
      if (!RECOV.blocking) { try { me = await Store.demoSeed(); } catch (e) { me = null; } }
    } else {
      try { chosen = localStorage.getItem('crm.entered') === '1'; } catch (e) {}
      try { hasTok = !!localStorage.getItem('crm.tok'); } catch (e) {}
      /* a saved session always wins: the login screen only shows when there is no session left */
      if (chosen || hasTok) { try { me = await Store.session(); } catch (e) { me = null; } }
      if (me) { try { localStorage.setItem('crm.entered', '1'); } catch (e) {} }
    }
    $('#boot').style.transition = 'opacity .4s'; 
    var bootOff = false;
    function dropBoot() { if (bootOff) return; bootOff = true; var b = $('#boot'); if (b) { b.style.opacity = 0; setTimeout(function () { try { b.remove(); } catch (e) {} }, 450); } }
    setTimeout(dropBoot, 900);   /* the owl is a splash, not a wall: the form shows within a second even on a slow network */
    if (me) { try { await enter(); } catch (e) { $('#auth').hidden = false; } } else { $('#auth').hidden = false; }
    $('#boot').style.opacity = 0; setTimeout(function () { $('#boot').remove(); }, 450);
    var av = $('#appver'); if (av) av.textContent = 'v' + BUILD;
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
      /* a new worker posts its build. Reload once, only for a real version change, never under an open sheet. */
      navigator.serviceWorker.addEventListener('message', function (ev) {
        var v = ev.data && ev.data.v;
        if (!v || v === 'shadows-crm-v' + BUILD) return;
        try { if (sessionStorage.getItem('crm.swv') === v) return; sessionStorage.setItem('crm.swv', v); } catch (e) { return; }
        if (sheetOpen) return;
        location.reload();
      });
    }
  })().catch(function () { var b = $('#boot'); if (b) { try { b.remove(); } catch (e) {} } try { $('#auth').hidden = false; } catch (e) {} });
})();
