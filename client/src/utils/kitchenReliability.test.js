import { calculateKitchenListEntry } from './kitchenListCalculations';
import { assertKitchenExportReady, createKitchenRequestGuard, kitchenMealWarnings, prepareKitchenSelections, kitchenMealChanges, kitchenInputErrors } from './kitchenIntegrity';
import { enrichSelectionsWithNutrition } from '../lib/kitchenData';
import { loadKitchenSnapshot, assertKitchenRosterCovered, verifiedKitchenRoster, hasKitchenDeliveryOnDate } from '../lib/kitchenSnapshot';
import { downloadCustomerPaperPdf, downloadCustomerPaperWord, kitchenPaperExclusions } from './kitchenPaperCustomer';

const date = '2026-10-20';
const meal = { date, mealType: 'main', mealName: 'Fixture', quantity: 1 };
const customer = { email: 'fixture@example.invalid', planName: 'Custom', targetMacros: { C: 38, P: 32, F: 10 } };
const calculate = (overrides = {}, meals = [meal]) => calculateKitchenListEntry({ customer: { ...customer, ...overrides }, selectedMeals: meals });

test('missing dietary exclusion data does not block Matter Core kitchen output', () => {
  const inputs = { ...customer, matterSourceSubscriptionId: 'sub', matterName: 'Fixture',
    mealsPerDay: 1, snacksPerDay: 0, breakfastIncluded: false, dietaryRestrictions: null };
  expect(kitchenInputErrors(inputs)).toContain('Matter dietary exclusions are unresolved.');
  expect(kitchenInputErrors({ ...inputs, planName: 'Matter Core' })).toEqual([]);
});

test('Kitchen Paper labels Core restrictions using the plan verified for each date', () => {
  const next = '2026-10-21';
  const entry = { planName: 'Custom', dietaryRestrictions: ['Soy'], dietaryProfilesByDate: {
    [date]: { planName: 'Matter Core', dietaryRestrictions: ['Soy'] },
    [next]: { planName: 'Custom', dietaryRestrictions: ['Milk'] },
  } };
  expect(kitchenPaperExclusions(entry, date)).toBe('Matter Core (allergy checks only)');
  expect(kitchenPaperExclusions(entry, next)).toBe('Milk');
  expect(kitchenPaperExclusions({ planName: 'Custom', dietaryRestrictions: null })).toBe('Not available');
});

test('fallback snack macros only follow the preset for the exact recipe', () => {
  const snack = { date, mealType: 'snack', mealName: 'CHEESECAKE BITES (W/ MILK)', fallbackSnackRecipeId: 'cake',
    snackMacros: { C: 18, P: 10, F: 8 } };
  const cook = presetsByName => calculateKitchenListEntry({
    customer, selectedMeals: [meal, snack], snackPreset: { presetsByName },
  }).selectedMeals.find(item => item.mealType === 'snack').macros;
  const similar = { 'cheesecake bites - w milk': { C: 1, P: 2, F: 3 } };
  expect(cook(similar)).toMatchObject(snack.snackMacros);
  expect(cook({ ...similar, 'cheesecake bites (w/ milk)': { C: 19, P: 11, F: 7 } }))
    .toMatchObject({ C: 19, P: 11, F: 7 });
});

test('component conflicts produce readable preparation changes without changing weights', () => {
  const entry = calculate();
  const originalWeight = entry.selectedMeals[0].weight;
  const flagged = { ...entry.selectedMeals[0], carbConflict: ['Rice'], vegConflict: ['Broccoli'], needsSauceChange: true, needsGarnishChange: true };
  expect(kitchenMealChanges(flagged)).toBe('Change carb | Change veg | Change sauce | Change garnish');
  expect(flagged.weight).toBe(originalWeight);
});

test.each([{}, { targetMacros: { C: null, P: 32, F: 10 } }, { targetMacros: { C: 0, P: 0, F: 0 } }, { targetMacros: { C: 10, P: Infinity, F: 1 } }, { planName: '' }, { nutritionStatus: 'failed' }, { nutritionUnits: 'food-weight-grams' }])('unresolved inputs never synthesize a valid production portion: %p', (input) => {
  const result = calculateKitchenListEntry({ customer: input, selectedMeals: [meal] });
  expect(result.calculationStatus).toBe('incomplete');
  expect(result.selectedMeals[0].weight).toBeNull();
  expect(() => assertKitchenExportReady([result])).toThrow('blocked');
});

