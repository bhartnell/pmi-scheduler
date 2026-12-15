import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Wording guard: in the sub-nav row, a section's own tab (its `short` name)
// and its chips must all have different labels. Reads the source text so the
// test needs no path alias or icon imports.
const src = readFileSync(new URL('../components/home/sections.ts', import.meta.url), 'utf8');
const blocks = src.split(/\n  \{\n    key: /).slice(1);

test('no section has two tabs with the same label', () => {
  assert.ok(blocks.length >= 9, 'expected to find the home sections');
  for (const b of blocks) {
    const key = b.match(/^'([^']+)'/)?.[1];
    const short = b.match(/short: '([^']+)'/)?.[1];
    const chips = [...b.matchAll(/\{ label: '([^']+)', href: '([^']+)' \}/g)];
    const sectionHref = b.match(/\n    href: '([^']+)'/)?.[1];
    // The sub-nav adds the section tab only when no chip already links to its href.
    const tabs = chips.some((c) => c[2] === sectionHref)
      ? chips.map((c) => c[1])
      : [short, ...chips.map((c) => c[1])];
    const lower = tabs.map((t) => String(t).toLowerCase());
    assert.equal(new Set(lower).size, lower.length, `section ${key} has duplicate tab labels: ${tabs.join(', ')}`);
  }
});
