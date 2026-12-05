import { dateText, getLang, locale, resolveLang, setLang, shortDay, t, workoutLine } from './i18n';
import './style.css';
import { audioPrefs } from './audio';
import { clear, commitToast, confirmButton, h, ratingScale, stepper, undoToast } from './dom';
import { renderEditor } from './editor';
import { getExercise } from './exercises';
import { FIREBASE } from './firebaseConfig';
import {
  DIFFICULTY_LABELS,
  EASY_RUN,
  doneToday,
  loadHistory,
  removeHistory,
  saveHistory,
  shouldSuggestRound,
  updateHistory,
  type HistoryEntry,
} from './history';
import { progressCards, type ProgressState } from './progress';
import { achievements, daysThisWeek, estimateMinutes } from './stats';
import { SyncClient, endpoints, localStateStore } from './sync';
import { clearSkips, formatTime, loadSequences, loadSettings, loadSkips, saveSequences, saveSettings, saveSkips, uid, type Sequence } from './storage';
import { icon } from './icons';
import { sessionDial, setSubdial, flashDial } from './today';
import { Workout } from './workout';

const root = document.getElementById('app') as HTMLElement;
const sequences = loadSequences();
const settings = loadSettings();
setLang(resolveLang(settings.language));
// Voices load in the background; asking once early means an Estonian voice is known by the first workout.
try {
  speechSynthesis.getVoices();
} catch {
  /* no speech */
}

function activeSequence(): Sequence {
  let seq = sequences.find((s) => s.id === settings.activeSequenceId);
  if (!seq) {
    seq = sequences[0];
    settings.activeSequenceId = seq.id;
  }
  return seq;
}

function toggle(label: string, get: () => boolean, set: (v: boolean) => void): HTMLElement {
  const btn = h(
    'button',
    {
      type: 'button',
      class: `btn toggle${get() ? ' on' : ''}`,
      role: 'switch',
      'aria-checked': String(get()),
      'aria-label': label,
      onclick: () => {
        set(!get());
        saveSettings(settings);
        btn.classList.toggle('on', get());
        btn.setAttribute('aria-checked', String(get()));
        btn.textContent = get() ? t('On') : t('Off');
      },
    },
    get() ? t('On') : t('Off'),
  );
  return h('div', { class: 'field-row' }, h('span', { class: 'label' }, label), btn);
}

function slider(label: string, min: number, max: number, step: number, value: number, fmt: (v: number) => string, onChange: (v: number) => void): HTMLElement {
  const out = h('b', null, fmt(value));
  return h(
    'label',
    { class: 'field' },
    h('span', { class: 'label' }, label, ' ', out),
    h('input', {
      type: 'range',
      min,
      max,
      step,
      value,
      style: `--ticks: ${Math.round((max - min) / step)}`,
      oninput: (e: Event) => {
        const v = Number((e.target as HTMLInputElement).value);
        out.textContent = fmt(v);
        onChange(v);
      },
    }),
  );
}

let showAllHistory = false;

/** A short note under the list when a typed rep count was out of range (then the usual hint returns). */
let repsNote = '';
let repsNoteToken = 0;
// "Don't log this" can be undone from Today: re-render when the log changes behind the screen.
window.addEventListener('kbflow-history', () => {
  if (onSetupScreen) renderSetup();
});
// "Saved, rated 4 · Change" after a workout: open that entry in the log, where rating and reps can be changed.
window.addEventListener('kbflow-open-entry', (e) => {
  const id = (e as CustomEvent<string>).detail;
  tab = 'progress';
  editingId = id;
  renderSetup();
  const row = document.querySelector<HTMLElement>(`.hist-row[data-id="${id}"]`);
  // The entry's own top (date, summary) lands just under the sticky title.
  row?.scrollIntoView({ block: 'start' });
  row?.querySelector<HTMLElement>('.btn.icon')?.focus({ preventScroll: true });
});
/** The Today fold-out stays open across re-renders (skips, typed reps). */
let adjustOpen = false;
type Tab = 'train' | 'progress' | 'settings';
let tab: Tab = 'train';
const progressState: ProgressState = { monthOffset: 0, selectedDay: null, allAchievements: false, recordsOpen: false };
let editingId: string | null = null;
let onSetupScreen = false;

/* ---------- sync with the watch ---------- */

const sync = FIREBASE.apiKey && FIREBASE.projectId ? new SyncClient(endpoints(FIREBASE.apiKey, FIREBASE.projectId), localStateStore) : null;
let syncNote = '';
let syncBusy = false;
let linkCode = '';

/** What the watch needs to run the same workout as the phone. */
function configForWatch(): unknown {
  const seq = activeSequence();
  const skips = loadSkips(seq.id);
  return {
    sequenceId: seq.id,
    sequenceName: seq.name,
    rounds: seq.rounds,
    restSec: seq.restSec,
    delaySec: settings.delaySec,
    // Training days a week: the watch counts its weekly runs against the same goal.
    weekGoal: settings.weekGoal,
    // The watch speaks and shows the phone's language.
    language: getLang(),
    // The watch runs the same next workout: exercises turned off, or skipped for this workout, are left out.
    steps: seq.steps.map((s, i) => ({ exercise: s.exercise, reps: s.reps, enabled: s.enabled !== false && !skips.has(i) })),
  };
}

let syncAgain = false;

