/**
 * Dashboard-style dial, the same instrument the watch app draws: a 270° arc
 * open at the bottom, fine scale marks inside it and a red marker.
 *   reps(done, target) - one block per target rep, lit as reps are done
 *   timer(fraction)    - a continuous arc that drains from full (1) to empty (0)
 */
const NS = 'http://www.w3.org/2000/svg';
const SWEEP = 270;

export interface Gauge {
  el: SVGSVGElement;
  reps(done: number, target: number): void;
  timer(fraction: number): void;
}

function ring(radius: number, cls: string): SVGCircleElement {
  const c = document.createElementNS(NS, 'circle');
  c.setAttribute('cx', '50');
  c.setAttribute('cy', '50');
  c.setAttribute('r', String(radius));
  // pathLength 360 lets dash lengths be written in degrees; the arc starts bottom-left.
  c.setAttribute('pathLength', '360');
  c.setAttribute('transform', 'rotate(135 50 50)');
  c.setAttribute('class', cls);
  return c;
}

export function createGauge(): Gauge {
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', '0 0 100 100');
  el.setAttribute('class', 'gauge');
  el.setAttribute('aria-hidden', 'true');

  const track = ring(46, 'g-track');
  const lit = ring(46, 'g-lit');
  const ticks = ring(41, 'g-ticks');
  ticks.setAttribute('stroke-dasharray', `${Array(54).fill('0.5 4.5').join(' ')} 0.5 89.5`);
  const marker = document.createElementNS(NS, 'line');
  marker.setAttribute('x1', '90');
  // Inner end inside the scale, outer end within the band: it never sticks out past the arc.
  marker.setAttribute('x2', '98');
  marker.setAttribute('y1', '50');
  marker.setAttribute('y2', '50');
  marker.setAttribute('class', 'g-marker');
  el.append(track, ticks, lit, marker);

  const point = (deg: number): void => marker.setAttribute('transform', `rotate(${135 + deg} 50 50)`);

  return {
    el,
    reps(done, target) {
      const n = Math.min(60, Math.max(1, Math.round(target)));
      const d = Math.min(n, Math.max(0, Math.round(done)));
      const seg = SWEEP / n;
      const gap = n > 30 ? 0.8 : 2;
      const block = `${seg - gap} ${gap}`;
      track.setAttribute('stroke-dasharray', `${Array(n).fill(block).join(' ')} 0 ${360 - SWEEP}`);
      lit.setAttribute('stroke-dasharray', `${Array(d).fill(block).join(' ')} 0 ${360 - d * seg}`.trim());
      point(d * seg);
      marker.style.visibility = '';
    },
    timer(fraction) {
      const f = Math.min(1, Math.max(0, fraction));
      track.setAttribute('stroke-dasharray', `${SWEEP} ${360 - SWEEP}`);
      lit.setAttribute('stroke-dasharray', `${SWEEP * f} ${360 - SWEEP * f}`);
      point(SWEEP * f);
      // The draining ring is the hand: a marker at its end would read as a double tick.
      marker.style.visibility = 'hidden';
    },
  };
}
