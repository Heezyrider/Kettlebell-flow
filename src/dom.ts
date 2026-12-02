type Child = Node | string | number | null | false | undefined;

/** Tiny hyperscript helper: h('button', { class: 'x', onclick: fn }, 'Label'). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: Record<string, unknown> | null,
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k in el) (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** Labelled − / value / + control with big touch targets. */
export function stepper(opts: {
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  /** What the stepper changes, for screen readers ("Rounds: decrease"). */
  label?: string;
  onChange: (v: number) => void;
}): HTMLElement {
  let value = opts.value;
  const step = opts.step ?? 1;
  const fmt = opts.format ?? String;
  const out = h('span', { class: 'stepper-value', 'aria-live': 'polite' }, fmt(value));
  const name = (what: string): string => (opts.label ? `${opts.label}: ${what}` : what);
  const set = (v: number): void => {
    const next = Math.min(opts.max, Math.max(opts.min, Math.round(v / step) * step));
    if (next === value) return;
    value = next;
    out.textContent = fmt(value);
    opts.onChange(value);
  };
  return h(
    'div',
    { class: 'stepper' },
    h('button', { type: 'button', class: 'btn stepper-btn', 'aria-label': name('decrease'), onclick: () => set(value - step) }, '−'),
    out,
    h('button', { type: 'button', class: 'btn stepper-btn', 'aria-label': name('increase'), onclick: () => set(value + step) }, '+'),
  );
}

/**
 * Inline confirmation instead of a dialog: the first tap changes the label to
 * `confirmText`; a second tap within 4 seconds runs `action`, otherwise it resets.
 */
export function confirmButton(label: string, confirmText: string, cls: string, action: () => void): HTMLButtonElement {
  let armed = 0;
  const btn = h('button', {
    type: 'button',
    class: cls,
    onclick: () => {
      if (armed) {
        clearTimeout(armed);
        armed = 0;
        action();
        return;
      }
      btn.textContent = confirmText;
      btn.classList.add('armed');
      armed = window.setTimeout(() => {
        armed = 0;
        btn.textContent = label;
        btn.classList.remove('armed');
      }, 4000);
    },
  }, label);
  return btn;
}

/** A 5-second "… · Undo" bar on the setup screens, the same pattern as in a workout. */
let toastTimer = 0;
let pendingDone: (() => void) | null = null;

/** Ends the Undo window now (the screen changed): the action stands. */
export function commitToast(): void {
  clearTimeout(toastTimer);
  document.querySelector('.toast')?.remove();
  const done = pendingDone;
  pendingDone = null;
  done?.();
}

export function undoToast(text: string, undo: () => void, done: () => void = () => {}): void {
  commitToast();
  pendingDone = done;
  const undoBtn = h('button', { type: 'button', class: 'btn' }, 'Undo');
  const bar = h('div', { class: 'toast undo', role: 'status' }, h('span', null, text), undoBtn);
  undoBtn.addEventListener('click', () => {
    clearTimeout(toastTimer);
    pendingDone = null;
    bar.remove();
    undo();
  });
  document.body.append(bar);
  undoBtn.focus({ preventScroll: true });
  toastTimer = window.setTimeout(commitToast, 5000);
}
