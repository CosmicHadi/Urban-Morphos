(() => {
  let theme = 'light';
  try {
    const saved = localStorage.getItem('urban-theme');
    if (['light', 'dark'].includes(saved)) theme = saved;
  } catch {}
  document.documentElement.dataset.theme = theme;
  window.UrbanTheme = {
    get: () => document.documentElement.dataset.theme,
    set(value) {
      if (!['light', 'dark'].includes(value)) return;
      document.documentElement.dataset.theme = value;
      try {
        localStorage.setItem('urban-theme', value);
      } catch {}
      document.querySelectorAll('[data-theme-mode]').forEach((b) => {
        b.classList.toggle('on', b.dataset.themeMode === value);
        b.setAttribute('aria-pressed', String(b.dataset.themeMode === value));
      });
      document.dispatchEvent(new CustomEvent('urban-theme', { detail: value }));
    },
  };
  document.addEventListener('DOMContentLoaded', () => {
    document
      .querySelectorAll('[data-theme-mode]')
      .forEach((b) => (b.onclick = () => window.UrbanTheme.set(b.dataset.themeMode)));
    window.UrbanTheme.set(theme);
  });
})();
