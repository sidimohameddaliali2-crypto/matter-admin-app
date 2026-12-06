import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionAccess, collectionRouteAllowed } from './collectionAccess.js';

const user = (role, permissions = {}) => ({ role, permissionsConfigured: true, permissions, isActive: true });

test('dispatch roles with deliveries get the whole page', () => {
  assert.equal(collectionAccess(user('dispatcher', { deliveries: true })), 'dispatch');
  assert.equal(collectionAccess(user('super_admin')), 'dispatch');
  assert.equal(collectionAccess(user('manager', { deliveries: false })), null);
});

test('Customer Service staff can add and follow pickups only', () => {
  const access = collectionAccess(user('viewer', { customer_service: true }));
  assert.equal(access, 'cs');
  for (const [method, path] of [['GET', '/'], ['GET', '/summary'], ['GET', '/calendar'], ['GET', '/people'], ['POST', '/'], ['GET', '/0123456789abcdef01234567/detail']]) {
    assert.equal(collectionRouteAllowed(access, method, path), true, `${method} ${path}`);
  }
  for (const [method, path] of [['GET', '/to-assign'], ['GET', '/export'], ['POST', '/0123456789abcdef01234567/reschedule'], ['POST', '/archive'], ['POST', '/0123456789abcdef01234567/refund'], ['PATCH', '/0123456789abcdef01234567/expected-quantity']]) {
    assert.equal(collectionRouteAllowed(access, method, path), false, `${method} ${path}`);
  }
});

test('drivers, kitchen and inactive users never get Customer Service access', () => {
  assert.equal(collectionAccess(user('driver', { customer_service: true })), null);
  assert.equal(collectionAccess(user('kitchen', { customer_service: true })), null);
  assert.equal(collectionAccess({ ...user('viewer', { customer_service: true }), isActive: false }), null);
  assert.equal(collectionAccess(null), null);
  assert.equal(collectionRouteAllowed(null, 'GET', '/'), false);
});