test('legitimate zero carbs/fat and partner presets remain supported', () => {
  expect(calculate({ targetMacros: { C: 0, P: 50, F: 0 } }).calculationStatus).toBe('complete');
  const partner = calculate({ partner: { businessName: 'Fixture' }, planName: '', targetMacros: {} });
  expect(partner.calculationStatus).toBe('complete');
  expect(partner.selectedMeals[0].macros).toMatchObject({ C: 35, P: 30, F: 15 });
});

test.each([[25, 100], [29, 100], [30, 120], [35, 120], [36, 140], [40, 140], [45, 160], [50, 180], [55, 200], [56, 220], [58, 220], [60, 220], [61, 240], [65, 240]])('existing main-kitchen protein rule is preserved at %ig', (P, weight) => {
  expect(calculate({ targetMacros: { C: 38, P, F: 1 } }).selectedMeals[0].proteinWeight).toBe(weight);
});

test('repeated quantities produce separate portions without doubling their macro budget', () => {
  const result = calculate({}, [{ ...meal, quantity: 2 }]);
  expect(result.selectedMeals).toHaveLength(2);
  expect(result.selectedMeals.every((item) => item.quantity === 1)).toBe(true);
  expect(result.totalWeight).toBe(result.selectedMeals.reduce((sum, item) => sum + item.weight, 0));
});

test('Core units survive a successful lookup; failed/missing lookups do not fall back to ordinary food weights', async () => {
  const raw = { ...customer, selectedMeals: [meal] };
  const api = { get: jest.fn().mockResolvedValue({ data: { data: { plan_name: 'Matter Core', macros: { carbohydrates: 100, protein: 150, fat: 0 } } } }) };
  const [resolved] = await enrichSelectionsWithNutrition(api, [raw], { current: new Map() });
  expect(resolved.nutritionUnits).toBe('food-weight-grams');
  expect(calculateKitchenListEntry({ customer: resolved, selectedMeals: [meal] }).selectedMeals[0].proteinWeight).toBe(150);
  for (const get of [async () => { throw new Error('timeout'); }, async () => ({ data: { data: null } })]) {
    const [unresolved] = await enrichSelectionsWithNutrition({ get }, [raw], { current: new Map() });
    expect(calculateKitchenListEntry({ customer: unresolved, selectedMeals: [meal] }).calculationStatus).toBe('incomplete');
  }
});

test('all production output warnings remain readable after aggregation/export', () => {
  const warnings = kitchenMealWarnings({ remark: 'Review sauce', exclusionConflict: ['milk'], flags: { macroCapped: true, macroShortfall: true, matterCoreLookupMissing: true, autoUpgradedToLarge: true } });
  expect(warnings.join(' ')).toMatch(/capped/);
  expect(warnings.join(' ')).toMatch(/Daily macro target/);
  expect(warnings.join(' ')).toMatch(/Matter Core/);
  expect(warnings.join(' ')).toMatch(/milk/);
  expect(warnings.join(' ')).toMatch(/Large/);
});

test('a later request invalidates old completion and cancellation invalidates pending work', () => {
  const requests = createKitchenRequestGuard();
  const a = requests.begin(), b = requests.begin();
  expect(requests.isCurrent(a)).toBe(false);
  expect(requests.isCurrent(b)).toBe(true);
  requests.cancel();
  expect(requests.isCurrent(b)).toBe(false);
});

test('preparation failure cannot be treated as completed', async () => {
  await expect(prepareKitchenSelections({ post: async () => ({ data: { success: true } }) }, 'menu', date)).rejects.toThrow('did not complete');
});

