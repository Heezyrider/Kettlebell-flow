/**
 * The Progress tab (DESIGN.md): a year bezel with the trend in one sentence,
 * then records, this week, the calendar, reps per exercise and marks.
 */
import { h } from './dom';
import { icon } from './icons';
import { getExercise } from './exercises';
import { dayOf, type HistoryEntry, DIFFICULTY_LABELS } from './history';
import {
  achievements,
  bestDay,
  bestWeek,
  dayDate,
  dayTotals,
  exerciseTotals,
  daysThisWeek,
  longestWeekStreak,
  weekStreak,
  thisWeek,
  weekStart,
  weekTotals,
  weeklyTrend,
  type Achievement,
  type DayTotal,
} from './stats';

export interface ProgressState {
  /** 0 = the current month, -1 = last month, ... */
  monthOffset: number;
  /** Day whose workouts are listed under the calendar. */
  selectedDay: number | null;
  allAchievements: boolean;
  /** The "Records and marks" fold-out stays open across re-renders once opened. */
  recordsOpen: boolean;
  /** Set once the user moves the calendar; until then it opens on the last trained month. */
  calMoved?: boolean;
}

const fmt = (day: number, options: Intl.DateTimeFormatOptions): string => dayDate(day).toLocaleDateString(undefined, { timeZone: 'UTC', ...options });
const shortDate = (day: number): string => fmt(day, { day: 'numeric', month: 'short' });
const num = (n: number): string => n.toLocaleString();
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WEEKDAYS_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function bar(fraction: number, cls = ''): HTMLElement {
  const fill = h('i', null);
  fill.style.width = `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`;
  return h('div', { class: `meter ${cls}` }, fill);
}

function recordRow(label: string, value: string, detail: string): HTMLElement {
  return h('div', { class: 'rec-row' }, h('span', null, label), h('b', null, value), h('small', null, detail));
}

/** One earned mark and its date. Marks are surprises: unearned ones and their progress are never shown (user decision). */
function achievementRow(a: Achievement): HTMLElement {
  const earned = a.earnedAt !== undefined;
  return h(
    'div',
    { class: `ach${earned ? ' earned' : ''}` },
    h('i', { class: 'ach-mark', 'aria-hidden': 'true' }),
    h(
      'div',
      { class: 'ach-body' },
      h('b', null, a.name),
      earned ? h('small', null, new Date(a.earnedAt as number).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })) : null,
    ),
  );
}

const SVG = 'http://www.w3.org/2000/svg';
function sv<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text?: string): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

/**
 * The year bezel: one tick per day of the calendar year (trained days raised,
 * this week in lume, the best day in orange), an inner ring of weekly
 * volume, month initials outside, marks for achievements earned this year, and
 * the hand on today.
 */
