import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import Inbox from './Inbox';
import api from '../../utils/api';

jest.mock('../../utils/api', () => ({ get: jest.fn(), post: jest.fn() }));
const mockNavigate = jest.fn();
const mockSetParams = jest.fn();
let mockParams = new URLSearchParams();
jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
  useSearchParams: () => [mockParams, mockSetParams],
  useNavigate: () => mockNavigate
}), { virtual: true });
global.IS_REACT_ACT_ENVIRONMENT = true;

let root, container, payloads;
const conversation = {
  _id: 'chat-a', customerName: 'Recorded contact', source: 'gallabox', scope: 'fixture',
  providerInbox: { status: 'open' }
};
const account = { customerId: 'matter:0007', user_id: '0007', name: 'Verified account', phone: '+971500000007', email: 'fixture@example.test' };
const sourceMessage = { _id: 'message-a', conversationId: 'chat-a', authorType: 'customer', type: 'text', text: 'Please check this delivery.', sentAt: '2026-12-03T08:00:00Z' };
const fixtureProps = { caps: { assignRequests: true }, definitions: { topics: [] }, owners: [] };
const data = value => ({ data: { data: value } });

function setValue(element, value) {
  const type = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(type.prototype, 'value').set.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

beforeEach(() => {
  jest.resetAllMocks();
  mockParams = new URLSearchParams();
  sessionStorage.clear();
  payloads = {
    '/conversations': { conversations: [conversation] },
    '/conversations/chat-a': { conversation, messages: [sourceMessage] },
    '/workspace/conversations/chat-a/account': account,
    '/customers/matter%3A0007/context': {
      sourceState: 'available', subscriptionSource: {state:'available', observedAt:'2026-12-03T07:55:00Z'}, customer: account, observedAt: '2026-12-03T07:55:00Z',
      subscriptions: [
        { subscriptionId: 'sub-a', planName: 'Plan one', status: 'active', startDate: '2026-12-01', endDate: '2026-12-15' },
        { subscriptionId: 'sub-b', planName: 'Plan two', status: 'paused', startDate: '2026-12-02', endDate: '2026-12-20' }
      ]
    },
    '/requests': { requests: [] }
  };
  api.get.mockImplementation(async url => {
    const payload = payloads[url.slice('/customer-service'.length)];
    if (payload instanceof Error) throw payload;
    return data(payload);
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  jest.useRealTimers();
});

test('resolves a grouped display anchor through the server and preserves exact user_id and every subscription', async () => {
  await act(async () => root.render(<Inbox {...fixtureProps} />));
  expect(api.get.mock.calls.map(([url]) => url)).toContain('/customer-service/workspace/conversations/chat-a/account');
  expect(container.textContent).toContain('user_id 0007');
  expect(container.querySelector('.desk-customer-name a')?.getAttribute('href')).toContain('/users/0007');
  expect(container.textContent).toContain('fixture@example.test');
  expect(container.querySelector('.desk-plans [title="sub-a"]').textContent).toBe('Plan one');
  expect(container.querySelector('.desk-plans [title="sub-b"]').textContent).toBe('Plan two');
  expect(container.querySelector('.desk-sub-toggle').textContent).toContain('1 active · 2 total');
  expect(container.querySelector('a[href="/customer-service/workspace/users/0007"]')).not.toBeNull();
  expect(Array.from(container.querySelectorAll('button[disabled]')).some(button => /Send|Close chat/.test(button.textContent))).toBe(false);
  expect(api.post).not.toHaveBeenCalled();
});

test('a mismatched account never supplies a user_id to the ticket form', async () => {
  payloads['/customers/matter%3A0007/context'].customer = { ...account, user_id: '0008' };
  await act(async () => root.render(<Inbox {...fixtureProps} />));
  expect(container.querySelector('.desk-customer-name a')).toBeNull();
  expect(container.textContent).not.toContain('user_id 0008');
  await act(async () => container.querySelector('[data-create-ticket]').click());
  api.post.mockResolvedValue(data({ _id: 'new-ticket' }));
  const form = container.querySelector('form');
  await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(api.post).toHaveBeenCalledTimes(1);
  const [url, payload] = api.post.mock.calls[0];
  expect(url).toBe('/customer-service/requests');
  expect(payload.messageId).toBe(sourceMessage._id);
  expect(payload).not.toHaveProperty('user_id');
});

test('an unavailable account check is distinct from an unmatched customer and keeps message intake available', async () => {
  payloads['/workspace/conversations/chat-a/account'] = new Error('Account check did not respond.');
  await act(async () => root.render(<Inbox {...fixtureProps} />));
  expect(container.querySelector('.inbox-context h2').textContent).toBe('Account check unavailable');
  expect(container.textContent).not.toContain('Account not linked');
  expect(container.querySelector('.desk-customer-name a')).toBeNull();
  await act(async () => container.querySelector('[data-create-ticket]').click());
  expect(container.querySelector('form').textContent).toContain('An account is attached only if its identity can be verified.');
  expect(api.post).not.toHaveBeenCalled();
});

test('an unavailable directory is not presented as an absent customer account', async () => {
  payloads['/customers/matter%3A0007/context'].sourceState = 'stale';
  await act(async () => root.render(<Inbox {...fixtureProps} />));
  expect(container.querySelector('.inbox-context h2').textContent).toBe('Account check unavailable');
  expect(container.textContent).toContain('The customer list could not be verified.');
  expect(container.querySelector('.desk-customer-name a')).toBeNull();
  expect(container.querySelector('.desk-plans')).toBeNull();
  expect(api.post).not.toHaveBeenCalled();
});

test('old bookmarks retain their assignment, history and category scope with a visible way to clear them', async () => {
  mockParams = new URLSearchParams('assignment=mine&status=all&source=history&from=2026-12-01&to=2026-12-04&categoryId=delivery&q=Example');
  await act(async () => root.render(<Inbox {...fixtureProps} />));
  const [, options] = api.get.mock.calls.find(([url]) => url === '/customer-service/conversations');
  expect(options.params).toMatchObject({ assignment: 'mine', status: 'all', source: 'history', from: '2026-12-01', to: '2026-12-04', categoryId: 'delivery', q: 'Example' });
  expect(container.querySelector('.inbox-carried-filters').textContent).toContain('Assigned to me');
  await act(async () => container.querySelector('.inbox-carried-filters button').click());
  expect(mockSetParams.mock.calls[0][0].toString()).toBe('q=Example');
});

test('switching the inbox view overrides a carried legacy status filter', async () => {
  mockParams = new URLSearchParams('status=resolved&view=resolved&conversation=chat-a');
  await act(async () => root.render(<Inbox {...fixtureProps} />));
  const open = Array.from(container.querySelectorAll('.inbox-views button')).find(button => button.textContent === 'All open');
  await act(async () => open.click());
  expect(mockSetParams.mock.calls[0][0].toString()).toBe('');
});

test('an account change preserves the open ticket notes and blocks submitting them under another user', async () => {
  await act(async () => root.render(<Inbox {...fixtureProps} />));
  await act(async () => container.querySelector('[data-create-ticket]').click());
  const form = container.querySelector('form');
  const subject = form.querySelector('input[name="title"]');
  await act(async () => setValue(subject, 'Notes for the reviewed user'));
  payloads['/workspace/conversations/chat-a/account'] = { ...account, user_id: '0008', customerId: 'matter:0008' };
  payloads['/customers/matter%3A0008/context'] = {
    ...payloads['/customers/matter%3A0007/context'],
    customer: { ...account, user_id: '0008', customerId: 'matter:0008' }
  };
  await act(async () => container.querySelector('[aria-label="Refresh conversation and account"]').click());
  expect(container.querySelector('form')).toBe(form);
  expect(subject.value).toBe('Notes for the reviewed user');
  expect(form.textContent).toContain('The account link changed');
  expect(form.querySelector('button.primary').disabled).toBe(true);
  await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(api.post).not.toHaveBeenCalled();
});

test('a fresher conversation identity cannot be paired with an older confirmed account between polling intervals', async () => {
  jest.useFakeTimers();
  await act(async () => root.render(<Inbox {...fixtureProps} />));
  expect(container.querySelector('.desk-customer-name a')?.getAttribute('href')).toContain('/users/0007');
  payloads['/conversations/chat-a'] = {
    ...payloads['/conversations/chat-a'],
    conversation: { ...conversation, customerId: 'matter:0008', sourceAccountMatched: true }
  };
  await act(async () => jest.advanceTimersByTime(15000));
  expect(container.querySelector('.desk-customer-name a')).toBeNull();
  expect(container.textContent).not.toContain('user_id 0007');
  expect(container.textContent).toContain('The account records do not agree');
  expect(api.get.mock.calls.filter(([url]) => url.endsWith('/account'))).toHaveLength(1);
  expect(api.post).not.toHaveBeenCalled();
});

test('a revoked conversation match hides the cached subscription context and blocks the existing intake', async () => {
  jest.useFakeTimers();
  await act(async () => root.render(<Inbox {...fixtureProps} />));
  await act(async () => container.querySelector('[data-create-ticket]').click());
  expect(container.querySelector('.desk-plans')).not.toBeNull();
  payloads['/conversations/chat-a'].conversation = { ...conversation, customerId: account.customerId, sourceAccountMatched: false };
  await act(async () => jest.advanceTimersByTime(15000));
  expect(container.querySelector('.desk-plans')).toBeNull();
  expect(container.querySelector('.desk-customer-name a')).toBeNull();
  expect(container.querySelector('form button.primary').disabled).toBe(true);
  expect(api.get.mock.calls.filter(([url]) => url.endsWith('/account'))).toHaveLength(1);
  expect(api.post).not.toHaveBeenCalled();
});

test('media uses its original message thread, native text is rendered and linked tickets keep their exact identity', async () => {
  payloads['/conversations/chat-a'].messages = [{
    ...sourceMessage, _id: 'audio-a', conversationId: 'original-thread', externalMessageId: 'provider-a',
    type: 'audio', text: '', mediaState: 'available',
    display: { nativeContent: { text: 'Recorded **audio note**' }, replyContext: { text: 'Original question' } }
  }];
  payloads['/requests'].requests = [{ _id: 'ticket-a', conversationId: 'chat-a', originMessageId: 'audio-a', title: 'Delivery issue', status: 'open' }];
  const originalGet = api.get.getMockImplementation();
  api.get.mockImplementation((url, options) => url.endsWith('/media')
    ? Promise.resolve({ data: new Blob(['fixture-audio'], { type: 'audio/ogg' }) })
    : originalGet(url, options));
  URL.createObjectURL = jest.fn(() => 'blob:fixture-audio');
  URL.revokeObjectURL = jest.fn();
  await act(async () => root.render(<Inbox {...fixtureProps} />));
  expect(container.querySelector('.chat-message strong').textContent).toBe('audio note');
  expect(container.textContent).toContain('Original question');
  expect(container.querySelector('.message-ticket-link').getAttribute('href')).toBe('/customer-service/workspace/tickets/ticket-a');
  expect(container.querySelector('[data-create-ticket]')).toBeNull();
  const loadAudio = Array.from(container.querySelectorAll('button')).find(button => button.textContent === 'Load audio');
  await act(async () => loadAudio.click());
  expect(api.get.mock.calls.find(([url]) => url.endsWith('/media'))[0]).toBe('/customer-service/conversations/original-thread/messages/audio-a/media');
  expect(container.querySelector('audio').getAttribute('src')).toBe('blob:fixture-audio');
  expect(api.post).not.toHaveBeenCalled();
});

test('incoming updates keep the selected contact, draft, focus and scroll position', async () => {
  jest.useFakeTimers();
  await act(async () => root.render(<Inbox {...fixtureProps} fictional staffId="fixture-staff" />));
  const draft = container.querySelector('textarea[aria-label="Write a demo reply draft"]');
  await act(async () => setValue(draft, 'Unsent work must survive refresh'));
  draft.focus();
  const transcript = container.querySelector('.chat-messages');
  Object.defineProperties(transcript, { scrollHeight: { configurable: true, value: 1000 }, clientHeight: { configurable: true, value: 200 } });
  transcript.scrollTop = 120;
  await act(async () => transcript.dispatchEvent(new Event('scroll', { bubbles: true })));
  payloads['/conversations'].conversations = [{ ...conversation, _id: 'chat-b', customerName: 'Another contact' }, conversation];
  payloads['/conversations/chat-a'].messages = [sourceMessage, { ...sourceMessage, _id: 'message-new', text: 'A new source message' }];
  await act(async () => jest.advanceTimersByTime(15000));
  expect(container.querySelector('textarea')).toBe(draft);
  expect(draft.value).toBe('Unsent work must survive refresh');
  expect(document.activeElement).toBe(draft);
  expect(transcript.scrollTop).toBe(120);
  expect(container.textContent).toContain('New messages ↓');
  expect(container.querySelector('.chat-header').textContent).toContain('Recorded contact');
  expect(api.get.mock.calls.map(([url]) => url)).not.toContain('/customer-service/conversations/chat-b');
  payloads['/conversations/chat-a'] = new Error('Refresh temporarily unavailable');
  await act(async () => jest.advanceTimersByTime(15000));
  expect(container.querySelector('textarea')).toBe(draft);
  expect(draft.value).toBe('Unsent work must survive refresh');
  expect(container.textContent).toContain('Refresh temporarily unavailable');
  expect(api.post).not.toHaveBeenCalled();
});

test('source deep link highlights only the exact message and opens the original conversation as a handoff', async () => {
  mockParams = new URLSearchParams('conversation=chat-a&message=message-a');
  await act(async () => root.render(<Inbox {...fixtureProps} />));
  expect(container.querySelector('.source-message-selected').dataset.messageId).toBe('message-a');
  const handoff = Array.from(container.querySelectorAll('a')).find(link => link.textContent === 'Open original conversation');
  expect(handoff.getAttribute('href')).toBe('/customer-service/workspace/tools/chats?period=all&conversation=chat-a');
  expect(container.textContent).toContain('Use Gallabox to reply or change the chat status');
  expect(api.post).not.toHaveBeenCalled();
});
