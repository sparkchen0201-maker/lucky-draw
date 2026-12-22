// Loads Code.gs into the Apps Script stand-in (Node only).
const fs = require('fs'), vm = require('vm'), path = require('path');
const { makeGas } = require('./sim.js');
function loadGas(opt) {
  opt = opt || {};
  const g = makeGas(opt);
  vm.createContext(g.ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8'), g.ctx, { filename: 'Code.gs' });
  g.api = (fn, a) => g.ctx.api(fn, a);
  g.ui = answers => {
    const q = [...answers];
    return {
      Button: { OK: 'OK', YES: 'YES', CANCEL: 'CANCEL', NO: 'NO' }, ButtonSet: { OK_CANCEL: 1, YES_NO: 2 },
      alert: (...m) => { g.lastAlert = m.join(' '); return 'YES'; },
      prompt: () => { const t = q.shift(); return { getSelectedButton: () => 'OK', getResponseText: () => t }; },
      createMenu() { return { addItem() { return this; }, addToUi() { } }; }
    };
  };
  // set the passcode the way staff would, from the spreadsheet menu
  g.setup = code => { g.setUi(g.ui([])); g.ctx.menuSetup(); g.setUi(g.ui([code, code])); g.ctx.menuSetCode(); g.setUi(null); };
  return g;
}
module.exports = { loadGas };
