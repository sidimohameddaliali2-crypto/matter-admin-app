import React, { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  formatDubai,
  useServiceResource
} from '../../components/customerService/serviceUtils';
import { Load, useCommand } from './common';
import { workspaceRoot } from './navigation';

export function Users() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '',
    page = Number(params.get('page') || 1);
  const status = params.get('status') || '';
  const state = useServiceResource('/customers', {
    q,
    page,
    pageSize: 50,
    subscriptionStatus: status
  });
  function filter(next) {
    setParams({ q, status, ...next }, { replace: true });
  }
  return (
    <section className="user-directory">
      <div className="page-heading">
        <h1>Users</h1>
      </div>
      <div className="directory-toolbar">
        <div className="directory-search">
          <input
            aria-label="Search users"
            placeholder="Search name, email or user_id"
            value={q}
            onChange={(e) => filter({ q: e.target.value })}
          />
        </div>
        <label className="status-control">
          Status{' '}
          <select
            value={status}
            onChange={(e) => filter({ status: e.target.value })}
          >
            {['', 'active', 'paused', 'expired', 'cancelled'].map((k) => (
              <option key={k} value={k}>
                {k || 'All statuses'}
              </option>
            ))}
          </select>
        </label>
        <span className="directory-count">
          {state.data?.total ?? '…'} accounts
        </span>
      </div>
      <Load state={state} />
      <div className="table-scroll">
        <table className="account-table directory-table">
          <thead>
            <tr>
              <th>User</th>
              <th>user_id</th>
              <th>Subscription</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {state.data?.records.map((c) => (
              <tr key={c.key}>
                <td>
                  {c.user_id ? (
                    <Link
                      className="user-name-button"
                      to={
                        workspaceRoot +
                        '/users/' +
                        encodeURIComponent(c.user_id)
                      }
                    >
                      {c.name}
                    </Link>
                  ) : (
                    c.name
                  )}
                  <small className="block">{c.email}</small>
                </td>
                <td>{c.user_id || 'Unresolved'}</td>
                <td>{c.subscriptions.length} recorded</td>
                <td>
                  {[
                    ...new Set(
                      c.subscriptions.map((s) => s.status).filter(Boolean)
                    )
                  ].join(', ') || 'Not recorded'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {page > 1 && (
        <button onClick={() => filter({ page: page - 1 })}>Previous</button>
      )}{' '}
      {page * 50 < state.data?.total && (
        <button onClick={() => filter({ page: page + 1 })}>Next</button>
      )}
    </section>
  );
}
export function Profile() {
  const { user_id } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'Account';
  const state = useServiceResource(
    '/customers/' + encodeURIComponent('matter:' + user_id) + '/context'
  );
  const c = state.data?.customer;
  const tickets = useServiceResource(
    c?.user_id === user_id ? '/workspace/tickets' : null,
    { user_id, view: 'open' }
  );
  const detailTabs = [
    'Account',
    'Subscriptions',
    'Deliveries',
    'Bags',
    'Requests'
  ];
  return (
    <section className="user-directory">
      <Link className="back-button" to={workspaceRoot + '/users'}>
        ‹ All users
      </Link>
      <Load state={state} />
      {c &&
        (c.user_id === user_id ? (
          <>
            <div className="account-heading">
              <div className="account-identity">
                <span className="avatar">{c.name?.[0]}</span>
                <div>
                  <h1>{c.name}</h1>
                  <p>
                    user_id <strong>{c.user_id}</strong> · {c.email}
                  </p>
                </div>
              </div>
              <Link to={workspaceRoot + '/inbox'}>New request from Inbox</Link>
            </div>
            <nav className="account-tabs" aria-label="Account sections">
              {detailTabs.map((t) => (
                <button
                  key={t}
                  aria-pressed={t === tab}
                  className={t === tab ? 'active' : ''}
                  onClick={() => setParams({ tab: t })}
                >
                  {t}
                </button>
              ))}
            </nav>
            <div className="account-panel">
              {tab === 'Account' && (
                <div className="account-overview">
                  <section className="profile-section">
                    <h2>Contact details</h2>
                    <dl className="profile-details">
                      {[
                        ['User ID', c.user_id],
                        ['Email', c.email],
                        ['Phone', c.phone],
                        ['Observed', formatDubai(state.data.observedAt)]
                      ].map(([label, value]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value || 'Not recorded'}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                  <section className="profile-section">
                    <h2>Operational profiles</h2>
                    {state.data.operationalProfiles?.map((p, i) => (
                      <p key={i}>
                        {p.customerId} ·{' '}
                        {p.subscriptionId || 'No subscription reference'}
                      </p>
                    ))}
                    {!state.data.operationalProfiles?.length && (
                      <p>No verified profile references returned.</p>
                    )}
                  </section>
                </div>
              )}
              {tab === 'Subscriptions' && (
                <section className="profile-section">
                  <h2>Subscriptions</h2>
                  <div className="table-scroll">
                    <table className="account-table">
                      <thead>
                        <tr>
                          <th>Subscription</th>
                          <th>Plan</th>
                          <th>Status</th>
                          <th>Start</th>
                          <th>End</th>
                        </tr>
                      </thead>
                      <tbody>
                        {state.data.subscriptions.map((s) => (
                          <tr key={s.subscriptionId}>
                            <td>{s.subscriptionId}</td>
                            <td>{s.planName}</td>
                            <td>{s.status}</td>
                            <td>{s.startDate}</td>
                            <td>{s.endDate}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
              {['Requests', 'Bags', 'Deliveries'].includes(tab) && (
                <section className="profile-section">
                  <h2>{tab}</h2>
                  <Load state={tickets} />
                  {tab !== 'Requests' && (
                    <p>
                      Select a linked ticket to view its permitted operational
                      records.
                    </p>
                  )}
                  {tickets.data?.tickets.map((t) => (
                    <p key={t.id}>
                      <Link
                        className="text-link"
                        to={
                          workspaceRoot +
                          (tab === 'Requests'
                            ? '/tickets/' + t.id
                            : '/operations?ticket=' +
                              t.id +
                              '&kind=' +
                              (tab === 'Bags' ? 'bag' : 'delivery'))
                        }
                      >
                        {t.title}
                      </Link>
                    </p>
                  ))}
                  {tickets.data?.tickets.length === 0 && (
                    <p>No open tickets with a saved upstream account link.</p>
                  )}
                  <Link
                    to={
                      workspaceRoot +
                      '/tickets?user_id=' +
                      encodeURIComponent(user_id)
                    }
                  >
                    Browse linked tickets
                  </Link>
                </section>
              )}
            </div>
          </>
        ) : (
          <p>Upstream account identity is unresolved.</p>
        ))}
    </section>
  );
}
export function Operations() {
  const [params, setParams] = useSearchParams(),
    ticketId = params.get('ticket') || '',
    kind = params.get('kind') || 'delivery';
  const [search, setSearch] = useState('');
  const tickets = useServiceResource('/workspace/tickets', {
    q: search,
    view: 'open'
  });
  const ticket = useServiceResource(
    ticketId ? '/requests/' + encodeURIComponent(ticketId) : null
  );
  const records = useServiceResource(
    ticket.data
      ? '/workspace/tickets/' + encodeURIComponent(ticketId) + '/operations'
      : null,
    { kind, ...(params.get('before') ? { before: params.get('before') } : {}) }
  );
  const cmd = useCommand(ticket.refresh);
  const linked = ticket.data?.operationLinks || [];
  const select = (id, k) => setParams({ ticket: id, kind: k });
  return (
    <section className="operations-page">
      <div className="page-heading">
        <div>
          <h1>Operations</h1>
          <p>Delivery records and bag custody behind a support request.</p>
        </div>
      </div>
      <div className="ticket-toolbar">
        <input
          aria-label="Find ticket"
          placeholder="Find ticket"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label="Support ticket"
          value={ticketId}
          onChange={(e) => select(e.target.value, kind)}
        >
          <option value="">Select a ticket</option>
          {ticketId &&
            !tickets.data?.tickets.some((t) => t.id === ticketId) && (
              <option value={ticketId}>{ticket.data?.title || ticketId}</option>
            )}
          {tickets.data?.tickets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title} · {t.id}
            </option>
          ))}
        </select>
      </div>
      <Load state={tickets} />
      <Load state={ticket} />
      <nav className="ticket-views">
        {[
          ['delivery', 'Deliveries'],
          ['collection', 'Collections'],
          ['bag', 'Bags']
        ].map(([k, label]) => (
          <button
            key={k}
            className={k === kind ? 'active' : ''}
            onClick={() => select(ticketId, k)}
          >
            {label}
          </button>
        ))}
      </nav>
      {!ticketId && (
        <p>Select the source-linked ticket to read its account records.</p>
      )}
      <Load state={records} />
      {cmd.error && <p role="alert">{cmd.error}</p>}
      {!ticket.error && !records.error && records.data && (
        <>
          <p className="mono">user_id {records.data.user_id}</p>
          <table className="plain-table">
            <thead>
              <tr>
                <th>Record</th>
                <th>{kind === 'bag' ? 'Location' : 'Area'}</th>
                <th>Recorded status</th>
                <th>
                  {kind === 'bag' ? 'Last verified' : 'Scheduled in Dubai'}
                </th>
                <th>Support request</th>
              </tr>
            </thead>
            <tbody>
              {records.data.records.map((r) => (
                <tr key={r._id}>
                  <td>{r.bagId || r._id}</td>
                  <td>
                    {(kind === 'bag' ? r.location : r.addressDetails?.area) ||
                      'Unrecorded'}
                  </td>
                  <td>{r.lifecycleState || r.status}</td>
                  <td>{formatDubai(r.verifiedAt || r.scheduledTime)}</td>
                  <td>
                    {linked.some(
                      (l) => l.kind === kind && l.targetId === r._id
                    ) ? (
                      'Linked'
                    ) : ticket.data?.canWork &&
                      ['open', 'waiting'].includes(ticket.data.status) ? (
                      <button
                        disabled={cmd.pending}
                        onClick={() =>
                          cmd.save('/requests/' + ticketId + '/commands', {
                            operation: 'link_operation',
                            kind,
                            targetId: r._id,
                            messageId: ticket.data.originMessageId,
                            version: ticket.data.version
                          })
                        }
                      >
                        Link record
                      </button>
                    ) : (
                      'No linked change'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {records.data.records.length === 0 && (
            <p>No matching records for this verified account.</p>
          )}
          {params.get('before') && (
            <button onClick={() => select(ticketId, kind)}>
              First records
            </button>
          )}
          {records.data.nextCursor && (
            <button
              onClick={() =>
                setParams({
                  ticket: ticketId,
                  kind,
                  before: records.data.nextCursor
                })
              }
            >
              Next records
            </button>
          )}
        </>
      )}
      {linked.length > 0 && (
        <details>
          <summary>Saved operational links ({linked.length})</summary>
          {linked.map((l) => (
            <p key={l.kind + l.targetId}>
              {l.kind} · {l.targetId} · source message {l.messageId} ·{' '}
              {formatDubai(l.at)}
            </p>
          ))}
        </details>
      )}
      {ticketId && (
        <section className="sidebar-section">
          <h3>Operational actions</h3>
          <button disabled>
            {kind === 'delivery'
              ? 'Reschedule delivery'
              : kind === 'collection'
                ? 'Request collection'
                : 'Confirm bag return'}
          </button>
          <p>
            {kind === 'delivery'
              ? 'Use dispatch for a service-date change.'
              : kind === 'collection'
                ? 'Use the existing collection workflow. Physical collection is recorded separately.'
                : 'Bag custody requires the existing receiving evidence.'}
          </p>
        </section>
      )}
      {ticketId && (
        <p className="context-footnote">
          Linking records a reference only. Dispatch and physical bag movements
          use the existing operational workflows.
        </p>
      )}
    </section>
  );
}

const articles = [
  [
    'Working a request',
    'Create a ticket from a captured message',
    'In Inbox, choose a conversation with a verified account. On the customer message, choose Create ticket. Select its kind, topic, issue detail, owner and next action. The saved ticket keeps the source message ID.'
  ],
  [
    'Working a request',
    'Review a saved update',
    'Open the ticket and select Activity to see its history. Send customer replies in Gallabox.'
  ],
  [
    'Account identity',
    'Read the account reference',
    'The user_id identifies the upstream account. A customer may have multiple subscriptions. An unresolved contact needs review before you use its account context.'
  ]
];
export function Knowledge() {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('All topics');
  const [opened, setOpened] = useState(null);
  const [browse, setBrowse] = useState(true);
  const categories = ['All topics', ...new Set(articles.map((a) => a[0]))];
  const results = articles.filter(
    (a) =>
      (category === 'All topics' || a[0] === category) &&
      a.join(' ').toLowerCase().includes(q.toLowerCase())
  );
  return (
    <section className="knowledge-base">
      {opened ? (
        <article className="kb-article">
          <button className="kb-back" onClick={() => setOpened(null)}>
            ‹ Back to articles
          </button>
          <header>
            <small>{opened[0]} · Preview only</small>
            <h2>{opened[1]}</h2>
          </header>
          <div className="kb-article-body">
            <p>{opened[2]}</p>
          </div>
        </article>
      ) : (
        <>
          <div className="kb-heading">
            <h1>How can we help?</h1>
            <p>Preview-only staff guidance.</p>
          </div>
          <div className="kb-search">
            <input
              aria-label="Search help articles"
              placeholder="Search help articles"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <div className="kb-layout">
            <aside className="kb-topics">
              <button
                className="kb-topics-heading"
                aria-expanded={browse}
                onClick={() => setBrowse(!browse)}
              >
                Browse by topic
              </button>
              {browse && (
                <div className="kb-topic-list">
                  {categories.map((c) => (
                    <button
                      key={c}
                      className={c === category ? 'selected' : ''}
                      onClick={() => setCategory(c)}
                    >
                      {c}
                      <span>
                        {
                          articles.filter(
                            (a) => c === 'All topics' || a[0] === c
                          ).length
                        }
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </aside>
            <section className="kb-results">
              <div className="kb-result-title">
                <h3>{q ? 'Search results' : category}</h3>
                <span>{results.length} articles</span>
              </div>
              {results.map((a) => (
                <button
                  className="kb-result"
                  key={a[1]}
                  onClick={() => setOpened(a)}
                >
                  <strong>{a[1]}</strong>
                  <small>{a[0]}</small>
                </button>
              ))}
              {!results.length && <p>No matching articles.</p>}
            </section>
          </div>
        </>
      )}
    </section>
  );
}
