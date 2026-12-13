import { APP_VERSION, ensureStudyProtocol } from './research-contract.js';
export function createEvidenceBundle(state, result) {
  return {
    schema: 'urban-morphos-evidence-3',
    application: 'Urban Morphos',
    version: APP_VERSION,
    createdAt: new Date().toISOString(),
    protocol: structuredClone(ensureStudyProtocol(state)),
    input: {
      study: structuredClone(state.study),
      boundary: structuredClone(state.boundary),
      features: structuredClone(state.data.features),
      metadata: structuredClone(state.data.metadata || {}),
      date: state.date,
    },
    result: structuredClone(result),
    scope:
      'Selected-site analysis; source support is not accuracy or complete real-world coverage.',
  };
}
export async function archiveEvidence(bundle, signal) {
  const r = await fetch('/api/research-records', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bundle),
    signal,
  });
  const data = await r.json();
  if (!r.ok)
    throw Error(data.error || 'Evidence archive unavailable. Download your bundle instead.');
  return data;
}
