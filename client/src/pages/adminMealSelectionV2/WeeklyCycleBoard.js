import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Save, Check, Upload, Copy, History, Eye, X, GripVertical } from 'lucide-react';
import { Action, Badge, Tabs, SearchBox, Modal, Notice } from './components';
import { componentName, mealType, mealFormat, cycleSlots, cycleDayIndexes } from './workbookMeals';
import { activityReference, recordActivityChange } from '../../utils/activityCapture';
import { cycleRecipeAlternatives, cycleRecipeLabel } from '../../utils/cycleRecipeIdentity';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const GROUPS = ['Breakfast', 'Main', 'Sub', 'Snack'];
const emptyBoard = () => DAYS.map(() => GROUPS.map(() => []));
const slotFor = meal => mealFormat(meal) === 'Breakfast' ? 0 : mealFormat(meal) === 'Snack' ? 3 : 1;
function seedBoard(meals) {
  const board = emptyBoard();
  meals.forEach(meal => {
    cycleDayIndexes(meal).forEach(day => board[day][slotFor(meal)].push({ mealId: meal.id, isMatterCore: false }));
  });
  return board;
}
function readDrafts(meals, saved = {}) {
  try {
    const ids = new Set(meals.map(meal => meal.id));
    const boards = {};
    // Fold older separate Core boards into the weekly menu without losing picks.
    Object.entries(saved).filter(([key]) => key.startsWith('Main menu:')).forEach(([key, days]) => {
      boards[key] = days.map(groups => groups.map(entries => entries.filter(entry => ids.has(entry.mealId)).map(({ isNew, ...entry }) => ({ ...entry, isMatterCore: Boolean(entry.isMatterCore) }))));
    });
    Object.entries(saved).filter(([key]) => key.startsWith('Matter Core menu:')).forEach(([key, days]) => {
      const targetKey = key.replace('Matter Core menu:', 'Main menu:');
      const target = boards[targetKey] || emptyBoard();
      days.forEach((groups, day) => groups.forEach((entries, group) => entries.filter(entry => ids.has(entry.mealId)).forEach(entry => {
        const existing = target[day][group].find(item => item.mealId === entry.mealId);
        if (existing) existing.isMatterCore = true;
        else target[day][group].push({ mealId: entry.mealId, isMatterCore: true });
      })));
      boards[targetKey] = target;
    });
    return boards;
  } catch { return {}; }
}

