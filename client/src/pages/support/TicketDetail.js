import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  formatDubai,
  fromDubaiInput,
  toDubaiInput,
  useServiceResource
} from '../../components/customerService/serviceUtils';
import { Load, useCommand } from './common';
import { Classification } from './Inbox';
import { topicDetailName } from '../../components/customerService/requestTopics';
import RequestInsights from '../../components/customerService/RequestInsights';
import { workspaceRoot } from './navigation';

// Message markup follows the approved Frappe PreviewMessage adaptation (AGPL-3.0).
function SourceMessage({ message, customerName }) {
  const author =
    message.authorName ||
    (message.authorType === 'customer' ? customerName : message.authorType) ||
    'Unknown sender';
  return (
    <article
      className="source-message"
      aria-label={
        (message.internalNote ? 'Internal note from ' : 'Message from ') +
        author
      }
    >
      <span className="avatar" aria-hidden="true">
        {author.charAt(0)}
      </span>
      <div
        className={
          'support-message' + (message.internalNote ? ' internal' : '')
        }
      >
        <header>
          <strong>{author}</strong>
          <span>
            {message.internalNote ? 'Internal note' : message.authorType}
          </span>
          <time>{formatDubai(message.sentAt)}</time>
        </header>
        <p>{message.text || message.type}</p>
        {message.internalNote && <small>Visible to the team only</small>}
      </div>
    </article>
  );
}

function AccountPanel({ ticket }) {
  const confirmed = useServiceResource(
    '/workspace/conversations/' +
      encodeURIComponent(ticket.conversationId) +
      '/account'
  );
  const account = confirmed.data;
  const current =
    !confirmed.error &&
    account?.user_id &&
    (!ticket.user_id || account.user_id === ticket.user_id);
  const context = useServiceResource(
    current
      ? '/customers/' + encodeURIComponent(account.customerId) + '/context'
      : null
  );
  const subscriptions =
    context.data?.customer?.user_id === account?.user_id
      ? context.data?.subscriptions
      : null;
  return (
    <>
      <section className="sidebar-user">
        <span className="avatar" aria-hidden="true">
          {(ticket.customerName || '?').charAt(0)}
        </span>
        <div>
          <Load state={confirmed} />
          {current ? (
            <>
              <Link
                className="account-name"
                to={
                  workspaceRoot +
                  '/users/' +
                  encodeURIComponent(account.user_id)
                }
              >
                {account.name}
              </Link>
              <p className="mono">user_id {account.user_id}</p>
              <p className="verified-link">Verified account link</p>
            </>
          ) : (
            <p>
              {ticket.customerName} ·{' '}
              {confirmed.loading ? 'Checking account' : 'Account needs review'}
            </p>
          )}
        </div>
      </section>
      {current && (
        <section className="sidebar-section">
          <h2>Subscriptions</h2>
          <Load state={context} />
          {subscriptions?.map((sub) => (
            <p key={sub.subscriptionId} className="property-row">
              <span>{sub.planName || sub.subscriptionId}</span>
              <strong>{sub.status || 'Status unknown'}</strong>
            </p>
          ))}
          {subscriptions?.length === 0 && <p>No recorded subscriptions.</p>}
        </section>
      )}
    </>
  );
}

function Progress({ ticket, saved }) {
  const cmd = useCommand(saved);
  const [version] = useState(ticket.version);
  function submit(e) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget));
    cmd.save('/requests/' + ticket._id + '/commands', {
      version,
      operation: 'progress',
      ...form,
      dueAt: fromDubaiInput(form.dueAt)
    });
  }
  return (
    <form className="support-form" onSubmit={submit}>
      <label>
        Next action
        <input
          name="action"
          defaultValue={ticket.nextAction?.action}
          required
        />
      </label>
      <label>
        Due in Dubai
        <input
          name="dueAt"
          type="datetime-local"
          defaultValue={toDubaiInput(ticket.nextAction?.dueAt)}
          required
        />
      </label>
      <label>
        Waiting on
        <select name="waitingOn" defaultValue={ticket.waitingOn || ''}>
          <option value="">No team</option>
          {['Delivery', 'Kitchen', 'Finance', 'Technical Support'].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <label>
        Progress note
        <textarea name="reason" required />
      </label>
      {cmd.error && <p role="alert">{cmd.error}</p>}
      <button className="primary" disabled={cmd.pending}>
        Save progress
      </button>
    </form>
  );
}

