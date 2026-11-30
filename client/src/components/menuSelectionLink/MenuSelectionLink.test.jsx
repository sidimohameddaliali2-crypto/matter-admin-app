import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import api from '../../utils/publicMenuApi';
import MenuSelectionLink, { buildRealModel, expandSaturdaySkips } from './MenuSelectionLink';
import { allergenMatchesAny } from '../../constants/exclusionList';
import { evaluateComponentSelection } from '../../constants/componentSelectionRules';
import { kitchenMealChanges, kitchenMealWarnings } from '../../utils/kitchenIntegrity';

jest.mock('../../utils/publicMenuApi', () => ({ get: jest.fn(), post: jest.fn() }));

test('reopening the menu keeps saved Wednesday, Friday and Saturday skips visible alongside active deliveries', () => {
  const dates = ['2099-10-21', '2099-10-22', '2099-10-23', '2099-10-24'];
  const model = buildRealModel({ meals: dates.map((date) => ({ date, mealType: 'main', items: [] })) }, {
    weekend: false,
    deliveryDates: ['2099-10-22'],
    skippedDays: ['2099-10-21', '2099-10-23', '2099-10-24'].map((date) => ({ date, pauseStatus: 'success' })),
  });
  expect(model.dayKeys).toEqual(dates);
});

test('allergen checking includes declared categories and hidden sauce, portion and garnish ingredients', () => {
  const model = buildRealModel({ meals: [{ date: '2099-10-21', mealType: 'main', items: [{
    _id: 'meal', mealName: 'Fixture', allergens: ['Dairy'],
    portionIngredients: [{ name: 'Whole Milk', visible: false }],
    sauceIngredients: [{ name: 'Peanut Butter', visible: false }],
    garnish: 'Sesame',
  }] }] }, { deliveryDates: ['2099-10-21'] });
  const terms = model.meals[0].allergenMatchTokens;
  expect(allergenMatchesAny('Milk', terms)).toBe(true);
  expect(allergenMatchesAny('Peanuts', terms)).toBe(true);
  expect(allergenMatchesAny('Sesame', terms)).toBe(true);
  expect(model.meals[0].proteinText).not.toContain('Whole Milk');
});

test('Saturday includes an eligible Sunday across menu or month boundaries; Sunday alone does not include Saturday', () => {
  const dates = ['2026-10-31', '2026-11-01'];
  expect(expandSaturdaySkips(['2026-10-31'], dates)).toEqual(dates);
  expect(expandSaturdaySkips(['2026-11-01'], dates)).toEqual(['2026-11-01']);
  expect(expandSaturdaySkips(['2026-10-31', '2026-11-01'], dates)).toEqual(dates);
  expect(expandSaturdaySkips(['2026-10-31'], ['2026-10-31'])).toEqual(['2026-10-31']);
});


const DELIVERY_DATE = '2099-10-21';

test('a menu-load failure offers a retry and abandons the previous request', async () => {
  api.get.mockRejectedValueOnce(Object.assign(new Error('Timed out'), { code: 'ECONNABORTED' }));
  await act(async () => root.render(<MenuSelectionLink token="fixture-token" />));
  expect(node.textContent).toContain('Please check your connection and try again');
  const firstRequest = api.get.mock.calls[0][1];
  expect(firstRequest.timeout).toBe(45000);
  api.get.mockResolvedValueOnce({data:{data:{title:'Recovered menu',meals:[]}}});
  await click(button('Try again'));
  expect(node.textContent).toContain('Recovered Menu');
  expect(api.get).toHaveBeenCalledTimes(2);
  expect(firstRequest.signal.aborted).toBe(true);
});
const privateComponent = (id, type, exclusions = [], name = id) => ({ id, type, name, exclusions, notes: 'Internal kitchen note' });
const cycleItem = (components, extra = {}) => ({
  _id: 'private-item', mealName: 'Private fixture meal', mealType: 'main', proteinSource: 'Chicken portion', carbs: 'Rice name', veg: 'Vegetable name', sauce: 'Sauce name',
  intolerances: '', allergens: [],
  cycleMeal: { id: 'cycle-meal', name: 'Private fixture meal', mealKind: 'Main meal', carbCombined: 'No', components }, ...extra,
});
const modelFor = item => buildRealModel({ meals: [{ date: DELIVERY_DATE, mealType: item.mealType, items: [item] }] }, { deliveryDates: [DELIVERY_DATE] });

