// Server checks for Code.gs on the Apps Script stand-in. Run: node test-server.js
const { loadGas } = require('./load.js');
const res = []; const ok = (n, c, x) => res.push([c ? 'PASS' : 'FAIL', n, x ?? '']);
const g = loadGas();
const A = (fn, a) => g.api(fn, a);

// before setup: no way in, and the page cannot set the passcode
ok('passcode can only be set from the spreadsheet menu', A('adm_setup', { p_code: 'stranger1' }).err === 'menu' && A('adm_status').configured === false);
ok('menu functions refuse to run from the web page', (() => { try { g.ctx.menuSetCode(); return false; } catch (e) { return /getUi/.test(e.message); } })());
g.setup('staff-pass-9');
ok('stored as a salted hash, not the passcode', !JSON.stringify(g.state.props).includes('staff-pass-9') && /^[0-9a-f]+\$[0-9a-f]{64}$/.test(g.state.props.admin_hash));
ok('wrong passcode refused', A('adm_login', { p_code: 'nope-nope' }).err === 'wrong');
const T = A('adm_login', { p_code: 'staff-pass-9' }).token;
ok('right passcode gives a session', !!T && A('adm_list', { p_token: T }).role === 'admin');

// demo data written the way the page does it
const ops = [];
const sur = '陳林黃張李王吳劉蔡楊許鄭謝郭洪曾邱廖賴周'.split(''), giv = ['冠廷', '淑芬', '家豪', '雅婷', '志明', '怡君', '俊傑', '佳穎', '建宏', '美玲', '宗翰', '詩涵', '承恩', '欣怡', '柏翰', '宜蓁', '彥廷', '思妤', '冠宇', '筱涵'];
for (let i = 0; i < 48; i++) ops.push({ op: 'set', path: 'people/p' + i, data: { empNo: 'T' + String(i + 1).padStart(3, '0'), name: sur[i % 20] + giv[(i * 7 + Math.floor(i / 20)) % 20], dept: ['資訊部', '人資部', '新社園區', '尖石園區'][i % 4], table: String(1 + i % 8), eligible: true, checkedIn: false } });
[['z1', '普獎', 10, 1000, 1], ['z2', '四獎', 5, 3000, 2], ['z3', '三獎', 3, 10000, 3], ['z4', '頭獎', 1, 50000, 4], ['z5', '加碼', 30, 600, 5]].forEach(([id, name, qty, amount, order]) => ops.push({ op: 'set', path: 'prizes/' + id, data: { name, qty, amount, order, type: id === 'z5' ? 'bonus' : 'normal', keepWinners: id === 'z5' } }));
ops.push({ op: 'set', path: 'meta/config', data: { title: '測試春酒', mode: 'name', motion: 'showy' } });
ok('one batched write for 54 rows', A('adm_write', { p_token: T, p_ops: ops }).ok && g.stats.locks >= 1);
const peopleSheet = g.state.sheets['人員'].d;
ok('people land in the 人員 sheet with Chinese headers', peopleSheet.length === 49 && peopleSheet[0].includes('可抽') && peopleSheet[1].includes('是'));
ok('settings land in the 設定 sheet', g.state.sheets['設定'].d.some(r => r[0] === '活動名稱' && r[1] === '測試春酒'));

// draws
const r1 = A('adm_draw', { p_token: T, p_prize: 'z4', p_n: 1, p_req: 'req-top-0001' });
ok('top prize: 1 winner saved before anything is shown', r1.ok && r1.n === 1 && g.state.sheets['中獎紀錄'].d.length === 2);
ok('stage says revealed with a show window', (() => { const s = JSON.parse(g.state.props.stage); return s.phase === 'revealed' && s.batch === r1.batch && s.revealAt > s.at + 9000 && !s.shown; })());
const again = A('adm_draw', { p_token: T, p_prize: 'z4', p_n: 1, p_req: 'req-top-0001' });
ok('same request again returns the same winner, no new draw', again.ok && again.repeat && again.batch === r1.batch && g.state.sheets['中獎紀錄'].d.length === 2);
ok('another press on a used-up prize is refused', A('adm_draw', { p_token: T, p_prize: 'z4', p_n: 1, p_req: 'req-top-0002' }).err === 'done');
const r10 = A('adm_draw', { p_token: T, p_prize: 'z1', p_n: 10, p_req: 'req-ten-0001' });
const names10 = r10.docs.map(d => d.personId);
ok('10 places in one press, all different, top winner excluded', r10.n === 10 && new Set(names10).size === 10 && !names10.includes(r1.docs[0].personId));
const r30 = A('adm_draw', { p_token: T, p_prize: 'z5', p_n: 30, p_req: 'req-30-00001' });
ok('bonus 30 places (keeps earlier winners in the pool)', r30.n === 30 && new Set(r30.docs.map(d => d.personId)).size === 30);

