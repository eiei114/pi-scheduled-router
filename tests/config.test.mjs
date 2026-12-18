import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { analyzeSlotWarnings, loadConfig, resolveConfigPath, validateConfig } from "../lib/config.ts";

const VALID_CONFIG = {
  version: 1,
  default: { provider: "deepseek", model: "deepseek-v4-pro" },
  slots: [
    { from: "10:00", to: "15:00", provider: "cursor", model: "composer-2.5" },
    { from: "15:00", to: "24:00", provider: "openai-codex", model: "gpt-5.4" },
  ],
};

const VALID_YAML = `version: 1
default:
  provider: deepseek
  model: deepseek-v4-pro
slots:
  - from: "10:00"
    to: "15:00"
    provider: cursor
    model: composer-2.5
  - from: "15:00"
    to: "24:00"
    provider: openai-codex
    model: gpt-5.4
`;

function mockCtx(cwd) {
  const notifications = [];
  const ctx = {
    cwd,
    ui: {
      notify: (msg, level) => notifications.push({ msg, level }),
    },
  };
  return { ctx, notifications };
}

async function withTempDirs(testFn) {
  const prevAgentDir = process.env.PI_CODING_AGENT_DIR;
  const projectRoot = await mkdtemp(join(tmpdir(), "psr-project-"));
  const agentDir = await mkdtemp(join(tmpdir(), "psr-agent-"));
  process.env.PI_CODING_AGENT_DIR = agentDir;

  try {
    await testFn({ projectRoot, agentDir });
  } finally {
    if (prevAgentDir === undefined) {
      delete process.env.PI_CODING_AGENT_DIR;
    } else {
      process.env.PI_CODING_AGENT_DIR = prevAgentDir;
    }
    await rm(projectRoot, { recursive: true, force: true });
    await rm(agentDir, { recursive: true, force: true });
  }
}

test("validateConfig passes a valid config", () => {
  const result = validateConfig(VALID_CONFIG);
  assert.equal(result.version, 1);
  assert.equal(result.default.provider, "deepseek");
  assert.equal(result.slots.length, 2);
});

test("validateConfig rejects missing version", () => {
  assert.throws(() => validateConfig({ ...VALID_CONFIG, version: undefined }));
});

test("validateConfig rejects wrong version", () => {
  assert.throws(() => validateConfig({ ...VALID_CONFIG, version: 2 }));
});

test("validateConfig rejects missing default", () => {
  const { default: _, ...noDefault } = VALID_CONFIG;
  assert.throws(() => validateConfig(noDefault));
});

test("validateConfig rejects empty provider in default", () => {
  assert.throws(() =>
    validateConfig({ ...VALID_CONFIG, default: { provider: "", model: "foo" } }),
  );
});

test("validateConfig rejects empty model in default", () => {
  assert.throws(() =>
    validateConfig({ ...VALID_CONFIG, default: { provider: "foo", model: "" } }),
  );
});

test("validateConfig trims padded default.provider and default.model", () => {
  const result = validateConfig({
    ...VALID_CONFIG,
    default: { provider: " deepseek ", model: "\tdeepseek-v4-pro " },
  });
  assert.deepEqual(result.default, {
    provider: "deepseek",
    model: "deepseek-v4-pro",
  });
});

test("validateConfig rejects whitespace-only default.provider and default.model", () => {
  assert.throws(
    () =>
      validateConfig({
        ...VALID_CONFIG,
        default: { provider: "   ", model: "deepseek-v4-pro" },
      }),
    /^Error: default\.provider must be a non-empty string\.$/,
  );
  assert.throws(
    () =>
      validateConfig({
        ...VALID_CONFIG,
        default: { provider: "deepseek", model: " \t " },
      }),
    /^Error: default\.model must be a non-empty string\.$/,
  );
});

test("validateConfig rejects non-array slots", () => {
  assert.throws(() => validateConfig({ ...VALID_CONFIG, slots: {} }));
});

