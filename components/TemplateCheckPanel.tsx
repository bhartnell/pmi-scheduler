'use client';

/**
 * "Check template against last time" for one program + semester, on
 * /admin/semester-setup, before Create.
 *
 * Left: what the course template says. Right: what the most recent group that
 * ran this semester REALLY had (regular weekly pattern only). Only differences
 * are shown unless "Show all lines" is ticked. One-off days are listed apart
 * and are never offered as template changes.
 *
 * Writes: one template row per press, through the existing templates route
 * (PUT /api/scheduling/planner/templates/[id], or POST for a line the template
 * lacks). Nothing is bulk, nothing is automatic, nothing is deleted.
 */

import { useCallback, useState } from 'react';
import type { CheckResult, CheckLine } from '@/lib/template-check';

interface Candidate {
  cohort_id: string;
  semester_id: string;
  label: string;
  last_date: string | null;
  matched_courses: number;
  total_courses: number;
  difference_count: number;
}
interface Payload {
  template_count: number;
  candidates: Candidate[];
  chosen: { cohort_id: string; semester_id: string; label: string; last_date: string | null } | null;
  result: CheckResult | null;
}
interface Applied { key: string; before: string; after: string }

const btn = 'min-h-[44px] px-4 rounded-md border text-sm font-medium';

const span = (s: { start: string; end: string } | null) => (s ? `${s.start} to ${s.end}` : 'none');

