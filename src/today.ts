import { t } from './i18n';
/**
 * The Today screen's session dial (DESIGN.md: "The session is a dial").
 *
 * Bezel sectors are the sequence's exercises (tap one to skip it today),
 * sub-dials show rounds and rest, the numeral at six o'clock is the reps in one
 * round, and the crown on the right edge starts the workout with the
 * crown-press wind-up (M4).
 */
import { beep, unlockAudio } from './audio';
import { h } from './dom';

export interface DialStep {
  name: string;
  reps: number;
  enabled: boolean;
  /** Index of the step in the sequence (the dial only shows steps that are on). */
  index: number;
}

export interface DialOptions {
  steps: DialStep[];
  rounds: number;
  /** Rest between rounds, already formatted (e.g. "2:30"). */
  rest: string;
  /** `viaKeyboard`: refocus the sector after the re-render (never after a tap: no focus box on touch). */
  onToggle: (index: number, viaKeyboard: boolean) => void;
  onStart: () => void;
  /** After a partial day: rounds still to do. The crown shows a notch; pulling it out runs just these (user choice). */
  roundsLeft?: number;
  onStartLeft?: () => void;
  /** First workouts: the wind-up names each exercise as its sector lights, so the bezel teaches itself. */
  introduce?: boolean;
  /** Brings back every exercise skipped for the next workout (offered when nothing is left to start). */
  onRestore?: () => void;
}

const NS = 'http://www.w3.org/2000/svg';
const C = 150;
const TAU = Math.PI * 2;

function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text?: string): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

/** Point at angle `a` (0 = twelve o'clock, clockwise) on a circle of radius `r`. */
const at = (r: number, a: number): [number, number] => [C + r * Math.sin(a), C - r * Math.cos(a)];

