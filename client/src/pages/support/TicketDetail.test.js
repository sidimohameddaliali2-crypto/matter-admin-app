import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import TicketDetail from './TicketDetail';
import { ticketActionDefinitions } from './TicketActions';
import api from '../../utils/api';
import { REQUEST_TOPIC_TAGS } from '../../../../server/config/customerServiceTopicTags';
import { REQUEST_TOPICS } from '../../../../server/config/customerServiceRequests';
import { TOPIC_ACTIONS, ACTION_VERSION } from '../../../../server/config/customerServiceActions';

jest.mock('../../utils/api', () => ({ get: jest.fn(), post: jest.fn() }));
jest.mock('../../components/customerService/RequestInsights', () => () => null);
jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
  useParams: () => ({ requestId: 'issue' }),
  useNavigate: () => jest.fn()
}), { virtual: true });
global.IS_REACT_ACT_ENVIRONMENT = true;

const definitions = { topics: REQUEST_TOPIC_TAGS, legacyTopics: REQUEST_TOPICS, actions: TOPIC_ACTIONS, actionVersion: ACTION_VERSION };
const owners = [{ userId: 'staff', displayName: 'Case owner' }, { userId: 'supervisor', displayName: 'Support supervisor' }];
const messages = [
  { _id: 'origin', conversationId: 'chat', authorType: 'customer', text: 'Please cancel my plan.', sentAt: '2026-12-03T06:00:00Z' },
  { _id: 'reply', conversationId: 'chat', authorType: 'staff', text: 'The account change is confirmed.', sentAt: '2026-12-03T07:00:00Z' },
  { _id: 'follow-up', conversationId: 'chat', authorType: 'customer', text: 'Please check the effective date again.', sentAt: '2026-12-04T06:00:00Z' }
];
const base = {
  _id: 'issue', version: 4, conversationId: 'chat', originMessageId: 'origin', evidenceMessageIds: ['origin'],
  user_id: '0007', customerName: 'Fictional customer', title: 'Cancellation request', status: 'open', canWork: true,
  classification: { kind: 'inquiry', topic: 'tag_plan', subtopic: 'cancellation', group: 'Subscription' },
  ownerId: 'staff', nextAction: { action: 'Check the requested cancellation', dueAt: '2026-12-05T06:00:00.000Z' },
  history: [], followups: []
};
const props = { definitions, owners, staffId: 'staff', caps: { assignRequests: true, closeSensitive: true } };
const wrap = data => ({ data: { data } });
let root, el, record;
beforeEach(() => {
  jest.resetAllMocks();
  sessionStorage.clear();
  record = { ...base };
  el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
  api.get.mockImplementation(async path => {
    if (path === '/customer-service/requests/issue') return wrap(record);
    if (path === '/customer-service/workspace/tickets') return wrap({ tickets: [] });
    if (path === '/customer-service/conversations/chat') return wrap({ messages, conversation: { _id: 'chat' } });
    if (path.endsWith('/account')) return wrap({ user_id: '0007', customerId: 'matter:0007', name: 'Fictional customer' });
    if (path.endsWith('/context')) return wrap({ sourceState: 'available', subscriptionSource: {state: 'available', observedAt:'2026-12-03T08:00:00Z'}, customer: { user_id: '0007' }, subscriptions: [] });
    throw Error('Unexpected read: ' + path);
  });
});
afterEach(async () => { await act(async () => root.unmount()); el.remove(); });
const render = (overrides = {}) => act(async () => root.render(<TicketDetail {...props} {...overrides} />));
const click = label => act(async () => {
  const button = [...el.querySelectorAll('button')].find(item => item.textContent === label);
  if (!button) throw Error('Button not found: ' + label);
  button.click();
});
const change = (label, value) => act(async () => {
  const field = el.querySelector('[aria-label="' + label + '"]');
  if (!field) throw Error('Field not found: ' + label);
  if (field.type === 'checkbox') field.click();
  else if (field.tagName === 'SELECT') { field.value = value; field.dispatchEvent(new Event('change', { bubbles: true })); }
  else {
    const proto = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }
});
const submit = (selector = '[aria-label="Problem action"]') => act(async () => el.querySelector(selector).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));

