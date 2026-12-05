import { num, t } from './i18n';
/**
 * Numbers for the Progress tab, all derived from the workout log.
 * Days are local calendar day numbers (see dayOf); weeks run Monday to Sunday.
 */
import { dayOf, type HistoryEntry } from './history';

export interface DayTotal {
  reps: number;
  rounds: number;
  workouts: number;
  /** At least one workout that day completed all its planned rounds. */
  full: boolean;
}

export function dayTotals(log: HistoryEntry[]): Map<number, DayTotal> {
  const days = new Map<number, DayTotal>();
  for (const e of log) {
    const d = dayOf(e.at);
    const t = days.get(d) ?? { reps: 0, rounds: 0, workouts: 0, full: false };
    t.reps += e.reps;
    t.rounds += e.rounds;
    t.workouts += 1;
    t.full = t.full || (e.plannedRounds > 0 && e.rounds >= e.plannedRounds);
    days.set(d, t);
  }
  return days;
}

/** Day number of the Monday of the week containing `day` (day 0 was a Thursday). */
export const weekStart = (day: number): number => day - ((((day + 3) % 7) + 7) % 7);

/** A Date at midnight UTC for a day number; format it with timeZone: 'UTC'. */
export const dayDate = (day: number): Date => new Date(day * 86400000);

/** Training days a week the user aims for; a week "counts" when it reaches this. */
export const DEFAULT_WEEK_GOAL = 4;

/** Training days so far in the week containing `now`. */
export function daysThisWeek(log: HistoryEntry[], now: number): number {
  return weekTotals(log).get(weekStart(dayOf(now)))?.days ?? 0;
}

/**
 * Weeks in a row that reached the weekly goal, ending with the current week.
 * The current week counts once it reaches the goal; until then it does not
 * break the run, because it is not over yet.
 */
export function weekStreak(log: HistoryEntry[], now: number, goal = DEFAULT_WEEK_GOAL): number {
  const weeks = weekTotals(log);
  const met = (monday: number): boolean => (weeks.get(monday)?.days ?? 0) >= goal;
  let monday = weekStart(dayOf(now));
  let n = met(monday) ? 1 : 0;
  for (monday -= 7; met(monday); monday -= 7) n++;
  return n;
}

/** Longest run of consecutive weeks that reached the goal; `end` is the Monday of its last week. */
export function longestWeekStreak(log: HistoryEntry[], goal = DEFAULT_WEEK_GOAL): { weeks: number; end: number } | null {
  const mondays = [...weekTotals(log)].filter(([, w]) => w.days >= goal).map(([m]) => m).sort((a, b) => a - b);
  let best: { weeks: number; end: number } | null = null;
  let run = 0;
  mondays.forEach((m, i) => {
    run = i > 0 && m === mondays[i - 1] + 7 ? run + 1 : 1;
    if (!best || run >= best.weeks) best = { weeks: run, end: m };
  });
  return best;
}

export function bestDay(log: HistoryEntry[]): { reps: number; day: number } | null {
  let best: { reps: number; day: number } | null = null;
  for (const [day, t] of dayTotals(log)) if (!best || t.reps > best.reps) best = { reps: t.reps, day };
  return best;
}

export function weekTotals(log: HistoryEntry[]): Map<number, { reps: number; days: number }> {
  const weeks = new Map<number, { reps: number; days: number }>();
  for (const [day, t] of dayTotals(log)) {
    const w = weeks.get(weekStart(day)) ?? { reps: 0, days: 0 };
    w.reps += t.reps;
    // A day counts towards the week only if at least one round was finished (user decision).
    if (t.rounds > 0) w.days += 1;
    weeks.set(weekStart(day), w);
  }
  return weeks;
}

export function bestWeek(log: HistoryEntry[]): { reps: number; start: number } | null {
  let best: { reps: number; start: number } | null = null;
  for (const [start, w] of weekTotals(log)) if (!best || w.reps > best.reps) best = { reps: w.reps, start };
  return best;
}