// two devices pressing at the same moment: the second waits for the first and finds the prize used up
const a1 = A('adm_draw', { p_token: T, p_prize: 'z2', p_n: 5, p_req: 'dev-a-000001' });
const b1 = A('adm_draw', { p_token: T, p_prize: 'z2', p_n: 5, p_req: 'dev-b-000001' });
ok('two devices at once: one draws, the other is told it is done', a1.ok && a1.n === 5 && b1.err === 'done');
g.holdLock(true);
ok('while another draw holds the lock, a press answers busy (page retries with the same number)', A('adm_draw', { p_token: T, p_prize: 'z3', p_n: 3, p_req: 'busy-000001' }).err === 'busy');
g.holdLock(false);
const rb = A('adm_draw', { p_token: T, p_prize: 'z3', p_n: 3, p_req: 'busy-000001' });
ok('the retry with the same number then draws once', rb.ok && rb.n === 3);
ok('and a further resend does not draw again', A('adm_draw', { p_token: T, p_prize: 'z3', p_n: 3, p_req: 'busy-000001' }).repeat === true && JSON.parse(JSON.stringify(g.state.sheets['中獎紀錄'].d)).filter(r => r[11] === '中獎' && r[4] === '三獎').length === 3);

// donate and redraw, undo
const list = A('adm_list', { p_token: T });
const dz = list.docs.filter(d => d.col === 'draws' && d.data.prizeId === 'z3')[0];
A('adm_write', { p_token: T, p_ops: [{ op: 'update', path: 'draws/' + dz.id, data: { status: 'donated', donatedAt: Date.now() } }] });
ok('donation shows in 捐獎紀錄 as waiting', g.state.sheets['捐獎紀錄'].d.some(r => r[2] === dz.data.personName && r[5] === '待重抽'));
const rr = A('adm_draw', { p_token: T, p_prize: 'z3', p_n: 1, p_req: 'redraw-00001' });
ok('redraw fills the given-back place and excludes the donor', rr.ok && rr.n === 1 && rr.docs[0].personId !== dz.data.personId && g.state.sheets['捐獎紀錄'].d.some(r => r[2] === dz.data.personName && r[5] === rr.docs[0].personName));
A('adm_write', { p_token: T, p_ops: rr.docs.map(d => ({ op: 'update', path: 'draws/' + d.id, data: { status: 'void', voidAt: Date.now() } })) });
ok('undo marks the redraw void and frees the place', A('adm_list', { p_token: T }).docs.filter(d => d.col === 'draws' && d.data.prizeId === 'z3' && d.data.status === 'won').length === 2);

// number mode
A('adm_write', { p_token: T, p_ops: [{ op: 'update', path: 'meta/config', data: { mode: 'number', numMax: 133 } }, { op: 'set', path: 'prizes/n1', data: { name: '號碼獎', qty: 5, order: 9 } }] });
const rn = A('adm_draw', { p_token: T, p_prize: 'n1', p_n: 5, p_req: 'num-0000001' });
ok('number mode draws 5 different numbers between 1 and 133', rn.n === 5 && rn.docs.every(d => d.num >= 1 && d.num <= 133 && d.personName === d.num + ' 號') && new Set(rn.docs.map(d => d.num)).size === 5);
A('adm_write', { p_token: T, p_ops: [{ op: 'update', path: 'meta/config', data: { mode: 'name' } }] });

