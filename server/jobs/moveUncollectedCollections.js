// Owner (2026-12-03): collection dates and assignments must remain unchanged
// until staff explicitly reschedule them. Retain these no-op exports for older
// callers; never register midnight timers or mutate collection records.
export async function runMoveUncollectedCollectionsOnce() {
  return { moved: 0, disabled: true, reason: 'Collections require staff rescheduling.' };
}
export function startMoveUncollectedCollectionsJob() {
  return { enabled: false };
}