function arc(r: number, a0: number, a1: number): string {
  const [x0, y0] = at(r, a0);
  const [x1, y1] = at(r, a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export function sessionDial(opts: DialOptions): HTMLElement {
  const n = Math.max(1, opts.steps.length);
  const gap = n > 1 ? 0.05 : 0;
  const svg = s('svg', { viewBox: '0 0 300 300', role: 'group', 'aria-label': t("Today's exercises") });

  // Minute-track ticks inside the bezel.
  for (let i = 0; i < 60; i++) {
    // Leave the bottom of the track clear for the "per round" caption.
    if (i >= 26 && i <= 34 && i % 5 !== 0) continue;
    const major = i % 5 === 0;
    const [x0, y0] = at(119, (i / 60) * TAU);
    const [x1, y1] = at(major ? 110 : 114, (i / 60) * TAU);
    svg.append(s('line', { x1: x0.toFixed(2), y1: y0.toFixed(2), x2: x1.toFixed(2), y2: y1.toFixed(2), class: `dial-tick${major ? ' major' : ''}` }));
  }

  // Bezel sectors, one per exercise.
  const sectors: SVGPathElement[] = [];
  const nums: SVGTextElement[] = [];
  opts.steps.forEach((step, i) => {
    const a0 = (i / n) * TAU + gap / 2;
    const a1 = ((i + 1) / n) * TAU - gap / 2;
    const label = step.enabled
      ? t('{name}, {reps}, in the next workout', { name: step.name, reps: t('{n} reps', { n: step.reps }) })
      : t('{name}, {reps}, skipped in the next workout', { name: step.name, reps: t('{n} reps', { n: step.reps }) });
    const toggle = (viaKeyboard = false): void => opts.onToggle(step.index, viaKeyboard);
    const hit = s('path', { d: arc(131, a0, a1), class: 'sector-hit' });
    const sector = s('path', {
      d: arc(131, a0, a1),
      class: `sector${step.enabled ? '' : ' off'}`,
      // One tab stop for the whole bezel; arrow keys move between sectors.
      tabindex: i === 0 ? 0 : -1,
      role: 'button',
      'data-step': step.index,
      'aria-pressed': String(step.enabled),
      'aria-label': label,
    });
    for (const el of [hit, sector]) el.addEventListener('click', () => toggle(false));
    sector.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggle(true);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
        const next = sectors[(i + step + sectors.length) % sectors.length];
        sector.setAttribute('tabindex', '-1');
        next.setAttribute('tabindex', '0');
        next.focus();
      }
    });
    // Reps printed on the bezel itself, like a tachymeter scale.
    // Centred on the band and turned along it, upright on both halves of the dial.
    const mid = (a0 + a1) / 2;
    const [tx, ty] = at(131, mid);
    let deg = (mid * 180) / Math.PI;
    if (deg > 90 && deg < 270) deg += 180;
    const num = s('text', {
      x: tx.toFixed(1),
      y: ty.toFixed(1),
      transform: `rotate(${deg.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)})`,
      class: `sector-num${step.enabled ? '' : ' off'}`,
    }, String(step.reps));
    svg.append(hit, sector, num);
    sectors.push(sector);
    nums.push(num);
  });

  // Sub-dials at nine and three o'clock.
  const subdial = (cx: number, value: string, caption: string, key: string): void => {
    svg.append(
      s('circle', { cx, cy: C, r: 36, class: 'subdial' }),
      s('text', { x: cx, y: C + 2, class: 'subdial-val', 'data-subdial': key }, value),
      s('text', { x: cx, y: C + 18, class: 'subdial-cap' }, caption),
    );
  };
  subdial(C - 58, String(opts.rounds), t('rounds (caption)', { n: opts.rounds }), 'rounds');
  subdial(C + 58, opts.rest, t('rest'), 'rest');

  // Reps in one round, at six o'clock.
  const perRound = opts.steps.reduce((sum, st) => sum + (st.enabled ? st.reps : 0), 0);
  svg.append(
    s('text', { x: C, y: C + 80, class: 'dial-main', 'data-dial': 'main' }, perRound ? String(perRound) : '–'),
    s('text', { x: C, y: C + 97, class: 'dial-cap', 'data-dial': 'cap' }, perRound ? t('per round') : ''),
  );

  // The hand rests at twelve: the start of the first exercise.
  const [hx, hy] = at(126, 0);
  const hand = s('line', { x1: C, y1: C, x2: hx, y2: hy, class: 'dial-hand' });
  svg.append(hand, s('circle', { cx: C, cy: C, r: 5, class: 'dial-pin' }));

  const dial = h('div', { class: 'sdial sapphire' });
  dial.append(svg);

  const anyOn = opts.steps.some((st) => st.enabled);
  const crown = h(
    'button',
    {
      type: 'button',
      class: `crown${opts.roundsLeft ? ' notched' : ''}`,
      disabled: !anyOn,
      'aria-label': t('Start workout'),
      'aria-describedby': anyOn ? (opts.roundsLeft ? 'start-line' : undefined) : 'crown-why',
    },
    h('span', { class: 'crown-knob', 'aria-hidden': 'true' }, 'Start'),
  );
  const knob = crown.firstElementChild as HTMLElement;

  let started = false;
  const start = (then: () => void): void => {
    if (started) return;
    started = true;
    // The wind-up delays the workout by half a second, so audio and speech are
    // unlocked here, inside the tap.
    unlockAudio();
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    beep(220, 40, 0.35);
    if (reduced) {
      then();
      return;
    }
    // Crown press (DESIGN.md, M4): crown in and out, then the bezel lights
    // sector by sector, 40 ms apart, then the workout opens.
    crown.classList.add('pressed');
    setTimeout(() => crown.classList.remove('pressed'), 120);
    dial.classList.add('winding');
    const on = opts.steps.map((st, i) => ({ st, i })).filter(({ st }) => st.enabled);
    // Normally 40 ms a sector; while introducing, slow enough to read each name in the centre.
    const step = opts.introduce ? 420 : 40;
    const main = svg.querySelector<SVGTextElement>('[data-dial="main"]');
    const cap = svg.querySelector<SVGTextElement>('[data-dial="cap"]');
    // The name is drawn above the hand while it sweeps.
    if (opts.introduce && main && cap) svg.append(main, cap);
    on.forEach(({ st, i }, k) =>
      setTimeout(() => {
        sectors[i].classList.add('lit');
        nums[i].classList.add('lit');
        beep(520 + k * 45, 22, 0.18);
        if (opts.introduce && main && cap) {
          // The hand sweeps to the sector being named, like setting a watch.
          hand.style.transform = `rotate(${(((i + 0.5) / n) * 360).toFixed(1)}deg)`;
          main.textContent = st.name;
          main.classList.add('flash');
          main.style.fontSize = `${Math.min(22, Math.floor(150 / (st.name.length * 0.66)))}px`;
          cap.textContent = t('{n} reps', { n: st.reps });
          cap.classList.add('flash');
        }
      }, 160 + k * step),
    );
    setTimeout(then, 160 + on.length * step + (opts.introduce ? 400 : 220));
  };
  let pulled = false;
  crown.addEventListener('click', () => {
    if (pulled) return;
    start(opts.onStart);
  });

  // After a partial day: pull the crown outward (a short swipe right) to run only the rounds left,
  // like pulling a watch crown to its second position. A press still runs the whole session.
  if (opts.roundsLeft && opts.onStartLeft) {
    const left = opts.onStartLeft;
    let x0: number | null = null;
    crown.addEventListener('pointerdown', (e) => {
      x0 = e.clientX;
      pulled = false;
      crown.setPointerCapture(e.pointerId);
    });
    crown.addEventListener('pointermove', (e) => {
      if (x0 === null) return;
      const dx = Math.max(0, Math.min(22, e.clientX - x0));
      knob.style.transition = 'none';
      knob.style.transform = `translateX(${dx}px)`;
      pulled = dx >= 16;
      crown.classList.toggle('out', pulled);
    });
    const release = (): void => {
      if (x0 === null) return;
      x0 = null;
      knob.style.transition = '';
      knob.style.transform = '';
      crown.classList.remove('out');
      if (pulled) start(left);
    };
    crown.addEventListener('pointerup', release);
    crown.addEventListener('pointercancel', () => {
      x0 = null;
      pulled = false;
      knob.style.transform = '';
    });
    // Keyboard: arrow right pulls the crown.
    crown.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        start(left);
      }
    });
  }

  // The crown comes first in the DOM so it is the first tab stop; CSS places it on the dial's edge.
  return h(
    'div',
    { class: 'dial-block' },
    h('div', { class: 'dial-wrap' }, crown, dial),
    anyOn
      ? null
      : h(
          'p',
          // The headline already says "Nothing planned": this reason is for screen readers (it describes the disabled START).
          { class: opts.onRestore ? 'crown-why sr-only' : 'crown-why', id: 'crown-why' },
          // One line of reason; "Turn all back on" stays under the list, where it always is (user choice).
          opts.onRestore ? t('Every exercise is skipped.') : t('Every exercise is skipped. Turn one on in Edit sequence.'),
        ),
  );
}

