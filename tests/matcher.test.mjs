import assert from "node:assert/strict";
import test from "node:test";
import { matchSlot, getNowInTimezone } from "../lib/matcher.ts";

const CONFIG = {
  version: 1,
  default: { provider: "deepseek", model: "deepseek-v4-pro" },
  slots: [
    { from: "10:00", to: "15:00", provider: "cursor", model: "composer-2.5" },
    { from: "15:00", to: "24:00", provider: "openai-codex", model: "gpt-5.4" },
  ],
};

const DAY_SPANNING_CONFIG = {
  version: 1,
  default: { provider: "deepseek", model: "deepseek-v4-pro" },
  slots: [
    { from: "22:00", to: "02:00", provider: "cursor", model: "composer-2.5" },
  ],
};

function at(hours, minutes) {
  return new Date(2026, 0, 1, hours, minutes, 0, 0);
}

// ── Normal range matching ──

test("matchSlot matches normal slot when time is within range", () => {
  const result = matchSlot(CONFIG, at(11, 0));
  assert.equal(result?.provider, "cursor");
  assert.equal(result?.model, "composer-2.5");
  assert.equal(result?.matched, true);
  assert.equal(result?.slotIndex, 0);
});

test("matchSlot matches second slot when time falls into it", () => {
  const result = matchSlot(CONFIG, at(17, 30));
  assert.equal(result?.provider, "openai-codex");
  assert.equal(result?.model, "gpt-5.4");
  assert.equal(result?.matched, true);
  assert.equal(result?.slotIndex, 1);
});

test("matchSlot returns default for gap between slots", () => {
  const result = matchSlot(CONFIG, at(9, 0));
  assert.equal(result?.provider, "deepseek");
  assert.equal(result?.model, "deepseek-v4-pro");
  assert.equal(result?.matched, false);
});

test("matchSlot returns default for time before all slots", () => {
  const result = matchSlot(CONFIG, at(6, 0));
  assert.equal(result?.matched, false);
  assert.equal(result?.provider, "deepseek");
});

test("matchSlot first-match wins on overlapping slots", () => {
  const overlapping = {
    ...CONFIG,
    slots: [
      { from: "10:00", to: "20:00", provider: "first", model: "a" },
      { from: "10:00", to: "20:00", provider: "second", model: "b" },
    ],
  };
  const result = matchSlot(overlapping, at(12, 0));
  assert.equal(result?.provider, "first");
  assert.equal(result?.slotIndex, 0);
});

test("matchSlot boundary: from is inclusive", () => {
  const result = matchSlot(CONFIG, at(10, 0));
  assert.equal(result?.matched, true);
  assert.equal(result?.slotIndex, 0);
});

test("matchSlot boundary: to is exclusive", () => {
  const result = matchSlot(CONFIG, at(15, 0));
  assert.equal(result?.slotIndex, 1); // matches slot[1] "15:00"-"24:00"
});

// ── Day-spanning ──

test("day-spanning matches late night (23:30)", () => {
  const result = matchSlot(DAY_SPANNING_CONFIG, at(23, 30));
  assert.equal(result?.matched, true);
  assert.equal(result?.provider, "cursor");
});

test("day-spanning matches early morning (01:00)", () => {
  const result = matchSlot(DAY_SPANNING_CONFIG, at(1, 0));
  assert.equal(result?.matched, true);
  assert.equal(result?.provider, "cursor");
});

test("day-spanning does not match gap after range (03:00)", () => {
  const result = matchSlot(DAY_SPANNING_CONFIG, at(3, 0));
  assert.equal(result?.matched, false);
  assert.equal(result?.provider, "deepseek"); // default
});

test("day-spanning boundary: from is inclusive (22:00)", () => {
  const result = matchSlot(DAY_SPANNING_CONFIG, at(22, 0));
  assert.equal(result?.matched, true);
});

test("day-spanning boundary: to is exclusive (02:00)", () => {
  const result = matchSlot(DAY_SPANNING_CONFIG, at(2, 0));
  assert.equal(result?.matched, false);
  assert.equal(result?.provider, "deepseek");
});

