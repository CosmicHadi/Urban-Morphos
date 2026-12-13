import test from 'node:test';
import assert from 'node:assert/strict';
import { StreetHistory } from '../web/street-history.js';
import { streetTemplate, streetStats, streetSVG } from '../web/street.js';

test('street element edits can be undone and redone without changing earlier snapshots', () => {
  const initial = streetTemplate(),
    history = new StreetHistory(initial),
    edited = structuredClone(initial);
  edited[0].width = 4;
  history.commit(edited);
  edited.reverse();
  history.commit(edited);
  edited.pop();
  history.commit(edited);
  assert.equal(history.canUndo, true);
  assert.equal(history.undo().length, initial.length);
  assert.equal(history.undo().at(0).width, 4);
  const restored = history.undo();
  assert.deepEqual(restored, initial);
  assert.equal(history.canUndo, false);
  restored[0].width = 12;
  assert.equal(history.redo()[0].width, 4);
  const final = history.redo();
  assert.equal(final.at(-1).width, 4);
  assert.equal(history.redo().length, initial.length - 1);
  assert.equal(history.canRedo, false);
});

test('new edits replace redo history; unchanged edits preserve it', () => {
  const initial = streetTemplate(),
    history = new StreetHistory(initial),
    edited = structuredClone(initial);
  edited[0].width = 5;
  history.commit(edited);
  history.undo();
  history.commit(initial);
  assert.equal(history.canRedo, true);
  const walking = streetTemplate('walking');
  history.commit(walking);
  assert.equal(history.canRedo, false);
  assert.deepEqual(history.undo(), initial);
  assert.deepEqual(history.redo(), walking);
});

test('restoring a width edit restores the width budget and vector drawing', () => {
  const initial = streetTemplate(),
    history = new StreetHistory(initial),
    edited = structuredClone(initial);
  edited[0].width += 3;
  history.commit(edited);
  assert.equal(streetStats(edited).fits, false);
  const restored = history.undo();
  assert.equal(streetStats(restored).fits, true);
  assert.equal(streetSVG(restored).svg, streetSVG(initial).svg);
  history.commit([]);
  assert.equal(streetStats([]).total, 0);
  assert.deepEqual(history.undo(), initial);
});