/**
 * After a bezel tap: the centre readout names the exercise for a moment ("ROWS / skipped"),
 * since the bezel itself shows only reps.
 */
export function flashDial(name: string, skipped: boolean): void {
  const main = document.querySelector<SVGTextElement>('[data-dial="main"]');
  const cap = document.querySelector<SVGTextElement>('[data-dial="cap"]');
  if (!main || !cap) return;
  const before = [main.textContent, cap.textContent];
  main.textContent = name;
  main.classList.add('flash');
  cap.classList.add('flash');
  // Fit long names ("Alternating halos") inside the minute track: about 150 units of width at that height.
  main.style.fontSize = `${Math.min(22, Math.floor(150 / (name.length * 0.66)))}px`;
  cap.textContent = skipped ? t('skipped once') : t('back in');
  window.setTimeout(() => {
    if (!main.isConnected) return;
    [main.textContent, cap.textContent] = before;
    main.classList.remove('flash');
    cap.classList.remove('flash');
    main.style.fontSize = '';
  }, 1800);
}

/** Updates a sub-dial in place (the fold-out's steppers change rounds and rest without a re-render). */
export function setSubdial(key: 'rounds' | 'rest', value: string): void {
  const el = document.querySelector(`[data-subdial="${key}"]`);
  if (el) el.textContent = value;
}
