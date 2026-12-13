export function animateWorkspace() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const node of document.querySelectorAll(
    '#info-content,#context-workspace:not([hidden]) .context-tools,#context-workspace:not([hidden]) .context-result,#shade-workspace:not([hidden]) .shade-content,#street-section-workspace:not([hidden]) .street-content',
  )) {
    node.getAnimations().forEach((a) => a.cancel());
    if (node.getClientRects().length === 0) continue;
    node.animate(
      [
        { opacity: 0.75, transform: 'translateY(4px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 180, easing: 'cubic-bezier(.2,.7,.2,1)' },
    );
  }
}
export function setupPresentationControls({ state, map }) {
  function pair(a, b, id, label, off, on, get, action) {
    const first = document.getElementById(a),
      second = document.getElementById(b),
      parent = first.parentElement;
    first.hidden = second.hidden = true;
    parent.classList.add('switch-pair');
    const field = document.createElement('label');
    field.className = 'switch-field';
    field.innerHTML =
      '<span>' +
      off +
      '</span><input id="' +
      id +
      '" type="checkbox" role="switch" aria-label="' +
      label +
      '"><i aria-hidden="true"></i><span>' +
      on +
      '</span>';
    parent.append(field);
    const input = field.querySelector('input'),
      sync = () => (input.checked = !!get());
    input.onchange = () => action(input.checked);
    new MutationObserver(sync).observe(second, { attributes: true, attributeFilter: ['class'] });
    sync();
    return sync;
  }
  state.showPoints = false;
  state.showNames = false;
  const syncTheme = pair(
    'theme-light',
    'theme-dark',
    'theme-mode-toggle',
    'Dark mode',
    'Day',
    'Night',
    () => window.UrbanTheme.get() === 'dark',
    (on) => window.UrbanTheme.set(on ? 'dark' : 'light'),
  );
  document.addEventListener('urban-theme', syncTheme);
}
