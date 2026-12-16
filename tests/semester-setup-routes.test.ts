import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// Every api('<url>', '<METHOD>') call on the Set up a semester screen must hit a route
// file that exports that method. (The 2026-12-15 405: the page sent PUT to a route with PATCH.)
// The one-term logic now lives in lib/semester-setup-runner.ts (shared with the year grid), so scan it too.
const page = ['app/admin/semester-setup/page.tsx', 'lib/semester-setup-runner.ts', 'components/scheduling/YearGridPanel.tsx']
  .map(f => readFileSync(f, 'utf8'))
  .join('\n');
const calls = [...page.matchAll(/[aA]pi\(\s*[`']([^`']+)[`']\s*,\s*'(GET|POST|PUT|PATCH|DELETE)'/g)].map(m => ({
  url: m[1].split('?')[0].replace(/\$\{[^}]*\}/g, '[id]'),
  method: m[2],
}));

test('the page makes calls to check', () => assert.ok(calls.length >= 15));

for (const { url, method } of calls) {
  test(`${method} ${url} is exported by its route`, () => {
    if (!url.startsWith('/api/')) return;
    let file = `app${url}/route.ts`;
    if (!existsSync(file)) file = `app${url.replace(/\/[^/]+$/, '/[key]')}/route.ts`; // system-settings/[key]
    assert.ok(existsSync(file), `no route file for ${url}`);
    const src = readFileSync(file, 'utf8');
    assert.match(src, new RegExp(`export\\s+(async\\s+)?function\\s+${method}\\b`), `${file} does not export ${method}`);
  });
}

test('generate route: refuse_if_existing cannot be skipped (no schedule id or clear_existing -> 400)', () => {
  const src = readFileSync('app/api/scheduling/planner/generate/route.ts', 'utf8');
  assert.match(src, /refuse_if_existing && !dry_run && \(clear_existing \|\| !program_schedule_id\)/);
  assert.match(src, /program_schedule_required/);
  assert.match(src, /class_days_exist/);
});

test('the year grid reads the read-only year route and exports GET', () => {
  const grid = readFileSync('components/scheduling/YearGridPanel.tsx', 'utf8');
  assert.match(grid, /fetch\('\/api\/scheduling\/planner\/semester-year'\)/);
  assert.match(readFileSync('app/api/scheduling/planner/semester-year/route.ts', 'utf8'), /export\s+(async\s+)?function\s+GET\b/);
});

test('one create path: page and year grid both call createRowSteps and neither carries its own generate/labs calls', () => {
  const grid = readFileSync('components/scheduling/YearGridPanel.tsx', 'utf8');
  const pageOnly = readFileSync('app/admin/semester-setup/page.tsx', 'utf8');
  for (const src of [grid, pageOnly]) {
    assert.match(src, /createRowSteps\(/);
    assert.doesNotMatch(src, /[aA]pi\(\s*['`]\/api\/scheduling\/planner\/generate/);
    assert.doesNotMatch(src, /[aA]pi\(\s*['`]\/api\/scheduling\/planner\/semester-labs/);
  }
  const runner = readFileSync('lib/semester-setup-runner.ts', 'utf8');
  assert.match(runner, /refuse_if_existing: true/);
  assert.doesNotMatch(runner, /clear_existing\s*:/);
});

test('no browser dialogs on the set-up screens', () => {
  for (const f of ['components/scheduling/YearGridPanel.tsx', 'app/admin/semester-setup/page.tsx']) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), /window\.(confirm|alert)\(|\balert\(/);
  }
});
