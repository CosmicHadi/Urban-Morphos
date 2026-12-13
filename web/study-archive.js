// Preserve shared geometry and result references without repeating large objects.
const secrets = new Set(['password', 'token', 'apiKey', 'credential', 'session']);
export function archiveGraph(root) {
  const seen = new WeakMap(),
    nodes = [],
    pending = [];
  const ref = (value) => {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value) && value.every((v) => v === null || typeof v !== 'object'))
      return value;
    if (seen.has(value)) return { $umRef: seen.get(value) };
    const id = nodes.length;
    seen.set(value, id);
    nodes.push(null);
    pending.push([id, value]);
    return { $umRef: id };
  };
  const entry = ref(root);
  for (let cursor = 0; cursor < pending.length; cursor++) {
    const [id, value] = pending[cursor];
    if (value instanceof Date) nodes[id] = { type: 'Date', value: value.toISOString() };
    else if (value instanceof Map)
      nodes[id] = { type: 'Map', value: [...value].map(([k, v]) => [ref(k), ref(v)]) };
    else if (value instanceof Set) nodes[id] = { type: 'Set', value: [...value].map(ref) };
    else
      nodes[id] = {
        type: Array.isArray(value) ? 'Array' : 'Object',
        value: Object.fromEntries(
          Object.entries(value)
            .filter(([k]) => !secrets.has(k))
            .map(([k, v]) => [k, ref(v)]),
        ),
      };
  }
  return { storageEncoding: 'graph-1', entry, nodes };
}
export function restoreArchiveGraph(archive) {
  if (archive?.storageEncoding !== 'graph-1') return archive;
  const nodes = archive.nodes;
  if (!Array.isArray(nodes)) throw Error('Invalid study archive.');
  const values = nodes.map((n) =>
    n.type === 'Array'
      ? []
      : n.type === 'Map'
        ? new Map()
        : n.type === 'Set'
          ? new Set()
          : n.type === 'Date'
            ? new Date(n.value)
            : {},
  );
  const ref = (v) => {
    if (v && typeof v === 'object' && Object.hasOwn(v, '$umRef')) {
      if (!Number.isInteger(v.$umRef) || v.$umRef < 0 || v.$umRef >= values.length)
        throw Error('Invalid study reference.');
      return values[v.$umRef];
    }
    return v;
  };
  nodes.forEach((n, i) => {
    const target = values[i];
    if (n.type === 'Map') n.value.forEach(([k, v]) => target.set(ref(k), ref(v)));
    else if (n.type === 'Set') n.value.forEach((v) => target.add(ref(v)));
    else if (n.type !== 'Date')
      for (const [k, v] of Object.entries(n.value)) {
        if (['__proto__', 'constructor', 'prototype'].includes(k)) continue;
        target[k] = ref(v);
      }
  });
  return ref(archive.entry);
}