test("validateConfig rejects empty slots", () => {
  assert.throws(() => validateConfig({ ...VALID_CONFIG, slots: [] }));
});

test("validateConfig rejects slot with missing from", () => {
  assert.throws(() =>
    validateConfig({
      ...VALID_CONFIG,
      slots: [{ to: "15:00", provider: "cursor", model: "composer-2.5" }],
    }),
  );
});

test("validateConfig rejects slot with invalid HH:MM", () => {
  assert.throws(() =>
    validateConfig({
      ...VALID_CONFIG,
      slots: [{ from: "25:00", to: "15:00", provider: "x", model: "y" }],
    }),
  );
});

test("validateConfig rejects slot with minute out of range", () => {
  assert.throws(
    () =>
      validateConfig({
        ...VALID_CONFIG,
        slots: [{ from: "10:60", to: "15:00", provider: "x", model: "y" }],
      }),
    /minute must be 00–59/,
  );
});

test("validateConfig rejects zero-duration slot", () => {
  assert.throws(
    () =>
      validateConfig({
        ...VALID_CONFIG,
        slots: [{ from: "10:00", to: "10:00", provider: "x", model: "y" }],
      }),
    /zero duration/,
  );
});

test("validateConfig rejects 24:00 to 00:00 as zero duration", () => {
  assert.throws(
    () =>
      validateConfig({
        ...VALID_CONFIG,
        slots: [...VALID_CONFIG.slots, { from: "24:00", to: "00:00", provider: "x", model: "y" }],
      }),
    /slots\[2\] has zero duration/,
  );
});

test("validateConfig accepts full-day, end-of-day, and overnight slots", () => {
  for (const [from, to] of [["00:00", "24:00"], ["23:00", "24:00"], ["22:00", "02:00"]]) {
    const slots = [{ from, to, provider: "x", model: "y" }];
    assert.deepEqual(validateConfig({ ...VALID_CONFIG, slots }).slots, slots, `${from} to ${to}`);
  }
});

test("validateConfig rejects 24:01–24:59 as slot from with the hour-24 message", () => {
  for (const from of ["24:01", "24:30", "24:59"]) {
    assert.throws(
      () =>
        validateConfig({
          ...VALID_CONFIG,
          slots: [{ from, to: "10:00", provider: "x", model: "y" }],
        }),
      new RegExp(`slots\\[0\\]\\.from must be 24:00 when hour is 24, got "${from}"\\.`),
    );
  }
});

test("validateConfig rejects 24:01–24:59 as slot to with the hour-24 message", () => {
  for (const to of ["24:01", "24:30", "24:59"]) {
    assert.throws(
      () =>
        validateConfig({
          ...VALID_CONFIG,
          slots: [{ from: "10:00", to, provider: "x", model: "y" }],
        }),
      new RegExp(`slots\\[0\\]\\.to must be 24:00 when hour is 24, got "${to}"\\.`),
    );
  }
});

test("validateConfig pins the accepted set for 24:00 endpoints", () => {
  // 24:00 as `to` is always accepted (with a distinct, earlier `from`).
  for (const from of ["00:00", "22:00"]) {
    const slots = [{ from, to: "24:00", provider: "x", model: "y" }];
    assert.deepEqual(validateConfig({ ...VALID_CONFIG, slots }).slots, slots, `${from} to 24:00`);
  }
  // 24:00 as `from` is rejected only by the duration rules: to "00:00"
  // (explicit zero-duration case) and to "24:00" (equal endpoints).
  for (const to of ["00:00", "24:00"]) {
    assert.throws(
      () =>
        validateConfig({
          ...VALID_CONFIG,
          slots: [{ from: "24:00", to, provider: "x", model: "y" }],
        }),
      /zero duration/,
      `24:00 to ${to}`,
    );
  }
  // Any other `to` is accepted: the code treats 24:00 as a day-spanning start.
  const slots = [{ from: "24:00", to: "02:00", provider: "x", model: "y" }];
  assert.deepEqual(validateConfig({ ...VALID_CONFIG, slots }).slots, slots);
});

