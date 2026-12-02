export const workspaceRoot = '/customer-service/workspace';
export const workspaceEnabled =
  process.env.REACT_APP_SUPPORT_WORKSPACE === 'true';
export const workspaceLinks = [
  ['overview', 'Overview'],
  ['inbox', 'Inbox'],
  ['tickets', 'Tickets'],
  ['users', 'Users'],
  ['operations', 'Operations'],
  ['knowledge', 'Knowledge base'],
  ['settings', 'Settings']
];

export function workspaceSection(path) {
  if (path === workspaceRoot || path === workspaceRoot + '/') return 'tickets';
  if (!path.startsWith(workspaceRoot + '/')) return '';
  return path.slice(workspaceRoot.length + 1).split('/')[0];
}
