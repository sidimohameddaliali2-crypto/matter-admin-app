import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { createActivityJournal, provisionalStages, terminalStages } from './activityJournal.js';
import { activityActor, safeChanges } from './activityPolicy.js';
import { describeActivity } from './activityLanguage.js';
import { isAutomaticDriverLocation } from './activityScope.js';
import { isPersonActor } from './activityDatabase.js';

const defaultDirectory = fileURLToPath(new URL('../.activity-journal', import.meta.url));
const collection = () => mongoose.connection.db.collection('activity_audit_events');
const connected = () => mongoose.connection.readyState === 1;
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const save = (event) =>
  collection().updateOne(
    { _id: event.eventId },
    { $setOnInsert: event },
    { upsert: true, writeConcern: { w: 'majority' } },
  );
const queryTime = 5000;
const issueFilter = { issue: { $type: 'string', $ne: '' } };
const olderThan = (cursor) => ({
  $or: [
    { occurredAt: { $lt: cursor.occurredAt } },
    { occurredAt: cursor.occurredAt, eventId: { $lt: cursor.eventId } },
  ],
});
export async function completedOperationIds(events, ids) {
  if (!ids.length) return [];
  const found = await events
    .find({ operationId: { $in: ids }, stage: { $in: terminalStages } }, { projection: { operationId: 1 }, maxTimeMS: queryTime })
    .toArray();
  return found.map((event) => event.operationId);
}
export async function listStoredActivity(events, { limit, q = '', issues = false, before = null, since = null, person = '', completedOperations = [] }) {
  const conditions = [];
  if (issues) conditions.push(issueFilter);
  if (since) conditions.push({ occurredAt: { $gte: since } });
  if (person) conditions.push({ 'actor.name': person });
  for (const word of q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 20))
    conditions.push({
      $or: ['summary', 'area', 'action', 'issue', 'actor.name'].map((field) => ({
        [field]: { $regex: escapeRegex(word), $options: 'i' },
      })),
    });
  const completed = new Set(completedOperations);
  const result = [];
  let cursor = before;
  for (let round = 0; round < 5 && result.length < limit; round++) {
    const wanted = limit - result.length;
    const filter = [...conditions, ...(cursor ? [olderThan(cursor)] : [])];
    const batch = await events
      .find(filter.length ? { $and: filter } : {}, {
        projection: { _id: 0 },
        sort: { occurredAt: -1, eventId: -1 },
        limit: wanted,
        maxTimeMS: queryTime,
      })
      .toArray();
    const unresolved = [...new Set(batch
      .filter((event) => provisionalStages.includes(event.stage) && event.operationId && !completed.has(event.operationId))
      .map((event) => event.operationId))];
    for (const id of await completedOperationIds(events, unresolved)) completed.add(id);
    result.push(...batch.filter((event) => !provisionalStages.includes(event.stage) || !completed.has(event.operationId)));
    if (batch.length < wanted) return result.slice(0, limit);
    cursor = batch.at(-1);
  }
  const page = result.slice(0, limit);
  if (page.length < limit && cursor) page.resume = { occurredAt: cursor.occurredAt, eventId: cursor.eventId };
  return page;
}
export const activityJournal = createActivityJournal({
  directory: path.resolve(process.env.MATTER_ACTIVITY_JOURNAL_DIR || defaultDirectory),
  connected,
  persist: save,
  resolveOperations: (ids) => completedOperationIds(collection(), ids),
  list: (options) => listStoredActivity(collection(), options),
});
let timer;
let captureFailures = 0;
const listeners = new Set();
export function onActivityRecorded(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const announce = () => {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
    }
  }
};