test("validateConfig rejects non-object config root", () => {
  for (const value of ["09:00", 42, null, []]) {
    assert.throws(() => validateConfig(value), /config must be an object\./);
  }
});

test("validateConfig rejects non-object default", () => {
  assert.throws(
    () => validateConfig({ ...VALID_CONFIG, default: "deepseek" }),
    /default must be an object\./,
  );
});

test("validateConfig rejects non-object slot entry naming its index and type", () => {
  assert.throws(
    () => validateConfig({ ...VALID_CONFIG, slots: [VALID_CONFIG.slots[0], "09:00"] }),
    /slots\[1\] must be an object, got string\./,
  );
  for (const [entry, type] of [[1300, "number"], [null, "null"], [[], "array"]]) {
    assert.throws(
      () => validateConfig({ ...VALID_CONFIG, slots: [VALID_CONFIG.slots[0], entry] }),
      new RegExp(`slots\\[1\\] must be an object, got ${type}\\.`),
    );
  }
});

test("validateConfig trims padded slot provider and model", () => {
  const result = validateConfig({
    ...VALID_CONFIG,
    slots: [
      { from: "10:00", to: "15:00", provider: " cursor ", model: "\tcomposer-2.5 " },
      { from: "15:00", to: "24:00", provider: " openai-codex", model: "gpt-5.4\n" },
    ],
  });
  assert.deepEqual(result.slots, [
    { from: "10:00", to: "15:00", provider: "cursor", model: "composer-2.5" },
    { from: "15:00", to: "24:00", provider: "openai-codex", model: "gpt-5.4" },
  ]);
});

test("validateConfig rejects whitespace-only slot provider and model", () => {
  assert.throws(
    () =>
      validateConfig({
        ...VALID_CONFIG,
        slots: [{ from: "10:00", to: "15:00", provider: "  ", model: "composer-2.5" }],
      }),
    /^Error: slots\[0\]\.provider must be a non-empty string\.$/,
  );
  assert.throws(
    () =>
      validateConfig({
        ...VALID_CONFIG,
        slots: [{ from: "10:00", to: "15:00", provider: "cursor", model: " \t " }],
      }),
    /^Error: slots\[0\]\.model must be a non-empty string\.$/,
  );
});

test("validateConfig rejects unknown top-level keys", () => {
  assert.throws(
    () => validateConfig({ ...VALID_CONFIG, typo: "oops" }),
    /Unknown config key.*typo/,
  );
});

test("validateConfig rejects multiple unknown top-level keys", () => {
  assert.throws(
    () => validateConfig({ ...VALID_CONFIG, foo: 1, bar: 2 }),
    /Unknown config keys.*foo.*bar/,
  );
});

test("validateConfig accepts valid timezone", () => {
  const result = validateConfig({ ...VALID_CONFIG, timezone: "Asia/Tokyo" });
  assert.equal(result.timezone, "Asia/Tokyo");
});

test("validateConfig rejects invalid timezone", () => {
  assert.throws(() => validateConfig({ ...VALID_CONFIG, timezone: "Fake/Zone" }));
});

test("validateConfig accepts empty timezone", () => {
  const result = validateConfig({ ...VALID_CONFIG, timezone: undefined });
  assert.equal(result.timezone, undefined);
});

test("analyzeSlotWarnings warns for identical ranges", () => {
  const warnings = analyzeSlotWarnings(validateConfig({
    ...VALID_CONFIG,
    slots: [
      { from: "09:00", to: "17:00", provider: "a", model: "a" },
      { from: "09:00", to: "17:00", provider: "b", model: "b" },
    ],
  }));
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].slotIndex, 1);
  assert.match(warnings[0].message, /slot\[1\] 09:00-17:00.*slot\[0\]/);
});