test('private salad and dressing flags participate in allergy checks without changing menu labels or visible tags', () => {
  const item = cycleItem([privateComponent('portion','Protein'),privateComponent('salad','Salad',['Mushroom']),privateComponent('dressing','Sauce 2',['Nuts'])]);
  const rendered = modelFor(item).meals[0];
  expect(rendered.proteinText).toBe('Chicken Portion');expect(rendered.carbText).toBe('Rice Name');expect(rendered.vegText).toBe('Vegetable Name');
  expect(rendered.allergens).toEqual([]);expect(rendered.dietTags).toEqual([]);
  expect(rendered.sub).not.toContain('Internal kitchen note');
  expect(allergenMatchesAny('Nuts', rendered.allergenMatchTokens)).toBe(true);
  expect(rendered.carbText+rendered.vegText).not.toMatch(/Mushroom|Nuts/);
});

let node, root, scroll;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  scroll = jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
  node=document.createElement('div');document.body.appendChild(node);root=createRoot(node);
  api.get.mockReset();api.post.mockReset();
});
afterEach(() => {act(()=>root.unmount());node.remove();scroll.mockRestore();});
const button = (text, scope = node) => [...scope.querySelectorAll('button')].find(element => element.textContent.trim() === text);
const click = async element => {expect(element).toBeDefined();await act(async()=>element.click());};
const card = (name = 'Private Fixture Meal') => [...node.querySelectorAll('div')].find(element => element.textContent === name).closest('.card');
const setText = async (input, value) => act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});
const signIn = async (item, profile = {}, menuOverrides = {}) => {
  const menu={_id:'menu-private',title:'Saved menu',startDate:DELIVERY_DATE,endDate:DELIVERY_DATE,meals:[{date:DELIVERY_DATE,mealType:item.mealType,items:[item]}],...menuOverrides};
  api.get.mockImplementation(async url=>({data:{success:true,data:url.includes('/share/')?menu:{
    firstName:'Test',lastName:'Subscriber',email:'subscriber@example.invalid',matterCustomerId:'customer',subscriptionId:'subscription',mealPerDay:1,
    allergies:[],allergiesAvailable:true,exclusionsAvailable:true,deliveryDates:[DELIVERY_DATE],mealExclusion:'', ...profile,
  }}}));
  api.post.mockResolvedValue({data:{success:true,pauseResults:[]}});
  await act(async()=>root.render(<MenuSelectionLink token="private-real-token"/>));
  await setText(node.querySelector('#msl-email'),'subscriber@example.invalid');await click(button('Continue'));
  expect(node.textContent).toContain('Sign out');
};

test('a portion preference warns and allows keeping the meal without changing saved identity', async () => {
  await signIn(cycleItem([privateComponent('portion','Protein',['Coriander'])]),{mealExclusion:'Coriander'});
  expect(button('+',card()).disabled).toBe(false);
  await act(async()=>[...card().querySelectorAll('div')].find(element=>element.textContent==='Private Fixture Meal').click());
  expect(button('Keep selection').disabled).toBe(false);
  await click(button('Keep selection'));await click(button('Submit my week'));
  expect(api.post).toHaveBeenCalledTimes(1);
  const saved=api.post.mock.calls[0][1].selections[0];
  expect(saved).toMatchObject({mealName:'Private fixture meal',preferenceConflict:['Coriander'],exclusionConflict:[],keptCarbConflict:[],keptVegConflict:[]});
  expect(saved.carbVegAction).toBeUndefined();expect(saved.carbVegPreference).toBeUndefined();
});

test.each([
  ['Fish category', () => cycleItem([], { portionType: 'fish' })],
  ['shrimp component tag', () => cycleItem([privateComponent('portion', 'Protein', ['SHRIMPS'])])],
  ['meal-level Seafood tag', () => cycleItem([], { allergens: ['SEAFOOD'] })],
  ['recipe-level seafood tag', () => {
    const item = cycleItem([]);
    item.cycleMeal.exclusions = ['All Fish'];
    return item;
  }],
])('All Seafood warns before adding a dish with a %s', async (_label, makeItem) => {
  await signIn(makeItem(), { mealExclusion: 'All Seafood' });
  await click(button('+', card()));
  expect(node.querySelector('.dialog-title').textContent).toContain('This meal includes');
  expect(button('Replace with another')).toBeDefined();
  expect(api.post).not.toHaveBeenCalled();
  await click(button('Keep selection'));
  await click(button('Submit my week'));
  expect(api.post.mock.calls[0][1].selections[0].preferenceConflict).toEqual(['All Seafood']);
});

