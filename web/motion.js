// Interface motion: entrance of steps and tabs, sliding tab indicators, the completed-step tick,
// sliding side panels, a loading bar, count-up summary numbers and short confirmation messages.
// Presentation only: no analysis state is read or changed. Styles live in motion.css.
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const visible = (el) => !!el && !el.hidden && el.getClientRects().length > 0;
const twoFrames = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));

/** Restart a one-off CSS animation class on an element and remove it when it ends. */
export function play(el, cls) {
  if (!el || reduced()) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  const end = (e) => {
    if (e.target !== el) return;
    el.classList.remove(cls);
    el.removeEventListener('animationend', end);
  };
  el.addEventListener('animationend', end);
}

let toastEl = null,
  toastTimer = 0;
/** A short confirmation message that slides up from the bottom and fades away. */
export function toast(text) {
  toastEl?.remove();
  clearTimeout(toastTimer);
  const t = document.createElement('div');
  t.className = 'um-toast';
  t.setAttribute('role', 'status');
  t.textContent = text;
  document.body.append(t);
  toastEl = t;
  toastTimer = setTimeout(() => {
    t.classList.add('out');
    setTimeout(() => t.remove(), 320);
  }, 2000);
}

/** Slide side panels out (then hide them) or back in. */
export function slidePanels(panels, hide, done = () => {}) {
  const side = (el) => (el.getBoundingClientRect().left < innerWidth / 2 ? 'left' : 'right');
  if (hide) {
    const shown = panels.filter(visible);
    const finish = () => {
      panels.forEach((el) => {
        el.classList.remove('um-leave-left', 'um-leave-right');
        el.style.setProperty('display', 'none', 'important');
      });
      done();
    };
    if (reduced() || !shown.length) return finish();
    shown.forEach((el) => el.classList.add('um-leave-' + side(el)));
    setTimeout(finish, 230);
  } else {
    panels.forEach((el) => el.style.removeProperty('display'));
    done();
    panels.filter(visible).forEach((el) => play(el, 'um-arrive-' + side(el)));
  }
}

// Regions whose content changes when a step or tab is chosen.
const REGIONS =
  '#sidebar, #info-panel, #workflow-workspace, #context-workspace, #street-section-workspace, .solar-horology, #designer-inspector';
const CARDS = 'article, .reference-card, [class$="-card"], [class*="-card "]';
function enterRegions() {
  if (reduced()) return;
  document.querySelectorAll(REGIONS).forEach((region) => {
    if (!visible(region)) return;
    play(region, 'um-enter');
    const picked = [];
    for (const el of region.querySelectorAll(CARDS)) {
      if (picked.length >= 10) break;
      if (!visible(el) || picked.some((p) => p.contains(el))) continue;
      picked.push(el);
    }
    picked.forEach((el, i) => {
      el.style.setProperty('--um-i', String(i));
      play(el, 'um-stagger');
    });
  });
}

// Button groups with a sliding indicator behind the selected item.
const GROUPS = [
  '.research-section-nav',
  '#research-tool-nav > div:not(.research-family-tools)',
  '#research-tool-nav > .research-family-tools',
  '.designer-map-toolbar',
];
const ACTIVE = ":scope > :is(.on, [aria-current='page'], [aria-pressed='true']):not(.um-indicator)";
// The groups are redrawn when the user navigates, so each indicator remembers where it was
// and slides on from there.
const lastLook = new Map();
function placeIndicator(box, key) {
  let ind = box.querySelector(':scope > .um-indicator');
  if (!ind) {
    ind = document.createElement('span');
    ind.className = 'um-indicator';
    ind.setAttribute('aria-hidden', 'true');
    box.prepend(ind);
    box.classList.add('um-indicated');
    const previous = lastLook.get(key);
    if (previous && !reduced()) {
      Object.assign(ind.style, previous);
      void ind.offsetWidth;
      box.classList.add('um-animate');
    }
  }
  const active = [...box.querySelectorAll(ACTIVE)].find(visible);
  if (!active || !visible(box)) {
    ind.style.opacity = '0';
    return;
  }
  // Read the selected button's own look with the indicator styling switched off.
  box.classList.add('um-measure');
  box.classList.remove('um-ready');
  const cs = getComputedStyle(active),
    look = {
      background: cs.backgroundColor,
      boxShadow: cs.boxShadow,
      borderRadius: cs.borderRadius,
      borderBottomWidth: cs.borderBottomWidth,
      borderBottomColor: cs.borderBottomColor,
    };
  box.classList.add('um-ready');
  void box.offsetWidth;
  box.classList.remove('um-measure');
  // Step tabs: the sub-tab row overlaps their lower edge, so the underline sits under the label.
  let height = active.offsetHeight;
  if (box.matches('.research-section-nav')) {
    const range = document.createRange();
    range.selectNodeContents(active);
    const text = range.getBoundingClientRect(),
      top = active.getBoundingClientRect().top;
    if (text.height) height = Math.min(height, Math.ceil(text.bottom - top) + 9);
  }
  const place = Object.assign({}, look, {
    width: active.offsetWidth + 'px',
    height: height + 'px',
    transform: `translate(${active.offsetLeft}px, ${active.offsetTop}px)`,
    opacity: '1',
  });
  Object.assign(ind.style, place);
  lastLook.set(key, place);
  if (!box.classList.contains('um-animate')) twoFrames(() => box.classList.add('um-animate'));
}