/** Sync errors in plain words; the raw message only with counting calibration (debug) on. */
function syncProblem(e: unknown, raw: string): string {
  const offline = (e instanceof DOMException && e.name === 'AbortError') || e instanceof TypeError || !navigator.onLine;
  const plain = offline
    ? t('No connection. The log is safe on this phone and syncs when you are back online.')
    : t('Sync did not go through. The log is safe on this phone; it tries again next time the app opens.');
  return settings.debug ? `${plain} (${raw})` : plain;
}

async function runSync(): Promise<void> {
  if (!sync?.linked) return;
  if (syncBusy) {
    // A sync is already running: run once more when it ends, so nothing is missed.
    syncAgain = true;
    return;
  }
  syncBusy = true;
  const before = JSON.stringify(loadHistory());
  try {
    const merged = await sync.sync(loadHistory(), configForWatch());
    saveHistory(merged);
    syncNote = '';
    // Only redraw when the log actually changed, so an open control is not disturbed.
    if (onSetupScreen && JSON.stringify(merged) !== before) renderSetup();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    syncNote = syncProblem(e, msg);
  } finally {
    syncBusy = false;
    const el = document.getElementById('sync-status');
    if (el) el.textContent = syncStatusText();
    if (syncAgain) {
      syncAgain = false;
      void runSync();
    }
  }
}

/** While a link code is on screen, notice when the other device has used it. */
let codeWatcher = 0;
function watchLinkCode(): void {
  clearInterval(codeWatcher);
  if (!sync || !linkCode) return;
  const client = sync;
  codeWatcher = window.setInterval(() => {
    const code = linkCode;
    if (!code) {
      clearInterval(codeWatcher);
      return;
    }
    void client
      .codePending(code)
      .then((pending) => {
        if (pending || linkCode !== code) return;
        linkCode = '';
        clearInterval(codeWatcher);
        if (onSetupScreen) renderSetup();
        void runSync();
      })
      .catch(() => {});
  }, 5000);
}

/** Syncs a few seconds after the last change on the setup screen, so the watch gets the new sequence. */
let settleTimer = 0;
function syncSoon(): void {
  clearTimeout(settleTimer);
  settleTimer = window.setTimeout(() => void runSync(), 4000);
}

function syncStatusText(): string {
  if (!sync) return '';
  if (syncNote) return syncNote;
  if (!sync.linked) return t('Off. Turn it on to share the log with your watch.');
  const at = sync.lastSync;
  if (!at) return t('Not synced yet');
  const log = loadHistory();
  const fromWatch = log.filter((e) => e.source === 'watch').length;
  const time = new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  return t('Last synced {time}. {n} workouts, {watch} from the watch.', { time, n: log.length, watch: fromWatch });
}

function syncCard(): HTMLElement | null {
  if (!sync) return null;
  const client = sync;
  // Sync actions take seconds: the button says so and can't be pressed twice; an old message is cleared first.
  const guarded = (fn: () => Promise<void>, busyText = t('Working…')) => (e: Event): void => {
    const btn = e.currentTarget as HTMLButtonElement;
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = busyText;
    syncNote = '';
    void fn()
      .catch((err) => {
        syncNote = syncProblem(err, err instanceof Error ? err.message : String(err));
      })
      .then(() => {
        if (onSetupScreen) renderSetup();
      });
  };
  const codeInput = h('input', {
    class: 'input',
    type: 'text',
    inputMode: 'numeric',
    maxLength: 6,
    placeholder: t('6-digit code'),
    'aria-label': t('Link code'),
    // Join only with a whole code.
    oninput: (e: Event) => {
      const ok = /^\d{6}$/.test((e.target as HTMLInputElement).value.trim());
      const btn = (e.target as HTMLElement).parentElement?.querySelector<HTMLButtonElement>('.join-btn');
      if (btn) btn.disabled = !ok;
    },
  });

  // Joining works whether sync is on or off: a new phone enters the code the watch shows under
  // "Link a new phone" and gets the watch's whole log (this phone's own workouts are kept and merged in).
  const joinRow = h(
    'div',
    { class: 'add-row' },
    codeInput,
    h(
      'button',
      {
        type: 'button',
        class: 'btn join-btn',
        disabled: true,
        onclick: guarded(async () => {
          const ok = await client.join(codeInput.value);
          syncNote = ok ? '' : t('That code is wrong or has expired. Make a new one on the other device and try again.');
          if (ok) linkCode = '';
          await runSync();
        }, t('Joining…')),
      },
      t('Join with a code'),
    ),
  );

  return h(
    'section',
    { class: 'card' },
    h('h2', { class: 'label' }, t('Sync with watch')),
    h('p', { class: 'muted small', id: 'sync-status' }, syncStatusText()),
    client.linked
      ? [
          linkCode
            ? h(
                'div',
                { class: 'suggest' },
                h('p', null, t('On the watch: Link phone, then enter')),
                h('div', { class: 'link-code' }, linkCode),
                h('p', { class: 'muted small' }, t('Valid for 10 minutes, one use. Disappears once the watch has used it.')),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn',
                    onclick: () => {
                      linkCode = '';
                      renderSetup();
                    },
                  },
                  t('Hide code'),
                ),
              )
            : null,
          h(
            'div',
            { class: 'add-row' },
            h('button', { type: 'button', class: 'btn primary', onclick: guarded(runSync, t('Syncing…')) }, t('Sync now')),
            h(
              'button',
              {
                type: 'button',
                class: 'btn',
                onclick: guarded(async () => {
                  linkCode = await client.createCode();
                  watchLinkCode();
                }),
              },
              t('Link a device'),
            ),
            confirmButton(t('Turn off'), t('Tap again to turn off. The log stays.'), 'btn danger', () => {
              client.unlink();
              linkCode = '';
              renderSetup();
            }),
          ),
        ,
          h('p', { class: 'muted small' }, t('Code from the watch (Link a new phone)? Enter it here to join its log.')),
          joinRow,
        ]
      : [
          h(
            'button',
            {
              type: 'button',
              class: 'btn',
              onclick: guarded(async () => {
                client.enable();
                await runSync();
                linkCode = await client.createCode();
                watchLinkCode();
              }, t('Turning on…')),
            },
            t('Turn on sync'),
          ),
          joinRow,
        ],
  );
}