test('a seafood tag repeated at meal level still offers a carb replacement when the conflict is in the carb', async () => {
  await signIn(cycleItem([privateComponent('carb', 'Carb', ['SHRIMPS'])], { allergens: ['Seafood'] }),
    { mealExclusion: 'All Sea Food' });
  await click(button('+', card()));
  await click(button('Replace it'));
  await click(button('Submit my week'));
  expect(api.post.mock.calls[0][1].selections[0]).toMatchObject({ carbVegAction: 'replace', carbConflict: ['SHRIMPS'] });
});

test('Legumes warns when chickpeas appear only in the menu dish name', async () => {
  await signIn(cycleItem([], { mealName: 'CHICKEN WITH CHICKPEAS' }), { mealExclusion: 'Legumes' });
  await click(button('+', card('Chicken With Chickpeas')));
  expect(node.querySelector('.dialog-title').textContent).toContain('Legumes');
  await click(button('Keep selection'));
  await click(button('Submit my week'));
  expect(api.post.mock.calls[0][1].selections[0].preferenceConflict).toEqual(['Legumes']);
});

test('Legumes offers a vegetable replacement when the side has Kenya beans', async () => {
  await signIn(cycleItem([privateComponent('veg', 'Vegetable', [], 'Kenya Beans')]), { mealExclusion: 'Legumes' });
  await click(button('+', card()));
  await click(button('Replace it'));
  await click(button('Submit my week'));
  expect(api.post.mock.calls[0][1].selections[0]).toMatchObject({ carbVegAction: 'replace', vegConflict: ['Kenya Beans'] });
});

test('a saved Saturday skip leaves a new Sunday delivery selectable', async () => {
  const item = cycleItem([privateComponent('portion', 'Protein')]);
  const saturday = '2099-10-24', sunday = '2099-10-25';
  await signIn(item, {
    weekend: true, deliveryDates: [sunday], skippedDays: [{ date: saturday, pauseStatus: 'success' }],
  }, {
    startDate: saturday, endDate: sunday,
    meals: [saturday, sunday].map(date => ({ date, mealType: 'main', items: [item] })),
  });
  await click(button('Save and go to next day'));
  expect(node.textContent).not.toContain('You skipped this day');
  await click(button('+', card()));
  await click(button('Submit my week'));
  expect(api.post.mock.calls[0][1].dates).toEqual([saturday]);
});

test.each(['portion','mixed'])('restored %s preference conflicts can submit with computed warning flags', async scenario => {
  const components=scenario==='portion'?[privateComponent('portion','Protein',['Coriander'])]:[privateComponent('portion','Protein'),privateComponent('carb','Carb',['Coriander']),privateComponent('veg','Vegetable')];
  const item=cycleItem(components);if(scenario==='mixed')item.cycleMeal.carbCombined='Yes';
  await signIn(item,{mealExclusion:'Coriander',hasSubmittedForRequestedMenu:true,selectedMeals:[{date:DELIVERY_DATE,mealType:'main',menuItemId:'private-item',quantity:1}]});
  await click(button('Submit my week'));
  expect(api.post).toHaveBeenCalledTimes(1);expect(api.post.mock.calls[0][1].selections[0].preferenceConflict).toContain('Coriander');
  expect(api.post.mock.calls[0][1].selections[0].carbVegAction).toBeUndefined();
});

test('separate carb and vegetable conflicts retain existing messages and submit replacement flags', async () => {
  await signIn(cycleItem([privateComponent('portion','Protein'),privateComponent('carb','Carb',['Coriander']),privateComponent('veg','Vegetable',['Mushroom'])]),{mealExclusion:'Coriander; Mushroom'});
  await click(button('+',card()));
  expect(node.querySelector('.dialog-title').textContent).toContain('This meal includes');
  expect(button('Replace it')).toBeDefined();expect(button('Keep as is').disabled).toBe(false);
  await click(button('Replace it'));await click(button('Submit my week'));
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(api.post.mock.calls[0][1].selections[0]).toMatchObject({carbVegAction:'replace',carbConflict:['Coriander'],vegConflict:['Mushroom']});
});

