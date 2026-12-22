/**
 * 尾牙春酒抽獎系統：Google Apps Script 版
 * 資料在這份試算表裡；大螢幕、長官平板、後台都從同一個網頁應用程式打開。
 * 只有 api() 和 doGet() 給網頁呼叫；名字結尾有底線的函式網頁叫不到。
 */
var SHEET_ = { prizes: '獎項', people: '人員', draws: '中獎紀錄', dons: '捐獎紀錄', cfg: '設定' };
var COLS_ = {
  prizes: [['ID', 'id'], ['順序', 'order', 'num'], ['獎項名稱', 'name'], ['主題名稱', 'theme'], ['類型', 'type', 'ptype'], ['名額', 'qty', 'num'],
    ['金額', 'amount', 'num'], ['提供者／加碼人', 'sponsor'], ['抽獎名冊', 'keepWinners', 'keep'], ['限部門（用、分隔）', 'depts', 'list'], ['建立時間', 'createdAt', 'time']],
  people: [['ID', 'id'], ['員工編號', 'empNo'], ['姓名', 'name'], ['部門', 'dept'], ['人員類型', 'kind'], ['桌號', 'table'],
    ['可抽', 'eligible', 'join'], ['已報到', 'checkedIn', 'bool'], ['報到時間', 'checkedAt', 'time']],
  draws: [['ID', 'id'], ['批次', 'batch'], ['抽出時間', 'at', 'time'], ['獎項ID', 'prizeId'], ['獎項', 'prizeName'], ['金額', 'amount', 'num'],
    ['人員ID', 'personId'], ['得主', 'personName'], ['部門', 'dept'], ['員工編號', 'empNo'], ['號碼', 'num', 'num'], ['狀態', 'status', 'status'],
    ['捐出時間', 'donatedAt', 'time'], ['補抽給ID', 'refilledBy'], ['補抽得主', 'refilledName'], ['作廢時間', 'voidAt', 'time'], ['抽獎來源', 'by', 'by'], ['請求編號', 'req'], ['領取時間', 'claimedAt', 'time'], ['領取登記處', 'claimedBy']]
};
var EXTRA_ = '其他（系統用，請勿修改）';
var CFG_ = [['title', '活動名稱'], ['sub', '副標'], ['mode', '抽獎方式'], ['numMax', '號碼範圍（1 到）'], ['motion', '大螢幕動態'],
  ['checkedInOnly', '只抽已報到的人'], ['donorRedraw', '捐出者可再抽'], ['appUrl', '系統網址'], ['lookupOn', '同仁查詢中獎（開／關）'], ['domainLinks', '連結要登入 Google（部署存取權限定網域時填 是）']];
var SESSION_MS_ = 2 * 24 * 3600 * 1000, CODE_MS_ = 10 * 60 * 1000, CODE_FAILS_ = 30, LOGIN_FLOOD_ = 200;

/* ---------------- web entry points ---------------- */
function doGet(e) {
  var p = (e && e.parameter) || {};
  var t = HtmlService.createTemplateFromFile('Index');
  var base = '';
  try { base = ScriptApp.getService().getUrl() || ''; } catch (x) { base = ''; }
  t.boot = JSON.stringify({ v: /^(admin|stage|t|s|m|d|h|q)$/.test(p.v || '') ? p.v : '', k: /^[0-9a-f]{16,64}$/.test(p.k || '') ? p.k : '', base: base, gas: true });
  var cfg = {};
  try { cfg = db_().cfg; } catch (x) { }
  return t.evaluate().setTitle(cfg.title || '尾牙春酒抽獎').addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}
function include_(name) { return HtmlService.createHtmlOutputFromFile(name).getContent(); }

function api(fn, a) {
  a = a || {};
  var f = API_[fn];
  if (!f) return { ok: false, err: 'bad' };
  try { return clean_(f(a)); }
  catch (e) { if (e && e.busy) return { ok: false, err: 'busy' }; throw e; }
}
function clean_(o) { return o === undefined ? null : JSON.parse(JSON.stringify(o)); }