// pairing
const tp = A('adm_pair_new', { p_token: T, p_hours: 6, p_kind: 'tablet', p_label: '平板' });
const sp = A('adm_pair_new', { p_token: T, p_hours: 6, p_kind: 'screen', p_label: '大螢幕' });
ok('pair tokens are stored hashed', !JSON.stringify(g.state.props).includes(tp.token) && !JSON.stringify(g.state.props).includes(sp.token));
A('adm_write', { p_token: T, p_ops: [{ op: 'set', path: 'meta/stage', data: { prizeId: 'z1', phase: 'idle' } }] });
const ts = A('tab_status', { p_pair: tp.token });
ok('tablet sees the prize on stage and its counts, no names', ts.ok && ts.prize.id === 'z1' && !JSON.stringify(ts).match(/[\u4e00-\u9fff]{2,3}(?=")/g)?.some(n => list.docs.some(d => d.col === 'people' && d.data.name === n)));
ok('tablet cannot read the roster', A('adm_list', { p_token: tp.token }).err === 'auth' && A('adm_write', { p_token: tp.token, p_ops: [] }).err === 'auth');
ok('tablet cannot draw a prize that is not on stage', A('tab_draw', { p_pair: tp.token, p_prize: 'z2', p_req: 'tab-0000001' }).err === 'moved');
ok('tablet on a used-up prize is told it is done', A('tab_draw', { p_pair: tp.token, p_prize: 'z1', p_req: 'tab-0000002' }).err === 'done');
A('adm_write', { p_token: T, p_ops: [{ op: 'set', path: 'prizes/z6', data: { name: '平板獎', qty: 4, order: 6 } }, { op: 'set', path: 'meta/stage', data: { prizeId: 'z6', phase: 'idle' } }] });
const td = A('tab_draw', { p_pair: tp.token, p_prize: 'z6', p_req: 'tab-0000003' });
ok('tablet draws all 4 places with one press and gets no names back', td.ok && td.n === 4 && !td.docs && !JSON.stringify(td).includes('personName'));
ok('tablet resend with the same number does not draw again', A('tab_draw', { p_pair: tp.token, p_prize: 'z6', p_req: 'tab-0000003' }).ok && A('adm_list', { p_token: T }).docs.filter(d => d.col === 'draws' && d.data.prizeId === 'z6').length === 4);
const ts2 = A('tab_status', { p_pair: tp.token });
ok('tablet stays locked while the big screen shows it', ts2.phase === 'revealed' && ts2.shown === null && ts2.revealAt > Date.now());
ok('big screen (screen pairing) can read and mark shown, but not write or draw', A('adm_list', { p_token: sp.token }).role === 'screen' && A('adm_write', { p_token: sp.token, p_ops: [] }).err === 'auth' && A('adm_draw', { p_token: sp.token, p_prize: 'z1', p_n: 1, p_req: 'scr-0000001' }).err === 'auth');
A('stage_shown', { p_token: sp.token, p_batch: td.batch });
ok('after the screen finishes, the tablet unlocks', A('tab_status', { p_pair: tp.token }).shown === td.batch);

// revoke and expiry
A('adm_pair_revoke', { p_token: T, p_id: tp.id });
ok('revoked tablet is refused at once', A('tab_status', { p_pair: tp.token }).err === 'pair' && A('tab_draw', { p_pair: tp.token, p_prize: 'z6', p_req: 'tab-0000004' }).err === 'pair');
const ep = A('adm_pair_new', { p_token: T, p_hours: 1, p_kind: 'tablet' });
const k = Object.keys(g.state.props).find(x => x.startsWith('P_') && JSON.parse(g.state.props[x]).id === ep.id);
const rec = JSON.parse(g.state.props[k]); rec.exp = Date.now() - 1000; g.state.props[k] = JSON.stringify(rec); delete g.state.cache['PC_' + k];
ok('expired tablet is refused', A('tab_status', { p_pair: ep.token }).err === 'pair');
A('adm_pair_revoke', { p_token: T, p_id: null });
ok('revoke all also stops the big screen', A('adm_list', { p_token: sp.token }).err === 'auth');

// hand edits in the sheet
const ps = g.state.sheets['人員'].d; const hdr = ps[0]; ps.push(hdr.map(h => h === '姓名' ? '新同事' : h === '部門' ? '資訊部' : ''));
g.ctx.onEdit();
const l2 = A('adm_list', { p_token: T });
const nw = l2.docs.find(d => d.col === 'people' && d.data.name === '新同事');
ok('a name pasted straight into the sheet gets an ID and joins the draw', !!nw && nw.data.eligible === true && ps[ps.length - 1][0] === nw.id);
ps[ps.length - 1][hdr.indexOf('可抽')] = '否'; g.ctx.onEdit();
ok('typing 否 in 可抽 takes them out of the draw', A('adm_list', { p_token: T }).docs.find(d => d.id === nw.id).data.eligible === false);
const v1 = A('adm_list', { p_token: T }).ver;
ok('polling with an unchanged version sends nothing new', A('adm_list', { p_token: T, ver: v1 }).same === true);

// sessions
g.setUi(g.ui([])); g.ctx.menuLogoutAll(); g.setUi(null);
ok('logging everyone out from the menu ends sessions at once', A('adm_list', { p_token: T }).err === 'auth');
for (let i = 0; i < 10; i++) A('adm_login', { p_code: 'wrong-' + i });
ok('10 wrong passcodes lock login for a while', A('adm_login', { p_code: 'staff-pass-9' }).err === 'locked');

// random quality: 2000 single draws from 48 people spread evenly
const g2 = loadGas(); g2.setup('abcdef12'); const T2 = g2.api('adm_login', { p_code: 'abcdef12' }).token;
g2.api('adm_write', { p_token: T2, p_ops: [...Array.from({ length: 8 }, (_, i) => ({ op: 'set', path: 'people/q' + i, data: { name: '人' + i } })), { op: 'set', path: 'prizes/x', data: { name: 'X', qty: 1, keepWinners: true } }] });
const cnt = {}; for (let i = 0; i < 800; i++) { const r = g2.api('adm_draw', { p_token: T2, p_prize: 'x', p_n: 1, p_req: 'rq-' + String(i).padStart(8, '0') }); cnt[r.docs[0].personName] = (cnt[r.docs[0].personName] || 0) + 1; g2.api('adm_write', { p_token: T2, p_ops: [{ op: 'update', path: 'draws/' + r.docs[0].id, data: { status: 'void' } }] }); }
const vals = Object.values(cnt);
ok('secure random spreads evenly (800 draws over 8 people, each 70-130)', vals.length === 8 && vals.every(v => v > 70 && v < 130), JSON.stringify(cnt));

// undo a whole round, 復歸, and late updates after a clear
{
  const g3 = loadGas(); g3.setup('abcdef12'); const T3 = g3.api('adm_login', { p_code: 'abcdef12' }).token; const X = (f, a) => g3.api(f, Object.assign({ p_token: T3 }, a));
  X('adm_write', { p_ops: [...Array.from({ length: 40 }, (_, i) => ({ op: 'set', path: 'people/u' + i, data: { name: '測' + i } })), { op: 'set', path: 'prizes/a', data: { name: '普獎', qty: 30, order: 1 } }, { op: 'set', path: 'prizes/b', data: { name: '三獎', qty: 3, order: 2 } }] });
  const ra = X('adm_draw', { p_prize: 'a', p_n: 30, p_req: 'round-a-0001' }), rb = X('adm_draw', { p_prize: 'b', p_n: 3, p_req: 'round-b-0001' });
  const drawsNow = () => X('adm_list', {}).docs.filter(d => d.col === 'draws').map(d => d.data);
  const u = X('adm_undo_batch', { p_batch: rb.batch });
  const after = drawsNow();
  ok('undo takes back the whole round of 3 in one call', u.ok && u.n === 3 && after.filter(d => d.batch === rb.batch && d.status === 'void').length === 3 && after.filter(d => d.batch === ra.batch && d.status === 'won').length === 30);
  ok('undone records stay in the sheet marked void', g3.state.sheets['中獎紀錄'].d.length === 34 && g3.state.sheets['中獎紀錄'].d.filter(r => r.includes('已作廢')).length === 3);
  ok('after undo the stage is back to waiting on that prize', (() => { const s = JSON.parse(g3.state.props.stage); return s.phase === 'idle' && s.prizeId === 'b' && !s.batch; })());
  ok('pressing undo again for the same round changes nothing', X('adm_undo_batch', { p_batch: rb.batch }).n === 0 && g3.state.sheets['中獎紀錄'].d.length === 34);
  ok('the undone places can be drawn again', X('adm_draw', { p_prize: 'b', p_n: 3, p_req: 'round-b-0002' }).n === 3);
  // a donation that was refilled, then 復歸
  const one = drawsNow().find(d => d.prizeId === 'a' && d.status === 'won');
  X('adm_write', { p_ops: [{ op: 'update', path: 'draws/' + one.id, data: { status: 'donated', donatedAt: Date.now() } }] });
  X('adm_draw', { p_prize: 'a', p_n: 1, p_req: 'refill-a-0001' });
  const rs = X('adm_reset_all', {});
  const all = drawsNow();
  ok('復歸 voids every live record and keeps them all', rs.ok && rs.n === 34 && all.length === 37 && all.every(d => d.status === 'void') && !all.some(d => d.refilledBy));
  ok('復歸 keeps prizes and people', X('adm_list', {}).docs.filter(d => d.col === 'people').length === 40 && X('adm_list', {}).docs.filter(d => d.col === 'prizes').length === 2);
  ok('after 復歸 every prize can be drawn in full again', X('adm_draw', { p_prize: 'a', p_n: 30, p_req: 'round-a-0002' }).n === 30);
  ok('復歸 is refused without a staff login', g3.api('adm_reset_all', { p_token: 'nope' }).err === 'auth' && g3.api('adm_undo_batch', { p_token: 'nope', p_batch: 'x' }).err === 'auth');
  // late update for rows deleted by a clear must not come back as blank rows
  const ids = drawsNow().map(d => d.id);
  X('adm_write', { p_ops: ids.map(id => ({ op: 'delete', path: 'draws/' + id })) });
  const late = X('adm_write', { p_ops: ids.slice(0, 5).map(id => ({ op: 'update', path: 'draws/' + id, data: { status: 'void', voidAt: Date.now() } })) });
  ok('an undo that arrives after a clear adds no blank rows', late.ok && drawsNow().length === 0 && g3.state.sheets['中獎紀錄'].d.length === 1);
  X('adm_write', { p_ops: [{ op: 'update', path: 'people/gone', data: { checkedIn: true } }, { op: 'update', path: 'prizes/gone', data: { qty: 2 } }] });
  ok('updates for missing people or prizes add nothing either', X('adm_list', {}).docs.filter(d => d.col === 'people').length === 40 && X('adm_list', {}).docs.filter(d => d.col === 'prizes').length === 2);
}

// prize desk, host and staff lookup
{
  const g4 = loadGas(); g4.setup('abcdef12'); const T4 = g4.api('adm_login', { p_code: 'abcdef12' }).token; const X = (f, a) => g4.api(f, Object.assign({ p_token: T4 }, a));
  X('adm_write', { p_ops: [...Array.from({ length: 30 }, (_, i) => ({ op: 'set', path: 'people/v' + i, data: { name: '同仁' + i, empNo: 'E' + (100 + i), dept: '資訊部', table: String(1 + (i % 5)) } })), { op: 'set', path: 'prizes/p1', data: { name: '三獎', qty: 3, order: 1 } }, { op: 'set', path: 'prizes/p2', data: { name: '二獎', qty: 2, order: 2 } }] });
  const pk = kind => X('adm_pair_new', { p_kind: kind, p_label: kind }).token;
  const desk = pk('desk'), host = pk('host'), scr = pk('screen'), tab = pk('tablet');
  const r1 = X('adm_draw', { p_prize: 'p1', p_n: 3, p_req: 'rr-p1-0001' });
  ok('roles: desk cannot read the admin list, draw, write, undo or 復歸', ['adm_list', 'adm_write', 'adm_draw', 'adm_undo_batch', 'adm_reset_all', 'adm_pair_new'].every(f => g4.api(f, { p_token: desk, p_ops: [], p_prize: 'p1', p_n: 1, p_req: 'x-000000001', p_batch: r1.batch }).err === 'auth') && g4.api('tab_draw', { p_pair: desk, p_prize: 'p1', p_req: 'x-000000002' }).err === 'pair');
  ok('roles: host is read only and cannot act as desk or tablet', g4.api('desk_claim', { p_pair: host, p_id: r1.docs[0].id }).err === 'pair' && g4.api('desk_list', { p_pair: host }).err === 'pair' && g4.api('tab_draw', { p_pair: host, p_prize: 'p1', p_req: 'x-000000003' }).err === 'pair' && g4.api('adm_list', { p_token: host }).err === 'auth');
  ok('roles: tablet and big screen links do not open the desk or host', g4.api('desk_list', { p_pair: tab }).err === 'pair' && g4.api('host_status', { p_pair: scr }).err === 'pair' && g4.api('desk_list', { p_pair: T4 }).err === 'pair');
  const dl = g4.api('desk_list', { p_pair: desk }), hs = g4.api('host_status', { p_pair: host });
  ok('no spoilers: desk and host see nothing of a round the big screen has not shown', dl.ok && dl.rows.length === 0 && hs.ok && hs.winners.length === 0 && hs.drawing === true && !JSON.stringify([dl, hs]).includes(r1.docs[0].personName));
  g4.api('stage_shown', { p_token: scr, p_batch: r1.batch });
  const dl2 = g4.api('desk_list', { p_pair: desk, ver: dl.ver }), hs2 = g4.api('host_status', { p_pair: host });
  ok('after the big screen shows it, the desk and host get the names', !dl2.same && dl2.rows.length === 3 && dl2.rows[0].table && hs2.winners.length === 3 && hs2.waiting.length === 3 && hs2.next && hs2.next.id === 'p2');
  ok('an unchanged desk poll answers "same" without sending the list', g4.api('desk_list', { p_pair: desk, ver: dl2.ver }).same === true);
  const id = dl2.rows[0].id;
  const c1 = g4.api('desk_claim', { p_pair: desk, p_id: id, p_on: true }), desk2 = pk('desk'), c2 = g4.api('desk_claim', { p_pair: desk2, p_id: id, p_on: true });
  const rows = () => X('adm_list', {}).docs.filter(d => d.col === 'draws').map(d => d.data);
  ok('two desks marking the same winner: one record, first time kept', c1.ok && c2.ok && c2.already && c2.claimedAt === c1.claimedAt && rows().filter(d => d.id === id).length === 1 && rows().length === 3);
  ok('collected time goes into the 領取時間 column', (() => { const sh = g4.state.sheets['中獎紀錄'].d, i = sh[0].indexOf('領取時間'); return i >= 0 && sh.filter(r => r[i] !== '' && r[i] != null).length === 2; })());
  ok('desk cannot donate a prize already collected', g4.api('desk_donate', { p_pair: desk, p_id: id }).err === 'claimed');
  const id2 = dl2.rows[1].id;
  ok('desk records a donation; the place goes back for a redraw', g4.api('desk_donate', { p_pair: desk, p_id: id2 }).ok && rows().find(d => d.id === id2).status === 'donated' && X('adm_draw', { p_prize: 'p1', p_n: 1, p_req: 'rr-p1-0002' }).n === 1);
  ok('unmark works and repeats are harmless', g4.api('desk_claim', { p_pair: desk, p_id: id, p_on: false }).ok && !rows().find(d => d.id === id).claimedAt && g4.api('desk_claim', { p_pair: desk, p_id: id, p_on: false }).already);
  g4.api('desk_claim', { p_pair: desk, p_id: id, p_on: true });
  X('adm_undo_batch', { p_batch: r1.batch });
  ok('undo: voided winners leave the desk list; the collected time stays on the void record', g4.api('desk_list', { p_pair: desk }).rows.every(r => r.id !== id) && rows().find(d => d.id === id).status === 'void' && !!rows().find(d => d.id === id).claimedAt);
  ok('a voided winner cannot be marked collected', g4.api('desk_claim', { p_pair: desk, p_id: id, p_on: true }).err === 'gone');
  X('adm_pair_revoke', { p_id: X('adm_pair_list', {}).pairs.find(p => p.kind === 'desk').id });
  ok('a revoked desk stops working, the other desk still works', [desk, desk2].map(t => g4.api('desk_list', { p_pair: t }).ok).filter(Boolean).length === 1);
  // staff lookup
  ok('lookup is off by default', g4.api('pub_lookup', { p_name: '同仁1', p_emp: 'E101' }).err === 'off');
  X('adm_write', { p_ops: [{ op: 'update', path: 'meta/config', data: { lookupOn: true } }] });
  const r2 = X('adm_draw', { p_prize: 'p2', p_n: 2, p_req: 'rr-p2-0001' }), w = r2.docs[0];
  const emp = X('adm_list', {}).docs.find(d => d.col === 'people' && d.id === w.personId).data.empNo;
  ok('lookup shows nothing of a round not yet shown', (() => { const q = g4.api('pub_lookup', { p_name: w.personName, p_emp: emp }); return q.ok && q.wins.length === 0; })());
  g4.api('stage_shown', { p_token: scr, p_batch: r2.batch });
  const q = g4.api('pub_lookup', { p_name: ' ' + w.personName + ' ', p_emp: emp.toLowerCase() });
  ok('lookup with name and staff number shows only that person', q.ok && q.wins.length === 1 && q.wins[0].prize === '二獎' && !JSON.stringify(q).includes(r2.docs[1].personName));
  ok('lookup without a staff number is refused', g4.api('pub_lookup', { p_name: w.personName, p_emp: '' }).err === 'need_emp');
  for (let i = 0; i < 5; i++) g4.api('pub_lookup', { p_name: '同仁3', p_emp: 'X' + i });
  ok('5 wrong staff numbers for one name lock that name for a while', g4.api('pub_lookup', { p_name: '同仁3', p_emp: 'E103' }).err === 'locked' && g4.api('pub_lookup', { p_name: '同仁4', p_emp: 'E104' }).ok);
  // many lookups at once do not stop a draw; with the cache gone and a draw holding the lock, lookups give way
  for (let i = 0; i < 200; i++) g4.api('pub_lookup', { p_name: '同仁' + (i % 30), p_emp: 'E' + (100 + (i % 30)) });
  X('adm_write', { p_ops: [{ op: 'set', path: 'prizes/p3', data: { name: '四獎', qty: 5, order: 3 } }] });
  ok('after 200 lookups a draw still succeeds', X('adm_draw', { p_prize: 'p3', p_n: 5, p_req: 'rr-p3-0001' }).n === 5);
  g4.holdLock(true); g4.state.cache = {};
  const busy = g4.api('pub_lookup', { p_name: '同仁4', p_emp: 'E104' });
  g4.holdLock(false);
  ok('while a draw holds the lock and the cache is empty, a lookup says try later instead of waiting', busy.err === 'busy');
}

// UTF-8: uncommon and supplementary-plane names survive the sheet, the draw, the desk and the lookup
{
  const g5 = loadGas(); g5.setup('abcdef12'); const T5 = g5.api('adm_login', { p_code: 'abcdef12' }).token; const X = (f, a) => g5.api(f, Object.assign({ p_token: T5 }, a));
  const rare = ['陳堃', '王喆', '林峯', '吉𠮷', '張𡘙恩'];
  X('adm_write', { p_ops: [...rare.map((n, i) => ({ op: 'set', path: 'people/r' + i, data: { name: n, empNo: 'R' + i, dept: '研發部' } })), { op: 'set', path: 'prizes/x', data: { name: '紀念獎', qty: 5, order: 1 } }, { op: 'update', path: 'meta/config', data: { lookupOn: true } }] });
  ok('utf-8: rare names are stored in the 人員 sheet unchanged', rare.every(n => g5.state.sheets['人員'].d.some(r => r.includes(n))));
  const r = X('adm_draw', { p_prize: 'x', p_n: 5, p_req: 'utf8-000001' });
  ok('utf-8: drawn names come back whole', r.n === 5 && r.docs.map(d => d.personName).sort().join() === rare.slice().sort().join() && g5.state.sheets['中獎紀錄'].d.some(x => x.includes('吉𠮷')));
  const scr = X('adm_pair_new', { p_kind: 'screen' }).token; g5.api('stage_shown', { p_token: scr, p_batch: r.batch });
  const desk = X('adm_pair_new', { p_kind: 'desk', p_label: '領獎台𠮷' }).token, dl = g5.api('desk_list', { p_pair: desk });
  ok('utf-8: desk list carries the full names and label', rare.every(n => dl.rows.some(x => x.name === n)) && dl.label === '領獎台𠮷');
  const q = g5.api('pub_lookup', { p_name: '張𡘙恩', p_emp: 'r4' });
  ok('utf-8: lookup with a supplementary-plane name works', q.ok && q.name === '張𡘙恩' && q.wins.length === 1);
  const dec = '林峯'.normalize('NFD');
  ok('utf-8: lookup matches the same name in another Unicode form', g5.api('pub_lookup', { p_name: dec, p_emp: 'R2' }).ok);
  const long = Array(45).fill('𠮷').join(''), lab = X('adm_pair_new', { p_kind: 'host', p_label: long });
  ok('utf-8: long labels are cut between characters, never inside one', (() => { const p = X('adm_pair_list', {}).pairs.find(x => x.kind === 'host'); return lab.ok && Array.from(p.label).length === 40 && !/[\ud800-\udbff]$/.test(p.label); })());
}

res.forEach(r => console.log(r[0] + '  ' + r[1] + (r[0] === 'FAIL' ? '  ' + r[2] : '')));
console.log(res.filter(r => r[0] === 'PASS').length + '/' + res.length + ' passed');
