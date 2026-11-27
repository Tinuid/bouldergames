# Audit – Baseline (2026-11-14, `main` @ `92c287a`, Version 1.29.0)

Einmal gemessen von der Koordinations-Session. Die Prüf-Sessions bauen/testen **nicht** selbst.

| Befehl | Ergebnis |
|---|---|
| `npm run lint` | ✅ 0 Fehler, 0 Warnungen |
| `npx tsc --noEmit` | ✅ fehlerfrei |
| `npm run test` | ✅ 16 Dateien / 257 Tests grün – **davon 8 Dateien doppelt** aus `.claude/worktrees/advisor-fable-b5ae67/` (Vitest schließt `.claude/` nicht aus). Echter Bestand: 8 Dateien, 127 Tests, alle in `src/lib/` (`scoring` 42, `mapGeometry` 28, `leaderboard` 20, `areas` 13, `sessionPhase` 9, `gymTickSync` 6, `gameModes` 5, `difficulty` 4). Keine Tests für Komponenten, Hooks, `api.ts`. |
| `npm run build` | ✅ aber Warnung: **ein JS-Chunk 600 kB** (gzip 176 kB) > 500 kB, kein Code-Splitting. CSS 59 kB. PWA-Precache 53 Einträge / 1,26 MB (inkl. woff **und** woff2 aller Schriftschnitte). |
| `npm audit` (alle) | ❌ 31 Schwachstellen (3 low, 17 moderate, 9 high, 2 critical). Critical = `tinypool` (über `vitest` 2.x, nur Dev). High u. a. `brace-expansion`, `browserslist`, `glob`, `minimatch` (Dev/Build-Kette). |
| `npm audit --omit=dev` | ⚠ 2 moderate: **`react-router`/`react-router-dom` 6.30.4** – Open Redirect via Backslash in `<Link>`/`useNavigate` (GHSA-wrjc-x8rr-h8h6) + SSR-Hydration (nicht relevant, kein SSR). Fix per `npm audit fix` (6.30.6). |
| `npm outdated` | Patch/Minor offen: `@supabase/supabase-js` 2.106 → 2.119, `react-router-dom` 6.30.4 → 6.30.6, `typescript-eslint`, `postcss`, `prettier`, Fontsource. Major-Sprünge verfügbar: React 19, Router 7, Vite 8, Vitest 5, vite-plugin-pwa 2, Tailwind 4, TS 7, ESLint 10. |

## Nebenbefunde aus der Baseline

- Vitest (und ggf. ESLint) laufen über `.claude/worktrees/**` mit – Konfigurations-Lücke.
- `.claude/settings.local.json` erlaubt `mcp__supabase__execute_sql` ohne Rückfrage; `.env` zeigt
  auf das einzige (= produktive) Supabase-Projekt.
- Weitere Git-Worktrees existieren: `.claude/worktrees/advisor-fable-b5ae67` (Branch
  `claude/advisor-fable-b5ae67`) und `../bouldergames-design` (Branch `design/fingerfood-cd`).
