export async function runMoveUncollectedCollectionsOnce() {
  return { moved: 0, disabled: true, reason: 'Collections require staff rescheduling.' };
}
export function startMoveUncollectedCollectionsJob() {
  return { enabled: false };
}
