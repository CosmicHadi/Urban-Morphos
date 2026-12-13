// Feedback: a small round button fixed at the bottom-right of every page opens a short form
// (name, email, type, message and consent). Messages are sent to /api/feedback and stored privately.
const KINDS = [
  ['bug', 'Bug'],
  ['idea', 'Idea'],
  ['question', 'Question'],
  ['other', 'Other'],
];
const MAX = 2000;
const ICON =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/></svg>';

function ensureStyles() {
  if (document.querySelector('link[data-feedback-style]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'feedback.css';
  link.dataset.feedbackStyle = 'true';
  document.head.append(link);
}

function buildDialog() {
  const dialog = document.createElement('dialog');
  dialog.className = 'um-feedback-dialog';
  dialog.setAttribute('aria-labelledby', 'um-feedback-title');
  dialog.innerHTML = `
    <form class="um-feedback-form" novalidate>
      <header>
        <h2 id="um-feedback-title">Send feedback</h2>
        <button type="button" class="um-feedback-close" aria-label="Close">×</button>
      </header>
      <p class="um-feedback-intro">Tell us what works and what could be better. We read every message.</p>
      <div class="um-feedback-row">
        <label>Name<input name="name" type="text" autocomplete="name" maxlength="100" required></label>
        <label>Email<input name="email" type="email" autocomplete="email" maxlength="254" placeholder="name@example.com" required></label>
      </div>
      <p class="um-feedback-error" data-error="name"></p>
      <p class="um-feedback-error" data-error="email"></p>
      <fieldset class="um-feedback-kinds">
        <legend>Type of feedback</legend>
        ${KINDS.map(
          ([v, label]) =>
            `<label><input type="radio" name="kind" value="${v}"${v === 'idea' ? ' checked' : ''}><span>${label}</span></label>`,
        ).join('')}
      </fieldset>
      <p class="um-feedback-error" data-error="kind"></p>
      <label>Your feedback<textarea name="message" rows="5" maxlength="${MAX}" required></textarea></label>
      <p class="um-feedback-count"><span>0</span> / 2,000</p>
      <p class="um-feedback-error" data-error="message"></p>
      <label class="um-feedback-trap" aria-hidden="true">Website<input name="website" type="text" tabindex="-1" autocomplete="off"></label>
      <label class="um-feedback-consent"><input name="consent" type="checkbox"><span>I agree that my name and email are used only to reply to this feedback. They are never shown publicly.</span></label>
      <p class="um-feedback-error" data-error="consent"></p>
      <p class="um-feedback-status" role="status" aria-live="polite"></p>
      <footer>
        <button type="button" class="um-feedback-cancel">Cancel</button>
        <button type="submit" class="um-feedback-send">Send feedback</button>
      </footer>
    </form>`;
  return dialog;
}

/** Install the feedback button and form once per page. */
export function setupFeedback() {
  if (document.querySelector('.um-feedback-button')) return;
  ensureStyles();
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'um-feedback-button';
  button.setAttribute('aria-label', 'Send feedback');
  button.title = 'Send feedback';
  button.innerHTML = ICON;
  const dialog = buildDialog();
  document.body.append(button, dialog);
  const form = dialog.querySelector('form'),
    status = form.querySelector('.um-feedback-status'),
    send = form.querySelector('.um-feedback-send'),
    count = form.querySelector('.um-feedback-count span'),
    field = (name) => form.elements.namedItem(name);
  const showErrors = (errors = {}) => {
    form.querySelectorAll('[data-error]').forEach((p) => {
      p.textContent = errors[p.dataset.error] || '';
    });
    form.querySelectorAll('input, textarea').forEach((el) => {
      el.toggleAttribute('aria-invalid', !!errors[el.name]);
    });
  };
  const close = () => dialog.close();
  button.onclick = () => {
    showErrors();
    status.textContent = '';
    dialog.showModal();
    field('name').focus();
  };
  form.querySelector('.um-feedback-close').onclick = close;
  form.querySelector('.um-feedback-cancel').onclick = close;
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) close();
  });
  field('message').addEventListener('input', () => {
    count.textContent = field('message').value.length.toLocaleString('en-US');
  });
  form.addEventListener('input', (e) => {
    const p = form.querySelector(`[data-error="${e.target.name}"]`);
    if (p) p.textContent = '';
    e.target.removeAttribute('aria-invalid');
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = {
      name: field('name').value,
      email: field('email').value,
      kind: field('kind').value,
      message: field('message').value,
      consent: field('consent').checked,
      website: field('website').value,
      page: document.title,
      source: ['127.0.0.1', 'localhost'].includes(location.hostname) ? 'desktop' : 'web',
    };
    // Check in the browser first so mistakes show at once; the server checks again.
    const errors = {};
    if (!data.name.trim()) errors.name = 'Enter your name';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.email.trim()))
      errors.email = 'Enter a valid email';
    if (data.message.trim().length < 5) errors.message = 'Write a little more feedback';
    if (!data.consent) errors.consent = 'Tick the box to agree before sending';
    showErrors(errors);
    if (Object.keys(errors).length) return;
    send.disabled = true;
    status.textContent = 'Sending…';
    try {
      const r = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(data),
      });
      const reply = await r.json().catch(() => ({}));
      if (!r.ok) {
        showErrors(reply.fields || {});
        status.textContent = reply.error || 'Feedback could not be sent. Try again.';
        return;
      }
      form.reset();
      count.textContent = '0';
      status.textContent = 'Thanks. Your feedback was sent.';
      setTimeout(close, 1400);
    } catch {
      status.textContent = "You're offline. Connect to the internet to send feedback.";
    } finally {
      send.disabled = false;
    }
  });
}

setupFeedback();
