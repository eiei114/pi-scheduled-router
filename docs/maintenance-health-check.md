# Maintenance Health Check (2026-W32)

Baseline review before the next feature cycle. No router behavior changes in this maintenance pass.

## Package completeness (pi-extension-template policy)

| Item | Status | Notes |
|------|--------|-------|
| `LICENSE` | ✅ | MIT |
| `SECURITY.md` | ✅ | Vulnerability reporting policy present |
| `CODE_OF_CONDUCT.md` | ✅ | Present |
| `CONTRIBUTING.md` | ✅ | Dev flow documented (`npm run ci`) |
| `CHANGELOG.md` | ✅ | v0.1.6 current on `main` |
| README badges | ✅ | CI, Publish, npm version/downloads, License, Pi package, Trusted Publishing |
| `docs/release.md` | ✅ | Trusted Publishing + auto-release handoff documented |
| `.github/workflows/ci.yml` | ✅ | typecheck + test + pack:check + version:check on PRs |
| `.github/workflows/publish.yml` | ✅ | `id-token: write`, no `NPM_TOKEN` |
| `.github/workflows/auto-release.yml` | ✅ | Dispatches `publish.yml` on version bump |

## CI verification

- **Local `npm run ci`:** pass (typecheck, test suite, actual Pi SDK smoke, `npm pack --dry-run`).
- **Workflow pinning:** `actions/checkout@v7`, `actions/setup-node@v7`.

## Test inventory

| File | Tests | Focus |
|------|-------|-------|
| `tests/config.test.mjs` | 39 | YAML validation, config precedence, timezone IANA check, slot overlap warnings |
| `tests/matcher.test.mjs` | 27 | Slot matching, day-spanning, DST boundaries, non-whole-hour offsets |
| `tests/session-start.test.mjs` | 8 | Session-start model selection and fallbacks |
| `tests/status.test.mjs` | 7 | Status formatting and config warnings |
| `tests/extension-validate.test.mjs` | 21 | Extension hooks, commands, status/configure flows, and config tool operations |
| `tests/docs-consistency.test.mjs` | 5 | README pin + example config validation + maintenance baseline drift guard |
| `tests/smoke.test.mjs` | 1 | End-to-end validate + match |
| `tests/pi-sdk-smoke-contract.test.mjs` | 6 | Actual Pi smoke assertion contract and negative fixtures |
| `tests/release-workflow.test.mjs` | 1 | Release workflows require explicit manual authorization |
| **Total** | **115** | Top-level tests (excludes nested subtests) |

## Edge-case review (gaps)

### Timezone corner cases

- **DST transitions:** Covered for `America/New_York` spring-forward / fall-back in `tests/matcher.test.mjs`.
- **Non-whole-hour zones:** Covered for `Asia/Kolkata` (+05:30) and `Pacific/Chatham` (+12:45), including both sides of a slot boundary (`getNowInTimezone` and `matchSlot`).
- **`nowOverride` in tests:** When `config.timezone` is set, injected `Date` values are evaluated in that IANA timezone via `getNowInTimezone` (see `matchSlot evaluates injected now in configured timezone` and `matchSlot uses timezone offset when injected now differs from local`). Configs without `timezone` still use the runner's local clock.

### `scheduled-router.yaml` validation gaps

- **Zero-duration slots:** Rejected by `validateConfig`.
- **Unsorted / overlapping slots:** Allowed by design (first-match wins); `analyzeSlotWarnings` surfaces fully and partially masked-slot warnings.
- **Extra YAML keys:** Rejected by strict top-level schema.

## Docs freshness

- README pin example, `package.json` version, and `docs-consistency.test.mjs` are aligned on `0.1.6`.
- CONTRIBUTING uses `npm run ci` (not `pnpm`); `package.json` has no `pnpm` scripts — npm is the canonical package manager.

## Fixes in this maintenance PR

- Refresh stale 2026-07 maintenance baseline (31-test inventory, `actions/checkout@v6`) to match the current 81-test suite and `@v7` workflow pins.
- Add `docs-consistency.test.mjs` guards so README pin and maintenance baseline totals stay in sync.

## Follow-up issues filed

- **DOT-482** — DST transition test coverage for `getNowInTimezone` / `matchSlot` (addressed on `main`; close or repurpose if no further scope remains)
- **DOT-483** — Reject zero-duration slots and harden YAML validation (addressed on `main`; close or repurpose if no further scope remains)
