'use client';

/**
 * "Change this semester" (One term tab of /admin/semester-setup, admin only).
 * Pick ONE group and ONE term that has not started, pick the new class days and the first/last day, look at BEFORE and
 * AFTER, press once to confirm. Everything is worked out and written by one database function
 * (change_semester_dates) through /api/scheduling/planner/semester-change: all or nothing, rows are MOVED in place,
 * nothing is deleted, and the preview is the same call as the write with a dry flag.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { daysLabel, dayName, fridayOfWeek, suggestedFirstDay, summarize, type ChangeAnswer } from '@/lib/semester-change-plan';
import { dateWithDayWords } from '@/lib/semester-year-cell';
import { longDate } from '@/lib/semester-year-plan';
import PlausibleDateInput from './PlausibleDateInput';

interface Group { cohort_id: string; label: string }
interface Term {
  semester_id: string; term_name: string; stage_number: number; start_date: string; end_date: string;
  schedule_id: string | null; class_days: number[]; has_class_days: boolean; block_count: number;
  first_class_day: string | null; last_class_day: string | null; lab_day_count: number; published_count: number; cancelled_count: number; started: boolean;
}
interface Suggest {
  first_day_ok: boolean; suggested_first_day: string | null; suggested_last_day: string | null;
  week_line: { text: string | null; ok: boolean; no_class_weeks: string | null; holidays: string | null } | null;
  plan_last_class_day: string | null;
}
type Answer = ChangeAnswer & Suggest & { stage_number: number; old_class_days: { week1: number[]; later: number[] }; new_class_days: number[]; saved: boolean; error?: string };

const WEEKDAYS: Array<[number, string]> = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri']];
const input = 'min-h-[44px] rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 text-sm text-gray-900 dark:text-gray-100';
const card = 'rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5';
const btn = 'min-h-[44px] px-4 rounded-md text-sm font-medium disabled:opacity-50';
const API = '/api/scheduling/planner/semester-change';

const ACTION_WORDS: Record<string, string> = {
  move: 'moves', move_cancel: 'moves, not held (no class that day)', move_restore: 'moves, held note removed', archive: 'archived (no class that day)',
};

export default function ChangeSemesterPanel() {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [cohortId, setCohortId] = useState('');
  const [terms, setTerms] = useState<Term[]>([]);
  const [semesterId, setSemesterId] = useState('');
  const [days1, setDays1] = useState<number[]>([]);
  const [laterSame, setLaterSame] = useState(true);
  const [daysLater, setDaysLater] = useState<number[]>([]);
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [doneTerm, setDoneTerm] = useState<Term | null>(null);
  const [hint, setHint] = useState<Suggest | null>(null);

  const term = useMemo(() => terms.find(t => t.semester_id === semesterId) ?? null, [terms, semesterId]);
  const recordOnly = !!term && !term.has_class_days;
  const laterKey = laterSame ? '' : daysLater.join(',');

  // Suggestions + the class-week line, the same ones the year grid shows. Nothing is written and nothing is changed by them:
  // the person presses Use. Asked of the server so breaks and holidays count.
  useEffect(() => {
    setHint(null);
    if (!term || term.started || !cohortId || !first || !last) return;
    if (!recordOnly && days1.length === 0) return;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const r = await fetch(API, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cohort_id: cohortId, semester_id: semesterId, first_day: first, last_day: last, suggest: true, record_only: recordOnly,
            new_week1_days: recordOnly ? [] : days1, new_later_days: recordOnly || laterSame ? [] : daysLater,
          }),
        });
        const j = await r.json();
        if (live && r.ok) setHint(j as Suggest);
      } catch { /* the suggestions are optional */ }
    }, 250);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cohortId, semesterId, first, last, days1, laterKey, laterSame, recordOnly, term?.started]);

  const wrongFirst = !!hint && !hint.first_day_ok;
  const useFirst = term && !recordOnly && days1.length > 0 ? suggestedFirstDay(term.first_class_day ?? term.start_date, days1) : null;

  const readGroups = useCallback(async () => {
    try {
      const r = await fetch(API);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Could not read the groups.');
      setGroups(j.groups ?? []);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not read the groups.'); setGroups([]); }
  }, []);
  useEffect(() => { readGroups(); }, [readGroups]);

  const readTerms = useCallback(async (id: string, keepScreen = false) => {
    if (!keepScreen) { setTerms([]); setSemesterId(''); setAnswer(null); setError(null); setDoneTerm(null); }
    if (!id) return;
    try {
      const r = await fetch(`${API}?cohort_id=${encodeURIComponent(id)}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Could not read the group.');
      setTerms(j.terms ?? []);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not read the group.'); }
  }, []);

  const pickTerm = (id: string) => {
    setSemesterId(id); setAnswer(null); setError(null); setConfirming(false);
    const t = terms.find(x => x.semester_id === id);
    if (!t) return;
    setDays1(t.class_days); setLaterSame(true); setDaysLater([]);
    setFirst(t.first_class_day ?? t.start_date); setLast(t.last_class_day ?? t.end_date);
  };

  const toggle = (list: number[], set: (v: number[]) => void, d: number) => {
    set(list.includes(d) ? list.filter(x => x !== d) : [...list, d].sort((a, b) => a - b));
    setAnswer(null); setConfirming(false);
  };

  const call = async (dry: boolean) => {
    setBusy(true); setError(null);
    try {
      const r = await fetch(API, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cohort_id: cohortId, semester_id: semesterId, first_day: first, last_day: last, dry,
          record_only: recordOnly,
          new_week1_days: recordOnly ? [] : days1,
          new_later_days: recordOnly || laterSame ? [] : daysLater,
        }),
      });
      const j = await r.json();
      if (!j.refusals && !r.ok) throw new Error(j.error || 'Something went wrong. Nothing was changed.');
      setAnswer(j as Answer);
      if (!dry && j.saved) {
        setDoneTerm(terms.find(t => t.stage_number > (term?.stage_number ?? 0)) ?? null);
        await readTerms(cohortId, true);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong. Nothing was changed.'); }
    finally { setBusy(false); setConfirming(false); }
  };

  const sum = answer ? summarize(answer) : null;
  const nextTerm = doneTerm;

  return (
    <section className={`${card} space-y-5`}>
      <div>
        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Change this semester</h3>
        <p className="text-sm text-gray-700 dark:text-gray-300 mt-1">
          Moves one group&apos;s semester that has not started onto new class days or new dates. Each class day moves in place (day 1 goes to the new day 1,
          day 2 to the new day 2). Instructors, labs and stations stay attached. Nothing is deleted. You see exactly what changes before anything is written.
        </p>
      </div>

      <div className="grid grid-cols-[minmax(14rem,1fr)_minmax(14rem,1fr)] max-md:grid-cols-1 gap-4">
        <label className="text-sm text-gray-700 dark:text-gray-300">Group
          <select className={`${input} w-full mt-1`} value={cohortId} onChange={e => { setCohortId(e.target.value); readTerms(e.target.value); }}>
            <option value="">{groups === null ? 'Loading...' : 'Pick a group'}</option>
            {(groups ?? []).map(g => <option key={g.cohort_id} value={g.cohort_id}>{g.label}</option>)}
          </select>
        </label>
        <label className="text-sm text-gray-700 dark:text-gray-300">Semester
          <select className={`${input} w-full mt-1`} value={semesterId} onChange={e => pickTerm(e.target.value)} disabled={terms.length === 0}>
            <option value="">{cohortId && terms.length === 0 ? 'No semesters recorded' : 'Pick a semester'}</option>
            {terms.map(t => (
              <option key={t.semester_id} value={t.semester_id}>
                Semester {t.stage_number} - {t.term_name} ({longDate(t.start_date)} to {longDate(t.end_date)}){t.started ? ' - started' : ''}{t.has_class_days ? '' : ' - no on-ground classes'}
              </option>
            ))}
          </select>
        </label>
      </div>

      {term && term.started && (
        <p className="text-sm text-amber-800 dark:text-amber-300 flex gap-2" role="status">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> This semester has already started. It cannot be changed here.
        </p>
      )}

      {term && !term.started && (
        <div className="space-y-4">
          {!recordOnly && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-gray-700 dark:text-gray-300">New class days (now: {daysLabel(term.class_days)})</p>
              <div className="flex flex-wrap gap-2">
                {WEEKDAYS.map(([d, name]) => (
                  <label key={d} className={`min-h-[44px] px-4 inline-flex items-center gap-2 rounded-md border text-sm cursor-pointer ${days1.includes(d) ? 'border-blue-600 bg-blue-50 dark:bg-blue-900/30 text-blue-900 dark:text-blue-200' : 'border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200'}`}>
                    <input type="checkbox" checked={days1.includes(d)} onChange={() => toggle(days1, setDays1, d)} /> {name}
                  </label>
                ))}
              </div>
              <label className="text-sm text-gray-700 dark:text-gray-300 inline-flex items-center gap-2 min-h-[44px]">
                <input type="checkbox" checked={!laterSame} onChange={e => { setLaterSame(!e.target.checked); setAnswer(null); }} />
                From week 2 on the days are different (for example semester 3 of the paramedic program)
              </label>
              {!laterSame && (
                <div className="flex flex-wrap gap-2">
                  {WEEKDAYS.map(([d, name]) => (
                    <label key={d} className={`min-h-[44px] px-4 inline-flex items-center gap-2 rounded-md border text-sm cursor-pointer ${daysLater.includes(d) ? 'border-blue-600 bg-blue-50 dark:bg-blue-900/30 text-blue-900 dark:text-blue-200' : 'border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200'}`}>
                      <input type="checkbox" checked={daysLater.includes(d)} onChange={() => toggle(daysLater, setDaysLater, d)} /> {name}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="grid grid-cols-[repeat(2,minmax(12rem,16rem))_auto] max-md:grid-cols-1 gap-4 items-end">
            <label className="text-sm text-gray-700 dark:text-gray-300">First day{first ? ` (${dayName(first)})` : ''}
              <PlausibleDateInput className={`${input} w-full mt-1`} aria-label="First day" value={first} onCommit={v => { setFirst(v); setAnswer(null); setConfirming(false); }} />
            </label>
            <label className="text-sm text-gray-700 dark:text-gray-300">Last day{last ? ` (${dayName(last)})` : ''}
              <PlausibleDateInput className={`${input} w-full mt-1`} aria-label="Last day" value={last} onCommit={v => { setLast(v); setAnswer(null); setConfirming(false); }} />
            </label>
            {recordOnly && first && (
              <button type="button" className={`${btn} border border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200`}
                onClick={() => { setLast(fridayOfWeek(first)); setAnswer(null); }}>End on the Friday of that week</button>
            )}
          </div>
          {!recordOnly && (wrongFirst || (useFirst && useFirst !== first)) && (
            <p className={`text-sm flex flex-wrap items-center gap-2 ${wrongFirst ? 'text-red-700 dark:text-red-300' : 'text-gray-700 dark:text-gray-300'}`} role={wrongFirst ? 'alert' : 'status'}>
              <span>
                {wrongFirst
                  ? `The first day must be the first class day of the week for these class days${hint?.suggested_first_day ? `: ${dateWithDayWords(hint.suggested_first_day)}` : ''}.`
                  : `Suggested first day (the same week, on the new first class day): ${dateWithDayWords(useFirst as string)}`}
              </span>
              {(() => { const target = wrongFirst ? (hint?.suggested_first_day ?? useFirst) : useFirst; return target && target !== first ? (
                <button type="button" className={`${btn} border border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200`}
                  onClick={() => { setFirst(target); setAnswer(null); setConfirming(false); }}>Use suggested first day</button>
              ) : null; })()}
            </p>
          )}
          {hint && !recordOnly && hint.week_line?.text && (
            <p className={`text-sm ${hint.week_line.ok ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-400'}`}>
              <strong>{hint.week_line.text}</strong>{hint.week_line.no_class_weeks ? `, ${hint.week_line.no_class_weeks}` : ''}{hint.week_line.holidays ? `, ${hint.week_line.holidays}` : ''}
            </p>
          )}
          {hint?.suggested_last_day && hint.suggested_last_day !== last && (
            <p className="text-sm text-gray-700 dark:text-gray-300 flex flex-wrap items-center gap-2">
              <span>{recordOnly ? 'A semester with no on-ground classes ends on the Friday of its week' : 'Suggested last day (15 class weeks)'}: {dateWithDayWords(hint.suggested_last_day)}</span>
              <button type="button" className={`${btn} border border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200`}
                onClick={() => { setLast(hint.suggested_last_day as string); setAnswer(null); setConfirming(false); }}>Use suggested last day</button>
            </p>
          )}
          <button type="button" className={`${btn} bg-blue-600 text-white hover:bg-blue-700`} disabled={busy || !first || !last || wrongFirst || (!recordOnly && days1.length === 0)} onClick={() => call(true)}>
            {busy && !confirming ? <Loader2 className="w-4 h-4 animate-spin inline mr-2" /> : null}Show what would change
          </button>
        </div>
      )}

      {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}

      {answer && !answer.saved && answer.refusals.length > 0 && (
        <div className="rounded-lg border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-900/20 p-4 space-y-2" role="alert">
          <p className="font-medium text-red-900 dark:text-red-200">This semester cannot be changed here. Nothing was written.</p>
          <ul className="list-disc pl-5 text-sm text-red-900 dark:text-red-200 space-y-1">{answer.refusals.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </div>
      )}

      {answer && sum && answer.refusals.length === 0 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 max-md:grid-cols-1 gap-4">
            <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-4 space-y-1 text-sm text-gray-800 dark:text-gray-200">
              <p className="font-semibold">{answer.saved ? 'BEFORE (saved copy kept)' : 'BEFORE'}</p>
              <p>Class days: {recordOnly ? 'none (record only)' : daysLabel(answer.old_class_days.week1)}{!recordOnly && answer.old_class_days.later.join() !== answer.old_class_days.week1.join() ? `, from week 2: ${daysLabel(answer.old_class_days.later)}` : ''}</p>
              <p>First day: {answer.old_dates.start ?? 'not recorded'} &nbsp; Last day: {answer.old_dates.end ?? 'not recorded'}</p>
              {!recordOnly && <p>Class days in this semester: {term?.block_count ?? 0}; lab days: {term?.lab_day_count ?? 0}</p>}
              {!recordOnly && <p>{(term?.cancelled_count ?? 0) === 0 ? 'No class days are cancelled today.' : `${term?.cancelled_count} class day(s) are cancelled today (they move with the rest).`}</p>}
            </div>
            <div className="rounded-lg border border-blue-300 dark:border-blue-700 p-4 space-y-1 text-sm text-gray-800 dark:text-gray-200">
              <p className="font-semibold">AFTER</p>
              <p>Class days: {recordOnly ? 'none (record only)' : daysLabel(answer.new_class_days)}</p>
              <p>First day: {answer.new_dates.start} ({dayName(answer.new_dates.start)}) &nbsp; Last day: {answer.new_dates.end} ({dayName(answer.new_dates.end)})</p>
              {!recordOnly && <p>{sum.classMoves} class days move, {sum.classCancelled} become &quot;not held&quot; (no class that day), {sum.labMoves} lab days move.</p>}
              {!recordOnly && sum.labArchived > 0 && <p>{sum.labArchived} lab day(s) land on a no-class day and are archived, not deleted.</p>}
              {!recordOnly && <p>Who teaches each course does not change. Labs keep their stations.</p>}
              {!recordOnly && answer.plan_last_class_day && answer.plan_last_class_day !== answer.new_dates.end && (
                <p className="text-amber-800 dark:text-amber-300">The plan&apos;s own last class day is {dateWithDayWords(answer.plan_last_class_day)}; you typed {dateWithDayWords(answer.new_dates.end)}. The dates you typed are saved as typed.</p>
              )}
            </div>
          </div>

          {answer.changes.length > 0 && (
            <details className="text-sm text-gray-800 dark:text-gray-200">
              <summary className="cursor-pointer min-h-[44px] flex items-center font-medium">Every row that moves ({answer.changes.length})</summary>
              <div className="max-h-96 overflow-auto border border-gray-200 dark:border-gray-700 rounded-md mt-2">
                <table className="w-full text-left">
                  <thead className="sticky top-0 bg-gray-50 dark:bg-gray-900"><tr><th className="p-2">What</th><th className="p-2">Week</th><th className="p-2">Was</th><th className="p-2">Becomes</th><th className="p-2">How</th></tr></thead>
                  <tbody>
                    {answer.changes.map(c => (
                      <tr key={`${c.table}-${c.id}`} className="border-t border-gray-100 dark:border-gray-800">
                        <td className="p-2">{c.table === 'lab_days' ? 'Lab day' : 'Class'}: {c.label ?? ''}</td>
                        <td className="p-2">{c.week ?? ''}</td>
                        <td className="p-2">{c.old_date} ({dayName(c.old_date)})</td>
                        <td className="p-2">{c.new_date ? `${c.new_date} (${dayName(c.new_date)})` : ''}</td>
                        <td className="p-2">{ACTION_WORDS[c.action] ?? c.action}{c.note ? `: ${c.note}` : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}

          {answer.stays.length > 0 && (
            <div className="text-sm text-gray-800 dark:text-gray-200">
              <p className="font-medium">These stay where they are ({answer.stays.length}), because they are not part of the weekly pattern:</p>
              <ul className="list-disc pl-5 mt-1">
                {answer.stays.slice(0, 12).map(s => <li key={`${s.table}-${s.id}`}>{s.table === 'lab_days' ? 'Lab day' : 'Class'}: {s.label ?? ''} - {s.date ?? 'no date'}</li>)}
                {answer.stays.length > 12 && <li>and {answer.stays.length - 12} more</li>}
              </ul>
            </div>
          )}
          {answer.days_without_a_block > 0 && !recordOnly && (
            <p className="text-sm text-amber-800 dark:text-amber-300">{answer.days_without_a_block} day(s) on the new calendar have no class block to move onto. This screen does not add class days; add them on the planner if they are needed.</p>
          )}

          {!answer.saved && (
            <div className="flex flex-wrap items-center gap-3">
              {!confirming ? (
                <button type="button" className={`${btn} bg-blue-600 text-white hover:bg-blue-700`} disabled={busy} onClick={() => setConfirming(true)}>Change this semester</button>
              ) : (
                <div className="rounded-lg border border-amber-400 bg-amber-50 dark:bg-amber-900/20 p-3 flex flex-wrap items-center gap-3 text-sm text-amber-900 dark:text-amber-200" role="alertdialog">
                  <span>Move this semester now? A copy of every changed row is kept.</span>
                  <button type="button" className={`${btn} bg-blue-600 text-white hover:bg-blue-700`} disabled={busy} onClick={() => call(false)}>
                    {busy ? <Loader2 className="w-4 h-4 animate-spin inline mr-2" /> : null}Yes, change it
                  </button>
                  <button type="button" className={`${btn} border border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200`} disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
                </div>
              )}
            </div>
          )}

          {answer.saved && (
            <div className="rounded-lg border border-green-300 dark:border-green-700 bg-green-50 dark:bg-green-900/20 p-4 space-y-2 text-sm text-green-900 dark:text-green-200" role="status">
              <p className="flex gap-2 font-medium"><CheckCircle2 className="w-4 h-4 mt-0.5" /> Done. {sum.classMoves + sum.classCancelled} class days and {sum.labMoves + sum.labArchived} lab days were moved{sum.labArchived > 0 ? ` (${sum.labArchived} archived, not deleted)` : ''}.</p>
              <p>Later semesters of this group still hold their old dates. Each one needs its own change.</p>
              {nextTerm && (
                <button type="button" className={`${btn} bg-blue-600 text-white hover:bg-blue-700`} onClick={() => { pickTerm(nextTerm.semester_id); setAnswer(null); setDoneTerm(null); }}>
                  Open semester {nextTerm.stage_number} ({nextTerm.term_name})
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