var API_ = {
  adm_status: function () { return { configured: !!prop_('admin_hash'), menu: true }; },
  adm_setup: function () { return { ok: false, err: 'menu' }; },
  // wrong passcodes are counted per browser (5 locks that browser for 10 minutes) and in total; a flood of wrong tries from
  // outside (200 in 10 minutes) locks only browsers that have never logged in here, so it cannot shut staff out
  adm_login: function (a) {
    var dev = /^[0-9a-f]{16,64}$/.test(String(a.p_dev || '')) ? String(a.p_dev) : '', dk = dev ? 'dev_' + sha_(dev).slice(0, 24) : '', known = dev && prop_('D_' + sha_(dev));
    if (dk && failed_(dk) >= 5) return { ok: false, err: 'locked' };
    if (!known && failed_('login') >= LOGIN_FLOOD_) return { ok: false, err: 'locked' };
    if (!prop_('admin_hash')) return { ok: false, err: 'unset' };
    if (!checkCode_(a.p_code)) { fail_('login'); if (dk) fail_(dk); return { ok: false, err: 'wrong' }; }
    if (dev) { setProp_('D_' + sha_(dev), String(Date.now())); if (dk) cache_().remove('F_' + dk); }
    var t = token_(24);
    setProp_('S_' + sha_(t), String(Date.now() + SESSION_MS_));
    cleanSessions_();
    return { ok: true, token: t };
  },
  adm_logout: function (a) { if (a.p_token) { delProp_('S_' + sha_(a.p_token)); cache_().remove('R_' + sha_(a.p_token)); } return { ok: true }; },
  adm_change_code: function (a) {
    if (role_(a.p_token) !== 'admin') return { ok: false, err: 'auth' };
    if (failed_('change') >= 10) return { ok: false, err: 'locked' };
    if (!checkCode_(a.p_old)) { fail_('change'); return { ok: false, err: 'wrong' }; }
    if (!a.p_new || String(a.p_new).length < 6) return { ok: false, err: 'short' };
    setCode_(String(a.p_new));
    var keep = 'S_' + sha_(a.p_token);
    allProps_('S_').forEach(function (k) { if (k !== keep) { delProp_(k); cache_().remove('R_' + k.slice(2)); } });
    return { ok: true };
  },
  // admins get everything; a paired big screen gets the same data to show, but can change nothing
  adm_list: function (a) {
    var r = role_(a.p_token);
    if (!r) return { ok: false, err: 'auth' };
    var out = { ok: true, role: r, ver: ver_(), now: Date.now() };
    var ch = cheersSince_(a.cheer); if (ch) out.cheers = ch.list, out.cheerSeq = ch.seq;
    if (a.ver && String(a.ver) === String(out.ver)) { out.same = true; return out; }
    var d = db_();
    var docs = [];
    ['prizes', 'people', 'draws'].forEach(function (c) { d[c].forEach(function (x) { docs.push({ col: c, id: x.id, data: strip_(x) }); }); });
    docs.push({ col: 'meta', id: 'config', data: d.cfg });
    docs.push({ col: 'meta', id: 'stage', data: stage_() });
    out.docs = docs;
    return out;
  },
  adm_write: function (a) {
    if (role_(a.p_token) !== 'admin') return { ok: false, err: 'auth' };
    if (!Array.isArray(a.p_ops) || a.p_ops.length > 2000) return { ok: false, err: 'bad' };
    return locked_(function () {
      var d = dbFresh_(), touched = {};
      a.p_ops.forEach(function (o) {
        var parts = String(o.path || '').split('/'), c = parts[0], id = parts[1];
        if (['prizes', 'people', 'draws', 'meta'].indexOf(c) < 0 || !id || id.length > 64 || parts.length !== 2) throw new Error('bad path');
        var data = o.data || {};
        if (c === 'meta') {
          if (id === 'config') { d.cfg = o.op === 'delete' ? {} : o.op === 'set' ? copy_(data) : merge_(d.cfg, data); touched.cfg = 1; }
          else if (id === 'stage') { setStage_(o.op === 'delete' ? {} : o.op === 'set' ? copy_(data) : merge_(stage_(), data)); }
          return;
        }
        var arr = d[c], i = indexOf_(arr, id);
        if (o.op === 'delete') { if (i >= 0) arr.splice(i, 1); }
        else if (o.op === 'set') { var v = copy_(data); v.id = id; if (i >= 0) arr[i] = v; else arr.push(v); }
        else if (o.op === 'update') { if (i >= 0) arr[i] = merge_(arr[i], data); else return; } // a late update for a row that is gone is dropped, never turned into a new row
        else throw new Error('bad op');
        touched[c] = 1;
      });
      save_(d, touched);
      return { ok: true, n: a.p_ops.length };
    });
  },
  adm_draw: function (a) {
    if (role_(a.p_token) !== 'admin') return { ok: false, err: 'auth' };
    return draw_(a.p_prize, a.p_n, a.p_req, 'staff');
  },
  // take back one whole round (every winner drawn by the same press); records stay in the sheet marked void
  adm_undo_batch: function (a) {
    if (role_(a.p_token) !== 'admin') return { ok: false, err: 'auth' };
    if (!a.p_batch || String(a.p_batch).length > 64) return { ok: false, err: 'bad' };
    return locked_(function () {
      var d = dbFresh_(), b = String(a.p_batch);
      return voidSome_(d, function (x) { return x.batch === b; });
    });
  },
  // every prize back to not drawn; prizes and people stay, old records stay in the sheet marked void
  adm_reset_all: function (a) {
    if (role_(a.p_token) !== 'admin') return { ok: false, err: 'auth' };
    return locked_(function () { return voidSome_(dbFresh_(), function () { return true; }, true); });
  },
  // the big screen says it has finished showing a draw, so the tablet can unlock
  stage_shown: function (a) {
    if (!role_(a.p_token)) return { ok: false, err: 'auth' };
    return locked_(function () { var st = stage_(); if (st.batch && st.batch === a.p_batch && st.shown !== a.p_batch) { st.shown = a.p_batch; setStage_(st); } return { ok: true }; });
  },
  adm_pair_new: function (a) {
    if (role_(a.p_token) !== 'admin') return { ok: false, err: 'auth' };
    var h = Math.max(1, Math.min(48, Math.floor(+a.p_hours || 12))), t = token_(24), kind = ['screen', 'desk', 'host'].indexOf(a.p_kind) >= 0 ? a.p_kind : 'tablet';
    var rec = { id: token_(6), kind: kind, label: cut_(a.p_label || '', 40), created: Date.now(), exp: Date.now() + h * 3600000, revoked: false, seen: 0, draws: 0 };
    setProp_('P_' + sha_(t), JSON.stringify(rec));
    // a 6-digit pairing code for screens that cannot scan: good for 10 minutes, once, for this kind of screen only
    cleanCodes_();
    var code = '', ck = '';
    for (var i = 0; i < 20; i++) { code = String(randInt_(1000000) + 1000000).slice(1); ck = 'C_' + sha_('code:' + code); if (!prop_(ck)) break; }
    setProp_(ck, JSON.stringify({ pk: 'P_' + sha_(t), kind: kind, exp: Date.now() + CODE_MS_ }));
    return { ok: true, id: rec.id, token: t, exp: rec.exp, code: code, codeExp: Date.now() + CODE_MS_ };
  },
  // a screen that typed its pairing code gets its own key for the same pairing; the code is then used up
  pub_pair: function (a) {
    var kind = ['tablet', 'screen', 'desk', 'host'].indexOf(a.p_kind) >= 0 ? a.p_kind : null, code = String(a.p_code || '').replace(/\D/g, '');
    if (!kind || code.length !== 6) return { ok: false, err: 'bad' };
    if (failed_('paircode') >= CODE_FAILS_) return { ok: false, err: 'locked' };
    return locked_(function () {
      var ck = 'C_' + sha_('code:' + code), v = prop_(ck), c = null;
      try { c = v ? JSON.parse(v) : null; } catch (e) { c = null; }
      if (!c || c.exp <= Date.now()) { if (c) delProp_(ck); fail_('paircode'); return { ok: false, err: 'bad' }; }
      if (c.kind !== kind) { fail_('paircode'); return { ok: false, err: 'kind' }; }
      delProp_(ck);
      var r = pair_(c.pk);
      if (!r || r.revoked || r.exp <= Date.now()) return { ok: false, err: 'bad' };
      var t = token_(24); r.viaCode = true;
      setProp_('P_' + sha_(t), JSON.stringify(r));
      return { ok: true, token: t, kind: r.kind, exp: r.exp };
    });
  },
  adm_pair_list: function (a) {
    if (role_(a.p_token) !== 'admin') return { ok: false, err: 'auth' };
    var now = Date.now(), out = [];
    var by = {};
    allProps_('P_').forEach(function (k) {
      var r = pair_(k); if (!r || now - r.created > 7 * 86400000) return;
      r.active = !r.revoked && r.exp > now; r.seen = +(cache_().get('seen_' + r.id) || r.seen || 0);
      var o = by[r.id]; if (!o) { by[r.id] = r; out.push(r); } else { o.active = o.active || r.active; o.draws = (o.draws || 0) + (r.draws || 0); o.seen = Math.max(o.seen || 0, r.seen || 0); }
    });
    out.sort(function (x, y) { return y.created - x.created; });
    return { ok: true, now: now, pairs: out };
  },
  adm_pair_revoke: function (a) {
    if (role_(a.p_token) !== 'admin') return { ok: false, err: 'auth' };
    var n = 0;
    allProps_('P_').forEach(function (k) {
      var r = pair_(k); if (!r || r.revoked) return;
      if (a.p_id == null || r.id === a.p_id) { r.revoked = true; setProp_(k, JSON.stringify(r)); cache_().remove('PC_' + k); cache_().remove('R_' + k.slice(2)); n++; }
    });
    return { ok: true, n: n };
  },
  // tablet: sees the prize on stage and its counts, never names
  tab_status: function (a) {
    var pr = pairOk_(a.p_pair, 'tablet');
    if (!pr) return { ok: false, err: 'pair' };
    seen_(pr);
    var d = db_(), st = stage_(), pz = find_(d.prizes, st.prizeId);
    return {
      ok: true, title: d.cfg.title || '', now: Date.now(), exp: pr.exp,
      prize: pz ? { id: pz.id, name: pz.name || '', theme: pz.theme || '', qty: +pz.qty || 0, left: left_(d, pz), pool: pool_(d, pz).length } : null,
      phase: st.phase || 'idle', batch: st.batch || null, shown: st.shown || null, revealAt: st.revealAt || 0
    };
  },
  tab_draw: function (a) {
    var pr = pairOk_(a.p_pair, 'tablet');
    if (!pr) return { ok: false, err: 'pair' };
    var st = stage_();
    if (!st.prizeId || st.prizeId !== a.p_prize) return { ok: false, err: 'moved' };
    var r = draw_(a.p_prize, null, a.p_req, 'tablet');
    if (r.ok && !r.repeat) { try { pr.draws = (pr.draws || 0) + 1; setProp_(pr._k, JSON.stringify(strip_(pr))); } catch (x) { } }
    return { ok: !!r.ok, err: r.err || null, n: r.n || 0, left: r.left, batch: r.batch || null };
  },
  // ---- prize desk: sees winners once the big screen has shown them; can mark collected, print a slip, record a donation
  desk_list: function (a) {
    var pr = pairOk_(a.p_pair, 'desk'); if (!pr) return { ok: false, err: 'pair' };
    seen_(pr);
    var key = viewKey_(); if (a.ver && a.ver === key) return { ok: true, same: true, ver: key, now: Date.now() };
    var d = db_(), ppl = byId_(d.people), pz = byId_(d.prizes);
    var rows = shownDraws_(d).map(function (x) { var pe = ppl[x.personId] || {}, z = pz[x.prizeId] || {};
      return { id: x.id, prizeId: x.prizeId, prize: x.prizeName || z.name || '', theme: z.theme || '', amount: x.amount == null ? null : x.amount, bonus: z.type === 'bonus',
        name: x.personName || '', num: x.num == null ? null : x.num, dept: x.dept || pe.dept || '', empNo: x.empNo || pe.empNo || '', table: pe.table || '', status: x.status, at: x.at || 0, claimedAt: x.claimedAt || null, refilledName: x.refilledName || '' }; });
    return { ok: true, ver: key, now: Date.now(), title: d.cfg.title || '', label: pr.label || '', prizes: d.prizes.map(function (z) { return { id: z.id, name: z.name || '', theme: z.theme || '' }; }), rows: rows };
  },
  desk_claim: function (a) {
    var pr = pairOk_(a.p_pair, 'desk'); if (!pr) return { ok: false, err: 'pair' };
    return locked_(function () {
      var d = dbFresh_(), x = find_(d.draws, a.p_id);
      if (!x || x.status !== 'won' || x.batch === hiddenBatch_()) return { ok: false, err: 'gone' };
      var on = a.p_on !== false;
      if (on && x.claimedAt) return { ok: true, already: true, claimedAt: x.claimedAt };
      if (!on && !x.claimedAt) return { ok: true, already: true, claimedAt: null };
      x.claimedAt = on ? Date.now() : null; x.claimedBy = on ? (pr.label || '領獎台') : null;
      save_(d, { draws: 1 });
      return { ok: true, claimedAt: x.claimedAt };
    });
  },
  desk_donate: function (a) {
    var pr = pairOk_(a.p_pair, 'desk'); if (!pr) return { ok: false, err: 'pair' };
    return locked_(function () {
      var d = dbFresh_(), x = find_(d.draws, a.p_id);
      if (!x || x.batch === hiddenBatch_()) return { ok: false, err: 'gone' };
      if (x.status === 'donated') return { ok: true, already: true };
      if (x.status !== 'won') return { ok: false, err: 'gone' };
      if (x.claimedAt) return { ok: false, err: 'claimed' };
      x.status = 'donated'; x.donatedAt = Date.now();
      save_(d, { draws: 1 });
      return { ok: true };
    });
  },
  // ---- host and staff: read only; current prize, what is next, who has been shown, who has not collected
  host_status: function (a) {
    var pr = pairOk_(a.p_pair, 'host'); if (!pr) return { ok: false, err: 'pair' };
    seen_(pr);
    var key = viewKey_(); if (a.ver && a.ver === key) return { ok: true, same: true, ver: key, now: Date.now() };
    var d = db_(), st = stage_(), hb = hiddenBatch_(), ppl = byId_(d.people), cur = find_(d.prizes, st.prizeId), shown = shownDraws_(d);
    var line = function (x) { var pe = ppl[x.personId] || {}; return { id: x.id, name: x.personName || '', num: x.num == null ? null : x.num, dept: x.dept || pe.dept || '', table: pe.table || '', prize: x.prizeName || '', status: x.status, claimed: !!x.claimedAt, at: x.at || 0 }; };
    var info = function (z) { return z ? { id: z.id, name: z.name || '', theme: z.theme || '', qty: +z.qty || 0, left: left_(d, z), amount: z.amount == null ? null : z.amount, bonus: z.type === 'bonus' } : null; };
    var i = cur ? indexOf_(d.prizes, cur.id) : -1, next = null;
    for (var k = 1; k <= d.prizes.length && !next; k++) { var z = d.prizes[(i + k + d.prizes.length) % d.prizes.length]; if (z && (!cur || z.id !== cur.id) && left_(d, z) > 0) next = z; }
    return { ok: true, ver: key, now: Date.now(), title: d.cfg.title || '', drawing: !!hb, prize: info(cur), next: info(next),
      winners: cur ? shown.filter(function (x) { return x.prizeId === cur.id; }).map(line) : [],
      waiting: shown.filter(function (x) { return x.status === 'won' && !x.claimedAt; }).map(line),
      totals: { won: shown.filter(function (x) { return x.status === 'won'; }).length, claimed: shown.filter(function (x) { return x.status === 'won' && x.claimedAt; }).length } };
  },
  // ---- everyone in the company: look up your own result with name and staff number; off unless switched on
  pub_lookup: function (a) {
    var d = dbQuick_(); if (d === 'busy') return { ok: false, err: 'busy' };
    if (!d.cfg.lookupOn) return { ok: false, err: 'off', title: d.cfg.title || '' };
    var name = cut_(nfc_(a.p_name).replace(/\s+/g, ''), 40), emp = cut_(nfc_(a.p_emp).replace(/\s+/g, '').toUpperCase(), 40);
    if (!name) return { ok: false, err: 'bad' };
    if (!emp) return { ok: false, err: 'need_emp' };
    var nk = 'L_' + sha_(name).slice(0, 24);
    if (+(cache_().get(nk) || 0) >= 5 || failed_('lookup') >= 300) return { ok: false, err: 'locked' };
    var who = d.people.filter(function (x) { return nfc_(x.name).replace(/\s+/g, '') === name && nfc_(x.empNo).replace(/\s+/g, '').toUpperCase() === emp; })[0];
    if (!who) { cache_().put(nk, String(+(cache_().get(nk) || 0) + 1), 600); fail_('lookup'); return { ok: false, err: 'nomatch' }; }
    var hb = hiddenBatch_(), wins = d.draws.filter(function (x) { return x.personId === who.id && (x.status === 'won' || x.status === 'donated') && x.batch !== hb; })
      .map(function (x) { return { prize: x.prizeName || '', status: x.status, claimed: !!x.claimedAt, at: x.at || 0 }; });
    return { ok: true, title: d.cfg.title || '', name: who.name, wins: wins };
  },
  // phones are switched off in this version
  phone_checkin: function () { return { ok: false, err: 'off' }; },
  phone_status: function () { return { ok: false, err: 'off' }; },
  pub_cheer: function () { return { ok: false, err: 'off' }; },
  pub_info: function () { var c = {}; try { c = db_().cfg; } catch (x) { } return { off: true, lookup: !!c.lookupOn, open: !c.domainLinks, title: c.title || '', sub: c.sub || '', stage: { phase: 'idle', winners: [] } }; }
};

