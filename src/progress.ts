/** The Progress tab: totals, records, calendar, weekly bars, exercises and achievements. */
import { h } from './dom';
import { getExercise } from './exercises';
import { dayOf, dayStreak, doneToday, type HistoryEntry } from './history';
import {
  achievements,
  bestDay,
  bestWeek,
  dayDate,
  dayTotals,
  exerciseTotals,
  longestStreak,
  milestone,
  thisWeek,
  weekStart,
  type Achievement,
} from './stats';

export interface ProgressState {
  /** 0 = the current month, -1 = last month, ... */
  monthOffset: number;
  /** Day whose workouts are listed under the calendar. */
  selectedDay: number | null;
  allAchievements: boolean;
}

const fmt = (day: number, options: Intl.DateTimeFormatOptions): string => dayDate(day).toLocaleDateString(undefined, { timeZone: 'UTC', ...options });
const shortDate = (day: number): string => fmt(day, { day: 'numeric', month: 'short' });
const num = (n: number): string => n.toLocaleString();
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

function bar(fraction: number, cls = ''): HTMLElement {
  const fill = h('i', null);
  fill.style.width = `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`;
  return h('div', { class: `meter ${cls}` }, fill);
}

function tile(value: string, label: string): HTMLElement {
  return h('div', { class: 'tile' }, h('b', null, value), h('span', null, label));
}

function record(label: string, value: string, detail: string): HTMLElement {
  return h('div', { class: 'tile record' }, h('span', null, label), h('b', null, value), h('small', null, detail));
}

function achievementRow(a: Achievement): HTMLElement {
  const earned = a.earnedAt !== undefined;
  return h(
    'div',
    { class: `ach${earned ? ' earned' : ''}` },
    h('span', { class: 'ach-mark' }, earned ? '★' : '☆'),
    h(
      'div',
      { class: 'ach-body' },
      h('b', null, a.name),
      earned
        ? h('small', null, new Date(a.earnedAt as number).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }))
        : [h('small', null, `${num(a.value)} / ${num(a.target)}`), bar(a.value / a.target, 'thin')],
    ),
  );
}