test('a changed roster cannot hide missing customers or partial quantities behind saved skips', () => {
  const roster = [{ email: customer.email, meal_frequency: 3 }];
  expect(() => assertKitchenRosterCovered([], roster, date)).toThrow('incomplete');
  expect(() => assertKitchenRosterCovered([{ ...customer, selectedMeals: [{ ...meal, quantity: 2 }] }], roster, date)).toThrow('incomplete');
  expect(() => assertKitchenRosterCovered([{ ...customer, selectedMeals: [{ ...meal, quantity: 3 }] }], roster, date)).not.toThrow();
  expect(() => assertKitchenRosterCovered([{ ...customer, skippedDays: [{ date }], selectedMeals: [] }], roster, date)).toThrow('incomplete');
});

test('paper snapshot waits for preparation and uses the same calculator as kitchen screens', async () => {
  const calls = [];
  const nutrition = { delivery_address_resolution: { status: 'resolved', reason: 'current', address: { id: 'fixture', emirate: 'Dubai' } }, plan_name: 'Custom', macros: { carbohydrates: 38, protein: 32, fat: 10 }, active_delivery_dates: [date] };
  const api = {
    post: async () => { calls.push('prepared'); return { data: { success: true, preparation: 'completed' } }; },
    get: async (path) => {
      calls.push(path);
      if (path.endsWith('/selections')) return { data: { success: true, data: [{ ...customer, selectedMeals: [meal] }] } };
      if (path.includes('kitchen-inputs')) return { data: { data: nutrition } };
      if (path.includes('delivery-on-date')) return { data: { success: true, data: [{ email: customer.email }] } };
      return { data: { success: true, data: {} } };
    },
  };
  const snapshot = await loadKitchenSnapshot(api, 'menu', [date]);
  expect(calls[0]).toBe('/menus/menu/kitchen-state');
  expect(calls.indexOf('prepared')).toBeLessThan(calls.indexOf('/menus/menu/selections'));
  expect(snapshot.entries[0].selectedMeals[0]).toMatchObject({ proteinWeight: 120, carbWeight: 135, vegWeight: 80 });
  expect(snapshot.entries[0].selectedMeals[0].weight).toBe(calculate().selectedMeals[0].weight);
  expect(snapshot.entries[0].formulaVersion).toBeTruthy();
  expect(snapshot.entries[0].nutritionResolvedAt).toBeTruthy();
});

test('PDF and Word retain calculated quantities and dates with the original simple layout', async () => {
  const entry = { ...calculate({}, [{ ...meal, quantity: 2 }]), deliveryDates: [date], nutritionResolvedAt: '2026-10-20T08:00:00Z' };
  entry.selectedMeals[0].flags.macroCapped = true;
  const tables = [], texts = [];
  const doc = {
    internal: { pageSize: { getWidth: () => 210, getHeight: () => 297 } },
    splitTextToSize: (text) => [text], getTextWidth: (text) => text.length * 2,
    getNumberOfPages: () => 1, text: (text) => texts.push(String(text)), save: jest.fn(),
  };
  ['addPage', 'roundedRect', 'setFillColor', 'setFont', 'setFontSize', 'setPage', 'setTextColor'].forEach((method) => { doc[method] = () => {}; });
  const helpers = {
    getDateKey: (value) => String(value).slice(0, 10), formatDateLabel: (value) => value,
    getMealLabel: (value) => ({ mealType: value.mealType, mealName: value.mealName }),
    mealRemarkText: (value) => kitchenMealWarnings(value).join(' | '),
    exclusionsText: () => 'None', formatAddress: () => 'Fixture address',
    parseDeliveryHour: () => 999, formatDeliveryHourLabel: () => '',
    loadJsPDF: async () => ({ default: function FixturePDF() { return doc; } }),
    loadAutoTable: async () => ({ default: (_doc, options) => { tables.push(options.body); doc.lastAutoTable = { finalY: 160 }; } }),
  };
  expect((await downloadCustomerPaperPdf({ entry, fromKey: date, toKey: date, helpers })).ok).toBe(true);
  expect(tables[0]).toHaveLength(2);
  expect(tables[0][0]).toHaveLength(5);
  expect(tables[0][0].slice(2)).toEqual([`${entry.selectedMeals[0].proteinWeight}g`, `${entry.selectedMeals[0].carbWeight}g`, '80g']);
  expect(texts.join(' ')).not.toContain(entry.formulaVersion);
  expect(texts.join(' ')).not.toContain('Nutrition checked');
  expect(texts.join(' ')).toContain(date);
  const originalBlob = global.Blob;
  const originalCreate = URL.createObjectURL, originalRevoke = URL.revokeObjectURL;
  let html;
  global.Blob = class FixtureBlob { constructor(parts) { html = parts.join(''); } };
  URL.createObjectURL = () => 'blob:fixture'; URL.revokeObjectURL = () => {};
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  jest.useFakeTimers();
  try {
    expect(downloadCustomerPaperWord({ entry, fromKey: date, toKey: date, helpers }).ok).toBe(true);
    expect(html).not.toContain('capped');
    expect(html).not.toContain('<th>Remark</th>');
    expect(html).not.toContain(entry.formulaVersion);
    expect(html).not.toContain(entry.nutritionResolvedAt);
    expect(html).toContain(`<td>${entry.selectedMeals[0].proteinWeight}g</td>`);
    expect((html.match(/Fixture<\/td>/g) || [])).toHaveLength(2);
    jest.runOnlyPendingTimers();
  } finally {
    global.Blob = originalBlob; URL.createObjectURL = originalCreate; URL.revokeObjectURL = originalRevoke;
    click.mockRestore(); jest.useRealTimers();
  }
});


