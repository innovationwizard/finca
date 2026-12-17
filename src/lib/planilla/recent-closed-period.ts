// =============================================================================
// src/lib/planilla/recent-closed-period.ts — which closed period the audit
// download names.
//
// Planillas anteriores pins "Descargar Excel Auditoría" to ONE period, whatever
// chip is selected. That period is the newest CLOSED one, by start date.
// Period numbers restarted in 2026 and are not an order.
//
// This is not the Pagos rule (end date strictly before today). That rule hides
// a period closed today until the next UTC date. The audit button has to name
// the period the moment it is closed.
// =============================================================================

export type ClosedPeriodCandidate = {
  isClosed: boolean;
  startDate: Date;
};

/** Newest closed period. An open period is ignored even if its window is later.
 *  A period closed today is eligible immediately; its end date is not compared
 *  to today. */
export function pickMostRecentClosed<T extends ClosedPeriodCandidate>(periods: T[]): T | null {
  let best: T | null = null;
  for (const period of periods) {
    if (!period.isClosed) continue;
    if (!best || period.startDate.getTime() > best.startDate.getTime()) best = period;
  }
  return best;
}