export default function WeeklyCycleBoard({ meals, libraryMeals = meals, cycleId = '', cycleSelector, source, onImport, importDialog, initialBoards = {}, revision = 0, onSaveBoards }) {
  const menu = 'Main menu';
  const [week, setWeek] = useState('Week 1');
  const [boards, setBoards] = useState(() => readDrafts(libraryMeals, initialBoards));
  const pending = useRef(0), acceptedRevision = useRef(revision);
  useEffect(() => {
    if (!pending.current && revision >= acceptedRevision.current) {
      acceptedRevision.current = revision;
      setBoards(readDrafts(libraryMeals, initialBoards));
    }
  }, [initialBoards, libraryMeals, revision]);
  const [query, setQuery] = useState(''), [protein, setProtein] = useState(''), [slot, setSlot] = useState('');
  const [showWeekend, setShowWeekend] = useState(false), [importing, setImporting] = useState(false), [history, setHistory] = useState(false);
  const [selected, setSelected] = useState(null), [targetDay, setTargetDay] = useState('0'), [targetSlot, setTargetSlot] = useState('1');
  const [message, setMessage] = useState('');
  const [libraryScope, setLibraryScope] = useState('cycle'), [variantChoice, setVariantChoice] = useState(null);
  const [dragMealId, setDragMealId] = useState(null), [dropTarget, setDropTarget] = useState(null);
  const key = `${menu}:${week}`;
  const board = boards[key] || (menu === 'Main menu' && week === 'Week 1' ? seedBoard(meals) : emptyBoard());
  const byId = new Map(libraryMeals.map(meal => [meal.id, meal]));
  const latestBoards = useRef(boards);
  latestBoards.current = boards;
  const persistBoards = async (updates, observe = true) => {
    if (observe) Object.entries(updates).forEach(([boardKey, next]) => {
      const before = latestBoards.current[boardKey] || (boardKey === 'Main menu:Week 1' ? seedBoard(meals) : emptyBoard());
      next.forEach((day, di) => day.forEach((group, gi) => {
        const describe = entries => entries.map(entry => `${activityReference(byId.get(entry.mealId)?.name || 'Meal', entry.mealId)}${entry.isMatterCore ? ' · Matter Core' : ''}`);
        const oldLabels = describe(before[di][gi]), newLabels = describe(group);
        if (JSON.stringify(oldLabels) !== JSON.stringify(newLabels)) recordActivityChange({ field: `${boardKey.replace(':', ' · ')} · ${DAYS[di]} · ${GROUPS[gi]}`, form: 'Cycle menu draft', before: oldLabels, after: newLabels });
      }));
    });
    latestBoards.current = { ...latestBoards.current, ...updates };
    pending.current++;
    setBoards(current => ({ ...current, ...updates }));
    try {
      const saved = await onSaveBoards?.(updates);
      if (saved?.boards && pending.current === 1) {
        acceptedRevision.current = saved.revision;
        setBoards(readDrafts(saved.catalogue.meals, saved.boards));
      }
      return true;
    }
    catch (error) { setMessage(error.response?.data?.message || error.message || 'Cycle could not be saved.'); return false; }
    finally { pending.current--; }
  };
  const changeBoard = (update, observe = true) => persistBoards({ [key]: update(latestBoards.current[key] || board) }, observe);
  const entryCount = board.reduce((total, day) => total + day.flat().filter(entry => byId.has(entry.mealId)).length, 0);
  const cycleIds = new Set(meals.map(meal => meal.id));
  const cycleViews = new Map(meals.map(meal => [meal.id, meal]));
  const displayMeal = meal => cycleViews.get(meal.id) || meal;
  const library = libraryMeals.filter(meal => (!cycleId || libraryScope === 'all' || cycleIds.has(meal.id)) && [meal.id, ...(displayMeal(meal).sourceMealIds || []), meal.name].some(value => value.toLowerCase().includes(query.toLowerCase())) && (!protein || mealType(meal) === protein) && (!slot || cycleSlots(meal).includes(Number(slot))));
  const addMeal = (meal, dayIndex, groupIndex, confirmed = false) => {
    if (!cycleSlots(meal).includes(groupIndex)) { setMessage(`${meal.name} can only be placed in ${cycleSlots(meal).map(index => GROUPS[index]).join(' or ')}.`); return; }
    const alternatives = cycleId ? cycleRecipeAlternatives(meal, meals, dayIndex) : [];
    if (alternatives.length && !confirmed) { setVariantChoice({ meal, dayIndex, groupIndex, alternatives }); return; }
    changeBoard(current => current.map((day, di) => di !== dayIndex ? day : day.map((group, gi) => gi !== groupIndex ? group : [...group, { mealId: meal.id, isMatterCore: false, ...(confirmed ? { recipeVariantConfirmed: true } : {}) }])));
    setMessage(`${meal.name} added to ${DAYS[dayIndex]} · ${GROUPS[groupIndex]}.`);
  };
  const add = () => {
    addMeal(selected, Number(targetDay), Number(targetSlot));
    setSelected(null);
  };
  const clearDrag = () => { setDragMealId(null); setDropTarget(null); };
  useEffect(() => { setDragMealId(null); setDropTarget(null); }, [menu, week]);
  const dragOver = (event, dayIndex, groupIndex = null) => {
    if (!dragMealId || !byId.has(dragMealId)) return;
    event.preventDefault(); event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
    setDropTarget(current => current?.day === dayIndex && current?.group === groupIndex ? current : { day: dayIndex, group: groupIndex });
  };
  const drop = (event, dayIndex, groupIndex = null) => {
    event.preventDefault(); event.stopPropagation();
    const meal = byId.get(dragMealId);
    if (meal && event.dataTransfer.getData('application/x-matter-meal') === meal.id) addMeal(meal, dayIndex, groupIndex ?? slotFor(meal));
    clearDrag();
  };
  const dragLeave = event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setDropTarget(null);
  };
  return <div className="av2-weekly-board">
    <div className="av2-page-heading"><div><h1>Cycle Menu Planner</h1><p>One menu per group of plans. Add meals to each day and tag Matter Core meals.</p></div><Badge>Draft</Badge></div>
    {cycleSelector}
    <div className="av2-actions av2-toolbar">
      <Action icon={Save} onClick={() => changeBoard(current => current).then(ok => { if (ok) setMessage('Cycle draft saved.'); })}>Save draft</Action>
      <Action primary icon={Check} disabled title="Publishing requires verified live recipe links">Publish</Action>
      <Action icon={Upload} onClick={() => setImporting(true)}>Import meal names</Action>
      <Action icon={Copy} onClick={() => { const other = week === 'Week 1' ? 'Week 2' : 'Week 1'; persistBoards({ [`${menu}:${other}`]: JSON.parse(JSON.stringify(board)) }); setWeek(other); setMessage(`Copied draft to ${other}.`); }}>Duplicate week</Action>
      <Action icon={History} onClick={() => setHistory(true)}>History</Action>
      <Link className="av2-action" to="/menu-select-v2"><Eye size={14}/>Preview as customer</Link>
    </div>
    <div className="av2-section-bar"><Tabs values={['Week 1', 'Week 2']} value={week} onChange={setWeek}/><label className="av2-weekend-toggle"><input type="checkbox" checked={showWeekend} onChange={event => setShowWeekend(event.target.checked)}/>Show weekend</label></div>
    <Notice tone="amber"><strong>Recipe links need review</strong><p>{source ? `Saved library: ${source}.` : 'Create or import meals to start planning your menu.'} Publishing is unavailable until live Supy recipe links and dietary data are verified.</p></Notice>
    {message && <div className="av2-feedback" role="status">{message}<button aria-label="Dismiss board message" onClick={() => setMessage('')}><X size={15}/></button></div>}
    <div className={`av2-board-layout ${dragMealId ? 'av2-drag-active' : ''}`}><div className={`av2-board ${showWeekend ? 'av2-full-week' : ''}`}>
      {board.slice(0, showWeekend ? 7 : 5).map((day, di) => <section className={`av2-day ${dropTarget?.day === di && dropTarget.group === null ? 'av2-day-drop-target' : ''}`} key={DAYS[di]} aria-label={`${DAYS[di]} meal drop area`} onDragOver={event => dragOver(event, di)} onDrop={event => drop(event, di)} onDragLeave={dragLeave}>
        <div className="av2-day-title"><strong>{DAYS[di]}</strong><small>{di < 5 ? `Cycle day ${di + 1}` : 'Cycle day 6 & 7'}</small><small className="av2-blue-text">{day.flat().filter(entry => byId.has(entry.mealId)).length} meals · draft</small></div>
        {day.map((group, gi) => <div className={`av2-meal-group av2-group-${gi} ${dropTarget?.day === di && dropTarget.group === gi ? 'av2-slot-drop-target' : ''}`} key={GROUPS[gi]} aria-label={`${DAYS[di]} ${GROUPS[gi]} drop area`} onDragOver={event => dragOver(event, di, gi)} onDrop={event => drop(event, di, gi)} onDragLeave={dragLeave}>
          <div className="av2-heading"><span>{GROUPS[gi].toUpperCase()}</span><Badge tone="outline">{group.filter(entry => byId.has(entry.mealId)).length}</Badge></div>
          {group.map((entry, index) => {
            const meal = byId.get(entry.mealId);
            if (!meal) return null;
            return <div className="av2-meal-card" key={`${entry.mealId}-${index}`}>
              <Link to={`/admin/meal-selection-v2/meals/${meal.id}`}><strong>{meal.name}</strong></Link>
              <small>{cycleRecipeLabel(displayMeal(meal))}</small><small>Veg: {componentName(meal, 'Vegetable')}</small><small>Garnish: {componentName(meal, 'Garnish')}</small>
              <small>{mealType(meal) || GROUPS[gi]} · {componentName(meal, 'Carb') === '—' ? meal.temperature : componentName(meal, 'Carb')}</small>
              {entry.isMatterCore && <Badge tone="lime">Matter Core</Badge>}
              <button className="av2-card-remove" aria-label={`Remove ${meal.id} from ${DAYS[di]}`} onClick={() => changeBoard(current => current.map((value, d) => d !== di ? value : value.map((list, g) => g !== gi ? list : list.filter((_, i) => i !== index))))}><X size={11}/></button>
              <label className="av2-core-label"><input type="checkbox" aria-label={`Mark ${meal.name} as Matter Core on ${DAYS[di]}`} data-activity-label={`Matter Core for ${activityReference(meal.name, entry.mealId)} on ${DAYS[di]} ${GROUPS[gi]} ${week}`} checked={Boolean(entry.isMatterCore)} onChange={event => changeBoard(current => current.map((value, d) => d !== di ? value : value.map((list, g) => g !== gi ? list : list.map((item, i) => i !== index ? item : { ...item, isMatterCore: event.target.checked }))), false)}/>Matter Core</label>
            </div>;
          })}
          {!group.length && <small className="av2-board-empty">Drag a meal here</small>}
          {dropTarget?.day === di && dropTarget.group === gi && <small className="av2-drop-hint">Drop into {GROUPS[gi]}</small>}
        </div>)}
      </section>)}
    </div><aside className="av2-library"><h3>Available Meals</h3><small className="av2-drag-instructions">Drag a meal onto a day or meal section. Click to choose a day instead.</small><SearchBox placeholder="Search meals..." value={query} onChange={setQuery}/>
      {cycleId && <select aria-label="Available meal cycle" value={libraryScope} onChange={event => setLibraryScope(event.target.value)}><option value="cycle">Selected cycle</option><option value="all">All saved meals</option></select>}
      <select aria-label="Library meal type" value={protein} onChange={event => setProtein(event.target.value)}><option value="">All proteins</option>{['Chicken', 'Beef', 'Fish'].map(value => <option key={value}>{value}</option>)}</select>
      <select aria-label="Library meal slot" value={slot} onChange={event => setSlot(event.target.value)}><option value="">All meal slots</option>{GROUPS.map((value, index) => <option key={value} value={index}>{value}</option>)}</select>
      <small>{library.length} meals in library</small>
      {library.map(meal => <button type="button" className={`av2-library-card ${dragMealId === meal.id ? 'av2-library-card-dragging' : ''}`} key={meal.id} data-meal-id={meal.id} draggable onDragStart={event => { event.dataTransfer.setData('application/x-matter-meal', meal.id); event.dataTransfer.effectAllowed = 'copy'; setDragMealId(meal.id); }} onDragEnd={clearDrag} onClick={() => { setSelected(meal); setTargetSlot(String(slotFor(meal))); }}><span className="av2-library-card-title"><GripVertical size={15} aria-hidden="true"/><strong>{meal.name}</strong></span><span><Badge tone="outline">{mealFormat(meal) === 'Main' ? 'Main / Sub' : mealFormat(meal)}</Badge>{mealType(meal) && <Badge>{mealType(meal)}</Badge>}</span><small>{cycleRecipeLabel(displayMeal(meal))}</small><small>Carb: {componentName(meal, 'Carb')}</small><small>Veg: {componentName(meal, 'Vegetable')}</small><small>Garnish: {componentName(meal, 'Garnish')}</small><small>Drag to a day +</small></button>)}
      {!library.length && <small>No meals match these filters.</small>}
    </aside></div>
    <p className="av2-table-hint">{entryCount} meal assignments · {menu} · {week} · saved cycle</p>
    {selected && <Modal title={`Add ${selected.name}`} onClose={() => setSelected(null)} footer={<><Action onClick={() => setSelected(null)}>Cancel</Action><Action primary onClick={add}>Add to draft</Action></>}><p>{cycleRecipeLabel(displayMeal(selected))}</p><p>Carb: {componentName(selected, 'Carb')} · Veg: {componentName(selected, 'Vegetable')} · Sauce: {componentName(selected, 'Sauce')} · Garnish: {componentName(selected, 'Garnish')}</p><div className="av2-form-grid"><label>Delivery day<select aria-label="Delivery day" value={targetDay} onChange={event => setTargetDay(event.target.value)}>{DAYS.map((value, index) => <option key={value} value={index}>{value}</option>)}</select></label><label>Meal slot<select aria-label="Meal slot" value={targetSlot} onChange={event => setTargetSlot(event.target.value)}>{cycleSlots(selected).map(index => <option key={index} value={index}>{GROUPS[index]}</option>)}</select></label></div></Modal>}
    {variantChoice && <Modal title="Confirm recipe variant" onClose={() => setVariantChoice(null)} footer={<><Action onClick={() => setVariantChoice(null)}>Cancel</Action><Action primary onClick={() => { const choice = variantChoice; setVariantChoice(null); addMeal(choice.meal, choice.dayIndex, choice.groupIndex, true); }}>Use {variantChoice.meal.id}</Action></>}><p>This cycle contains a different recipe with the same meal name. Check the components before choosing.</p><p><strong>Selected: {variantChoice.meal.id}</strong><br/>Veg: {componentName(variantChoice.meal, 'Vegetable')} · Sauce: {componentName(variantChoice.meal, 'Sauce')} · Garnish: {componentName(variantChoice.meal, 'Garnish')}</p>{variantChoice.alternatives.map(meal => <p key={meal.id}><strong>Cycle recipe: {cycleRecipeLabel(meal)}</strong><br/>Veg: {componentName(meal, 'Vegetable')} · Sauce: {componentName(meal, 'Sauce')} · Garnish: {componentName(meal, 'Garnish')}</p>)}</Modal>}
    {history && <Modal title="Menu history" onClose={() => setHistory(false)} footer={<Action onClick={() => setHistory(false)}>Close</Action>}><p>{menu} · {week}</p><Notice>Cycle drafts are saved. Published weekly menus remain available in Menus.</Notice></Modal>}
    {importing && importDialog(() => setImporting(false), async data => { await onImport(data); setMessage('Imported meals saved. Existing cycle placements retained.'); })}
  </div>;
}