test('kitchen accepts the email-resolved renewal instead of requiring a stale saved ID', async () => {
  const api = { get: jest.fn().mockResolvedValue({ data: { success: true, data: {
    subscription_id: 'renewed', plan_name: 'Custom', macros: { carbohydrates: 100, protein: 120, fat: 40 }
  } } }) };
  const [result] = await enrichSelectionsWithNutrition(api, [{ ...customer, matterSubscriptionId: 'stale' }], { current: new Map() });
  expect(result.nutritionStatus).toBe('resolved');
  expect(result.matterSourceSubscriptionId).toBe('renewed');
  expect(result.targetMacros).toEqual({ C: 100, P: 120, F: 40 });
  const [withoutEmail] = await enrichSelectionsWithNutrition(api, [{ matterSubscriptionId: 'stale' }], { current: new Map() });
  expect(withoutEmail.nutritionStatus).toBe('failed');
});


test('paper and counting exclude customers absent from the active date roster and locally skipped days', () => {
  const entry = { email: customer.email, matterSubscriptionId: 'old', matterSourceSubscriptionId: 'renewed' };
  const roster = [{ subscription_id: 'renewed', email: customer.email }];
  expect(hasKitchenDeliveryOnDate(entry, [], '2026-10-22')).toBe(false);
  expect(hasKitchenDeliveryOnDate(entry, roster, '2026-10-23')).toBe(true);
  expect(hasKitchenDeliveryOnDate({ ...entry, skippedDays: [{ date: '2026-10-23' }] }, roster, '2026-10-23')).toBe(true);
  expect(hasKitchenDeliveryOnDate(entry, [{ subscription_id: 'old', email: customer.email }], date)).toBe(false);
});

test('missing or partial active delivery rosters cannot produce kitchen quantities', () => {
  for (const response of [null, { success: false, data: [] }, { success: true, complete: false, data: [] }, { success: true }]) {
    expect(() => verifiedKitchenRoster(response)).toThrow('incomplete');
  }
  expect(verifiedKitchenRoster({ success: true, data: [] })).toEqual([]);
});