test("day-spanning boundary: 00:00 is inside range", () => {
  const result = matchSlot(DAY_SPANNING_CONFIG, at(0, 0));
  assert.equal(result?.matched, true);
});

// ── Edge cases ──

test("matchSlot returns undefined for undefined config", () => {
  const result = matchSlot(undefined, at(12, 0));
  assert.equal(result, undefined);
});

test("matchSlot last slot end at 24:00 works", () => {
  const config = {
    version: 1,
    default: { provider: "deepseek", model: "deepseek-v4-pro" },
    slots: [{ from: "00:00", to: "24:00", provider: "always", model: "on" }],
  };
  const result = matchSlot(config, at(23, 59));
  assert.equal(result?.provider, "always");
  assert.equal(result?.matched, true);
});

// ── End-of-day 24:00 sentinel ──
//
// parseMinutes maps "24:00" to 1440, a sentinel no wall-clock minute ever
// reaches (nowMinutes is at most 23*60+59 = 1439). A slot ending at 24:00
// therefore matches through 23:59 only because `to` is exclusive
// (`nowMinutes < toMin`), and never wraps into the next day.

test("matchSlot 22:00-24:00 matches at 23:59 but not at 00:00 of the next day", () => {
  const config = {
    version: 1,
    default: { provider: "deepseek", model: "deepseek-v4-pro" },
    slots: [{ from: "22:00", to: "24:00", provider: "late", model: "on" }],
  };

  const lastMinute = matchSlot(config, at(23, 59));
  assert.equal(lastMinute?.matched, true);
  assert.equal(lastMinute?.provider, "late");
  assert.equal(lastMinute?.slotIndex, 0);

  // 00:00 of the next day is minute 0, far below fromMin=1320: the 1440
  // sentinel must not leak the slot across midnight.
  const nextDayMidnight = matchSlot(config, new Date(2026, 0, 2, 0, 0, 0, 0));
  assert.equal(nextDayMidnight?.matched, false);
  assert.equal(nextDayMidnight?.provider, "deepseek");
});

test("matchSlot full-day 00:00-24:00 matches at both 00:00 and 23:59", () => {
  const config = {
    version: 1,
    default: { provider: "deepseek", model: "deepseek-v4-pro" },
    slots: [{ from: "00:00", to: "24:00", provider: "always", model: "on" }],
  };

  // fromMin (0) <= toMin (1440), so the normal-range branch handles this
  // slot and the day-spanning branch is never entered: every real minute
  // satisfies 0 <= nowMinutes < 1440.
  for (const now of [at(0, 0), at(23, 59)]) {
    const result = matchSlot(config, now);
    assert.equal(result?.matched, true);
    assert.equal(result?.provider, "always");
    assert.equal(result?.slotIndex, 0);
  }
});

// ── getNowInTimezone ──

test("getNowInTimezone returns a valid time for system local", () => {
  const result = getNowInTimezone();
  assert.ok(result.hours >= 0 && result.hours <= 23);
  assert.ok(result.minutes >= 0 && result.minutes <= 59);
});

test("getNowInTimezone returns a valid time for explicit timezone", () => {
  const result = getNowInTimezone("Asia/Tokyo");
  assert.ok(result.hours >= 0 && result.hours <= 23);
  assert.ok(result.minutes >= 0 && result.minutes <= 59);
});

// ── Timezone-aware matching ──

test("matchSlot evaluates injected now in configured timezone", () => {
  const tzConfig = {
    version: 1,
    timezone: "UTC",
    default: { provider: "deepseek", model: "deepseek-v4-pro" },
    slots: [{ from: "10:00", to: "15:00", provider: "cursor", model: "composer-2.5" }],
  };

  const inside = matchSlot(tzConfig, new Date("2026-01-01T11:00:00Z"));
  assert.equal(inside?.matched, true);
  assert.equal(inside?.provider, "cursor");

  const outside = matchSlot(tzConfig, new Date("2026-01-01T09:00:00Z"));
  assert.equal(outside?.matched, false);
  assert.equal(outside?.provider, "deepseek");
});

