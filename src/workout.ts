import { t, voiceLang } from './i18n';
/**
 * Workout screen: the state machine that walks through a sequence, plus its UI.
 *
 *   loading -> intro -> active -> (intro -> active)* -> rest (starts by itself) -> intro ...
 *                                                       \-> finished (after the last round)
 *
 * The camera stays on the whole time; overlays simply cover it.
 */
import { doneBeep, goBeep, repBeep, speak, stopSpeaking, tickBeep, unlockAudio } from './audio';
import { clear, h, stepper, ratingScale, undoToast } from './dom';
import { exerciseHint, exerciseName, getExercise, type Detector, type ExerciseDef, type Landmark } from './exercises';
import { createFigure } from './figure';
import { icon } from './icons';
import { createGauge, type Gauge } from './gauge';
import { DIFFICULTY_LABELS, addHistory, loadHistory, type HistoryEntry } from './history';
import { PoseEngine, WakeLock } from './pose';
import { RepCounter } from './repCounter';
import { clamp, formatTime, saveSettings, uid, type Sequence, type Settings, type Step, spokenDuration } from './storage';

type Phase = 'loading' | 'intro' | 'active' | 'transition' | 'rest' | 'finished';

/** Body must be missing this long mid-set before the warning appears. */
const WARN_AFTER_MS = 1200;
/** Lost this long (after the warning), the counting screen offers Count by hand right there. */
const OFFER_HAND_AFTER_MS = 8000;
/** Help shows by itself during the first workouts; afterwards the "?" brings it back. */
const GUIDED_WORKOUTS = 3;

/**
 * Skeleton colours. White = in position and being measured, amber = not in
 * position, red = joints missing. Green is reserved for the flash on a
 * counted rep, so it never suggests more certainty than there is.
 */
// Mirrors --text / --hand / --red in style.css (canvas needs resolved colours).
const SKELETON = { ok: '#F1E7D2', hold: '#FF7C0D', lost: '#F14F43' };

/** Idle time before an unattended workout pauses and lets go of the camera and screen. */
const IDLE_MS = 10 * 60 * 1000;

export class Workout {
  private seq: Sequence;
  private phase: Phase = 'loading';
  private round = 1;
  private stepIdx = 0;
  private reps = 0;
  private totalReps = 0;
  /** Reps done per exercise id over the whole workout; editable on the finish screen. */
  private doneBy = new Map<string, number>();
  private roundsDone = 0;
  /** Rounds that count: a round where every exercise was skipped is not a round done (user decision). */
  private roundsCounted = 0;
  /** Reps at the start of the current round, to tell whether anything was done in it. */
  private roundStartReps = 0;
  /** The round just ended had every exercise skipped: no rest, no next round, the finish screen instead. */
  private skippedRound = false;
  /** Rounds finished earlier today, before a crown pull: shown in the count, not logged again. */
  private offset = 0;
  private recorded = false;
  private paused = false;
  private startedAt = performance.now();

  private timerMs = 0;
  private onTimer: (() => void) | null = null;
  private lastTick = performance.now();
  private interval = 0;
  private transitionTimeout = 0;

  private counter: RepCounter | null = null;
  private detector: Detector | null = null;
  private lostSince: number | null = null;
  private track: 'lost' | 'hold' | 'ok' | null = null;

  private engine: PoseEngine;
  private wake = new WakeLock();
  private stopFigure: (() => void) | null = null;

