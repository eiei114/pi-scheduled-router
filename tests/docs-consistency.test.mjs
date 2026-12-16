import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { load as parseYaml } from "js-yaml";
import { validateConfig } from "../lib/config.ts";

function readMaintenanceHealthCheck() {
  return readFileSync("docs/maintenance-health-check.md", "utf8");
}

function countDeclaredTests() {
  return readdirSync("tests")
    .filter((file) => file.endsWith(".test.mjs"))
    .reduce((total, file) => {
      const source = readFileSync(join("tests", file), "utf8");
      return total + [...source.matchAll(/^test\(/gm)].length;
    }, 0);
}

/**
 * Body of the README `## Development` section (up to the next `## ` heading),
 * with CRLF normalized so the extraction is line-ending agnostic.
 */
function extractDevelopmentSection(readme) {
  const normalized = readme.replace(/\r\n/g, "\n");
  const heading = "\n## Development\n";
  const start = normalized.indexOf(heading);
  assert.ok(start >= 0, "README should include a `## Development` section");
  const body = normalized.slice(start + heading.length);
  const nextHeading = body.search(/^## /m);
  return nextHeading === -1 ? body : body.slice(0, nextHeading);
}

/**
 * Set of package.json script names invoked by `npm run <name>` and `npm test`
 * commands in the given text. Inline-code backticks and trailing `#` comments
 * are ignored so only real commands are read.
 */
function npmCommandScriptNames(text) {
  const names = new Set();
  for (const match of text.matchAll(/\bnpm run ([^\s#`]+)/g)) names.add(match[1]);
  if (/\bnpm test\b/.test(text)) names.add("test");
  return names;
}

/**
 * Set of npm scripts run by CI steps that carry a
 * `if: github.event_name == 'pull_request'` guard, read from
 * `.github/workflows/ci.yml` so the README guard follows the workflow and
 * not a hard-coded list.
 */
function pullRequestOnlyCiStepNames() {
  const workflow = readFileSync(".github/workflows/ci.yml", "utf8").replace(
    /\r\n/g,
    "\n",
  );
  const names = new Set();
  for (const step of workflow.split(/\n      - /)) {
    if (!/github\.event_name == 'pull_request'/.test(step)) continue;
    for (const match of step.matchAll(/\bnpm run ([^\s#`]+)/g)) {
      names.add(match[1]);
    }
  }
  return names;
}

test("example config validates against validateConfig", () => {
  const examplePath = "docs/examples/scheduled-router.example.yaml";
  const parsed = parseYaml(readFileSync(examplePath, "utf8"));
  const validated = validateConfig(parsed);

  assert.equal(validated.version, 1);
  assert.equal(validated.timezone, "Asia/Tokyo");
  assert.equal(validated.slots.length, 3);
  assert.equal(validated.default.provider, "deepseek");
});

test("README links to configuration reference docs", () => {
  const readme = readFileSync("README.md", "utf8");

  assert.ok(
    readme.includes("docs/examples/scheduled-router.example.yaml"),
    "README should link to the annotated example config",
  );
  assert.ok(
    readme.includes("docs/configuration.md"),
    "README should link to docs/configuration.md",
  );
});

test("README Development section documents every step CI runs", () => {
  const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
  const readme = readFileSync("README.md", "utf8");
  const aggregate = "ci";

  assert.ok(
    Object.hasOwn(scripts, aggregate),
    `package.json should define the ${aggregate} aggregate script`,
  );

  const development = extractDevelopmentSection(readme);
  const ciSteps = npmCommandScriptNames(scripts[aggregate]);
  const prOnlySteps = pullRequestOnlyCiStepNames();
  const documented = npmCommandScriptNames(development);
  documented.delete(aggregate);

  assert.ok(ciSteps.size > 0, "ci script should run at least one step");
  assert.ok(
    prOnlySteps.size > 0,
    "ci.yml should run at least one pull-request-only step",
  );

  const expected = new Set([...ciSteps, ...prOnlySteps]);

  assert.deepEqual(
    [...expected].filter((step) => !documented.has(step)).sort(),
    [],
    "README Development section should document every step CI runs",
  );
  assert.deepEqual(
    [...documented].filter((step) => !expected.has(step)).sort(),
    [],
    "README Development section should not document commands CI does not run",
  );

  assert.ok(
    development.includes(`npm run ${aggregate}`),
    "README Development section should document the npm run ci aggregate",
  );
  assert.ok(
    !development.includes("matching what CI runs"),
    "README Development section should not claim npm run ci matches every CI step",
  );
  assert.match(
    development,
    /pull-request-only step/,
    "README Development section should list the pull-request-only CI step separately",
  );
  assert.ok(
    development.includes("BASE_REF=origin/main"),
    "README Development section should show how to run the PR-only gate against the PR base",
  );
});

test("documented release version matches package.json", async (t) => {
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));

  await t.test("README pin example matches package.json version", () => {
    const readme = readFileSync("README.md", "utf8");
    const pinExample = `pi install npm:pi-scheduled-router@${version}`;

    assert.ok(
      readme.includes(pinExample),
      `README should include pin example: ${pinExample}`,
    );
  });

  await t.test("ROADMAP Latest release row matches version and CHANGELOG date", () => {
    const roadmap = readFileSync("ROADMAP.md", "utf8");
    const row = roadmap.match(
      /\| Latest release \| \*\*(\d+\.\d+\.\d+)\*\* \((\d{4}-\d{2}-\d{2})\)/,
    );

    assert.ok(row, "ROADMAP should have a parseable Latest release row");
    assert.equal(
      row[1],
      version,
      "ROADMAP Latest release version should match package.json version",
    );

    const changelog = readFileSync("CHANGELOG.md", "utf8");
    const escapedVersion = version.replaceAll(".", "\\.");
    const heading = changelog.match(
      new RegExp(`^## \\[${escapedVersion}\\] - (\\d{4}-\\d{2}-\\d{2})`, "m"),
    );

    assert.ok(
      heading,
      `CHANGELOG should have a "## [${version}] - <date>" heading`,
    );
    assert.equal(
      row[2],
      heading[1],
      "ROADMAP Latest release date should match the CHANGELOG heading date",
    );
  });
});

test("documented test totals match declared test count", async (t) => {
  const actualTotal = countDeclaredTests();

  await t.test("maintenance health check documents current test total", () => {
    const doc = readMaintenanceHealthCheck();
    const documentedTotal = Number(
      doc.match(/\| \*\*Total\*\* \| \*\*(\d+)\*\* \|/)?.[1],
    );

    assert.equal(
      documentedTotal,
      actualTotal,
      "maintenance-health-check.md Total row should match npm test count",
    );
  });

  await t.test("maintenance health check per-file rows sum to the documented total", () => {
    const doc = readMaintenanceHealthCheck();
    const rows = [...doc.matchAll(/^\| `(tests\/[^`]+\.test\.mjs)` \| (\d+) \|/gm)];
    const rowSum = rows.reduce((total, row) => total + Number(row[2]), 0);
    const documentedTotal = Number(
      doc.match(/\| \*\*Total\*\* \| \*\*(\d+)\*\* \|/)?.[1],
    );

    assert.ok(
      rows.length > 0,
      "maintenance-health-check.md Test inventory should list per-file rows",
    );
    assert.equal(
      rowSum,
      documentedTotal,
      "maintenance-health-check.md per-file rows should sum to the Total row",
    );
    assert.equal(
      rowSum,
      actualTotal,
      "maintenance-health-check.md per-file rows should sum to npm test count",
    );
  });

  await t.test("ROADMAP CI row documents current test total", () => {
    const roadmap = readFileSync("ROADMAP.md", "utf8");
    const ciTotal = Number(
      roadmap.match(/\| CI \| typecheck \+ \*\*(\d+)\*\* node:test tests/)?.[1],
    );

    assert.equal(
      ciTotal,
      actualTotal,
      "ROADMAP CI row test total should match npm test count",
    );
  });

  await t.test("ROADMAP Tests bullet documents current test total", () => {
    const roadmap = readFileSync("ROADMAP.md", "utf8");
    const bulletTotal = Number(
      roadmap.match(/\*\*Tests\*\* — (\d+) tests/)?.[1],
    );

    assert.equal(
      bulletTotal,
      actualTotal,
      "ROADMAP Areas needing improvement Tests bullet should match npm test count",
    );
  });
});

test("maintenance health check documents workflow action pins", () => {
  const doc = readMaintenanceHealthCheck();
  const ci = readFileSync(".github/workflows/ci.yml", "utf8");
  const checkout = ci.match(/actions\/checkout@v\d+/)?.[0];
  const setupNode = ci.match(/actions\/setup-node@v\d+/)?.[0];

  assert.ok(checkout, "ci.yml should pin actions/checkout");
  assert.ok(setupNode, "ci.yml should pin actions/setup-node");
  assert.ok(
    doc.includes(checkout),
    `maintenance-health-check.md should mention ${checkout}`,
  );
  assert.ok(
    doc.includes(setupNode),
    `maintenance-health-check.md should mention ${setupNode}`,
  );
});