test("matchSlot uses timezone offset when injected now differs from local", () => {
  const tzConfig = {
    version: 1,
    timezone: "America/New_York",
    default: { provider: "deepseek", model: "deepseek-v4-pro" },
    slots: [{ from: "10:00", to: "15:00", provider: "cursor", model: "composer-2.5" }],
  };

  // 15:00 UTC = 10:00 EST (inclusive from)
  const atStart = matchSlot(tzConfig, new Date("2026-01-01T15:00:00Z"));
  assert.equal(atStart?.matched, true);
  assert.equal(atStart?.provider, "cursor");

  // 14:00 UTC = 09:00 EST (before slot)
  const before = matchSlot(tzConfig, new Date("2026-01-01T14:00:00Z"));
  assert.equal(before?.matched, false);
  assert.equal(before?.provider, "deepseek");
});

// ── DST transitions (America/New_York) ──
//
// Spring forward (2026-03-08): 02:00 local is skipped; clocks jump to 03:00.
// Fall back (2026-11-01): 01:00–01:59 repeats; Intl picks a canonical local time.
// These tests document Intl.DateTimeFormat behavior used by getNowInTimezone.

const NY_TZ = "America/New_York";

/** Config with Eastern timezone for DST boundary checks. */
function nyConfig(slots) {
  return {
    version: 1,
    timezone: NY_TZ,
    default: { provider: "deepseek", model: "deepseek-v4-pro" },
    slots,
  };
}

test("getNowInTimezone spring-forward: skipped 02:30 resolves to 03:30 Eastern", () => {
  // 07:30 UTC would be 02:30 EST, but that local time does not exist on transition day.
  const result = getNowInTimezone(NY_TZ, new Date("2026-03-08T07:30:00Z"));
  assert.equal(result.hours, 3);
  assert.equal(result.minutes, 30);
});

test("getNowInTimezone fall-back: ambiguous 01:30 resolves consistently via Intl", () => {
  // During the repeated hour, Intl maps this UTC instant to 01:30 Eastern.
  const result = getNowInTimezone(NY_TZ, new Date("2026-11-01T06:30:00Z"));
  assert.equal(result.hours, 1);
  assert.equal(result.minutes, 30);
});

test("matchSlot spring-forward: skipped hour matches post-transition slot, not pre-gap slot", () => {
  const skippedInstant = new Date("2026-03-08T07:30:00Z"); // Intl -> 03:30 Eastern

  const preGap = nyConfig([
    { from: "02:00", to: "03:00", provider: "pre-gap", model: "a" },
  ]);
  const postGap = nyConfig([
    { from: "03:00", to: "05:00", provider: "post-gap", model: "b" },
  ]);

  assert.equal(matchSlot(preGap, skippedInstant)?.matched, false);
  assert.equal(matchSlot(preGap, skippedInstant)?.provider, "deepseek");

  assert.equal(matchSlot(postGap, skippedInstant)?.matched, true);
  assert.equal(matchSlot(postGap, skippedInstant)?.provider, "post-gap");
});

test("matchSlot fall-back: ambiguous 01:30 matches first-hour slot in Eastern timezone", () => {
  const ambiguousInstant = new Date("2026-11-01T06:30:00Z"); // Intl -> 01:30 Eastern

  const firstHour = nyConfig([
    { from: "01:00", to: "02:00", provider: "first-hour", model: "a" },
  ]);
  const secondHour = nyConfig([
    { from: "02:00", to: "03:00", provider: "second-hour", model: "b" },
  ]);

  assert.equal(matchSlot(firstHour, ambiguousInstant)?.matched, true);
  assert.equal(matchSlot(firstHour, ambiguousInstant)?.provider, "first-hour");

  assert.equal(matchSlot(secondHour, ambiguousInstant)?.matched, false);
  assert.equal(matchSlot(secondHour, ambiguousInstant)?.provider, "deepseek");
});

// ── Non-whole-hour offsets ──
//
// Fractional-hour zones shift the wall clock by a non-zero number of minutes, so a
// boundary instant only lands on the configured minute when the offset arithmetic is
// right. Instants are explicit UTC values, so these cases never read the runner clock.