test('ticket opens the real guided cancellation work and preserves a failed command across reload', async () => {
  await render();
  expect(el.textContent).toContain('Case owner');
  expect(el.textContent).toContain('Account ID0007');
  expect(el.querySelector('a.primary')).toBeNull();
  await click('Work on ticket');
  await click('Update');
  expect(el.querySelector('[aria-label="Cancellation effective date"]')).not.toBeNull();
  expect(el.querySelector('[aria-label="Requested dates"]')).toBeNull();
  await change('Cancellation effective date', '2026-12-07');
  await change('What happens next?', 'Verify the cancellation in the account record');
  api.post.mockRejectedValueOnce(new Error('Temporary connection failure'));
  await submit();
  const first = api.post.mock.calls[0][1];
  expect(first).toMatchObject({ operation: 'work', version: 4, actionCode: 'cancel_check', topic: 'tag_plan', subtopic: 'cancellation', dueAt: '2026-12-05T06:00:00.000Z', details: { effectiveDate: '2026-12-07' } });
  expect(el.textContent).toContain('Your draft is kept');
  await act(async () => root.unmount()); root = createRoot(el);
  await render(); await click('Work on ticket');
  expect(el.querySelector('[aria-label="Cancellation effective date"]').value).toBe('2026-12-07');
  api.post.mockResolvedValueOnce(wrap({ ...record, version: 5 }));
  await submit();
  expect(api.post.mock.calls[1][1].requestId).toBe(first.requestId);
  expect(api.post.mock.calls[1][0]).toBe('/customer-service/requests/issue/commands');
  expect(el.textContent).toContain('Ticket update saved');
});

test('cancellation resolution saves its exact evidence without pretending to execute a refund or pause', async () => {
  await render(); await click('Work on ticket'); await click('Resolve');
  const options = [...el.querySelector('[aria-label="What happened?"]').options].map(option => option.value);
  expect(options).toContain('cancellation:cancelled');
  expect(options).not.toContain('refund:refund_processed');
  await change('What happened?', 'cancellation:cancelled');
  await change('Cancellation effective date', '2026-12-07');
  await change('Customer informed', true);
  await change('Completion record / reference', 'Matter Admin confirmation 1824');
  api.post.mockImplementation(async (path, body) => {
    record = { ...record, version: 5, status: 'resolved', resolution: { outcomeLabel: 'Cancellation completed', evidenceReference: body.evidenceReference } };
    return wrap(record);
  });
  await submit();
  expect(api.post.mock.calls[0][1]).toMatchObject({ operation: 'work', actionCode: 'cancellation', outcomeCode: 'cancelled', evidenceReference: 'Matter Admin confirmation 1824', details: { effectiveDate: '2026-12-07', customerInformed: true } });
  expect(api.post.mock.calls.map(([path]) => path)).toEqual(['/customer-service/requests/issue/commands']);
  expect(el.textContent).toContain('Saving this form does not cancel a plan or issue a refund.');
  expect(el.textContent).toContain('The ticket is resolved');
  expect(el.textContent).toContain('Reopen ticket');
});

test('a confirmed outcome remains resolved when its follow-up read fails', async () => {
  await render(); await click('Work on ticket'); await click('Resolve');
  await change('What happened?', 'cancellation:cancelled');
  await change('Cancellation effective date', '2026-12-07');
  await change('Customer informed', true);
  await change('Completion record / reference', 'Matter Admin confirmation 1824');
  const read = api.get.getMockImplementation();
  api.post.mockImplementation(async () => {
    api.get.mockImplementation((path, config) => path === '/customer-service/requests/issue'
      ? Promise.reject(new Error('Refresh unavailable')) : read(path, config));
    return wrap({ ...record, version: 5, status: 'resolved', resolution: { outcomeLabel: 'Cancellation completed', evidenceReference: 'Matter Admin confirmation 1824' } });
  });
  await submit();
  expect(el.querySelector('.ticket-status-actions span').textContent).toBe('resolved');
  expect(el.textContent).toContain('Matter Admin confirmation 1824');
  expect(el.textContent).toContain('Reopen ticket');
  expect(el.textContent).toContain('Refresh unavailable');
  expect(el.querySelector('[aria-label="Problem action"]')).toBeNull();
});

test('refund choices remain separate and legacy action families are preserved', () => {
  const cancellation = ticketActionDefinitions(base, definitions).actions.refund;
  expect(cancellation.some(action => action.code === 'cancel_check')).toBe(true);
  const refund = ticketActionDefinitions({ ...base, classification: { topic: 'tag_payments', subtopic: 'refund_status' } }, definitions).actions.refund;
  expect(refund.some(action => action.code === 'refund')).toBe(true);
  expect(refund.some(action => action.code === 'cancellation')).toBe(false);
  expect(ticketActionDefinitions({ ...base, classification: { topic: 'refund' } }, definitions)).toBe(definitions);
});

