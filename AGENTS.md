# Repository Guidelines

## Project Structure & Module Organization

- The interactive client lives in `src`; components stay in `src/components`, hooks in `src/hooks`, contexts in `src/context`, and helpers in `src/utils` and `src/types`.
- Tests sit beside source (`src/__tests__`, `App*.test.tsx`); assets live in `public/` and `assets/`.
- Deployment helpers are under `scripts/`, and `npm run build` emits the production bundle into `build/`.

## Build, Test, and Development Commands

- `npm start` – runs the Vite dev server on http://localhost:5173 (use `.env.local` for AWS/Cognito config).
- `npm run build` – produces an optimized bundle in `build/` for S3/CloudFront deploys.
- `npm run preview` – serves the latest production build locally.
- `npm run lint` / `npm run lint:fix` – checks or auto-fixes ESLint naming/import/React rules.
- `npm run format` / `npm run format:check` – enforces the shared Prettier style (TS/TSX/JS/JSON/MD/CSS/HTML).
- `npm run test` / `npm run test:watch` – runs the Vitest + Testing Library suite once or in watch mode.
- `npm run test:ui` – opens the Vitest UI for debugging.

## Coding Style & Naming Conventions

- Stick with TypeScript; prefer strict types and discriminated unions for game state.
- Components are `PascalCase`, hooks/helpers are `camelCase`, and Tailwind utility classes stay inline within JSX.
- Honor the ESLint config (`eslint.config.mjs`), which enforces naming, import order, React hooks, and Prettier (CI + pre-push hooks run `npm run lint`).
- Favor Tailwind utilities and keep custom CSS limited to `App.css`/`index.css`. Prettier settings live in `.prettierrc.cjs`.

## Automation Hooks

- Husky runs `lint-staged` on each commit, so only staged files that pass ESLint + Prettier are allowed.
- A `pre-push` hook runs `npm run lint && npm run test`; push again after resolving any failures.

## Testing Guidelines

- Before starting any paid AWS Device Farm testing, give the user an estimated total cost for the proposed runs and wait for their explicit approval. Get a new estimate and approval before any paid reruns outside the approved scope.
- Write Vitest specs under `src/__tests__` or beside the component (`Component.test.tsx`).
- Prefer Testing Library queries (`screen.getByRole`) over DOM selectors, and mirror user flows.
- Maintain coverage for scoring logic, fouls, timers, and AWS persistence; add regression tests for issue fixes.

## Issue Tracking & Workflow

- Run `gh issue list` from the repo root before starting work to stay aligned with priority and labels.
- Always use the GitHub CLI (`gh`) for issue lookups and other GitHub interactions.
- Create a fresh branch per issue (`git checkout -b feature/issue-64-turn-clock`) and keep commits scoped to that ticket.
- Unless the user asks otherwise, review the final diff for each task, fix any findings, and rerun the relevant checks. Once the review is clear and all required checks pass on the latest commit, merge the task’s PR without waiting for user confirmation.
- Verify the merge, close only the issues it fully resolves, and report the results. If a check fails or a required approval is missing, resolve the blocker or report it without bypassing safeguards. Paid AWS Device Farm testing still requires the estimate and explicit approval described above.

## Commit & Pull Request Guidelines

- Commits typically start with an emoji + imperative summary (e.g., `✨ Add quick-select target score buttons`) and end with `(#NN)` tying back to GitHub issues/PRs.
- Branches always map to a single issue; mirror the naming structure noted above.
- Pull requests should include: purpose summary, linked issue, screenshots/GIFs for UI tweaks, and notes on tests run (`npm run test`, `npm run build`).

## Configuration & Security Notes

- Create `.env.local` with AWS API and Cognito values from `.env.example`. Do not commit credentials; rely on GitHub secrets for CI/CD.
- When testing auth-dependent flows locally, use Cognito mock mode or a staging AWS environment.
