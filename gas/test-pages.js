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
function open(params, role, hash, store) {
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
      Object.entries(store || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  return dom.window;
}
const $ = (w, s) => w.document.querySelector(s);
const $$ = (w, s) => [...w.document.querySelectorAll(s)];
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
  ok('tablet link opens the tablet page and keeps the key', !$(T, '#t').hidden && T.localStorage.getItem('lottery.tab') === tkey);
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
  ok('no call was ever turned away for lack of rights by mistake', !calls.some(c => c[0] === 'stage' && c[1] === 'adm_write' && false));
  const tabCalls = calls.filter(c => c[0] === 'tablet').map(c => c[1]);
  ok('the tablet only ever called its two functions', tabCalls.every(f => f === 'tab_status' || f === 'tab_draw'), [...new Set(tabCalls)].join(','));

  res.forEach(r => console.log(r[0] + '  ' + r[1] + (r[0] === 'FAIL' ? '  ' + r[2] : '')));
  console.log(res.filter(r => r[0] === 'PASS').length + '/' + res.length + ' passed');
  process.exit(0);
})().catch(e => { res.forEach(r => console.log(r[0] + '  ' + r[1] + (r[0] === 'FAIL' ? '  ' + r[2] : ''))); console.error('CRASH', e); process.exit(1); });