export function progressCards(
  log: HistoryEntry[],
  now: number,
  state: ProgressState,
  rerender: () => void,
  entryRow: (e: HistoryEntry) => HTMLElement,
): HTMLElement[] {
  const today = dayOf(now);
  const days = dayTotals(log);
  const totalReps = log.reduce((a, e) => a + e.reps, 0);
  const totalRounds = log.reduce((a, e) => a + e.rounds, 0);
  const cards: HTMLElement[] = [];

  /* ---- all time ---- */
  const goal = milestone(totalReps);
  cards.push(
    h(
      'section',
      { class: 'card hero' },
      h('span', { class: 'label' }, 'All time'),
      h(
        'div',
        { class: 'field-row' },
        h('div', null, h('div', { class: 'hero-number' }, num(totalReps)), h('div', { class: 'muted' }, 'reps')),
        h('div', { class: 'hero-next' }, h('span', { class: 'label' }, 'next'), h('b', null, num(goal.next))),
      ),
      bar((totalReps - goal.previous) / (goal.next - goal.previous)),
      h('span', { class: 'muted small' }, `${num(goal.next - totalReps)} to go · ${num(log.length)} workouts · ${num(totalRounds)} rounds`),
    ),
  );

  /* ---- tiles ---- */
  const week = thisWeek(log, now);
  const rated = log.filter((e) => e.difficulty !== undefined).slice(-5);
  const avg = rated.length ? (rated.reduce((a, e) => a + (e.difficulty as number), 0) / rated.length).toFixed(1) : '–';
  cards.push(
    h(
      'div',
      { class: 'tiles' },
      tile(String(dayStreak(log, now)), 'day streak'),
      tile(`${week.bars.filter((r) => r > 0).length}/7`, 'days this week'),
      tile(avg, 'avg rating, last 5'),
    ),
  );

  /* ---- records ---- */
  const bd = bestDay(log);
  const ls = longestStreak(log);
  const bw = bestWeek(log);
  if (log.length) {
    cards.push(
      h(
        'section',
        { class: 'card' },
        h('span', { class: 'label' }, 'Records'),
        h(
          'div',
          { class: 'tiles' },
          record('Best day', bd ? num(bd.reps) : '–', bd ? shortDate(bd.day) : ''),
          record('Longest streak', ls ? String(ls.days) : '–', ls ? `days · ${shortDate(ls.end)}` : ''),
          record('Best week', bw ? num(bw.reps) : '–', bw ? `${shortDate(bw.start)} – ${shortDate(bw.start + 6)}` : ''),
        ),
      ),
    );
  }

  /* ---- calendar ---- */
  const base = new Date(now);
  const first = new Date(base.getFullYear(), base.getMonth() + state.monthOffset, 1);
  const firstDay = dayOf(first.getTime());
  const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const recordDay = bd?.day;
  const cells: HTMLElement[] = WEEKDAYS.map((d) => h('span', { class: 'cal-head' }, d));
  cells.push(h('span', { class: 'cal-head' }, 'Σ'));
  let weekSum = 0;
  for (let slot = 0; slot < Math.ceil((lead + length) / 7) * 7; slot++) {
    const date = slot - lead + 1;
    if (date < 1 || date > length) {
      cells.push(h('span', { class: 'cal-day blank' }));
    } else {
      const day = firstDay + date - 1;
      const t = days.get(day);
      weekSum += t?.reps ?? 0;
      const cls = ['cal-day', t ? (t.full ? 'full' : 'part') : '', day === today ? 'today' : '', day === state.selectedDay ? 'selected' : '', t && day === recordDay ? 'best' : '']
        .filter(Boolean)
        .join(' ');
      cells.push(
        h(
          'button',
          {
            type: 'button',
            class: cls,
            disabled: !t,
            'aria-label': `${shortDate(day)}${t ? `, ${t.reps} reps` : ''}`,
            onclick: () => {
              state.selectedDay = state.selectedDay === day ? null : day;
              rerender();
            },
          },
          h('small', null, date),
          t ? h('b', null, num(t.reps)) : null,
        ),
      );
    }
    if (slot % 7 === 6) {
      cells.push(h('span', { class: `cal-sum${weekSum ? ' has' : ''}` }, weekSum ? num(weekSum) : ''));
      weekSum = 0;
    }
  }
  const todayTotal = days.get(today);
  const selected = state.selectedDay === null ? [] : log.filter((e) => dayOf(e.at) === state.selectedDay);
  const nav = (delta: number, label: string, disabled = false): HTMLElement =>
    h(
      'button',
      {
        type: 'button',
        class: 'btn icon',
        disabled,
        'aria-label': delta < 0 ? 'Previous month' : 'Next month',
        onclick: () => {
          state.monthOffset += delta;
          state.selectedDay = null;
          rerender();
        },
      },
      label,
    );
  cards.push(
    h(
      'section',
      { class: 'card' },
      h(
        'div',
        { class: 'field-row' },
        h('span', null, h('b', null, 'Today'), ` · ${fmt(today, { weekday: 'long', day: 'numeric', month: 'short' })}`),
        h('span', { class: `today${doneToday(log, now) ? ' done' : ''}` }, todayTotal ? `✓ ${num(todayTotal.reps)} reps` : 'nothing yet'),
      ),
      h(
        'div',
        { class: 'field-row' },
        nav(-1, '‹'),
        h('b', { class: 'cal-title' }, first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })),
        nav(1, '›', state.monthOffset >= 0),
      ),
      h('div', { class: 'cal' }, cells),
      h(
        'div',
        { class: 'cal-legend' },
        h('span', null, h('i', { class: 'cal-key part' }), 'partial'),
        h('span', null, h('i', { class: 'cal-key full' }), 'all rounds'),
        h('span', null, h('i', { class: 'cal-key best' }), 'best day'),
      ),
      selected.length ? h('ul', { class: 'hist-list' }, selected.map(entryRow)) : h('p', { class: 'muted small' }, 'Tap a day to see and edit its workouts.'),
    ),
  );

  /* ---- this week ---- */
  const top = Math.max(1, ...week.bars);
  const change = week.lastWeekSoFar > 0 ? Math.round(((week.total - week.lastWeekSoFar) / week.lastWeekSoFar) * 100) : null;
  const lastWeek = [...Array(7).keys()].reduce((a, i) => a + (days.get(weekStart(today) - 7 + i)?.reps ?? 0), 0);
  cards.push(
    h(
      'section',
      { class: 'card' },
      h('span', { class: 'label' }, 'This week'),
      h(
        'div',
        { class: 'bars' },
        week.bars.map((reps, i) => {
          const column = h('i', null);
          column.style.height = `${Math.round((reps / top) * 100)}%`;
          return h('div', { class: `bar-col${i === week.todayIndex ? ' today' : ''}` }, h('small', null, reps ? num(reps) : ''), h('div', { class: 'bar-track' }, column), h('span', null, WEEKDAYS[i]));
        }),
      ),
      h(
        'span',
        null,
        h('b', null, num(week.total)),
        ' reps · last week by this day ',
        h('b', null, num(week.lastWeekSoFar)),
        change === null ? '' : h('span', { class: change >= 0 ? 'up' : 'down' }, ` (${change >= 0 ? '+' : ''}${change}%)`),
      ),
      h('span', { class: 'muted small' }, `Last week in full: ${num(lastWeek)} reps`),
    ),
  );

  /* ---- exercises ---- */
  const byExercise = exerciseTotals(log);
  if (byExercise.length) {
    const most = byExercise[0].reps;
    cards.push(
      h(
        'section',
        { class: 'card' },
        h('span', { class: 'label' }, 'Reps per exercise'),
        byExercise.map((x) => h('div', { class: 'ex-row' }, h('span', null, getExercise(x.exercise).name), h('b', null, num(x.reps)), bar(x.reps / most, 'thin'))),
        h('span', { class: 'muted small' }, 'From workouts that have a per-exercise record.'),
      ),
    );
  }

  /* ---- achievements ---- */
  const all = achievements(log);
  const earned = all.filter((a) => a.earnedAt !== undefined).sort((a, b) => (b.earnedAt as number) - (a.earnedAt as number));
  const open = all.filter((a) => a.earnedAt === undefined).sort((a, b) => b.value / b.target - a.value / a.target);
  cards.push(
    h(
      'section',
      { class: 'card' },
      h('span', { class: 'label' }, `Achievements ${earned.length} / ${all.length}`),
      state.allAchievements
        ? [...earned, ...open].map(achievementRow)
        : [
            earned.length ? h('span', { class: 'muted small' }, 'Latest') : null,
            ...earned.slice(0, 3).map(achievementRow),
            open.length ? h('span', { class: 'muted small' }, 'Next up') : null,
            ...open.slice(0, 3).map(achievementRow),
          ],
      h(
        'button',
        {
          type: 'button',
          class: 'btn',
          onclick: () => {
            state.allAchievements = !state.allAchievements;
            rerender();
          },
        },
        state.allAchievements ? 'Show fewer' : `All achievements (${all.length})`,
      ),
    ),
  );

  return cards;
}
