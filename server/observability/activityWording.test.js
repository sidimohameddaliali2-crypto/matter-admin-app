import test from 'node:test';
import assert from 'node:assert/strict';
import { responseIssue } from './activityIssues.js';
import { isSignInStamp } from './activityDatabase.js';
import { activityActor } from './activityPolicy.js';

test('a wrong password is described as a wrong password, not missing information', () => {
  assert.equal(responseIssue({ message: 'Invalid email or password' }, 401), 'Wrong email or password.');
  assert.match(responseIssue({ message: 'Validation failed: email is required' }, 400), /missing or invalid/);
});

test('a staff record change that only stamps the sign-in time is a sign-in', () => {
  const stamp = { record: { type: 'User' }, changes: [{ field: 'last Login' }] };
  assert.equal(isSignInStamp(stamp), true);
  assert.equal(isSignInStamp({ ...stamp, changes: [{ field: 'last Login' }, { field: 'phone' }] }), false);
  assert.equal(isSignInStamp({ ...stamp, record: { type: 'Delivery' } }), false);
  assert.equal(isSignInStamp({ ...stamp, changes: [] }), false);
});

test('people who are not signed in and automatic work are named plainly', () => {
  assert.equal(activityActor({}).name, 'Someone not signed in');
  assert.equal(activityActor().name, 'The app (automatic)');
});
