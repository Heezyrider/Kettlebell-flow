# Kettlebell Flow

Phone PWA (`src/`, Vite + vanilla TypeScript, one stylesheet `src/style.css`) and Wear OS app (`watch/`, Kotlin + Compose) that share one workout log and one visual system. See `README.md` for features, rep counting and deployment.

## Design

**Read `DESIGN.md` before touching any UI on the phone or the watch.** It defines the direction (a training chronograph), the tokens, fonts, motion, the exercise figure, the Keep list and the Never list. UI changes must follow it; if a change needs the rules to move, update `DESIGN.md` in the same commit.

- Phone tokens: `:root` in `src/style.css`. Watch tokens: the `Dash` object in `watch/app/src/main/java/com/kbflow/watch/Dash.kt`. Keep both in step with the table in `DESIGN.md`.
- Fonts are self-hosted (`src/fonts`, `watch/app/src/main/res/font`). Do not add font CDNs: the app must work offline.

## Commands

```bash
npm run dev     # http://localhost:5173
npm test
npm run build   # type-check + build
```