/* ---------- workout log ---------- */

function deleteEntry(e: HistoryEntry): void {
  removeHistory(e.id);
  // The deletion is recorded for sync at once, so a sync during the Undo window cannot bring the entry back.
  sync?.noteDeleted(e.id);
  editingId = null;
  renderSetup();
  // Keyboard and screen-reader users land on Undo, and back on the entry if they use it.
  // Undo puts it back everywhere (re-uploaded if the deletion already went out).
  undoToast(
    t('Deleted {date}', { date: shortDay(e.at) }),
    () => {
      sync?.cancelDeleted(e.id);
      saveHistory([...loadHistory(), e].sort((a, b) => a.at - b.at));
      renderSetup();
      void runSync();
      document.querySelector<HTMLElement>(`.hist-row[data-id="${e.id}"] .btn.icon`)?.focus();
    },
    () => {
      void runSync();
    },
  );
}

function changeEntry(e: HistoryEntry, patch: Partial<HistoryEntry>): void {
  updateHistory({ ...e, ...patch });
  sync?.noteEdited(e.id);
  renderSetup();
  void runSync();
}

/** What the entry's sequence would give for the rounds done: reps per exercise, skipped ones left out. */
function plannedBreakdown(e: HistoryEntry): { exercise: string; reps: number }[] {
  const seq = sequences.find((x) => x.id === e.sequenceId) ?? activeSequence();
  const totals = new Map<string, number>();
  for (const step of seq.steps) {
    if (step.enabled === false) continue;
    totals.set(step.exercise, (totals.get(step.exercise) ?? 0) + step.reps * e.rounds);
  }
  return [...totals].map(([exercise, reps]) => ({ exercise, reps }));
}