/* ---------------- drawing ---------------- */
function draw_(prizeId, n, req, by) {
  if (!req || String(req).length < 8 || String(req).length > 64) return { ok: false, err: 'bad' };
  req = String(req);
  var hit = reqGet_(req); if (hit) { hit.repeat = true; return hit; }
  return locked_(function () {
    var again = reqGet_(req); if (again) { again.repeat = true; return again; }
    var d = dbFresh_();
    var dup = d.draws.filter(function (x) { return x.req === req; });
    if (dup.length) { var r0 = { ok: true, batch: dup[0].batch, n: dup.length, left: 0, docs: dup.map(strip_), repeat: true }; return r0; }
    var pz = find_(d.prizes, prizeId);
    if (!pz) return { ok: false, err: 'prize' };
    var lft = left_(d, pz);
    if (!lft) { var rd = { ok: false, err: 'done' }; reqPut_(req, rd); return rd; }
    var pl = pool_(d, pz);
    var k = Math.min(Math.max(1, Math.floor(+n || lft)), lft, pl.length);
    if (!k) return { ok: false, err: 'empty' };
    // partial Fisher-Yates with a secure random source
    for (var i = 0; i < k; i++) { var j = i + randInt_(pl.length - i); var tmp = pl[i]; pl[i] = pl[j]; pl[j] = tmp; }
    var picks = pl.slice(0, k), batch = token_(9), t0 = Date.now(), docs = [];
    picks.forEach(function (x, i) {
      var doc = { id: token_(9), prizeId: pz.id, prizeName: pz.name || '', amount: pz.amount == null ? null : pz.amount, personId: x.id, personName: x.name,
        dept: x.dept || '', empNo: x.empNo || '', at: t0 + i, batch: batch, status: 'won', by: by, req: req };
      if (x.num != null) doc.num = x.num;
      d.draws.push(doc); docs.push(doc);
    });
    // places given back by donors are filled in the order they were given back
    var open = d.draws.filter(function (x) { return x.prizeId === pz.id && x.status === 'donated' && !x.refilledBy; })
      .sort(function (x, y) { return (x.donatedAt || 0) - (y.donatedAt || 0); });
    for (var m = 0; m < open.length && m < docs.length; m++) { open[m].refilledBy = docs[m].id; open[m].refilledName = docs[m].personName; }
    save_(d, { draws: 1 });
    var grand = docs.length === 1 && !numMode_(d) && isGrand_(d, pz);
    setStage_({ prizeId: pz.id, phase: 'revealed', batch: batch, winners: docs.map(function (x) { return x.personName; }), at: t0, by: by, n: docs.length,
      revealAt: t0 + showMs_(docs.length, grand), shown: null });
    var r = { ok: true, batch: batch, n: docs.length, left: lft - docs.length, docs: docs.map(strip_) };
    reqPut_(req, r);
    return r;
  });
}
// the batch the big screen is still showing; its names stay hidden from every other screen until then
function hiddenBatch_() { var st = stage_(); return st.batch && st.phase === 'revealed' && st.shown !== st.batch && Date.now() < (+st.revealAt || 0) ? st.batch : null; }
function shownDraws_(d) { var hb = hiddenBatch_(); return d.draws.filter(function (x) { return (x.status === 'won' || x.status === 'donated') && (!hb || x.batch !== hb); }); }
function viewKey_() { return ver_() + '|' + (hiddenBatch_() || ''); }
// text is UTF-8 end to end; compare in one Unicode form, and never cut a character in half (names can use characters outside the basic plane, like 𠮷)
function nfc_(v) { var t = String(v == null ? '' : v); try { return t.normalize('NFC'); } catch (e) { return t; } }
function cut_(t, n) { return Array.from(String(t)).slice(0, n).join(''); }
function byId_(arr) { var m = {}; arr.forEach(function (x) { m[x.id] = x; }); return m; }
// a lookup only uses the cached copy; when that is gone and a draw holds the lock, it gives way instead of waiting
function dbQuick_() {
  var v = ver_(), c = cache_(), key = 'db_' + v, meta = c.get(key);
  if (!meta) { var l = LockService.getScriptLock(); if (!l.tryLock(0)) return 'busy'; l.releaseLock(); }
  return db_();
}
function voidSome_(d, pick, all) {
  var t = Date.now(), ids = {}, n = 0, pz = null;
  d.draws.forEach(function (x) {
    if ((x.status === 'won' || x.status === 'donated') && pick(x)) { x.status = 'void'; x.voidAt = t; ids[x.id] = 1; n++; if (!pz) pz = x.prizeId; }
  });
  if (!n) return { ok: true, n: 0 };
  d.draws.forEach(function (x) { if (x.refilledBy && (all || ids[x.refilledBy])) { x.refilledBy = null; x.refilledName = null; } });
  save_(d, { draws: 1 });
  var st = stage_();
  setStage_({ prizeId: all ? (st.prizeId || null) : pz, phase: 'idle', batch: null, winners: [], at: t });
  return { ok: true, n: n, prizeId: all ? (st.prizeId || null) : pz };
}
// how long the big screen takes to show a draw, with room to spare; after this the result counts as shown even if the screen dropped out
function showMs_(n, grand) {
  var base = 9000, per;
  if (n <= 12) per = grand ? 9000 : n <= 3 ? 5200 : n <= 6 ? 4300 : n <= 10 ? 3700 : 2300;
  else { var w = Math.ceil(n / Math.min(6, Math.ceil(n / 5))); return Math.min(120000, base + w * 1600 + 6000); }
  return Math.min(120000, base + per * n + 6000);
}
function numMode_(d) { return d.cfg.mode === 'number' && +d.cfg.numMax > 0; }
function isGrand_(d, p) {
  if (p.type === 'bonus' || /頭獎|特獎|大獎/.test((p.name || '') + (p.theme || ''))) return true;
  var mx = 0; d.prizes.forEach(function (x) { if (x.type !== 'bonus') mx = Math.max(mx, +x.amount || 0); });
  return +p.amount > 0 && +p.amount === mx;
}
function left_(d, p) { var w = 0; d.draws.forEach(function (x) { if (x.prizeId === p.id && x.status === 'won') w++; }); return Math.max(0, (+p.qty || 0) - w); }
// same rules as the page's pool()
function pool_(d, p) {
  var won = {}, donors = {}, same = {};
  d.draws.forEach(function (x) {
    if (x.status === 'won') won[x.personId] = 1;
    if (x.status === 'donated') donors[x.personId] = 1;
    if (x.prizeId === p.id && x.status !== 'void') same[x.personId] = 1;
  });
  var depts = p.depts || [], base;
  if (numMode_(d)) { base = []; var mx = Math.min(2000, Math.floor(+d.cfg.numMax)); for (var i = 1; i <= mx; i++) base.push({ id: 'n' + i, name: i + ' 號', num: i, dept: '' }); }
  else base = d.people.filter(function (x) { return x.eligible !== false && (!d.cfg.checkedInOnly || x.checkedIn) && (!depts.length || depts.indexOf(x.dept || '') >= 0) && x.name; });
  return base.filter(function (x) { return !same[x.id] && (p.keepWinners || !won[x.id]) && (p.keepWinners || d.cfg.donorRedraw || !donors[x.id]); });
}
function randInt_(n) {
  // 32 random bits from a v4 UUID (skipping its fixed version and variant digits), with rejection to stay unbiased
  var lim = Math.floor(4294967296 / n) * n, x;
  do { var h = Utilities.getUuid().replace(/-/g, ''); x = parseInt(h.slice(0, 8), 16); } while (x >= lim);
  return x % n;
}
function token_(bytes) { var s = ''; while (s.length < bytes * 2) { var h = Utilities.getUuid().replace(/-/g, ''); s += h.slice(0, 12) + h.slice(13, 16) + h.slice(17); } return s.slice(0, bytes * 2); }