test("analyzeSlotWarnings warns for contained normal ranges", () => {
  const warnings = analyzeSlotWarnings(validateConfig({
    ...VALID_CONFIG,
    slots: [
      { from: "09:00", to: "17:00", provider: "a", model: "a" },
      { from: "13:00", to: "15:00", provider: "b", model: "b" },
    ],
  }));
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].slotRange, "13:00-15:00");
});

test("analyzeSlotWarnings warns for contained day-spanning ranges", () => {
  const warnings = analyzeSlotWarnings(validateConfig({
    ...VALID_CONFIG,
    slots: [
      { from: "20:00", to: "24:00", provider: "a", model: "a" },
      { from: "00:00", to: "04:00", provider: "b", model: "b" },
      { from: "22:00", to: "02:00", provider: "c", model: "c" },
    ],
  }));
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].slotIndex, 2);
  assert.deepEqual(warnings[0].maskedBy.map((slot) => slot.slotIndex), [0, 1]);
});

test("analyzeSlotWarnings does not warn for adjacent ranges", () => {
  const warnings = analyzeSlotWarnings(validateConfig({
    ...VALID_CONFIG,
    slots: [
      { from: "09:00", to: "12:00", provider: "a", model: "a" },
      { from: "12:00", to: "15:00", provider: "b", model: "b" },
    ],
  }));
  assert.deepEqual(warnings, []);
});

test("analyzeSlotWarnings warns for partially masked normal ranges", () => {
  const warnings = analyzeSlotWarnings(validateConfig({
    ...VALID_CONFIG,
    slots: [
      { from: "09:00", to: "17:00", provider: "a", model: "a" },
      { from: "13:00", to: "20:00", provider: "b", model: "b" },
    ],
  }));
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].type, "partially-masked-slot");
  assert.equal(warnings[0].slotIndex, 1);
  assert.equal(warnings[0].slotRange, "13:00-20:00");
  assert.deepEqual(warnings[0].maskedBy.map((slot) => slot.slotIndex), [0]);
  assert.deepEqual(warnings[0].maskedRanges, ["13:00-17:00"]);
  assert.match(warnings[0].message, /slot\[1\] 13:00-20:00 is partially masked by earlier slot slot\[0\] 09:00-17:00/);
  assert.match(warnings[0].message, /13:00-17:00 can never match\./);
});

test("analyzeSlotWarnings warns for partially masked day-spanning ranges", () => {
  const warnings = analyzeSlotWarnings(validateConfig({
    ...VALID_CONFIG,
    slots: [
      { from: "21:00", to: "23:00", provider: "a", model: "a" },
      { from: "22:00", to: "02:00", provider: "b", model: "b" },
    ],
  }));
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].type, "partially-masked-slot");
  assert.equal(warnings[0].slotIndex, 1);
  assert.deepEqual(warnings[0].maskedBy.map((slot) => slot.slotIndex), [0]);
  assert.deepEqual(warnings[0].maskedRanges, ["22:00-23:00"]);
});

test("analyzeSlotWarnings lists every dead range of a day-spanning partial mask", () => {
  const warnings = analyzeSlotWarnings(validateConfig({
    ...VALID_CONFIG,
    slots: [
      { from: "23:00", to: "24:00", provider: "a", model: "a" },
      { from: "00:00", to: "01:00", provider: "b", model: "b" },
      { from: "22:00", to: "02:00", provider: "c", model: "c" },
    ],
  }));
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].type, "partially-masked-slot");
  assert.equal(warnings[0].slotIndex, 2);
  assert.deepEqual(warnings[0].maskedBy.map((slot) => slot.slotIndex), [0, 1]);
  assert.deepEqual(warnings[0].maskedRanges, ["23:00-24:00", "00:00-01:00"]);
  assert.match(warnings[0].message, /23:00-24:00, 00:00-01:00 can never match\./);
});