export default function TemplateCheckPanel({
  programType, semesterNumber, cohortId, groupLabel, onTemplatesChanged,
}: {
  programType: string;
  semesterNumber: number;
  cohortId: string | null;
  groupLabel: string;
  onTemplatesChanged?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<Payload | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [kept, setKept] = useState<Set<string>>(new Set());
  const [applied, setApplied] = useState<Applied[]>([]);
  const [saving, setSaving] = useState<string | null>(null);

  const fetchCheck = useCallback(async (compare?: string) => {
    setBusy(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ program_type: programType, semester_number: String(semesterNumber) });
      if (cohortId) qs.set('exclude_cohort_id', cohortId);
      if (compare) {
        const [cid, sid] = compare.split('|');
        qs.set('compare_cohort_id', cid);
        if (sid) qs.set('compare_semester_id', sid);
      }
      const res = await fetch(`/api/scheduling/planner/template-check?${qs.toString()}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not run the check');
      setData(body as Payload);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not run the check');
    } finally {
      setBusy(false);
    }
  }, [programType, semesterNumber, cohortId]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !data) void fetchCheck();
  };

  const apply = async (line: CheckLine) => {
    if (!line.update) return;
    setSaving(line.key);
    setError(null);
    try {
      let res: Response;
      if (line.update.mode === 'patch') {
        res = await fetch(`/api/scheduling/planner/templates/${line.update.templateId}`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(line.update.patch),
        });
      } else {
        res = await fetch('/api/scheduling/planner/templates', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(line.update.row),
        });
      }
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'The template was not changed');
      const before = line.template ? `${line.template.start} to ${line.template.end}${line.template.blockType ? `, ${line.template.blockType}` : ''}` : 'no line';
      const after = line.ran ? `${line.ran.start} to ${line.ran.end}${line.ran.blockType ? `, ${line.ran.blockType}` : ''}` : '';
      setApplied(a => [...a, { key: line.key, before: `${line.course} ${line.dayLabel}: ${before}`, after }]);
      onTemplatesChanged?.();
      await fetchCheck(data?.chosen ? `${data.chosen.cohort_id}|${data.chosen.semester_id}` : undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The template was not changed');
    } finally {
      setSaving(null);
    }
  };

  const r = data?.result ?? null;
  const diffs = (r?.lines ?? []).filter(l => l.status !== 'same' && !kept.has(l.key));
  const shown = showAll ? (r?.lines ?? []) : diffs;

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <strong className="text-sm text-gray-900 dark:text-gray-100">{groupLabel}, semester {semesterNumber}</strong>
        <button type="button" onClick={toggle}
          className={`${btn} border-blue-600 text-blue-700 dark:text-blue-300`} aria-expanded={open}>
          {open ? 'Hide template check' : 'Check template against last time'}
        </button>
      </div>

      {open && (
        <div className="mt-3 space-y-3">
          {busy && <p className="text-sm text-gray-500 dark:text-gray-400">Checking...</p>}
          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}

          {data && data.template_count === 0 && (
            <p className="text-sm text-gray-700 dark:text-gray-300">There is no course template for this program and semester yet, so there is nothing to compare.</p>
          )}
          {data && data.template_count > 0 && !data.chosen && !busy && (
            <p className="text-sm text-gray-700 dark:text-gray-300">No earlier group has class days for this semester, so there is nothing to compare with. Could not tell.</p>
          )}

          {data?.chosen && r && (
            <>
              <div className="flex flex-wrap items-center gap-3 text-sm text-gray-700 dark:text-gray-300">
                <span>Compared with <strong>{data.chosen.label}</strong>{data.chosen.last_date ? `, last class day ${data.chosen.last_date}` : ''}.</span>
                {data.candidates.length > 1 && (
                  <label className="inline-flex items-center gap-2">Compare with
                    <select className="min-h-[44px] rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2"
                      value={`${data.chosen.cohort_id}|${data.chosen.semester_id}`} onChange={e => { setKept(new Set()); void fetchCheck(e.target.value); }}>
                      {data.candidates.map(c => (
                        <option key={`${c.cohort_id}|${c.semester_id}`} value={`${c.cohort_id}|${c.semester_id}`}>{c.label} ({c.difference_count} differ)</option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="inline-flex items-center gap-2 min-h-[44px]">
                  <input type="checkbox" className="w-5 h-5" checked={showAll} onChange={e => setShowAll(e.target.checked)} /> Show all lines
                </label>
              </div>

              {applied.length > 0 && (
                <div className="rounded-md bg-green-50 dark:bg-green-900/20 p-2 text-sm text-green-800 dark:text-green-200" role="status">
                  <p className="font-medium">Template changed ({applied.length}):</p>
                  {applied.map(a => (<p key={a.key + a.after}>Before: {a.before}. After: {a.after}.</p>))}
                </div>
              )}

              {diffs.length === 0 && !showAll && (
                <p className="text-sm text-gray-700 dark:text-gray-300">Nothing differs. The template matches what {data.chosen.label} really ran.</p>
              )}

              {shown.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-gray-600 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
                        <th className="py-2 pr-3">Course and day</th>
                        <th className="py-2 pr-3">Template says</th>
                        <th className="py-2 pr-3">Last time it ran</th>
                        <th className="py-2 pr-3">What differs</th>
                        <th className="py-2">Your choice</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map(l => (
                        <tr key={l.key} className="border-b border-gray-100 dark:border-gray-700 align-top">
                          <td className="py-3 pr-3 whitespace-nowrap"><strong>{l.course}</strong><br /><span className="text-xs text-gray-500 dark:text-gray-400">{l.dayLabel}</span></td>
                          <td className="py-3 pr-3">{l.template ? <>{span(l.template)}<br /><span className="text-xs text-gray-500 dark:text-gray-400">{l.template.blockType ?? ''}{l.template.instructors.length ? `, ${l.template.instructors.join(', ')}` : ''}</span></> : 'No line'}</td>
                          <td className="py-3 pr-3">{l.ran ? <>{span(l.ran)}<br /><span className="text-xs text-gray-500 dark:text-gray-400">{l.ran.weekday}, {l.ran.dates} days{l.ran.blockType ? `, ${l.ran.blockType}` : ''}{l.ran.instructors.length ? `, ${l.ran.instructors.join(', ')}` : ''}</span></> : 'No class days'}</td>
                          <td className="py-3 pr-3 max-w-md">{l.status === 'same' ? 'Same.' : l.words}{l.status === 'could_not_tell' && ' Nothing was guessed.'}</td>
                          <td className="py-3">
                            {l.status === 'differs' && !kept.has(l.key) && (
                              <div className="flex flex-wrap gap-2">
                                {l.update && (
                                  <button type="button" disabled={saving !== null} onClick={() => apply(l)}
                                    className={`${btn} bg-green-600 text-white border-green-600 disabled:opacity-50`}>
                                    {saving === l.key ? 'Saving...' : 'Update the template to match'}
                                  </button>
                                )}
                                <button type="button" disabled={saving !== null} onClick={() => setKept(k => new Set(k).add(l.key))}
                                  className={`${btn} border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200 disabled:opacity-50`}>
                                  Keep the template
                                </button>
                                {!l.update && l.kind === 'not_run' && (
                                  <span className="text-xs text-gray-500 dark:text-gray-400 basis-full">To remove a course line, use the Templates page.</span>
                                )}
                              </div>
                            )}
                            {kept.has(l.key) && <span className="text-xs text-gray-500 dark:text-gray-400">Kept as it is.</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {r.oneOffs.length > 0 && (
                <details className="text-sm text-gray-700 dark:text-gray-300">
                  <summary className="cursor-pointer min-h-[44px] inline-flex items-center">One-off days last time ({r.oneOffs.length}): not template changes</summary>
                  <ul className="mt-1 space-y-0.5">
                    {r.oneOffs.map(o => (<li key={o.date + o.start + o.label}>{o.date}: {o.label}, {o.start} to {o.end}</li>))}
                  </ul>
                </details>
              )}
              {r.cancelledCount > 0 && (
                <p className="text-xs text-gray-500 dark:text-gray-400">{r.cancelledCount} cancelled class day(s) last time were ignored.</p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