/* ---------------- stage ---------------- */
function stage_() {
  var c = cache_().get('stage'); if (c) return JSON.parse(c);
  var v = prop_('stage'); var st = v ? JSON.parse(v) : {};
  cache_().put('stage', JSON.stringify(st), 21600); return st;
}
function setStage_(st) { var s = JSON.stringify(st || {}); setProp_('stage', s); cache_().put('stage', s, 21600); bump_(); }

/* ---------------- spreadsheet storage ---------------- */
function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }
function sheet_(key) {
  var ss = ss_(), sh = ss.getSheetByName(SHEET_[key]);
  if (!sh) { sh = ss.insertSheet(SHEET_[key]); }
  if (key === 'cfg') { if (sh.getLastRow() < 1) { sh.getRange(1, 1, 1, 3).setValues([['項目', '值', '系統代號（請勿修改）']]); sh.setFrozenRows(1); } return sh; }
  if (key === 'dons') { if (sh.getLastRow() < 1) { sh.getRange(1, 1, 1, 6).setValues([['捐出時間', '獎項', '捐出人', '部門', '金額', '補抽得主']]); sh.setFrozenRows(1); } return sh; }
  var want = COLS_[key].map(function (c) { return c[0]; }).concat([EXTRA_]);
  if (sh.getLastRow() < 1) { sh.getRange(1, 1, 1, want.length).setValues([want]); sh.setFrozenRows(1); sh.getRange(1, 1, 1, want.length).setFontWeight('bold'); }
  else {
    var hdr = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(String);
    var miss = want.filter(function (h) { return hdr.indexOf(h) < 0; });
    if (miss.length) sh.getRange(1, hdr.length + 1, 1, miss.length).setValues([miss]);
  }
  return sh;
}
function readTable_(key) {
  var sh = sheet_(key), vals = sh.getDataRange().getValues();
  var hdr = (vals[0] || []).map(String), cols = COLS_[key], idx = {}, xi = hdr.indexOf(EXTRA_), out = [], fix = [];
  cols.forEach(function (c) { idx[c[1]] = hdr.indexOf(c[0]); });
  for (var r = 1; r < vals.length; r++) {
    var row = vals[r];
    if (row.every(function (v) { return v === '' || v === null; })) continue;
    var o = {};
    if (xi >= 0 && row[xi] !== '') { try { o = JSON.parse(row[xi]); } catch (e) { o = {}; } }
    cols.forEach(function (c) { var i = idx[c[1]]; if (i < 0) return; var v = fromCell_(c[2], row[i]); if (v !== undefined) o[c[1]] = v; });
    if (key === 'people' && !o.name) continue;
    if (key === 'prizes' && !o.name) continue;
    if (!o.id) { o.id = token_(5); fix.push([r + 1, o.id]); }
    o._raw = row; out.push(o);
  }
  if (fix.length && idx.id >= 0) fix.forEach(function (f) { sh.getRange(f[0], idx.id + 1).setValue(f[1]); });
  return { rows: out, hdr: hdr, fixed: fix.length };
}
function writeTable_(key, rows) {
  var sh = sheet_(key), hdr = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String), cols = COLS_[key];
  var known = {}; cols.forEach(function (c) { known[c[1]] = 1; });
  var xi = hdr.indexOf(EXTRA_);
  var vals = rows.map(function (o) {
    var row = (o._raw && o._raw.length === hdr.length) ? o._raw.slice() : hdr.map(function () { return ''; });
    while (row.length < hdr.length) row.push('');
    cols.forEach(function (c) { var i = hdr.indexOf(c[0]); if (i >= 0) row[i] = toCell_(c[2], o[c[1]]); });
    if (xi >= 0) { var ex = {}; Object.keys(o).forEach(function (k) { if (!known[k] && k !== '_raw' && o[k] !== undefined) ex[k] = o[k]; }); row[xi] = Object.keys(ex).length ? JSON.stringify(ex) : ''; }
    return row;
  });
  var old = Math.max(0, sh.getLastRow() - 1);
  if (vals.length) sh.getRange(2, 1, vals.length, hdr.length).setValues(vals);
  if (old > vals.length) sh.getRange(vals.length + 2, 1, old - vals.length, hdr.length).clearContent();
}
function readCfg_() {
  var sh = sheet_('cfg'), vals = sh.getDataRange().getValues(), cfg = {};
  for (var r = 1; r < vals.length; r++) {
    var key = String(vals[r][2] || ''), lab = String(vals[r][0] || ''), v = vals[r][1];
    if (!key) CFG_.forEach(function (c) { if (c[1] === lab) key = c[0]; });
    if (!key) continue;
    cfg[key] = cfgFrom_(key, v);
  }
  return cfg;
}
function writeCfg_(cfg) {
  var sh = sheet_('cfg'), rows = [], seen = {};
  CFG_.forEach(function (c) { seen[c[0]] = 1; rows.push([c[1], cfgTo_(c[0], cfg[c[0]]), c[0]]); });
  Object.keys(cfg).forEach(function (k) { if (!seen[k] && cfg[k] !== undefined) rows.push([k, cfgTo_(k, cfg[k]), k]); });
  var old = Math.max(0, sh.getLastRow() - 1);
  sh.getRange(2, 1, rows.length, 3).setValues(rows);
  if (old > rows.length) sh.getRange(rows.length + 2, 1, old - rows.length, 3).clearContent();
}
var MODE_ = { name: '抽姓名', number: '抽號碼' }, MOTION_ = { showy: '浮誇', lively: '熱鬧', simple: '簡潔', off: '關閉' };
function cfgTo_(k, v) {
  if (k === 'mode') return MODE_[v] || '抽姓名';
  if (k === 'motion') return MOTION_[v] || '浮誇';
  if (typeof v === 'boolean') return v ? '是' : '否';
  if (v == null) return '';
  return typeof v === 'object' ? JSON.stringify(v) : v;
}
function cfgFrom_(k, v) {
  if (k === 'mode') return /號碼|number/.test(String(v)) ? 'number' : 'name';
  if (k === 'motion') { var s = String(v); for (var m in MOTION_) if (MOTION_[m] === s || m === s) return m; return 'showy'; }
  if (k === 'checkedInOnly' || k === 'donorRedraw' || k === 'phoneOn' || k === 'lookupOn' || k === 'domainLinks') return v === true || /^(是|true|y|yes|1)$/i.test(String(v));
  if (k === 'numMax') return v === '' ? null : Math.floor(+v) || null;
  if (v === '') return '';
  return String(v);
}
var STATUS_ = { won: '中獎', donated: '已捐出', void: '已作廢' }, BY_ = { staff: '工作人員', tablet: '平板' };
function toCell_(t, v) {
  if (v === undefined || v === null) return t === 'join' ? '是' : t === 'keep' ? '移除已中獎者' : '';
  switch (t) {
    case 'num': return v === '' ? '' : (isNaN(+v) ? String(v) : +v);
    case 'time': return v ? new Date(+v) : '';
    case 'ptype': return v === 'bonus' ? '加碼獎' : '一般獎';
    case 'keep': return v ? '保留已中獎者' : '移除已中獎者';
    case 'list': return Array.isArray(v) ? v.join('、') : String(v);
    case 'bool': return v ? '是' : '';
    case 'join': return v === false ? '否' : '是';
    case 'status': return STATUS_[v] || v;
    case 'by': return BY_[v] || v;
    default: return typeof v === 'object' ? JSON.stringify(v) : v;
  }
}
function fromCell_(t, c) {
  if (c === null || c === undefined) return undefined;
  switch (t) {
    case 'num': if (c === '') return undefined; return isNaN(+c) ? String(c) : +c;
    case 'time': if (c === '') return undefined; if (c instanceof Date) return c.getTime(); if (typeof c === 'number') return c; var ms = Date.parse(String(c)); return isNaN(ms) ? undefined : ms;
    case 'ptype': return /加碼|bonus/i.test(String(c)) ? 'bonus' : 'normal';
    case 'keep': return /保留|^是$|^true$|^y(es)?$/i.test(String(c));
    case 'list': return String(c).split(/[、,，;；]/).map(function (s) { return s.trim(); }).filter(String);
    case 'bool': return c === true || /^(是|y|yes|true|1|v|✓|✔|已報到|o)$/i.test(String(c).trim());
    case 'join': return !(c === false || /^(否|n|no|false|0|x|✗|不可抽|不參加)$/i.test(String(c).trim()));
    case 'status': var s = String(c).trim(); for (var k in STATUS_) if (STATUS_[k] === s || k === s) return k; return s || 'won';
    case 'by': var b = String(c).trim(); for (var k2 in BY_) if (BY_[k2] === b || k2 === b) return k2; return b;
    default: return c === '' ? '' : String(c);
  }
}
function dbFresh_() {
  var p = readTable_('prizes'), pe = readTable_('people'), dr = readTable_('draws');
  var d = { prizes: p.rows, people: pe.rows, draws: dr.rows, cfg: readCfg_() };
  d.prizes.sort(function (a, b) { return (+a.order || 0) - (+b.order || 0) || (a.createdAt || 0) - (b.createdAt || 0); });
  d.draws.sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
  if (p.fixed || pe.fixed || dr.fixed) bump_();
  return d;
}
// cached copy of the sheets; any write, or any hand edit of the sheet, starts a new version
function db_() {
  var v = ver_(), c = cache_(), key = 'db_' + v;
  var meta = c.get(key);
  if (meta) {
    var n = +meta, parts = [], all = c.getAll(Array.apply(null, Array(n)).map(function (_, i) { return key + '_' + i; }));
    for (var i = 0; i < n; i++) { if (all[key + '_' + i] == null) { parts = null; break; } parts.push(all[key + '_' + i]); }
    if (parts) return JSON.parse(parts.join(''));
  }
  var d = withLockMaybe_(dbFresh_);
  var s = JSON.stringify(stripDb_(d)), chunks = {}, k = 0;
  for (var j = 0; j < s.length; j += 90000) chunks[key + '_' + (k++)] = s.slice(j, j + 90000);
  try { c.putAll(chunks, 600); c.put(key, String(k), 600); } catch (e) { }
  return stripDb_(d);
}
function stripDb_(d) { return { prizes: d.prizes.map(strip_), people: d.people.map(strip_), draws: d.draws.map(strip_), cfg: d.cfg }; }
function save_(d, touched) {
  if (touched.prizes) writeTable_('prizes', d.prizes);
  if (touched.people) writeTable_('people', d.people);
  if (touched.draws) { writeTable_('draws', d.draws); writeDons_(d); }
  if (touched.cfg) writeCfg_(d.cfg);
  bump_();
}
function writeDons_(d) {
  var sh = sheet_('dons'), rows = d.draws.filter(function (x) { return x.status === 'donated'; })
    .sort(function (a, b) { return (a.donatedAt || 0) - (b.donatedAt || 0); })
    .map(function (x) { return [x.donatedAt ? new Date(x.donatedAt) : '', x.prizeName || '', x.personName || '', x.dept || '', x.amount == null ? '' : x.amount, x.refilledName || '待重抽']; });
  var old = Math.max(0, sh.getLastRow() - 1);
  if (rows.length) sh.getRange(2, 1, rows.length, 6).setValues(rows);
  if (old > rows.length) sh.getRange(rows.length + 2, 1, old - rows.length, 6).clearContent();
}
function ver_() { var c = cache_().get('ver'); if (c) return c; var v = prop_('ver') || '1'; cache_().put('ver', v, 21600); return v; }
function bump_() { var v = String(Date.now()) + token_(2); setProp_('ver', v); cache_().put('ver', v, 21600); }
function onEdit(e) { if (!e || !e.range || typeof e.range.getSheet !== 'function') return; try { bump_(); } catch (x) { } }