test("analyzeSlotWarnings reports a fully masked slot only once", () => {
  const warnings = analyzeSlotWarnings(validateConfig({
    ...VALID_CONFIG,
    slots: [
      { from: "09:00", to: "17:00", provider: "a", model: "a" },
      { from: "13:00", to: "15:00", provider: "b", model: "b" },
    ],
  }));
  assert.deepEqual(warnings.map((warning) => warning.type), ["masked-slot"]);
  assert.equal(warnings[0].maskedRanges, undefined);
});

test("analyzeSlotWarnings returns no warnings for a config without slots", () => {
  assert.deepEqual(analyzeSlotWarnings({ ...VALID_CONFIG, slots: [] }), []);
});

test("resolveConfigPath prefers project .pi over agent dir", async () => {
  await withTempDirs(async ({ projectRoot, agentDir }) => {
    const projectConfigDir = join(projectRoot, ".pi");
    await mkdir(projectConfigDir, { recursive: true });
    await writeFile(join(projectConfigDir, "scheduled-router.yaml"), VALID_YAML);
    await writeFile(join(agentDir, "scheduled-router.yaml"), "version: 2\n");

    const { ctx } = mockCtx(projectRoot);
    const path = resolveConfigPath(ctx);
    assert.equal(path, join(projectConfigDir, "scheduled-router.yaml"));
  });
});

test("resolveConfigPath falls back to agent dir when project config is absent", async () => {
  await withTempDirs(async ({ projectRoot, agentDir }) => {
    await writeFile(join(agentDir, "scheduled-router.yaml"), VALID_YAML);

    const { ctx } = mockCtx(projectRoot);
    const path = resolveConfigPath(ctx);
    assert.equal(path, join(agentDir, "scheduled-router.yaml"));
  });
});

test("resolveConfigPath returns undefined when no config file exists", async () => {
  await withTempDirs(async ({ projectRoot }) => {
    const { ctx } = mockCtx(projectRoot);
    assert.equal(resolveConfigPath(ctx), undefined);
  });
});

test("loadConfig loads and validates a valid config file", async () => {
  await withTempDirs(async ({ projectRoot }) => {
    const projectConfigDir = join(projectRoot, ".pi");
    await mkdir(projectConfigDir, { recursive: true });
    await writeFile(join(projectConfigDir, "scheduled-router.yaml"), VALID_YAML);

    const { ctx, notifications } = mockCtx(projectRoot);
    const result = await loadConfig(ctx);
    assert.equal(result?.version, 1);
    assert.equal(result?.default.provider, "deepseek");
    assert.equal(notifications.length, 0);
  });
});

test("loadConfig returns trimmed provider and model values", async () => {
  await withTempDirs(async ({ projectRoot }) => {
    const projectConfigDir = join(projectRoot, ".pi");
    await mkdir(projectConfigDir, { recursive: true });
    await writeFile(
      join(projectConfigDir, "scheduled-router.yaml"),
      `version: 1
default:
  provider: " deepseek "
  model: "deepseek-v4-pro "
slots:
  - from: "10:00"
    to: "15:00"
    provider: " cursor"
    model: "composer-2.5 "
`,
    );

    const { ctx, notifications } = mockCtx(projectRoot);
    const result = await loadConfig(ctx);
    assert.deepEqual(result, {
      version: 1,
      timezone: undefined,
      default: { provider: "deepseek", model: "deepseek-v4-pro" },
      slots: [
        { from: "10:00", to: "15:00", provider: "cursor", model: "composer-2.5" },
      ],
    });
    assert.deepEqual(notifications, []);
  });
});

