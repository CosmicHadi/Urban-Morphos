import test from 'node:test';
import assert from 'node:assert/strict';
import { feedbackResponse, validateFeedback } from '../backend/feedback.js';

// A small in-memory stand-in for the D1 database methods the handler uses.
function fakeDb() {
  const rows = [];
  return {
    rows,
    prepare(sql) {
      let args = [];
      return {
        bind(...a) {
          args = a;
          return this;
        },
        async run() {
          if (sql.startsWith('INSERT')) {
            const [created_at, name, email, kind, message, page, source, sender] = args;
            rows.push({ created_at, name, email, kind, message, page, source, sender });
          }
          return { success: true };
        },
        async first() {
          const [sender, since] = args;
          return { n: rows.filter((r) => r.sender === sender && r.created_at > since).length };
        },
      };
    },
  };
}
const good = {
  name: '  Sara   Ahmed ',
  email: 'Sara@Example.com',
  kind: 'idea',
  message: 'Please add a CSV export for hourly street values.',
  consent: true,
  page: 'Solar & Shade · Urban Morphos',
  source: 'web',
};
const post = (body) =>
  new Request('https://urban-morphos.pages.dev/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

test('feedback validation cleans valid input and names every invalid field', () => {
  const ok = validateFeedback(good);
  assert.equal(ok.ok, true);
  assert.equal(ok.value.name, 'Sara Ahmed');
  assert.equal(ok.value.email, 'sara@example.com');
  const bad = validateFeedback({ name: '', email: 'no-at-sign', kind: 'spam', message: 'hi' });
  assert.equal(bad.ok, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['consent', 'email', 'kind', 'message', 'name']);
  assert.equal(validateFeedback({ ...good, message: 'x'.repeat(2001) }).ok, false);
});

test('feedback is stored once, rejects bad input, and never echoes stored data', async () => {
  const db = fakeDb();
  const r = await feedbackResponse(post(good), db, { ip: '1.2.3.4' });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  assert.equal(db.rows.length, 1);
  assert.equal(db.rows[0].email, 'sara@example.com');
  assert.notEqual(db.rows[0].sender, '1.2.3.4');
  const invalid = await feedbackResponse(post({ ...good, consent: false }), db, { ip: '1.2.3.4' });
  assert.equal(invalid.status, 422);
  assert.ok((await invalid.json()).fields.consent);
  assert.equal(db.rows.length, 1);
  assert.equal((await feedbackResponse(new Request('https://x/api/feedback'), db)).status, 405);
  assert.equal((await feedbackResponse(post(good), null)).status, 503);
});

test('feedback drops bot submissions and limits repeated sending', async () => {
  const db = fakeDb();
  const bot = await feedbackResponse(post({ ...good, website: 'http://spam' }), db, { ip: 'b' });
  assert.equal(bot.status, 200);
  assert.equal(db.rows.length, 0);
  for (let i = 0; i < 5; i++)
    assert.equal((await feedbackResponse(post(good), db, { ip: 'same' })).status, 200);
  assert.equal((await feedbackResponse(post(good), db, { ip: 'same' })).status, 429);
  assert.equal((await feedbackResponse(post(good), db, { ip: 'other' })).status, 200);
});
