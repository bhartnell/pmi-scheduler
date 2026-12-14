'use client';

/**
 * Yearly school holidays for /admin/semester-setup (BUILD D).
 * Holidays are RULES (fixed date, nth weekday, last weekday) so they work
 * themselves out every year. Every holiday that falls inside the dates on the
 * screen already counts as a no-class day; nothing to press. A holiday costs
 * its class day only; the end date does not move.
 * Per-year changes (switch off / move) never change the rule. Remove = archive.
 */
import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useToast } from '@/components/Toast';
import { WEEKDAY_NAMES } from '@/lib/semester-setup-plan';
import type { HolidayRule, HolidayAdjustment, ResolvedHoliday } from '@/lib/holidays';

type Rule = HolidayRule & { id: string };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ORD = ['1st', '2nd', '3rd', '4th', '5th'];
const input = 'min-h-[44px] rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 text-sm text-gray-900 dark:text-gray-100';
const btn = 'min-h-[44px] px-3 rounded-md border border-gray-300 dark:border-gray-600 text-sm disabled:opacity-50';

async function call(method: string, qs: string, body?: unknown) {
  const res = await fetch(`/api/scheduling/planner/holidays${qs}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export function describeRule(r: HolidayRule): string {
  const m = MONTHS[(r.month ?? 1) - 1] ?? '';
  const tail = r.include_next_day ? ' and the day after' : '';
  if (r.rule_type === 'fixed') return `${m} ${r.day}${tail}`;
  const wd = WEEKDAY_NAMES[r.weekday ?? 0];
  if (r.rule_type === 'last_weekday') return `last ${wd} of ${m}${tail}`;
  return `${ORD[(r.nth ?? 1) - 1]} ${wd} of ${m}${tail}`;
}

function fmtDate(d: string): string {
  const [y, m, day] = d.split('-').map(Number);
  return `${WEEKDAY_NAMES[new Date(Date.UTC(y, m - 1, day)).getUTCDay()]} ${m}/${day}/${y}`;
}

export default function HolidayRulesPanel({
  ready, loadFailed, rules, adjustments, holidays, onChanged,
}: {
  ready: boolean;
  loadFailed: boolean;
  rules: Rule[];
  adjustments: Array<HolidayAdjustment & { id?: string }>;
  /** Holidays inside the dates now on the screen (switched-off ones included). */
  holidays: ResolvedHoliday[];
  onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [moveKey, setMoveKey] = useState<string | null>(null);
  const [moveTo, setMoveTo] = useState('');
  const blank = { label: '', rule_type: 'fixed', month: 1, day: 1, weekday: 1, nth: 1, include_next_day: false };
  const [form, setForm] = useState(blank);
  const [editId, setEditId] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the holiday change');
    } finally {
      setBusy(false);
    }
  };

  const adjFor = (h: ResolvedHoliday) =>
    adjustments.find(a => a.rule_id === h.rule_id && a.year === h.year && (a.part ?? 'day') === h.part);

  const rulePayload = () => ({ kind: 'rule', ...form, month: Number(form.month), day: Number(form.day), weekday: Number(form.weekday), nth: Number(form.nth) });
  const canSave = form.label.trim() !== '' && !busy;

  if (!ready) {
    return (
      <p className="text-sm text-amber-700 dark:text-amber-300">
        Yearly holidays cannot be used yet: the one-time setup for them has not been applied. Everything else on this page works.
      </p>
    );
  }

  return (
    <div>
      {loadFailed && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300 mb-2">Could not load the holiday list. Preview and Create are off until it loads.</p>
      )}
      <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Holidays in these dates</h3>
      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 mb-2">
        Counted as no class automatically. A holiday takes away that one class day; it does not push the end date. Anything it takes is listed in the preview so you can place it by hand.
      </p>
      <ul className="space-y-2 mb-3">
        {holidays.length === 0 && <li className="text-sm text-gray-500 dark:text-gray-400">No holidays fall inside these dates.</li>}
        {holidays.map(h => {
          const key = `${h.rule_id}|${h.year}|${h.part}`;
          const adj = adjFor(h);
          return (
            <li key={key} className="flex flex-wrap items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
              <span className={`inline-block rounded px-2 py-1 ${h.off ? 'bg-gray-50 dark:bg-gray-900 line-through text-gray-500' : 'bg-gray-100 dark:bg-gray-700'}`}>
                <strong>{h.label}</strong>: {fmtDate(h.date)}
              </span>
              {h.off && <span className="text-xs text-gray-600 dark:text-gray-400">switched off for {h.year}</span>}
              {h.moved && <span className="text-xs text-gray-600 dark:text-gray-400">moved from {fmtDate(h.rule_date)}</span>}
              {h.needsMove && (
                <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden /> Falls on a weekend. Move it to the day taken off, or switch it off.
                </span>
              )}
              {moveKey === key ? (
                <>
                  <input type="date" className={input} value={moveTo} onChange={e => setMoveTo(e.target.value)} aria-label={`Move ${h.label} to`} />
                  <button type="button" disabled={busy || !moveTo} className="min-h-[44px] px-3 rounded-md bg-blue-600 text-white text-sm disabled:opacity-50"
                    onClick={() => run(async () => { await call('POST', '', { kind: 'adjustment', rule_id: h.rule_id, year: h.year, part: h.part, action: 'move', moved_to: moveTo }); setMoveKey(null); setMoveTo(''); })}>Save move</button>
                  <button type="button" className={btn} onClick={() => setMoveKey(null)}>Cancel</button>
                </>
              ) : (
                <>
                  {!h.off && <button type="button" disabled={busy} className={btn} onClick={() => { setMoveKey(key); setMoveTo(h.date); }}>Move for {h.year}</button>}
                  {!h.off && (
                    <button type="button" disabled={busy} className={btn}
                      onClick={() => run(() => call('POST', '', { kind: 'adjustment', rule_id: h.rule_id, year: h.year, part: h.part, action: 'off' }))}>Switch off for {h.year}</button>
                  )}
                  {adj?.id && (
                    <button type="button" disabled={busy} className={btn}
                      onClick={() => run(() => call('DELETE', `?kind=adjustment&id=${adj.id}`))}>Back to the rule</button>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>

      <button type="button" className={btn} aria-expanded={showRules} onClick={() => setShowRules(s => !s)}>
        {showRules ? 'Hide the yearly holiday list' : `Edit the yearly holiday list (${rules.length})`}
      </button>

      {showRules && (
        <div className="mt-3">
          <ul className="space-y-2 mb-3">
            {rules.length === 0 && <li className="text-sm text-gray-500 dark:text-gray-400">No holidays in the list yet.</li>}
            {rules.map(r => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
                <span className="inline-block rounded bg-gray-100 dark:bg-gray-700 px-2 py-1"><strong>{r.label}</strong>: {describeRule(r)}</span>
                <button type="button" disabled={busy} className={btn}
                  onClick={() => { setEditId(r.id); setForm({ label: r.label, rule_type: r.rule_type, month: r.month, day: r.day ?? 1, weekday: r.weekday ?? 1, nth: r.nth ?? 1, include_next_day: !!r.include_next_day }); }}>Edit</button>
                <button type="button" disabled={busy} className={btn}
                  onClick={() => run(() => call('PUT', '', { id: r.id, is_active: false }))}>Switch off</button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs text-gray-600 dark:text-gray-400">Name
              <input type="text" className={`${input} block mt-1 w-56`} value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} placeholder="Labor Day" />
            </label>
            <label className="text-xs text-gray-600 dark:text-gray-400">Works out as
              <select className={`${input} block mt-1`} value={form.rule_type} onChange={e => setForm({ ...form, rule_type: e.target.value })}>
                <option value="fixed">The same date every year</option>
                <option value="nth_weekday">The 1st to 5th weekday of a month</option>
                <option value="last_weekday">The last weekday of a month</option>
              </select>
            </label>
            {form.rule_type === 'nth_weekday' && (
              <label className="text-xs text-gray-600 dark:text-gray-400">Which
                <select className={`${input} block mt-1`} value={form.nth} onChange={e => setForm({ ...form, nth: Number(e.target.value) })}>
                  {ORD.map((o, i) => <option key={o} value={i + 1}>{o}</option>)}
                </select>
              </label>
            )}
            {form.rule_type !== 'fixed' && (
              <label className="text-xs text-gray-600 dark:text-gray-400">Weekday
                <select className={`${input} block mt-1`} value={form.weekday} onChange={e => setForm({ ...form, weekday: Number(e.target.value) })}>
                  {WEEKDAY_NAMES.map((w, i) => <option key={w} value={i}>{w}</option>)}
                </select>
              </label>
            )}
            <label className="text-xs text-gray-600 dark:text-gray-400">Month
              <select className={`${input} block mt-1`} value={form.month} onChange={e => setForm({ ...form, month: Number(e.target.value) })}>
                {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
            </label>
            {form.rule_type === 'fixed' && (
              <label className="text-xs text-gray-600 dark:text-gray-400">Day
                <input type="number" min={1} max={31} className={`${input} block mt-1 w-20`} value={form.day} onChange={e => setForm({ ...form, day: Number(e.target.value) })} />
              </label>
            )}
            <label className="inline-flex items-center gap-2 min-h-[44px] text-sm text-gray-800 dark:text-gray-200">
              <input type="checkbox" checked={form.include_next_day} onChange={e => setForm({ ...form, include_next_day: e.target.checked })} /> and the day after
            </label>
            <button type="button" disabled={!canSave} className="min-h-[44px] px-4 rounded-md bg-blue-600 text-white text-sm font-medium disabled:opacity-50"
              onClick={() => run(async () => {
                if (editId) await call('PUT', '', { id: editId, ...rulePayload() });
                else await call('POST', '', rulePayload());
                setForm(blank); setEditId(null);
              })}>
              {editId ? 'Save holiday' : 'Add holiday'}
            </button>
            {editId && <button type="button" className={btn} onClick={() => { setEditId(null); setForm(blank); }}>Cancel edit</button>}
          </div>
        </div>
      )}
    </div>
  );
}