/** Reps per day for the current week, and last week's total up to the same weekday. */
export function thisWeek(log: HistoryEntry[], now: number): { bars: number[]; total: number; lastWeekSoFar: number; todayIndex: number } {
  const days = dayTotals(log);
  const today = dayOf(now);
  const start = weekStart(today);
  const bars = Array.from({ length: 7 }, (_, i) => days.get(start + i)?.reps ?? 0);
  const todayIndex = today - start;
  let lastWeekSoFar = 0;
  for (let i = 0; i <= todayIndex; i++) lastWeekSoFar += days.get(start - 7 + i)?.reps ?? 0;
  return { bars, total: bars.reduce((a, b) => a + b, 0), lastWeekSoFar, todayIndex };
}

const MILESTONES = [100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000];

/** The all-time rep milestone being worked towards, and the one before it. */
export function milestone(totalReps: number): { previous: number; next: number } {
  const next = MILESTONES.find((m) => m > totalReps) ?? Math.ceil((totalReps + 1) / 1000000) * 1000000;
  const previous = [...MILESTONES].reverse().find((m) => m <= totalReps) ?? 0;
  return { previous, next };
}

/** All-time reps per exercise, from the entries that carry a breakdown. Largest first. */
export function exerciseTotals(log: HistoryEntry[]): { exercise: string; reps: number }[] {
  const totals = new Map<string, number>();
  for (const e of log) for (const x of e.exercises ?? []) totals.set(x.exercise, (totals.get(x.exercise) ?? 0) + x.reps);
  return [...totals].map(([exercise, reps]) => ({ exercise, reps })).filter((x) => x.reps > 0).sort((a, b) => b.reps - a.reps);
}

export interface Achievement {
  id: string;
  name: string;
  target: number;
  /** Current progress towards the target (capped at it). */
  value: number;
  /** When it was reached (ms), if it has been. */
  earnedAt?: number;
}

interface AchievementDef {
  id: string;
  name: string;
  target: number;
  value: (log: HistoryEntry[]) => number;
}

const sum = (log: HistoryEntry[], f: (e: HistoryEntry) => number): number => log.reduce((a, e) => a + f(e), 0);
const mostDaysInAWeek = (log: HistoryEntry[]): number => Math.max(0, ...[...weekTotals(log).values()].map((w) => w.days));

/** Consistency is measured in weeks at the user's goal, not days in a row: rest days are part of the plan. */
const defs = (goal: number): AchievementDef[] => [
  // Only workouts with a finished round count, as for the weekly goal (user decision).
  { id: 'first', name: t('First workout'), target: 1, value: (l) => l.filter((e) => e.rounds > 0).length },
  { id: 'goalweek', name: t('First week with {goal} training days', { goal }), target: goal, value: mostDaysInAWeek },
  ...[2, 4, 8, 12].map((n) => ({
    id: `weeks${n}`,
    name: t('{n} weeks in a row at {goal} days', { n, goal }),
    target: n,
    value: (l: HistoryEntry[]) => longestWeekStreak(l, goal)?.weeks ?? 0,
  })),
  ...[10, 25, 50, 100].map((n) => ({ id: `workouts${n}`, name: t('{n} workouts', { n }), target: n, value: (l: HistoryEntry[]) => l.filter((e) => e.rounds > 0).length })),
  ...[500, 1000, 2500, 5000, 10000].map((n) => ({ id: `reps${n}`, name: t('{n} reps in total', { n: num(n) }), target: n, value: (l: HistoryEntry[]) => sum(l, (e) => e.reps) })),
  { id: 'day300', name: t('300 reps in one day'), target: 300, value: (l) => bestDay(l)?.reps ?? 0 },
  { id: 'weeks26', name: t('{n} weeks in a row at {goal} days', { n: 26, goal }), target: 26, value: (l) => longestWeekStreak(l, goal)?.weeks ?? 0 },
  { id: 'watch', name: t('First workout on the watch'), target: 1, value: (l) => l.filter((e) => e.source === 'watch').length },
];