test.each(['main', 'breakfast'])('fixed %s offers a whole-meal choice and never submits carb or veg swaps', async mealType => {
  const item = cycleItem([privateComponent('portion', 'Protein'), privateComponent('carb', 'Carb', ['Dairy']), privateComponent('veg', 'Vegetable', ['Mushroom'])], { mealType });
  item.cycleMeal.isFixedMeal = true; item.cycleMeal.mealKind = mealType === 'breakfast' ? 'Breakfast' : 'Main meal';
  await signIn(item, { mealExclusion: 'Dairy; Mushroom' }); await click(button('+', card()));
  expect(button('Replace it')).toBeUndefined(); expect(button('Keep as is')).toBeUndefined();
  expect(button('Replace with another')).toBeDefined(); await click(button('Keep selection'));
  await click(button('Submit my week'));
  const saved = api.post.mock.calls[0][1].selections[0];
  expect(saved.carbVegAction).toBeUndefined(); expect(saved.carbVegPreference).toBeUndefined();
  expect(saved.carbConflict).toEqual([]); expect(saved.vegConflict).toEqual([]);
  expect(saved.preferenceConflict).toEqual(['Dairy', 'Mushroom']);
});

test('fixed salad dressing remains private and cannot generate a vegetable replacement', async () => {
  const item = cycleItem([privateComponent('portion', 'Protein'), privateComponent('salad', 'Salad'), privateComponent('dressing', 'Sauce 2', ['Mushroom'])]);
  item.cycleMeal.isFixedMeal = true; item.cycleMeal.isSaladBase = true;
  await signIn(item, { mealExclusion: 'Mushroom' });
  expect(card().textContent).not.toContain('Mushroom'); await click(button('+', card()));
  expect(node.querySelector('.dialog')).toBeNull(); await click(button('Submit my week'));
  const saved = api.post.mock.calls[0][1].selections[0];
  expect(saved.carbVegAction).toBeUndefined(); expect(saved.vegConflict).toEqual([]);
  expect(saved.preferenceConflict).toEqual(['Mushroom']);
});

test.each(['salad','dressing'])('a private %s conflict adds silently and submits the replace-veg flag', async source => {
  const components=[privateComponent('portion','Protein'),privateComponent('salad','Salad',source==='salad'?['Mushroom']:[]),privateComponent('dressing','Sauce 2',source==='dressing'?['Mushroom']:[])];
  const item=cycleItem(components);item.cycleMeal.isSaladBase=true;
  await signIn(item,{mealExclusion:'Mushroom'});
  expect(card().textContent).not.toContain('Mushroom');expect(card().textContent).not.toContain('Against your plan');
  await click(button('+',card()));expect(node.querySelector('.dialog')).toBeNull();
  await click(button('Submit my week'));
  expect(api.post.mock.calls[0][1].selections[0]).toMatchObject({carbVegAction:'replace',vegConflict:['Mushroom'],needsSauceChange:false});
});

test('private salad-sauce allergens still hard-block through the real customer flow', async () => {
  const item=cycleItem([privateComponent('portion','Protein'),privateComponent('salad','Salad'),privateComponent('dressing','Sauce 2',['Nuts'])]);item.cycleMeal.isSaladBase=true;
  await signIn(item,{allergies:['Nuts']});expect(card().textContent).toContain('Blocked · allergen');expect(button('+',card())).toBeUndefined();
  await click(button('Ask customer service',card()));expect(node.querySelector('.dialog-title').textContent).toBe('Contains Nuts');
  expect(api.post).not.toHaveBeenCalled();
});

test('a breakfast with no sauce or garnish remains selectable and submits normally', async () => {
  const item=cycleItem([privateComponent('breakfast','Breakfast')],{mealType:'breakfast',proteinSource:'Breakfast portion',carbs:'',veg:'',sauce:''});item.cycleMeal.mealKind='Breakfast';
  await signIn(item);await click(button('+',card()));await click(button('Submit my week'));
  expect(api.post).toHaveBeenCalledTimes(1);expect(api.post.mock.calls[0][1].selections[0]).toMatchObject({mealType:'breakfast',needsSauceChange:false,needsGarnishChange:false});
});


