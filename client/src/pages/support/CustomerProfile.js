import React from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { formatDubai, useServiceResource } from '../../components/customerService/serviceUtils';
import { Load } from './common';
import { workspaceRoot } from './navigation';

const freshness = { refreshIntervalMs: 30000, revalidateOnFocus: true };
const tabs = ['Account', 'Subscriptions', 'Conversations', 'Deliveries', 'Bags', 'Tickets'];

export default function CustomerProfile() {
  const { user_id } = useParams();
  const [params, setParams] = useSearchParams();
  const requestedTab = params.get('tab') === 'Requests' ? 'Tickets' : params.get('tab');
  const tab = tabs.includes(requestedTab) ? requestedTab : 'Account';
  const requestedOffset = Number(params.get('offset') || 0);
  const offset = Number.isSafeInteger(requestedOffset) && requestedOffset >= 0 ? requestedOffset : 0;
  const requestedConversationOffset = Number(params.get('conversationOffset') || 0);
  const conversationOffset = tab === 'Conversations' && Number.isSafeInteger(requestedConversationOffset) && requestedConversationOffset >= 0 ? requestedConversationOffset : 0;
  const state = useServiceResource('/customers/' + encodeURIComponent('matter:' + user_id) + '/context', conversationOffset ? { conversationOffset } : {}, 0, freshness);
  const c = state.data?.customer;
  const verified = c?.user_id === user_id && c?.customerId === 'matter:' + user_id;
  const tickets = useServiceResource(verified ? '/workspace/tickets' : null, { user_id, view: 'all', offset }, 0, freshness);
  const conversations = state.data?.conversations || [];
  const subscriptions = state.data?.subscriptions || [];
  const subscriptionsAvailable = state.data?.subscriptionSource?.state === 'available';
  function selectTab(next) {
    const query = new URLSearchParams(params);
    query.set('tab', next);
    query.delete('offset');
    query.delete('conversationOffset');
    setParams(query);
  }
  function page(next) {
    const query = new URLSearchParams(params);
    if (next) query.set('offset', String(next));
    else query.delete('offset');
    setParams(query);
  }
  function conversationPage(next) {
    const query = new URLSearchParams(params);
    query.set('tab', 'Conversations');
    if (next) query.set('conversationOffset', String(next));
    else query.delete('conversationOffset');
    setParams(query);
  }
  const chatLink = id => workspaceRoot + '/inbox?conversation=' + encodeURIComponent(id);
  return (
    <section className="user-directory">
      <Link className="back-button" to={workspaceRoot + '/users'}>‹ All users</Link>
      <Load state={state} />
      {c && !verified && <p role="alert">The returned account does not match this Matter user_id. Review the customer link before continuing.</p>}
      {verified && <>
        <div className="account-heading">
          <div className="account-identity">
            <span className="avatar" aria-hidden="true">{c.name?.[0]}</span>
            <div><h1>{c.name}</h1><p>user_id <strong>{c.user_id}</strong>{c.email && ' · ' + c.email}</p></div>
          </div>
          <button type="button" disabled={state.refreshing} onClick={() => { state.refresh(); tickets.refresh(); }}>Refresh</button>
        </div>
        <p className="muted" role="status">
          {state.data.sourceState === 'available' ? 'Customer roster' : 'Saved customer roster'}
          {state.data.observedAt ? ' observed ' + formatDubai(state.data.observedAt) : ' observation time unavailable'}.
          {state.data.sourceState !== 'available' && ' Current source data is unavailable; check it before taking an action.'}
        </p>
        <nav className="account-tabs" aria-label="Account sections">
          {tabs.map(name => <button key={name} aria-pressed={name === tab} className={name === tab ? 'active' : ''} onClick={() => selectTab(name)}>{name}</button>)}
        </nav>
        <div className="account-panel">
          {tab === 'Account' && <div className="account-overview">
            <section className="profile-section">
              <h2>Contact details</h2>
              <dl className="profile-details">
                {[['User ID', c.user_id], ['Email', c.email], ['Phone', c.phone]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || 'Not recorded'}</dd></div>)}
              </dl>
              <p>{subscriptionsAvailable ? subscriptions.length + ' recorded subscription' + (subscriptions.length === 1 ? '' : 's') + '.' : 'Live subscriptions unavailable.'}</p>
              <button type="button" onClick={() => selectTab('Subscriptions')}>View subscriptions</button>
            </section>
            <section className="profile-section">
              <h2>Recent conversations</h2>
              {conversations.slice(0, 5).map(chat => <p key={chat.id}><Link to={chatLink(chat.id)}>{chat.customerName || 'Captured conversation'}</Link><small className="block">{formatDubai(chat.lastMessageAt)} · {chat.providerStatus || 'Status unavailable'}</small></p>)}
              {!conversations.length && <p>No permitted conversations are linked to this account.</p>}
              {conversations.length > 0 && <button type="button" onClick={() => selectTab('Conversations')}>View conversations</button>}
            </section>
          </div>}
          {tab === 'Subscriptions' && <section className="profile-section">
            <h2>Subscriptions</h2>
            {subscriptionsAvailable && <p>Checked {formatDubai(state.data.subscriptionSource.observedAt)}</p>}
            {!subscriptionsAvailable && <p role="status">Live subscriptions are unavailable. Refresh to try again.</p>}
            {subscriptionsAvailable && <div className="table-scroll"><table className="account-table"><thead><tr>{['Subscription', 'Plan', 'Status', 'Start', 'End'].map(label => <th key={label}>{label}</th>)}</tr></thead>
              <tbody>{subscriptions.map(s => <tr key={s.subscriptionId}><td>{s.subscriptionId}</td><td>{s.planName || 'Not recorded'}</td><td>{s.status || 'Not recorded'}</td><td>{s.startDate || 'Not recorded'}</td><td>{s.endDate || 'Not recorded'}</td></tr>)}</tbody>
            </table></div>}
            {subscriptionsAvailable && !subscriptions.length && <p>No subscriptions were returned by the customer source.</p>}
          </section>}
          {tab === 'Conversations' && <section className="profile-section">
            <h2>Conversations</h2>
            <div className="table-scroll"><table className="account-table"><thead><tr><th>Conversation</th><th>Latest message</th><th>Chat status</th><th>Account link</th></tr></thead>
              <tbody>{conversations.map(chat => <tr key={chat.id}><td><Link to={chatLink(chat.id)}>{chat.customerName || 'Captured conversation'}</Link><small className="block">{chat.externalConversationId || chat.id}</small></td><td>{formatDubai(chat.lastMessageAt)}</td><td>{chat.providerStatus || 'Unavailable'}</td><td>{chat.navigationOverride ? 'Reviewed navigation link' : chat.identityState === 'current_contact_recorded' ? 'Recorded contact; rechecked on opening' : 'Needs account review'}</td></tr>)}</tbody>
            </table></div>
            {!conversations.length && <p>No permitted conversations are linked to this account.</p>}
            {conversations.length > 0 && <p>Showing {conversationOffset + 1}–{conversationOffset + conversations.length} of {state.data.conversationCount ?? conversations.length} permitted linked conversations.</p>}
            <div className="profile-pagination">
              {conversationOffset > 0 && <button type="button" onClick={() => conversationPage(Math.max(0, conversationOffset - 25))}>Previous conversations</button>}
              {state.data.conversationsHasMore && <button type="button" onClick={() => conversationPage(state.data.conversationsNextOffset)}>Next conversations</button>}
            </div>
          </section>}
          {['Tickets', 'Bags', 'Deliveries'].includes(tab) && <section className="profile-section">
            <h2>{tab}</h2><Load state={tickets} />
            {tab !== 'Tickets' && <p>Open an associated ticket to inspect the permitted {tab.toLowerCase()} records for this customer. The account link is checked again before records are shown.</p>}
            <div className="table-scroll"><table className="account-table"><thead><tr><th>Ticket</th><th>Status</th><th>Next action due</th></tr></thead><tbody>
              {(tickets.data?.tickets || []).map(t => <tr key={t.id}><td><Link to={tab === 'Tickets' ? workspaceRoot + '/tickets/' + encodeURIComponent(t.id) : workspaceRoot + '/operations?ticket=' + encodeURIComponent(t.id) + '&kind=' + (tab === 'Bags' ? 'bag' : 'delivery')}>{t.title}</Link></td><td>{t.status}</td><td>{t.status === 'resolved' ? 'Resolved' : formatDubai(t.dueAt)}</td></tr>)}
            </tbody></table></div>
            {tickets.data?.tickets.length === 0 && <p>No tickets with a verified stored user_id were found. Older records without that identity need reconciliation before they appear here.</p>}
            <div className="profile-pagination">
              {offset > 0 && <button type="button" onClick={() => page(Math.max(0, offset - 50))}>Previous tickets</button>}
              {tickets.data?.hasMore && <button type="button" onClick={() => page(tickets.data.nextOffset)}>Next tickets</button>}
            </div>
          </section>}
        </div>
      </>}
    </section>
  );
}