/** Local calendar date as yyyy-mm-dd, for <input type="date">. */
function dateValue(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function entryEditor(e: HistoryEntry): HTMLElement {
  return h(
    'div',
    { class: 'hist-edit' },
    h('span', { class: 'label' }, t('How hard was it?')),
    ratingScale(DIFFICULTY_LABELS.map((l) => t(l)), e.difficulty, (n) => changeEntry(e, { difficulty: n })),
    // Same row as the reps below it, so the steppers stand in one column.
    h(
      'div',
      { class: 'edit-row' },
      h('span', { class: 'edit-label' }, t('Rounds done')),
      stepper({ value: e.rounds, min: 0, max: 30, label: t('Rounds done'), onChange: (v) => changeEntry(e, { rounds: v, plannedRounds: Math.max(e.plannedRounds, v) }) }),
    ),
    e.exercises?.length
      ? h(
          'div',
          { class: 'edit-list' },
          h('h2', { class: 'label' }, t('Reps per exercise')),
          e.exercises.map((x, i) =>
            h(
              'div',
              { class: 'edit-row' },
              h('span', { class: 'edit-label' }, getExercise(x.exercise).name),
              stepper({
                value: x.reps,
                min: 0,
                max: 999,
                label: getExercise(x.exercise).name,
                onChange: (v) => {
                  const exercises = (e.exercises ?? []).map((y, j) => (j === i ? { ...y, reps: v } : y));
                  changeEntry(e, { exercises, reps: exercises.reduce((a, b) => a + b.reps, 0) });
                },
              }),
            ),
          ),
        )
      : h(
          'button',
          {
            type: 'button',
            class: 'btn',
            onclick: () => {
              // No per-exercise record for this workout (logged on the watch or before this
              // feature): start from the plan, rounds done x planned reps, and edit from there.
              const exercises = plannedBreakdown(e);
              changeEntry(e, { exercises, reps: exercises.reduce((a, b) => a + b.reps, 0) });
            },
          },
          t('Edit reps per exercise'),
        ),
    h(
      'label',
      { class: 'field-row' },
      h('span', { class: 'label' }, t('Date')),
      // The date reads like everywhere else ("Tue, Dec 1"); the phone's own date picker sits on top, invisible.
      h(
        'span',
        { class: 'date-pick input' },
        shortDay(e.at),
        h('input', {
        type: 'date',
        'aria-label': t('Date, {date}', { date: dateText(e.at, { weekday: 'long', day: 'numeric', month: 'long' }) }),
        value: dateValue(e.at),
        onchange: (ev: Event) => {
          const [y, m, d] = (ev.target as HTMLInputElement).value.split('-').map(Number);
          if (!y || !m || !d) return;
          const at = new Date(e.at);
          at.setFullYear(y, m - 1, d);
          changeEntry(e, { at: at.getTime() });
        },
      }),
      ),
    ),
    h(
      'div',
      { class: 'add-row' },
      h(
        'button',
        {
          type: 'button',
          class: 'btn',
          onclick: () => {
            editingId = null;
            renderSetup();
          },
        },
        t('Close'),
      ),
      h('button', { type: 'button', class: 'btn danger', onclick: () => deleteEntry(e) }, t('Delete workout')),
    ),
  );
}

function historyRow(e: HistoryEntry): HTMLElement {
  const date = shortDay(e.at);
  const editing = editingId === e.id;
  return h(
    'li',
    { class: 'hist-row', 'data-id': e.id },
    h('span', { class: 'hist-date' }, date, e.source === 'watch' ? icon('watch', t('from the watch')) : null),
    h('span', { class: 'hist-main' }, workoutLine(e.rounds, e.plannedRounds, e.reps, e.minutes)),
    h('span', { class: 'hist-rate' }, e.difficulty ? `${e.difficulty}/6 ${t(DIFFICULTY_LABELS[e.difficulty - 1])}` : t('not rated')),
    h(
      'button',
      {
        type: 'button',
        class: 'btn icon',
        'aria-label': t('Edit workout of {date}', { date }),
        'aria-expanded': String(editing),
        onclick: () => {
          editingId = editing ? null : e.id;
          renderSetup();
        },
      },
      icon('edit'),
    ),
    editing ? entryEditor(e) : null,
  );
}

/** Today tab header: the date, whether today is done, the streak, and the "add a round" suggestion. */
/** Today's headline: the session as planned right now, so it follows every change to rounds, rest or skips. */
function sessionLine(seq: Sequence): string {
  const skips = loadSkips(seq.id);
  const on = seq.steps.filter((st, i) => st.enabled !== false && !skips.has(i));
  if (!on.length) return t('Nothing planned');
  const minutes = estimateMinutes(
    { rounds: seq.rounds, restSec: seq.restSec, delaySec: settings.delaySec, exercises: on.length, repsPerRound: on.reduce((a, st) => a + st.reps, 0) },
    loadHistory().filter((e) => e.sequenceId === seq.id),
  );
  return `${t('{n} rounds', { n: seq.rounds })}, ${t('about {min} min', { min: minutes })}`;
}

/** "Done today", or what was done when a workout stopped early ("Done today: 1 of 2 rounds"). */
/** The short help: in Settings, and as a sheet over Today from its "?". */
function howItWorks(): HTMLElement[] {
  // Short lines under a heading per subject, so the help can be scanned, not read.
  const sec = (title: string, lines: string[], cls = 'help-sec'): HTMLElement =>
    h('section', { class: cls }, h('h3', null, title), h('ul', null, ...lines.map((l) => h('li', null, l))));
  return [
    sec(t('Camera or Tap'), [
      t('Camera: the phone counts your reps.'),
      t('Set it 2–3\u00a0m away at hip height, your whole body in the picture.'),
      t('Tap: press +1 for each rep, or Done when the set is done.'),
      t('Choose per exercise in Edit sequence. +1 always works.'),
    ]),
    sec(t('Today'), [
      t('Press START on the dial to begin.'),
      t('Tap an exercise, in the list or on the dial, to skip it in the next workout only.'),
      t('Tap a number to change the reps. Edit sequence turns an exercise off for good.'),
      t('After a partial day the crown has a notch: pull it outward to do only the rounds left.'),
    ]),
    sec(t('During a workout'), [
      t('Pale frame: counting. Orange: get into position. Red: the camera cannot see all of you.'),
      t('Rest starts by itself after each round.'),
      t('Skip, End workout and deleting a workout can be undone for 5 seconds.'),
    ]),
    sec(t('Progress'), [
      t('A day counts once a round is finished.'),
      t('A week counts when it reaches your training days a week; rest days never break your run.'),
      t('Year dial: a tick per day (raised = trained, orange = best day), an inner ring of weekly reps.'),
      t('Pale ticks: this week. Faint: days without training and older weeks. Small rings: marks you earned.'),
      t('"wk run": weeks in a row at your goal. The level meter shows this week, a column per day.'),
    ]),
    sec(t('Keys'), [t('Space +1 · S skip · U undo · Esc pause · Enter start now')], 'help-sec keys'),
  ];
}

/** "?" on Today: the help as a sheet over the screen, closed with Close or Esc. */
function openHelpSheet(back: HTMLElement): void {
  const close = (): void => {
    sheet.remove();
    document.removeEventListener('keydown', onKey);
    back.focus();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') close();
  };
  const closeBtn = h('button', { type: 'button', class: 'btn', onclick: close }, t('Close'));
  const sheet = h(
    'div',
    { class: 'help-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'help-title' },
    h('div', { class: 'help-sheet-inner' }, h('header', { class: 'topbar' }, closeBtn, h('h2', { id: 'help-title' }, t('How it works'))), h('div', { class: 'help' }, ...howItWorks())),
  );
  document.body.append(sheet);
  document.addEventListener('keydown', onKey);
  closeBtn.focus();
}

/** After a partial day (some rounds finished, fewer than planned): the rounds still to do, else 0. */
function roundsLeftToday(history: HistoryEntry[], now: number, planned: number): number {
  const todays = history.filter((e) => new Date(e.at).toDateString() === new Date(now).toDateString());
  const best = Math.max(0, ...todays.map((e) => e.rounds));
  return best > 0 && best < planned ? planned - best : 0;
}

/** Today's workouts all ended before a round was finished: not a training day (user decision). */
function startedOnly(history: HistoryEntry[], now: number): boolean {
  const todays = history.filter((e) => new Date(e.at).toDateString() === new Date(now).toDateString());
  return todays.length > 0 && todays.every((e) => e.rounds < 1);
}

function doneLine(history: HistoryEntry[], now: number): string {
  const todays = history.filter((e) => new Date(e.at).toDateString() === new Date(now).toDateString());
  if (startedOnly(history, now)) {
    const reps = todays.reduce((a, e) => a + e.reps, 0);
    return t('Started today: {n} reps', { n: reps });
  }
  const best = todays.reduce((a, e) => (e.rounds / Math.max(1, e.plannedRounds) > a.rounds / Math.max(1, a.plannedRounds) ? e : a), todays[0]);
  return !best || best.rounds >= best.plannedRounds ? t('Done today') : t('Done today: {rounds}', { rounds: t('{n} of {total} rounds', { n: best.rounds, total: best.plannedRounds }) });
}

/** Updates the headline in place (the fold-out's controls change the plan without a re-render). */
function refreshHeadline(seq: Sequence): void {
  const el = document.getElementById('today-headline');
  if (el && !el.classList.contains('done')) el.textContent = sessionLine(seq);
  const start = document.querySelector('.start-line');
  if (start) {
    const n = roundsLeftToday(loadHistory(), Date.now(), seq.rounds);
    start.textContent = t('START: {session}', { session: sessionLine(seq) }) + (n ? `. ${t('Pull the crown out for the {n} rounds left.', { n })}` : '');
  }
}

const SEEN_MARKS = 'kbflow.seenMarks.v1';
/** Set once the dial's skip has been used or pointed out: the one-time hint never shows again. */
const DIAL_HINT = 'kbflow.dialHint.v1';

/** Marks earned since they were last shown, kept for the rest of that day: the surprise moment for a mark. */
function newMarks(history: HistoryEntry[], now: number): string[] {
  const earned = achievements(history, settings.weekGoal).filter((a) => a.earnedAt !== undefined);
  let seen: Record<string, number> | null = null;
  try {
    seen = JSON.parse(localStorage.getItem(SEEN_MARKS) ?? 'null');
  } catch {
    seen = null;
  }
  // First run: everything earned so far counts as already seen.
  const first = !seen;
  const map: Record<string, number> = seen ?? {};
  // Only a mark earned today is news; one that arrives with an older log (a new phone, a sync) is not.
  const todayStr = new Date(now).toDateString();
  for (const a of earned) if (!(a.id in map)) map[a.id] = !first && new Date(a.earnedAt as number).toDateString() === todayStr ? now : 0;
  try {
    localStorage.setItem(SEEN_MARKS, JSON.stringify(map));
  } catch {
    /* private mode: no announcement */
  }
  const today = new Date(now).toDateString();
  return earned.filter((a) => map[a.id] && new Date(map[a.id]).toDateString() === today).map((a) => a.name).slice(0, 3);
}

function todayHead(seq: Sequence): HTMLElement {
  const history = loadHistory();
  const now = Date.now();
  const last = history[history.length - 1];
  const suggest = shouldSuggestRound(history, seq.id, seq.rounds) && settings.suggestionDismissedAt !== last?.id;
  const today = doneToday(history, now);
  const date = shortDay(now);
  // The headline is the session itself (DESIGN.md: no guilt framing); "Done today" only once it is true.
  const session = sessionLine(seq);
  return h(
    'header',
    { class: 'today-head' },
    h('span', { class: 'today-date' }, date, h('br'), t('This week: {days}', { days: t('{n} of {total} days', { n: daysThisWeek(history, now), total: settings.weekGoal }) })),
    h('h1', { id: 'today-headline', class: today ? (startedOnly(history, now) ? 'done started' : roundsLeftToday(history, now, seq.rounds) ? 'done partial' : 'done') : '' }, today ? doneLine(history, now) : session),
    // Once something is done today, START still runs the whole session: say so (user decision).
    today
      ? h(
          'p',
          { class: 'muted small start-line', id: 'start-line' },
          t('START: {session}', { session }),
          ((n) => (n ? `. ${t('Pull the crown out for the {n} rounds left.', { n })}` : ''))(roundsLeftToday(history, now, seq.rounds)),
        )
      : null,
    ((marks) => (marks.length ? h('p', { class: 'new-mark' }, h('i', { class: 'ach-mark', 'aria-hidden': 'true' }), t('New marks: {list}', { count: marks.length, list: marks.join(', ') })) : null))(newMarks(history, now)),
    suggest &&
      h(
        'div',
        { class: 'suggest' },
        h('span', null, t('Your last {n} workouts felt easy. Go to {r} rounds? ', { n: EASY_RUN, r: seq.rounds + 1 })),
        h(
          'span',
          { class: 'suggest-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'btn link',
              onclick: () => {
                seq.rounds += 1;
                saveSequences(sequences);
                renderSetup();
              },
            },
            t('Add a round'),
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn link quiet-link',
              onclick: () => {
                settings.suggestionDismissedAt = last?.id;
                saveSettings(settings);
                renderSetup();
              },
            },
            t('Not now'),
          ),
        ),
      ),
  );
}

