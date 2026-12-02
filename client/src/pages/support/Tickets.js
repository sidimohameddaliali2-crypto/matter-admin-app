// Staff list adapted from Frappe Helpdesk v16.2.2 SetupPreviewDesk.vue (AGPL-3.0).
import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  formatDubai,
  useServiceResource
} from '../../components/customerService/serviceUtils';
import { Load } from './common';
import { workspaceRoot } from './navigation';

const views = {
  open: 'All open',
  mine: 'Mine',
  unassigned: 'Unassigned',
  waiting: 'Waiting',
  resolved: 'Resolved',
  overdue: 'Overdue'
};
export function TicketTable({ rows, owners, asOf }) {
  return (
    <table className="workspace-tickets" aria-label="Support requests">
      <thead>
        <tr>
          {[
            'Ticket',
            'Subject',
            'Status',
            'Assigned to',
            'Due',
            'Priority'
          ].map((v) => (
            <th key={v}>{v}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => {
          const owner = owners?.find((o) => String(o._id) === t.ownerId);
          const late =
            t.dueAt &&
            t.status !== 'resolved' &&
            Date.parse(t.dueAt) < Date.parse(asOf);
          const remaining = (Date.parse(t.dueAt) - Date.parse(asOf)) / 60000;
          const dueLabel =
            t.status === 'resolved'
              ? 'Completed'
              : !Number.isFinite(remaining)
                ? 'No due time'
                : late
                  ? 'Overdue'
                  : remaining < 60
                    ? 'In ' + Math.max(1, Math.round(remaining)) + 'm'
                    : remaining < 1440
                      ? 'In ' + Math.round(remaining / 60) + 'h'
                      : new Intl.DateTimeFormat('en-GB', {
                          month: 'short',
                          day: 'numeric',
                          timeZone: 'Asia/Dubai'
                        }).format(new Date(t.dueAt));
          return (
            <tr key={t.id}>
              <td title={t.id}>{t.id}</td>
              <td>
                <Link to={workspaceRoot + '/tickets/' + t.id}>{t.title}</Link>
                <small>
                  {t.customerName}
                  {t.user_id && ' · user_id ' + t.user_id}
                </small>
                <small className="mobile-ticket-ref">
                  {t.id} · {dueLabel}
                </small>
              </td>
              <td>
                <span className={'status-dot ' + t.status} />
                {t.status}
              </td>
              <td>
                {owner?.displayName && (
                  <span className="owner-avatar" aria-hidden="true">
                    {owner.displayName.charAt(0)}
                  </span>
                )}
                {owner?.displayName ||
                  (t.ownerId ? 'Recorded owner' : 'Unassigned')}
              </td>
              <td>
                <span
                  className={
                    late
                      ? 'late'
                      : t.dueAt && t.status !== 'resolved'
                        ? 'due-badge'
                        : ''
                  }
                  title={formatDubai(t.dueAt)}
                >
                  {dueLabel}
                </span>
              </td>
              <td>
                {t.priority && (
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 11 12"
                    aria-hidden="true"
                  >
                    {[4, 8, 12].map((height, i) => (
                      <rect
                        key={height}
                        x={i * 4}
                        y={12 - height}
                        width="2.5"
                        height={height}
                        rx=".5"
                        fill={
                          i < { high: 3, medium: 2, low: 1 }[t.priority]
                            ? '#445249'
                            : '#d9dedb'
                        }
                      />
                    ))}
                  </svg>
                )}{' '}
                {t.priority || 'Unset'}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export default function Tickets({ owners, definitions, overview = false }) {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') || 'open',
    sort = params.get('sort') || (overview ? 'due' : 'newest');
  const q = params.get('q') || '',
    priority = params.get('priority') || '',
    type = params.get('type') || '',
    offset = Number(params.get('offset') || 0);
  const state = useServiceResource('/workspace/tickets', {
    view,
    sort,
    q,
    priority,
    type,
    offset,
    ...(params.get('user_id') ? { user_id: params.get('user_id') } : {})
  });
  const followups = useServiceResource(
    overview ? '/request-follow-ups' : null,
    { queue: 'mine' }
  );
  const report = useServiceResource(overview ? '/request-report' : null, {
    limit: 1
  });
  const count = state.data?.counts;
  function change(key, value) {
    const next = new URLSearchParams(params);
    if (key !== 'offset') next.delete('offset');
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: key === 'q' });
  }
  const listLink = (v) => workspaceRoot + '/tickets?view=' + v;
  return (
    <section className={overview ? 'overview-page' : 'tickets-page'}>
      <div className="page-heading">
        <div>
          <h1>{overview ? 'Today’s work' : 'Tickets'}</h1>
          <p>
            {overview
              ? new Intl.DateTimeFormat('en-GB', {
                  dateStyle: 'full',
                  timeZone: 'Asia/Dubai'
                }).format(new Date())
              : 'Every request, connected to the right user.'}
          </p>
        </div>
        <Link to={overview ? listLink('mine') : workspaceRoot + '/inbox'}>
          {overview ? 'View my tickets' : 'New ticket from Inbox'}
        </Link>
      </div>
      {overview ? (
        <>
          <div className="metrics-row">
            {[
              ['open', 'Open work'],
              ['overdue', 'Overdue'],
              ['unassigned', 'Unassigned'],
              ['waiting', 'Waiting']
            ].map(([v, label]) => (
              <Link key={v} to={listLink(v)}>
                <span>{label}</span>
                <strong>{count?.[v] ?? '…'}</strong>
              </Link>
            ))}
          </div>
          <div className="section-heading">
            <h2>Needs attention</h2>
            <Link to={listLink('open')}>View all tickets</Link>
          </div>
        </>
      ) : (
        <>
          <nav className="ticket-views" aria-label="Ticket views">
            {Object.entries(views).map(([v, label]) => (
              <button
                key={v}
                aria-pressed={view === v}
                className={view === v ? 'active' : ''}
                onClick={() => change('view', v)}
              >
                {label} <span>{count?.[v] ?? '…'}</span>
              </button>
            ))}
          </nav>
          <div className="ticket-toolbar">
            <input
              aria-label="Search tickets"
              placeholder="Search tickets"
              value={q}
              onChange={(e) => change('q', e.target.value)}
            />
            <select
              aria-label="Filter ticket priority"
              value={priority}
              onChange={(e) => change('priority', e.target.value)}
            >
              {['', 'high', 'medium', 'low', 'unset'].map((p) => (
                <option key={p} value={p}>
                  {p || 'All priorities'}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter ticket type"
              value={type}
              onChange={(e) => change('type', e.target.value)}
            >
              <option value="">All types</option>
              {definitions?.ticketTypes.types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {!t.active ? ' (archived)' : ''}
                </option>
              ))}
            </select>
            <select
              aria-label="Sort tickets"
              value={sort}
              onChange={(e) => change('sort', e.target.value)}
            >
              <option value="newest">Newest first</option>
              <option value="due">Due soonest</option>
            </select>
          </div>
        </>
      )}
      <Load state={state} />
      {state.data && (
        <>
          <TicketTable
            rows={
              overview ? state.data.tickets.slice(0, 5) : state.data.tickets
            }
            owners={owners}
            asOf={state.data.asOf}
          />
          {!state.data.tickets.length && (
            <p className="empty-inline">No tickets match this view.</p>
          )}
          {!overview && (
            <div className="list-footer">
              {count[view]} tickets{' '}
              {offset > 0 && (
                <button
                  onClick={() => change('offset', Math.max(0, offset - 50))}
                >
                  Previous
                </button>
              )}{' '}
              {offset + 50 < count[view] && (
                <button onClick={() => change('offset', offset + 50)}>
                  Next
                </button>
              )}
            </div>
          )}
        </>
      )}
      {overview && (
        <section className="overview-section">
          <h2>Team workload</h2>
          {state.data?.workload.map((w) => (
            <p key={w.ownerId || 'unassigned'}>
              {owners?.find((o) => String(o._id) === w.ownerId)?.displayName ||
                (w.ownerId ? 'Recorded owner' : 'Unassigned')}{' '}
              · {w.open} open
            </p>
          ))}
        </section>
      )}
      {overview && (
        <section className="overview-section">
          <h2>Request outcomes</h2>
          <Load state={report} />
          {report.data && (
            <>
              <p>{report.data.scope}</p>
              {Object.entries(report.data.outcomeCounts)
                .filter(([key]) => key !== 'non_customer')
                .map(([key, n]) => (
                  <p key={key}>
                    {key.replaceAll('_', ' ')} · {n}
                  </p>
                ))}
            </>
          )}
        </section>
      )}
      {overview && (
        <section className="overview-section">
          <h2>My follow-ups</h2>
          <Load state={followups} />
          {followups.data?.followups?.map((f) => (
            <p key={f.id}>
              <Link to={workspaceRoot + '/tickets/' + f.requestId}>
                {f.action}
              </Link>{' '}
              · {formatDubai(f.dueAt)}
            </p>
          ))}
          {followups.data?.followups?.length === 0 && (
            <p>No open follow-ups.</p>
          )}
        </section>
      )}
    </section>
  );
}
