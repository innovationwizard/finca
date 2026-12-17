// =============================================================================
// src/lib/planilla/recent-closed-period.ts — newest CLOSED pay periods.
//
// Shared by Planillas anteriores (the audit download is the single newest) and
// Pagos (the three newest chips, first one marked "más reciente"). Both name a
// period the moment it is closed. Ordering is start date, because period
// numbers restarted in 2026 and are not an order.
//
// An end date of today still counts. "End date strictly before today" hides a
// period closed this morning until the next UTC date.
// =============================================================================

export type ClosedPeriodCandidate = {
  isClosed: boolean;
  startDate: Date;
};

/** Closed periods, newest start date first. An open period is dropped even
 *  when its window starts later. `limit` keeps the first N of that order. */
export function closedPeriodsNewestFirst<T extends ClosedPeriodCandidate>(
  periods: T[],
  limit?: number,
): T[] {
  const closed = periods
    .filter((period) => period.isClosed)
    .sort((a, b) => b.startDate.getTime() - a.startDate.getTime());
  return limit === undefined ? closed : closed.slice(0, limit);
}

/** The single newest closed period, or null when none is closed. */
export function pickMostRecentClosed<T extends ClosedPeriodCandidate>(periods: T[]): T | null {
  return closedPeriodsNewestFirst(periods, 1)[0] ?? null;
}
