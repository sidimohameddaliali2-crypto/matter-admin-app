import { Subscriptions } from './TicketInspector';
import React, { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link2Off, Plus, RefreshCw, Search } from 'lucide-react';
import './inbox.css';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  formatDubai,
  fromDubaiInput,
  useServiceResource
} from '../../components/customerService/serviceUtils';
import ServiceMedia from '../../components/customerService/ServiceMedia';
import { MessageText } from '../../components/customerService/Conversation';
import { Load, useCommand, verifiedContext } from './common';
import { workspaceRoot, workspaceToolsRoot } from './navigation';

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
  const [reviewedUserId] = useState(userId || null);
  const accountChanged = (userId || null) !== reviewedUserId;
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
    if (accountChanged) return;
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
          This ticket keeps the source message. An account is attached only if its identity can be verified.
        </p>
      )}
      {accountChanged && <p role="alert">The account link changed while this form was open. Keep your notes and review the account before starting this ticket again.</p>}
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
        <button className="primary" disabled={cmd.pending || accountChanged}>
          Create ticket
        </button>
      </div>
    </form>
  );
}

const clock = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Dubai'
});
const calendarDay = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Dubai'
});

function timestamp(value, formatter) {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? formatter.format(ms) : '';
}

const previewDrafts = new Map();
const inboxRefresh = { refreshIntervalMs: 15000, revalidateOnFocus: true };
const accountRefresh = { refreshIntervalMs: 60000, revalidateOnFocus: true };

function DemoReply({ storageKey }) {
  const [draft, setDraft] = useState(() => {
    if (previewDrafts.has(storageKey)) return previewDrafts.get(storageKey);
    try {
      return sessionStorage.getItem(storageKey) || '';
    } catch {
      return '';
    }
  });
  const [feedback, setFeedback] = useState('');
  function save(event) {
    event.preventDefault();
    if (!draft.trim()) return;
    try {
      sessionStorage.setItem(storageKey, draft);
      previewDrafts.delete(storageKey);
      setFeedback('Unsent draft saved in this tab.');
    } catch {
      previewDrafts.set(storageKey, draft);
      setFeedback('Unsent draft kept until the preview reloads.');
    }
  }
  return (
    <form className="chat-composer" onSubmit={save}>
      <textarea
        aria-label="Write a demo reply draft"
        placeholder="Write a reply…"
        rows={2}
        maxLength={5000}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setFeedback('');
        }}
      />
      <div>
        <span role="status">
          {feedback || 'Demo draft only. Chat status is managed in Gallabox.'}
        </span>
        <button type="submit" className="primary" disabled={!draft.trim()}>
          Save demo draft
        </button>
      </div>
    </form>
  );
}

function conversationSummary(c) {
  if (c.identityConflict || !c.customerId) return 'Account needs review';
  const time = timestamp(c.lastMessage?.sentAt || c.lastMessageAt, clock);
  return time ? time + ' · Dubai time' : 'Time unavailable';
}