test('sensitive resolution remains denied and viewers cannot mutate the ticket', async () => {
  await render({ caps: {} }); await click('Work on ticket');
  expect([...el.querySelectorAll('button')].find(button => button.textContent === 'Resolve').disabled).toBe(true);
  expect(el.textContent).not.toContain('Change owner');
  expect(el.textContent).toContain('Request reassignment');
  record = { ...record, canWork: false };
  await act(async () => root.unmount()); root = createRoot(el);
  await render({ caps: {} }); await click('Actions');
  expect(el.querySelector('[aria-label="Problem action"]')).toBeNull();
  expect(el.textContent).toContain('Only the accountable owner');
  expect(api.post).not.toHaveBeenCalled();
});

test('a resolved ticket reopens with one selected customer message and a next action', async () => {
  record = { ...base, status: 'resolved', resolution: { outcomeLabel: 'Cancellation completed' } };
  await render(); await click('Reopen ticket');
  await change('Why reopen this issue?', 'Customer questions the effective date');
  await change('Related customer message', 'follow-up');
  await click('Update');
  await change('Cancellation effective date', '2026-12-07');
  await change('What happens next?', 'Review the recorded cancellation date');
  api.post.mockResolvedValueOnce(wrap({ ...record, status: 'open', version: 5 }));
  await submit();
  expect(api.post.mock.calls[0][1]).toMatchObject({ operation: 'work', reopen: true, reopenMessageId: 'follow-up', reopenReason: 'Customer questions the effective date', actionCode: 'cancel_check', version: 4 });
});

test('supervisor reassigns the ticket using the staff userId and one versioned command', async () => {
  await render(); await click('Change owner');
  await change('New ticket owner', 'supervisor'); await change('Ownership change reason', 'Supervisor will verify the account outcome');
  let finish;
  api.post.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => {
    const form = el.querySelector('[aria-label="Ticket ownership"]');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(api.post.mock.calls[0][1]).toMatchObject({ operation: 'assign', version: 4, ownerId: 'supervisor', reason: 'Supervisor will verify the account outcome' });
  await act(async () => finish(wrap({ ...record, version: 5, ownerId: 'supervisor' })));
});

test('pending follow-up completion requires and retains a concrete evidence record', async () => {
  record = { ...base, followups: [{ id: 'check-plan', action: 'Check the account outcome', dueAt: '2026-12-05T06:00:00Z', status: 'pending' }] };
  await render(); await click('Work on ticket'); await click('Record follow-up completion');
  expect(el.querySelector('[aria-label="Follow-up completion evidence"]').required).toBe(true);
  await change('Follow-up completion evidence', 'Account history shows the requested date');
  api.post.mockResolvedValueOnce(wrap({ ...record, version: 5 }));
  await submit('[aria-label="Complete follow-up: Check the account outcome"]');
  expect(api.post.mock.calls[0][1]).toMatchObject({ operation: 'followup_update', version: 4, followupId: 'check-plan', completed: true, evidence: 'Account history shows the requested date' });
});

test('a failed focus refresh keeps the loaded ticket and unsaved action visible', async () => {
  await render(); await click('Work on ticket'); await click('Update');
  await change('Cancellation effective date', '2026-12-07');
  const field = el.querySelector('[aria-label="Cancellation effective date"]');
  const read = api.get.getMockImplementation();
  api.get.mockImplementation((path, config) => path === '/customer-service/requests/issue'
    ? Promise.reject(new Error('The ticket could not be refreshed')) : read(path, config));
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 2000);
  try {
    await act(async () => window.dispatchEvent(new Event('focus')));
    expect(el.textContent).toContain('The ticket could not be refreshed');
    expect(el.querySelector('[aria-label="Cancellation effective date"]')).toBe(field);
    expect(field.value).toBe('2026-12-07');
    expect(field.matches(':disabled')).toBe(true);
    expect(el.textContent).toContain('Refresh the ticket to verify current access');
    api.get.mockImplementation(read);
    await click('Retry');
    expect(el.querySelector('[aria-label="Cancellation effective date"]')).toBe(field);
    expect(field.matches(':disabled')).toBe(false);
    expect(api.post).not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
  }
});