/** Every achievement with its progress; earned ones carry the time of the workout that earned them. */
export function achievements(log: HistoryEntry[], goal = DEFAULT_WEEK_GOAL): Achievement[] {
  const sorted = [...log].sort((a, b) => a.at - b.at);
  return defs(goal).map((def) => {
    const value = Math.min(def.target, def.value(sorted));
    if (value < def.target) return { id: def.id, name: def.name, target: def.target, value };
    // Earned: find the first workout after which the target was met (progress never goes down
    // as workouts are added, so a binary search over the log prefix works).
    let lo = 1;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (def.value(sorted.slice(0, mid)) >= def.target) hi = mid;
      else lo = mid + 1;
    }
    return { id: def.id, name: def.name, target: def.target, value, earnedAt: sorted[lo - 1].at };
  });
}

/**
 * "Am I getting stronger?": average weekly reps over the last `span` complete
 * weeks against the `span` weeks before them. The current, unfinished week is
 * left out. `change` is null when the earlier period has no reps.
 */
export function weeklyTrend(log: HistoryEntry[], now: number, span = 4): { recent: number; previous: number; change: number | null; weeks: number } {
  const days = dayTotals(log);
  const thisMonday = weekStart(dayOf(now));
  const weekReps = (monday: number): number => {
    let sum = 0;
    for (let i = 0; i < 7; i++) sum += days.get(monday + i)?.reps ?? 0;
    return sum;
  };
  let recent = 0;
  let previous = 0;
  for (let w = 1; w <= span; w++) recent += weekReps(thisMonday - 7 * w);
  for (let w = span + 1; w <= 2 * span; w++) previous += weekReps(thisMonday - 7 * w);
  // A young log is averaged over the complete weeks it covers, not over weeks before it began.
  const firstWeek = days.size > 0 ? weekStart(Math.min(...days.keys())) : thisMonday;
  const weeks = Math.min(span, Math.max(1, Math.round((thisMonday - firstWeek) / 7)));
  recent = Math.round(recent / weeks);
  previous = Math.round(previous / span);
  // Compare only when the log reaches back over the whole earlier window: a log that starts partway
  // through it would read as a big rise that is only missing history.
  const firstDay = Math.min(...days.keys());
  const covered = days.size > 0 && firstDay <= thisMonday - 7 * 2 * span + 6;
  return { recent, previous, change: covered && previous > 0 ? Math.round(((recent - previous) / previous) * 100) : null, weeks };
}

export interface PlanShape {
  rounds: number;
  restSec: number;
  /** Countdown before each exercise, seconds. */
  delaySec: number;
  /** Exercises in each round (skipped ones left out). */
  exercises: number;
  /** Reps in one round. */
  repsPerRound: number;
}

/** Seconds per rep when there is no history to learn from. */
const DEFAULT_SEC_PER_REP = 3;

/**
 * Minutes the plan should take: reps × seconds per rep (learned from the last
 * five workouts, after taking out their rest and lead-ins) + rest between
 * rounds + the pause before each exercise. Changes with the plan, not with the
 * length of past sessions.
 */
export function estimateMinutes(plan: PlanShape, log: HistoryEntry[]): number {
  const rates = log
    .filter((e) => e.reps > 0 && e.minutes > 0 && e.rounds > 0)
    .slice(-5)
    .map((e) => {
      const exercises = e.exercises?.length || plan.exercises;
      const work = e.minutes * 60 - plan.restSec * (e.rounds - 1) - plan.delaySec * exercises * e.rounds;
      return Math.min(10, Math.max(1.5, work / e.reps));
    });
  // Weighted by reps: a tiny partial workout (2 reps in a minute) must not swing the estimate.
  const recent = log.filter((e) => e.reps > 0 && e.minutes > 0 && e.rounds > 0).slice(-5);
  const repsSum = recent.reduce((a, e) => a + e.reps, 0);
  const secPerRep = rates.length ? rates.reduce((a, r, i) => a + r * recent[i].reps, 0) / repsSum : DEFAULT_SEC_PER_REP;
  const sec = plan.repsPerRound * plan.rounds * secPerRep + plan.restSec * Math.max(0, plan.rounds - 1) + plan.delaySec * plan.exercises * plan.rounds;
  return Math.max(1, Math.round(sec / 60));
}