test('only carb and ordinary veg names gain title-cased w/ exclusion labels without changing checked data', () => {
  const item = cycleItem([
    privateComponent('p', 'Protein', ['DAIRY']),
    privateComponent('c', 'Carb', ['GLUTEN', 'Dairy', 'GLUTEN']),
    privateComponent('v', 'Vegetable', ['RAW ONION', 'CORIANDER']),
    privateComponent('s', 'Sauce', ['NUTS']),
  ]);
  const before = JSON.parse(JSON.stringify(item));
  const rules = evaluateComponentSelection(item, ['Raw Onion', 'Gluten']);
  const meal = modelFor(item).meals[0];
  expect(meal.proteinText).toBe('Chicken Portion');
  expect(meal.carbText).toBe('Rice Name (w/ Gluten, Dairy)');
  expect(meal.vegText).toBe('Vegetable Name (w/ Raw Onion, Coriander)');
  expect(meal.sauceText).toBe('Sauce Name');
  expect(item).toEqual(before);
  expect(item.carbIngredients).toBeUndefined(); expect(item.vegIngredients).toBeUndefined();
  expect(evaluateComponentSelection(item, ['Raw Onion', 'Gluten'])).toEqual(rules);
  expect(rules.flags).toMatchObject({ carbVegAction: 'replace', carbConflict: ['GLUTEN'], vegConflict: ['RAW ONION'] });
});

test('empty exclusions and legacy hidden ingredients do not create w/ labels', () => {
  const item = cycleItem([privateComponent('c','Carb'),privateComponent('v','Vegetable')], { carbIngredients: [{name:'Hidden ingredient',visible:false}] });
  const meal = modelFor(item).meals[0];
  expect(meal.carbText).toBe('Rice Name'); expect(meal.vegText).toBe('Vegetable Name');
});


test('customer title and component casing is display-only; original uppercase identity is submitted', async () => {
  const item=cycleItem([privateComponent('p','Protein')], {mealName:'PHILLY SHREDDED CHICKEN',proteinSource:'PHILLY CHICKEN',carbs:'MASHED POTATO',veg:'CAULIFLOWER,CARROT'});
  await signIn(item);
  expect(node.textContent).toContain('Philly Shredded Chicken');
  expect(node.textContent).toContain('Philly Chicken');
  expect(node.textContent).toContain('Mashed Potato');
  expect(node.textContent).toContain('Cauliflower,Carrot');
  const mealCard=[...node.querySelectorAll('div')].find(el=>el.textContent==='Philly Shredded Chicken').closest('.card');
  await click(button('+',mealCard));await click(button('Submit my week'));
  expect(api.post.mock.calls[0][1].selections[0].mealName).toBe('PHILLY SHREDDED CHICKEN');
});


test('Keep as is is enabled for carb/veg preferences and saves the kept choice', async () => {
  await signIn(cycleItem([privateComponent('p','Protein'),privateComponent('c','Carb',['Dairy']),privateComponent('v','Vegetable',['Dairy'])]),{mealExclusion:'Dairy',mealPerDay:2});
  await click(button('+',card()));
  expect(button('Keep as is').disabled).toBe(false);
  expect(node.querySelector('.dialog-body').textContent).not.toContain('Dairy, Dairy');
  await click(button('Keep as is'));await click(button('+',card()));await click(button('Submit my week'));
  const saved=api.post.mock.calls[0][1].selections[0];
  expect(saved).toMatchObject({quantity:2,carbVegAction:'kept',carbVegPreference:'kept',carbConflict:[],vegConflict:[],keptCarbConflict:['Dairy'],keptVegConflict:['Dairy'],exclusionConflict:[],preferenceConflict:['Dairy']});
  expect(kitchenMealChanges(saved)).toBe('');
  expect(kitchenMealWarnings(saved)).toEqual([]);
});

test('a saved Keep as is preference survives reopening and submitting again', async () => {
  await signIn(cycleItem([privateComponent('p','Protein'),privateComponent('c','Carb',['Dairy'])]),{mealExclusion:'Dairy',hasSubmittedForRequestedMenu:true,selectedMeals:[{date:DELIVERY_DATE,mealType:'main',menuItemId:'private-item',quantity:1,carbVegPreference:'kept',carbVegAction:'kept'}]});
  await click(button('Submit my week'));
  expect(api.post.mock.calls[0][1].selections[0]).toMatchObject({carbVegAction:'kept',carbVegPreference:'kept'});
});

