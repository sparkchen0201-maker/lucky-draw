/* Apps Script bridge: the page keeps calling rpc(name, args) and this sends it to api() in Code.gs.
   Writes made in the same moment go as one call; polling sends the last version so unchanged data is not resent;
   a call Google turns away for being too busy is tried again with the same arguments (draws carry a request number, so a resend never draws twice). */
(function () {
  var run = function () { return window.google && google.script && google.script.run; };
  function call(fn, args) {
    return new Promise(function (res, rej) {
      var r = run(); if (!r) return rej(new Error('network: no google.script.run'));
      r.withSuccessHandler(res).withFailureHandler(function (e) { rej(e); }).api(fn, args);
    });
  }
  var RETRY = /too many|simultaneous|同時|Service invoked|timed out|timeout|network|NetworkError|暫時|try again|Exceeded maximum execution|伺服器錯誤|server error/i;
  function callR(fn, args) {
    var i = 0;
    function go() {
      return call(fn, args).catch(function (e) {
        var m = String((e && e.message) || e);
        if (i++ < 6 && RETRY.test(m)) return new Promise(function (r) { setTimeout(r, 400 * i + Math.random() * 500); }).then(go);
        throw e;
      });
    }
    return go();
  }
  // writes issued together go as one call
  var wq = [], wt = null;
  function qWrite(a) { return new Promise(function (res, rej) { wq.push({ a: a, res: res, rej: rej }); if (!wt) wt = setTimeout(flushW, 30); }); }
  function flushW() {
    wt = null; var q = wq; wq = []; var by = {};
    q.forEach(function (x) { var k = x.a.p_token || ''; (by[k] = by[k] || []).push(x); });
    Object.keys(by).forEach(function (tok) {
      var xs = by[tok], ops = [].concat.apply([], xs.map(function (x) { return x.a.p_ops || []; }));
      var parts = []; for (var i = 0; i < ops.length; i += 500) parts.push(ops.slice(i, i + 500));
      var p = Promise.resolve({ ok: true, n: 0 });
      parts.forEach(function (ch) { p = p.then(function (prev) { if (prev && prev.ok === false) return prev; return callR('adm_write', { p_token: tok, p_ops: ch }); }); });
      p.then(function (r) { xs.forEach(function (x) { x.res(r); }); }, function (e) { xs.forEach(function (x) { x.rej(e); }); });
    });
  }
  // polling: send the version we have; the server answers "same" when nothing changed
  var last = null, lastVer = null, lastTok = null;
  function admList(a) {
    if (a.p_token !== lastTok) { last = null; lastVer = null; lastTok = a.p_token; }
    return callR('adm_list', { p_token: a.p_token, ver: lastVer }).then(function (r) {
      if (r && r.ok && r.same && last) { var c = {}; for (var k in last) c[k] = last[k]; c.now = r.now; return c; }
      if (r && r.ok && !r.same) { last = r; lastVer = r.ver; }
      if (r && r.ok && r.same && !last) { lastVer = null; return admList(a); }
      return r;
    });
  }
  function rpc(fn, a) {
    a = a || {};
    var p = fn === 'adm_write' ? qWrite(a) : fn === 'adm_list' ? admList(a) : callR(fn, a);
    if (fn === 'adm_write' || fn === 'adm_draw' || fn === 'stage_shown') p = p.then(function (r) { lastVer = null; return r; });
    return p.then(function (d) { return { data: d, error: null }; }, function (e) { return { data: null, error: { message: String((e && e.message) || e) } }; });
  }
  function channel() { var ch = { on: function () { return ch; }, subscribe: function () { return ch; }, send: function () { return Promise.resolve('ok'); } }; return ch; }
  window.supabase = { createClient: function () { return { rpc: rpc, channel: channel }; } };
  window.LD_CFG = { url: 'gas', key: 'gas' };
  window.LD_GAS = true; window.LD_SERVER_DRAW = true;
  window.LD_POLL = 1500; window.LD_POLL_ADMIN = 5000; window.LD_TAB_POLL = 1500;
})();
