// COVID vaccine / COVID exemption display rule for the Clinical Tracker.
// Same idea as the TB1 / TB2 / QuantiFERON rule: either one on file makes the
// other N/A. DISPLAY ONLY - nothing here writes or clears a stored value.
// When BOTH are on file (legacy dual entry) neither is greyed, so staff can
// still click and clear whichever is extra (mirrors tbConflict in the grid).

export interface CovidFlags {
  covid_complete: boolean;
  covid_exemption: boolean;
}

export interface CovidDisplay {
  /** 'na' = render N/A instead of the checkbox; 'check' = render the real checkbox. */
  vaccine: 'check' | 'na';
  exemption: 'check' | 'na';
  conflict: boolean;
}

export function covidDisplay(s: CovidFlags): CovidDisplay {
  const vaccine = s.covid_complete === true;
  const exempt = s.covid_exemption === true;
  const conflict = vaccine && exempt;
  return {
    vaccine: exempt && !vaccine ? 'na' : 'check',
    exemption: vaccine && !exempt ? 'na' : 'check',
    conflict,
  };
}

/** Values for the print-out rows (read-only). Both on file prints both as they are. */
export function covidPrintValues(s: CovidFlags): { vaccine: boolean | string; exemption: boolean | string } {
  const d = covidDisplay(s);
  return {
    vaccine: d.vaccine === 'na' ? 'N/A' : s.covid_complete,
    exemption: d.exemption === 'na' ? 'N/A' : s.covid_exemption,
  };
}

/**
 * Join per-student print documents into ONE print job, one student per page.
 * Every page after the first starts on a new page.
 */
export function joinStudentPrintPages(pages: string[]): string {
  return pages
    .map((html, i) => `<div${i > 0 ? ' style="page-break-before: always;"' : ''}>${html}</div>`)
    .join('');
}

/**
 * Assemble one student's print document. The header (which carries the
 * student's name) is printed once at the top and repeated at the top of every
 * section that starts a new page, so no printed page is ever unnamed.
 */
export function joinSectionsWithHeader(header: string, sections: string[]): string {
  return sections
    .map((html, i) =>
      i === 0 ? html : `<div style="page-break-before: always;">${header}${html}</div>`,
    )
    .reduce((acc, s) => acc + s, header);
}