test('keeping a public carb conflict still silently replaces a private salad dressing conflict', async () => {
  const item=cycleItem([privateComponent('p','Protein'),privateComponent('c','Carb',['Dairy']),privateComponent('v','Salad'),privateComponent('s','Sauce 2',['Dairy'])]);item.cycleMeal.isSaladBase=true;
  await signIn(item,{mealExclusion:'Dairy'});await click(button('+',card()));await click(button('Keep as is'));await click(button('Submit my week'));
  expect(api.post.mock.calls[0][1].selections[0]).toMatchObject({carbVegPreference:'kept',carbVegAction:'replace',carbConflict:[],vegConflict:['Dairy']});
});


test.each([['2099-10-21',false],['2026-11-13',true],['2026-11-14',false],[null,false],['2026-11-09',false]])('Renew button depends on remaining subscription days, not menu dates (%s)', async (end, visible) => {
  const clock=jest.spyOn(Date,'now').mockReturnValue(new Date('2026-11-10T08:00:00Z').getTime());
  try {
    await signIn(cycleItem([privateComponent('p','Protein')]), {cycleEndDate:end});
    if(end===DELIVERY_DATE)expect([...node.querySelectorAll('a')].some(a=>a.textContent.trim()==='Renew')).toBe(false);
    await click(button('+',card()));await click(button('Submit my week'));
    expect(api.post).toHaveBeenCalledTimes(1);
    const renewal=[...node.querySelectorAll('a')].find(a=>a.textContent.trim()==='Renew my subscription');
    expect(Boolean(renewal)).toBe(visible);
  } finally { clock.mockRestore(); }
});

test('a Sunday restored by a Matter admin is not implicitly skipped again by a saved Saturday', () => {
  const dates = ['2026-11-14', '2026-11-15'];
  expect(expandSaturdaySkips([dates[0]], dates, [dates[1]])).toEqual([dates[0]]);
  // A fresh explicit Sunday skip is still permitted.
  expect(expandSaturdaySkips(dates, dates, [dates[1]])).toEqual(dates);
});


test.each([false, undefined])('unknown Matter allergy availability (%s) blocks meal selection until retry succeeds', async allergiesAvailable => {
  const item = cycleItem([privateComponent('portion', 'Protein')]);
  await signIn(item, { allergiesAvailable });
  expect(node.textContent).toContain('Allergy information unavailable');
  expect(button('Submit my week')).toBeUndefined();
  expect(button('+')).toBeUndefined();
  expect(api.post).not.toHaveBeenCalled();
  api.get.mockResolvedValue({ data: { success: true, data: { firstName: 'Test', email: 'subscriber@example.invalid', allergies: [], allergiesAvailable: true, exclusionsAvailable: true, mealExclusion: '', deliveryDates: [DELIVERY_DATE], mealPerDay: 1 } } });
  await click(button('Try again'));
  expect(node.textContent).not.toContain('Allergy information unavailable');
  expect(button('+', card())).toBeDefined();
});

test('Matter milk allergy blocks butter hidden in recipe ingredients', async () => {
  await signIn(cycleItem([privateComponent('portion', 'Protein')], { sauceIngredients: [{ name: 'Butter', visible: false }] }), { allergies: ['Milk'] });
  expect(card().textContent).toContain('allergen');
  expect(button('+', card())).toBeUndefined();
  expect(api.post).not.toHaveBeenCalled();
});


