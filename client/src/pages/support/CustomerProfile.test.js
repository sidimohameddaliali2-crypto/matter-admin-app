import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import CustomerProfile from './CustomerProfile';
import api from '../../utils/api';

jest.mock('../../utils/api', () => ({ get: jest.fn() }));
let mockQuery = new URLSearchParams();
jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
  useParams: () => ({ user_id: '0007' }),
  useSearchParams: () => [mockQuery, next => { mockQuery = next; }]
}), { virtual: true });
global.IS_REACT_ACT_ENVIRONMENT = true;
let root, container;
const context = {
  customer: { user_id: '0007', customerId: 'matter:0007', name: 'Fictional account', email: 'fixture@example.invalid' },
  sourceState: 'available', subscriptionSource: {state: 'available', observedAt:'2026-12-03T08:00:00Z'}, observedAt: '2026-12-03T07:00:00Z',
  subscriptions: [{ subscriptionId: 'sub-previous', status: 'expired' }, { subscriptionId: 'sub-current', status: 'active' }],
  conversations: [{ id: 'thread-7', customerName: 'Fictional contact', lastMessageAt: '2026-12-03T07:00:00Z', providerStatus: 'open', identityState: 'current_contact_recorded' }]
};
beforeEach(() => {
  mockQuery = new URLSearchParams();
  jest.resetAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  api.get.mockImplementation(async url => ({ data: { data: url.endsWith('/context') ? context : { tickets: [{ id: 'old-ticket', title: 'Resolved delivery issue', status: 'resolved' }], hasMore: false } } }));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

test('profile preserves the upstream key and includes resolved ticket history', async () => {
  mockQuery.set('tab', 'Requests');
  await act(async () => root.render(<CustomerProfile />));
  expect(api.get).toHaveBeenCalledWith('/customer-service/customers/matter%3A0007/context', expect.any(Object));
  expect(api.get).toHaveBeenCalledWith('/customer-service/workspace/tickets', expect.objectContaining({ params: { user_id: '0007', view: 'all', offset: 0 } }));
  expect(container.textContent).toContain('Resolved delivery issue');
  expect(container.textContent).toContain('user_id 0007');
  expect(container.querySelector('a[href$="/tickets/old-ticket"]')).not.toBeNull();
});

test('a different returned identity cannot load tickets or masquerade as the requested customer', async () => {
  api.get.mockResolvedValue({ data: { data: { ...context, customer: { ...context.customer, user_id: '7', customerId: 'matter:7' } } } });
  await act(async () => root.render(<CustomerProfile />));
  expect(container.textContent).toContain('does not match this Matter user_id');
  expect(api.get.mock.calls.some(([url]) => url.endsWith('/workspace/tickets'))).toBe(false);
  expect(container.querySelector('h1')).toBeNull();
});

test('recent conversations open the exact source thread without implying complete capture', async () => {
  mockQuery.set('tab', 'Conversations');
  await act(async () => root.render(<CustomerProfile />));
  expect(container.querySelector('a[href$="/inbox?conversation=thread-7"]')).not.toBeNull();
  expect(container.textContent).toContain('Recorded contact; rechecked on opening');
});

test('subscriptions retain the previous and current records separately', async () => {
  mockQuery.set('tab', 'Subscriptions');
  await act(async () => root.render(<CustomerProfile />));
  expect(container.textContent).toContain('sub-previous');
  expect(container.textContent).toContain('sub-current');
  expect(container.textContent).toContain('expired');
});

test('conversation history pages remain on the exact account and include closed source threads', async () => {
  mockQuery.set('tab', 'Conversations');
  api.get.mockImplementation(async (url, { params }) => ({ data: { data: url.endsWith('/context') ? {
    ...context,
    conversations: params.conversationOffset === 25
      ? [{ ...context.conversations[0], id: 'older-closed', customerName: 'Older closed conversation', providerStatus: 'resolved' }]
      : context.conversations,
    conversationCount: 26,
    conversationsHasMore: params.conversationOffset !== 25,
    conversationsNextOffset: params.conversationOffset === 25 ? null : 25
  } : { tickets: [], hasMore: false } } }));
  await act(async () => root.render(<CustomerProfile />));
  expect(container.querySelector('a[href*="/inbox?q="]')).toBeNull();
  await act(async () => [...container.querySelectorAll('button')].find(b => b.textContent === 'Next conversations').click());
  expect(mockQuery.get('conversationOffset')).toBe('25');
  expect(mockQuery.get('offset')).toBeNull();
  await act(async () => root.render(<CustomerProfile />));
  expect(api.get).toHaveBeenCalledWith('/customer-service/customers/matter%3A0007/context', expect.objectContaining({ params: { conversationOffset: 25 } }));
  expect(container.querySelector('a[href$="/inbox?conversation=older-closed"]')).not.toBeNull();
  expect(container.textContent).toContain('resolved');
  expect(container.textContent).toContain('Showing 26–26 of 26');
  expect(container.textContent).not.toContain('Next conversations');
  await act(async () => [...container.querySelectorAll('button')].find(b => b.textContent === 'Previous conversations').click());
  expect(mockQuery.get('conversationOffset')).toBeNull();
});

test('a live subscription outage preserves exact-user ticket history and never shows a false empty state', async () => {
  mockQuery.set('tab', 'Subscriptions');
  api.get.mockImplementation(async url => ({data:{data:url.endsWith('/context')
    ? {...context, subscriptionSource:{state:'unavailable'}, subscriptions:[]}
    : {tickets:[]}}}));
  await act(async () => root.render(<CustomerProfile />));
  expect(container.textContent).toContain('Live subscriptions are unavailable');
  expect(container.textContent).not.toContain('No subscriptions were returned');
  expect(api.get).toHaveBeenCalledWith('/customer-service/workspace/tickets', expect.objectContaining({params:{user_id:'0007',view:'all',offset:0}}));
});