  // DOM
  private el: HTMLElement;
  private stage: HTMLElement;
  private overlay = h('div', { class: 'overlay', hidden: true });
  private pauseLayer = h('div', { class: 'overlay pause-layer', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pause-title' });
  private hudRound = h('div', { class: 'hud-round' });
  private hudName = h('div', { class: 'hud-name' });
  /** Offered on the counting screen when the camera has not seen you for a while. */
  /** When the offer is on, the red label itself is the button ("Not in view / tap to count by hand"). */
  private offering = false;
  private trackLabel = '';
  /** When the offer clock started: the first moment the warning showed (after the grace period). */
  private offerSince: number | null = null;
  /** One line of guidance on the counting screen, first workouts only. */
  private guide = h('p', { class: 'guide', hidden: true }, t('Pale frame: counting · orange: get in position · red: step back'));
  private helpBtn = h('button', { type: 'button', class: 'btn help-btn', 'aria-label': t('How it works'), onclick: () => this.openHelp() }, '?');
  private showHelp = false;
  private guided = loadHistory().filter((e) => e.rounds > 0).length < GUIDED_WORKOUTS;
  private repsEl = h('span', { class: 'reps-now' }, '0');
  private targetEl = h('span', { class: 'reps-target' });
  private modeTag = h('div', { class: 'mode-tag' });
  /** Per-direction tally for exercises that have one (halos). */
  private tallyEl = h('div', { class: 'tally', hidden: true });
  private tally: Record<string, number> = {};
  /** "Skipped Rows · Undo", shown for a few seconds after Skip. */
  private undoEl = h('div', { class: 'undo', hidden: true, role: 'status' });
  private undoTimeout = 0;
  /** Set by "Count by hand" while loading: the camera never counts in this workout. */
  private forceManual = false;
  /** No red alarm before this time (performance.now()): the user is walking back to their spot. */
  private graceUntil = 0;
  /** When the pause sheet opened, and the timer that turns its "Paused" button into "Resume". */
  private pausedAt = 0;
  private resumeSwap: number | undefined;
  /** Exercises whose placement hint has been spoken this session. */
  private hinted = new Set<string>();
  private debugEl = h('div', { class: 'debug', hidden: true });
  private debugUpdate: ((raw: number | null) => void) | null = null;
  private timerEl: HTMLElement | null = null;
  private timerGauge: Gauge | null = null;
  private timerTotalMs = 1;
  private repGauge = createGauge();
  private plusBtn: HTMLButtonElement;
  private skipBtn: HTMLButtonElement;
  private doneBtn: HTMLButtonElement;
  private pauseBtn: HTMLButtonElement;

  constructor(
    root: HTMLElement,
    sequence: Sequence,
    private settings: Settings,
    private onExit: () => void,
    /** After a partial day the crown pull starts here ("Round 2 of 5"); earlier rounds are already logged. */
    startRound = 1,
  ) {
    this.round = startRound;
    this.roundsDone = startRound - 1;
    this.roundsCounted = startRound - 1;
    this.offset = startRound - 1;
    this.seq = JSON.parse(JSON.stringify(sequence)) as Sequence;
    // Exercises switched off on the setup screen are left out of this workout.
    this.seq.steps = this.seq.steps.filter((s) => s.enabled !== false);

    const video = h('video', { class: 'cam', playsInline: true, muted: true, autoplay: true });
    video.setAttribute('playsinline', '');
    const canvas = h('canvas', { class: 'cam skeleton' });
    this.stage = h('div', { class: 'stage' }, video, canvas);
    this.engine = new PoseEngine(video, canvas);
    this.engine.onFrame = (lm, aspect, time) => this.handleFrame(lm, aspect, time);

    this.pauseBtn = h('button', { type: 'button', class: 'btn bar-btn', onclick: () => this.setPaused(true) }, icon('pause'), h('small', null, t('Pause')));
    this.skipBtn = h('button', { type: 'button', class: 'btn bar-btn', onclick: () => this.skip() }, icon('skip'), h('small', null, t('Skip exercise')));
    this.doneBtn = h('button', { type: 'button', class: 'btn bar-btn done', hidden: true, onclick: () => this.doneByHand() }, icon('check'), h('small', null, t('Done')));
    this.plusBtn = h('button', { type: 'button', class: 'btn bar-btn plus', onclick: () => this.addRep() }, '+1');

    this.el = h(
      'main',
      { class: 'workout', 'data-phase': 'loading', tabindex: -1, 'aria-label': t('Workout') },
      this.stage,
      h('div', { class: 'hud-top' }, this.hudRound, this.hudName),
      // The left/right tally sits inside the gauge, under "OF 5", so it moves with the gauge on every screen.
      h('div', { class: 'counter' }, this.repGauge.el, h('div', { class: 'counter-inner' }, this.repsEl, this.targetEl, this.tallyEl)),
      this.guide,
      this.modeTag,
      this.helpBtn,
      this.debugEl,
      this.overlay,
      this.pauseLayer,
      this.undoEl,
      h('div', { class: 'bar' }, this.skipBtn, this.pauseBtn, this.doneBtn, this.plusBtn),
    );
    clear(root);
    root.append(this.el);

    this.interval = window.setInterval(() => this.tick(), 100);
    this.modeTag.addEventListener('click', () => this.offering && this.countByHand());
    this.modeTag.addEventListener('keydown', (e) => {
      if (this.offering && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        this.countByHand();
      }
    });
    document.addEventListener('keydown', this.onKey);
    document.addEventListener('pointerdown', this.onActivity, true);
    document.addEventListener('keydown', this.onActivity, true);
    history.pushState({ kbWorkout: true }, '');
    window.addEventListener('popstate', this.onBack);
    void this.boot();
  }

  /** Android Back or a swipe: pause the workout (or stay on the finish screen) rather than leave the app. */
  private onBack = (): void => {
    if (this.phase === 'loading') {
      this.exit();
      return;
    }
    history.pushState({ kbWorkout: true }, '');
    if (this.phase !== 'finished' && !this.paused) this.setPaused(true);
  };

  /* ---------- lifecycle ---------- */

  private onKey = (e: KeyboardEvent): void => {
    // Keys for a laptop or a keyboard: Space +1, S skip, U undo, Esc pause/resume, Enter starts now.
    if (e.code === 'Escape') {
      if (this.phase === 'finished' || this.phase === 'loading') return;
      e.preventDefault();
      this.setPaused(!this.paused);
      return;
    }
    if (this.paused) return;
    // A focused control keeps Space and Enter for itself.
    if ((e.target as Element | null)?.closest?.('button, input, select, textarea, summary, [role="button"]')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      this.addRep();
    } else if (e.code === 'KeyS') {
      this.skip();
    } else if (e.code === 'KeyU' && !this.undoEl.hidden) {
      this.undoEl.querySelector<HTMLButtonElement>('.btn')?.click();
    } else if (e.code === 'Enter') {
      if (this.phase === 'intro') this.beginActive();
      else if (this.phase === 'rest') this.nextRound();
    }
  };

  /** Starts the camera and loads the pose model. Called from the Start tap. */
  private async boot(): Promise<void> {
    unlockAudio();
    void this.wake.enable();
    this.applyMirror();
    const status = h('p', { class: 'ov-sub' }, t('Step 1 of 2: starting the camera…'));
    const byHand = h(
      'button',
      {
        type: 'button',
        class: 'btn big',
        hidden: true,
        onclick: () => {
          this.forceManual = true;
          this.startIntro(0);
        },
      },
      t('Count by hand'),
    );
    this.showOverlay(
      h('h2', { class: 'ov-title' }, t('Getting ready')),
      status,
      h('p', { class: 'ov-sub tip' }, t('Prop the phone 2–3\u00a0m away at hip height, so your whole body is in the picture. Turn the volume up.')),
      byHand,
      h('button', { type: 'button', class: 'btn big', onclick: () => this.exit() }, t('Back')),
    );
    // A slow network or camera: offer to go on without it.
    window.setTimeout(() => {
      if (this.phase === 'loading') byHand.hidden = false;
    }, 8000);
    let problem = '';
    try {
      await this.engine.startCamera(this.settings.facing);
    } catch (e) {
      problem = cameraProblem(e);
    }
    if (!problem) {
      status.textContent = t('Step 2 of 2: loading the rep counter (the first time needs the internet)…');
      try {
        await this.engine.loadModel();
        this.engine.start();
      } catch (e) {
        problem = this.settings.debug
          ? t('Counting by camera did not load ({err}).', { err: errText(e) })
          : t('Counting by camera did not load: it needs the internet once to download. Check your connection, or count by hand.');
      }
    }
    if (this.phase !== 'loading') return; // user left meanwhile
    if (!problem) {
      this.startIntro(0);
      return;
    }
    this.showOverlay(
      h('h2', { class: 'ov-title' }, t('Camera not available')),
      h('p', { class: 'ov-sub' }, t('{problem} Tap +1 for each rep, or Done to move on.', { problem })),
      // Grey with an orange edge: filled orange belongs to START, the intro's Start now and +1.
      h('button', { type: 'button', class: 'btn big hand-edge', onclick: () => this.startIntro(0) }, t('Count by hand')),
      h('button', { type: 'button', class: 'btn big', onclick: () => this.exit() }, t('Back')),
    );
  }

  private exit(): void {
    this.phase = 'finished';
    clearInterval(this.interval);
    clearTimeout(this.transitionTimeout);
    document.removeEventListener('keydown', this.onKey);
    window.removeEventListener('popstate', this.onBack);
    document.removeEventListener('pointerdown', this.onActivity, true);
    document.removeEventListener('keydown', this.onActivity, true);
    if ((history.state as { kbWorkout?: boolean } | null)?.kbWorkout) history.back();
    this.stopFigure?.();
    stopSpeaking();
    this.engine.dispose();
    this.wake.disable();
    this.onExit();
  }

  private applyMirror(): void {
    this.stage.classList.toggle('mirror', this.settings.facing === 'user' && this.settings.mirror);
  }

  /* ---------- helpers ---------- */

  private get step(): Step {
    return this.seq.steps[this.stepIdx];
  }

  private get exercise(): ExerciseDef {
    return getExercise(this.step.exercise);
  }

  private cameraCounts(step: Step): boolean {
    return !this.forceManual && step.mode === 'camera' && !!getExercise(step.exercise).detector && this.engine.modelReady && this.engine.cameraReady;
  }

  private showOverlay(...content: (Node | string | null | false)[]): void {
    this.stopFigure?.();
    this.stopFigure = null;
    this.timerEl = null;
    this.timerGauge = null;
    clear(this.overlay);
    this.overlay.append(h('div', { class: 'ov-inner' }, ...content));
    this.overlay.hidden = false;
    // Each screen opens at its top: the overlay is reused, so the last screen's scroll would carry over.
    this.overlay.scrollTop = 0;
    // Move focus to the new screen's title so keyboard and screen-reader users keep their place.
    const title = this.overlay.querySelector<HTMLElement>('.ov-title, .ov-kicker');
    if (title) {
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
    }
  }

  private hideOverlay(): void {
    this.stopFigure?.();
    this.stopFigure = null;
    this.timerEl = null;
    this.timerGauge = null;
    this.overlay.hidden = true;
    clear(this.overlay);
  }

  private setTimer(seconds: number, done: () => void): void {
    this.timerMs = seconds * 1000;
    this.timerTotalMs = Math.max(1, this.timerMs);
    this.onTimer = done;
    this.lastTick = performance.now();
  }

  private clearTimer(): void {
    this.onTimer = null;
  }

  /** Last tap, key or rep: an abandoned workout must not keep the camera and screen on. */
  private lastActivity = performance.now();
  private asleep = false;
  private onActivity = (): void => {
    this.lastActivity = performance.now();
  };

  /** After 10 idle minutes: counting pauses; paused or finished, the camera and the screen lock are let go. */
  private checkIdle(now: number): void {
    const idle = now - this.lastActivity;
    if (idle < IDLE_MS || this.asleep || this.phase === 'loading') return;
    if (this.phase === 'active' && !this.paused) this.setPaused(true);
    if (this.paused || this.phase === 'finished') {
      this.asleep = true;
      this.engine.detecting = false;
      this.engine.stopCamera();
      this.wake.disable();
    }
  }

  /** Back from an idle sleep: camera and screen lock again (when the camera was in use). */
  private wakeUp(): void {
    this.lastActivity = performance.now();
    if (!this.asleep) return;
    this.asleep = false;
    void this.wake.enable();
    if (!this.forceManual) void this.engine.startCamera(this.settings.facing).catch(() => {});
  }

  private tick(): void {
    const now = performance.now();
    this.checkIdle(now);
    const dt = now - this.lastTick;
    this.lastTick = now;
    if (this.paused || !this.onTimer) return;
    const before = Math.ceil(this.timerMs / 1000);
    this.timerMs -= dt;
    const after = Math.ceil(this.timerMs / 1000);
    if (this.timerMs <= 0) {
      const done = this.onTimer;
      this.onTimer = null;
      done();
      return;
    }
    if (after !== before && after <= 3) tickBeep();
    this.renderTimer();
  }

  private renderTimer(): void {
    if (!this.timerEl) return;
    const sec = Math.max(0, Math.ceil(this.timerMs / 1000));
    this.timerEl.textContent = this.phase === 'rest' ? formatTime(sec) : t('Starts in {n} s', { n: sec });
    this.timerGauge?.timer(this.timerMs / this.timerTotalMs);
  }

  private updateHud(): void {
    const n = this.seq.steps.length;
    this.hudRound.textContent = t('Round {n} of {total}', { n: this.round, total: this.seq.rounds });
    this.hudRound.title = t('Exercise {n} of {total}', { n: this.stepIdx + 1, total: n });
    this.el.dataset.phase = this.phase;
    this.hudName.textContent = this.exercise.name;
    this.repsEl.textContent = String(this.reps);
    this.targetEl.textContent = t('of {n}', { n: this.step.reps });
    this.repGauge.reps(this.reps, this.step.reps);
    const playing = this.phase === 'active';
    this.plusBtn.disabled = !playing;
    this.skipBtn.disabled = !(playing || this.phase === 'intro');
    this.doneBtn.hidden = !(playing && !this.counter);
  }

  /* ---------- intro overlay ---------- */

  private startIntro(idx: number): void {
    this.phase = 'intro';
    this.stepIdx = idx;
    this.reps = 0;
    this.counter = null;
    this.detector = null;
    this.tally = {};
    this.tallyEl.hidden = true;
    this.debugEl.hidden = true;
    // No pose inference behind the overlay: saves battery and keeps the countdown smooth.
    this.engine.detecting = false;
    this.engine.clearCanvas();
    delete this.el.dataset.track;
    this.updateHud();
    this.renderIntro();
    const ex = this.exercise;
    // The placement hint is spoken the first time an exercise comes up: nobody reads 16px text from the mat.
    const v = voiceLang();
    const hint = this.cameraCounts(this.step) && !this.hinted.has(ex.id) ? ` ${exerciseHint(ex, v)}` : '';
    this.hinted.add(ex.id);
    const name = exerciseName(ex, v);
    const reps = t('{n} reps', { n: this.step.reps }, v);
    speak(`${idx === 0 ? t('Round {n}. ', { n: this.round }, v) : ''}${t('{name}, {reps}.', { name, reps }, v)}${hint}`, v);
    this.setTimer(this.settings.delaySec, () => this.beginActive());
  }

  private renderIntro(): void {
    const ex = this.exercise;
    const step = this.step;
    const fig = createFigure(ex.id);
    const camera = this.cameraCounts(step);
    const next = this.seq.steps[this.stepIdx + 1];
    const timer = h('div', { class: 'ov-starts' });
    const introDial = createGauge();
    this.showOverlay(
      h('div', { class: 'ov-kicker' }, t('Round {n} of {total}, exercise {i} of {count}', { n: this.round, total: this.seq.rounds, i: this.stepIdx + 1, count: this.seq.steps.length })),
      // The longest word sets the size, so a long single word ("KÄTEKÕVERDUS") always fits the width.
      h('h2', { class: 'ov-title intro', style: `--word: ${Math.max(...ex.name.split(/\s+/).map((w) => w.length))}` }, ex.name),
      h(
        'div',
        { class: 'ov-row' },
        fig.el,
        h(
          'div',
          { class: 'ov-side' },
          // The dial shows the reps; the ring draining is the countdown (user choice A).
          h('div', { class: 'dial small' }, introDial.el, h('div', { class: 'ov-reps' }, h('b', null, step.reps), h('span', null, t('reps (caption)', { n: step.reps })))),
          timer,
        ),
      ),
      h('p', { class: 'ov-sub' }, camera ? t('The camera counts. {hint}', { hint: ex.hint }) : t('Tap +1 for each rep, or Done. Change reps under Pause.')),
      h('p', { class: 'ov-next' }, next ? t('Then: {name}', { name: getExercise(next.exercise).name }) : this.round < this.seq.rounds ? t('Next: rest') : t('Last exercise')),
      h('button', { type: 'button', class: 'btn primary big', onclick: () => this.beginActive() }, t('Start now')),
    );
    this.stopFigure = fig.stop;
    this.timerEl = timer;
    this.timerGauge = introDial;
    this.renderTimer();
  }

  /* ---------- counting ---------- */

  private beginActive(): void {
    if (this.phase !== 'intro') return;
    this.clearTimer();
    this.phase = 'active';
    this.hideOverlay();
    goBeep();

    const ex = this.exercise;
    if (this.cameraCounts(this.step) && ex.detector) {
      const det = ex.detector;
      const th = this.settings.thresholds[ex.id] ?? { lo: det.lo, hi: det.hi };
      this.detector = det;
      this.counter = new RepCounter({
        lo: th.lo,
        hi: th.hi,
        countOn: det.countOn,
        minRepMs: det.minRepMs,
        dwellMs: det.dwellMs ?? 150,
        settleMs: 400,
      });
      this.track = null;
      delete this.el.dataset.track;
      this.engine.skeletonColor = SKELETON.hold;
      if (det.directions) {
        this.tally = { [det.directions.hi]: 0, [det.directions.lo]: 0 };
        this.renderTally();
      }
      // 0 = "never seen yet". The first 3 s are silent, no label and no frame, while the user
      // walks back to their spot (user decision); the first tracking state then shows itself.
      this.lostSince = 0;
      this.graceUntil = performance.now() + 3000;
      this.stopOffer();
      this.offerSince = null;
      this.trackLabel = '';
      this.modeTag.textContent = '';
      this.modeTag.className = 'mode-tag';
      this.modeTag.hidden = true;
      this.guide.hidden = !this.guided;
      this.buildDebug(ex, det);
    } else {
      this.counter = null;
      this.detector = null;
      this.modeTag.textContent = t('Tap +1 per rep, or Done for all');
      this.modeTag.className = 'mode-tag manual';
      this.modeTag.hidden = false;
      this.debugEl.hidden = true;
      this.debugUpdate = null;
      this.engine.clearCanvas();
    }
    this.engine.detecting = !!this.counter;
    this.updateHud();
  }

  private handleFrame(lm: Landmark[] | null, aspect: number, time: number): void {
    if (this.phase !== 'active' || this.paused || !this.counter || !this.detector) return;
    const raw = lm ? this.detector.signal({ lm, aspect }) : null;
    if (raw === null) {
      // Joints this exercise needs are hidden or out of frame.
      if (this.lostSince === null) this.lostSince = time;
      // One alarm only: the red frame plus one large label (set in setTrack), after the grace period.
      // Nobody at all in the picture reads differently from a body that is only partly in it.
      if (time - this.lostSince >= WARN_AFTER_MS && performance.now() >= this.graceUntil) this.setTrack('lost', lm ? t('Step back') : t('Not in view'));
      if (this.track === 'lost') {
        const now = performance.now();
        if (this.offerSince === null) this.offerSince = now;
        if (now - this.offerSince >= OFFER_HAND_AFTER_MS) this.offerHand();
      }
    } else {
      this.lostSince = null;
      this.offerSince = null;
      this.stopOffer();
        // NaN = visible, but not in the posture this exercise is counted in.
      this.setTrack(Number.isNaN(raw) ? 'hold' : 'ok');
      if (this.counter.update(raw, time)) {
        const side = this.counter.lastStartSide;
        if (this.detector.directions && side) {
          this.tally[this.detector.directions[side]]++;
          this.renderTally();
        }
        this.addRep();
      }
    }
    this.debugUpdate?.(raw);
  }

  private renderTally(): void {
    const manual = this.reps - Object.values(this.tally).reduce((a, b) => a + b, 0);
    const parts = Object.entries(this.tally).map(([side, n]) => `${side} ${n}`);
    if (manual > 0) parts.push(`+1 ${manual}`);
    this.tallyEl.textContent = parts.join('   ');
    this.tallyEl.hidden = false;
  }

  /** Reflects the tracking state in the status tag and the skeleton colour. */
  private setTrack(state: 'lost' | 'hold' | 'ok', lostLabel = t('Step back')): void {
    this.engine.skeletonColor = SKELETON[state];
    const label = state === 'ok' ? t('In position') : state === 'hold' ? t('Get into position') : lostLabel;
    if (state === this.track && this.trackLabel === label) return;
    this.trackLabel = label;
    this.stopOffer();
    this.track = state;
    // A coloured frame round the whole screen: readable from 3 m (DESIGN.md).
    this.el.dataset.track = state;
    this.modeTag.textContent = label;
    this.modeTag.className = `mode-tag ${state}`;
    this.modeTag.hidden = false;
  }

  /** One rep, from the camera or from the +1 button. */
  private addRep(): void {
    if (this.phase !== 'active' || this.paused) return;
    this.lastActivity = performance.now();
    this.reps++;
    this.totalReps++;
    this.engine.flashUntil = performance.now() + 350;
    this.doneBy.set(this.step.exercise, (this.doneBy.get(this.step.exercise) ?? 0) + 1);
    this.repsEl.textContent = String(this.reps);
    if (!this.counter) this.modeTag.textContent = t('Done keeps {n}', { n: this.reps });
    this.repGauge.reps(this.reps, this.step.reps);
    this.repsEl.classList.remove('pulse');
    void this.repsEl.offsetWidth; // restart the CSS animation
    this.repsEl.classList.add('pulse');
    if (!this.tallyEl.hidden) this.renderTally();
    if (this.reps >= this.step.reps) this.completeStep();
    else repBeep();
  }

  /** Done when counting by hand: with no taps it means "I did them all"; after some taps, those taps stand. */
  private doneByHand(): void {
    if (this.phase !== 'active' || this.paused) return;
    if (this.reps === 0) {
      const n = this.step.reps;
      this.reps = n;
      this.totalReps += n;
      this.doneBy.set(this.step.exercise, (this.doneBy.get(this.step.exercise) ?? 0) + n);
      this.repsEl.textContent = String(n);
      this.repGauge.reps(n, n);
    }
    this.completeStep();
  }

  private completeStep(): void {
    if (this.phase !== 'active') return;
    this.phase = 'transition';
    this.updateHud();
    doneBeep();
    this.transitionTimeout = window.setTimeout(() => this.advance(), 700);
  }

  private skip(): void {
    if (this.phase !== 'active' && this.phase !== 'intro') return;
    const undo = { round: this.round, roundsDone: this.roundsDone, roundsCounted: this.roundsCounted, idx: this.stepIdx, reps: this.reps, exercise: this.step.exercise, name: this.exercise.name };
    this.clearTimer();
    this.advance();
    // Skipping the very last exercise ends the workout: Undo brings it back as well.
    this.offerUndo(undo);
  }

  /** Brings a skipped exercise back, from the start, with its partial reps taken off the log. */
  private offerUndo(u: { round: number; roundsDone: number; roundsCounted: number; idx: number; reps: number; exercise: string; name: string }): void {
    this.showUndo(t('Skipped {name}', { name: u.name }), () => {
      this.clearTimer();
      this.doneBy.set(u.exercise, Math.max(0, (this.doneBy.get(u.exercise) ?? 0) - u.reps));
      this.totalReps -= u.reps;
      this.round = u.round;
      this.roundsDone = u.roundsDone;
      this.roundsCounted = u.roundsCounted;
      this.skippedRound = false;
      this.startIntro(u.idx);
    });
  }

  /** A 5-second "… · Undo" bar: the pattern for every one-tap action that is hard to take back. */
  private showUndo(text: string, undo: () => void): void {
    clearTimeout(this.undoTimeout);
    const hide = (): void => {
      this.undoEl.hidden = true;
      clear(this.undoEl);
    };
    clear(this.undoEl);
    this.undoEl.append(
      h('span', null, text),
      h(
        'button',
        {
          type: 'button',
          class: 'btn',
          onclick: () => {
            hide();
            undo();
          },
        },
        t('Undo'),
      ),
    );
    this.undoEl.hidden = false;
    this.undoTimeout = window.setTimeout(hide, 5000);
  }

  /** "End workout" on the rest screen: ends at once, with 5 seconds to take it back (user choice). */
  private finishWithUndo(): void {
    const left = this.timerMs;
    this.finish(false);
    this.showUndo(t('Workout ended'), () => {
      this.phase = 'rest';
      this.setTimer(left / 1000, () => this.nextRound());
      this.renderRest();
      this.updateHud();
    });
  }

  private advance(): void {
    if (this.stepIdx + 1 < this.seq.steps.length) this.startIntro(this.stepIdx + 1);
    else this.roundDone();
  }

  /* ---------- between rounds ---------- */

  private roundDone(): void {
    this.counter = null;
    this.engine.detecting = false;
    this.engine.clearCanvas();
    this.debugEl.hidden = true;
    // Every exercise skipped: the round was not done, so there is nothing to rest from and no reason to go
    // on to the next one. The finish screen offers to restart it, to enter the reps by hand, or to stop (user decision).
    if (this.totalReps === this.roundStartReps) {
      this.roundsDone = this.round - 1;
      this.stepIdx = 0;
      this.skippedRound = true;
      this.finish();
      return;
    }
    this.roundsDone = this.round;
    this.roundsCounted++;
    if (this.round >= this.seq.rounds) {
      this.finish();
      return;
    }
    // Rest starts by itself: the phone is across the room (DESIGN.md, Keep).
    speak(t('Round {n} complete. Rest {time}.', { n: this.round, time: spokenDuration(this.seq.restSec, voiceLang()) }, voiceLang()), voiceLang());
    this.startRest();
  }

  private startRest(): void {
    this.phase = 'rest';
    this.updateHud();
    this.setTimer(this.seq.restSec, () => this.nextRound());
    this.renderRest();
  }

  private renderRest(): void {
    const timer = h('div', { class: 'ov-count rest' });
    const restDial = createGauge();
    const first = this.seq.steps[0];
    this.showOverlay(
      h('h2', { class: 'ov-title rest' }, t('Rest')),
      h('div', { class: 'ov-kicker' }, t('Round {n} of {total} starts by itself', { n: this.round + 1, total: this.seq.rounds })),
      h('div', { class: 'dial' }, restDial.el, timer),
      h('p', { class: 'ov-next big' }, t('Next: {name} × {reps}', { name: getExercise(first.exercise).name, reps: first.reps })),
      h(
        'div',
        { class: 'ov-buttons' },
        h(
          'button',
          {
            type: 'button',
            class: 'btn big',
            onclick: () => {
              this.timerMs += 30000;
              this.timerTotalMs = Math.max(this.timerTotalMs, this.timerMs);
              this.renderTimer();
            },
          },
          '+30 s',
        ),
        h('button', { type: 'button', class: 'btn big hand-edge', onclick: () => this.nextRound() }, t('Start now')),
      ),
      h('button', { type: 'button', class: 'btn big end', onclick: () => this.finishWithUndo() }, t('End workout')),
    );
    this.timerEl = timer;
    this.timerGauge = restDial;
    this.renderTimer();
  }

  private nextRound(): void {
    if (this.phase !== 'rest' && this.phase !== 'finished') return;
    this.clearTimer();
    this.round++;
    this.roundStartReps = this.totalReps;
    this.startIntro(0);
  }

  private finish(announce = true): void {
    this.clearTimer();
    this.phase = 'finished';
    this.engine.detecting = false;
    this.updateHud();
    const mins = Math.round((performance.now() - this.startedAt) / 60000);
    const complete = this.roundsCounted >= this.seq.rounds;
    // Ended in the middle of a round (not during rest): offer to resume it.
    const early = this.roundsDone < this.round;
    // Every exercise in this round was skipped: offer to restart it from its first exercise.
    const skipped = this.skippedRound;
    const stats = h('p', { class: 'ov-sub' });
    const nothing = h('p', { class: 'ov-sub nothing', role: 'status' });
    const skipRating = h('button', { type: 'button', class: 'btn big', onclick: () => this.record(mins) });
    // With no reps, nothing will be saved: no rating, just "Correct the reps" (open) and one way out.
    const question = h('h2', { class: 'ov-question' }, t('How hard was it?'));
    const ruler = ratingScale(DIFFICULTY_LABELS.map((l) => t(l)), undefined, (n) => this.record(mins, n));
    const showStats = (): void => {
      const n = this.repsDone();
      stats.textContent = mins < 1 ? t('reps in under 1 min', { n }) : t('reps in {m} min', { n, m: mins });
      // With nothing counted there is no result to caption: the 0 stands alone.
      stats.hidden = n === 0;
      // A workout with no reps is not logged; say so instead of dropping it silently.
      const none = this.repsDone() === 0;
      nothing.textContent = none
        ? skipped
          ? t('Every exercise was skipped, so nothing is logged. Restart, or add reps below.')
          : t('No reps counted, so nothing is logged. Add reps below to keep it.')
        : '';
      nothing.hidden = !none;
      skipRating.textContent = none ? t('Leave') : t('Save without rating');
      question.hidden = none;
      ruler.hidden = none;
    };
    showStats();
    // With no reps there is no rating to ask for: say the numbers only.
    const v = voiceLang();
    const ask = skipped
      ? t('Round {n} skipped.', { n: this.round }, v)
      : this.repsDone() > 0
        ? t('{n} rounds done.', { n: this.roundsCounted }, v) + t(' How hard was it?', {}, v)
        : t('Nothing counted, not logged.', {}, v);
    if (announce) speak(ask, v);
    // Ended with an Undo on screen: ask only once the Undo window has passed.
    else window.setTimeout(() => this.phase === 'finished' && !this.recorded && speak(ask, v), 5000);
    // The instrument again: one block per planned round, lit for the rounds done; the numeral is the reps.
    const roundsDial = createGauge();
    roundsDial.reps(this.roundsCounted, this.seq.rounds);
    const repsNum = h('div', { class: 'ov-count' });
    const syncNum = (): void => {
      repsNum.textContent = String(this.repsDone());
    };
    syncNum();
    const button = (label: string, onclick: () => void): HTMLElement => h('button', { type: 'button', class: 'btn big hand-edge', onclick }, label);
    const buttons = h(
      'div',
      { class: 'ov-buttons' },
      button(
        skipped ? t('Restart round\u00a0{n}', { n: this.round }) : early ? t('Resume round\u00a0{n}', { n: this.round }) : this.round < this.seq.rounds ? t('Start round\u00a0{n}', { n: this.round + 1 }) : t('One more round'),
        () => {
          this.wakeUp();
          this.skippedRound = false;
          if (early) {
            // Ended mid-round: carry on where it stopped instead of skipping the round.
            this.startIntro(this.stepIdx);
            return;
          }
          // Ended during rest with rounds still planned: that next round is not "one more".
          if (this.round >= this.seq.rounds) this.seq.rounds = this.round + 1;
          this.nextRound();
        },
      ),
      skipRating,
      // Ended before any round was finished: it does not count as a training day, so leaving is offered too.
      this.roundsCounted < 1 && this.repsDone() > 0
        ? h('button', { type: 'button', class: 'btn big quiet discard', onclick: () => this.discard(mins) }, t("Don't log this"))
        : null,
    );
    // With no reps there is nothing to rate or log: the ways out come first, above the open fold-out, and the
    // heading is muted. Once reps are added, the usual order returns (correct, rate, then the buttons).
    const placeButtons = (): void => {
      const none = this.repsDone() === 0;
      const fold = this.overlay.querySelector('.fix-reps');
      if ((none || skipped) && fold) fold.before(buttons);
      else ruler.after(buttons);
      this.overlay.querySelector('.ov-title.finish')?.classList.toggle('nothing', none);
    };
    this.showOverlay(
      // Neutral: the numbers, not a verdict (DESIGN.md, voice).
      h('h2', { class: `ov-title finish${complete ? ' done' : ''}` }, t('{n} of {total} rounds', { n: this.roundsCounted, total: this.seq.rounds })),
      h('div', { class: 'dial finish' }, roundsDial.el, repsNum),
      stats,
      nothing,
      // With no reps at all, the "nothing" line already says it; this note is for a skipped round after counted ones.
      skipped && this.repsDone() > 0 ? h('p', { class: 'ov-sub note' }, t('Every exercise in round {n} was skipped, so it does not count.', { n: this.round })) : null,
      this.roundsCounted < 1 && this.repsDone() > 0 ? h('p', { class: 'ov-sub note' }, t('No round finished, so this will not count as a training day.')) : null,
      h(
        'details',
        { class: 'fix-reps', open: this.repsDone() === 0 || skipped },
        h('summary', null, t('Correct the reps')),
        h('div', { class: 'fix-body' },
        this.exerciseTotals().map(({ exercise }) =>
          h(
            'div',
            { class: 'edit-row' },
            h('span', { class: 'edit-label' }, getExercise(exercise).name),
            stepper({
              value: this.doneBy.get(exercise) ?? 0,
              min: 0,
              max: 999,
              label: t('{name} reps', { name: getExercise(exercise).name }),
              onChange: (v) => {
                this.doneBy.set(exercise, v);
                showStats();
                syncNum();
                placeButtons();
              },
            }),
          ),
        ),
        ),
      ),
      question,
      // One 1-6 scale with its two ends named (user choice); each number keeps its full label for screen readers.
      ruler,
      buttons,
    );
    placeButtons();
  }

  /** Reps per exercise in sequence order (each exercise once), as counted or corrected. */
  private exerciseTotals(): { exercise: string; reps: number }[] {
    const ids = [...new Set(this.seq.steps.map((s) => s.exercise))];
    return ids.map((exercise) => ({ exercise, reps: this.doneBy.get(exercise) ?? 0 }));
  }

  private repsDone(): number {
    return [...this.doneBy.values()].reduce((a, b) => a + b, 0);
  }

  /** Writes the workout to the log (once) and leaves, with 5 s to open the entry and change it (user choice). */
  private record(minutes: number, difficulty?: number): void {
    let saved: HistoryEntry | null = null;
    if (!this.recorded && this.repsDone() > 0) {
      this.recorded = true;
      saved = this.entry(minutes, difficulty);
      addHistory(saved);
    }
    this.exit();
    if (saved) {
      const id = saved.id;
      undoToast(
        difficulty ? t('Saved, rated {n}', { n: difficulty }) : t('Saved'),
        () => window.dispatchEvent(new CustomEvent('kbflow-open-entry', { detail: id })),
        () => {},
        t('Change'),
      );
    }
  }

  /** The rest of this workout counts with +1: from the counting screen's offer or the Pause switch. */
  /** The red label becomes the way out: one tap counts the rest of this workout by hand. */
  private offerHand(): void {
    if (this.offering || this.phase !== 'active' || !this.counter) return;
    this.offering = true;
    this.modeTag.classList.add('offer');
    this.modeTag.setAttribute('role', 'button');
    this.modeTag.tabIndex = 0;
    this.modeTag.append(h('small', null, t('Tap here to count by hand')));
  }

  private stopOffer(): void {
    if (!this.offering) return;
    this.offering = false;
    this.modeTag.classList.remove('offer');
    this.modeTag.removeAttribute('role');
    this.modeTag.removeAttribute('tabindex');
    this.modeTag.querySelector('small')?.remove();
  }

  private countByHand(): void {
    this.forceManual = true;
    this.stopOffer();
    this.offerSince = null;
    this.guide.hidden = true;
    if (this.phase === 'active' && this.counter) {
      this.counter = null;
      this.detector = null;
      this.engine.detecting = false;
      this.track = null;
      delete this.el.dataset.track;
      this.engine.clearCanvas();
      this.modeTag.textContent = t('Tap +1 per rep, or Done for all');
      this.modeTag.className = 'mode-tag manual';
      this.modeTag.hidden = false;
      this.debugEl.hidden = true;
      this.debugUpdate = null;
    }
    // Done appears now, for this set too.
    this.updateHud();
  }

  /** "?": pauses and opens the short help in the pause sheet. */
  private openHelp(): void {
    if (this.phase === 'loading' || this.phase === 'finished') return;
    this.showHelp = true;
    if (this.paused) this.renderPause();
    else this.setPaused(true);
  }

  /** "Don't log this": leaves without a log entry, with 5 seconds to keep it after all. */
  private discard(minutes: number): void {
    const entry = this.repsDone() > 0 ? this.entry(minutes) : null;
    this.recorded = true;
    this.exit();
    if (entry)
      undoToast(t('Workout not logged'), () => {
        addHistory(entry);
        window.dispatchEvent(new Event('kbflow-history'));
      });
  }

  private entry(minutes: number, difficulty?: number): HistoryEntry {
    return {
      id: uid(),
      at: Date.now(),
      sequenceId: this.seq.id,
      sequenceName: this.seq.name,
      rounds: this.roundsCounted - this.offset,
      plannedRounds: this.seq.rounds - this.offset,
      reps: this.repsDone(),
      exercises: this.exerciseTotals(),
      minutes,
      difficulty,
    };
  }

  /** "End workout" on the pause screen: anything done so far is still logged and rated. */
  private endEarly(): void {
    // Even with nothing done yet it ends on the finish screen with a 5 s Undo, never a silent exit.
    this.paused = false;
    this.pauseLayer.hidden = true;
    this.pauseBtn.disabled = false;
    // The pause sheet made everything behind it inert; the finish screen must be usable again.
    for (const el of this.el.children) (el as HTMLElement).inert = false;
    clear(this.pauseLayer);
    clearTimeout(this.transitionTimeout);
    const was = { phase: this.phase, left: this.timerMs };
    this.finish(false);
    this.showUndo(t('Workout ended'), () => {
      if (was.phase === 'rest') {
        this.phase = 'rest';
        this.setTimer(was.left / 1000, () => this.nextRound());
        this.renderRest();
        this.updateHud();
      } else {
        // Back to the exercise that was on, from its start.
        this.startIntro(this.stepIdx);
      }
    });
  }

  /* ---------- pause + quick edits ---------- */

  private setPaused(paused: boolean): void {
    if (this.phase === 'loading' || this.phase === 'finished') return;
    if (!paused) this.wakeUp();
    this.paused = paused;
    this.pauseLayer.hidden = !paused;
    this.pauseBtn.disabled = paused;
    // While paused, everything behind the pause sheet is out of reach for keyboard and screen readers.
    for (const el of this.el.children) if (el !== this.pauseLayer) (el as HTMLElement).inert = paused;
    window.clearTimeout(this.resumeSwap);
    if (paused) {
      stopSpeaking();
      this.pausedAt = performance.now();
      this.renderPause();
      this.pauseLayer.querySelector<HTMLElement>('.btn.resume')?.focus({ preventScroll: true });
      this.pauseLayer.scrollTop = 0;
      return;
    }
    clear(this.pauseLayer);
    // Back to the screen itself, not a button: a focused button would keep Space and S from the shortcuts.
    queueMicrotask(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      this.el.focus({ preventScroll: true });
    });
    // Quick edits may have changed what the current overlay shows.
    if (this.phase === 'intro') {
      const left = this.timerMs;
      this.timerMs = Math.min(left, this.settings.delaySec * 1000);
      this.renderIntro();
    } else if (this.phase === 'rest') {
      if (this.round >= this.seq.rounds) this.finish();
      else this.renderRest();
    } else if (this.phase === 'active') {
      if (this.forceManual && this.counter) this.countByHand();
      if (this.reps >= this.step.reps) this.completeStep();
      if (this.counter && this.detector) this.buildDebug(this.exercise, this.detector);
    }
    this.updateHud();
  }

  /** "Round 2 of 5" (or "Rows, round 2 of 5" when no Now row names it): what the pause sheet is pausing. */
  private whereNow(): string {
    if (this.phase === 'rest') return t('Rest before round {n} of {total}', { n: this.round + 1, total: this.seq.rounds });
    // While counting, "Now: Rows" names the exercise just below; elsewhere the line names it.
    if (this.phase === 'active') return t('Round {n} of {total}', { n: this.round, total: this.seq.rounds });
    return t('{name}, round {n} of {total}', { name: this.exercise.name, n: this.round, total: this.seq.rounds });
  }

  private renderPause(): void {
    const s = this.settings;
    // Two groups: the reps of now and next first, then the workout's settings in a hairline row.
    const rows: HTMLElement[] = [];
    const setRows: HTMLElement[] = [];
    const row = (label: string, control: HTMLElement, into = rows, spoken = label, cls = 'edit-row'): void => {
      // Name the stepper buttons after their row for screen readers ("Rounds: decrease").
      control.querySelectorAll('.stepper-btn').forEach((b) => b.setAttribute('aria-label', `${spoken}: ${b.getAttribute('aria-label')}`));
      into.push(h('div', { class: cls }, h('span', { class: 'edit-label' }, label), control));
    };

    if (this.phase === 'active') {
      row(
        t('Now: {name}', { name: this.exercise.name }),
        stepper({ value: this.step.reps, min: Math.max(1, this.reps), max: 99, onChange: (v) => (this.step.reps = v) }),
      );
    }
    // "Upcoming" = the exercise on the overlay, else the one after the current, else round start.
    const upIdx = this.phase === 'intro' ? this.stepIdx : this.phase === 'active' || this.phase === 'transition' ? this.stepIdx + 1 : 0;
    const up = this.seq.steps[upIdx] ?? (this.round < this.seq.rounds ? this.seq.steps[0] : undefined);
    if (up) {
      row(t('Next: {name}', { name: getExercise(up.exercise).name }), stepper({ value: up.reps, min: 1, max: 99, onChange: (v) => (up.reps = v) }));
    }
    row(
      t('Countdown'),
      stepper({
        value: s.delaySec,
        min: 3,
        max: 10,
        onChange: (v) => {
          s.delaySec = v;
          saveSettings(s);
        },
      }),
      setRows,
      t('Countdown before each exercise, seconds'),
      'edit-row countdown-row',
    );
    row(t('Rounds'), stepper({ value: this.seq.rounds, min: this.round, max: 30, onChange: (v) => (this.seq.rounds = v) }), setRows);
    // The camera failed or miscounts mid-set: switch the rest of this workout to +1 without leaving it.
    if (this.engine.cameraReady && this.engine.modelReady) {
      const on = this.forceManual;
      row(
        t('Count by hand'),
        h(
          'button',
          {
            type: 'button',
            class: `btn toggle${on ? ' on' : ''}`,
            role: 'switch',
            'aria-checked': String(on),
            'aria-label': t('Count by hand'),
            onclick: () => {
              this.forceManual = !on;
              this.renderPause();
            },
          },
          on ? t('On') : t('Off'),
        ),
        setRows,
        t('Count by hand'),
        'edit-row switch-row',
      );
    }
    // Where you are in the set, as a small gauge (only while an exercise is being counted).
    let setGauge: HTMLElement | null = null;
    if (this.phase === 'active') {
      const g = createGauge();
      g.reps(this.reps, this.step.reps);
      setGauge = h('div', { class: 'dial set-gauge', 'aria-hidden': 'true' }, g.el, h('div', { class: 'ov-count' }, String(this.reps), h('span', { class: 'ov-of' }, t('of {n}', { n: this.step.reps }))));
    }
    const help = h(
      'details',
      { class: 'adjust help', open: this.showHelp },
      h('summary', null, t('How it works')),
      h(
        'div',
        { class: 'help-body' },
        h('p', null, t('Put the phone 2–3\u00a0m away at hip height, so your whole body is in the picture, head to feet.')),
        h('p', null, t('The frame shows what the camera sees: a pale frame = counting, orange = get into position, red = step back into the picture.')),
        h('p', null, t('+1 always works, also when the camera counts. Count by hand turns the camera off for the rest of this workout.')),
        h('p', null, t('Skip moves to the next exercise, with 5 seconds to undo.')),
      ),
    );
    this.showHelp = false;
    // "‖ Paused" on the button first, then after 3 s it turns into "▶ Resume" (user choice).
    const resume = h(
      'button',
      // The spoken name carries the visible word too ("Paused, resume"), so voice control can say what it sees.
      { type: 'button', class: 'btn big hand-edge resume', 'aria-label': t('Paused, resume'), onclick: () => this.setPaused(false) },
      h('span', { class: 'rs-state is-paused', 'aria-hidden': 'true' }, icon('pause'), t('Paused')),
      h('span', { class: 'rs-state is-resume', 'aria-hidden': 'true' }, icon('play'), t('Resume')),
    );
    window.clearTimeout(this.resumeSwap);
    const left = 3000 - (performance.now() - this.pausedAt);
    const swap = (): void => {
      resume.classList.add('swapped');
      resume.setAttribute('aria-label', t('Resume'));
    };
    if (left <= 0) swap();
    else this.resumeSwap = window.setTimeout(swap, left);
    clear(this.pauseLayer);
    this.pauseLayer.append(
      h(
        'div',
        { class: 'ov-inner' },
        // The state is said by the Resume button itself (user choice); the heading stays for screen readers.
        h('h2', { class: 'sr-only', id: 'pause-title' }, t('Paused')),
        setGauge,
        h('div', { class: 'ov-kicker' }, this.whereNow()),
        h('div', { class: 'pause-settings' }, rows.length ? h('div', { class: 'edit-list reps-dials' }, ...rows) : null, h('div', { class: 'edit-list set-dials' }, ...setRows)),
        resume,
        h('button', { type: 'button', class: 'btn big end', onclick: () => this.endEarly() }, t('End workout')),
        help,
      ),
    );
  }

  /* ---------- debug panel ---------- */

  private buildDebug(ex: ExerciseDef, det: Detector): void {
    const counter = this.counter;
    if (!this.settings.debug || !counter) {
      this.debugEl.hidden = true;
      this.debugUpdate = null;
      return;
    }
    const s = this.settings;
    const [min, max] = det.range;
    const pct = (v: number): string => `${clamp(((v - min) / (max - min)) * 100, 0, 100)}%`;
    const fmt = (v: number): string => (det.step < 1 ? v.toFixed(2) : v.toFixed(0)) + det.unit;

    const value = h('span', { class: 'dbg-value' }, '–');
    const info = h('span', { class: 'dbg-info' });
    const loMark = h('i', { class: 'dbg-mark lo' });
    const hiMark = h('i', { class: 'dbg-mark hi' });
    const dot = h('i', { class: 'dbg-dot' });
    const loTxt = h('b', null);
    const hiTxt = h('b', null);

    const apply = (lo: number, hi: number, persist: boolean): void => {
      counter.setThresholds(lo, hi);
      loMark.style.left = pct(lo);
      hiMark.style.left = pct(hi);
      loTxt.textContent = `lo ${fmt(lo)}`;
      hiTxt.textContent = `hi ${fmt(hi)}`;
      if (persist) {
        s.thresholds[ex.id] = { lo, hi };
        saveSettings(s);
      }
    };
    const round = (v: number): number => Math.round(v / det.step) * det.step;
    const nudge = (which: 'lo' | 'hi', dir: number): void => {
      let { lo, hi } = counter.cfg;
      if (which === 'lo') lo = Math.min(round(lo + dir * det.step), hi - det.step);
      else hi = Math.max(round(hi + dir * det.step), lo + det.step);
      apply(lo, hi, true);
    };
    const btn = (label: string, fn: () => void): HTMLElement => h('button', { type: 'button', class: 'btn dbg-btn', onclick: fn }, label);

    clear(this.debugEl);
    this.debugEl.append(
      h('div', { class: 'dbg-head' }, h('span', null, `${det.label} · counts on ${det.countOn}`), value),
      h('div', { class: 'dbg-bar' }, loMark, hiMark, dot),
      h('div', { class: 'dbg-ctl' }, btn('−', () => nudge('lo', -1)), loTxt, btn('+', () => nudge('lo', 1)), btn('−', () => nudge('hi', -1)), hiTxt, btn('+', () => nudge('hi', 1))),
      h(
        'div',
        { class: 'dbg-foot' },
        info,
        btn('reset', () => {
          delete s.thresholds[ex.id];
          saveSettings(s);
          apply(det.lo, det.hi, false);
        }),
      ),
    );
    apply(counter.cfg.lo, counter.cfg.hi, false);
    this.debugEl.hidden = false;

    this.debugUpdate = (raw) => {
      const v = counter.value;
      const state = raw === null ? 'not visible' : Number.isNaN(raw) ? 'not in position' : `zone ${counter.zone ?? '–'}`;
      value.textContent = v === null ? '–' : fmt(v);
      if (v !== null) dot.style.left = pct(v);
      info.textContent = `${state} · ${this.engine.fps} fps · ${this.engine.delegate ?? ''}`;
    };
  }
}

/** Why the camera did not start, and what to do about it. */
function cameraProblem(e: unknown): string {
  if (e instanceof DOMException && e.name === 'NotAllowedError') return t('The camera is blocked. Allow camera access for this site in your browser settings, or count by hand.');
  if (e instanceof DOMException && e.name === 'NotFoundError') return t('No camera was found on this device.');
  return t('The camera did not start. Close other apps that use it and try again, or count by hand.');
}

function errText(e: unknown): string {
  if (e instanceof DOMException && e.name === 'NotAllowedError') return 'permission denied';
  if (e instanceof DOMException && e.name === 'NotFoundError') return 'no camera found';
  return e instanceof Error ? e.message : String(e);
}
