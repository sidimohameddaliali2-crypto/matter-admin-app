import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import Delivery from '../models/Delivery.js';
import { applyWeekendCombining, injectSundayOnlyIntoSaturday, annotateWeekendCombo } from '../routes/deliveries.js';

const saturday = '2026-12-04T20:00:00.000Z'; // 5 December, Dubai midnight
const sunday = '2026-12-05T20:00:00.000Z';
const monday = '2026-12-06T20:00:00.000Z';
const record = (id, type, scheduledTime) => ({ _id: id, customerId: 'customer-1', type, scheduledTime: new Date(scheduledTime) });
afterEach(() => mock.restoreAll());

function mockMeals(rows) {
  return mock.method(Delivery, 'find', filter => {
    const result = rows.filter(row => row.type === filter.type
      && (!filter.customerId || filter.customerId.$in.includes(row.customerId))
      && row.scheduledTime >= filter.scheduledTime.$gte && row.scheduledTime < filter.scheduledTime.$lt);
    return { select() { return this; }, populate() { return this; }, lean: async () => result };
  });
}

test('Saturday and legacy Sunday collections never enter meal combining or disappear', async () => {
  const rows = [record('collection-saturday', 'Collection', saturday), record('collection-sunday', 'Collection', sunday)];
  const query = mockMeals([record('meal-saturday', 'Delivery', saturday), record('meal-sunday', 'Delivery', sunday)]);
  assert.deepEqual(await applyWeekendCombining(rows), rows);
  assert.equal(query.mock.callCount(), 0);
  const findOne = mock.method(Delivery, 'findOne', () => { throw new Error('Collection should not query meal siblings'); });
  assert.equal(await annotateWeekendCombo(rows[0]), rows[0]);
  assert.equal(await annotateWeekendCombo(rows[1]), rows[1]);
  assert.equal(findOne.mock.callCount(), 0);
});

test('a Saturday collection does not suppress the same customer’s Sunday-only meal', async () => {
  const collection = record('collection', 'Collection', saturday), meal = record('meal', 'Delivery', sunday);
  mockMeals([meal]);
  const rows = await injectSundayOnlyIntoSaturday({}, saturday, sunday, [collection]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0], collection);
  assert.equal(rows[1]._id, meal._id);
  assert.equal(rows[1].sundayOnlyCarriedOver, true);
  assert.equal(rows[1].scheduledTime.toISOString(), sunday);
});

test('meal combining still hides the Sunday meal while preserving both collection requests', async () => {
  const satMeal = record('meal-saturday', 'Delivery', saturday), sunMeal = record('meal-sunday', 'Delivery', sunday);
  const satCollection = record('collection-saturday', 'Collection', saturday), sunCollection = record('collection-sunday', 'Collection', sunday);
  mockMeals([satMeal, sunMeal]);
  const rows = await applyWeekendCombining([satMeal, sunMeal, satCollection, sunCollection]);
  assert.deepEqual(rows.map(row => row._id), [satMeal._id, satCollection._id, sunCollection._id]);
  assert.equal(rows[0].combinedSunday.deliveryId, sunMeal._id);
  assert.equal(rows[1].combinedSunday, undefined);
  assert.equal(rows[2].combinedIntoSaturday, undefined);
  const carried = await injectSundayOnlyIntoSaturday({}, saturday, sunday, rows);
  assert.equal(carried.length, 3);
});

test('collection-only, driver-filtered and non-Saturday requests do not inject Sunday meals', async () => {
  const query = mockMeals([record('meal-sunday', 'Delivery', sunday)]);
  for (const [filter, from, to] of [[{ type: 'Collection' }, saturday, sunday], [{ driver: 'driver-1' }, saturday, sunday], [{}, sunday, monday]]) {
    assert.deepEqual(await injectSundayOnlyIntoSaturday(filter, from, to, []), []);
  }
  assert.equal(query.mock.callCount(), 0);
});
