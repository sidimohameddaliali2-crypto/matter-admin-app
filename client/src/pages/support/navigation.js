export const workspaceRoot = '/customer-service/workspace';
export const workspaceToolsRoot = workspaceRoot + '/tools';
export const workspaceEnabled =
  process.env.REACT_APP_SUPPORT_WORKSPACE === 'true';
export const customerServiceEntry = workspaceEnabled
  ? workspaceRoot + '/inbox'
  : '/customer-service/chats';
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
  const section = path.slice(workspaceRoot.length + 1).split('/')[0];
  return section === 'tools' ? 'settings' : section;
}

export function customerServiceRedirect(location, enabled = workspaceEnabled) {
  const { pathname, search = '', hash = '' } = location;
  if (pathname === workspaceToolsRoot || pathname.startsWith(workspaceToolsRoot + '/')) {
    const section = pathname.slice(workspaceToolsRoot.length).split('/')[1] || 'summary';
    if (enabled) {
      return section === 'chats' && !new URLSearchParams(search).get('conversation')
        ? customerServiceRedirect({ pathname: '/customer-service/chats', search, hash }, true)
        : null;
    }
    return '/customer-service/' + section + search + hash;
  }
  if (!enabled) return null;
  const section = pathname.split('/')[2] || 'chats';
  if (section !== 'chats') return workspaceToolsRoot + '/' + section + search + hash;
  const query = new URLSearchParams(search);
  const needsTools = query.get('conversation') && (query.has('request') || query.get('reviewLink') === '1');
  if (needsTools) return workspaceToolsRoot + '/chats' + search + hash;
  if (query.get('status') === 'resolved') query.set('view', 'resolved');
  const suffix = query.toString();
  return workspaceRoot + '/inbox' + (suffix ? '?' + suffix : '') + hash;
}
