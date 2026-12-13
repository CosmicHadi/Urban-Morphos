import { escapeHTML as esc } from './research-contract.js';
import { createEvidenceBundle, archiveEvidence } from './evidence-bundle.js';
import { download } from './map-export-ui.js';
export function setupEvidenceRecords(container, state, result, tell) {
  const root = document.createElement('details');
  root.className = 'evidence-record-panel';
  root.innerHTML =
    '<summary>Private analysis archive</summary><p>Preserve the exact loaded geometry, boundary, question, inputs, results and method versions. Archived evidence is immutable and protected by your current password; it is not an editable project.</p><div class="comparison-actions"><button data-evidence-archive ' +
    (!result ? 'disabled' : '') +
    '>Archive evidence</button><button data-evidence-download ' +
    (!result ? 'disabled' : '') +
    '>Download evidence bundle</button><button data-evidence-list>Browse archive</button></div><p data-evidence-status role="status"></p><div data-evidence-listing></div>';
  container.append(root);
  if (document.documentElement.dataset.access === 'public') {
    root.querySelector('[data-evidence-archive]').disabled = true;
    root.querySelector('[data-evidence-list]').disabled = true;
    root.querySelector('[data-evidence-status]').textContent =
      'Private server archives stay protected while temporary password-free review is enabled. The current study bundle can still be downloaded.';
  }
  let request = null;
  const q = (s) => root.querySelector(s),
    status = (s) => {
      if (root.isConnected) q('[data-evidence-status]').textContent = s;
    };
  q('[data-evidence-download]').onclick = () =>
    download(
      JSON.stringify(createEvidenceBundle(state, result), null, 2),
      'urban-morphos-evidence.json',
      'application/json',
    );
  q('[data-evidence-archive]').onclick = async (e) => {
    request?.abort();
    request = new AbortController();
    e.target.disabled = true;
    status('Writing an immutable private record…');
    try {
      const r = await archiveEvidence(createEvidenceBundle(state, result), request.signal);
      status('Archived · SHA-256 ' + r.sha256.slice(0, 16) + '…');
    } catch (e) {
      if (e.name !== 'AbortError') status(e.message);
    } finally {
      if (root.isConnected) e.target.disabled = false;
    }
  };
  q('[data-evidence-list]').onclick = async () => {
    request?.abort();
    request = new AbortController();
    status('Reading your private archive…');
    try {
      const r = await fetch('/api/research-records', { signal: request.signal }),
        data = await r.json();
      if (!r.ok) throw Error(data.error);
      if (!root.isConnected) return;
      q('[data-evidence-listing]').innerHTML = data.records
        .map(
          (r) =>
            '<button data-evidence-id="' +
            esc(r.id) +
            '"><strong>' +
            esc(r.label || r.city) +
            '</strong><span>' +
            esc(r.date?.slice(0, 10)) +
            '</span></button>',
        )
        .join('');
      status(
        data.records.length +
          ' archived analysis records' +
          (data.truncated ? ' · first100shown' : ''),
      );
      root.querySelectorAll('[data-evidence-id]').forEach(
        (b) =>
          (b.onclick = async () => {
            try {
              const r = await fetch('/api/research-records?id=' + b.dataset.evidenceId),
                data = await r.json();
              if (!r.ok) throw Error(data.error);
              download(
                JSON.stringify(data, null, 2),
                'urban-morphos-evidence-' + b.dataset.evidenceId.slice(0, 8) + '.json',
                'application/json',
              );
            } catch (e) {
              tell(e.message);
            }
          }),
      );
    } catch (e) {
      if (e.name !== 'AbortError') status(e.message);
    }
  };
  return {
    destroy() {
      request?.abort();
      root.remove();
    },
  };
}
