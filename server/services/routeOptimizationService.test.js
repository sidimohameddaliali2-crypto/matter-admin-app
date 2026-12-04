import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceSecondsForVehicleType } from './routeOptimizationService.js';

test('bike gets 10 minutes at the door', () => {
  assert.equal(serviceSecondsForVehicleType('bike'), 10 * 60);
});

test('van gets 5 minutes at the door', () => {
  assert.equal(serviceSecondsForVehicleType('van'), 5 * 60);
});

test('an unknown/car vehicle type defaults to the slower (bike) figure, not the fastest', () => {
  assert.equal(serviceSecondsForVehicleType('car'), 10 * 60);
  assert.equal(serviceSecondsForVehicleType(undefined), 10 * 60);
  assert.equal(serviceSecondsForVehicleType(''), 10 * 60);
});