test('paper snapshot retains meals only on dates with an active Matter delivery', async () => {
  const day1 = '2026-10-22', day2 = '2026-10-23';
  const api = {
    post: async () => ({ data: { success: true, preparation: 'completed' } }),
    get: async (path, options) => {
      if (path.endsWith('/selections')) return { data: { success: true, data: [{ ...customer, selectedMeals: [{ ...meal, date: day1 }, { ...meal, date: day2 }] }] } };
      if (path.includes('kitchen-inputs')) return { data: { success: true, data: { plan_name: 'Custom', macros: { carbohydrates: 38, protein: 32, fat: 10 }, active_delivery_dates: [day2] } } };
      if (path.includes('delivery-on-date')) return { data: { success: true, data: options.params.date === day2 ? [{ email: customer.email, meal_frequency: 1 }] : [] } };
      return { data: { success: true, data: {} } };
    }
  };
  expect((await loadKitchenSnapshot(api, 'menu', [day1])).entries).toEqual([]);
  const snapshot = await loadKitchenSnapshot(api, 'menu', [day1, day2]);
  expect(snapshot.entries).toHaveLength(1);
  expect(snapshot.entries[0].selectedMeals.map(m => m.date)).toEqual([day2]);
  expect(snapshot.entries[0].deliveryDates).toEqual([day2]);
});


test('a failed Matter lookup exposes the specific reason on the incomplete customer', async () => {
  const api = { get: async () => { throw { response: { data: { message: 'Matter customer and subscription links conflict.' } } }; } };
  const [entry] = await enrichSelectionsWithNutrition(api, [customer], { current: new Map() });
  expect(calculateKitchenListEntry({ customer: entry, selectedMeals: [meal] }).inputErrors).toContain('Matter customer and subscription links conflict.');
});


test('export reuses its fresh preparation roster instead of running a second Matter sweep', async () => {
  const nutrition = { subscription_id: 'source-fixture', customer_name: 'Fixture', meal_frequency: 1, snacks_per_day: 0, breakfast_included: false, exclusions: [], customer_email: customer.email, source_fetched_at: new Date().toISOString(), delivery_address_resolution: { status: 'resolved', reason: 'dated', entry: { date }, address: { id: 'fixture' } }, plan_name: 'Custom', macros: { carbohydrates: 38, protein: 32, fat: 10 }, active_delivery_dates: [date] };
  const api = {
    post: async () => ({ data: { success: true, preparation: 'completed', data: { kitchenInputs: [nutrition], kitchenRoster: [{ subscription_id: 'source-fixture', email: customer.email, meal_frequency: 1 }], rosterComplete: true } } }),
    get: jest.fn(async (path) => {
      if (path.endsWith('/selections')) return { data: { success: true, data: [{ ...customer, selectedMeals: [meal] }] } };
      if (path.includes('/matter/')) throw new Error('Duplicate Matter read');
      return { data: { success: true, data: {} } };
    }),
  };
  const snapshot = await loadKitchenSnapshot(api, 'menu', [date]);
  expect(snapshot.entries).toHaveLength(1);
  expect(snapshot.entries[0].selectedMeals[0].weight).toBe(calculate().selectedMeals[0].weight);
  expect(api.get.mock.calls.some(([path]) => path.includes('/matter/'))).toBe(false);
});

