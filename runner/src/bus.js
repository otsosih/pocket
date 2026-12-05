/* Tiny event bus shared by all modules. G.on(name, fn) / G.off(name, fn) / G.emit(name, data) */
window.G = window.G || {};
(function () {
  const L = {};
  G.on = function (n, f) { (L[n] = L[n] || []).push(f); return f; };
  G.off = function (n, f) { const a = L[n]; if (a) { const i = a.indexOf(f); if (i >= 0) a.splice(i, 1); } };
  G.emit = function (n, d) { const a = L[n]; if (!a) return; for (const f of a.slice()) { try { f(d); } catch (e) { console.error('event ' + n, e); } } };
})();
