import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { canManageProgramRosters } from '../lib/permissions.ts';

test('instructor and above can manage program rosters; others and unknown cannot', () => {
  for (const r of ['superadmin', 'admin', 'lead_instructor', 'instructor']) {
    assert.equal(canManageProgramRosters(r), true, r);
  }
  for (const r of ['volunteer_instructor', 'program_director', 'agency_observer', 'student', 'guest', 'pending', undefined, null, '']) {
    assert.equal(canManageProgramRosters(r as string | undefined), false, String(r));
  }
});

// The NextAuth session carries no role (lib/auth.ts session callback). Client code that
// reads it off session.user is always undefined; use hooks/useCurrentUser instead.
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (n === 'node_modules' || n === 'api' || n.startsWith('.')) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.tsx')) out.push(p);
  }
  return out;
}

test('no client page reads .role off session.user', () => {
  const bad = [...walk('app'), ...walk('components')].filter((f) =>
    /session\??\.user\)?\s*(as [^)]*\))?\??\.role|session\?\.user as[^)]*\)\??\.role|user as \{ role/.test(readFileSync(f, 'utf8')),
  );
  assert.deepEqual(bad, []);
});
