import { setupLoginCity } from './login-city.js';
export const loginIllustration = setupLoginCity(
  document.querySelector('.login-sequence'),
  document.getElementById('entry'),
);
const $ = (id) => document.getElementById(id);
const login = $('login-view'),
  welcome = $('welcome-view');
const publicMode = document.documentElement.dataset.access === 'public';
let started = false;
async function openWorkspace() {
  if (started) return;
  started = true;
  if (login) login.hidden = true;
  if (welcome) welcome.hidden = true;
  $('workspace').hidden = false;
  if ($('entry')) $('entry').hidden = true;
  document.title = 'Urban Morphos — Site analysis';
  try {
    if (!document.querySelector('[data-map-css]')) {
      const style = document.createElement('link');
      style.rel = 'stylesheet';
      style.href = '/vendor/maplibre-gl.css';
      style.dataset.mapCss = '';
      document.head.append(style);
    }
    if (!window.maplibregl)
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = '/vendor/maplibre-gl.js';
        script.onload = resolve;
        script.onerror = () => {
          script.remove();
          reject(Error('The map engine could not load. Retry your connection.'));
        };
        document.head.append(script);
      });
    window.URBAN_BUNDLED_RUNTIME = true;
    const { setupResearch } = await import('./research.bundle.js').catch(() => {
      window.URBAN_BUNDLED_RUNTIME = false;
      return import('./research.js');
    });
    await setupResearch();
  } catch (error) {
    started = false;
    if (publicMode) {
      const status = document.createElement('p');
      status.setAttribute('role', 'alert');
      status.textContent = 'Workspace unavailable: ' + (error.message || 'Please reload.');
      document.body.append(status);
      return;
    }
    $('entry').hidden = false;
    $('workspace').hidden = true;
    welcome.hidden = false;
    welcome.querySelector('h1').textContent = 'Workspace unavailable';
    $('workspace-start-status').textContent = error.message || 'Please retry shortly.';
    $('start').focus();
  }
}
// Already signed in (always the case in the desktop app): keep the entry page on every launch and
// turn the password form into a single "Enter workspace" action.
function showEnter() {
  const form = $('login-form');
  if (!form) return openWorkspace();
  const wrap = form.querySelector('.password-wrap');
  if (wrap) wrap.style.display = 'none';
  $('password').required = false;
  const label = document.createElement('span');
  label.className = 'entry-enter-label';
  label.textContent = 'Enter workspace';
  label.style.cssText = 'align-self:center;flex:1;font-size:16px;font-weight:600;color:var(--ui-text,inherit)';
  form.prepend(label);
  form.onsubmit = (e) => {
    e.preventDefault();
    openWorkspace();
  };
  $('sign-in')?.focus();
}
async function session() {
  try {
    const r = await fetch('/api/session');
    if (!r.ok) throw Error();
    const s = await r.json();
    if (s.authenticated) showEnter();
    else $('password').focus();
  } catch {
    $('login-status').textContent =
      'Secure access is temporarily unavailable. Please reload or retry shortly.';
  }
}
if ($('show-password'))
  $('show-password').onclick = () => {
    const show = $('password').type === 'password';
    $('password').type = show ? 'text' : 'password';
    $('show-password').textContent = show ? 'Hide' : 'Show';
    $('show-password').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    $('show-password').setAttribute('aria-pressed', String(show));
  };
if ($('login-form'))
  $('login-form').onsubmit = async (e) => {
    e.preventDefault();
    $('sign-in').disabled = true;
    $('login-status').textContent = '';
    try {
      const r = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: $('password').value }),
      });
      const s = await r.json();
      if (!r.ok) throw Error(s.error || 'Unable to sign in.');
      $('password').value = '';
      await openWorkspace();
    } catch (error) {
      $('login-status').textContent = error.message;
    } finally {
      $('sign-in').disabled = false;
    }
  };
if ($('start')) $('start').onclick = () => location.reload();
if ($('logout'))
  $('logout').onclick = async () => {
    try {
      const r = await fetch('/api/logout', { method: 'POST' });
      if (!r.ok) throw Error();
      location.reload();
    } catch {
      alert('Unable to sign out. Please retry.');
    }
  };
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
if (publicMode) {
  if ($('logout')) $('logout').hidden = true;
  // Open mode: the entry page stays and a single button opens the workspace (no password).
  if ($('enter-open')) {
    $('enter-open').onclick = openWorkspace;
    $('enter-open').focus();
  } else openWorkspace();
} else session();