const KOLKATA_TZ = "Asia/Kolkata"; // UTC+05:30, no DST
const CHATHAM_TZ = "Pacific/Chatham"; // UTC+12:45 in June (southern winter), UTC+13:45 in January

/** Config pinned to a fractional-offset zone with the given slots. */
function offsetConfig(timezone, slots) {
  return {
    version: 1,
    timezone,
    default: { provider: "deepseek", model: "deepseek-v4-pro" },
    slots,
  };
}

test("getNowInTimezone resolves Asia/Kolkata +05:30 wall clock", () => {
  // 04:30 UTC is exactly 10:00 IST; the :30 offset must survive the conversion.
  const atBoundary = getNowInTimezone(KOLKATA_TZ, new Date("2026-01-01T04:30:00Z"));
  assert.equal(atBoundary.hours, 10);
  assert.equal(atBoundary.minutes, 0);

  // One minute earlier is 09:59 IST, not 09:30 or 10:29.
  const beforeBoundary = getNowInTimezone(KOLKATA_TZ, new Date("2026-01-01T04:29:00Z"));
  assert.equal(beforeBoundary.hours, 9);
  assert.equal(beforeBoundary.minutes, 59);
});

test("getNowInTimezone resolves Pacific/Chatham +12:45 wall clock", () => {
  // 04:15 UTC on 2026-06-01 is exactly 17:00 CHAST (+12:45).
  const atBoundary = getNowInTimezone(CHATHAM_TZ, new Date("2026-06-01T04:15:00Z"));
  assert.equal(atBoundary.hours, 17);
  assert.equal(atBoundary.minutes, 0);

  // One minute earlier is 16:59, keeping the quarter-hour offset visible.
  const beforeBoundary = getNowInTimezone(CHATHAM_TZ, new Date("2026-06-01T04:14:00Z"));
  assert.equal(beforeBoundary.hours, 16);
  assert.equal(beforeBoundary.minutes, 59);
});

test("matchSlot keeps from inclusive and to exclusive under +05:30", () => {
  const config = offsetConfig(KOLKATA_TZ, [
    { from: "09:00", to: "10:00", provider: "morning", model: "a" },
    { from: "10:00", to: "11:00", provider: "midmorning", model: "b" },
  ]);

  // 04:29 UTC = 09:59 IST → still inside the first slot.
  const lastMinuteOfFirst = matchSlot(config, new Date("2026-01-01T04:29:00Z"));
  assert.equal(lastMinuteOfFirst?.matched, true);
  assert.equal(lastMinuteOfFirst?.provider, "morning");
  assert.equal(lastMinuteOfFirst?.slotIndex, 0);

  // 04:30 UTC = 10:00 IST → the first slot's exclusive end hands over to the second.
  const firstMinuteOfSecond = matchSlot(config, new Date("2026-01-01T04:30:00Z"));
  assert.equal(firstMinuteOfSecond?.matched, true);
  assert.equal(firstMinuteOfSecond?.provider, "midmorning");
  assert.equal(firstMinuteOfSecond?.slotIndex, 1);
});

test("matchSlot keeps from inclusive and to exclusive under +12:45", () => {
  const config = offsetConfig(CHATHAM_TZ, [
    { from: "16:00", to: "17:00", provider: "afternoon", model: "a" },
    { from: "17:00", to: "18:00", provider: "evening", model: "b" },
  ]);

  // 04:14 UTC on 2026-06-01 = 16:59 CHAST → inside the first slot.
  const lastMinuteOfFirst = matchSlot(config, new Date("2026-06-01T04:14:00Z"));
  assert.equal(lastMinuteOfFirst?.matched, true);
  assert.equal(lastMinuteOfFirst?.provider, "afternoon");
  assert.equal(lastMinuteOfFirst?.slotIndex, 0);

  // 04:15 UTC = 17:00 CHAST → exclusive end switches to the second slot.
  const firstMinuteOfSecond = matchSlot(config, new Date("2026-06-01T04:15:00Z"));
  assert.equal(firstMinuteOfSecond?.matched, true);
  assert.equal(firstMinuteOfSecond?.provider, "evening");
  assert.equal(firstMinuteOfSecond?.slotIndex, 1);
});