function Conversation({ id, sourceMessageId, caps, definitions, owners, fictional, staffId }) {
  const [cursor, setCursor] = useState('');
  const [source, setSource] = useState(null);
  const transcript = useRef(null);
  const atBottom = useRef(true);
  const lastSeen = useRef({ cursor: null, message: null, target: null });
  const [newMessages, setNewMessages] = useState(false);
  const detail = useServiceResource(
    '/conversations/' + encodeURIComponent(id),
    cursor ? { cursor } : {}, 0, inboxRefresh
  );
  const c = detail.data?.conversation;
  const confirmed = useServiceResource(
    c
      ? '/workspace/conversations/' + encodeURIComponent(id) + '/account'
      : null, {}, 0, accountRefresh
  );
  const accountId = confirmed.data?.user_id &&
    (confirmed.data.customerId || c?.customerId);
  const account = useServiceResource(
    accountId && !confirmed.error
      ? '/customers/' + encodeURIComponent(accountId) + '/context'
      : null, {}, 0, accountRefresh
  );
  const candidate = confirmed.data && verifiedContext(c, account.data, confirmed.data);
  const customer =
    !detail.error &&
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
  }, 0, inboxRefresh);
  const name = c?.customerName || 'Captured conversation';
  const profilePath =
    customer &&
    workspaceRoot + '/users/' + encodeURIComponent(customer.user_id);
  const legacyChat =
    workspaceToolsRoot + '/chats?period=all&conversation=' + encodeURIComponent(id);
  const linked = tickets.data?.requests?.filter(
    (r) => String(r.conversationId) === id
  );
  const messages = detail.data?.messages || [];
  const channel = c?.source?.startsWith('gallabox')
    ? 'WhatsApp'
    : c?.source || 'Captured chat';
  const providerStatus = c?.providerInbox?.status;
  const identityLoading = (confirmed.loading && !confirmed.data) ||
    (account.loading && !account.data);
  const directoryUnavailable = account.data && account.data.sourceState !== 'available';
  const identityUnavailable = detail.error || confirmed.error || account.error || directoryUnavailable;
  const identityNeedsReview = c?.identityConflict || c?.linkOverride || c?.groupingUnverified ||
    (confirmed.data && account.data && !candidate && !directoryUnavailable);
  const identityExplanation = c?.identityConflict
    ? 'Conflicting account details need review.'
    : c?.linkOverride || c?.groupingUnverified
      ? 'This conversation does not have a verified account link.'
      : directoryUnavailable
        ? 'The customer list could not be verified. Refresh to check the account again.'
      : detail.error || confirmed.error || account.error
        ? 'The account check could not be completed. Retry before using customer details.'
        : confirmed.data && account.data && !candidate
          ? 'The account records do not agree. Review the link before using customer details.'
        : 'No verified Matter account is linked to this contact.';
  const canCreate =
    !identityLoading &&
    !detail.error &&
    caps.assignRequests &&
    definitions &&
    owners;
  const isEligible = (m) =>
    m.authorType === 'customer' &&
    !m.internalNote &&
    m.display?.nativeContent?.kind !== 'reaction' &&
    String(m.conversationId) === id;

  useLayoutEffect(() => {
    const panel = transcript.current;
    const messages = detail.data?.messages;
    if (!panel || !messages?.length) return;
    const last = messages[messages.length - 1]._id;
    const target = sourceMessageId && Array.from(panel.querySelectorAll('[data-message-id]'))
      .find(node => node.dataset.messageId === sourceMessageId);
    if (target && lastSeen.current.target !== sourceMessageId) {
      target.scrollIntoView?.({ block: 'center' });
      atBottom.current = false;
      lastSeen.current.target = sourceMessageId;
    } else if (lastSeen.current.cursor !== cursor) {
      panel.scrollTop = cursor ? 0 : panel.scrollHeight;
      atBottom.current = !cursor;
      setNewMessages(false);
    } else if (!cursor && lastSeen.current.message !== last) {
      if (atBottom.current && !source) panel.scrollTop = panel.scrollHeight;
      else setNewMessages(true);
    }
    lastSeen.current.cursor = cursor;
    lastSeen.current.message = last;
  }, [cursor, detail.data?.messages, sourceMessageId, source]);

  function refreshConversation() {
    detail.refresh();
    confirmed.refresh();
    account.refresh();
    tickets.refresh();
  }

  return (
    <>
      <section className="chat-panel" aria-label="Captured conversation">
        <header className="chat-header">
          <div>
            {profilePath ? (
              <Link className="account-name" to={profilePath}>
                {name}
              </Link>
            ) : (
              <strong>{name}</strong>
            )}
            <p>
              {channel} · {providerStatus || 'Status unavailable'}
              {customer && <span className="header-user-id"> · user_id {customer.user_id}</span>}
            </p>
          </div>
          <div className="inbox-header-actions">
            <button type="button" className="inbox-secondary"
              aria-label="Refresh conversation and account" onClick={refreshConversation}
              disabled={detail.loading || confirmed.loading || account.loading}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </div>
        </header>
        <div className="inbox-freshness" role="status">
          {detail.error ? 'Saved messages could not be refreshed.'
            : detail.refreshing ? 'Checking saved messages…'
              : detail.updatedAt ? 'Saved messages checked ' + timestamp(new Date(detail.updatedAt).toISOString(), clock) + ' Dubai'
                : 'Loading saved messages…'}
          {c?.providerInbox?.observedAt && <span> · Provider observed {formatDubai(c.providerInbox.observedAt)}</span>}
        </div>
        <Load state={detail} />
        <Load state={account} />
        <Load state={confirmed} />
        {c && !customer && !identityLoading && (
          <div className="unlinked-notice">
            <Link2Off size={15} aria-hidden="true" />
            <span>{identityExplanation}</span>
            <Link to={legacyChat + '&reviewLink=1'}>Review link</Link>
          </div>
        )}
        <div ref={transcript} className="chat-messages" onScroll={event => {
          const panel = event.currentTarget;
          atBottom.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 70;
          if (atBottom.current) setNewMessages(false);
        }}>
          {sourceMessageId && messages.length > 0 && !messages.some(m => m._id === sourceMessageId) && (
            <p className="source-page-notice">The linked source message is on another page or is unavailable. Its reference is {sourceMessageId}. Use Earlier messages to check the saved history.</p>
          )}
          {detail.data?.hasMore && (
            <button onClick={() => setCursor(detail.data.nextCursor)}>
              Earlier messages
            </button>
          )}
          {cursor && (
            <button onClick={() => setCursor('')}>Latest messages</button>
          )}
          {messages.map((m, index) => {
            const day = timestamp(m.sentAt, calendarDay);
            const content = m.display?.nativeContent;
            const messageTickets = linked?.filter(ticket =>
              String(ticket.originMessageId) === String(m._id) ||
              ticket.evidenceMessageIds?.some(messageId => String(messageId) === String(m._id))
            ) || [];
            const outgoing =
              ['outgoing', 'outbound'].includes(m.display?.direction) ||
              m.authorType === 'staff' ||
              m.authorType === 'bot';
            return (
              <Fragment key={m._id}>
                {(index === 0 ||
                  day !==
                    timestamp(messages[index - 1].sentAt, calendarDay)) && (
                  <div className="chat-date">
                    {day ? day + ' · Dubai time' : 'Date unavailable'}
                  </div>
                )}
                <article
                  data-message-id={m._id}
                  className={
                    'chat-message ' +
                    (m.internalNote ? 'internal' : outgoing ? 'outgoing' : '') +
                    (sourceMessageId === m._id ? ' source-message-selected' : '')
                  }
                >
                  <div className="chat-author">
                    {m.authorName ||
                      (m.authorType === 'customer'
                        ? name
                        : m.authorType === 'staff'
                          ? 'Matter support'
                          : m.authorType)}{' '}
                    {m.internalNote && (
                      <span className="internal-message-label">
                        Internal note · Staff only
                      </span>
                    )}
                  </div>
                  {m.display?.replyContext && (
                    <blockquote className="message-reply-context">
                      <small>Replying to</small>
                      <p><MessageText text={m.display.replyContext.text || m.display.replyContext.type || 'Source message'} /></p>
                    </blockquote>
                  )}
                  {content?.headerText && <strong>{content.headerText}</strong>}
                  <p><MessageText text={m.text || content?.text ||
                    (content?.kind === 'reaction' ? content.emoji || 'Reaction removed'
                      : m.display?.eventLabel || m.display?.label || (m.type === 'text' ? 'No text captured' : ''))} /></p>
                  {content?.contacts?.map((contact, i) => (
                    <div className="shared-message-contact" key={i}>
                      <strong>{contact.name || 'Shared contact'}</strong>
                      {contact.phones?.map((phone, j) => <div key={j}>{phone}</div>)}
                    </div>
                  ))}
                  {content?.buttons?.length > 0 && (
                    <div className="source-template-options">{content.buttons.map((label, i) => <span key={i}>{label}</span>)}</div>
                  )}
                  {(m.display?.mediaType || (m.type && m.type !== 'text')) && m.authorType !== 'system' && (
                    <ServiceMedia message={m} conversationId={String(m.conversationId || id)} />
                  )}
                  <div className="chat-message-meta">
                    {messageTickets.map(ticket => (
                      <Link key={ticket._id} className="message-ticket-link"
                        to={workspaceRoot + '/tickets/' + encodeURIComponent(ticket._id)}>
                        Open ticket: {ticket.title || ticket._id}
                      </Link>
                    ))}
                    {canCreate && isEligible(m) && (
                      <button
                        type="button"
                        data-create-ticket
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
                            encodeURIComponent(m.conversationId) + '&message=' + encodeURIComponent(m._id)
                          }
                        >
                          Open original thread
                        </Link>
                      )}
                    <time dateTime={m.sentAt || undefined}>
                      {timestamp(m.sentAt, clock) || 'Time unavailable'}
                    </time>
                  </div>
                  <details className="message-source-reference">
                    <summary>Source</summary>
                    <span>Message {m.externalMessageId || m._id}</span>
                    {m.externalConversationId && <span> · Conversation {m.externalConversationId}</span>}
                  </details>
                </article>
              </Fragment>
            );
          })}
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
        {newMessages && !cursor && <button type="button" className="new-message-notice" onClick={() => {
          if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
          atBottom.current = true;
          setNewMessages(false);
        }}>New messages ↓</button>}
        {fictional && staffId && c ? (
          <DemoReply
            storageKey={JSON.stringify([
              'matter-helpdesk:preview-draft:v1',
              staffId,
              c.source,
              c.scope,
              id
            ])}
          />
        ) : (
          <div className="chat-composer">
            <div>
              <span>Use Gallabox to reply or change the chat status. Ticket work is saved here.</span>
              <Link className="inbox-secondary" to={legacyChat}>Open original conversation</Link>
            </div>
          </div>
        )}
      </section>
      <aside className="inbox-context" aria-label="Account and linked tickets">
        {customer ? (
          <>
            <section className="desk-group desk-customer">
              <h2>Customer</h2>
              <div className="desk-customer-name"><span className="desk-avatar" aria-hidden="true">{customer.name?.split(/\s+/).slice(0,2).map(word => word[0]).join('')}</span>
                <Link to={profilePath}>{customer.name}</Link></div>
              <div className="desk-field"><span>Account ID</span><span>{customer.user_id}</span></div>
              <Subscriptions key={customer.user_id} state={account} account={customer} />
              <details className="desk-more"><summary>Contact details</summary>
                {customer.phone && <p>{customer.phone}</p>}{customer.email && <p>{customer.email}</p>}
                <p className="context-footnote">Account observed {formatDubai(account.data.observedAt)}</p>
              </details>
            </section>
          </>
        ) : (
          <>
            <h2>
              {identityLoading || (detail.loading && !c)
                ? 'Checking account'
                : identityUnavailable
                  ? 'Account check unavailable'
                  : identityNeedsReview
                    ? 'Account needs review'
                    : 'Account not linked'}
            </h2>
            <p className="muted">
              {identityLoading ? 'Checking the Matter account attached to this conversation.' : identityExplanation}
              {!identityLoading && caps.assignRequests && ' You can still create a ticket from the customer’s message.'}
            </p>
          </>
        )}
        <div className="inbox-ticket-heading">
          <h3>Linked tickets</h3>
          {canCreate && messages.some(isEligible) && (
            <button
              type="button"
              className="inbox-secondary"
              title="Choose the customer message first"
              aria-label="Add a ticket from a customer message"
              onClick={() =>
                transcript.current
                  ?.querySelector('[data-create-ticket]')
                  ?.focus()
              }
            >
              <Plus size={14} aria-hidden="true" /> Add
            </button>
          )}
        </div>
        <Load state={tickets} />
        {linked?.map((r) => (
          <Link
            className="linked-ticket"
            key={r._id}
            to={workspaceRoot + '/tickets/' + r._id}
          >
            <span className="mono">{r._id}</span>
            <strong>{r.title || r.excerpt}</strong>
            <span className="inbox-ticket-status">{r.status}</span>
          </Link>
        ))}
        {linked?.length === 0 && !tickets.error && (
          <p className="muted">No linked tickets on this page.</p>
        )}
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
        <p className="context-footnote">
          Chat status and ticket status are tracked separately.
        </p>
        <Link className="inbox-handoff" to={legacyChat}>
          Split issues or classify spam and vendors
        </Link>
      </aside>
    </>
  );
}

