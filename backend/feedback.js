// Feedback from users of the website and the desktop app: validates the form, filters spam and
// stores each message in a private database (Cloudflare D1). Names and emails are stored only to
// reply to the sender and are never returned by any endpoint.
export const FEEDBACK_KINDS = ['bug', 'idea', 'question', 'other'];
export const FEEDBACK_LIMITS = {
  name: 100,
  email: 254,
  message: 2000,
  perWindow: 5,
  windowMinutes: 10,
};
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

/** Check a submitted form. Returns the cleaned value, or field-level error messages. */
export function validateFeedback(body) {
  const text = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''),
    name = text(body?.name),
    email = text(body?.email).toLowerCase(),
    kind = text(body?.kind).toLowerCase(),
    message = typeof body?.message === 'string' ? body.message.trim() : '',
    errors = {};
  if (!name) errors.name = 'Enter your name';
  else if (name.length > FEEDBACK_LIMITS.name) errors.name = 'Use a shorter name';
  if (!EMAIL.test(email) || email.length > FEEDBACK_LIMITS.email)
    errors.email = 'Enter a valid email';
  if (!FEEDBACK_KINDS.includes(kind)) errors.kind = 'Choose a type of feedback';
  if (message.length < 5) errors.message = 'Write a little more feedback';
  else if (message.length > FEEDBACK_LIMITS.message)
    errors.message = 'Keep it under 2,000 characters';
  if (body?.consent !== true) errors.consent = 'Tick the box to agree before sending';
  return Object.keys(errors).length
    ? { ok: false, errors }
    : {
        ok: true,
        value: {
          name,
          email,
          kind,
          message,
          page: text(body?.page).slice(0, 120),
          source: body?.source === 'desktop' ? 'desktop' : 'web',
        },
      };
}

const reply = (status, data) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
async function readBody(req, limit = 12000) {
  const reader = req.body?.getReader();
  if (!reader) throw { status: 400 };
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw { status: 413 };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.length;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function hashText(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

let tableReady = false;
/** POST /api/feedback. `db` is a D1 database; `ip` is used, hashed, only to limit repeat sending. */
export async function feedbackResponse(req, db, { ip = '', now = Date.now() } = {}) {
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' });
  if (!db) return reply(503, { error: 'Feedback is unavailable right now. Try again later.' });
  let body;
  try {
    body = await readBody(req);
  } catch (e) {
    return reply(e?.status === 413 ? 413 : 400, { error: 'That message could not be read.' });
  }
  // Bots fill the hidden "website" field; pretend success and store nothing.
  if (typeof body?.website === 'string' && body.website.trim()) return reply(200, { ok: true });
  const checked = validateFeedback(body);
  if (!checked.ok)
    return reply(422, { error: 'Check the highlighted fields.', fields: checked.errors });
  if (!tableReady) {
    await db
      .prepare(
        'CREATE TABLE IF NOT EXISTS feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, kind TEXT NOT NULL, message TEXT NOT NULL, page TEXT, source TEXT, sender TEXT)',
      )
      .run();
    tableReady = true;
  }
  const sender = await hashText('urban-morphos-feedback:' + ip),
    since = new Date(now - FEEDBACK_LIMITS.windowMinutes * 60000).toISOString(),
    recent = await db
      .prepare('SELECT COUNT(*) AS n FROM feedback WHERE sender = ? AND created_at > ?')
      .bind(sender, since)
      .first();
  if ((recent?.n || 0) >= FEEDBACK_LIMITS.perWindow)
    return reply(429, {
      error: 'Thanks. You have sent several messages; try again in a few minutes.',
    });
  const v = checked.value;
  await db
    .prepare(
      'INSERT INTO feedback (created_at, name, email, kind, message, page, source, sender) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(new Date(now).toISOString(), v.name, v.email, v.kind, v.message, v.page, v.source, sender)
    .run();
  return reply(200, { ok: true });
}
