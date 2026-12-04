import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import Layout from './Layout';

let mockPathname, mockUser;
jest.mock('../pages/support/navigation', () => ({
  ...jest.requireActual('../pages/support/navigation'),
  workspaceEnabled: true
}));
jest.mock('react-router-dom', () => ({
  Link: ({ to, children, reloadDocument, ...props }) => <a href={to} {...props}>{children}</a>,
  useLocation: () => ({ pathname: mockPathname }),
  useMatch: () => null,
  useNavigate: () => jest.fn()
}), { virtual: true });
jest.mock('react-redux', () => ({
  useDispatch: () => jest.fn(),
  useSelector: select => select({ auth: { user: mockUser } })
}));
jest.mock('../store/slices/authSlice', () => ({ logout: () => ({ type: 'auth/logout' }) }));
jest.mock('./users/UserAvatar', () => () => <span>QA</span>);

global.IS_REACT_ACT_ENVIRONMENT = true;
let container, root;
beforeEach(() => {
  mockPathname = '/customer-service/workspace/inbox';
  mockUser = { role: 'manager', permissions: { customer_service: true } };
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

test('each staff menu exposes one support workspace and no duplicate old inbox entry', async () => {
  await act(async () => root.render(<Layout><p>Inbox</p></Layout>));
  for (const menu of container.querySelectorAll('nav[aria-label="Main"]')) {
    expect(menu.querySelector('a[href="/customer-service/chats"]')).toBeNull();
    expect([...menu.querySelectorAll('button')].filter(button => button.textContent === 'Support workspace')).toHaveLength(1);
    expect(menu.querySelector('a[href="/customer-service/workspace/inbox"]').getAttribute('aria-current')).toBe('page');
  }
});

test('tools stay within the same expanded workspace with Settings selected', async () => {
  mockPathname = '/customer-service/workspace/tools/chats';
  await act(async () => root.render(<Layout><p>Conversation tools</p></Layout>));
  for (const menu of container.querySelectorAll('nav[aria-label="Main"]')) {
    expect(menu.querySelector('a[href="/customer-service/workspace/settings"]').getAttribute('aria-current')).toBe('page');
    expect(menu.querySelector('a[href="/customer-service/workspace/inbox"]')).not.toBeNull();
    expect(menu.querySelector('a[href="/customer-service/chats"]')).toBeNull();
  }
});

test('the consolidated entry still requires the existing customer-service permission', async () => {
  mockUser.permissions.customer_service = false;
  await act(async () => root.render(<Layout><p>Other work</p></Layout>));
  expect(container.querySelector('a[href="/customer-service/workspace/inbox"]')).toBeNull();
  expect(container.querySelector('a[href="/customer-service/chats"]')).toBeNull();
  expect(container.textContent).not.toContain('Support workspace');
});
