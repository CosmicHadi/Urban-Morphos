// Finite timelines hold their final sample. Restart is an explicit user action.
export function advancePlayback(value, end, step = 1) {
  const limit = Math.max(0, Number(end) || 0),
    current = Math.max(0, Math.min(limit, Number(value) || 0));
  const next = Math.min(limit, current + Math.max(0, Number(step) || 0));
  return { value: next, complete: next >= limit };
}
export const restartPlayback = (value, end) =>
  Number(value) >= Number(end) ? 0 : Math.max(0, Number(value) || 0);
