# Maintenance Health Check (2026-W49)

Baseline review before the next feature cycle, recorded 2026-12-04 against `main` at package
version `0.1.16`; later patches keep the rows below current. No router behavior changes in this
maintenance pass.

## Package completeness (pi-extension-template policy)

| Item | Status | Notes |
|------|--------|-------|
| `LICENSE` | ✅ | MIT |
| `SECURITY.md` | ✅ | Vulnerability reporting policy present |
| `CODE_OF_CONDUCT.md` | ✅ | Present |
| `CONTRIBUTING.md` | ✅ | Dev flow documented (`npm run ci`) |
| `CHANGELOG.md` | ✅ | v0.1.20 current on `main` |
| README badges | ✅ | CI, Publish, npm version/downloads, License, Pi package, Trusted Publishing |
| `docs/release.md` | ✅ | Trusted Publishing + auto-release handoff documented |
| `.github/workflows/ci.yml` | ✅ | `npm run ci` (typecheck + test + `smoke:pi` + pack:check) + version:check on PRs |
| `.github/workflows/publish.yml` | ✅ | `id-token: write`, no `NPM_TOKEN` |
| `.github/workflows/auto-release.yml` | ✅ | Dispatches `publish.yml` on version bump |

## CI verification

- **Local `npm run ci`:** pass — `typecheck` → `test` → `smoke:pi` (actual Pi SDK smoke) → `pack:check` (`npm pack --dry-run`).
- **Workflow pinning:** `actions/checkout@v7`, `actions/setup-node@v7`.

## Test inventory

| File | Tests | Focus |
|------|-------|-------|
| `tests/config.test.mjs` | 48 | YAML validation, config precedence, timezone IANA check, slot overlap warnings, 24:00 end-of-day bound, provider/model trimming |
| `tests/paths.test.mjs` | 7 | `lib/paths.ts` resolution order: project vs agent dir, both present, neither present, symlinked project config |
| `tests/matcher.test.mjs` | 29 | Slot matching, day-spanning, DST boundaries, non-whole-hour offsets, 24:00 sentinel |
| `tests/session-start.test.mjs` | 8 | Session-start model selection and fallbacks |
| `tests/status.test.mjs` | 7 | Status formatting and config warnings |
| `tests/extension-validate.test.mjs` | 26 | Extension hooks, commands, status/configure flows, and config tool operations |
| `tests/docs-consistency.test.mjs` | 6 | README pin + README dev-command guard + example config validation + maintenance baseline drift guards |
| `tests/smoke.test.mjs` | 1 | End-to-end validate + match |
| `tests/pi-sdk-smoke-contract.test.mjs` | 6 | Actual Pi smoke assertion contract and negative fixtures |
| `tests/release-workflow.test.mjs` | 1 | Release workflows require explicit manual authorization |
| **Total** | **139** | Top-level tests (excludes nested subtests) |

## Edge-case review

### Timezone corner cases

- **DST transitions:** Covered for `America/New_York` spring-forward / fall-back in `tests/matcher.test.mjs`.
- **Non-whole-hour zones:** Covered for `Asia/Kolkata` (+05:30) and `Pacific/Chatham` (+12:45), including both sides of a slot boundary (`getNowInTimezone` and `matchSlot`).
- **`nowOverride` in tests:** When `config.timezone` is set, injected `Date` values are evaluated in that IANA timezone via `getNowInTimezone` (see `matchSlot evaluates injected now in configured timezone` and `matchSlot uses timezone offset when injected now differs from local`). Configs without `timezone` still use the runner's local clock.

### `scheduled-router.yaml` validation gaps

- **Zero-duration slots:** Rejected by `validateConfig`.
- **Unsorted / overlapping slots:** Allowed by design (first-match wins); `analyzeSlotWarnings` surfaces fully and partially masked-slot warnings.
- **Extra YAML keys:** Rejected by strict top-level schema.

## Docs freshness

- README pin example, `package.json` version, and `docs-consistency.test.mjs` are aligned on `0.1.20`.
- CONTRIBUTING uses `npm run ci` (not `pnpm`); `package.json` has no `pnpm` scripts — npm is the canonical package manager.

## Fixes in this maintenance PR

- Re-baseline this record from the stale `2026-W32` text to `0.1.16` and the 2026-12-04 pass.
- Name the `smoke:pi` step in the CI rows so the documented `npm run ci` matches `package.json`.
- Verify the Test inventory per-file rows against `tests/*.test.mjs` (9 files, 117 top-level tests).
- Add a `docs-consistency.test.mjs` guard so the per-file rows must sum to the `| **Total** |` row and to the declared test count.

## Follow-up issues filed

- **DOT-482** — DST transition test coverage for `getNowInTimezone` / `matchSlot`: shipped on `main` (`tests/matcher.test.mjs` asserts spring-forward, fall-back and ambiguous-slot cases). No scope remains open.
- **DOT-483** — Reject zero-duration slots and harden YAML validation: shipped on `main` (`validateConfig` rejects `from === to` and the empty `24:00`–`00:00` range; the strict top-level schema rejects extra keys). No scope remains open.
