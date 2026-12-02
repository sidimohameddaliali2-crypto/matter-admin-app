import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  formatDubai,
  fromDubaiInput,
  useServiceResource
} from '../../components/customerService/serviceUtils';
import { Load, useCommand, verifiedContext } from './common';
import { workspaceRoot } from './navigation';

export function Classification({ topics, value, change }) {
  const topic = topics.find((t) => t.id === value.topic);
  return (
    <>
      <label>
        Kind
        <select
          required
          value={value.kind}
          onChange={(e) => change({ ...value, kind: e.target.value })}
        >
          <option value="">Select kind</option>
          <option value="complaint">Complaint</option>
          <option value="inquiry">Inquiry</option>
        </select>
      </label>
      <label>
        Topic
        <select
          required
          value={value.topic}
          onChange={(e) =>
            change({ ...value, topic: e.target.value, subtopic: '' })
          }
        >
          <option value="">Select topic</option>
          {topics.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Issue detail
        <select
          required
          value={value.subtopic}
          onChange={(e) => change({ ...value, subtopic: e.target.value })}
        >
          <option value="">Select detail</option>
          {topic?.includes.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

function CreateTicket({ userId, message, definitions, owners, cancel }) {
  const [classification, setClassification] = useState({
    kind: '',
    topic: '',
    subtopic: ''
  });
  const navigate = useNavigate();
  const cmd = useCommand((result) =>
    navigate(workspaceRoot + '/tickets/' + result._id)
  );
  function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    cmd.save('/requests', {
      ...fields,
      priority: fields.priority || null,
      dueAt: fromDubaiInput(fields.dueAt),
      classification,
      ...(userId ? { user_id: userId } : {}),
      messageId: message._id
    });
  }
  return (
    <form className="support-form" onSubmit={submit}>
      <h2>Create ticket</h2>
      {!userId && (
        <p>
          Account unresolved. This ticket will retain the source message without
          an account link.
        </p>
      )}
      <blockquote>{message.text || message.type}</blockquote>
      <label>
        Subject
        <input name="title" maxLength={160} required autoFocus />
      </label>
      <Classification
        topics={definitions.topics}
        value={classification}
        change={setClassification}
      />
      <label>
        Assigned to
        <select name="ownerId" required>
          <option value="">Select staff</option>
          {owners.map((o) => (
            <option key={o._id} value={o._id}>
              {o.displayName || o.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Priority
        <select name="priority">
          <option value="">Unset</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </label>
      <label>
        Next action
        <input name="nextAction" required />
      </label>
      <label>
        Due in Dubai
        <input type="datetime-local" name="dueAt" required />
      </label>
      {cmd.error && <p role="alert">{cmd.error}</p>}
      <div>
        <button type="button" disabled={cmd.pending} onClick={cancel}>
          Cancel
        </button>{' '}
        <button className="primary" disabled={cmd.pending}>
          Create ticket
        </button>
      </div>
    </form>
  );
}

function Conversation({ id, caps, definitions, owners }) {
  const [cursor, setCursor] = useState('');
  const [source, setSource] = useState(null);
  const detail = useServiceResource(
    '/conversations/' + encodeURIComponent(id),
    cursor ? { cursor } : {}
  );
  const c = detail.data?.conversation;
  const account = useServiceResource(
    c?.customerId && !c.identityConflict && !c.linkOverride
      ? '/customers/' + encodeURIComponent(c.customerId) + '/context'
      : null
  );
  const confirmed = useServiceResource(
    c?.sourceAccountMatched && !c.identityConflict && !c.linkOverride
      ? '/workspace/conversations/' + encodeURIComponent(id) + '/account'
      : null
  );
  const candidate = verifiedContext(c, account.data);
  const customer =
    !account.error &&
    !confirmed.error &&
    candidate &&
    confirmed.data?.user_id === candidate.user_id
      ? candidate
      : null;
  const [offset, setOffset] = useState(0);
  const tickets = useServiceResource('/requests', {
    queue: 'conversation',
    conversationId: id,
    offset
  });
  const name = c?.customerName || 'Captured conversation';
  const profile = customer && (
    <Link
      className="text-link"
      to={workspaceRoot + '/users/' + encodeURIComponent(customer.user_id)}
    >
      View {customer.name} · {customer.user_id}
    </Link>
  );
  return (
    <>
      <section className="chat-panel">
        <div className="chat-header">
          <div>
            <strong>{name}</strong>
            <p>WhatsApp · {c?.providerInbox?.status || 'Unknown'}</p>
            {profile}
          </div>
        </div>
        <Load state={detail} />
        <Load state={account} />
        <Load state={confirmed} />
        <div className="chat-messages">
          {detail.data?.hasMore && (
            <button onClick={() => setCursor(detail.data.nextCursor)}>
              Earlier messages
            </button>
          )}
          {cursor && (
            <button onClick={() => setCursor('')}>Latest messages</button>
          )}
          {detail.data?.messages.map((m) => (
            <article
              key={m._id}
              className={
                'chat-message ' +
                (m.internalNote
                  ? 'internal'
                  : m.authorType === 'staff'
                    ? 'outgoing'
                    : '')
              }
            >
              <div className="chat-author">
                {m.authorName ||
                  (m.authorType === 'customer' ? name : m.authorType)}{' '}
                {m.internalNote && '· Internal note'}
              </div>
              <p>{m.text || m.display?.label || m.type}</p>
              <div className="chat-message-meta">
                {!account.loading &&
                  !confirmed.loading &&
                  !account.error &&
                  !confirmed.error &&
                  caps.assignRequests &&
                  m.authorType === 'customer' &&
                  !m.internalNote &&
                  String(m.conversationId) === id && (
                    <button
                      disabled={!definitions || !owners}
                      onClick={() => setSource(m)}
                    >
                      Create ticket
                    </button>
                  )}
                {m.authorType === 'customer' &&
                  !m.internalNote &&
                  String(m.conversationId) !== id && (
                    <Link
                      to={
                        workspaceRoot +
                        '/inbox?conversation=' +
                        encodeURIComponent(m.conversationId)
                      }
                    >
                      Open original thread
                    </Link>
                  )}
                <time>{formatDubai(m.sentAt)}</time>
              </div>
            </article>
          ))}
          {source && (
            <CreateTicket
              userId={customer?.user_id}
              key={source._id}
              message={source}
              owners={owners}
              definitions={definitions}
              cancel={() => setSource(null)}
            />
          )}
        </div>
        <div className="chat-composer">
          Send replies and manage chat status in Gallabox.{' '}
          <Link
            to={
              '/customer-service/chats?period=all&conversation=' +
              encodeURIComponent(id)
            }
          >
            Split issues or classify spam and vendors
          </Link>
        </div>
      </section>
      <aside className="inbox-context">
        <h2>{customer?.name || 'Account needs review'}</h2>
        {profile}
        {customer && (
          <>
            <p className="verified-link">Verified account link</p>
            {account.data.subscriptions.map((s) => (
              <p key={s.subscriptionId}>
                {s.planName || s.subscriptionId} · {s.status}
              </p>
            ))}
          </>
        )}
        <h3>Linked tickets</h3>
        <Load state={tickets} />
        {tickets.data?.requests
          .filter((r) => String(r.conversationId) === id)
          .map((r) => (
            <Link
              className="linked-ticket"
              key={r._id}
              to={workspaceRoot + '/tickets/' + r._id}
            >
              <strong>{r.title || r.excerpt}</strong>
              <span>{r.status}</span>
            </Link>
          ))}
        {offset > 0 && (
          <button onClick={() => setOffset(offset - 50)}>
            Previous tickets
          </button>
        )}
        {tickets.data?.nextOffset != null && (
          <button onClick={() => setOffset(tickets.data.nextOffset)}>
            Next tickets
          </button>
        )}
      </aside>
    </>
  );
}

export default function Inbox(props) {
  const [params, setParams] = useSearchParams();
  const id = params.get('conversation');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('open');
  const [cursor, setCursor] = useState('');
  const list = useServiceResource('/conversations', {
    q: search,
    status: status === 'unlinked' ? 'all' : status,
    ...(status === 'unlinked' ? { identity: 'unlinked' } : {}),
    assignment: 'all',
    ...(cursor ? { cursor } : {})
  });
  return (
    <div className="inbox-layout">
      <aside className="conversation-list">
        <div className="inbox-search">
          <input
            aria-label="Search conversations"
            placeholder="Search conversations"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCursor('');
            }}
          />
        </div>
        <div className="inbox-views">
          {[
            ['open', 'All open'],
            ['unlinked', 'Unlinked'],
            ['resolved', 'Closed']
          ].map(([key, label]) => (
            <button
              aria-pressed={status === key}
              className={status === key ? 'active' : ''}
              key={key}
              onClick={() => {
                setStatus(key);
                setCursor('');
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="conversation-scroll">
          <Load state={list} />
          {list.data?.conversations.map((c) => (
            <button
              key={c._id}
              className={
                'conversation-item ' + (id === c._id ? 'selected' : '')
              }
              onClick={() => setParams({ conversation: c._id })}
            >
              <span className="avatar">{(c.customerName || '?')[0]}</span>
              <span className="conversation-preview">
                <strong>{c.customerName || 'Unlinked contact'}</strong>
                <span>{c.lastMessage?.text || 'Captured conversation'}</span>
              </span>
            </button>
          ))}
          {cursor && <button onClick={() => setCursor('')}>First page</button>}
          {list.data?.hasMore && (
            <button onClick={() => setCursor(list.data.nextCursor)}>
              Next conversations
            </button>
          )}
        </div>
      </aside>
      {id ? (
        <Conversation key={id} id={id} {...props} />
      ) : (
        <p className="empty-inline">Select a captured conversation.</p>
      )}
    </div>
  );
}