export async function recordActivity(event) {
  const value = { eventId: randomUUID(), occurredAt: new Date().toISOString(), ...event };
  try {
    await activityJournal.append(value);
    announce();
    return value;
  } catch {
    if (connected()) {
      try {
        await save(value);
        announce();
        return value;
      } catch {
      }
    }
    captureFailures++;
    activityJournal.markFailure();
    console.error('ACTIVITY_HISTORY_WRITE_FAILED');
    return null;
  }
}
export async function readActivity(input = 100) {
  const options = typeof input === 'number' ? { limit: input } : input;
  const limit = Math.max(1, Math.min(500, options.limit || 100));
  const result = await activityJournal.read({ ...options, limit: limit * 3 });
  const more = result.events.length > limit || result.hasMore;
  result.events = result.events.slice(0, limit);
  const last = result.events.length < limit && result.resume ? result.resume : result.events.at(-1);
  delete result.resume;
  result.nextCursor =
    more && last
      ? Buffer.from(
          JSON.stringify({ occurredAt: last.occurredAt, eventId: last.eventId }),
        ).toString('base64url')
      : null;
  return {
    ...result,
    coverage: {
      formCapture: true,
      serverChanges: true,
      captureFailures,
      limitations: [
        'Form edits show what was entered, not proof that it was saved.',
        'Passwords, private notes, identity documents and other sensitive values are hidden.',
        'Saved entries confirm app database changes. Other systems must confirm their own results.',
        'Earlier values were observed before saving; simultaneous edits can affect them.',
      ],
    },
  };
}
export function startActivityHistory() {
  if (timer) return;
  void activityJournal.recover().catch(() => activityJournal.markFailure());
  timer = setInterval(() => {
    void activityJournal.recover().catch(() => activityJournal.markFailure());
  }, 5000);
  timer.unref?.();
  mongoose.connection.on('connected', async () => {
    try {
      await collection().createIndex({ occurredAt: -1, eventId: -1 });
      await collection().createIndex({ 'actor.id': 1, occurredAt: -1 });
      await collection().createIndex({ operationId: 1, stage: 1 });
      await collection().createIndex(
        { occurredAt: -1, eventId: -1 },
        { name: 'issues_by_time', partialFilterExpression: { issue: { $type: 'string' } } },
      );
      await activityJournal.flush();
    } catch {
      activityJournal.markFailure();
    }
  });
}

export async function recordRequestActivity(req, res, { route, disconnected, context }) {
  const write = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  const succeeded = !disconnected && res.statusCode < 400 && !res.locals.traceOutcome &&
    !res.locals.activityResponseFailed && !res.locals.activityResponsePartial;
  if (!write || route.path.startsWith('/api/traceability')) return;
  const anonymousKept = !succeeded && /^\/api\/(auth|partner\/auth|member\/auth|menus\/customers)\//.test(route.path);
  if (!isPersonActor(activityActor(req)) && !anonymousKept) return;
  if (write && succeeded && context?.activityRecorded) return;
  if (!route.path.startsWith('/api/')) return;
  if (isAutomaticDriverLocation(req) && !disconnected && res.statusCode < 400 &&
    !res.locals.activityResponseFailed && !res.locals.activityResponsePartial && !res.locals.traceOutcome) return;
  const actor = activityActor(req);
  const outcome = disconnected
    ? 'uncertain'
    : res.statusCode >= 500
      ? 'failed'
      : res.statusCode >= 400
        ? 'rejected'
        : res.locals.activityResponseFailed
          ? 'failed'
          : res.locals.activityResponsePartial
            ? 'partial'
            : res.locals.traceOutcome === 'degraded'
              ? 'degraded'
              : 'accepted';
  const language = describeActivity({
    method: req.method,
    path: route.path,
    body: req.body,
    statusCode: disconnected ? 0 : res.statusCode,
    actorName: actor.name,
    outcome: disconnected ? 'disconnected' : outcome,
  });
  if (res.locals.activityIssue) {
    language.issue = res.locals.activityIssue;
    const reason = language.issue.startsWith('That email')
      ? 'that email is already in use'
      : language.issue.startsWith('Wrong email')
      ? 'the email or password was wrong'
      : language.issue.startsWith('A matching')
      ? 'a matching record already exists'
      : language.issue.startsWith('Some required')
        ? 'required information was missing or invalid'
        : language.issue.startsWith('This person')
          ? 'they did not have permission'
          : language.issue.startsWith('Someone changed')
            ? 'someone changed the record first'
            : language.issue.startsWith('The record could')
              ? 'the record could not be found'
              : null;
    if (reason)
      language.summary =
        actor.name +
        ' could not ' +
        language.action.charAt(0).toLowerCase() +
        language.action.slice(1) +
        ' because ' +
        reason +
        '.';
  }
  await recordActivity({
    actor,
    ...language,
    stage: 'action_response',
    outcome,
    requestId: context.request_id,
    actionId: context.actionId,
    changes: write ? safeChanges({}, req.body || {}) : [],
    confirmation:
      'The app response is recorded. Individual database changes have separate saved entries.',
    source: { method: req.method, route: route.path },
  });
}
