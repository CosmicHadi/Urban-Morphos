export function openChartDetail(svg, { title = 'Graph detail', note = '' } = {}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'analysis-chart-detail';
  dialog.setAttribute('aria-label', title);
  const header = document.createElement('header'),
    heading = document.createElement('h2'),
    close = document.createElement('button');
  heading.textContent = title;
  close.textContent = 'Close';
  close.onclick = () => dialog.close();
  header.append(heading, close);
  const viewport = document.createElement('div');
  viewport.className = 'chart-detail-viewport';
  const copy = svg.cloneNode(true);
  copy.removeAttribute('tabindex');
  copy.setAttribute('role', 'img');
  copy.style.cssText = 'width:100%;height:100%;max-height:70vh;overflow:hidden';
  const vb = (svg.getAttribute('viewBox') || '0 0 900 500').split(/[ ,]+/).map(Number);
  if (vb[2] > 0 && vb[3] > 0)
    viewport.style.height =
      Math.min(innerHeight * 0.66, ((Math.min(1100, innerWidth * 0.94) - 44) * vb[3]) / vb[2]) +
      'px';
  viewport.append(copy);
  const description = document.createElement('p');
  description.textContent = note;
  dialog.append(header, viewport, description);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}
