#!/usr/bin/env node
/**
 * Publish guard: fail when a CI workflow reintroduces a long-lived npm token.
 *
 * The package publishes with npm Trusted Publishing over GitHub Actions OIDC,
 * so any NPM_TOKEN / NODE_AUTH_TOKEN / secrets.NPM_TOKEN reference is a
 * release-breaking change that nothing else catches at PR time. This guard
 * runs as part of `npm run ci` and names the offending file and line. GitHub
 * secret names are case-insensitive, so the match is too: `secrets.npm_token`
 * resolves to the same secret as `secrets.NPM_TOKEN` and must fail as well.
 *
 * Usage:
 *   node scripts/check-no-npm-token.mjs
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const workflowDir = fileURLToPath(
  new URL("../.github/workflows/", import.meta.url),
);
const forbidden = /NPM_TOKEN|NODE_AUTH_TOKEN|secrets\.NPM_TOKEN/iu;

const violations = [];
for (const entry of readdirSync(workflowDir).sort()) {
  if (!entry.endsWith(".yml") && !entry.endsWith(".yaml")) continue;
  const lines = readFileSync(join(workflowDir, entry), "utf8").split(/\r?\n/u);
  lines.forEach((line, index) => {
    if (forbidden.test(line)) {
      violations.push(`${entry}:${index + 1}: ${line.trim()}`);
    }
  });
}

if (violations.length > 0) {
  console.error(
    "publish guard failed: forbidden npm token reference(s) in workflows:",
  );
  for (const violation of violations) {
    console.error(`  ${violation}`);
  }
  console.error(
    "This package publishes with npm Trusted Publishing (OIDC); remove the token reference.",
  );
  process.exit(1);
}

console.log("publish guard passed: no long-lived npm token references");
process.exit(0);
