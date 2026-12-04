/**
 * Line icons (DESIGN.md, Icons): 24px grid, 1.5px stroke, square caps,
 * currentColor. They replace the emoji the app used to show.
 */
const PATHS = {
  pause: 'M8 5v14M16 5v14',
  play: 'M7 5l12 7-12 7z',
  skip: 'M5 5l9 7-9 7zM18 5v14',
  check: 'M4 12.5l5 5L20 6.5',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  watch: 'M8 6V2.5h8V6M8 18v3.5h8V18M6 8a2 2 0 012-2h8a2 2 0 012 2v8a2 2 0 01-2 2H8a2 2 0 01-2-2zM12 9v3l2 1.5',
  up: 'M6 14l6-6 6 6',
  down: 'M6 10l6 6 6-6',
  close: 'M6 6l12 12M18 6L6 18',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  camera: 'M3 8h4l2-3h6l2 3h4v11H3zM12 10.5a3 3 0 100 6 3 3 0 000-6z',
  tap: 'M9 11V5.5a1.5 1.5 0 013 0V11M12 10V8.5a1.5 1.5 0 013 0V12M15 11a1.5 1.5 0 013 0v3.5a6 6 0 01-6 6h-1a5 5 0 01-4-2L4.5 15a1.5 1.5 0 012.3-2L9 15',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, label?: string): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `icon icon-${name}`);
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else {
    svg.setAttribute('aria-hidden', 'true');
  }
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}