test('ticket evidence keeps readable emphasis and loads media through its original conversation', async () => {
  record = { ...base, evidenceMessageIds: ['origin', 'receipt'] };
  const read = api.get.getMockImplementation();
  api.get.mockImplementation((path, config) => {
    if (path === '/customer-service/conversations/chat') return Promise.resolve(wrap({ messages: [...messages, {
      _id: 'receipt', conversationId: 'older-thread', authorType: 'staff', type: 'document', mediaState: 'available',
      text: '**Confirmed** _requested date_', sentAt: '2026-12-03T07:00:00Z'
    }] }));
    if (path.endsWith('/media')) return Promise.reject(new Error('Attachment temporarily unavailable'));
    return read(path, config);
  });
  await render();
  const message = [...el.querySelectorAll('.source-message')].find(item => item.textContent.includes('Confirmed'));
  expect(message.querySelector('strong').textContent).toBe('staff');
  expect([...message.querySelectorAll('strong')].map(item => item.textContent)).toContain('Confirmed');
  expect(message.querySelector('em').textContent).toBe('requested date');
  await click('Load document');
  expect(api.get).toHaveBeenCalledWith('/customer-service/conversations/older-thread/messages/receipt/media', expect.objectContaining({ responseType: 'blob' }));
  expect(el.textContent).toContain('Attachment could not be loaded. Retry.');
  expect(el.textContent).toContain('Retry attachment');
});

test('focus rechecks the account link and removes subscriptions when verification is lost', async () => {
  const read = api.get.getMockImplementation();
  api.get.mockImplementation((path, config) => path.endsWith('/context')
    ? Promise.resolve(wrap({ sourceState: 'available', subscriptionSource: {state: 'available', observedAt:'2026-12-03T08:00:00Z'}, customer: { user_id: '0007' }, subscriptions: [{ subscriptionId: 'plan-7', planName: 'Recorded plan', status: 'active' }] }))
    : read(path, config));
  await render();
  expect(el.querySelector('.desk-customer-name a').getAttribute('href')).toContain('/users/0007');
  expect(el.textContent).toContain('Recorded plan');
  const firstRead = api.get.getMockImplementation();
  api.get.mockImplementation((path, config) => path.endsWith('/account')
    ? Promise.reject(new Error('Account link changed')) : firstRead(path, config));
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 2000);
  try {
    await act(async () => window.dispatchEvent(new Event('focus')));
    expect(el.textContent).toContain('Account not confirmed');
    expect(el.querySelector('.desk-customer-name a')).toBeNull();
    expect(el.textContent).not.toContain('Recorded plan');
  } finally {
    clock.mockRestore();
  }
});

test('saved subscription context is not shown as current while its source is unavailable', async () => {
  const read = api.get.getMockImplementation();
  api.get.mockImplementation((path, config) => path.endsWith('/context')
    ? Promise.resolve(wrap({ sourceState: 'unavailable', customer: { user_id: '0007' }, subscriptions: [{ subscriptionId: 'plan-7', planName: 'Old saved plan', status: 'active' }] }))
    : read(path, config));
  await render();
  expect(el.textContent).toContain('Unavailable · Retry');
  expect(el.textContent).not.toContain('Old saved plan');
});

test('classification edits survive a newer read and submit the reviewed request version', async () => {
  await render(); await click('Edit classification');
  const form = el.querySelector('[aria-label="Ticket classification"]');
  const kind = form.querySelector('select');
  await act(async () => { kind.value = 'complaint'; kind.dispatchEvent(new Event('change', { bubbles: true })); });
  record = { ...record, version: 5 };
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 2000);
  try {
    await act(async () => window.dispatchEvent(new Event('focus')));
    expect(el.querySelector('[aria-label="Ticket classification"]')).toBe(form);
    expect(kind.value).toBe('complaint');
    api.post.mockRejectedValueOnce({ response: { status: 409, data: { message: 'Changed elsewhere' } } });
    await submit('[aria-label="Ticket classification"]');
    expect(api.post.mock.calls[0][1]).toMatchObject({ operation: 'classify', version: 4, classification: { kind: 'complaint', topic: 'tag_plan', subtopic: 'cancellation' } });
    expect(kind.value).toBe('complaint');
    expect(el.textContent).toContain('Changed elsewhere');
    await click('Edit classification');
    expect(kind.value).toBe('inquiry');
    await act(async () => { kind.value = 'complaint'; kind.dispatchEvent(new Event('change', { bubbles: true })); });
    api.post.mockResolvedValueOnce(wrap({ ...record, version: 6, classification: { ...record.classification, kind: 'complaint' } }));
    await submit('[aria-label="Ticket classification"]');
    expect(api.post.mock.calls[1][1].version).toBe(5);
    expect(el.querySelector('[aria-label="Ticket classification"]')).toBeNull();
  } finally {
    clock.mockRestore();
  }
});
