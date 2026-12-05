# Kettlebell Flow — Design

Read this before changing any screen on the phone (`src/`) or the watch (`watch/`). It wins over habit, over component-library defaults and over "what apps usually do". If something here is wrong, change this file in the same commit as the code.

## Principle

**A training chronograph.** One dial, one orange hand, 1970s quartz-watch lettering under smoked glass. Every screen should look like part of the same instrument, on the phone and on the wrist. Feel: calm ritual, precise instrument. Never toy-like.

## Medium, users, core task

- **Phone on the floor, 2–3 m away**, at hip height, in a home room under indoor light. During a set nobody touches it and nobody reads small text. The counting screen is read from across the room, and audio carries most feedback.
- **Phone in hand** for setup and progress: short sessions at arm's length, before and after training.
- **Watch on the wrist**: same sequence, glanced at mid-set, haptics when eyes are elsewhere.
- **Core task: start today's session in one press, then never touch the phone until the round ends.**

## Interaction model

| Screen | Model |
|---|---|
| **Today** (was Train) | The session *is* a dial. Bezel sectors = the exercises that are on in the sequence, orange when in the next workout and grey when skipped (user decision). Tap a sector, or the row in the list, to **skip it in the next workout only**; it comes back after that workout. A bezel tap names the exercise in the dial's centre for a moment ("SWINGS / skipped once"); "Turn all back on" restores every skip. A round counts as done even if exercises in it were skipped (user decision: you did less, not nothing), but a round where every exercise was skipped is a workout not done and does not count (user decision): there is no rest and no next round after it; the finish screen opens with "Restart round N" first, "Correct the reps" open to enter them by hand, and Leave or Save without rating (user decision). A workout ended before any round was finished is logged but is **not a training day** (it does not count towards the week, the year's days or marks); Today then reads "Started today: N reps" in muted grey, and the finish screen also offers "Leave without logging" (user decision). Turning an exercise **off for good** is a switch in the sequence editor. **Reps are edited right in the list:** tap the number, type, and it is saved to the sequence (1–99; a larger number becomes 99 and the hint line says so for 3 s). The crown-press wind-up dims every sector, then lights them one by one. During the first 3 workouts it **introduces the bezel** (user choice): about half a second per sector, the hand sweeps to it and the centre names it ("CLEANS / 5 reps"); after that the wind-up is quick again, and skipping from the bezel is a hidden feature, explained in How it works (user choice: a known cost for first-time users, accepted). The first time you skip from the list, a line right under that row says "You can also tap the dial to skip.", scrolled clear of the tab bar, for 5 s; it retires for good only once it has been on screen, or once the dial has been used (user choice). With every exercise skipped the headline says "Nothing planned" (said once: the reason is kept for screen readers, where it describes the disabled START), the dial's centre shows only a dash, and "Turn all back on" stays under the list. Sub-dials show rounds and rest and update live; their captions sit inside the ring, clear of its hairline. The reps on each sector are centred on the band and turned along it, upright on both halves of the dial, like an engraved bezel. **Start is the crown**, centred at three o'clock: a narrow, tall knob like a real crown, with START stacked top to bottom (user choice) in white on a deeper orange (`oklch(0.56 0.17 45)`, 4.6:1); it is the strongest element on the screen and the first tab stop, and when every exercise is skipped it is disabled with a one-line reason. The headline is the session ("5 rounds, about 32 min"); above it, the date ("Thu, Dec 3") and "This week: 2 of 4 days". "Done today" (lume) replaces the headline once it is true. The headline keeps two lines' height, so the list never jumps when it shortens. "This week: 5 of 4 days" stays an honest count when the goal is passed (user choice). Rounds, rest and sequence sit behind one fold-out. Small in-line actions ("Add a round", "Not now", "Turn all back on", which sits under the list so the rows never move when it appears: user choice) are 48px chips with a cream label on a dark granite texture, low-key, and a thin red-orange edge (`oklch(0.66 0.2 36)`; grey edge for the dismissive one), never filled orange: the crown is the only filled orange call to act (user choice). After a partial workout the headline reads "Done today: 1 of 5 rounds" with a muted "START: 5 rounds, about 31 min" under it: START always runs the whole session (user decision). After a partial day the crown has a **notch** (a lume groove on its edge) and the line adds "Pull the crown out for the 4 rounds left": pulling the crown outward (a short swipe right; arrow right on a keyboard) runs only the rounds left, continuing the day's count ("Round 2 of 5"; the log records just those rounds), like a watch crown's second position (user choice). A press still runs everything. A partial day's headline is cream; lume is for a full day. The phone-placement tip shows between the dial and the list (you read it before you start: user choice) only for the first 3 workouts, then lives in How it works. Rating a workout saves and returns to Today in one tap, no confirmation (user decision), and Today opens at its top with the result headline in view; Today then shows "Saved, rated 4 · Change" for 5 s, and Change opens that entry in the log (its date and summary just under the sticky title), where its rating and reps can be changed or it can be deleted (user choice: a way back that never throws the workout away). |
| **Finish** | A heading ("1 of 5 rounds", lume when complete), then the instrument: the 270° gauge with one block per planned round, lit for the rounds done, reps as the numeral, "reps in N min" under it. "Correct the reps" is a hairline fold-out row **above** the rating, because a rating saves and leaves in one tap (correct first, then rate). "How hard was it?" on the engraved 1–6 ruler is the one obvious act. The ruler's numerals are cream and larger than the anchors under them (the scale is the act, the words explain it). Under it two real buttons at normal height (52px): "Resume round N" / "Start round N" (orange edge) and "Save without rating". When no round was finished: a muted note "No round finished, so this will not count as a training day", and a quiet grey-edged "Don't log this" with a 5 s "Workout not logged · Undo" on Today. Never bare text links (user). The finish screen starts at the top, so opening "Correct the reps" never makes the heading jump. In portrait the Undo bar's place at the top is always kept, so nothing moves under a finger when the bar leaves after 5 s. When no reps were counted (every exercise skipped, or the camera saw nothing), nothing will be logged and there is nothing to rate: the heading is muted, no round block is lit and the gauge's caption is left out (a 0 is not a result); the voice says "Nothing counted, not logged."; the screen says so ("No reps counted, so this workout will not be logged…"), the voice says only the rounds, and the ways out ("Start round N", "Leave") come first, above "Correct the reps", which opens by itself; as soon as reps are added there, the usual order (correct, rate, buttons) returns. Landscape: heading, gauge and caption on the left, laid out on their own so nothing that opens on the right ever moves them (the caption inside the gauge, under the numeral, so the Undo bar under it never covers it), the rest on the right, all above the fold; the Undo bar takes the bottom-left corner under the gauge, and the gauge steps down while it shows so the bar never touches the arc; the left column keeps a fixed width so the right side never jumps, and the caption wraps to two short lines inside the gauge. Every overlay screen opens scrolled to its top. |
| **Next exercise** | Exercise name (largest text), the **chronophotograph figure**, and a dial whose numeral is the **target reps** (cream). The countdown is the ring draining plus "Starts in 4 s" in orange: never a second big number. A draining ring has no marker: the ring is the hand (a marker at its end read as a double tick). The placement hint is spoken the first time an exercise comes up. Reps are changed under Pause. |
| **Counting** | Near-black: the camera is the sensor, not the picture, so the video is dimmed to 18% and drained of colour (greyscale, a touch of warmth: no room light can tint the screen) and the skeleton draws on top. Exercise name and "Round 2 of 5" centred at the top, one huge numeral ("OF 5" under it in muted grey, so the only orange is the gauge hand and +1) and the rep gauge. Tracking state is a 12px frame round the whole camera picture (lume / orange / red) plus one large label; in landscape the button column sits outside the frame and the frame closes fully round the picture (user choice), with the label in the picture's free bottom-right corner so the gauge keeps its whole arc. The header band behind the exercise name is solid, so no room shows through it. For the first 3 s of a set (counted from when the camera view opens, after the intro's countdown) a missing body shows nothing at all, no label and no frame, while you walk back to your spot (user decision); after that, not being in view shows the red frame, "Step back" and the gauge marker turning red, all in the same `--red`, so they read as one warning from 3 m. Outside that state the marker is the orange hand. Skip (far left, 5 s Undo), Pause and +1 stay at the bottom. +1 is a solid orange block (about a fifth of the screen): the one deliberate exception to orange restraint, because it is the button hit from the mat (user decision). Pause's Resume is grey with an orange edge, like Start now on rest. Pause has no heading on screen: the Resume button says the state, first "‖ Paused" in cream (never muted: it must not look disabled), then after 3 s it turns (a short rise and fade, none with reduced motion) into "▶ Resume", both as line icons (user choice). The heading stays for screen readers; the button's spoken name carries the visible word ("Paused, resume", then "Resume") so voice control can say what it sees. Pause's content starts at the top; filled orange belongs to START and the intro's Start now. Pause has a "Count by hand" switch that turns the rest of the workout to +1 when the camera fails (user decision); 8 s after the red warning shows, the red label itself offers the way out ("Not in view / Tap here to count by hand"): one red, no extra chip. In hand counting, Done with no taps means "I did them all" and credits the set's target. During the first 3 workouts one line explains the frame colours under the header ("Pale frame: counting · orange: get in position · red: step back"; one line inside the header band in landscape, and the gauge sits just below it); after that a "?" opens How it works: on Today (top right; bottom left in landscape, beside the dial, as a sheet over the screen; in the tab order it comes after START and the bezel: user choice) and on the intro and rest screens (not while counting, where the exercise name fills the header; Pause has it too). The frame colours are named plainly ("pale frame = counting"). Pause shows the settings as sub-dials like Today's (value in a small dial, plain − / + either side, no boxes or circles: user), with a small gauge of the current set at the top reading "2 OF 5" like the counting screen, and one line under it ("Round 1 of 5"; the exercise is named by "Now: Rows" just below). Now and Next come first as the large pair; Countdown (its dial shows the unit small: "5 s"; screen readers hear "Countdown before each exercise, seconds") and Rounds follow as a smaller pair in a hairline row, each label on one line above its dial. Every − / + keeps a full 48px target, reaching over the dial's edge where space is short. The countdown dial shows plain seconds ("5"). The loading screen names its step ("Step 1 of 2: starting the camera"). |
| **Rest** | Starts by itself after each round. The voice says the rest as a duration ("Rest 2 minutes 30 seconds"), never as a clock time ("2:30" was read as two thirty; user). A large REST, "Round 2 of 5 starts by itself", the time in cream inside the gauge, and "Next: Rows × 5" large enough to read from the mat. Start now here is grey with an orange edge (user choice); the filled orange Start now belongs to the intro. +30 s, Start now and End workout are quiet buttons; End workout is cream with a grey edge, never red (user: it is a choice, not a danger); the bottom bar is hidden. The Undo bar's place under the buttons is always kept, so nothing moves under a finger when the bar leaves. End workout ends at once with a 5 s Undo (from Pause too, even before any rep: it always lands on the finish screen, never a silent exit). On small phones +30 s and Start now stay side by side on one line each, End workout is no larger than them, and the Undo bar sits below it, with air between, covering neither REST nor a control. |
| **Progress** | A **year bezel**: a tick per day, trained days raised, an inner ring of weekly volume, month initials outside. This week's ticks in lume, best days in orange, the hand orange, earned marks as small hollow rings (user choice). The rings are named like a watch face: DAYS, WEEKS and MONTHS printed faintly into each ring at twelve, no separate legend; small and faint by user choice (an accepted exception to the 14-unit minimum), set in Red Hat Mono like the month letters, because Tektur breaks up at that size (user). Days without training and weeks older than four weeks are drawn fainter, so this year's trained days read first (user choice). Sub-dials: days trained this year and **weeks in a row at the weekly goal** (captioned "wk run") (Settings, default 4 days). One sentence answers "am I getting stronger". It compares the last four weeks with the four before only when the log reaches back over all eight ("N reps last week" stays a true count even when the log began part-way through that week: user choice); a newer log just states the average over the complete weeks it covers ("over the last 3 weeks"), never a rise that is only missing history. Then This week ("2 of 4 days") as a **level meter per day, after old Saab gauges** (user choice): 14 segments, lit in phosphor green with a soft glow; only the week's best counted day gets an orange top segment, because orange means "best" (user choice); full scale is the best day of the last four weeks; today's letter in green. Then the calendar (it opens on the month of the last workout; neighbouring months' days show faintly so each week total adds up; the selected day gets an outline and keeps its partial/full/best marking), and **Records and marks** folded behind one control. A week's total in the calendar's Week column sits in a dashed box, so it never reads as a day's marking (user choice). The log stays as a list underneath. Consistency is counted in weeks, never days in a row: rest days are part of the plan. |
| **Watch** | The same dial at 450 px. Same tokens, same fonts, same figure (simplified). The home screen counts weeks in a row at the weekly goal (synced from the phone's Settings) and "this week 2/4", never a day streak. The watch follows the phone's rules: a day counts once a round was finished; a round where every exercise was skipped does not count, has no rest after it and ends on the rating screen with "Restart round" ("Round N skipped." spoken); Resume and Go are grey with an orange edge; End workout and Finish are cream with a grey edge, never red. Filled orange stays for Start. |

## Aesthetic direction

Graphite case, a smoked-sapphire dial, cream quartz-era lettering, one instrument-orange hand, pale lume for "in position".

References, and what to take from each:
- Chronograph sub-dials: inset dials for rounds, rest and time instead of KPI tiles. <https://en.wikipedia.org/wiki/Chronograph>
- Tachymeter bezel: a scale printed round the edge is the session's progress ring. <https://en.wikipedia.org/wiki/Tachymeter_(watch)>
- Railway-clock second hand: stop-and-go precision. <https://en.wikipedia.org/wiki/Swiss_railway_clock>
- Luminous paint: one pale accent for "ready". <https://en.wikipedia.org/wiki/Luminous_paint>
- Marey's chronophotographs: the movement as overlapping ghost poses. <https://en.wikipedia.org/wiki/%C3%89tienne-Jules_Marey>
- Moodboards: `moodboard.html` (direction A) and `kronograaf.html` (round two: T7, X5, M4, F2).

## Typography

| Role | Face | Use |
|---|---|---|
| Display | **Tektur** 400–900 (variable) | Numerals, exercise names, screen titles, dial lettering |
| Text / readouts | **Red Hat Mono** 400–700 (variable) | Body copy, labels, buttons, times, log rows |

- Self-hosted: `src/fonts/*.woff2` (phone, `latin` + `latin-ext` subsets), `watch/app/src/main/res/font/*.ttf` (watch). Both are under the SIL Open Font License (`src/fonts/OFL-*.txt`).
- **Estonian glyph check (2026-12-02): passed.** õ ä ö ü š ž Õ Ä Ö Ü Š Ž are present in every bundled file.
- Scale (phone), with deliberate jumps:
  - `--t-root` 17px: the root reading size and rem unit (body copy, summaries, How it works)
  - `--t-xs` 13px: fine print only
  - `--t-s` 16px: body, labels
  - `--t-m` 20px: exercise names in lists, buttons in landscape
  - `--t-ml` 24px: big buttons, stepper values, icon buttons
  - `--t-l` 32px: screen titles, "NEXT:", sub-dial values
  - `--t-l2` 48px: the +1 label, the link code
  - `--t-xl` 96px: the dial's main numeral
  - `--t-far` `clamp(2.4rem, 11vw, 3.6rem)`: read from 3 m on workout screens (exercise name in the header, REST, the red "Not in view")
  - `--t-far-l` `clamp(2.8rem, 13vw, 4.6rem)`: the intro's exercise name, the largest word on any screen
  - Every font size in `style.css` is one of these tokens, with two deliberate exceptions: numerals inside a gauge scale with their gauge (`calc(dial width × ratio)`), and dial lettering inside SVGs is in dial units (a 300-unit viewBox), not screen pixels.
- Tektur in uppercase for exercise names on the workout screens, REST, the "THEN: / NEXT:" lines (user choice) and dial lettering (+0.04em tracking). Everything else is sentence case, including titles and questions ("Getting ready", "Paused", "How hard was it?"). No tracked-out grey capital labels. In lists (Today, the editor, Pause) exercise names stay in Red Hat Mono sentence case: lists are for reading, the workout screens for distance.
- Dial lettering renders at 13px or more on a phone (14 viewBox units on a 300-unit dial).
- Weight extremes: Tektur 400 for big numerals, 800–900 for short names. Red Hat Mono 400 for body, 600 for buttons.
- `font-variant-numeric: tabular-nums` wherever numbers change in place.

## Colour

**Strategy: restrained.** Orange (the hand) covers at most about 10% of any screen. Neutrals are warm graphite (hue 60) throughout: never cool greys, never pure black or white.

| Token | OKLCH | Hex (watch) | Role |
|---|---|---|---|
| `--case` | 0.16 0.008 60 | `#100C0A` | Page background, the watch case |
| `--deep` | 0.12 0.008 60 | `#080504` | Smoked-glass edge, camera scrims |
| `--dial` | 0.21 0.01 60 | `#1C1714` | Dial and panel surfaces |
| `--raised` | 0.25 0.012 60 | `#26201C` | Pressed / selected surface |
| `--line` | 0.34 0.015 60 | `#3E3630` | Hairlines, inactive ticks and sectors (decorative, never text) |
| `--text` | 0.93 0.03 85 | `#F1E7D2` | Numerals, lettering (14.4:1 on dial) |
| `--muted` | 0.70 0.03 75 | `#AA9C8A` | Secondary text (6.6:1 on dial) |
| `--hand` | 0.73 0.19 50 | `#FF7C0D` | The hand, the crown, active sectors, primary action |
| `--lume` | 0.88 0.08 95 | `#E8D89B` | "In position", ready, done today |
| `--red` | 0.65 0.20 28 | `#F14F43` | Not tracking, delete, red zone (5.0:1 on dial). Never for effort ratings. |
| `--flash` | 0.95 0.06 85 | `#FFECC1` | Rep counted: the skeleton flash |

Skeleton states: `--text` = measuring, `--hand` = get into position, `--red` = not tracking, `--flash` = rep counted. No green anywhere: lume is the "good" colour. The one exception is `--phosphor` (`oklch(0.86 0.19 145)`), used only in the This-week level meter on Progress (user choice, after old Saab gauges) and, with the same glow, to underline today in the calendar (user choice); orange stays for the best day.

## Texture: smoked sapphire (X5)

- Only on **dial surfaces**: the Today dial, the Progress bezel and the watch face (class `.sapphire`).
- A darker radial dial plus **one** soft reflection arc across the top 30%.
- The reflection must never sit behind a numeral or a label.
- Never on lists, settings, sheets or the counting screen. Those are flat `--case` / `--dial`.
- No other gradients, glows or glass effects anywhere.

## Layout

- Setup controls speak the instrument language: a native select is a hairline row with a thin chevron (the phone's own picker underneath); Edit / New sequence are chips, not bare links; in a segmented control the chosen side keeps its faint warm tint and gets the same thin `--hand` edge as the other buttons (user choice). Headings in setup screens share one style (cream, 600).
- A setup-screen bar ("Saved, rated 4 · Change", "Deleted … · Undo") sits just above the tab bar for 5 s. On a long list it can lie over a row for those seconds; the list scrolls clear of it. Accepted: every other place hides the headline it refers to or a control that matters more.
- Landscape on narrower phones (under about 760px wide): Today's dial shrinks with the screen, each exercise's mode sits under its name, fold-out steppers wrap under their label, and Progress is one column whose title scrolls away (user choice). While counting, the gauge sits left of centre so the two-line "Not in view / Tap here to count by hand" label in the bottom-right corner never lies over it. On the intro the hint is spoken only, Start now sits at the bottom, and the Undo bar above it may also cover the figure's floor line; while it shows it stands in for the round line ("Round 1 of 5, exercise N of 9"), which steps aside (user choice).
- Short phones on rest (700px tall and under): a smaller dial and tighter lines keep End workout above the Undo bar's place, and +30 s and Start now on one line each.
- Short phones while counting (700px tall and under): the gauge is sized from the height left, so its arc ends stay above the two-line label and below the first-workouts guide. The left/right tally of alternating exercises sits inside the gauge under "OF 5" on every screen, in muted Red Hat Mono so its digits never read as letters and it stays below the target in rank.
- Short phones (640px tall and under): the intro's figure and dial step down and the exercise name is capped to the screen's width, so Start now always sits above the button bar, also with a two-line name; under 600px tall the on-screen hint gives way (it is spoken).
- Landscape: the tab bar becomes a rail on the right (like the workout's button column); Today and Progress put their dial beside the rest (user choice). Workout text keeps the read-from-3 m sizes, capped by the screen height.
- Sliders: a hairline track with orange ticks and a cream hand as the thumb (user choice).
- Phone: single column, 16px side gutter, content max 30rem, bottom tab bar (Today / Progress / Settings; in Estonian, once the switch is built: Täna / Areng / Seaded).
- The dial is the one large object on Today and Progress, about 80% of the screen width. Everything else is hairline-separated rows below it.
- **Grouping is by space and hairlines, not boxes.** One level of surface at most: no card inside a card.
- The grid is broken on purpose in one place: the crown sticks out past the dial's right edge.
- Density: calm on Today and the workout screens. Denser, list-like rows on Progress and Seaded.

## Shape

| Token | Value | Use |
|---|---|---|
| `--r-0` | 0 | Ticks, scales, hairline rows |
| `--r-1` | 3px | Tags, the crown, small keys |
| `--r-2` | 8px | Buttons ("pushers"), inputs, steppers |
| `--r-3` | 16px | Sheets and overlays |
| circle | 50% | Dials only |

- Retire the pill shape (999px) except for the round dial elements themselves and the track of an on/off switch.
- Borders are 1px `--line`.
- No drop shadows for elevation: depth comes from the sapphire dial alone.

## Language

English and Estonian. Settings → Language: Automatic (follows the phone), English or Eesti. Every string is written in English and translated in `src/i18n-et.ts`; a unit test fails if any translated string lacks its Estonian line.

- **Natural Estonian, not word for word.** After a number other than 1 the noun takes the partitive singular ("5 kordust", "3 seeriat"); "x of y" is the number plus the elative ("2 päeva 4-st"). A round is a **seeria** ("Seeria 2/5", "5 seeriat"), not "ring" (user choice); so the "Tap" mode's Done is said "at the end of the exercise", never "of the set". Estonian quotation marks („…“). Informal "sina", as the English speaks to "you".
- **No invented or Estonianized words.** Exercise names are the ones the user chose (Sõudmine, Rinnale tõste, Kiik, Kükk, Biitsepsi kõverdused, Tritsepsi sirutused, Ülepea tõsted, Halo vaheldumisi, Kätekõverdused); START stays START (user choice); Beeps are Helisignaalid (user choice).
- **Dates and numbers** come from the browser's Estonian formats ("R, 4. dets", "detsember 2026", month initials J V M A M J J A S O N D).
- **The voice** speaks Estonian only when the phone has an Estonian voice; otherwise the announcements stay in English, so an English voice is never asked to read Estonian.
- **The watch** uses the same words (`watch/.../Strings.kt`). Its language follows the phone's, sent with the synced workout config; until the first sync, the watch's own language. Its voice follows the same rule as the phone's: Estonian only with an Estonian voice on the watch. Watch labels are short: "Andur: sees", "S2/5 · 3/9" (S for seeria), "3 seeriat 5-st · 120 kordust"; two pills side by side on the lower face drop to 11sp in Estonian. "Record motion" is a developer tool and stays English.
- **Longer words fit:** the intro's exercise name is sized by its longest word, and buttons with two words stay on one line.

## Motion

- **One easing family, mechanical:** `--ease: cubic-bezier(.2, .9, .1, 1)`. Fast move, dead stop. Durations: 120ms (press), 180ms (state change), 400ms (fade).
- **No springs, bounce, elastic or overshoot.** No scattered hover animations.
- **Signature moment: Crown press (M4).** Pressing Start pushes the crown in 3px (120ms) and back. Then the bezel sectors light up one after another, 40ms apart. Then the workout opens. Sound: a low click on press, then rising ticks. Watch: one short haptic pulse.
- Everything else changes state instantly, or with a 120ms opacity change. The rep-counted flash stays. One exception: Pause's "Paused" label rises and fades into "Resume" after 3 s (400ms, `--d-fade`; user choice).
- The exercise figure animates even under reduced motion, slower: it is instruction, not decoration.
- `prefers-reduced-motion`: the crown press becomes instant (all sectors lit at once), and no other motion plays.

## Exercise figure: chronophotograph (F2)

- Drawn from the pose keyframes in `src/figure.ts` (and `Figure.kt`). The keyframes are the source of truth.
- Phone: 7 faint ghost poses (`--text` at 32% opacity, 1.2px) across the whole movement, the kettlebell's path as a dotted `--hand` line, and the live pose on top (3px, `--text`) with a solid `--hand` kettlebell.
- Watch: the same with 3 ghost poses.
- Halos loop; every other exercise plays out and back.

## Icons

- No emoji anywhere: 📷 ✋ 📱 ✎ ★ ⏭ ✓ are all replaced.
- Icons are inline SVG with a 1.5px stroke, square caps, drawn on a 24px grid, in `currentColor`.
- Where a word is clearer than a glyph, use the word: "Kaamera" / "Käsi", not a camera emoji.

## Voice and copy

- English now; **Estonian is next** (a language switch, user decision to build it after the redesign). Copy is written to survive translation. Copy is short, specific and calm, like an instrument label: "Ring 2/5", "Puhkus 2:30", "Astu tagasi: kogu keha pole pildis".
- No motivational shouting, no exclamation marks, no cute AI voice. Achievements are engraved marks on the bezel, not badge cards. **Marks are surprises** (user decision): unearned marks and progress towards them are never shown; a new mark is announced once, as one quiet line on Today (several marks share the line), only on the day it is earned: marks that arrive with an older log (a new phone, a sync) are not announced.
- Durations are written `2:30` in both languages. Estonian clock times use a full stop: `15.21`.

Estonian glossary:

| English | Estonian |
|---|---|
| Rows | Sõudmine |
| Cleans | Rinnale tõste |
| Swings | Kiik |
| Goblet squats | Pokaalkükk |
| Bicep curls | Biitsepsi kõverdus |
| Tricep extensions | Triitsepsi sirutus |
| Pullovers | Pullover |
| Halos | Halo |
| Push-ups | Kätekõverdused |
| Round | Ring |
| Rest | Puhkus |
| Reps | Kordused |
| Start | Alusta |
| Next | Järgmine |
| Today | Täna |
| Progress | Areng |
| Settings | Seaded |

## States and names

- **Empty states give a direction, never a wall of zeros:** a brand-new Progress is one sentence; an untrained week is one line, not an empty chart.
- **One name per action, everywhere:** "End workout" (rest and Pause, toast "Workout ended"), "Countdown before each exercise" (Today fold-out and Pause; not "Pause", which is the paused state), "Count by hand", "Close" for closing an editor.
- **Hard-to-undo actions:** a 5 s Undo bar (Skip, including the last exercise, End workout, deleting a log entry, which the bar names by date); in a workout it sits just above the button bar (over the bar on the intro, where +1 is not live yet) and the tracking label moves up while it shows; in landscape it takes the top-right corner (bottom right on rest; on the intro it sits above Start now, over the hint and "Then" lines, never over the exercise name: user choice); it never covers a control; where an Undo cannot work (turning sync off, deleting a sequence), a two-tap inline confirmation. Never a dialog. Dates read the same everywhere ("Tue, Dec 1"), including the log's date field, which keeps the phone's own picker underneath. An unattended workout (no tap, key or rep for 10 minutes) pauses itself, then lets go of the camera and the screen lock so it cannot drain a phone; they come back on Resume. A setup-screen Undo bar belongs to its screen: changing tab or opening/closing the editor ends it and the action stands. In a workout, Android Back opens Pause instead of leaving the app.
- **Errors say what happened and what to do** ("The camera is blocked. Allow camera access for this site in your browser settings, or count by hand."). Raw error text only with Counting calibration on.

## Sequence editor

One compact hairline line per step (reps, name, Camera/Tap/Off); tapping it folds out the controls: exercise, reps stepper, **Camera | Tap** (one joined control, the choice filled) and **In workouts On/Off** (a switch: track with a sliding knob, the full `--hand` orange when on (knob and edge; the muted orange read as a different colour next to the rest: user), greyish beige when off; off for good), with line-icon move and remove buttons. Removing has a 5 s Undo. Camera reliability is a plain muted sentence, shown only where counting is not simply reliable, never a warning colour. The header with Close stays at the top while scrolling.

## Help

Settings has a short **How it works** fold-out (Camera or Tap, Today, during a workout, Progress, keys): a heading per subject and short hairline lines, never paragraphs, so it scans. Tracking labels say what is wrong: "Not in view" when nobody is in the picture, "Step back" when only part of you is.

## Keys (laptop or keyboard)

Space +1 · S skip (with Undo) · U undo · Esc pause/resume · Enter starts now (intro and rest). A focused control keeps Space and Enter for itself. The keys are never shown on a touch phone: they are listed only in How it works, and only on a device with a mouse or trackpad (user decision).

## Keep (conventions we follow on purpose)

- Bottom tab bar with three tabs; Back and Close where users expect them.
- The +1 button (also the space bar) stays the largest target on the counting screen, bottom right.
- Skip and Pause/edit are always on screen during a workout.
- Voice announcements and beeps, auto-advance. When a round ends, rest starts by itself (no tap) and the next round starts when it runs out; "Start now", "+30 s" and "End workout" sit on the rest screen.
- The skeleton-colour semantics (measuring / get into position / not tracking / counted), with recoloured tokens.
- Touch targets of at least 48px, visible focus rings (`--hand`, 3px; a focused bezel sector turns `--text`), and WCAG AA contrast for all text.

## Never

- Inter, Roboto, system-ui, Geist, Space Grotesk or Barlow as the UI face. Only Tektur and Red Hat Mono.
- Emoji as icons. Confetti, cartoon badges, mascots, star cards, five-star anything.
- Card-in-card. Grids of KPI tiles (big number, small label) that answer no question.
- Pills everywhere, uniform radius, timid type steps (400 vs 600, 1.25× scales).
- Springs, bounce or elastic easing. Animation that isn't the crown press, a state change, the rep flash or the figure.
- Texture behind text, on lists or on the counting screen. The one exception is the in-line chips' dark granite (user choice), kept low enough that the label reads as on a flat fill. Guilloché, fake brushed metal, Roman numerals, luxury-watch kitsch.
- Gradients other than the sapphire dial. Purple, indigo or cyan anywhere. Green as a "success" colour.
- Pure `#000` / `#fff`. Cool greys mixed into the warm palette.
- Motivational shouting, exclamation marks, filler copy, placeholder numbers.
- Modals as the answer to everything: use inline expansion or a sheet. Confirmation dialogs too: a one-tap action that is hard to take back gets a 5 s Undo bar instead.
- Warnings in more than one red: every warning on the counting screen (frame, label, gauge marker) uses the same `--red`, so together they read as one signal from 3 m. Several red marks at once are fine (user decision). Day streaks.

## Stylesheet

`src/style.css` has one rule per selector and no selector lists (each selector is written once, even when several share values); the landscape, small-phone and reduced-motion queries come last. Rules for markup that no longer exists are deleted, not left behind. Base `.btn` and `.card` use `:where()` (zero specificity) so component rules win wherever they sit. Edit the existing rule for a selector rather than appending an override.