test('a week crossing renewal allows two current meals then three upcoming meals', async () => {
  const nextDate = '2099-10-22';
  const current = cycleItem([privateComponent('p','Protein')]);
  const upcoming = { ...current, _id: 'future-item', itemDate: nextDate };
  const plan = (subscriptionId, mealPerDay) => ({ subscriptionId, mealPerDay, mealPlan: subscriptionId, allergies: [], allergiesAvailable: true, exclusionsAvailable: true, mealExclusion: '' });
  await signIn(current, { mealPerDay: 2, deliveryDates: [DELIVERY_DATE, nextDate], plansByDate: {
    [DELIVERY_DATE]: plan('current', 2), [nextDate]: { ...plan('upcoming', 3), isUpcomingPlan: true },
  } }, { endDate: nextDate, meals: [{ date: DELIVERY_DATE, mealType: 'main', items: [current] }, { date: nextDate, mealType: 'main', items: [upcoming] }] });
  expect(node.textContent).toContain('2 meals');
  await click(button('+',card())); await click(button('+',card()));
  expect(button('+',card()).disabled).toBe(true);
  await click(button('Save and go to next day'));
  expect(node.textContent).toContain('3 meals');
  await click(button('+',card())); await click(button('+',card()));
  expect(button('+',card()).disabled).toBe(false);
  await click(button('+',card())); expect(button('+',card()).disabled).toBe(true);
  await click(button('Submit my week'));
  expect(api.post.mock.calls[0][1].selections.map(meal=>[meal.date,meal.quantity])).toEqual([[DELIVERY_DATE,2],[nextDate,3]]);
});

test.each([false, true])('saving an open day leaves the closed day alone (failed pause: %s)', async failedPause => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2099-10-19T10:00Z'));
  try {
    const nextDate = '2099-10-22';
    const closed = cycleItem([privateComponent('portion', 'Protein')]);
    const open = { ...closed, _id: 'open-item', itemDate: nextDate };
    await signIn(closed, {
      deliveryDates: [DELIVERY_DATE, nextDate], hasSubmittedForRequestedMenu: true,
      selectedMeals: failedPause ? [] : [{ date: DELIVERY_DATE, mealType: 'main', menuItemId: closed._id, quantity: 1, isAutoAssigned: true }],
      skippedDays: failedPause ? [{ date: DELIVERY_DATE, pauseStatus: 'failed' }] : [],
    }, { endDate: nextDate, meals: [{ date: DELIVERY_DATE, mealType: 'main', items: [closed] }, { date: nextDate, mealType: 'main', items: [open] }] });
    await click(button('+', card()));
    await click(button('Submit my week'));
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post.mock.calls[0][0]).toContain('/select-meals');
    expect(api.post.mock.calls[0][1].selections.map(meal => meal.date)).toEqual([nextDate]);
    expect(api.post.mock.calls[0][1].pauseDecisions).toBeUndefined();
  } finally {
    jest.useRealTimers();
  }
});

test('the dated upcoming allergy profile blocks a meal even when the current plan has no allergies', async () => {
  await signIn(cycleItem([privateComponent('p','Protein')], { sauceIngredients: [{ name: 'Butter', visible: false }] }), {
    plansByDate: { [DELIVERY_DATE]: { mealPerDay: 3, mealPlan: 'Upcoming', allergies: ['Milk'], allergiesAvailable: true, exclusionsAvailable: true, mealExclusion: '' } },
  });
  expect(card().textContent).toContain('allergen');
  expect(button('+',card())).toBeUndefined();
});


test.each([true, undefined])('only the allergy profiles of this menu delivery days gate selection (current flag: %s)', async allergiesAvailable => {
  await signIn(cycleItem([privateComponent('p','Protein')]), { allergiesAvailable,
    plansByDate: { [DELIVERY_DATE]: { mealPerDay: 2, allergies: [], allergiesAvailable: true, exclusionsAvailable: true, mealExclusion: '' },
      '2099-12-01': { mealPerDay: 3, allergies: [], allergiesAvailable: false } },
  });
  expect(node.textContent).not.toContain('Allergy information unavailable');
  expect(button('+',card())).toBeDefined();
});


test.each([false, undefined])('missing exclusion availability (%s) blocks selection instead of treating restrictions as empty', async exclusionsAvailable => {
  await signIn(cycleItem([privateComponent('p','Protein')]), { exclusionsAvailable });
  expect(node.textContent).toContain('Exclusion information unavailable');
  expect(button('+')).toBeUndefined();
  expect(button('Submit my week')).toBeUndefined();
  expect(api.post).not.toHaveBeenCalled();
});

test('unknown upcoming exclusions block that menu even with a known current profile', async () => {
  await signIn(cycleItem([privateComponent('p','Protein')]), { plansByDate: {
    [DELIVERY_DATE]: { mealPerDay: 3, allergies: [], allergiesAvailable: true, exclusionsAvailable: false, mealExclusion: null },
  } });
  expect(node.textContent).toContain('Exclusion information unavailable');
  expect(button('+')).toBeUndefined();
});
