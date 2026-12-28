# Changelog

## [0.1.21] - 2026-12-29

### Changed

- Dependabot: chore(deps): bump the npm-dependencies group across 1 directory with 3 updates (#108).

## [0.1.20] - 2026-12-23

### Changed

- Pin the Pi SDK development and test dependencies to `1.10.0` (`@earendil-works/pi-agent-core`, `@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`, from `1.7.0`). Public peer ranges stay `*`, so installed users are unaffected; `npm run ci` (including the actual Pi SDK smoke) passes on `1.10.0` and the smoke verification record in `docs/verification/pi-sdk-smoke.json` is re-recorded for that version.

## [0.1.19] - 2026-12-18

### Fixed

- Trim `provider` and `model` during config validation instead of returning the padded input. `nonEmptyString` in `lib/config.ts` already validated `value.trim()` but returned the original string, so a YAML file with `provider: " openai "` or a slot `model: "claude-sonnet-4 "` passed validation and kept the padding; the padded value then did not match the configured provider or model id in lookup and status display. `loadConfig` now returns the exact trimmed identifier for `default.provider`, `default.model`, and each slot's `provider` and `model`. A whitespace-only value still throws `<label> must be a non-empty string.` with the same label, and time parsing and slot ordering are unchanged.

## [0.1.18] - 2026-12-17

### Changed

- Document the pull-request-only `npm run version:check` gate in the README `## Development` section. The section no longer claims `npm run ci` matches every CI step; it names `version:check` as the extra pull-request step, states the rule the guard enforces (bump optional, `package.json` version never backwards, `CHANGELOG.md` updated when the version rises, `major` needs explicit approval), and shows `BASE_REF=origin/main npm run version:check` for a local run. Extend `tests/docs-consistency.test.mjs` to read the pull-request-only step from `.github/workflows/ci.yml`, so the documented command set cannot drift from CI again.

## [0.1.17] - 2026-12-04

### Changed

- Rewrite the README `## Development` section to list the real npm scripts (`typecheck`, `test`, `smoke:pi`, `pack:check`) alongside the `npm run ci` aggregate, and name `npm run ci` as the PR gate so a contributor can reproduce the CI checks locally. Add a docs-consistency guard that derives every step the `ci` script runs from `package.json` and fails if the README `## Development` section drifts from them.

## [0.1.16] - 2026-12-04

### Changed

- Name the offending entry and its received type when a `slots` array item is not an object (`slots[1] must be an object, got string.`), so a mixed `slots` array points at the entry to fix. Add tests pinning the non-object rejection messages for the config root, `default`, and slot entries.

## [0.1.15] - 2026-12-03

### Added

- Report a `partially-masked-slot` warning when only part of a slot is covered by earlier slots, naming the dead minutes as `HH:MM-HH:MM` in validate/save/status output. Overlap warnings stay advisory: affected configs remain valid.

## [0.1.14] - 2026-11-07

### Changed

- Pin the Pi SDK development and test dependencies to `1.5.0`; keep public peer ranges unchanged.
- Pin TypeBox to `1.3.27` to match the Pi SDK and avoid duplicate versions.

## [0.1.13] - 2026-10-16

### Changed

- Pin the Pi SDK development and test dependencies to `1.2.0`; keep public peer ranges unchanged.
- Run an actual isolated Pi host compatibility smoke in CI.

## 0.1.11 - 2026-09-27

- chore: periodic patch bump after 7+ days without npm publish

## 0.1.10 - 2026-09-27

- chore: periodic patch bump after 7+ days without npm publish

## 0.1.9 - 2026-09-27

- chore: periodic patch bump after 7+ days without npm publish

## 0.1.8 - 2026-09-27

- chore: periodic patch bump after 7+ days without npm publish

## 0.1.7 - 2026-09-27

- chore: periodic patch bump after 7+ days without npm publish

## Unreleased

### Fixed

- Reject the empty `24:00`–`00:00` slot during configuration validation.

## [0.1.12] - 2026-09-30

### Changed

- Update `@earendil-works/pi-*` dependencies to `0.99.1`.

## [0.1.6] - 2026-08-22

### Changed

- Merge the 2026-08-22 managed OSS dependency and maintenance PR batch.

### Changed

- Bump package version to `0.1.4` for the next patch release.

- Add warning-only masked slot analysis for first-match-wins scheduled router configs, surfaced in validate/save/status outputs.
- Add Buy Me a Coffee sponsor button to README and native GitHub funding link via `.github/FUNDING.yml`.

All notable changes to this project will be documented in this file.

This project follows semantic versioning.

## [0.1.5] - 2026-08-04

### Changed

- Bump package version for the Discord release webhook verification.

## [0.1.1] - 2026-06-08

### Fixed

- Missing JSDoc docstrings on internal validation helpers and `StringEnum` to meet docstring coverage threshold (80%).

## [0.1.0] - 2026-06-07

### Added

- Initial release: time-slot-based model selection for Pi.
- YAML configuration (`scheduled-router.yaml`) with project-local override.
- Time slot matching: first-match-wins evaluation with `from` inclusive, `to` exclusive.
- Day-spanning slot support (e.g. `22:00` → `02:00`).
- Configurable IANA timezone (defaults to system local).
- Required default model for uncovered time ranges.
- Session-start automatic model selection (`session_start` hook).
- Model-not-found fallback: notify + try default.
- `/scheduled:status` command — show current time, matched slot, model.
- `/scheduled:configure` command — guide for configuration via agent.
- `scheduled_router_config` tool — read / status / validate / save YAML config.
- CI pipeline with typecheck, 31 tests, and npm pack check.
