import { describe, expect, it } from 'vitest';
import { dayOf, type HistoryEntry } from './history';
import { achievements, bestDay, bestWeek, dayTotals, exerciseTotals, longestStreak, milestone, thisWeek, weekStart, weeklyTrend } from './stats';

const DAY = 86400000;
// Wednesday 2 December 2026, midday local time.
const wed = new Date(2026, 11, 2, 12).getTime();

const entry = (daysAgo: number, reps = 100, extra: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id: `e${daysAgo}-${reps}-${Math.random()}`,
  at: wed - daysAgo * DAY,
  sequenceId: 'default',
  sequenceName: 'Kettlebell Flow',
  rounds: 5,
  plannedRounds: 5,
  reps,
  minutes: 30,
  ...extra,
});

describe('stats', () => {
  it('weeks start on Monday', () => {
    const today = dayOf(wed);
    expect(weekStart(today)).toBe(today - 2);
    expect(weekStart(today - 2)).toBe(today - 2);
    expect(weekStart(today - 3)).toBe(today - 9); // Sunday belongs to the week before
  });

  it('adds up days and marks full ones', () => {
    const totals = dayTotals([entry(0, 100), entry(0, 50, { rounds: 2 }), entry(1, 70, { rounds: 3 })]);
    expect(totals.get(dayOf(wed))).toEqual({ reps: 150, rounds: 7, workouts: 2, full: true });
    expect(totals.get(dayOf(wed) - 1)?.full).toBe(false);
  });

  it('finds the longest streak, best day and best week', () => {
    const log = [entry(10, 80), entry(9, 90), entry(8, 400), entry(5, 60), entry(1, 100), entry(0, 120)];
    expect(longestStreak(log)).toEqual({ days: 3, end: dayOf(wed) - 8 });
    expect(bestDay(log)).toEqual({ reps: 400, day: dayOf(wed) - 8 });
    // 9, 8 and 5 days ago are the Monday, Tuesday and Friday of last week.
    expect(bestWeek(log)).toEqual({ reps: 550, start: dayOf(wed) - 9 });
    expect(longestStreak([])).toBeNull();
  });

  it('compares this week with last week up to the same weekday', () => {
    const log = [entry(9, 30), entry(8, 40), entry(6, 500), entry(2, 60), entry(0, 70)];
    const w = thisWeek(log, wed);
    expect(w.bars).toEqual([60, 0, 70, 0, 0, 0, 0]);
    expect(w.total).toBe(130);
    expect(w.todayIndex).toBe(2);
    expect(w.lastWeekSoFar).toBe(70); // last Mon + Tue + Wed; last Friday's 500 is not counted yet
  });

  it('picks the milestone being worked towards', () => {
    expect(milestone(0)).toEqual({ previous: 0, next: 100 });
    expect(milestone(853)).toEqual({ previous: 500, next: 1000 });
    expect(milestone(1000)).toEqual({ previous: 1000, next: 2500 });
  });

  it('totals reps per exercise from breakdowns', () => {
    const log = [
      entry(1, 30, { exercises: [{ exercise: 'rows', reps: 10 }, { exercise: 'swings', reps: 20 }] }),
      entry(0, 25, { exercises: [{ exercise: 'swings', reps: 25 }, { exercise: 'halos', reps: 0 }] }),
      entry(2, 99),
    ];
    expect(exerciseTotals(log)).toEqual([{ exercise: 'swings', reps: 45 }, { exercise: 'rows', reps: 10 }]);
  });

  it('awards achievements with the date they were earned', () => {
    const log = [entry(4, 200), entry(3, 200), entry(2, 200, { source: 'watch' }), entry(0, 50)];
    const byId = Object.fromEntries(achievements(log).map((a) => [a.id, a]));
    expect(byId.first.earnedAt).toBe(log[0].at);
    expect(byId.streak3.earnedAt).toBe(log[2].at);
    expect(byId.reps500.earnedAt).toBe(log[2].at);
    expect(byId.watch.earnedAt).toBe(log[2].at);
    expect(byId.streak7).toMatchObject({ value: 3, target: 7 });
    expect(byId.streak7.earnedAt).toBeUndefined();
    expect(byId.reps1000).toMatchObject({ value: 650, target: 1000 });
    expect(byId.workouts10.value).toBe(4);
  });
});

describe('weeklyTrend', () => {
  it('compares the last four complete weeks with the four before, leaving out this week', () => {
    // Wednesday: 2 days into this week. One workout per complete week.
    const log = [
      entry(0, 999), // this week: ignored
      ...[1, 2, 3, 4].map((w) => entry(2 + 7 * w - 3, 120)), // last 4 weeks
      ...[5, 6, 7, 8].map((w) => entry(2 + 7 * w - 3, 100)), // 4 weeks before
    ];
    expect(weeklyTrend(log, wed)).toEqual({ recent: 120, previous: 100, change: 20 });
  });

  it('has no change when the earlier weeks are empty', () => {
    expect(weeklyTrend([entry(5, 80)], wed)).toEqual({ recent: 20, previous: 0, change: null });
  });
});