test("loadConfig notifies and returns undefined when config is missing", async () => {
  await withTempDirs(async ({ projectRoot }) => {
    const { ctx, notifications } = mockCtx(projectRoot);
    const result = await loadConfig(ctx);
    assert.equal(result, undefined);
    assert.equal(notifications.length, 1);
    assert.match(notifications[0].msg, /config not found/i);
    assert.equal(notifications[0].level, "warning");
  });
});

test("loadConfig notifies and returns undefined on YAML parse error", async () => {
  await withTempDirs(async ({ projectRoot }) => {
    const projectConfigDir = join(projectRoot, ".pi");
    await mkdir(projectConfigDir, { recursive: true });
    await writeFile(join(projectConfigDir, "scheduled-router.yaml"), ":\n  bad: yaml: [");

    const { ctx, notifications } = mockCtx(projectRoot);
    const result = await loadConfig(ctx);
    assert.equal(result, undefined);
    assert.equal(notifications.length, 1);
    assert.match(notifications[0].msg, /failed to parse YAML/i);
    assert.equal(notifications[0].level, "warning");
  });
});

test("loadConfig does not fall back to agent config on a project YAML parse error", async () => {
  await withTempDirs(async ({ projectRoot, agentDir }) => {
    const projectConfigDir = join(projectRoot, ".pi");
    const projectConfigPath = join(projectConfigDir, "scheduled-router.yaml");
    await mkdir(projectConfigDir, { recursive: true });
    await writeFile(projectConfigPath, "slots: [");
    await writeFile(join(agentDir, "scheduled-router.yaml"), VALID_YAML);

    const { ctx, notifications } = mockCtx(projectRoot);
    assert.equal(await loadConfig(ctx), undefined);
    assert.equal(notifications.length, 1);
    assert.match(notifications[0].msg, /failed to parse YAML/i);
    assert.equal(notifications[0].level, "warning");

    await rm(projectConfigPath);
    notifications.length = 0;
    assert.deepEqual(await loadConfig(ctx), { ...VALID_CONFIG, timezone: undefined });
    assert.deepEqual(notifications, []);
  });
});

test("loadConfig does not fall back to agent config on a project schema violation", async () => {
  await withTempDirs(async ({ projectRoot, agentDir }) => {
    const projectConfigDir = join(projectRoot, ".pi");
    const projectConfigPath = join(projectConfigDir, "scheduled-router.yaml");
    await mkdir(projectConfigDir, { recursive: true });
    await writeFile(
      projectConfigPath,
      "version: 2\ndefault:\n  provider: x\n  model: y\nslots: []\n",
    );
    await writeFile(join(agentDir, "scheduled-router.yaml"), VALID_YAML);

    const { ctx, notifications } = mockCtx(projectRoot);
    assert.equal(await loadConfig(ctx), undefined);
    assert.equal(notifications.length, 1);
    assert.match(notifications[0].msg, /invalid config/i);
    assert.doesNotMatch(notifications[0].msg, /config not found/i);
    assert.equal(notifications[0].level, "warning");

    await rm(projectConfigPath);
    notifications.length = 0;
    assert.deepEqual(await loadConfig(ctx), { ...VALID_CONFIG, timezone: undefined });
    assert.deepEqual(notifications, []);
  });
});

test("loadConfig notifies and returns undefined on schema violation", async () => {
  await withTempDirs(async ({ projectRoot }) => {
    const projectConfigDir = join(projectRoot, ".pi");
    await mkdir(projectConfigDir, { recursive: true });
    await writeFile(
      join(projectConfigDir, "scheduled-router.yaml"),
      "version: 2\ndefault:\n  provider: x\n  model: y\nslots: []\n",
    );

    const { ctx, notifications } = mockCtx(projectRoot);
    const result = await loadConfig(ctx);
    assert.equal(result, undefined);
    assert.equal(notifications.length, 1);
    assert.match(notifications[0].msg, /invalid config/i);
    assert.doesNotMatch(notifications[0].msg, /config not found/i);
    assert.equal(notifications[0].level, "warning");
  });
});
