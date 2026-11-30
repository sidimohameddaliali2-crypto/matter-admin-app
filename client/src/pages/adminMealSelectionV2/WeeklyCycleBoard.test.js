import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import WeeklyCycleBoard from './WeeklyCycleBoard';

jest.mock('react-router-dom', () => ({ Link: ({ children, to }) => <a href={to}>{children}</a> }), { virtual: true });
const recipe = (id, veg, garnish) => ({ id, name: 'MEXICAN GRILLED CHICKEN WITH SPRING SUCCOTASH', mealKind: 'Main meal', mealType: 'Chicken', day: 'DAY 2', components: [
  { id: id + '-p', type: 'Protein', name: 'Mexican Grilled Chicken', exclusions: [] },
  { id: id + '-c', type: 'Carb', name: 'Spring Succotash', exclusions: ['Legumes'] },
  { id: id + '-v', type: 'Vegetable', name: veg, exclusions: [veg] },
  { id: id + '-g', type: 'Garnish', name: garnish, exclusions: [] },
] });
const december = recipe('DEC1-016', 'Courgette,Carrot,Olives', 'CHIVES');
const november = recipe('NOV3-026', 'Brussels Sprout,Caramelized Beetroot,Capsicum', 'CORIANDER');
const empty = () => Array.from({ length: 7 }, () => Array.from({ length: 4 }, () => []));
let host, root;
beforeEach(() => { global.IS_REACT_ACT_ENVIRONMENT = true; host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const click = async text => act(async () => [...host.querySelectorAll('button')].find(button => button.textContent.trim() === text).click());
const select = async (label, value) => act(async () => { const element = host.querySelector(`select[aria-label="${label}"]`); element.value = value; element.dispatchEvent(new Event('change', { bubbles: true })); });
const render = async (boards = { 'Main menu:Week 1': empty() }) => {
  const save = jest.fn(async () => undefined);
  await act(async () => root.render(<WeeklyCycleBoard cycleId="DEC1" meals={[december]} libraryMeals={[november, december]} initialBoards={boards} onSaveBoards={save}/>));
  return save;
};

test('selected-cycle choices expose exact IDs, vegetables and garnish; all-cycle browsing is explicit', async () => {
  await render();
  expect(host.querySelectorAll('.av2-library-card')).toHaveLength(1);
  const card = host.querySelector('.av2-library-card');
  expect(card.textContent).toContain('DEC1-016'); expect(card.textContent).toContain('Courgette,Carrot,Olives'); expect(card.textContent).toContain('CHIVES');
  await select('Available meal cycle', 'all'); expect(host.querySelectorAll('.av2-library-card')).toHaveLength(2);
  const foreign = host.querySelector('[data-meal-id="NOV3-026"]'); expect(foreign.textContent).toContain('Brussels Sprout'); expect(foreign.textContent).toContain('CORIANDER');
  await act(async () => { const input = host.querySelector('input[placeholder="Search meals..."]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'DEC1-016'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(host.querySelectorAll('.av2-library-card')).toHaveLength(1); expect(host.querySelector('.av2-library-card').textContent).toContain('DEC1-016');
});

test('clicking a foreign same-name variant requires comparison, and cancel leaves all saved placements untouched', async () => {
  const boards = { 'Main menu:Week 1': empty() }, before = JSON.stringify(boards), save = await render(boards);
  await select('Available meal cycle', 'all'); await act(async () => host.querySelector('[data-meal-id="NOV3-026"]').click());
  await select('Delivery day', '1'); await click('Add to draft');
  expect(host.textContent).toContain('Confirm recipe variant'); expect(host.textContent).toContain('Cycle recipe: DEC1-016');
  expect(save).not.toHaveBeenCalled(); await click('Cancel'); expect(save).not.toHaveBeenCalled(); expect(JSON.stringify(boards)).toBe(before);
});

test('dragging the foreign variant requires the same explicit confirmation and saves its precise ID', async () => {
  const save = await render(); await select('Available meal cycle', 'all');
  const data = new Map(), dataTransfer = { setData: (key, value) => data.set(key, value), getData: key => data.get(key) };
  const dispatch = (target, type) => { const event = new Event(type, { bubbles: true, cancelable: true }); Object.defineProperty(event, 'dataTransfer', { value: dataTransfer }); target.dispatchEvent(event); };
  await act(async () => dispatch(host.querySelector('[data-meal-id="NOV3-026"]'), 'dragstart'));
  await act(async () => dispatch(host.querySelector('[aria-label="Tuesday Main drop area"]'), 'drop'));
  expect(host.textContent).toContain('Confirm recipe variant'); expect(save).not.toHaveBeenCalled();
  await click('Use NOV3-026'); expect(save).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[0][0]['Main menu:Week 1'][1][1]).toEqual([{ mealId: 'NOV3-026', isMatterCore: false, recipeVariantConfirmed: true }]);
});

test('existing foreign placements remain visible and rendering performs no repair or save', async () => {
  const boards = { 'Main menu:Week 1': empty() }; boards['Main menu:Week 1'][1][1].push({ mealId: 'NOV3-026', isMatterCore: true });
  const before = JSON.stringify(boards), save = await render(boards);
  expect(host.querySelector('[aria-label="Tuesday Main drop area"]').textContent).toContain('NOV3-026');
  expect(host.querySelector('[aria-label="Tuesday Main drop area"]').textContent).toContain('Brussels Sprout');
  expect(save).not.toHaveBeenCalled(); expect(JSON.stringify(boards)).toBe(before);
});