let doneSteps = null;
function popCompletedSteps() {
  const done = new Set(
    [...document.querySelectorAll('.research-section-nav button.done')].map(
      (b) => b.dataset.researchSection,
    ),
  );
  if (doneSteps)
    for (const id of done)
      if (!doneSteps.has(id))
        play(
          document.querySelector(`.research-section-nav [data-research-section="${id}"]`),
          'um-pop',
        );
  doneSteps = done;
}

// Headline numbers count up once when a site summary appears or changes.
const shownValues = new Map();
function countUp(el, target, text) {
  const decimals = (text.split('.')[1] || '').length,
    grouped = text.includes(','),
    format = (v) =>
      grouped
        ? v.toLocaleString('en-US', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          })
        : v.toFixed(decimals),
    start = performance.now();
  const step = (now) => {
    if (!el.isConnected) return;
    const k = Math.min(1, (now - start) / 600),
      eased = 1 - Math.pow(1 - k, 3);
    el.textContent = k < 1 ? format(target * eased) : text;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function countSummaryNumbers() {
  if (reduced()) return;
  document.querySelectorAll('#info-panel .reference-metric strong').forEach((el) => {
    if (el.dataset.umFinal || !visible(el)) return;
    const text = el.textContent.trim(),
      label = el.parentElement?.querySelector('span')?.textContent || '';
    el.dataset.umFinal = text;
    if (!/^-?[\d,]*\.?\d+$/.test(text) || shownValues.get(label) === text) return;
    shownValues.set(label, text);
    countUp(el, Number(text.replace(/,/g, '')), text);
  });
}

/** Install interface motion once for the workspace. */
export function setupMotion() {
  if (document.body.dataset.umMotion) return;
  document.body.dataset.umMotion = 'on';
  const progress = document.createElement('div');
  progress.className = 'um-progress';
  progress.setAttribute('aria-hidden', 'true');
  document.body.append(progress);
  const root = document.getElementById('workspace') || document.body,
    options = {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'aria-current', 'aria-pressed', 'hidden', 'disabled'],
    };
  let queued = false;
  const refresh = () => {
    queued = false;
    observer.disconnect();
    try {
      GROUPS.forEach((sel) =>
        document.querySelectorAll(sel).forEach((box) => placeIndicator(box, sel)),
      );
      popCompletedSteps();
      countSummaryNumbers();
      progress.classList.toggle(
        'on',
        [
          ...document.querySelectorAll(
            '.research-progress:not([hidden]), #workspace .analysis-pending, #workspace .orientation-map-loading',
          ),
        ].some(visible),
      );
    } finally {
      observer.takeRecords();
      observer.observe(root, options);
    }
  };
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(refresh);
  };
  // Mutation callbacks run before the next paint, so a redrawn tab bar never flashes without its indicator.
  const observer = new MutationObserver(() => refresh());
  observer.observe(root, options);
  addEventListener('resize', schedule);
  document.addEventListener('urban-theme', schedule);
  document.addEventListener('urban-research-update', schedule);
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-research-section], [data-research-tool], .platform-next'))
      twoFrames(() => {
        enterRegions();
        countSummaryNumbers();
      });
  });
  schedule();
}