function Decisions({ ticket, definitions, owners, saved }) {
  const [selection, setSelection] = useState(null);
  const [classification, setClassification] = useState({
    kind: ticket.classification?.kind || '',
    topic: ticket.classification?.topic || '',
    subtopic: ticket.classification?.subtopic || ''
  });
  const cmd = useCommand(saved);
  const editable =
    ticket.canWork && ['open', 'waiting'].includes(ticket.status);
  function submit(event) {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get('reason');
    const payload = selection.manual
      ? { operation: 'classify', classification }
      : {
          operation: 'classify_suggestion',
          suggestionId: selection.s.id,
          suggestionVersion: selection.version,
          decision: selection.decision,
          reason,
          ...(selection.decision === 'correct' ? { classification } : {})
        };
    cmd.save('/requests/' + ticket._id + '/commands', {
      ...payload,
      version: ticket.version
    });
  }
  return (
    <section className="sidebar-section">
      <h3>Classification</h3>
      <p>
        {ticket.classification?.kind} · {ticket.classification?.group}
      </p>
      <p>
        {topicDetailName(ticket.classification, definitions) ||
          ticket.classification?.subtopic}
      </p>
      {editable && definitions && (
        <button onClick={() => setSelection({ manual: true })}>
          Edit classification
        </button>
      )}
      <RequestInsights
        request={ticket}
        owners={owners}
        onChoose={(s, decision, version) =>
          setSelection({ s, decision, version })
        }
      />
      {editable && selection && definitions && (
        <form className="support-form" onSubmit={submit}>
          {(selection.manual || selection.decision === 'correct') && (
            <Classification
              topics={definitions.topics}
              value={classification}
              change={setClassification}
            />
          )}
          {!selection.manual && (
            <label>
              Decision reason
              <textarea name="reason" required />
            </label>
          )}
          <button disabled={cmd.pending}>Save classification decision</button>
        </form>
      )}
      {cmd.error && <p role="alert">{cmd.error}</p>}
      <label>
        Priority{' '}
        <select
          aria-label="Request priority"
          disabled={!editable || cmd.pending}
          value={ticket.priority || ''}
          onChange={(e) =>
            cmd.save('/requests/' + ticket._id + '/commands', {
              operation: 'priority',
              priority: e.target.value || null,
              version: ticket.version
            })
          }
        >
          <option value="">Unset</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </label>
    </section>
  );
}