/* ---------------- auth, pairing, cheers ---------------- */
function role_(tok) {
  if (!tok || typeof tok !== 'string' || tok.length > 80) return null;
  var h = sha_(tok), c = cache_(), r = c.get('R_' + h);
  if (r) return r === '-' ? null : r;
  var s = prop_('S_' + h), role = null;
  if (s && +s > Date.now()) role = 'admin';
  else { var p = pairOk_(tok, 'screen'); if (p) { role = 'screen'; seen_(p); } }
  c.put('R_' + h, role || '-', role ? 60 : 10);
  return role;
}
function pairOk_(tok, kind) {
  if (!tok || typeof tok !== 'string' || tok.length > 80) return null;
  var k = 'P_' + sha_(tok), c = cache_(), v = c.get('PC_' + k);
  if (v === null) { v = prop_(k) || '-'; c.put('PC_' + k, v, 30); }
  if (v === '-') return null;
  var r = JSON.parse(v); r._k = k;
  if (r.revoked || r.exp <= Date.now() || r.kind !== kind) return null;
  return r;
}
function cleanCodes_() { var now = Date.now(); allProps_('C_').forEach(function (k) { var c = null; try { c = JSON.parse(prop_(k)); } catch (e) { } if (!c || c.exp <= now) delProp_(k); }); }
function pair_(k) { var v = prop_(k); if (!v) return null; try { return JSON.parse(v); } catch (e) { return null; } }
function seen_(p) { try { cache_().put('seen_' + p.id, String(Date.now()), 3600); } catch (e) { } }
function cleanSessions_() { var now = Date.now(); allProps_('S_').forEach(function (k) { if (+prop_(k) < now) delProp_(k); }); }
function checkCode_(code) {
  var h = prop_('admin_hash'); if (!h || !code) return false;
  var parts = h.split('$'); return slowHash_(String(code), parts[0]) === parts[1];
}
function setCode_(code) { var salt = token_(8); setProp_('admin_hash', salt + '$' + slowHash_(code, salt)); }
function slowHash_(s, salt) { var h = salt + ':' + s; for (var i = 0; i < 1500; i++) h = sha_(h + s); return h; }
function sha_(s) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8), o = '';
  for (var i = 0; i < b.length; i++) { var v = (b[i] + 256) % 256; o += (v < 16 ? '0' : '') + v.toString(16); }
  return o;
}
function failed_(kind) { return +(cache_().get('F_' + kind) || 0); }
function fail_(kind) { var c = cache_(); c.put('F_' + kind, String(failed_(kind) + 1), 600); }
function cheersSince_() { return null; }

