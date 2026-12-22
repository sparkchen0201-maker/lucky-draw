/* Preview only: runs Code.gs in this page on the stand-in services, and keeps the fake spreadsheet in this browser
   (localStorage), so a second tab, such as the tablet, sees the same data. Nothing leaves the browser. */
(function () {
  var KEY = 'ldgas.preview.v1';
  function load() { try { var s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.sheets) return s; } catch (e) { } return { sheets: {}, props: {}, cache: {}, order: [] }; }
  var state = load();
  var g = window.makeGas({ state: state, url: '' });
  var names = Object.keys(g.ctx);
  var exportsList = ['api', 'onEdit', 'menuSetup', 'menuSetCode', 'sha_'];
  var srv = Function.apply(null, names.concat([window.__GAS_CODE + '\n;return {' + exportsList.map(function (n) { return n + ':' + n; }).join(',') + '};'])).apply(null, names.map(function (n) { return g.ctx[n]; }));
  function sync() { var s = load(); ['sheets', 'props', 'cache', 'order'].forEach(function (k) { state[k] = s[k]; }); }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { } }
  // first visit: make the spreadsheet, a passcode, and a signed-in admin for this browser
  sync();
  if (!state.props.admin_hash) {
    var ui = { Button: { OK: 'OK', YES: 'YES' }, ButtonSet: {}, alert: function () { return 'YES'; }, prompt: function () { return { getSelectedButton: function () { return 'OK'; }, getResponseText: function () { return 'preview1234'; } }; } };
    g.setUi(ui); srv.menuSetup(); srv.menuSetCode(); g.setUi(null);
    var tok = 'ab'.repeat(24); state.props['S_' + srv.sha_(tok)] = String(Date.now() + 30 * 86400000);
    save(); try { localStorage.setItem('lottery.adm', tok); } catch (e) { }
  }
  function runner(ok, bad) {
    return {
      withSuccessHandler: function (f) { return runner(f, bad); },
      withFailureHandler: function (f) { return runner(ok, f); },
      api: function (fn, a) {
        setTimeout(function () {
          sync(); var r, err = null;
          try { r = srv.api(fn, JSON.parse(JSON.stringify(a || {}))); } catch (e) { err = e; }
          save();
          if (err) { if (bad) bad(err); } else if (ok) ok(r);
        }, 60 + Math.random() * 80);
      }
    };
  }
  window.google = { script: { run: runner(null, null) } };
  window.LD_PREVIEW = true;
  window.LD_PREVIEW_RESET = function () { localStorage.removeItem(KEY); localStorage.removeItem('lottery.adm'); localStorage.removeItem('lottery.tab'); location.reload(); };
})();
