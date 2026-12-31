// Tema Panela Esperta: automático pelo aparelho, com troca manual salva.
(function () {
  var KEY = 'panela-esperta-tema';
  var mq = window.matchMedia('(prefers-color-scheme: dark)');
  function saved() { try { return localStorage.getItem(KEY) || 'auto'; } catch (e) { return 'auto'; } }
  function apply(mode) {
    var dark = mode === 'dark' || (mode === 'auto' && mq.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.themeMode = mode;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#17110d' : '#fffaf1');
    document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
      var label = mode === 'auto' ? 'Tema: automático' : (mode === 'dark' ? 'Tema: escuro' : 'Tema: claro');
      btn.setAttribute('aria-label', label + '. Toque para trocar.');
      btn.title = label;
      btn.querySelector('[data-theme-icon]').textContent = mode === 'auto' ? '◐' : (mode === 'dark' ? '☾' : '☀');
      btn.querySelector('[data-theme-label]').textContent = mode === 'auto' ? 'Auto' : (mode === 'dark' ? 'Escuro' : 'Claro');
    });
  }
  apply(saved());
  if (mq.addEventListener) mq.addEventListener('change', function () { if (saved() === 'auto') apply('auto'); });
  document.addEventListener('DOMContentLoaded', function () {
    apply(saved());
    document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var next = saved() === 'auto' ? (mq.matches ? 'light' : 'dark') : (saved() === 'dark' ? 'light' : 'auto');
        try { if (next === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, next); } catch (e) {}
        apply(next);
      });
    });
  });
})();