/* ---------------- small helpers ---------------- */
function cache_() { return CacheService.getScriptCache(); }
function props_() { return PropertiesService.getScriptProperties(); }
function prop_(k) { return props_().getProperty(k); }
function setProp_(k, v) { props_().setProperty(k, v); }
function delProp_(k) { props_().deleteProperty(k); }
function allProps_(pre) { return props_().getKeys().filter(function (k) { return k.indexOf(pre) === 0; }); }
function locked_(fn) {
  var l = LockService.getScriptLock();
  if (!l.tryLock(20000)) throw { busy: true };
  try { return fn(); } finally { try { SpreadsheetApp.flush(); } catch (e) { } l.releaseLock(); }
}
function withLockMaybe_(fn) { var l = LockService.getScriptLock(); if (!l.tryLock(8000)) return fn(); try { return fn(); } finally { try { SpreadsheetApp.flush(); } catch (e) { } l.releaseLock(); } }
function reqGet_(req) { var v = cache_().get('Q_' + req); return v ? JSON.parse(v) : null; }
function reqPut_(req, r) { try { var s = JSON.stringify(r); if (s.length < 90000) cache_().put('Q_' + req, s, 21600); } catch (e) { } }
function strip_(o) { var r = {}; Object.keys(o || {}).forEach(function (k) { if (k !== '_raw' && k !== '_k') r[k] = o[k]; }); return r; }
function copy_(o) { return JSON.parse(JSON.stringify(o || {})); }
function merge_(a, b) { var r = copy_(a); Object.keys(b || {}).forEach(function (k) { r[k] = b[k]; }); return r; }
function find_(arr, id) { for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i]; return null; }
function indexOf_(arr, id) { for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return i; return -1; }