export default function Inbox(props) {
  const [params, setParams] = useSearchParams();
  const requested = params.get('conversation');
  const search = params.get('q') || '';
  const status = ['open', 'unlinked', 'resolved', 'all', 'unknown'].includes(params.get('view'))
    ? params.get('view')
    : params.get('status') || 'open';
  const assignment = params.get('assignment') || 'all';
  const source = params.get('source') || 'native';
  const from = params.get('from') || '';
  const to = params.get('to') || '';
  const categoryId = params.get('categoryId') || '';
  const filterLabels = [
    assignment !== 'all' && ({ mine: 'Assigned to me', unassigned: 'Unassigned', assigned: 'Assigned', unknown: 'Assignment unavailable' }[assignment] || 'Assignment filter'),
    source !== 'native' && (source === 'history' ? 'Historical imports' : 'All sources'),
    (from || to) && `History: ${from || 'any date'} to ${to || 'today'}`,
    categoryId && 'Review category filter',
    status === 'all' && 'All statuses',
    status === 'unknown' && 'Status unavailable'
  ].filter(Boolean);
  const [cursor, setCursor] = useState('');
  const [defaultSelection, setDefaultSelection] = useState({ queue: '', id: '' });
  const queue = JSON.stringify([search, status, assignment, source, from, to, categoryId, cursor]);
  const list = useServiceResource('/conversations', {
    q: search,
    status: status === 'unlinked' ? 'all' : status,
    ...(status === 'unlinked' ? { identity: 'unlinked' } : {}),
    assignment,
    source,
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(cursor ? { cursor } : {})
  }, 0, inboxRefresh);
  const defaultId = defaultSelection.queue === queue ? defaultSelection.id : '';
  const id = requested || defaultId || list.data?.conversations[0]?._id;
  useEffect(() => {
    if (!requested && !defaultId && list.data?.conversations[0]?._id)
      setDefaultSelection({ queue, id: list.data.conversations[0]._id });
  }, [requested, defaultId, list.data, queue]);
  function changeQueue(key, value) {
    const next = new URLSearchParams(params);
    next.delete('conversation');
    next.delete('message');
    if (key === 'view') next.delete('status');
    if (value && !(key === 'view' && value === 'open')) next.set(key, value);
    else next.delete(key);
    setCursor('');
    setParams(next, {
      replace: key === 'q' && !requested && window.location.protocol !== 'file:'
    });
  }
  function selectConversation(id) {
    const next = new URLSearchParams(params);
    next.set('conversation', id);
    next.delete('message');
    setParams(next);
  }
  function clearExtraFilters() {
    const next = new URLSearchParams(params);
    for (const key of ['assignment', 'source', 'from', 'to', 'categoryId', 'status', 'period', 'conversation', 'message']) next.delete(key);
    if (['all', 'unknown'].includes(next.get('view'))) next.delete('view');
    setCursor('');
    setParams(next);
  }
  function changePage(page) {
    const next = new URLSearchParams(params);
    next.delete('conversation');
    next.delete('message');
    setCursor(page);
    if (requested) setParams(next);
  }
  return (
    <div className="inbox-layout captured-inbox">
      <aside className="conversation-list">
        <div className="inbox-search">
          <Search size={16} aria-hidden="true" />
          <input
            aria-label="Search conversations"
            placeholder="Search conversations"
            value={search}
            onChange={(e) => {
              changeQueue('q', e.target.value);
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
                changeQueue('view', key);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {filterLabels.length > 0 && <div className="inbox-carried-filters" role="status">
          <span>{filterLabels.join(' · ')}</span>
          <button type="button" onClick={clearExtraFilters}>Clear filters</button>
        </div>}
        <div className="inbox-list-refresh">
          <span>{list.error ? 'Updates unavailable' : list.refreshing ? 'Checking…' : 'Saved conversations'}</span>
          <button type="button" aria-label="Refresh conversation list" onClick={list.refresh} disabled={list.loading}>
            <RefreshCw size={14} aria-hidden="true" />
          </button>
        </div>
        <div className="conversation-scroll">
          <Load state={list} />
          {list.data?.queueUnavailableReason && <p className="empty-inline">{list.data.queueUnavailableReason}</p>}
          {list.data?.conversations.map((c) => (
            <button
              key={c._id}
              className={
                'conversation-item ' + (id === c._id ? 'selected' : '')
              }
              aria-pressed={id === c._id}
              onClick={() => selectConversation(c._id)}
            >
              <span className="avatar">{(c.customerName || '?')[0]}</span>
              <span className="conversation-preview">
                <strong>{c.customerName || 'Unlinked contact'}</strong>
                <span>
                  {c.lastMessage?.text ||
                    c.lastMessage?.type ||
                    'No captured message'}
                </span>
                <small>{conversationSummary(c)}</small>
              </span>
            </button>
          ))}
          {list.data?.conversations.length === 0 && (
            <p className="empty-inline">No conversations match this view.</p>
          )}
          {cursor && (
            <button
              onClick={() => {
                changePage('');
              }}
            >
              First page
            </button>
          )}
          {list.data?.hasMore && (
            <button
              onClick={() => {
                changePage(list.data.nextCursor);
              }}
            >
              Next conversations
            </button>
          )}
        </div>
      </aside>
      {id ? (
        <Conversation key={id} id={id} sourceMessageId={params.get('message')} {...props} />
      ) : (
        <div className="empty-inline" />
      )}
    </div>
  );
}
