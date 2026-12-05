import { t } from './i18n';
/** Sequence editor: add, remove, reorder exercises; reps; camera or manual; on or off for good. Changes save immediately. */
import { clear, confirmButton, h, stepper, undoToast } from './dom';
import { icon } from './icons';
import { EXERCISES, cameraByDefault, getExercise } from './exercises';
import { makeStep, saveSequences, uid, type Sequence, type Settings } from './storage';

export function renderEditor(
  root: HTMLElement,
  sequences: Sequence[],
  settings: Settings,
  seqId: string,
  onClose: (activeId: string) => void,
): void {
  const seq = sequences.find((s) => s.id === seqId) ?? sequences[0];
  const save = (): void => saveSequences(sequences);
  const list = h('div', { class: 'step-list' });
  /** Rows the user has opened stay open across re-renders (moving, switching Camera | Tap). */
  const openSteps = new WeakSet<object>();

  const renderSteps = (): void => {
    clear(list);
    if (!seq.steps.length) list.append(h('p', { class: 'muted' }, t('No exercises yet. Add one below.')));
    seq.steps.forEach((step, i) => {
      const ex = getExercise(step.exercise);
      const move = (dir: number): void => {
        const j = i + dir;
        if (j < 0 || j >= seq.steps.length) return;
        [seq.steps[i], seq.steps[j]] = [seq.steps[j], seq.steps[i]];
        save();
        renderSteps();
      };
      const select = h(
        'select',
        {
          class: 'input',
          'aria-label': t('Exercise'),
          onchange: (e: Event) => {
            const next = getExercise((e.target as HTMLSelectElement).value);
            step.exercise = next.id;
            step.reps = next.defaultReps;
            step.mode = cameraByDefault(next) ? 'camera' : 'manual';
            save();
            renderSteps();
          },
        },
        EXERCISES.map((e) => h('option', { value: e.id, selected: e.id === ex.id }, e.name)),
      );
      const canCamera = !!ex.detector;
      const camera = step.mode === 'camera' && canCamera;
      // Counting: a two-way choice, so it reads differently from the On/Off switch next to it.
      const seg = (value: 'camera' | 'manual', label: string): HTMLElement =>
        h(
          'button',
          {
            type: 'button',
            class: `btn seg${(value === 'camera') === camera ? ' on' : ''}`,
            'aria-pressed': String((value === 'camera') === camera),
            disabled: value === 'camera' && !canCamera,
            onclick: () => {
              step.mode = value;
              save();
              renderSteps();
            },
          },
          label,
        );
      const modeBtn = h('div', { class: 'segmented', role: 'group', 'aria-label': t('{name}: how reps are counted', { name: ex.name }) }, seg('camera', t('Camera')), seg('manual', t('Tap')));
      // Off here = left out of every workout until turned back on (a skip on Today lasts one workout).
      const on = step.enabled !== false;
      const onSwitch = h(
        'button',
        {
          type: 'button',
          class: `btn toggle${on ? ' on' : ''}`,
          role: 'switch',
          'aria-checked': String(on),
          'aria-label': t('{name} in workouts', { name: ex.name }),
          onclick: () => {
            step.enabled = !on;
            save();
            renderSteps();
          },
        },
        on ? t('On') : t('Off'),
      );
      const onBtn = h('label', { class: 'in-workouts' }, h('span', null, t('In workouts')), onSwitch);
      // One compact line per exercise (reps, name, how it counts); the controls fold out under it.
      // Reps are typed straight into the row, as on Today (1-99).
      const repsEl = h('input', {
        class: 'step-reps ex-reps',
        type: 'text',
        inputMode: 'numeric',
        pattern: '[0-9]*',
        maxLength: 3,
        value: String(step.reps),
        'aria-label': t('{name} reps', { name: ex.name }),
        onclick: (ev: Event) => ev.preventDefault(),
        onkeydown: (ev: KeyboardEvent) => {
          ev.stopPropagation();
          if (ev.key === 'Enter') (ev.target as HTMLInputElement).blur();
        },
        onfocus: (ev: Event) => (ev.target as HTMLInputElement).select(),
        onchange: (ev: Event) => {
          const v = Math.round(Number((ev.target as HTMLInputElement).value));
          if (Number.isFinite(v) && v >= 1) {
            step.reps = Math.min(99, v);
            save();
          }
          renderSteps();
        },
      });
      const row = h(
        'details',
        {
          class: `step-row${on ? '' : ' off'}`,
          open: openSteps.has(step),
          ontoggle: () => (row.open ? openSteps.add(step) : openSteps.delete(step)),
        },
        h(
          'summary',
          { class: 'step-sum' },
          repsEl,
          h('span', { class: 'step-name' }, ex.name),
          h('small', null, !on ? t('Off') : camera ? t('Camera') : t('Tap')),
        ),
        h(
          'div',
          { class: 'step-body' },
          select,
          h(
            'div',
            { class: 'step-controls' },
            stepper({
              value: step.reps,
              min: 1,
              max: 99,
              label: t('{name} reps', { name: ex.name }),
              onChange: (v) => {
                step.reps = v;
                repsEl.value = String(v);
                save();
              },
            }),
            modeBtn,
          ),
          onBtn,
          // Reliability is only worth a sentence where it is not simply "reliable".
          !canCamera
            ? h('small', { class: 'conf' }, t('The camera cannot count this one: tap +1 or Done.'))
            : ex.confidence !== 'high'
              ? h('small', { class: 'conf' }, t('Camera counting is fairly reliable here; +1 is there if it misses one.'))
              : null,
          h(
            'div',
            { class: 'step-actions' },
            h('button', { type: 'button', class: 'btn icon', disabled: i === 0, 'aria-label': t('Move {name} up', { name: ex.name }), onclick: () => move(-1) }, icon('up')),
            h('button', { type: 'button', class: 'btn icon', disabled: i === seq.steps.length - 1, 'aria-label': t('Move {name} down', { name: ex.name }), onclick: () => move(1) }, icon('down')),
            h(
              'button',
              {
                type: 'button',
                class: 'btn icon danger',
                'aria-label': t('Remove {name}', { name: ex.name }),
                onclick: () => {
                  const [removed] = seq.steps.splice(i, 1);
                  save();
                  renderSteps();
                  // Removing is instant, with 5 seconds to take it back (DESIGN.md, hard-to-undo actions).
                  undoToast(t('Removed {name}', { name: ex.name }), () => {
                    seq.steps.splice(Math.min(i, seq.steps.length), 0, removed);
                    save();
                    renderSteps();
                  });
                },
              },
              icon('close'),
            ),
          ),
        ),
      );
      list.append(row);
    });
  };

  const addSelect = h('select', { class: 'input', 'aria-label': t('Exercise to add') }, EXERCISES.map((e) => h('option', { value: e.id }, e.name)));

  clear(root);
  root.append(
    h(
      'main',
      { class: 'screen' },
      h(
        'header',
        { class: 'topbar' },
        h('button', { type: 'button', class: 'btn', onclick: () => onClose(seq.id) }, t('Close')),
        h('h1', null, t('Edit sequence')),
      ),
      h(
        'label',
        { class: 'card field' },
        h('span', { class: 'label' }, t('Name')),
        h('input', {
          class: 'input',
          type: 'text',
          value: seq.name,
          maxLength: 60,
          oninput: (e: Event) => {
            seq.name = (e.target as HTMLInputElement).value.trim() || t('Untitled');
            save();
          },
        }),
      ),
      list,
      h(
        'div',
        { class: 'card add-row' },
        addSelect,
        h(
          'button',
          {
            type: 'button',
            class: 'btn hand-edge',
            onclick: () => {
              seq.steps.push(makeStep(addSelect.value));
              save();
              renderSteps();
            },
          },
          t('Add exercise'),
        ),
      ),
      h(
        'div',
        { class: 'card add-row' },
        h(
          'button',
          {
            type: 'button',
            class: 'btn',
            onclick: () => {
              const copy: Sequence = JSON.parse(JSON.stringify(seq));
              copy.id = uid();
              copy.name = t('{name} copy', { name: seq.name });
              copy.steps.forEach((s) => (s.id = uid()));
              sequences.push(copy);
              save();
              renderEditor(root, sequences, settings, copy.id, onClose);
            },
          },
          t('Duplicate'),
        ),
        Object.assign(
          confirmButton(t('Delete sequence'), t('Tap again to delete "{name}"', { name: seq.name }), 'btn danger', () => {
            sequences.splice(sequences.indexOf(seq), 1);
            save();
            onClose(sequences[0].id);
          }),
          { disabled: sequences.length <= 1 },
        ),
        sequences.length <= 1 ? h('p', { class: 'muted small' }, t('This is your only sequence, so it cannot be deleted.')) : null,
      ),
    ),
  );
  renderSteps();
}
