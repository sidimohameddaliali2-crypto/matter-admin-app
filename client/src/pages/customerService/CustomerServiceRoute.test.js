import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import CustomerServiceRoute from './CustomerServiceRoute';
import { customerServiceRedirect, workspaceToolsRoot } from '../support/navigation';

let mockLocation;
jest.mock('react-router-dom', () => ({
  useLocation: () => mockLocation,
  Navigate: ({ to, replace }) => <a href={to} data-replace={replace}>Redirect</a>
}), { virtual: true });
jest.mock('../support/navigation', () => ({
  ...jest.requireActual('../support/navigation'),
  customerServiceRedirect: location => jest.requireActual('../support/navigation').customerServiceRedirect(location, true)
}));
jest.mock('./CustomerService', () => ({ tools }) => <p>{tools ? 'Existing customer service tools' : 'Existing customer service inbox'}</p>);

global.IS_REACT_ACT_ENVIRONMENT = true;
let container, root;
beforeEach(() => {
  mockLocation = { pathname: '/customer-service/chats', search: '?conversation=thread&q=Example', hash: '' };
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

test('an old inbox bookmark redirects to the workspace and preserves the selected thread', async () => {
  await act(async () => root.render(<CustomerServiceRoute />));
  expect(container.querySelector('a').getAttribute('href')).toBe('/customer-service/workspace/inbox?conversation=thread&q=Example');
  expect(container.querySelector('a').getAttribute('data-replace')).toBe('true');
  expect(container.textContent).not.toContain('Existing customer service');
});

test('the review-link destination renders the existing tools instead of redirecting back to the inbox', async () => {
  mockLocation.pathname = workspaceToolsRoot + '/chats';
  await act(async () => root.render(<CustomerServiceRoute />));
  expect(container.textContent).toBe('Existing customer service tools');
  expect(container.querySelector('a')).toBeNull();
});

test.each(['reviews', 'summary', 'reporting', 'problems', 'customers'])(
  'old %s bookmarks keep the selected scope in the corresponding tools page', section => {
    expect(customerServiceRedirect({ pathname: '/customer-service/' + section, search: '?period=all&conversation=thread', hash: '#source' }))
      .toBe(workspaceToolsRoot + '/' + section + '?period=all&conversation=thread#source');
  }
);

test.each(['?conversation=thread&request=issue', '?conversation=thread&reviewLink=1'])(
  'a selected request or account review remains in its conversation tool: %s', search => {
    expect(customerServiceRedirect({ pathname: '/customer-service/chats', search }))
      .toBe(workspaceToolsRoot + '/chats' + search);
  }
);

test('conversation tools without a selected conversation return to the one inbox', async () => {
  mockLocation = { pathname: workspaceToolsRoot + '/chats', search: '?q=Example', hash: '' };
  await act(async () => root.render(<CustomerServiceRoute />));
  expect(container.querySelector('a').getAttribute('href')).toBe('/customer-service/workspace/inbox?q=Example');
  expect(container.textContent).not.toContain('Existing customer service tools');
});

test.each(['?assignment=mine', '?status=all', '?from=2026-12-01&to=2026-12-04', '?categoryId=delivery'])(
  'an old queue URL never reopens the competing inbox: %s', search => {
    expect(customerServiceRedirect({ pathname: '/customer-service/chats', search }))
      .toBe('/customer-service/workspace/inbox' + search);
  }
);

test('a closed-chat bookmark selects the new closed inbox view', () => {
  expect(customerServiceRedirect({ pathname: '/customer-service/chats/', search: '?status=resolved&conversation=thread' }))
    .toBe('/customer-service/workspace/inbox?status=resolved&conversation=thread&view=resolved');
});

test('turning the workspace flag off retains the existing inbox and recovers tool bookmarks', () => {
  const redirect = jest.requireActual('../support/navigation').customerServiceRedirect;
  expect(redirect(mockLocation, false)).toBeNull();
  expect(redirect({ pathname: workspaceToolsRoot + '/chats', search: '?conversation=thread&request=issue' }, false))
    .toBe('/customer-service/chats?conversation=thread&request=issue');
  expect(redirect({ pathname: workspaceToolsRoot }, false)).toBe('/customer-service/summary');
});
