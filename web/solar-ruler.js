import { seasonalDays } from './shade-engine.js';
import { civilLabel } from './solar-time.js';
export function setupSolarRuler(state) {
  const ruler = document.createElement('section');
  ruler.className = 'solar-horology';
  ruler.setAttribute('aria-label', 'Solar-time ruler');
  ruler.innerHTML =
    '<div class="solar-presets"></div><output></output><div class="solar-ruler-track"><svg viewBox="0 0 600 32" preserveAspectRatio="none" aria-label="Completed pedestrian shade curve"></svg><input type="range" min="6" max="18" step="0.5" value="12" aria-label="Local apparent solar time"></div><span>LAST</span>';
  document.getElementById('workspace').append(ruler);
  let frame = 0;
  const input = ruler.querySelector('input'),
    output = ruler.querySelector('output'),
    presets = ruler.querySelector('.solar-presets');
  const apply = () => {
    frame = 0;
    document.getElementById('study-hour').value = input.value;
    document.getElementById('study-hour').dispatchEvent(new Event('input'));
  };
  input.oninput = () => {
    state.scrubbing = true;
    if (!frame) frame = requestAnimationFrame(apply);
  };
  input.onchange = () => {
    state.scrubbing = false;
    if (frame) cancelAnimationFrame(frame);
    apply();
  };
  function update() {
    ruler.hidden =
      !state.loaded ||
      state.researchSection !== 'environment' ||
      ['shade', 'street', 'context'].includes(state.program);
    if (ruler.hidden) return;
    const year = Number(state.date.slice(0, 4));
    presets.innerHTML = seasonalDays(year)
      .map(
        (d) =>
          '<button data-ruler-date="' +
          d.date +
          '" class="' +
          (state.date === d.date ? 'on' : '') +
          '">' +
          d.label +
          '</button>',
      )
      .join('');
    presets.querySelectorAll('button').forEach(
      (b) =>
        (b.onclick = () => {
          document.getElementById('study-date').value = b.dataset.rulerDate;
          document.getElementById('study-date').dispatchEvent(new Event('change'));
        }),
    );
    input.value = String(state.hour);
    output.textContent =
      String(Math.floor(state.hour)).padStart(2, '0') +
      ':' +
      (state.hour % 1 ? '30' : '00') +
      ' LAST · ' +
      civilLabel(state.date, state.hour, state.study);
    const r = state.latestShadeStudy?.result,
      chart = ruler.querySelector('svg');
    chart.innerHTML =
      r && r.date === state.date
        ? '<path d="' +
          r.times
            .map(
              (t, i) =>
                (i ? 'L' : 'M') + ((t.hour - 6) / 12) * 600 + ',' + (30 - (r.atTime[i] || 0) * 28),
            )
            .join(' ') +
          '" stroke="#ff5a5a" stroke-width="1.5" fill="none"/>'
        : '';
  }
  document.addEventListener('urban-research-update', update);
  update();
  return {
    update,
    destroy() {
      ruler.remove();
      document.removeEventListener('urban-research-update', update);
    },
  };
}
