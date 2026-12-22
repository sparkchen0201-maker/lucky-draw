/* A small stand-in for the Apps Script services this project uses, for tests and the browser preview.
   It is not Google: locks never contend, quotas are not enforced, and the spreadsheet is a plain array store. */
(function (root) {
  function sha256Bytes(str) {
    const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(str) : Buffer.from(str, 'utf8');
    const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
    const l = enc.length, nb = ((l + 9 + 63) >> 6) << 6, m = new Uint8Array(nb); m.set(enc); m[l] = 0x80;
    const bits = l * 8; for (let i = 0; i < 4; i++) m[nb - 1 - i] = (bits >>> (8 * i)) & 255; m[nb - 5] = Math.floor(bits / 4294967296) & 255;
    let h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]; const w = new Array(64);
    for (let o = 0; o < nb; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = (m[o + 4 * i] << 24) | (m[o + 4 * i + 1] << 16) | (m[o + 4 * i + 2] << 8) | m[o + 4 * i + 3];
      for (let i = 16; i < 64; i++) { const a = w[i - 15], b = w[i - 2]; const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3), s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0; }
      let [A, B, C, D, E, F, G, H] = h;
      for (let i = 0; i < 64; i++) { const S1 = ((E >>> 6) | (E << 26)) ^ ((E >>> 11) | (E << 21)) ^ ((E >>> 25) | (E << 7)), ch = (E & F) ^ (~E & G), t1 = (H + S1 + ch + K[i] + w[i]) | 0, S0 = ((A >>> 2) | (A << 30)) ^ ((A >>> 13) | (A << 19)) ^ ((A >>> 22) | (A << 10)), mj = (A & B) ^ (A & C) ^ (B & C), t2 = (S0 + mj) | 0; H = G; G = F; F = E; E = (D + t1) | 0; D = C; C = B; B = A; A = (t1 + t2) | 0; }
      h = h.map((v, i) => (v + [A, B, C, D, E, F, G, H][i]) | 0);
    }
    const out = []; h.forEach(v => { for (let i = 3; i >= 0; i--) { const b = (v >>> (8 * i)) & 255; out.push(b > 127 ? b - 256 : b); } }); return out;
  }
  function uuid() {
    const c = root.crypto || (typeof require === 'function' ? require('crypto').webcrypto : null);
    if (c && c.randomUUID) return c.randomUUID();
    const a = new Uint8Array(16); c.getRandomValues(a); a[6] = (a[6] & 15) | 64; a[8] = (a[8] & 63) | 128;
    const h = [...a].map(b => b.toString(16).padStart(2, '0')).join(''); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  function makeGas(opt) {
    opt = opt || {};
    const st = opt.state || { sheets: {}, props: {}, cache: {}, order: [] };
    const stats = { reads: 0, writes: 0, propReads: 0, propWrites: 0, cacheReads: 0, locks: 0, lockFails: 0 };
    let lockHeld = 0, foreignLock = false;
    const now = () => (opt.clock ? opt.clock() : Date.now());
    function cell(v) { return v; }
    function Range(sh, r, c, nr, nc) {
      return {
        getValues() { stats.reads++; const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) { const v = (sh.d[r - 1 + i] || [])[c - 1 + j]; row.push(v === undefined || v === null ? '' : v); } out.push(row); } return out; },
        setValues(vals) { stats.writes++; if (vals.length !== nr || vals.some(x => x.length !== nc)) throw new Error('setValues size mismatch'); for (let i = 0; i < nr; i++) { sh.d[r - 1 + i] = sh.d[r - 1 + i] || []; for (let j = 0; j < nc; j++) sh.d[r - 1 + i][c - 1 + j] = cell(vals[i][j]); } return this; },
        setValue(v) { stats.writes++; sh.d[r - 1] = sh.d[r - 1] || []; sh.d[r - 1][c - 1] = v; return this; },
        getValue() { return ((sh.d[r - 1] || [])[c - 1]) ?? ''; },
        clearContent() { stats.writes++; for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (sh.d[r - 1 + i]) sh.d[r - 1 + i][c - 1 + j] = ''; trim(sh); return this; },
        setFontWeight() { return this; }
      };
    }
    function trim(sh) { while (sh.d.length && (sh.d[sh.d.length - 1] || []).every(v => v === '' || v == null)) sh.d.pop(); }
    function lastRow(sh) { trim(sh); return sh.d.length; }
    function lastCol(sh) { return sh.d.reduce((m, r) => { let k = (r || []).length; while (k && ((r[k - 1] === '') || r[k - 1] == null)) k--; return Math.max(m, k); }, 0); }
    function Sheet(name) {
      const sh = st.sheets[name];
      return {
        getName: () => name,
        getRange: (r, c, nr, nc) => Range(sh, r, c, nr || 1, nc || 1),
        getDataRange: () => Range(sh, 1, 1, Math.max(1, lastRow(sh)), Math.max(1, lastCol(sh))),
        getLastRow: () => lastRow(sh), getLastColumn: () => lastCol(sh),
        setFrozenRows() { return this; }, appendRow(row) { sh.d.push(row.slice()); return this; },
        _data: sh
      };
    }
    const SS = {
      getSheetByName: n => (st.sheets[n] ? Sheet(n) : null),
      insertSheet: n => { st.sheets[n] = { d: [] }; st.order.push(n); return Sheet(n); },
      getSheets: () => st.order.map(Sheet)
    };
    const SpreadsheetApp = {
      getActiveSpreadsheet: () => SS, getActive: () => SS, flush() { },
      getUi() { if (!opt.ui) throw new Error('Cannot call SpreadsheetApp.getUi() from this context.'); return opt.ui; }
    };
    const PropertiesService = {
      getScriptProperties: () => ({
        getProperty: k => { stats.propReads++; return Object.prototype.hasOwnProperty.call(st.props, k) ? st.props[k] : null; },
        setProperty: (k, v) => { stats.propWrites++; st.props[k] = String(v); },
        deleteProperty: k => { stats.propWrites++; delete st.props[k]; },
        getKeys: () => { stats.propReads++; return Object.keys(st.props); },
        getProperties: () => ({ ...st.props })
      })
    };
    const CacheService = {
      getScriptCache: () => ({
        get: k => { stats.cacheReads++; const e = st.cache[k]; if (!e || e.x < now()) { delete st.cache[k]; return null; } return e.v; },
        getAll: ks => { const o = {}; ks.forEach(k => { const e = st.cache[k]; if (e && e.x >= now()) o[k] = e.v; }); return o; },
        put: (k, v, s) => { if (String(v).length > 100000) throw new Error('Argument too large'); st.cache[k] = { v: String(v), x: now() + 1000 * (s || 600) }; },
        putAll: (o, s) => { Object.keys(o).forEach(k => { st.cache[k] = { v: String(o[k]), x: now() + 1000 * (s || 600) }; }); },
        remove: k => { delete st.cache[k]; }
      })
    };
    const LockService = {
      getScriptLock: () => ({
        tryLock() { stats.locks++; if (foreignLock || lockHeld) { stats.lockFails++; return false; } lockHeld++; return true; },
        waitLock() { if (!this.tryLock()) throw new Error('Lock timeout'); },
        releaseLock() { lockHeld = Math.max(0, lockHeld - 1); }
      })
    };
    const Utilities = {
      getUuid: uuid,
      computeDigest: (alg, s) => sha256Bytes(String(s)),
      DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' },
      sleep() { }
    };
    const files = opt.files || {};
    function tpl(src, scope) {
      return src.replace(/<\?!=([\s\S]*?)\?>/g, (_, e) => String(Function(...Object.keys(scope), 'return (' + e + ')')(...Object.values(scope))));
    }
    const HtmlService = {
      createTemplateFromFile: name => { const t = { evaluate() { return out(tpl(files[name] || '', { ...ctx, boot: t.boot })); } }; return t; },
      createHtmlOutputFromFile: name => out(files[name] || '')
    };
    function out(content) { const o = { getContent: () => content, setTitle() { return o; }, addMetaTag() { return o; }, setXFrameOptionsMode() { return o; } }; return o; }
    const ScriptApp = { getService: () => ({ getUrl: () => opt.url || 'https://script.google.com/macros/s/TEST/exec' }) };
    const ctx = { SpreadsheetApp, PropertiesService, CacheService, LockService, Utilities, HtmlService, ScriptApp, console };
    return {
      ctx, state: st, stats,
      holdLock(v) { foreignLock = !!v; },
      setUi(u) { opt.ui = u; }
    };
  }
  root.makeGas = makeGas;
  if (typeof module !== 'undefined') module.exports = { makeGas, sha256Bytes };
})(typeof window !== 'undefined' ? window : globalThis);
