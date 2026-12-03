import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { idOf, useServiceResource } from '../../components/customerService/serviceUtils';
import { Load } from './common';
import { workspaceRoot } from './navigation';

const freshness = { revalidateOnFocus: true };
const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' });
const dateValue = value => value && Number.isFinite(Date.parse(value)) ? new Date(value) : null;

function period(sub) {
  const start = dateValue(sub.startDate), end = dateValue(sub.endDate);
  if (start && end) return start <= end ? day.formatRange(start, end) : day.format(start) + ' – ' + day.format(end);
  if (start) return 'From ' + day.format(start);
  if (end) return 'Until ' + day.format(end);
  return sub.subscriptionId || 'Dates unavailable';
}

export function Subscriptions({ state, account }) {
  const [expanded, setExpanded] = useState(() => !window.matchMedia?.('(max-width: 740px)').matches);
  const [showAll, setShowAll] = useState(false);
  const ready = !state.error && state.data?.sourceState === 'available' && state.data?.subscriptionSource?.state === 'available' && state.data?.customer?.user_id === account.user_id && Array.isArray(state.data?.subscriptions);
  if (!ready) return <div className="desk-sub-state"><span>Subscriptions</span><Load state={state} />{!state.loading && !state.error && <button onClick={state.refresh}>Unavailable · Retry</button>}</div>;
  const rows = state.data.subscriptions;
  if (!rows.length) return <div className="desk-field"><span>Subscriptions</span><span>None recorded</span></div>;
  const active = rows.filter(row => String(row.status).toLowerCase() === 'active');
  const ordered = [...rows].sort((a,b) => Number(active.includes(b)) - Number(active.includes(a)) || (Date.parse(b.startDate) || 0) - (Date.parse(a.startDate) || 0));
  const visible = showAll ? ordered : ordered.slice(0,2);
  return <>
    <button className="desk-sub-toggle desk-field" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <span>Subscriptions</span><span>{active.length} active · {rows.length} total <ChevronDown size={14} aria-hidden="true" /></span>
    </button>
    {expanded && <div className="desk-plans">
      <ul aria-label="Customer subscriptions">{visible.map(sub => <li key={sub.subscriptionId}>
        <span title={sub.subscriptionId}>{sub.planName || sub.subscriptionId}</span>
        <small>{period(sub)}</small>
        <span className={'desk-status ' + (String(sub.status).toLowerCase() === 'active' ? 'current' : '')}>{sub.status || 'Unknown'}</span>
      </li>)}</ul>
      {rows.length > 2 && <button className="desk-link" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer subscriptions' : 'View all ' + rows.length + ' subscriptions'}</button>}
    </div>}
  </>;
}

export function LinkedOperations({ ticket }) {
  const links = ticket.operationLinks || [];
  const delivery = links.length === 1 && links[0].kind === 'delivery' ? links[0] : null;
  const result = useServiceResource(delivery ? '/workspace/tickets/' + encodeURIComponent(idOf(ticket)) + '/operations' : null,
    { kind: 'delivery' }, ticket.version, freshness);
  const record = !result.error && !result.loading && result.data?.user_id === delivery?.user_id &&
    result.data?.records?.find(row => idOf(row) === delivery?.targetId);
  const date = dateValue(record?.scheduledTime);
  const label = record ? [date && day.format(date), record.status].filter(Boolean).join(' · ') : '';
  return <div className="desk-field"><span>{delivery ? 'Linked delivery' : 'Operations'}</span>
    <Link className="desk-link" to={workspaceRoot + '/operations?ticket=' + encodeURIComponent(idOf(ticket))}>
      {label || (links.length ? 'View linked records (' + links.length + ')' : 'View records')}</Link></div>;
}

function RecentTickets({ userId, ticket }) {
  const state = useServiceResource('/workspace/tickets', { user_id: userId, view: 'all' }, ticket.version, freshness);
  const rows = (state.data?.tickets || []).filter(row => row.user_id === userId && row.id !== idOf(ticket));
  return <section className="desk-group desk-recent"><h2>Recent tickets</h2><Load state={state} />
    {!state.error && rows.slice(0,2).map(row => <Link key={row.id} to={workspaceRoot + '/tickets/' + encodeURIComponent(row.id)}>
      <span>{row.title || 'Untitled ticket'}</span><small>{dateValue(row.receivedAt) ? day.format(dateValue(row.receivedAt)) : 'Date unavailable'}</small>
      <span className={'desk-status ' + (row.status === 'resolved' ? 'current' : '')}>{row.status}</span>
    </Link>)}
    {!state.loading && !state.error && !rows.length && <p>No other tickets on this account.</p>}
    {(rows.length > 2 || state.data?.hasMore) && <Link className="desk-link" to={workspaceRoot + '/users/' + encodeURIComponent(userId) + '?tab=Tickets'}>View account tickets</Link>}
  </section>;
}

export default function TicketInspector({ ticket, children }) {
  const confirmed = useServiceResource('/workspace/conversations/' + encodeURIComponent(ticket.conversationId) + '/account', {}, ticket.version, freshness);
  const account = confirmed.data;
  const current = !confirmed.error && !confirmed.loading && account?.user_id && (!ticket.user_id || ticket.user_id === account.user_id);
  const context = useServiceResource(current ? '/customers/' + encodeURIComponent(account.customerId) + '/context' : null, {}, ticket.version, freshness);
  const name = (current && account.name) || ticket.customerName || 'Unknown customer';
  return <aside className="ticket-sidebar" aria-label="Ticket information">
    <section className="desk-group desk-customer"><h2>Customer</h2>
      <div className="desk-customer-name"><span className="desk-avatar" aria-hidden="true">{name.split(/\s+/).filter(Boolean).slice(0,2).map(w => w[0]).join('')}</span>
        {current ? <Link to={workspaceRoot + '/users/' + encodeURIComponent(account.user_id)}>{name}</Link> : <strong>{name}</strong>}
      </div>
      <Load state={confirmed} />
      {current ? <><div className="desk-field"><span>Account ID</span><span>{account.user_id}</span></div>
        <Subscriptions key={account.user_id} state={context} account={account} /></> : !confirmed.loading && <p>Account not confirmed</p>}
    </section>
    {children}
    {current && <RecentTickets userId={account.user_id} ticket={ticket} />}
  </aside>;
}
