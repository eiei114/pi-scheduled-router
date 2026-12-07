import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
import {
  agentConfigPath,
  CONFIG_FILENAME,
  projectConfigPath,
  resolveConfigPath,
} from "../lib/paths.ts";

// `lib/paths.ts` reaches the agent directory through the Pi SDK's `getAgentDir()`.
// `npm test` runs plain `node --test`, without `--experimental-test-module-mocks`,
// so `mock.module()` cannot replace that import. Rather than change `lib/paths.ts`
// to make it injectable, every test below points `PI_CODING_AGENT_DIR` — the env
// var `getAgentDir()` reads on each call — at a fresh `mkdtemp` directory. The
// agent-dir branch is therefore asserted against a temp fixture, and no test ever
// reads or writes the real `~/.pi` directory.

const PROJECT_YAML = `version: 1
default:
  provider: cursor
  model: composer-2.5
slots:
  - from: "09:00"
    to: "17:00"
    provider: cursor
    model: composer-2.5
`;

const AGENT_YAML = `version: 1
default:
  provider: deepseek
  model: deepseek-v4-pro
slots:
  - from: "09:00"
    to: "17:00"
    provider: deepseek
    model: deepseek-v4-pro
`;

async function withTempDirs(testFn) {
  const prevAgentDir = process.env.PI_CODING_AGENT_DIR;
  const projectRoot = await mkdtemp(join(tmpdir(), "psr-paths-project-"));
  const agentDir = await mkdtemp(join(tmpdir(), "psr-paths-agent-"));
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

/** Writes `<dir>/scheduled-router.yaml` and returns the path it wrote. */
async function writeConfig(dir, yaml) {
  await mkdir(dir, { recursive: true });
  const configPath = join(dir, CONFIG_FILENAME);
  await writeFile(configPath, yaml, "utf8");
  return configPath;
}

/** `resolveConfigPath` only reads `ctx.cwd`; nothing else on the context is used. */
function mockCtx(cwd) {
  return { cwd };
}

test("projectConfigPath keeps .pi/scheduled-router.yaml under the given cwd", async () => {
  await withTempDirs(async ({ projectRoot }) => {
    const prevCwd = process.cwd();
    const otherRoot = await mkdtemp(join(tmpdir(), "psr-paths-other-"));

    try {
      const projectPath = await writeConfig(join(projectRoot, ".pi"), PROJECT_YAML);
      const otherPath = await writeConfig(join(otherRoot, ".pi"), AGENT_YAML);

      assert.equal(
        projectConfigPath(projectRoot),
        join(projectRoot, ".pi", "scheduled-router.yaml"),
        `projectConfigPath should be <cwd>/.pi/scheduled-router.yaml under ${projectRoot}, got ${projectConfigPath(projectRoot)}`,
      );
      assert.equal(
        projectConfigPath(projectRoot),
        projectPath,
        `projectConfigPath(${projectRoot}) should be the fixture path ${projectPath}, got ${projectConfigPath(projectRoot)}`,
      );
      assert.notEqual(
        projectConfigPath(projectRoot),
        projectConfigPath(otherRoot),
        `projectConfigPath should follow its cwd argument: ${projectConfigPath(projectRoot)} vs ${projectConfigPath(otherRoot)}`,
      );

      // Point the process cwd at the other project: a resolution that consulted
      // process.cwd() would return otherPath instead of projectPath.
      process.chdir(otherRoot);
      assert.equal(
        projectConfigPath(projectRoot),
        projectPath,
        `projectConfigPath(${projectRoot}) should ignore process.cwd() ${otherRoot} and stay ${projectPath}`,
      );
      assert.equal(
        resolveConfigPath(mockCtx(projectRoot)),
        projectPath,
        `resolveConfigPath should resolve cwd ${projectRoot} to ${projectPath}, not ${otherPath} from process.cwd() ${otherRoot}`,
      );
    } finally {
      process.chdir(prevCwd);
      await rm(otherRoot, { recursive: true, force: true });
    }
  });
});

test("agentConfigPath stays <agentDir>/scheduled-router.yaml for CONFIG_FILENAME", async () => {
  await withTempDirs(async ({ agentDir }) => {
    const expected = join(agentDir, "scheduled-router.yaml");

    assert.equal(
      CONFIG_FILENAME,
      "scheduled-router.yaml",
      `CONFIG_FILENAME should be "scheduled-router.yaml", got "${CONFIG_FILENAME}"`,
    );
    assert.equal(
      agentConfigPath(),
      expected,
      `agentConfigPath() should be <agentDir>/${CONFIG_FILENAME} = ${expected}, got ${agentConfigPath()}`,
    );
    assert.equal(
      basename(agentConfigPath()),
      CONFIG_FILENAME,
      `agentConfigPath() should put ${CONFIG_FILENAME} directly in the agent dir, got ${agentConfigPath()}`,
    );
  });
});

test("resolveConfigPath returns the project path when only the project config exists", async () => {
  await withTempDirs(async ({ projectRoot, agentDir }) => {
    const projectPath = await writeConfig(join(projectRoot, ".pi"), PROJECT_YAML);
    const agentPath = join(agentDir, CONFIG_FILENAME);
    const resolved = resolveConfigPath(mockCtx(projectRoot));

    assert.equal(
      existsSync(agentPath),
      false,
      `fixture should leave the agent path ${agentPath} absent`,
    );
    assert.equal(
      resolved,
      projectPath,
      `resolveConfigPath should return the project path ${projectPath}, got ${resolved} (agent path ${agentPath} does not exist)`,
    );
  });
});

test("resolveConfigPath falls back to the agent path when only the agent config exists", async () => {
  await withTempDirs(async ({ projectRoot, agentDir }) => {
    const agentPath = await writeConfig(agentDir, AGENT_YAML);
    const projectPath = projectConfigPath(projectRoot);
    const resolved = resolveConfigPath(mockCtx(projectRoot));

    assert.equal(
      existsSync(projectPath),
      false,
      `fixture should leave the project path ${projectPath} absent`,
    );
    assert.equal(
      agentConfigPath(),
      agentPath,
      `agentConfigPath() should be the fixture path ${agentPath}, got ${agentConfigPath()}`,
    );
    assert.equal(
      resolved,
      agentPath,
      `resolveConfigPath should fall back to the agent path ${agentPath} when ${projectPath} is absent, got ${resolved}`,
    );
  });
});

test("resolveConfigPath prefers the project path when both configs exist", async () => {
  await withTempDirs(async ({ projectRoot, agentDir }) => {
    const projectPath = await writeConfig(join(projectRoot, ".pi"), PROJECT_YAML);
    const agentPath = await writeConfig(agentDir, AGENT_YAML);
    const resolved = resolveConfigPath(mockCtx(projectRoot));

    assert.equal(
      resolved,
      projectPath,
      `project-local config must win: expected ${projectPath}, got ${resolved} (agent path is ${agentPath})`,
    );
    assert.notEqual(
      resolved,
      agentPath,
      `resolveConfigPath returned the agent path ${agentPath} instead of the project path ${projectPath}`,
    );
    assert.equal(
      readFileSync(resolved, "utf8"),
      PROJECT_YAML,
      `resolved path ${resolved} should hold the project fixture, not the agent fixture at ${agentPath}`,
    );
  });
});

test("resolveConfigPath returns undefined when neither config exists", async () => {
  await withTempDirs(async ({ projectRoot, agentDir }) => {
    const projectPath = projectConfigPath(projectRoot);
    const agentPath = agentConfigPath();
    const resolved = resolveConfigPath(mockCtx(projectRoot));

    assert.equal(
      existsSync(projectPath),
      false,
      `fixture should leave the project path ${projectPath} absent`,
    );
    assert.equal(
      existsSync(agentPath),
      false,
      `fixture should leave the agent path ${agentPath} absent`,
    );
    assert.equal(
      resolved,
      undefined,
      `resolveConfigPath should return undefined when neither ${projectPath} nor ${agentPath} exists, got ${JSON.stringify(resolved)}`,
    );
  });
});

test("resolveConfigPath resolves a symlinked project config to the project path", async (t) => {
  await withTempDirs(async ({ projectRoot, agentDir }) => {
    const configDir = join(projectRoot, ".pi");
    const target = join(projectRoot, "shared-scheduled-router.yaml");
    const linkPath = join(configDir, CONFIG_FILENAME);
    const agentPath = join(agentDir, CONFIG_FILENAME);

    await mkdir(configDir, { recursive: true });
    await writeFile(target, PROJECT_YAML, "utf8");

    try {
      await symlink(target, linkPath);
    } catch (error) {
      // Windows runners cannot create symlinks without Developer Mode or
      // elevation (EPERM/EINVAL), so the fixture skips there instead of failing.
      t.skip(`symlink fixture unavailable: ${error.code ?? error.message}`);
      return;
    }

    // Only the documented symlink behaviour is pinned: `existsSync` follows the
    // link, so the project path wins. Whether `resolveConfigPath` should instead
    // `lstat` and reject broken links is a separate decision, so broken-symlink
    // handling is deliberately not asserted here.
    const resolved = resolveConfigPath(mockCtx(projectRoot));

    assert.equal(
      resolved,
      linkPath,
      `resolveConfigPath should return the project symlink ${linkPath}, got ${resolved} (agent path is ${agentPath})`,
    );
    assert.equal(
      readFileSync(resolved, "utf8"),
      PROJECT_YAML,
      `resolved symlink ${resolved} should read the project fixture at ${target}`,
    );
  });
});
