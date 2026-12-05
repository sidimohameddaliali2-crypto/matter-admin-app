export const FAILED_STOP_REASONS = Object.freeze({
  kitchen: 'No meal in the kitchen',
  location: 'Wrong location',
});

const NOTE_LIMIT = 1000;

export function failedStopReport(proof, actor, at = new Date()) {
  if (!proof || typeof proof !== 'object') return null;
  const reason = typeof proof.failReason === 'string' ? proof.failReason.trim() : '';
  const rawNote = typeof proof.note === 'string' ? proof.note : typeof proof.notes === 'string' ? proof.notes : '';
  const note = rawNote.trim().slice(0, NOTE_LIMIT);
  if (!reason && !note) return null;
  const known = Object.hasOwn(FAILED_STOP_REASONS, reason);
  return {
    reason: known ? reason : 'other',
    reasonLabel: known ? FAILED_STOP_REASONS[reason] : 'Other',
    note: note || undefined,
    reportedAt: at,
    reportedBy: actor?._id || actor?.id || undefined,
  };
}

export function failedStopHistoryNote(report) {
  if (!report) return undefined;
  return report.note ? `Failed stop: ${report.reasonLabel}. Driver note: ${report.note}` : `Failed stop: ${report.reasonLabel}`;
}
