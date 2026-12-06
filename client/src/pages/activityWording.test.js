import { dayOf, dubaiDayStart, personName, resultOf, sentenceOf, whyOf } from './activityWording';

const event = (fields) => ({ actor: { name: 'Osman Khalid', role: 'dispatcher' }, ...fields });

test.each([
  [{ outcome: 'saved', stage: 'record_saved' }, 'Saved', 'good'],
  [{ outcome: 'accepted', stage: 'action_response' }, 'Done', 'good'],
  [{ outcome: 'rejected', stage: 'action_response', action: 'Add a driver' }, 'Didn’t save', 'bad'],
  [{ outcome: 'failed', stage: 'action_response', action: 'Add a driver' }, 'Didn’t save', 'bad'],
  [{ outcome: 'failed', stage: 'action_response', issue: 'The server could not complete the request. The result has not been confirmed.' }, 'Not sure', 'warn'],
  [{ outcome: 'rejected', stage: 'action_response', action: 'Sign in' }, 'Didn’t sign in', 'bad'],
  [{ outcome: 'uncertain', stage: 'action_response' }, 'Not sure', 'warn'],
  [{ outcome: 'saved', stage: 'record_batch_result' }, 'Not sure', 'warn'],
  [{ outcome: 'partial', stage: 'action_response' }, 'Partly saved', 'warn'],
  [{ outcome: 'degraded', stage: 'action_response' }, 'Saved with a warning', 'warn'],
  [{ outcome: 'rejected', stage: 'form_validation_failed' }, 'Form stopped', 'quiet'],
])('labels %o as %s', (fields, label, tone) => {
  expect(resultOf(event(fields))).toMatchObject({ label, tone });
});

test.each([
  ['This person did not have permission to make the change.', 'No permission for this.'],
  ['Permission was denied, so the request was rejected.', 'No permission for this.'],
  ['Sign-in was required, so the request was rejected.', 'They weren’t signed in.'],
  ['Wrong email or password.', 'Wrong email or password.'],
  ['The requested record or page was not found.', 'The record wasn’t found.'],
  ['The request conflicted with the current record. Refresh before retrying.', 'Someone else changed it first. Reload, then try again.'],
  ['Someone changed the record first. The newer version needs to be loaded before retrying.', 'Someone else changed it first. Reload, then try again.'],
  ['Too many requests were made. Try again shortly.', 'Too many tries. Wait a minute, then try again.'],
  ['The server could not complete the request. The result has not been confirmed.', 'The app had a problem, so it may or may not have saved. Check before trying again.'],
  ['The database transaction was cancelled, so this change was not saved.', 'The app had a problem. Nothing was saved. Try again.'],
  ['The request was rejected. Check the required fields and try again.', 'Something on the form was missing or wrong.'],
  ['Some required information was missing or invalid, so the change was not accepted.', 'Something on the form was missing or wrong.'],
  ['That email is already used by another account.', 'That email is already used by another account.'],
  ['A matching record already exists, so the new entry was not saved.', 'This already exists, so it wasn’t added again.'],
  ['The connection ended before the result was confirmed.', 'The connection dropped before the app confirmed it. Check it before trying again.'],
  ['Only part of the operation completed. Review the result before retrying.', 'Only some of it worked. Check the result before trying again.'],
  ['Amount needs a valid value before this form can be submitted.', 'Amount was empty or wrong.'],
  ['The proof photo did not upload.', 'The proof photo did not upload.'],
])('explains "%s" plainly', (issue, plain) => {
  expect(whyOf({ issue })).toBe(plain);
});

test('writes who tried what for anything that did not save, and keeps saved summaries', () => {
  expect(sentenceOf(event({ outcome: 'rejected', stage: 'action_response', action: 'Add a driver', summary: 'Osman Khalid tried to add a driver, but the request was rejected.' })))
    .toBe('Osman Khalid tried to add a driver.');
  expect(sentenceOf(event({ outcome: 'saved', stage: 'record_saved', summary: 'Osman Khalid changed the route for Zone 4.' })))
    .toBe('Osman Khalid changed the route for Zone 4.');
  expect(sentenceOf({ actor: { name: 'Unidentified visitor' }, outcome: 'rejected', action: 'Sign in' })).toBe('Someone tried to sign in.');
  expect(sentenceOf(event({ outcome: 'rejected', stage: 'form_validation_failed', action: 'Check a form', form: { title: 'Refund form' } })))
    .toBe('Osman Khalid couldn’t send the Refund form.');
});

test('names people, visitors, the app and partners plainly, including older entries', () => {
  expect(personName({ actor: { name: 'Mariam Haddad' } })).toBe('Mariam Haddad');
  expect(personName({ actor: { name: 'Unidentified visitor' } })).toBe('Someone not signed in');
  expect(personName({ actor: { name: 'Automatic process' } })).toBe('The app (automatic)');
  expect(personName({ actor: {} })).toBe('Someone');
  expect(sentenceOf({ actor: { name: 'Automatic process' }, outcome: 'saved', stage: 'record_saved', summary: 'Automatic process closed 4 pickups.' }))
    .toBe('The app (automatic) closed 4 pickups.');
});

test('groups by Dubai day', () => {
  const now = Date.parse('2026-12-06T13:00:00Z');
  expect(dubaiDayStart(now, 0)).toBe('2026-12-05T20:00:00.000Z');
  expect(dayOf('2026-12-05T20:30:00Z', now)).toBe('Today · Sun 6 Dec');
  expect(dayOf('2026-12-05T19:30:00Z', now)).toBe('Yesterday · Sat 5 Dec');
  expect(dayOf('2026-12-03T10:00:00Z', now)).toBe('Thu 3 Dec');
});

test('leaves out roles that say nothing', () => {
  const { roleName } = require('./activityWording');
  expect(roleName({ actor: { role: 'unknown' } })).toBe('');
  expect(roleName({ actor: { role: 'customer_service' } })).toBe('Customer service');
});
