export function finishedHistoryDateFilter(range) {
  return { $or: [
    { type: { $ne: 'Collection' }, scheduledTime: range },
    { type: 'Collection', 'collectionDetails.collectedAt': range },
    { type: 'Collection', 'collectionDetails.collectedAt': null, 'collectionDetails.attemptedAt': range },
    { type: 'Collection', 'collectionDetails.collectedAt': null, 'collectionDetails.attemptedAt': null, completedAt: range },
    { type: 'Collection', 'collectionDetails.collectedAt': null, 'collectionDetails.attemptedAt': null, completedAt: null, scheduledTime: range }
  ] };
}