test('date-range PDF and Word papers retain each date destination and delivery window', async () => {
  const next = '2026-10-21';
  const nutritionFor = day => ({ subscription_id: 'dated-fixture', customer_name: 'Fixture', meal_frequency: 1,
    snacks_per_day: 0, breakfast_included: false, exclusions: [], customer_email: customer.email,
    source_fetched_at: new Date().toISOString(), active_delivery_dates: [date, next],
    plan_name: 'Custom', macros: { carbohydrates: 38, protein: 32, fat: 10 },
    delivery_address_resolution: { status: 'resolved', entry: { date: day }, address: { building: day === date ? 'Office' : 'Villa' } },
    delivery_window: { label: day === date ? 'By 5 AM' : 'By 7 AM' } });
  const api = {
    post: async (_path, body) => {
      const input = nutritionFor(body.date);
      return { data: { success: true, preparation: 'completed', data: { kitchenInputs: [input], rosterComplete: true,
        kitchenRoster: [{ subscription_id: input.subscription_id, email: customer.email, meal_frequency: 1,
          address_resolution: input.delivery_address_resolution, delivery_window: input.delivery_window }] } } };
    },
    get: async path => {
      if (path.endsWith('/selections')) return { data: { success: true, data: [{ ...customer, selectedMeals: [meal, { ...meal, date: next }] }] } };
      if (path.includes('/matter/')) throw new Error('No second provider sweep');
      return { data: { success: true, data: {} } };
    },
  };
  const { entries: [entry] } = await loadKitchenSnapshot(api, 'menu', [date, next]);
  const texts = [];
  const doc = new Proxy({ internal: { pageSize: { getWidth: () => 210, getHeight: () => 297 } },
    splitTextToSize: value => [value], getTextWidth: value => value.length, getNumberOfPages: () => 2,
    text: value => texts.push(String(value)),
  }, { get: (target, key) => target[key] || (() => {}) });
  const helpers = { getDateKey: value => String(value).slice(0, 10), formatDateLabel: value => value,
    getMealLabel: value => ({ mealType: value.mealType, mealName: value.mealName }),
    exclusionsText: () => 'None', formatAddress: address => address?.building || '',
    parseDeliveryHour: label => Number(label?.match(/\d+/)?.[0]) || 999, formatDeliveryHourLabel: hour => `${hour} AM`,
    loadJsPDF: async () => ({ default: function FixturePDF() { return doc; } }),
    loadAutoTable: async () => ({ default: () => { doc.lastAutoTable = { finalY: 160 }; } }) };
  await downloadCustomerPaperPdf({ entry, fromKey: date, toKey: next, helpers });
  expect(texts).toEqual(expect.arrayContaining(['Address: Office', 'Address: Villa', 'By 5 AM', 'By 7 AM']));
  const originalBlob = global.Blob, originalCreate = URL.createObjectURL, originalRevoke = URL.revokeObjectURL;
  let html;
  global.Blob = class FixtureBlob { constructor(parts) { html = parts.join(''); } };
  URL.createObjectURL = () => 'blob:fixture'; URL.revokeObjectURL = () => {};
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  jest.useFakeTimers();
  try {
    downloadCustomerPaperWord({ entry, fromKey: date, toKey: next, helpers });
    expect(html.match(/Address: Office/g)).toHaveLength(1); expect(html.match(/Address: Villa/g)).toHaveLength(1);
    expect(html.match(/By 5 AM/g)).toHaveLength(1); expect(html.match(/By 7 AM/g)).toHaveLength(1);
    entry.deliveryProfilesByDate[next].deliveryAddressStatus = 'unresolved';
    expect(() => downloadCustomerPaperWord({ entry, fromKey: date, toKey: next, helpers })).toThrow('2026-10-21 is unresolved');
    await expect(downloadCustomerPaperPdf({ entry, fromKey: date, toKey: next, helpers })).rejects.toThrow('2026-10-21 is unresolved');
    jest.runOnlyPendingTimers();
  } finally {
    global.Blob = originalBlob; URL.createObjectURL = originalCreate; URL.revokeObjectURL = originalRevoke;
    click.mockRestore(); jest.useRealTimers();
  }
});

test('a cached single-date preparation still sends its production date to the kitchen fallback', async () => {
  const input = { subscription_id: 'cached-fixture', customer_name: 'Fixture', meal_frequency: 1,
    snacks_per_day: 0, breakfast_included: false, exclusions: [], customer_email: customer.email,
    active_delivery_dates: [date], plan_name: 'Custom', macros: { carbohydrates: 38, protein: 32, fat: 10 },
    delivery_address_resolution: { status: 'resolved', entry: { date }, address: { building: 'Dated fallback office' } },
    delivery_window: { label: 'By 7 AM' } };
  const api = { post: async () => ({ data: { success: true, preparation: 'completed', cached: true } }),
    get: jest.fn(async (path, options) => {
      if (path.endsWith('/selections')) return { data: { success: true, data: [{ ...customer, selectedMeals: [meal] }] } };
      if (path.includes('kitchen-inputs')) {
        expect(options.params.date).toBe(date);
        return { data: { success: true, data: input } };
      }
      if (path.includes('delivery-on-date')) return { data: { success: true, data: [{ subscription_id: input.subscription_id, email: customer.email, meal_frequency: 1 }] } };
      return { data: { success: true, data: {} } };
    }) };
  const { entries: [entry] } = await loadKitchenSnapshot(api, 'menu', [date]);
  expect(entry.deliveryProfilesByDate[date].deliveryAddress.building).toBe('Dated fallback office');
});