/* ---------------- spreadsheet menu (only works inside the spreadsheet) ---------------- */
function onOpen() {
  var ui = menuUi_(); if (!ui) return;
  ui.createMenu('抽獎系統')
    .addItem('建立工作表', 'menuSetup')
    .addItem('設定管理密碼', 'menuSetCode')
    .addItem('登出所有電腦', 'menuLogoutAll')
    .addItem('撤銷全部平板與大螢幕配對', 'menuRevokeAll')
    .addItem('解除登入與配對碼的錯誤鎖定', 'menuUnlock')
    .addToUi();
}
function menuSetup() {
  var ui = menuGuard_();
  ['prizes', 'people', 'draws', 'dons', 'cfg'].forEach(sheet_);
  var c = readCfg_(); if (!c.title) { c.title = '尾牙春酒抽獎'; c.mode = 'name'; c.motion = 'showy'; } writeCfg_(c);
  bump_();
  ui.alert('工作表已建立：獎項、人員、中獎紀錄、捐獎紀錄、設定。\n可以直接把名單貼進「人員」和「獎項」。');
}
function menuSetCode() {
  var ui = menuGuard_();
  if (prop_('admin_hash')) {
    var ok = ui.alert('已經設定過管理密碼', '要改成新的密碼嗎？改了之後所有電腦都要重新登入。', ui.ButtonSet.YES_NO);
    if (ok !== ui.Button.YES) return;
  }
  var a = ui.prompt('設定管理密碼', '請輸入新的管理密碼（至少 6 個字）。', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  var p1 = a.getResponseText();
  if (!p1 || p1.length < 6) { ui.alert('密碼至少要 6 個字，沒有設定。'); return; }
  var b = ui.prompt('再輸入一次', '請再輸入一次同一組密碼。', ui.ButtonSet.OK_CANCEL);
  if (b.getSelectedButton() !== ui.Button.OK) return;
  if (b.getResponseText() !== p1) { ui.alert('兩次輸入的不一樣，沒有設定。'); return; }
  setCode_(p1);
  allProps_('S_').forEach(function (k) { delProp_(k); cache_().remove('R_' + k.slice(2)); });
  ui.alert('管理密碼已設定。所有電腦都要用新密碼重新登入。');
}
function menuUi_() { try { return SpreadsheetApp.getUi(); } catch (e) { return null; } }
function menuGuard_() { var ui = menuUi_(); if (!ui) throw new Error('只能從試算表上方的「抽獎系統」選單執行'); return ui; }
function menuUnlock() { var ui = menuGuard_(); var c = cache_(); c.remove('F_login'); c.remove('F_paircode'); c.remove('F_change'); c.remove('F_lookup'); ui.alert('已解除整個系統的登入和配對碼鎖定。個別電腦連錯的鎖定會在 10 分鐘後自動解除。'); }
function menuLogoutAll() { var ui = menuGuard_(); allProps_('S_').forEach(function (k) { delProp_(k); cache_().remove('R_' + k.slice(2)); }); ui.alert('已登出所有電腦。'); }
function menuRevokeAll() {
  var ui = menuGuard_(), n = 0;
  allProps_('P_').forEach(function (k) { var r = pair_(k); if (r && !r.revoked) { r.revoked = true; setProp_(k, JSON.stringify(r)); cache_().remove('PC_' + k); cache_().remove('R_' + k.slice(2)); n++; } });
  ui.alert('已撤銷 ' + n + ' 組配對。');
}
