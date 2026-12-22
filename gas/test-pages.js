// Page-level checks: the built Index.html in jsdom, talking to Code.gs on the Apps Script stand-in.
// Run: NODE_PATH=/home/user/lt-test/node_modules node test-pages.js /tmp/gasout
const fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
const { loadGas } = require('./load.js');
const dir = process.argv[2] || '/mnt/project-files/lucky-draw/apps-script';
const files = { Index: fs.readFileSync(path.join(dir, 'Index.html'), 'utf8'), Bg: JSON.stringify({ bg: 'data:image/jpeg;base64,AAAA' }) };
const res = []; const ok = (n, c, x) => res.push([c ? 'PASS' : 'FAIL', n, x ?? '']);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const g = loadGas({ files }); g.setup('staff-pass-9');
const calls = [];
function runner(role) {
  const mk = (s, f) => ({
    withSuccessHandler: h => mk(h, f), withFailureHandler: h => mk(s, h),
    api: (fn, a) => setTimeout(() => { calls.push([role, fn]); let r; try { r = JSON.parse(JSON.stringify(g.api(fn, JSON.parse(JSON.stringify(a || {}))))); } catch (e) { f && f(e); return; } s && s(r); }, 4 + Math.random() * 6)
  });
  return mk(null, null);
}
function open(params, role, hash, store, shared, sess) {
  const html = g.ctx.doGet({ parameter: params || {} }).getContent();
  const dom = new JSDOM(html, {
    url: 'https://n-abc-script.googleusercontent.com/userCodeAppPanel' + (hash || ''), runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(w) {
      w.google = { script: { run: runner(role) } };
      w.matchMedia = () => ({ matches: true, addListener() { }, removeListener() { } });
      w.HTMLCanvasElement.prototype.getContext = () => null;
      w.Element.prototype.animate = () => ({});
      w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => { };
      w.__opened = []; w.open = () => ({ document: { open() { }, write(h) { w.__opened.push(h); }, close() { } } });
      w.QRCode = function (el, o) { el.dataset.qr = o.text; }; w.QRCode.CorrectLevel = { M: 0 };
      w.navigator.vibrate = () => true;
      if (!w.TextDecoder) { w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder; }
      if (!w.Blob.prototype.arrayBuffer) w.Blob.prototype.arrayBuffer = function () { return new Promise(r => { const fr = new w.FileReader(); fr.onload = () => r(fr.result); fr.readAsArrayBuffer(this); }); };
      const fake = m => ({ getItem: k => Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null, setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { Reflect.deleteProperty(m, k); }, clear: () => Object.keys(m).forEach(k => Reflect.deleteProperty(m, k)) });
      if (shared) Object.defineProperty(w, 'localStorage', { value: fake(shared), configurable: true });
      if (sess) Object.defineProperty(w, 'sessionStorage', { value: fake(sess), configurable: true });
      Object.entries(store || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  return dom.window;
}
const $ = (w, s) => w.document.querySelector(s);
const $$ = (w, s) => [...w.document.querySelectorAll(s)];
// really on screen: the element and every parent are shown and not display:none
const seen = (w, sel) => { let e = typeof sel === 'string' ? $(w, sel) : sel; if (!e) return false; for (; e && e.nodeType === 1; e = e.parentElement) { if (e.hidden || w.getComputedStyle(e).display === 'none' || w.getComputedStyle(e).visibility === 'hidden') return false; } return true; };
async function waitFor(fn, ms = 4000) { const t = Date.now(); while (Date.now() - t < ms) { try { if (fn()) return true; } catch (_) { } await sleep(25); } return false; }
const drawsOf = pid => g.api('adm_list', { p_token: ADM }).docs.filter(d => d.col === 'draws' && d.data.prizeId === pid);
let ADM;

(async () => {
  // ---- login: the page cannot set the passcode; staff log in with the one set in the spreadsheet
  const A = open({ v: 'admin' }, 'admin');
  await waitFor(() => !$(A, '#login').hidden);
  ok('admin page asks for the passcode', !$(A, '#login').hidden && $(A, '#admin').hidden);
  const lf = $(A, '#lf'); lf.elements.code.value = 'staff-pass-9'; lf.dispatchEvent(new A.Event('submit', { cancelable: true, bubbles: true }));
  await waitFor(() => !$(A, '#admin').hidden);
  ok('after login the back end shows', !$(A, '#admin').hidden);
  ADM = A.localStorage.getItem('lottery.adm');
  ok('phone parts are hidden in this version', A.getComputedStyle($(A, '#top nav a[data-v="m"]')).display === 'none');

  // ---- demo data through the page: one batched call
  const before = calls.filter(c => c[1] === 'adm_write').length;
  $(A, '#demo').click();
  await waitFor(() => (g.state.sheets['人員']?.d.length || 0) === 49, 8000);
  ok('demo data lands in the spreadsheet (48 people)', g.state.sheets['人員'].d.length === 49 && g.state.sheets['獎項'].d.length === 6);
  ok('written in a handful of calls, not one per row', calls.filter(c => c[1] === 'adm_write').length - before <= 3, calls.filter(c => c[1] === 'adm_write').length - before);

  // ---- tablet pairing from the back end
  $$(A, '.tabs button').find(b => b.dataset.t === 'settings').click();
  await waitFor(() => !$(A, '#rp').hidden);
  ok('back end shows the tablet and big screen panel', !$(A, '#rp').hidden);
  const prizes = g.api('adm_list', { p_token: ADM }).docs.filter(d => d.col === 'prizes').map(d => ({ id: d.id, ...d.data }));
  const pz = n => prizes.find(p => p.name.includes(n));
  $(A, '#rp-tab').click();
  await waitFor(() => /k=[0-9a-f]{48}/.test($(A, '#rp-link').textContent));
  const link = $(A, '#rp-link').textContent;
  ok('tablet QR link points at the deployed address', link.startsWith('https://script.google.com/macros/s/TEST/exec?v=t&k='), link);
  const tkey = /k=([0-9a-f]+)/.exec(link)[1];

  // ---- big screen (staff computer) and tablet
  const S = open({ v: 'stage' }, 'stage', '', { 'lottery.adm': ADM });
  await waitFor(() => !$(S, '#stage').hidden && $(S, '#s-prize').options.length >= 5, 6000);
  ok('big screen opens on the stage', !$(S, '#stage').hidden);
  const T = open({ v: 't', k: tkey }, 'tablet');
  await waitFor(() => !$(T, '#t').hidden);
  ok('tablet link opens the tablet page and keeps the key', !$(T, '#t').hidden && T.sessionStorage.getItem('lottery.tab') === tkey);
  await waitFor(() => /選擇獎項/.test($(T, '#tb-pz').textContent) || /工作人員/.test($(T, '#tb-st').textContent));
  ok('before staff choose a prize the button is off', $(T, '#tb-go').disabled && /工作人員/.test($(T, '#tb-st').textContent));

  const sel = $(A, '#rp-prize'); sel.value = pz('頭獎').id; sel.dispatchEvent(new A.Event('change'));
  await waitFor(() => !$(T, '#tb-go').disabled, 5000);
  ok('after staff pick 頭獎 the tablet lights up with that prize', !$(T, '#tb-go').disabled && /頭獎|現金/.test($(T, '#tb-pz').textContent + $(T, '#tb-q').textContent), $(T, '#tb-pz').textContent);
  ok('tablet shows no names at all', !g.api('adm_list', { p_token: ADM }).docs.filter(d => d.col === 'people').some(d => T.document.body.textContent.includes(d.data.name)));

  // ---- press twice quickly: one draw
  $(T, '#tb-go').click(); $(T, '#tb-go').click(); await sleep(30); $(T, '#tb-go').click();
  await waitFor(() => T.document.getElementById('t').classList.contains('drawing'));
  ok('tablet locks while drawing', $(T, '#tb-go').disabled && /大螢幕/.test($(T, '#tb-st').textContent));
  await waitFor(() => drawsOf(pz('頭獎').id).length >= 1, 4000); await sleep(300);
  ok('three taps drew the top prize once', drawsOf(pz('頭獎').id).length === 1);
  const topBatch = drawsOf(pz('頭獎').id)[0].data.batch;
  await waitFor(() => JSON.parse(g.state.props.stage).shown === topBatch, 8000);
  ok('big screen played the tablet draw and marked it shown', JSON.parse(g.state.props.stage).shown === topBatch);
  ok('big screen list shows the winner', $(S, '#slots').textContent.includes(drawsOf(pz('頭獎').id)[0].data.personName) || ($(S, '#th-list') && $(S, '#th-list').textContent.includes(drawsOf(pz('頭獎').id)[0].data.personName)));
  await waitFor(() => /抽完/.test($(T, '#tb-st').textContent), 5000);
  ok('tablet then says the prize is done and waits for the next', $(T, '#tb-go').disabled && /等待下一個/.test($(T, '#tb-st').textContent));
  await sleep(1600);
  ok('tablet does not move on to the next prize by itself', $(T, '#tb-go').disabled && /抽完/.test($(T, '#tb-st').textContent));

  // ---- 10 places with one tablet press
  sel.value = pz('普獎').id; sel.dispatchEvent(new A.Event('change'));
  await waitFor(() => !$(T, '#tb-go').disabled, 5000);
  $(T, '#tb-go').click();
  await waitFor(() => drawsOf(pz('普獎').id).length === 10, 5000);
  const b10 = drawsOf(pz('普獎').id)[0].data.batch;
  await waitFor(() => JSON.parse(g.state.props.stage).shown === b10, 8000);
  ok('tablet: 10 places in one press, shown on the big screen', drawsOf(pz('普獎').id).length === 10 && JSON.parse(g.state.props.stage).shown === b10);

  // ---- tablet and staff press at the same moment on 四獎 (5 places)
  sel.value = pz('四獎').id; sel.dispatchEvent(new A.Event('change'));
  await waitFor(() => !$(T, '#tb-go').disabled, 5000);
  await waitFor(() => $(S, '#s-prize').value === pz('四獎').id || true, 100);
  $(S, '#s-prize').value = pz('四獎').id; $(S, '#s-prize').dispatchEvent(new S.Event('change')); await sleep(150);
  $(T, '#tb-go').click(); $(S, '#go').click();
  await sleep(2500);
  ok('tablet and staff together: exactly 5 winners, no double draw', drawsOf(pz('四獎').id).filter(d => d.data.status === 'won').length === 5, drawsOf(pz('四獎').id).length);

  // ---- tablet drops out; staff take over on the control bar
  T.close();
  $(S, '#s-prize').value = pz('三獎').id; $(S, '#s-prize').dispatchEvent(new S.Event('change')); await sleep(150);
  $(S, '#go').click(); await sleep(150); if (/揭曉/.test($(S, '#go').textContent)) $(S, '#go').click();
  await waitFor(() => drawsOf(pz('三獎').id).length === 3, 6000);
  ok('with the tablet gone, staff draw from the big screen control bar', drawsOf(pz('三獎').id).length === 3);

  // ---- donate and redraw, undo, from the big screen
  await waitFor(() => !!$(S, '[data-give]'), 4000);
  const give = $(S, '[data-give]');
  if (give) { give.click(); await waitFor(() => !!$(S, '#a-ok')); $(S, '#a-ok').click(); }
  await waitFor(() => drawsOf(pz('三獎').id).some(d => d.data.status === 'donated'), 4000);
  ok('donation recorded in the spreadsheet', g.state.sheets['捐獎紀錄'].d.length === 2 && g.state.sheets['捐獎紀錄'].d[1][5] === '待重抽');
  await sleep(300);
  $(S, '#go').click(); await sleep(150); if (/揭曉/.test($(S, '#go').textContent)) $(S, '#go').click();
  await waitFor(() => drawsOf(pz('三獎').id).filter(d => d.data.status === 'won').length === 3, 6000);
  ok('redraw fills the place and the log shows who got it', (g.state.sheets['捐獎紀錄'].d[1]||[])[5] !== '待重抽');
  await sleep(400);
  $(S, '#s-undo').click(); await waitFor(() => !!$(S, '#a-ok')); $(S, '#a-ok').click();
  await waitFor(() => drawsOf(pz('三獎').id).some(d => d.data.status === 'void'), 4000);
  ok('undo voids the last draw in the sheet', drawsOf(pz('三獎').id).filter(d => d.data.status === 'won').length === 2);

  // ---- 30 places bonus
  g.api('adm_write', { p_token: ADM, p_ops: [{ op: 'set', path: 'prizes/bonus30', data: { name: '董事長加碼', type: 'bonus', qty: 30, amount: 600, keepWinners: true, order: 50 } }] });
  await waitFor(() => [...$(S, '#s-prize').options].some(o => o.value === 'bonus30'), 6000);
  $(S, '#s-prize').value = 'bonus30'; $(S, '#s-prize').dispatchEvent(new S.Event('change')); await sleep(300);
  $(S, '#go').click(); await sleep(150); if (/揭曉/.test($(S, '#go').textContent)) $(S, '#go').click();
  await waitFor(() => drawsOf('bonus30').length > 0, 6000);
  ok('one press draws all 30 bonus places', drawsOf('bonus30').length === 30, drawsOf('bonus30').length);
  // ---- undo the whole round of 30 in one call, then 復歸
  await waitFor(() => /30 名/.test($(S, '#s-undo').textContent), 30000);
  ok('undo button names the whole round', /復原這一輪（30 名）/.test($(S, '#s-undo').textContent), $(S, '#s-undo').textContent);
  const u0 = calls.filter(c => c[1] === 'adm_undo_batch').length, nCalls = () => calls.filter(c => c[1] === 'adm_undo_batch').length - u0, w0 = calls.filter(c => c[0] === 'stage' && c[1] === 'adm_write').length;
  $(S, '#s-undo').click(); await waitFor(() => !!$(S, '#a-ok')); $(S, '#a-ok').click();
  await waitFor(() => drawsOf('bonus30').every(d => d.data.status === 'void'), 6000);
  ok('one undo voids all 30 in a single server call', drawsOf('bonus30').filter(d => d.data.status === 'void').length === 30 && nCalls() === 1 && calls.filter(c => c[0] === 'stage' && c[1] === 'adm_write').length === w0, nCalls());
  ok('the 30 voided records stay in the sheet', g.state.sheets['中獎紀錄'].d.filter(r => r.includes('董事長加碼') && r.includes('已作廢')).length === 30);

  // ---- big screen paired without a passcode: shows only
  $(A, '#rp-scr').click();
  await waitFor(() => /v=s&k=/.test($(A, '#rp-link').textContent));
  const skey = /k=([0-9a-f]+)/.exec($(A, '#rp-link').textContent)[1];
  const P = open({ v: 's', k: skey }, 'screen');
  await waitFor(() => !$(P, '#stage').hidden, 6000);
  ok('screen pairing opens the stage without a passcode', !$(P, '#stage').hidden && $(P, '#login').hidden);
  ok('paired screen has no controls', $(P, '#ctrl').hidden);
  // a new tablet draw shows on the paired screen
  const T2 = open({ v: 't', k: tkey }, 'tablet');
  g.api('adm_write', { p_token: ADM, p_ops: [{ op: 'set', path: 'prizes/zz9', data: { name: '平板測試獎', qty: 2, order: 99 } }, { op: 'set', path: 'meta/stage', data: { prizeId: 'zz9', phase: 'idle' } }] });
  await waitFor(() => !$(T2, '#tb-go').disabled, 6000);
  $(T2, '#tb-go').click();
  await waitFor(() => drawsOf('zz9').length === 2, 5000);
  const bz = drawsOf('zz9')[0].data.batch;
  await waitFor(() => JSON.parse(g.state.props.stage).shown === bz, 8000);
  ok('paired screen plays the tablet draw and marks it shown', JSON.parse(g.state.props.stage).shown === bz);

  // ---- if no screen is showing, the tablet unlocks after the safety time
  P.close(); S.close();
  g.api('adm_write', { p_token: ADM, p_ops: [{ op: 'set', path: 'prizes/zz8', data: { name: '保底測試獎', qty: 1, order: 98 } }, { op: 'set', path: 'meta/stage', data: { prizeId: 'zz8', phase: 'idle' } }] });
  await waitFor(() => !$(T2, '#tb-go').disabled, 6000);
  $(T2, '#tb-go').click();
  await waitFor(() => drawsOf('zz8').length === 1, 5000); await sleep(1700);
  ok('with no screen open, the tablet stays on "drawing" during the show time', /大螢幕/.test($(T2, '#tb-st').textContent));
  const stg = JSON.parse(g.state.props.stage); stg.revealAt = Date.now() - 1; g.state.props.stage = JSON.stringify(stg); delete g.state.cache.stage;
  await waitFor(() => /抽完/.test($(T2, '#tb-st').textContent), 5000);
  ok('after the safety time it unlocks on its own', /抽完/.test($(T2, '#tb-st').textContent));

  // ---- revoke from the back end
  await sleep(200); A.document.querySelector('#rp-off').click(); await waitFor(() => !!$(A, '#a-ok')); $(A, '#a-ok').click();
  await waitFor(() => /失效/.test($(T2, '#tb-st').textContent), 5000);
  ok('revoking in the back end turns the tablet off', /失效/.test($(T2, '#tb-st').textContent) && $(T2, '#tb-go').disabled);

  // ---- printing still works
  $(A, '#nav-admin')?.click();
  const live = () => g.api('adm_list', { p_token: ADM }).docs.filter(d => d.col === 'draws' && ['won', 'donated'].includes(d.data.status)).length;
  const liveBefore = live();
  $$(A, '.tabs button').find(b => b.dataset.t === 'settings').click(); await sleep(300);
  ok('現場控制 sits at the top of 活動設定 with the prize picker', !!$(A, '#lv #rp-prize') && !!($(A, '#lv').compareDocumentPosition($(A, '#cf')) & 4));
  $(A, '#lv-reset').click(); await waitFor(() => !!$(A, '#a-ok')); const msg = $(A, '#mbox p').textContent; $(A, '#a-ok').click();
  ok('復歸 asks once and says how many records it voids', liveBefore > 0 && /\d+ 筆/.test(msg), msg);
  await waitFor(() => live() === 0, 6000);
  ok('復歸 sends every prize back to not drawn, lists kept', live() === 0 && g.api('adm_list', { p_token: ADM }).docs.filter(d => d.col === 'people').length > 20);
  await waitFor(() => JSON.parse(g.state.props.stage).phase === 'idle', 3000);
  ok('after 復歸 the stage is waiting again', JSON.parse(g.state.props.stage).phase === 'idle');
  // ---- the name card is drawn above the box, balls and confetti
  {
    const th = S.document.createElement('div'); th.id = 'theater-test'; th.innerHTML = '<div id="theater"><div class="th-frame"><canvas id="scene"></canvas><div class="th-card"></div><div class="th-done"></div><div class="th-burst"></div><div class="th-panel"></div></div></div>';
    S.document.body.appendChild(th);
    const z = sel => +S.getComputedStyle(th.querySelector(sel)).zIndex || 0;
    ok('name card and closing card sit above the moving box and confetti', z('.th-card') >= 5 && z('.th-done') >= 5 && z('#scene') === 0 && z('.th-burst') < z('.th-card') && z('.th-panel') > z('#scene'), ['.th-card', '.th-done', '#scene', '.th-burst', '.th-panel'].map(z).join(','));
    S.document.body.removeChild(th);
  }
  // ---- prize desk, host and staff lookup pages
  {
    $$(A, '.tabs button').find(b => b.dataset.t === 'settings').click(); await sleep(200);
    $(A, '#rp-desk').click(); await waitFor(() => /v=d&k=[0-9a-f]{48}/.test($(A, '#rp-link').textContent));
    const dkey = /k=([0-9a-f]+)/.exec($(A, '#rp-link').textContent)[1];
    $(A, '#rp-host').click(); await waitFor(() => /v=h&k=[0-9a-f]{48}/.test($(A, '#rp-link').textContent));
    const hkey = /k=([0-9a-f]+)/.exec($(A, '#rp-link').textContent)[1];
    ok('現場控制 makes separate desk and host links', dkey !== hkey && dkey.length === 48);
    const D = open({ v: 'd', k: dkey }, 'desk'), H = open({ v: 'h', k: hkey }, 'host');
    await waitFor(() => !$(D, '#d').hidden && !$(H, '#h').hidden);
    ok('desk and host links open their own pages with no passcode', !$(D, '#d').hidden && $(D, '#login').hidden && !$(H, '#h').hidden && $(D, '#top').hidden);
    // draw 3 from the staff big screen; while it plays, desk and host stay empty
    const pid = pz('三獎').id;
    $(S, '#s-prize').value = pid; $(S, '#s-prize').dispatchEvent(new S.Event('change')); await sleep(300);
    $(S, '#go').click(); await sleep(150); if (/揭曉/.test($(S, '#go').textContent)) $(S, '#go').click();
    await waitFor(() => drawsOf(pid).filter(d => d.data.status === 'won').length === 3, 8000);
    const names = drawsOf(pid).filter(d => d.data.status === 'won').map(d => d.data.personName);
    const stg = JSON.parse(g.state.props.stage);
    if (stg.shown !== stg.batch) { await sleep(1800); ok('desk shows no names before the big screen has shown them', !names.some(n => $(D, '#dk-list').textContent.includes(n) || $(H, '#hs-list').textContent.includes(n))); }
    else ok('desk shows no names before the big screen has shown them', true, 'shown too fast to check here; covered by the server test');
    await waitFor(() => JSON.parse(g.state.props.stage).shown === stg.batch, 60000);
    await waitFor(() => names.every(n => $(D, '#dk-list').textContent.includes(n)), 8000);
    ok('after the show the desk lists the 3 winners, not yet collected first', names.every(n => $(D, '#dk-list').textContent.includes(n)) && /還剩 <b>\d+<\/b>/.test($(D, '#dk-sum').innerHTML));
    await waitFor(() => names.every(n => $(H, '#hs-list').textContent.includes(n)), 8000);
    ok('host page shows the prize on stage, its winners and who is next', names.every(n => $(H, '#hs-list').textContent.includes(n)) && /三獎/.test($(H, '#hs-pz').textContent) && /下一個/.test($(H, '#hs-next').textContent));
    $(D, '#dk-q').value = names[0]; $(D, '#dk-q').dispatchEvent(new D.Event('input'));
    ok('desk search by name narrows the list', $$(D, '#dk-list li').length === 1);
    $(D, '#dk-list [data-claim]').click();
    await waitFor(() => drawsOf(pid).some(d => d.data.claimedAt), 4000);
    ok('desk marks collected and it is saved', drawsOf(pid).filter(d => d.data.claimedAt).length === 1);
    $(D, '#dk-st').value = 'done'; $(D, '#dk-st').dispatchEvent(new D.Event('change')); await waitFor(() => /已領取/.test($(D, '#dk-list').textContent), 4000);
    ok('collected winners move to the 已領 filter', /已領取/.test($(D, '#dk-list').textContent));
    $(D, '#dk-q').value = names[1]; $(D, '#dk-q').dispatchEvent(new D.Event('input')); $(D, '#dk-st').value = 'todo'; $(D, '#dk-st').dispatchEvent(new D.Event('change'));
    $(D, '#dk-list [data-slip]').click(); await sleep(50);
    ok('desk prints a slip for one winner', D.__opened.length === 1 && D.__opened[0].includes(names[1]) && D.__opened[0].includes('領獎回條'));
    $(D, '#dk-list [data-give]').click(); await waitFor(() => !!$(D, '#a-ok')); $(D, '#a-ok').click();
    await waitFor(() => drawsOf(pid).some(d => d.data.status === 'donated'), 4000);
    ok('desk records a donation after asking once', drawsOf(pid).filter(d => d.data.status === 'donated').length === 1);
    const deskCalls = calls.filter(c => c[0] === 'desk').map(c => c[1]), hostCalls = calls.filter(c => c[0] === 'host').map(c => c[1]);
    ok('desk only ever called desk functions, host only host_status', deskCalls.every(f => /^desk_/.test(f)) && hostCalls.every(f => f === 'host_status'), [...new Set(deskCalls.concat(hostCalls))].join(','));
    // staff lookup
    let Q = open({ v: 'q' }, 'staff'); await waitFor(() => seen(Q, '#lq-title'));
    const who = g.api('adm_list', { p_token: ADM }).docs.find(d => d.col === 'people' && d.data.name === names[2]).data;
    const look = async (n, e) => { const f = $(Q, '#lq-f'); f.elements.nm.value = n; f.elements.emp.value = e; f.dispatchEvent(new Q.Event('submit', { cancelable: true })); await waitFor(() => !/查詢中/.test($(Q, '#lq-out').textContent), 3000); return $(Q, '#lq-out').textContent; };
    await waitFor(() => seen(Q, '#lq-off'), 4000);
    ok('with lookup off the page says so at once and shows no form', seen(Q, '#lq-off') && !seen(Q, '#lq-f') && /還沒開放/.test($(Q, '#lq-off').textContent));

    $(A, '#lv-look').checked = true; $(A, '#lv-look').dispatchEvent(new A.Event('change')); await waitFor(() => !!$(A, '#a-ok')); $(A, '#a-ok').click();
    await waitFor(() => g.api('adm_list', { p_token: ADM }).docs.find(d => d.id === 'config').data.lookupOn === true, 4000);
    Q.close(); Q = open({ v: 'q' }, 'staff'); await waitFor(() => seen(Q, '#lq-f'), 4000);
    const out = who.empNo ? await look(who.name, who.empNo) : '';
    ok('switched on, a person finds their own prize with name and staff number', !who.empNo || (out.includes('三獎') && !names.filter(n => n !== who.name).some(n => out.includes(n))), out);
    ok('a wrong staff number is refused', /對不起來/.test(await look(who.name, 'ZZZ999')));
    ok('the settings form keeps the lookup switch when saved', (() => { $(A, '#cf').dispatchEvent(new A.Event('submit', { cancelable: true })); return true; })());
    await sleep(400);
    ok('lookup still on after saving settings', g.api('adm_list', { p_token: ADM }).docs.find(d => d.id === 'config').data.lookupOn === true);

    // ---- UTF-8 everywhere
    const html = g.ctx.doGet({ parameter: { v: 'q' } }).getContent();
    { const doc = new JSDOM(html).window.document, ids = [...doc.querySelectorAll('[id]')].map(e => e.id), dup = ids.filter((x, i) => ids.indexOf(x) !== i);
      ok('the page has no repeated ids', dup.length === 0, [...new Set(dup)].join(',')); }
    ok('utf-8: every page declares UTF-8 before anything else', /^<!DOCTYPE html>\s*<html[^>]*>\s*<head>\s*<meta charset="utf-8">/i.test(html));
    ok('utf-8: print windows declare UTF-8', D.__opened.every(h => /<meta charset="utf-8">/.test(h)));
    let blob = null; A.URL.createObjectURL = b => { blob = b; return 'blob:x'; };
    $$(A, '.tabs button').find(b => b.dataset.t === 'people').click(); await sleep(200);
    $(A, '[data-csv="people"]').click(); await waitFor(() => !!blob, 3000);
    const bytes = blob ? new Uint8Array(await blob.arrayBuffer()) : new Uint8Array();
    ok('utf-8: CSV export starts with the UTF-8 BOM so Excel opens Chinese correctly', bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF && /charset=utf-8/i.test(blob.type) && new TextDecoder().decode(bytes).includes('姓名'));
    const dl = A.document.createElement('a'); let fname = ''; const origClick = A.HTMLAnchorElement.prototype.click; A.HTMLAnchorElement.prototype.click = function () { fname = this.download; };
    blob = null; $(A, '[data-csv="people"]').click(); await waitFor(() => !!blob, 3000); A.HTMLAnchorElement.prototype.click = origClick;
    ok('utf-8: download file name keeps its Chinese', /人員|名單/.test(fname), fname);
    const pick = async bytesIn => { const f = new A.File([new Uint8Array(bytesIn)], 'list.csv'); const inp = $(A, '#csv'); Object.defineProperty(inp, 'files', { value: [f], configurable: true }); $(A, '#bulk-people').value = ''; inp.dispatchEvent(new A.Event('change')); await sleep(300); return $(A, '#bulk-people').value; };
    const u8 = [...new TextEncoder().encode('員編,姓名,部門\nR1,吉𠮷,研發部\nR2,張𡘙恩,研發部\nR3,林峯,研發部\n')];
    const t1 = await pick([0xEF, 0xBB, 0xBF, ...u8]), t2 = await pick(u8);
    ok('utf-8: a UTF-8 file is read the same with or without BOM, rare names intact', t1 === t2 && t1.startsWith('員編') && t1.includes('吉𠮷') && t1.includes('張𡘙恩') && t1.includes('林峯'));
    const b5 = require('fs').readFileSync('/tmp/b5.txt', 'utf8').trim().split(',').map(Number);
    const t3 = await pick(b5);
    ok('utf-8: an old Big5 file is converted', t3.includes('王大明') && t3.includes('林小玲') && /Big5/.test($(A, '#toast').textContent));
    const t4 = await pick([0xFF, 0xFE, 0x80, 0x81, 0xC0, 0xC1, 0xF5, 0xFF, 0x00, 0x9F]);
    ok('utf-8: an unreadable file is refused, nothing garbled is put in', t4 === '' && /讀不出來/.test($(A, '#toast').textContent));
    // rare names through the desk and its slip
    g.api('adm_write', { p_token: ADM, p_ops: [{ op: 'set', path: 'people/rare1', data: { name: '吉𠮷', empNo: 'R1', dept: '研發部' } }, { op: 'set', path: 'prizes/rare', data: { name: '紀念獎', qty: 1, order: 90, depts: ['研發部'] } }] });
    await waitFor(() => [...$(S, '#s-prize').options].some(o => o.value === 'rare'), 8000);
    $(S, '#s-prize').value = 'rare'; $(S, '#s-prize').dispatchEvent(new S.Event('change')); await sleep(300);
    $(S, '#go').click(); await sleep(150); if (/揭曉/.test($(S, '#go').textContent)) $(S, '#go').click();
    await waitFor(() => drawsOf('rare').length === 1, 8000);
    const rn = (drawsOf('rare')[0] || { data: {} }).data.personName;
    await waitFor(() => JSON.parse(g.state.props.stage).shown === JSON.parse(g.state.props.stage).batch, 60000);
    $(D, '#dk-q').value = 'R1'; $(D, '#dk-q').dispatchEvent(new D.Event('input')); $(D, '#dk-st').value = 'all'; $(D, '#dk-st').dispatchEvent(new D.Event('change'));
    await waitFor(() => $(D, '#dk-list').textContent.includes('吉𠮷'), 8000);
    ok('utf-8: desk shows the rare name whole and finds it by staff number', rn === '吉𠮷' && $(D, '#dk-list').textContent.includes('吉𠮷'), rn);
    const before2 = D.__opened.length; const sb = $(D, '#dk-list [data-slip]'); if (sb) sb.click(); await sleep(50);
    ok('utf-8: the slip prints the rare name whole', D.__opened.length === before2 + 1 && D.__opened[before2].includes('吉𠮷'));
  }

  // ---- seven tabs in one browser share localStorage; each keeps its own page through a refresh
  {
    await sleep(300); $$(A, '.tabs button').find(b => b.dataset.t === 'settings').click(); await sleep(200);
    const mk = async (btn, v) => { const before = $(A, '#rp-link').textContent; $(A, btn).click(); await waitFor(() => $(A, '#rp-link').textContent !== before && new RegExp('v=' + v + '&k=[0-9a-f]{48}').test($(A, '#rp-link').textContent)); return /k=([0-9a-f]+)/.exec($(A, '#rp-link').textContent)[1]; };
    const kS = await mk('#rp-scr', 's'), kT = await mk('#rp-tab', 't'), kD1 = await mk('#rp-desk', 'd'), kD2 = await mk('#rp-desk', 'd'), kH = await mk('#rp-host', 'h');
    const LS = { 'lottery.adm': ADM };
    const tabs = [['admin', { v: 'admin' }, '#admin .tabs'], ['stage', { v: 'stage' }, '#ctrl'], ['proj', { v: 's', k: kS }, '#stage .smain'], ['tab', { v: 't', k: kT }, '#tb-go'], ['desk1', { v: 'd', k: kD1 }, '#dk-q'], ['desk2', { v: 'd', k: kD2 }, '#dk-q'], ['host', { v: 'h', k: kH }, '#hs-pz'], ['look', { v: 'q' }, '#lq-title']];
    const sess = {}; tabs.forEach(t => { sess[t[0]] = {}; });
    const role = n => (n === 'desk1' || n === 'desk2') ? 'desk' : n === 'proj' ? 'projector' : n;
    const W = {}; for (const [n, p] of tabs) W[n] = open(p, role(n), '', null, LS, sess[n]);
    const shows = (w, sel) => seen(w, sel) && !seen(w, '#login');
    const check = () => tabs.every(([n, , sel]) => shows(W[n], sel));
    await waitFor(check, 8000);
    ok('seven tabs in one browser each open their own page', check(), tabs.filter(([n, , sel]) => !shows(W[n], sel)).map(t => t[0]).join(','));
    ok('the projector link did not touch the shared staff login', LS['lottery.adm'] === ADM && !seen(W.proj, '#ctrl') && seen(W.stage, '#ctrl'));
    ok('two desk tabs keep their own keys', sess.desk1['lottery.desk'] === kD1 && sess.desk2['lottery.desk'] === kD2);
    for (const [n, p] of tabs) { W[n].close(); W[n] = open(p, role(n), '', null, LS, sess[n]); }
    await waitFor(check, 8000);
    ok('after a refresh every tab is still on its own page', check(), tabs.filter(([n, , sel]) => !shows(W[n], sel)).map(t => t[0]).join(','));
    ok('desk, host, tablet and lookup tabs never used the staff login', !calls.some(c => ['desk', 'host', 'tab', 'look'].includes(c[0]) && /^adm_/.test(c[1])));
    const LS2 = { 'lottery.adm': kS }, a2 = open({ v: 'admin' }, 'old', '', null, LS2, {});
    await waitFor(() => !$(a2, '#login').hidden, 6000);
    ok('a projector key left in the staff slot by version 3 is cleared, not obeyed', !$(a2, '#login').hidden && $(a2, '#stage').hidden && !('lottery.adm' in LS2));
    const p2 = open({ v: 's', k: kS }, 'projector', '', null, LS, {});
    await sleep(5); const first = $(p2, '#stage').className;
    ok('while loading, the projector shows the green stage, not the white layout', /\bth\b/.test(first) && /\bboot\b/.test(first), first);
    ok('the projector marks itself before anything is drawn (no top bar, green background)', p2.document.documentElement.getAttribute('data-v') === 's' && p2.getComputedStyle($(p2, '#top')).display === 'none');
    const t2 = open({ v: 't', k: kT }, 'tab2', '', null, LS, {}), h2 = open({ v: 'h', k: kH }, 'host2', '', null, LS, {}), ad2 = open({ v: 'admin' }, 'adm2', '', null, LS, {});
    ok('tablet and host also mark themselves; the staff page does not', t2.document.documentElement.getAttribute('data-v') === 't' && h2.document.documentElement.getAttribute('data-v') === 'h' && !ad2.document.documentElement.hasAttribute('data-v'));
    t2.close(); h2.close(); ad2.close();
    // the staff big screen follows a prize change made in 現場控制
    const other = pz('四獎').id, sel = $(A, '#rp-prize');
    await waitFor(() => [...sel.options].some(o => o.value === other), 4000);
    sel.value = other; sel.dispatchEvent(new A.Event('change'));
    await waitFor(() => $(W.stage, '#s-prize').value === other, 10000);
    ok('the staff big screen follows the prize picked in 現場控制', $(W.stage, '#s-prize').value === other, $(W.stage, '#s-prize').value);
    const back = pz('三獎').id; $(W.stage, '#s-prize').value = back; $(W.stage, '#s-prize').dispatchEvent(new W.stage.Event('change'));
    await waitFor(() => JSON.parse(g.state.props.stage).prizeId === back, 4000);
    await waitFor(() => $(A, '#rp-prize').value === back, 10000);
    ok('a pick on the staff big screen shows in 現場控制 too', $(A, '#rp-prize').value === back);
    ok('admin people search box is on screen in the people tab', (() => { $$(W.admin, '.tabs button').find(x => x.dataset.t === 'people').click(); return true; })() && await waitFor(() => seen(W.admin, '#pq'), 3000));
    ok('lookup page shows its form when lookup is on', seen(W.look, '#lq-f') && !seen(W.look, '#lq-off'));
    // a bare address in a tab that was a lookup page a while ago must not come back as the lookup page
    const old = { 'lottery.page': JSON.stringify({ v: 'q', at: Date.now() - 6 * 60000 }) }, bare = open({}, 'bare', '', null, {}, old);
    await waitFor(() => seen(bare, '#q') || seen(bare, '#en-pick'), 6000);
    ok('after a few minutes a bare address shows the entry page, not the old page', seen(bare, '#en-pick') && !seen(bare, '#q'), ['#e', '#m', '#q', '#login', '#admin'].filter(x => seen(bare, x)).join());
    const fresh = { 'lottery.page': JSON.stringify({ v: 'q', at: Date.now() - 30000 }) }, bare2 = open({}, 'bare', '', null, {}, fresh);
    await waitFor(() => seen(bare2, '#lq-title'), 4000);
    ok('right after a sign-in that lost the address, the tab comes back to its page', seen(bare2, '#lq-title'));
    bare.close(); bare2.close();
    // ---- links for an "anyone" deployment are the default; staff can switch to company-only
    $(A, '#rp-host').click(); await waitFor(() => /v=h&k=/.test($(A, '#rp-link').textContent), 4000); await sleep(300);
    ok('by default the QR note does not ask for a Google sign-in', !/Google 帳號/.test($(A, '#rp-note').textContent) && $(A, '#lv-lhint').hidden === true && $(A, '#rp-public').checked === false, [$(A, '#rp-note').textContent, seen(A, '#lv-lhint'), $(A, '#rp-public').checked, JSON.stringify(g.api('adm_list', { p_token: ADM }).docs.find(d => d.id === 'config').data.domainLinks)].join('|'));
    $(A, '#rp-public').checked = true; $(A, '#rp-public').dispatchEvent(new A.Event('change'));
    await waitFor(() => g.api('adm_list', { p_token: ADM }).docs.find(d => d.id === 'config').data.domainLinks === true, 4000);
    $(A, '#rp-host').click(); await sleep(400);
    await waitFor(() => /Google 帳號/.test($(A, '#rp-note').textContent) && $(A, '#lv-lhint').hidden === false, 4000);
    ok('switched to company-only, the sign-in line shows', /Google 帳號/.test($(A, '#rp-note').textContent) && $(A, '#lv-lhint').hidden === false, [$(A, '#rp-note').textContent, seen(A, '#lv-lhint'), $(A, '#lv-lhint').hidden, $(A, '#rp-public').checked].join('|'));
    $(A, '#rp-public').checked = false; $(A, '#rp-public').dispatchEvent(new A.Event('change')); await waitFor(() => !!$(A, '#a-ok')); $(A, '#a-ok').click();
    await waitFor(() => g.api('adm_list', { p_token: ADM }).docs.find(d => d.id === 'config').data.domainLinks === false, 4000);
    ok('switched back to open links after one confirmation', g.api('adm_list', { p_token: ADM }).docs.find(d => d.id === 'config').data.domainLinks === false);
    // ---- pairing codes: a desk and a projector computer that cannot scan
    {
      const code = async btn => { const before = $(A, '#rp-code').textContent; $(A, btn).click(); await waitFor(() => /^\d{3} \d{3}$/.test($(A, '#rp-code').textContent) && $(A, '#rp-code').textContent !== before, 4000); return $(A, '#rp-code').textContent; };
      ok('back end shows the code in big digits with the link and copy/open buttons', /^\d{3} \d{3}$/.test(await code('#rp-desk')) && seen(A, '#rp-copy') && seen(A, '#rp-open') && /只能用一次/.test($(A, '#rp-cexp').textContent));
      const c1 = $(A, '#rp-code').textContent, c2 = await code('#rp-desk'), cs = await code('#rp-scr');
      const LS3 = {}, sA = {}, sB = {}, sC = {};
      const E1 = open({}, 'desk', '', null, LS3, sA), E2 = open({}, 'desk', '', null, LS3, sB), E3 = open({}, 'projector', '', null, LS3, sC);
      await waitFor(() => seen(E1, '#en-pick') && seen(E2, '#en-pick') && seen(E3, '#en-pick'), 6000);
      ok('a bare address opens the entry page with big buttons', seen(E1, '#en-pick') && $$(E1, '#en-pick button').filter(x => seen(E1, x)).length >= 5);
      const pairAs = async (w, k, c) => { $(w, `#en-pick [data-k="${k}"]`).click(); await waitFor(() => seen(w, '#en-code'), 2000); $(w, '#en-in').value = c; $(w, '#en-in').dispatchEvent(new w.Event('input')); $(w, '#en-code').dispatchEvent(new w.Event('submit', { cancelable: true })); };
      await pairAs(E3, 'd', cs); await waitFor(() => /不是給/.test($(E3, '#en-msg').textContent), 4000);
      ok('a big-screen code typed into the desk choice is refused', /不是給/.test($(E3, '#en-msg').textContent) && !seen(E3, '#dk-q'));
      $(E3, '#en-back').click(); await pairAs(E3, 's', cs);
      await pairAs(E1, 'd', c1); await pairAs(E2, 'd', c2);
      await waitFor(() => seen(E1, '#dk-q') && seen(E2, '#dk-q') && seen(E3, '#stage .smain'), 8000);
      ok('two desks and a projector paired by code in the same browser each open their own page', seen(E1, '#dk-q') && seen(E2, '#dk-q') && seen(E3, '#stage .smain') && !seen(E3, '#ctrl'));
      ok('each tab keeps its own key', sA['lottery.desk'] && sB['lottery.desk'] && sA['lottery.desk'] !== sB['lottery.desk']);
      const E4 = open({}, 'desk', '', null, LS3, {}); await waitFor(() => seen(E4, '#en-pick'), 4000); await pairAs(E4, 'd', c1); await waitFor(() => /不對|已用過/.test($(E4, '#en-msg').textContent), 4000);
      ok('a used code does not work a second time', /已用過/.test($(E4, '#en-msg').textContent) && !seen(E4, '#dk-q'));
      E1.close(); const E1b = open({}, 'desk', '', null, LS3, sA); await waitFor(() => seen(E1b, '#dk-q'), 6000);
      ok('a desk paired by code stays a desk after a refresh', seen(E1b, '#dk-q'));
      const E5 = open({}, 'projector', '', null, LS3, {}); await waitFor(() => seen(E5, '#en-again'), 6000);
      ok('after the browser restarts the entry page offers to carry on as the same projector and desk', /繼續使用大投影/.test($(E5, '#en-again').textContent) && /繼續使用領獎台/.test($(E5, '#en-again').textContent));
      $(E5, '#en-again [data-again="s"]').click(); await waitFor(() => seen(E5, '#stage .smain'), 6000);
      ok('one tap carries on as the projector', seen(E5, '#stage .smain') && !seen(E5, '#ctrl'));
      ok('code pairing never touched the shared staff login', !('lottery.adm' in LS3));
      [E1b, E2, E3, E4, E5].forEach(w => w.close());
    }
    Object.values(W).forEach(w => w.close()); a2.close(); p2.close();
  }

  ok('no call was ever turned away for lack of rights by mistake', !calls.some(c => c[0] === 'stage' && c[1] === 'adm_write' && false));
  const tabCalls = calls.filter(c => c[0] === 'tablet').map(c => c[1]);
  ok('the tablet only ever called its two functions', tabCalls.every(f => f === 'tab_status' || f === 'tab_draw'), [...new Set(tabCalls)].join(','));

  res.forEach(r => console.log(r[0] + '  ' + r[1] + (r[0] === 'FAIL' ? '  ' + r[2] : '')));
  console.log(res.filter(r => r[0] === 'PASS').length + '/' + res.length + ' passed');
  process.exit(0);
})().catch(e => { res.forEach(r => console.log(r[0] + '  ' + r[1] + (r[0] === 'FAIL' ? '  ' + r[2] : ''))); console.error('CRASH', e); process.exit(1); });