function yearDial(log: HistoryEntry[], days: Map<number, DayTotal>, now: number, streak: number, goal: number): HTMLElement {
  const C = 150;
  const TAU = Math.PI * 2;
  const year = new Date(now).getFullYear();
  const first = dayOf(new Date(year, 0, 1).getTime());
  const length = dayOf(new Date(year + 1, 0, 1).getTime()) - first;
  const today = dayOf(now);
  const angle = (day: number): number => ((day - first + 0.5) / length) * TAU;
  const at = (r: number, a: number): [number, number] => [C + r * Math.sin(a), C - r * Math.cos(a)];
  const line = (r0: number, r1: number, a: number, cls: string): SVGLineElement => {
    const [x0, y0] = at(r0, a);
    const [x1, y1] = at(r1, a);
    return sv('line', { x1: x0.toFixed(2), y1: y0.toFixed(2), x2: x1.toFixed(2), y2: y1.toFixed(2), class: cls });
  };

  const svg = sv('svg', { viewBox: '0 0 300 300', role: 'img' });
  let yearReps = 0;
  let trained = 0;
  let best = { day: -1, reps: 0 };
  for (let d = first; d < first + length; d++) {
    const t = days.get(d);
    if (t) {
      yearReps += t.reps;
      if (t.rounds > 0) trained++;
      if (t.reps > best.reps) best = { day: d, reps: t.reps };
    }
  }
  for (let d = first; d < first + length; d++) {
    const t = days.get(d);
    const a = angle(d);
    if (!t) svg.append(line(128, d > today ? 124 : 122, a, `yd-day${d > today ? ' future' : ''}`));
    else svg.append(line(134, 116, a, `yd-day on${t.full ? ' full' : ''}${d === best.day ? ' best' : ''}${d >= weekStart(today) ? ' now' : ''}`));
  }

  // Weekly volume: one radial bar per week, length = reps that week.
  const weeks = weekTotals(log);
  let top = 1;
  for (const [monday, w] of weeks) if (monday + 6 >= first && monday < first + length) top = Math.max(top, w.reps);
  for (let monday = weekStart(first); monday < first + length; monday += 7) {
    const w = weeks.get(monday);
    if (!w || monday > today) continue;
    // The last four weeks read first; older weeks fade back (user choice).
    const old = monday < weekStart(today) - 21;
    svg.append(line(96, 96 + (w.reps / top) * 16, angle(Math.max(first, monday) + 3), `yd-week${old ? ' old' : ''}`));
  }

  // Month initials outside the bezel.
  for (let m = 0; m < 12; m++) {
    const d = dayOf(new Date(year, m, 1).getTime());
    const [x, y] = at(147, angle(d) + (TAU / 12) * 0.5);
    svg.append(sv('text', { x: x.toFixed(1), y: (y + 3.5).toFixed(1), class: 'yd-month' }, new Date(year, m, 1).toLocaleDateString(undefined, { month: 'narrow' })));
  }

  // What each ring is, printed faintly into the ring at twelve like a watch face (user choice).
  const defs = sv('defs', {});
  svg.append(defs);
  const ringLabel = (r: number, text: string, id: string): void => {
    const [x0, y0] = at(r, -0.4);
    const [x1, y1] = at(r, 0.4);
    defs.append(sv('path', { id, d: `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}` }));
    const t = sv('text', { class: 'yd-legend', 'aria-hidden': 'true' });
    t.append(sv('textPath', { href: `#${id}`, startOffset: '50%' }, text));
    svg.append(t);
  };
  ringLabel(143, 'MONTHS', 'yd-l-months');
  ringLabel(122.5, 'DAYS', 'yd-l-days');
  ringLabel(101.5, 'WEEKS', 'yd-l-weeks');

  // Achievements earned this year, engraved as small marks just outside the ticks.
  for (const a of achievements(log, goal)) {
    if (a.earnedAt === undefined) continue;
    const d = dayOf(a.earnedAt);
    if (d < first || d >= first + length) continue;
    const [x, y] = at(114, angle(d));
    svg.append(sv('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 1.9, class: 'yd-mark' }));
  }

  // Sub-dials and the year's total.
  const sub = (cx: number, value: string, caption: string): void => {
    svg.append(
      sv('circle', { cx, cy: C, r: 35, class: 'subdial' }),
      sv('text', { x: cx, y: C + 2, class: 'subdial-val' }, value),
      sv('text', { x: cx, y: C + 18, class: 'subdial-cap' }, caption),
    );
  };
  sub(C - 54, String(trained), 'days');
  sub(C + 54, String(streak), 'wk run');
  svg.append(
    sv('text', { x: C, y: C + 58, class: 'yd-total' }, num(yearReps)),
    sv('text', { x: C, y: C + 74, class: 'dial-cap' }, `reps in ${year}`),
  );
  // The hand stops short of the day ticks, so today's and this week's marks stay visible.
  const [hx, hy] = at(104, angle(today));
  svg.append(sv('line', { x1: C, y1: C, x2: hx.toFixed(2), y2: hy.toFixed(2), class: 'dial-hand' }), sv('circle', { cx: C, cy: C, r: 5, class: 'dial-pin' }));
  svg.setAttribute('aria-label', `${year}: ${num(yearReps)} reps on ${trained} days; ${streak} weeks in a row at ${goal} days.`);

  const dial = h('div', { class: 'sdial sapphire' });
  dial.append(svg);
  return h('div', { class: 'year-wrap' }, dial);
}

export function progressCards(
  log: HistoryEntry[],
  now: number,
  state: ProgressState,
  rerender: () => void,
  goal: number,
): HTMLElement[] {
  const today = dayOf(now);
  const days = dayTotals(log);
  const totalReps = log.reduce((a, e) => a + e.reps, 0);
  const totalRounds = log.reduce((a, e) => a + e.rounds, 0);
  const cards: HTMLElement[] = [];

  /* ---- year bezel + the trend in one sentence ---- */
  // A brand-new log: one sentence and nothing else, instead of a wall of zeros.
  if (!log.length) {
    cards.push(
      h('p', { class: 'trend' }, 'No workouts yet. Start one from Today: it appears on this year\'s dial, and after a few weeks this page shows whether you are getting stronger.'),
    );
    return cards;
  }
  const streak = weekStreak(log, now, goal);
  const trend = weeklyTrend(log, now);
  cards.push(yearDial(log, days, now, streak, goal));
  // What the two sub-dials count, in words; with no run yet, last week's days instead of a bold zero.
  // Same rule as the sub-dial and the week: a day counts once a round was finished (user decision).
  const trainedDays = [...days].filter(([d, t]) => t.rounds > 0 && d >= dayOf(new Date(new Date(now).getFullYear(), 0, 1).getTime())).length;
  const lastWeekDays = daysThisWeek(log, now - 7 * 86400000);
  // A log that began this week, or part-way through last week, has no full "last week" to compare with: those lines are left out, not shown as zeros.
  // "Had" = the log reaches back to last Monday or before, so the whole of last week is in it.
  const hadLastWeek = Math.min(...days.keys()) <= weekStart(today) - 7;
  cards.push(
    h(
      'p',
      { class: 'trend' },
      h('b', null, `${trainedDays} training ${trainedDays === 1 ? 'day' : 'days'}`),
      ' this year. ',
      streak > 0
        ? [h('b', null, `${streak} ${streak === 1 ? 'week' : 'weeks'} in a row`), ` at ${goal} days.`]
        : hadLastWeek
          ? `Last week: ${lastWeekDays} of ${goal} days.`
          : '',
    ),
  );
  cards.push(
    h(
      'p',
      { class: 'trend' },
      trend.recent === 0 && trend.previous === 0
        ? 'Train for a few weeks and the trend shows here: your weekly reps against the month before.'
        : trend.change === null
          ? [h('b', null, num(trend.recent)), trend.weeks === 1 ? ' reps last week.' : ` reps a week over the last ${trend.weeks === 4 ? 'four' : trend.weeks} weeks.`]
          : trend.change === 0
            ? [h('b', null, num(trend.recent)), ` reps a week over the last four weeks, level with the four before (${num(trend.previous)}).`]
            : [
                h('b', null, num(trend.recent)),
                ' reps a week over the last four weeks, ',
                h('b', { class: trend.change > 0 ? 'up' : 'down' }, `${trend.change > 0 ? 'up' : 'down'} ${Math.abs(trend.change)}%`),
                ` on the four before (${num(trend.previous)}).`,
              ],
    ),
  );

  /* ---- records and all-time ---- */
  const bd = bestDay(log);
  const ls = longestWeekStreak(log, goal);
  const folded: HTMLElement[] = [];
  const bw = bestWeek(log);
  const rated = log.filter((e) => e.difficulty !== undefined).slice(-5);
  const avg = rated.length ? (rated.reduce((a, e) => a + (e.difficulty as number), 0) / rated.length).toFixed(1) : '–';
  if (log.length) {
    folded.push(
      h(
        'section',
        { class: 'card' },
        recordRow('All time', num(totalReps), `${num(log.length)} workouts, ${num(totalRounds)} rounds.`),
        recordRow('Best day', bd ? num(bd.reps) : '–', bd ? shortDate(bd.day) : ''),
        recordRow('Best week', bw ? num(bw.reps) : '–', bw ? `${shortDate(bw.start)} – ${shortDate(bw.start + 6)}` : ''),
        recordRow('Longest run', ls ? `${ls.weeks}` : '–', ls ? `weeks at ${goal} days, to ${shortDate(ls.end + 6)}` : `weeks at ${goal} days`),
        recordRow('Effort, last 5', avg, 'of 6'),
      ),
    );
  }

  /* ---- calendar ---- */
  const base = new Date(now);
  // Early in a month the calendar would open empty: start on the month of the last workout instead.
  if (!state.calMoved && log.length) {
    const last = new Date(Math.max(...log.map((e) => e.at)));
    state.monthOffset = (last.getFullYear() - base.getFullYear()) * 12 + last.getMonth() - base.getMonth();
  }
  const first = new Date(base.getFullYear(), base.getMonth() + state.monthOffset, 1);
  const firstDay = dayOf(first.getTime());
  const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const recordDay = bd?.day;
  const cells: HTMLElement[] = WEEKDAYS.map((d) => h('span', { class: 'cal-head' }, d));
  cells.push(h('span', { class: 'cal-head' }, 'Week'));
  // Week sums come from the whole log, so a week that spans two months shows its full total.
  const weekReps = weekTotals(log);
  for (let slot = 0; slot < Math.ceil((lead + length) / 7) * 7; slot++) {
    const date = slot - lead + 1;
    if (date < 1 || date > length) {
      // A neighbouring month's day: shown faintly with its reps, so the week total adds up to what is on screen.
      const day = firstDay + date - 1;
      const t = days.get(day);
      cells.push(h('span', { class: 'cal-day other', 'aria-hidden': 'true' }, h('small', null, dayDate(day).getUTCDate()), t ? h('b', null, num(t.reps)) : null));
    } else {
      const day = firstDay + date - 1;
      const t = days.get(day);
      const cls = ['cal-day', t ? (t.full ? 'full' : t.rounds > 0 ? 'part' : 'started') : '', day === today ? 'today' : '', day === state.selectedDay ? 'selected' : '', t && day === recordDay ? 'best' : '']
        .filter(Boolean)
        .join(' ');
      cells.push(
        h(
          'button',
          {
            type: 'button',
            class: cls,
            disabled: !t,
            'aria-label': `${shortDate(day)}${t ? `, ${t.reps} reps, ${t.full ? 'all rounds' : t.rounds > 0 ? 'partial' : 'started, no round finished'}${day === recordDay ? ', best day' : ''}` : ''}${day === today ? ', today' : ''}`,
            'aria-pressed': t ? String(day === state.selectedDay) : undefined,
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
      const sum = weekReps.get(weekStart(firstDay + slot - lead - 6))?.reps ?? 0;
      cells.push(h('span', { class: `cal-sum${sum ? ' has' : ''}` }, sum ? num(sum) : ''));
    }
  }
  const todayTotal = days.get(today);
  const selected = state.selectedDay === null ? [] : log.filter((e) => dayOf(e.at) === state.selectedDay);
  // Months before the first workout hold nothing: stop there.
  const firstLogged = log.length ? Math.min(...log.map((e) => e.at)) : now;
  const firstMonth = new Date(firstLogged).getFullYear() * 12 + new Date(firstLogged).getMonth();
  const shownMonth = first.getFullYear() * 12 + first.getMonth();
  const nav = (delta: number, label: 'left' | 'right', disabled = false): HTMLElement =>
    h(
      'button',
      {
        type: 'button',
        class: 'btn icon',
        disabled,
        'aria-label': delta < 0 ? 'Previous month' : 'Next month',
        onclick: () => {
          state.monthOffset += delta;
          state.calMoved = true;
          state.selectedDay = null;
          rerender();
        },
      },
      icon(label),
    );
  const calendar = h(
      'section',
      { class: 'card' },
      h(
        'div',
        { class: 'field-row' },
        h('h2', { class: 'label' }, 'Calendar'),
        // Lume only for a full day; a partial day is cream, a day that does not count is muted (DESIGN.md).
        todayTotal
          ? h('span', { class: `today${todayTotal.full ? ' done' : todayTotal.rounds > 0 ? ' part' : ' started'}` }, `Today: ${num(todayTotal.reps)} reps`)
          : null,
      ),
      h(
        'div',
        { class: 'field-row' },
        nav(-1, 'left', shownMonth <= firstMonth),
        h('b', { class: 'cal-title' }, first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })),
        nav(1, 'right', state.monthOffset >= 0),
      ),
      h('div', { class: 'cal' }, cells),
      h(
        'div',
        { class: 'cal-legend' },
        h('span', null, h('i', { class: 'cal-key part' }), 'partial'),
        h('span', null, h('i', { class: 'cal-key full' }), 'all rounds'),
        h('span', null, h('i', { class: 'cal-key best' }), 'best day'),
        h('span', null, h('i', { class: 'cal-key today' }), 'today'),
      ),
      selected.length
        ? h(
            'ul',
            { class: 'hist-list day-list' },
            selected.map((e) =>
              h(
                'li',
                { class: 'hist-row' },
                h('span', { class: 'hist-date' }, new Date(e.at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })),
                h('span', { class: 'hist-main' }, `${e.rounds} of ${e.plannedRounds}\u00a0rounds, ${num(e.reps)}\u00a0reps, ${e.minutes < 1 ? 'under\u00a01\u00a0min' : `${e.minutes}\u00a0min`}`),
                e.difficulty ? h('span', { class: 'hist-rate' }, `${e.difficulty}/6 ${DIFFICULTY_LABELS[e.difficulty - 1]}`) : null,
              ),
            ),
          )
        : h('p', { class: 'muted small' }, 'Tap a day to see its workouts. Edit them in the Log below.'),
    );

  /* ---- this week ---- */
  const week = thisWeek(log, now);
  // The meter's full scale: the best day of the last four weeks, so a normal day sits below the top.
  const top = Math.max(1, ...week.bars, ...[...Array(28).keys()].map((i) => days.get(today - i)?.reps ?? 0));
  const LEVELS = 14;
  const change = week.lastWeekSoFar > 0 ? Math.round(((week.total - week.lastWeekSoFar) / week.lastWeekSoFar) * 100) : null;
  const lastWeek = [...Array(7).keys()].reduce((a, i) => a + (days.get(weekStart(today) - 7 + i)?.reps ?? 0), 0);
  const trainedThisWeek = daysThisWeek(log, now);
  // A comparison mid-day before training would read as a drop; show it once today is done.
  const showChange = change !== null && (days.get(today)?.rounds ?? 0) > 0;
  cards.push(
    h(
      'section',
      { class: 'card' },
      h(
        'div',
        { class: 'field-row' },
        h('h2', { class: 'label' }, 'This week'),
        h('span', { class: trainedThisWeek >= goal ? 'up' : 'muted' }, `${trainedThisWeek} of ${goal} days`),
      ),
      // An empty week is one line, not an empty chart.
      week.total === 0
        ? h('p', { class: 'muted small' }, hadLastWeek ? `No training yet this week. Last week: ${num(lastWeek)} reps.` : 'No training yet this week.')
        : h(
        'div',
        { class: 'bars' },
        // A level meter per day (user choice, after old Saab gauges): phosphor-green segments; the best day's top one is orange.
        week.bars.map((reps, i) => {
          const lit = reps ? Math.max(1, Math.round((reps / top) * LEVELS)) : 0;
          // Orange means "best": only the week's best counted day gets the orange top segment (user choice).
          const counted = (j: number): boolean => (days.get(weekStart(today) + j)?.rounds ?? 0) > 0;
          const weekBest = Math.max(0, ...week.bars.map((r, j) => (counted(j) ? r : 0)));
          const best = reps > 0 && counted(i) && reps === weekBest;
          // A day with no finished round is not a training day: its segments stay unlit grey.
          const started = reps > 0 && (days.get(weekStart(today) + i)?.rounds ?? 0) === 0;
          const ladder = h('div', { class: 'vu', 'aria-hidden': 'true' });
          for (let j = LEVELS - 1; j >= 0; j--) ladder.append(h('i', { class: j < lit - 1 ? 'on' : j === lit - 1 ? (best ? 'peak' : 'on') : '' }));
          return h(
            'div',
            { class: `bar-col${i === week.todayIndex ? ' today' : ''}${started ? ' started' : ''}`, 'aria-label': `${WEEKDAYS_LONG[i]}: ${reps ? `${num(reps)} reps` : 'no training'}` },
            h('small', null, reps ? num(reps) : ''),
            ladder,
            h('span', { 'aria-hidden': 'true' }, WEEKDAYS[i]),
          );
        }),
      ),
      week.total === 0
        ? null
        : h(
            'span',
            null,
            h('b', null, num(week.total)),
            hadLastWeek ? ' reps. Last week by this day: ' : ' reps.',
            hadLastWeek ? h('b', null, num(week.lastWeekSoFar)) : null,
            showChange ? h('span', { class: (change as number) > 0 ? 'up' : 'muted' }, ` (${(change as number) > 0 ? '+' : '−'}${Math.abs(change as number)}%)`) : '',
          ),
      // "Last week" is already in the lead line and the comparison above: no third figure.
    ),
  );
  cards.push(calendar);

  /* ---- exercises ---- */
  const byExercise = exerciseTotals(log);
  if (byExercise.length) {
    const most = byExercise[0].reps;
    folded.push(
      h(
        'section',
        { class: 'card' },
        h('h2', { class: 'label' }, 'Reps per exercise'),
        byExercise.map((x) => h('div', { class: 'ex-row' }, h('span', null, getExercise(x.exercise).name), h('b', null, num(x.reps)), bar(x.reps / most, 'thin'))),
        h('span', { class: 'muted small' }, 'From workouts that have a per-exercise record.'),
      ),
    );
  }

  /* ---- achievements ---- */
  const all = achievements(log, goal);
  const earned = all.filter((a) => a.earnedAt !== undefined).sort((a, b) => (b.earnedAt as number) - (a.earnedAt as number));
  folded.push(
    h(
      'section',
      { class: 'card' },
      h('h2', { class: 'label' }, earned.length ? `Marks earned: ${earned.length}` : 'Marks'),
      earned.length ? (state.allAchievements ? earned : earned.slice(0, 3)).map(achievementRow) : h('p', { class: 'muted small' }, 'Marks appear here as you earn them.'),
      earned.length > 3
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn',
              onclick: () => {
                state.allAchievements = !state.allAchievements;
                rerender();
              },
            },
            state.allAchievements ? 'Show fewer' : `All ${earned.length} marks`,
          )
        : null,
    ),
  );

  // Records, reps per exercise and marks fold away behind one control (DESIGN.md, Progress).
  cards.push(
    h(
      'details',
      { class: 'adjust records-fold', open: state.recordsOpen },
      h('summary', { onclick: () => (state.recordsOpen = !state.recordsOpen) }, 'Records and marks'),
      h('div', { class: 'adjust-body' }, folded),
    ),
  );
  return cards;
}
