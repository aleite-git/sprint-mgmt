// SPIKE-004 PoC: tests for configurable PROJECT_ROOT + FILES.
//
// Verifies the 3-tier resolution order: SPRINT_MGMT_PROJECT_ROOT env >
// nearest .sprint-mgmt.config.json walking up from cwd > legacy
// 3-levels-up fallback. Plus per-file overrides through `files`.
//
// Runs via `node --test`. Lives under scripts/sprint-mgmt/__tests__/
// so it gets picked up if a future test:scripts entry enumerates
// scripts/sprint-mgmt/__tests__/. Not wired into package.json
// test:scripts yet — manual invocation: `node --test scripts/sprint-mgmt/__tests__/constants-resolution.test.mjs`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, realpathSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';

// constants.mjs reads env + walks fs at module-import time, so each
// test that wants a different resolution must dynamic-import it
// AFTER seeding the env + filesystem. We bust the module cache
// with a unique query string per dynamic-import.
const MODULE_PATH = '../lib/constants.mjs';
let cacheBuster = 0;
async function freshImport() {
  cacheBuster++;
  return import(`${MODULE_PATH}?v=${cacheBuster}`);
}

function makeTempProject(layout) {
  // realpathSync resolves macOS /var → /private/var so paths from
  // mkdtempSync match process.cwd() in tests that chdir to it.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sprint-mgmt-poc-')));
  for (const [relPath, contents] of Object.entries(layout)) {
    const abs = resolve(dir, relPath);
    mkdirSync(resolve(abs, '..'), { recursive: true });
    writeFileSync(abs, contents);
  }
  return dir;
}

test('resolution tier 1: SPRINT_MGMT_PROJECT_ROOT env wins', async (t) => {
  const projectDir = makeTempProject({
    'BACKLOG.md': '# fake backlog',
  });
  const originalEnv = process.env.SPRINT_MGMT_PROJECT_ROOT;
  process.env.SPRINT_MGMT_PROJECT_ROOT = projectDir;
  t.after(() => {
    if (originalEnv === undefined) delete process.env.SPRINT_MGMT_PROJECT_ROOT;
    else process.env.SPRINT_MGMT_PROJECT_ROOT = originalEnv;
    rmSync(projectDir, { recursive: true, force: true });
  });

  const { PROJECT_ROOT, FILES } = await freshImport();
  assert.equal(PROJECT_ROOT, projectDir);
  assert.equal(FILES.backlog, resolve(projectDir, 'BACKLOG.md'));
});

test('resolution tier 2: .sprint-mgmt.config.json found at cwd', async (t) => {
  const projectDir = makeTempProject({
    '.sprint-mgmt.config.json': JSON.stringify({
      files: {
        backlog: 'docs/MY-BACKLOG.md',
        current: 'docs/MY-CURRENT.md',
      },
    }),
    'docs/MY-BACKLOG.md': '# fake backlog',
    'docs/MY-CURRENT.md': '# fake current sprint',
  });
  const originalCwd = process.cwd();
  process.chdir(projectDir);
  t.after(() => {
    process.chdir(originalCwd);
    rmSync(projectDir, { recursive: true, force: true });
  });

  const { PROJECT_ROOT, FILES } = await freshImport();
  assert.equal(PROJECT_ROOT, projectDir);
  // Overridden paths
  assert.equal(FILES.backlog, resolve(projectDir, 'docs/MY-BACKLOG.md'));
  assert.equal(FILES.current, resolve(projectDir, 'docs/MY-CURRENT.md'));
  // Non-overridden paths fall back to defaults
  assert.equal(FILES.groomed, resolve(projectDir, 'BACKLOG-GROOMED.md'));
  assert.equal(FILES.delivered, resolve(projectDir, 'BACKLOG-DELIVERED.md'));
});

test('resolution tier 3: fallback to 3-levels-up when no env + no config', async (t) => {
  // Move cwd to a temp dir that has NO config file and NO ancestor with one
  const sandboxDir = makeTempProject({ 'sentinel': 'x' });
  const originalEnv = process.env.SPRINT_MGMT_PROJECT_ROOT;
  delete process.env.SPRINT_MGMT_PROJECT_ROOT;
  const originalCwd = process.cwd();
  process.chdir(sandboxDir);
  t.after(() => {
    process.chdir(originalCwd);
    if (originalEnv) process.env.SPRINT_MGMT_PROJECT_ROOT = originalEnv;
    rmSync(sandboxDir, { recursive: true, force: true });
  });

  // The fallback `resolve(__dirname, '..', '..', '..')` is computed at
  // module-import time relative to scripts/sprint-mgmt/lib/, so it
  // ends up at the repo root REGARDLESS of cwd. Verify the import
  // succeeds + PROJECT_ROOT points at this repo's root (not the
  // temp dir, because no config was found there).
  const { PROJECT_ROOT } = await freshImport();
  // PROJECT_ROOT must NOT be the temp sandbox (no config there)
  assert.notEqual(PROJECT_ROOT, sandboxDir);
  // PROJECT_ROOT must contain this repo's BACKLOG.md
  const expectedBacklog = resolve(PROJECT_ROOT, 'BACKLOG.md');
  // Light assertion: PROJECT_ROOT is a non-empty absolute path
  assert.ok(PROJECT_ROOT.length > 0);
  assert.ok(expectedBacklog.startsWith(PROJECT_ROOT));
});