/** Progress tab: the full log, newest first. */
function logCard(): HTMLElement | null {
  const history = loadHistory();
  // An empty log has no card: Progress already says there are no workouts yet.
  if (!history.length) return null;
  const sorted = history.slice().sort((a, b) => a.at - b.at);
  const shown = (showAllHistory ? sorted : sorted.slice(-5)).reverse();
  return h(
    'section',
    { class: 'card' },
    h('h2', { class: 'label' }, t('Log')),
    history.length
      ? h('ul', { class: 'hist-list' }, shown.map(historyRow))
      : null,
    history.length > 5 || showAllHistory
      ? h(
          'button',
          {
            type: 'button',
            class: 'btn',
            onclick: () => {
              showAllHistory = !showAllHistory;
              renderSetup();
            },
          },
          showAllHistory ? t('Show recent only') : t('Show all {n}', { n: history.length }),
        )
      : null,
  );
}

function renderSetup(): void {
  onSetupScreen = true;
  const seq = activeSequence();
  const edit = (id: string, onClose?: () => void): void => {
    onSetupScreen = false;
    // Skips point at step positions: keep them unless the exercises or their order changed.
    const shape = (): string => JSON.stringify((sequences.find((x) => x.id === id)?.steps ?? []).map((st) => st.exercise));
    const before = shape();
    const scrollBack = window.scrollY;
    commitToast();
    renderEditor(root, sequences, settings, id, (activeId) => {
      commitToast();
      if (activeId !== id || shape() !== before) clearSkips();
      settings.activeSequenceId = activeId;
      onClose?.();
      saveSettings(settings);
      renderSetup();
      window.scrollTo(0, scrollBack);
      void runSync();
    });
    window.scrollTo(0, 0);
  };

  const facingBtn = (value: 'user' | 'environment', label: string): HTMLElement =>
    h(
      'button',
      {
        type: 'button',
        class: `btn seg${settings.facing === value ? ' on' : ''}`,
        'aria-pressed': String(settings.facing === value),
        onclick: () => {
          settings.facing = value;
          saveSettings(settings);
          renderSetup();
        },
      },
      label,
    );

  const tabButton = (id: Tab, label: string): HTMLElement =>
    h(
      'button',
      {
        type: 'button',
        class: `tab${tab === id ? ' on' : ''}`,
        'aria-current': tab === id ? 'page' : undefined,
        onclick: () => {
          commitToast();
          tab = id;
          renderSetup();
          window.scrollTo(0, 0);
        },
      },
      label,
    );

  // Exercises on in the sequence (the editor turns them off for good); a tap here skips one for the next workout only.
  const skips = loadSkips(seq.id);
  const shown = seq.steps.map((st, i) => ({ st, i })).filter(({ st }) => st.enabled !== false);
  const offForGood = seq.steps.length - shown.length;
  const toggleStep = (i: number, from: 'list' | 'dial', viaKeyboard: boolean): void => {
    if (skips.has(i)) skips.delete(i);
    else skips.add(i);
    saveSkips(seq.id, skips);
    // The bezel skip is hidden after the first workouts (user choice); the first skip from the list
    // points to it once, right under the tapped row (user choice). It retires only once it was on screen.
    let hinted = true;
    try {
      hinted = localStorage.getItem(DIAL_HINT) !== null;
      if (from === 'dial') localStorage.setItem(DIAL_HINT, '1');
    } catch {
      /* no storage: no hint */
    }
    renderSetup();
    if (!hinted && from === 'list' && skips.has(i)) showDialHint(i);
    if (from === 'dial') flashDial(getExercise(seq.steps[i].exercise).name, skips.has(i));
    // Keep keyboard focus on what was just toggled; after a tap, focus nothing (no focus box on touch).
    if (viaKeyboard) document.querySelector<HTMLElement | SVGElement>(from === 'list' ? `.ex-pick[data-step="${i}"]` : `.sector[data-step="${i}"]`)?.focus();
  };

  /** "You can also tap the dial to skip." under the row just skipped; seen = retired for good. */
  const showDialHint = (i: number): void => {
    const item = document.querySelector(`.ex-pick[data-step="${i}"]`)?.closest('li');
    if (!item) return;
    const hint = h('li', { class: 'dial-hint' }, h('span', { role: 'status' }, t('You can also tap the dial to skip.')));
    item.after(hint);
    // One instruction at a time: the standing line under the list steps aside while the hint shows.
    const standing = document.querySelector<HTMLElement>('.list-hint');
    if (standing) standing.hidden = true;
    // Bring it up clear of the tab bar; it counts as seen only once it is above the bar.
    hint.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      try {
        localStorage.setItem(DIAL_HINT, '1');
      } catch {
        /* no storage */
      }
      window.setTimeout(() => {
        hint.remove();
        if (standing) standing.hidden = false;
      }, 5000);
    }, { rootMargin: '0px 0px -88px 0px', threshold: 1 });
    seen.observe(hint);
  };

  /** Reps typed straight into the Today list are saved to the sequence, so they stay for next time. */
  const setReps = (i: number, raw: string): void => {
    const v = Math.round(Number(raw));
    if (!Number.isFinite(v) || v < 1) {
      repsNote = t('Reps: 1 to 99.');
      renderSetup();
      return;
    }
    repsNote = v > 99 ? t('Set to 99, the most per exercise.') : '';
    seq.steps[i].reps = Math.min(99, v);
    saveSequences(sequences);
    renderSetup();
    // Clear only this note: a newer one, even with the same words, keeps its own 3 s.
    const token = ++repsNoteToken;
    if (repsNote)
      window.setTimeout(() => {
        if (token !== repsNoteToken) return;
        repsNote = '';
        if (onSetupScreen) renderSetup();
      }, 3000);
  };

  const startWorkout = (startRound = 1): void => {
    onSetupScreen = false;
    // The workout runs without today's skips; afterwards they all come back.
    const plan: Sequence = { ...seq, steps: seq.steps.map((st, i) => (skips.has(i) ? { ...st, enabled: false } : st)) };
    new Workout(
      root,
      plan,
      settings,
      () => {
        clearSkips();
        renderSetup();
        // Back from a workout: Today opens at its top, with the result headline in view. Leaving the
        // workout steps back in the browser history, which would otherwise restore the old scroll position.
        history.scrollRestoration = 'manual';
        window.scrollTo(0, 0);
        window.setTimeout(() => window.scrollTo(0, 0), 60);
        void runSync();
      },
      startRound,
    );
  };

  const onCount = shown.filter(({ i }) => !skips.has(i)).length;
  const left = roundsLeftToday(loadHistory(), Date.now(), seq.rounds);

  const helpBtn = h('button', { type: 'button', class: 'btn help-btn today-help', 'aria-label': t('How it works') }, '?');
  helpBtn.addEventListener('click', () => {
    commitToast();
    openHelpSheet(helpBtn);
  });
  const train = (): (HTMLElement | null)[] => [
    todayHead(seq),
    sessionDial({
      steps: shown.map(({ st, i }) => ({ name: getExercise(st.exercise).name, reps: st.reps, enabled: !skips.has(i), index: i })),
      rounds: seq.rounds,
      rest: formatTime(seq.restSec),
      onToggle: (i, viaKeyboard) => toggleStep(i, 'dial', viaKeyboard),
      // The first workouts name each exercise during the wind-up (user choice); afterwards it is quick.
      introduce: loadHistory().filter((e) => e.rounds > 0).length < 3,
      onStart: () => startWorkout(),
      roundsLeft: left || undefined,
      // Pulling the crown continues the day: "Round 2 of 5" (user choice).
      onStartLeft: left ? () => startWorkout(seq.rounds - left + 1) : undefined,
      onRestore: skips.size
        ? () => {
            clearSkips();
            renderSetup();
          }
        : undefined,
    }),
    helpBtn,
    // First three workouts only (in case the first one goes unread); afterwards it lives in How it works.
    loadHistory().length < 3
      ? h('p', { class: 'tip' }, t('Prop the phone 2–3\u00a0m away at hip height, so your whole body is in the picture, head to feet. Turn the volume up.'))
      : null,
    h(
      'div',
      { class: 'seq-line' },
      h('b', { title: seq.name }, seq.name),
      h('span', null, t('{on} of {total} exercises', { on: onCount, total: shown.length }) + (offForGood ? t(', {n} turned off in the sequence', { n: offForGood }) : '')),
    ),
    h(
      'ul',
      { class: 'ex-list', 'aria-label': t('Exercises. Tap one to skip it for the next workout.') },
      shown.map(({ st, i }) => {
        const ex = getExercise(st.exercise);
        const on = !skips.has(i);
        return h(
          'li',
          { class: `ex-item${on ? '' : ' off'}` },
          // Tap the number to type new reps; Enter or leaving the field saves them to the sequence.
          h('input', {
            class: 'ex-reps',
            type: 'text',
            inputMode: 'numeric',
            pattern: '[0-9]*',
            maxLength: 3,
            value: String(st.reps),
            'aria-label': t('{name} reps', { name: ex.name }),
            onfocus: (e: Event) => (e.target as HTMLInputElement).select(),
            onkeydown: (e: KeyboardEvent) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') {
                (e.target as HTMLInputElement).value = String(st.reps);
                (e.target as HTMLInputElement).blur();
              }
            },
            onchange: (e: Event) => setReps(i, (e.target as HTMLInputElement).value),
          }),
          h(
            'button',
            {
              type: 'button',
              class: `ex-pick${on ? '' : ' off'}`,
              'aria-pressed': String(on),
              'data-step': i,
              // detail 0 = keyboard (Enter/Space), so focus is kept only then.
              onclick: (e: MouseEvent) => toggleStep(i, 'list', e.detail === 0),
            },
            h('span', { class: 'ex-name' }, ex.name),
            h('small', null, on ? (st.mode === 'camera' && ex.detector ? t('Camera') : t('Tap')) : t('Skipped')),
          ),
        );
      }),
    ),
    // Under the list, so the rows never move under the finger when the first skip makes it appear (user choice).
    skips.size > 0
      ? h(
          'button',
          {
            type: 'button',
            class: 'btn link restore',
            onclick: () => {
              clearSkips();
              renderSetup();
            },
          },
          t('Turn all back on'),
        )
      : null,
    h('p', { class: 'muted small list-hint', role: 'status' }, repsNote || t('Tap a number to change reps. Tap an exercise to skip it once.')),
    h(
      'details',
      { class: 'adjust', open: adjustOpen, ontoggle: (e: Event) => (adjustOpen = (e.target as HTMLDetailsElement).open) },
      h('summary', null, t('Rounds, rest and sequence')),
      h(
        'div',
        { class: 'adjust-body' },
        h(
          'div',
          { class: 'field-row' },
          h('span', { class: 'label' }, t('Rounds')),
          stepper({
            value: seq.rounds,
            min: 1,
            max: 30,
            label: t('Rounds'),
            onChange: (v) => {
              seq.rounds = v;
              saveSequences(sequences);
              setSubdial('rounds', String(v));
              refreshHeadline(seq);
            },
          }),
        ),
        slider(t('Rest between rounds'), 30, 300, 15, seq.restSec, formatTime, (v) => {
          seq.restSec = v;
          saveSequences(sequences);
          setSubdial('rest', formatTime(v));
          refreshHeadline(seq);
        }),
        slider(t('Countdown before each exercise'), 3, 10, 1, settings.delaySec, (v) => `${v} s`, (v) => {
          settings.delaySec = v;
          saveSettings(settings);
          refreshHeadline(seq);
        }),
        h(
          'div',
          { class: 'add-row' },
          h(
            'select',
            {
              class: 'input',
              'aria-label': t('Sequence'),
              onchange: (e: Event) => {
                settings.activeSequenceId = (e.target as HTMLSelectElement).value;
                saveSettings(settings);
                renderSetup();
              },
            },
            sequences.map((sq) => h('option', { value: sq.id, selected: sq.id === seq.id }, sq.name)),
          ),
          h('button', { type: 'button', class: 'btn link', onclick: () => edit(seq.id) }, t('Edit sequence')),
          h(
            'button',
            {
              type: 'button',
              class: 'btn link quiet-link',
              onclick: () => {
                const fresh: Sequence = { id: uid(), name: t('New sequence'), steps: [], rounds: 3, restSec: 120 };
                sequences.push(fresh);
                saveSequences(sequences);
                edit(fresh.id, () => {
                  // Left empty: don't keep a blank "New sequence" in the list.
                  if (fresh.steps.length > 0) return;
                  sequences.splice(sequences.indexOf(fresh), 1);
                  saveSequences(sequences);
                  if (settings.activeSequenceId === fresh.id) settings.activeSequenceId = seq.id;
                });
              },
            },
            t('New sequence'),
          ),
        ),
      ),
    ),
  ];

  const progress = (): (HTMLElement | null)[] => [...progressCards(loadHistory(), Date.now(), progressState, renderSetup, settings.weekGoal), logCard()];

  const settingsTab = (): (HTMLElement | null)[] => [
      h(
        'section',
        { class: 'card' },
        // The app's language: Automatic follows the phone.
        h(
          'div',
          { class: 'field-row' },
          h('span', { class: 'label', id: 'lang-label' }, t('Language')),
          h(
            'select',
            {
              class: 'input',
              'aria-labelledby': 'lang-label',
              onchange: (e: Event) => {
                settings.language = (e.target as HTMLSelectElement).value as 'auto' | 'en' | 'et';
                saveSettings(settings);
                setLang(resolveLang(settings.language));
                renderSetup();
                syncSoon();
              },
            },
            h('option', { value: 'auto', selected: (settings.language ?? 'auto') === 'auto' }, t('Automatic')),
            h('option', { value: 'en', selected: settings.language === 'en' }, 'English'),
            h('option', { value: 'et', selected: settings.language === 'et' }, 'Eesti'),
          ),
        ),
        h('div', { class: 'field-row' }, h('span', { class: 'label' }, t('Camera')), h('div', { class: 'segmented' }, facingBtn('user', t('Front (camera)')), facingBtn('environment', t('Back (camera)')))),
        settings.facing === 'user' ? toggle(t('Mirror front camera'), () => settings.mirror, (v) => (settings.mirror = v)) : null,
        toggle(t('Voice announcements'), () => settings.voice, (v) => (settings.voice = audioPrefs.voice = v)),
        toggle(t('Beeps'), () => settings.beep, (v) => (settings.beep = audioPrefs.beep = v)),
        h(
          'div',
          { class: 'field-row' },
          h('span', { class: 'label', id: 'goal-label' }, t('Training days a week')),
          stepper({
            value: settings.weekGoal,
            min: 1,
            max: 7,
            label: t('Training days a week'),
            onChange: (v) => {
              settings.weekGoal = v;
              saveSettings(settings);
            },
          }),
        ),
        h('p', { class: 'muted small' }, t('A week counts towards your weeks in a row when it reaches this many training days. Rest days never break it.')),
      ),
      h(
        'details',
        { class: 'adjust how' },
        h('summary', null, t('How it works')),
        h(
          'div',
          { class: 'adjust-body help' },
          ...howItWorks(),
        ),
      ),
      h(
        'details',
        { class: 'adjust' },
        h('summary', null, t('Advanced')),
        h(
          'div',
          { class: 'adjust-body' },
          toggle(t('Counting calibration (live signal and thresholds)'), () => settings.debug, (v) => (settings.debug = v)),
          h('p', { class: 'muted small' }, t('Build {b}', { b: __BUILD__ })),
        ),
      ),
    syncCard(),

  ];

  clear(root);
  root.append(
    h(
      'main',
      { class: `screen tab-${tab}` },
      tab === 'train' ? null : h('header', { class: 'topbar' }, h('h1', null, tab === 'progress' ? t('Progress') : t('Settings'))),
      tab === 'train' ? train() : tab === 'progress' ? progress() : settingsTab(),
    ),
    h('nav', { class: 'tabbar' }, tabButton('train', t('Today')), tabButton('progress', t('Progress')), tabButton('settings', t('Settings'))),
  );
}

// Pull the watch's workouts when the app opens or comes back to the front, and
// publish the current sequence for the watch when it is put away.
void runSync();
document.addEventListener('visibilitychange', () => {
  // Only when coming to the front: a request started while going to the background gets frozen.
  if (document.visibilityState === 'visible') void runSync();
});
root.addEventListener('click', () => onSetupScreen && syncSoon());
root.addEventListener('change', () => onSetupScreen && syncSoon());

audioPrefs.voice = settings.voice;
audioPrefs.beep = settings.beep;
renderSetup();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  });
}