export default function TicketDetail({ definitions, owners }) {
  const { requestId } = useParams();
  const record = useServiceResource(
    '/requests/' + encodeURIComponent(requestId)
  );
  const t = record.data;
  const [tab, setTab] = useState('Conversation');
  const [cursor, setCursor] = useState('');
  const history = useServiceResource(
    t ? '/conversations/' + encodeURIComponent(t.conversationId) : null,
    cursor ? { cursor } : {}
  );
  const messages = (history.data?.messages || []).filter(
    (m) =>
      (t?.contextScope === 'conversation' &&
        String(m.conversationId) === String(t.conversationId)) ||
      t?.evidenceMessageIds?.includes(m._id)
  );
  const legacy =
    t &&
    '/customer-service/chats?period=all&conversation=' +
      encodeURIComponent(t.conversationId) +
      '&request=' +
      encodeURIComponent(requestId);
  if (record.error || !t) return <Load state={record} />;
  return (
    <div className="ticket-workspace">
      <section className="ticket-main">
        <div className="ticket-title-row">
          <div>
            <div className="ticket-ref">
              <Link to={workspaceRoot + '/tickets'}>Tickets</Link> / {requestId}
            </div>
            <h1>{t.title || t.excerpt}</h1>
            <p>
              {t.customerName} · {t.classification?.group}
            </p>
          </div>
          <div className="ticket-status-actions">
            <span>{t.status}</span>
            {t.canWork && (
              <Link className="primary" to={legacy}>
                {t.status === 'resolved'
                  ? 'Review reopening'
                  : 'Review resolution'}
              </Link>
            )}
          </div>
        </div>
        {(t.currentActionCode || t.operationLinks?.length > 0) && (
          <section className="operational-panel">
            <div className="operation-copy">
              <div>
                <strong>
                  {t.currentActionCode?.replaceAll('_', ' ') ||
                    'Linked operational records'}
                </strong>
                <p>{t.operationLinks?.length || 0} source-linked records</p>
              </div>
            </div>
            <Link
              className="text-link"
              to={workspaceRoot + '/operations?ticket=' + requestId}
            >
              Review records
            </Link>
          </section>
        )}
        <nav className="detail-tabs" aria-label="Ticket sections">
          {['Conversation', 'Internal notes', 'Activity'].map((item) => (
            <button
              key={item}
              className={tab === item ? 'active' : ''}
              onClick={() => setTab(item)}
            >
              {item}
            </button>
          ))}
        </nav>
        <div className="ticket-body">
          <Load state={record} />
          {tab === 'Activity' ? (
            (t.history || []).map((event, index) => (
              <article className="support-message" key={index}>
                <strong>{event.event}</strong>
                <time>{formatDubai(event.at)}</time>
                <p>
                  {event.reason ||
                    (event.event === 'priority'
                      ? event.after?.priority || 'Unset'
                      : '')}
                </p>
              </article>
            ))
          ) : (
            <>
              <Load state={history} />
              {messages
                .filter(
                  (m) => Boolean(m.internalNote) === (tab === 'Internal notes')
                )
                .map((m) => (
                  <SourceMessage
                    key={m._id}
                    message={m}
                    customerName={t.customerName}
                  />
                ))}
              {!messages.some(
                (m) => Boolean(m.internalNote) === (tab === 'Internal notes')
              ) &&
                !history.loading && (
                  <p>
                    No linked{' '}
                    {tab === 'Internal notes' ? 'internal notes' : 'messages'}{' '}
                    on this page.
                  </p>
                )}
              {history.data?.hasMore && (
                <button onClick={() => setCursor(history.data.nextCursor)}>
                  Earlier messages
                </button>
              )}
              {cursor && <button onClick={() => setCursor('')}>Latest</button>}
              <Link
                className="text-link"
                to={
                  workspaceRoot +
                  '/inbox?conversation=' +
                  encodeURIComponent(t.conversationId)
                }
              >
                Open source conversation
              </Link>
              <p className="context-footnote">
                Source message {String(t.originMessageId)}
              </p>
            </>
          )}
        </div>
        <div className="reply-composer">
          <div className="composer-tabs">Reply</div>
          <textarea
            disabled
            aria-label="Reply in Gallabox"
            placeholder="Send customer replies in Gallabox"
          />
          <div className="context-footnote">
            Delivery status is tracked in Gallabox.
          </div>
        </div>
      </section>
      <aside className="ticket-sidebar">
        <AccountPanel ticket={t} />
        <section className="sidebar-section">
          <h2>Ticket details</h2>
          <p>
            Assigned to{' '}
            {owners?.find((o) => String(o._id) === String(t.ownerId))
              ?.displayName || (t.ownerId ? 'recorded staff' : 'no one')}
          </p>
          <p>Next action · {t.nextAction?.action || 'Unrecorded'}</p>
          <p>Due · {formatDubai(t.nextAction?.dueAt)}</p>
          {t.flags?.map((f) => (
            <p key={f.id}>
              {f.rule.replaceAll('_', ' ')} · {formatDubai(f.occurredAt)}
            </p>
          ))}
          <Link to={workspaceRoot + '/operations?ticket=' + requestId}>
            View operational records
          </Link>
        </section>
        {t.canWork && ['open', 'waiting'].includes(t.status) && (
          <Progress
            key={requestId + ':' + t.version}
            ticket={t}
            saved={record.refresh}
          />
        )}
        <Decisions
          key={'decision:' + requestId + ':' + t.version}
          ticket={t}
          definitions={definitions}
          owners={owners}
          saved={record.refresh}
        />
        <Link className="text-link" to={legacy}>
          Open existing request workflow
        </Link>
      </aside>
    </div>
  );
}
