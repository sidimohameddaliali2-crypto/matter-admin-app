import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import SupportWorkspace from './SupportWorkspace';
import Inbox from './Inbox';
import { useCommand } from './common';
import { workspaceSection } from './navigation';
import api from '../../utils/api';

jest.mock('../../utils/api', () => ({ get: jest.fn(), post: jest.fn() }));
jest.mock('./navigation', () => ({
  ...jest.requireActual('./navigation'),
  workspaceEnabled: true
}));
jest.mock(
  'react-router-dom',
  () => ({
    Routes: ({ children }) => children,
    Route: () => null,
    Navigate: () => null,
    Link: () => null,
    useSearchParams: () => [new URLSearchParams(), jest.fn()],
    useNavigate: () => jest.fn()
  }),
  { virtual: true }
);
global.IS_REACT_ACT_ENVIRONMENT = true;

let root, container;
const store = configureStore({
  reducer: { auth: () => ({ user: { _id: 'fixture-staff' } }) }
});
beforeEach(() => {
  jest.resetAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
test('deep links keep their parent navigation active', () => {
  expect(workspaceSection('/customer-service/workspace')).toBe('tickets');
  expect(workspaceSection('/customer-service/workspace/tickets/abc')).toBe(
    'tickets'
  );
  expect(workspaceSection('/customer-service/workspace/users/0007')).toBe(
    'users'
  );
  expect(workspaceSection('/customer-service/chats')).toBe('');
});
test.each([
  [
    { capabilities: { view: false } },
    'Active customer-service membership required.'
  ],
  [
    { capabilities: { view: true } },
    'Support workspace is disabled on this server.'
  ],
  [
    { capabilities: { view: true }, supportWorkspace: true },
    'Isolated preview requires the fictional support server.'
  ]
])(
  'unapproved access and fixture mismatches stop downstream reads',
  async (data, message) => {
    const original = process.env.REACT_APP_SUPPORT_FIXTURE;
    process.env.REACT_APP_SUPPORT_FIXTURE = 'true';
    try {
      api.get.mockResolvedValue({ data: { data } });
      await act(async () =>
        root.render(
          <Provider store={store}>
            <SupportWorkspace />
          </Provider>
        )
      );
      expect(container.textContent).toContain(message);
      expect(api.get.mock.calls.map(([url]) => url)).toEqual([
        '/customer-service/me'
      ]);
      expect(api.post).not.toHaveBeenCalled();
    } finally {
      if (original === undefined) delete process.env.REACT_APP_SUPPORT_FIXTURE;
      else process.env.REACT_APP_SUPPORT_FIXTURE = original;
    }
  }
);
test('a failed account read still permits ticket intake from its source message', async () => {
  const conversation = {
    _id: 'fixture-conversation',
    customerId: 'matter:0007',
    customerName: 'Fixture customer',
    sourceAccountMatched: true
  };
  const message = {
    _id: 'fixture-message',
    conversationId: conversation._id,
    authorType: 'customer',
    text: 'Please check my delivery.'
  };
  const prefix = '/customer-service';
  const payloads = {
    '/conversations': { conversations: [conversation] },
    '/conversations/fixture-conversation': { conversation, messages: [message] },
    '/workspace/conversations/fixture-conversation/account': { user_id: '0007' },
    '/requests': { requests: [] }
  };
  api.get.mockImplementation(async (url) => {
    const path = url.slice(prefix.length);
    if (path === '/customers/matter%3A0007/context')
      throw Error('Account context is unavailable.');
    return { data: { data: payloads[path] } };
  });

  await act(async () => root.render(
    <Inbox caps={{ assignRequests: true }} definitions={{ topics: [] }} owners={[]} />
  ));
  expect(container.textContent).toContain('Account context is unavailable.');
  expect(container.querySelector('.desk-customer-name a')).toBeNull();
  await act(async () => container.querySelector('[data-create-ticket]').click());
  expect(container.querySelector('form').textContent).toContain(
    'This ticket keeps the source message. An account is attached only if its identity can be verified.'
  );
  expect(api.post).not.toHaveBeenCalled();
});
test('retrying an unconfirmed command reuses its ID until the response confirms it', async () => {
  const saved = jest.fn();
  function Button() {
    const command = useCommand(saved);
    return (
      <button
        onClick={() =>
          command.save('/requests/example/commands', {
            operation: 'priority',
            priority: 'high',
            version: 2
          })
        }
      >
        Save
      </button>
    );
  }
  api.post
    .mockRejectedValueOnce(Error('Transport interrupted'))
    .mockResolvedValueOnce({ data: { data: { version: 3 } } });
  await act(async () => root.render(<Button />));
  await act(async () => container.querySelector('button').click());
  await act(async () => container.querySelector('button').click());
  expect(api.post.mock.calls[1]).toEqual(api.post.mock.calls[0]);
  expect(saved).toHaveBeenCalledTimes(1);
});
