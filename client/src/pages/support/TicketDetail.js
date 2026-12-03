import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  formatDubai,
  idOf,
  useServiceResource
} from '../../components/customerService/serviceUtils';
import { Load, useCommand } from './common';
import { Classification } from './Inbox';
import { topicDetailName } from '../../components/customerService/requestTopics';
import RequestInsights from '../../components/customerService/RequestInsights';
import { historySummary } from '../../components/customerService/requestHistory';
import { MessageText } from '../../components/customerService/Conversation';
import ServiceMedia from '../../components/customerService/ServiceMedia';
import TicketActions, { TicketOwnership } from './TicketActions';
import { workspaceRoot } from './navigation';

// Message markup follows the approved Frappe PreviewMessage adaptation (AGPL-3.0).
function SourceMessage({ message, customerName, conversationId }) {
  const author =
    message.authorName ||
    (message.authorType === 'customer' ? customerName : message.authorType) ||
    'Unknown sender';
  const content = message.display?.nativeContent;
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
        {message.display?.replyContext && (
          <blockquote className="message-reply-context">
            <small>Replying to</small>
            <p><MessageText text={message.display.replyContext.text || message.display.replyContext.type || 'Source message'} /></p>
          </blockquote>
        )}
        {content?.headerText && <strong>{content.headerText}</strong>}
        <p><MessageText text={message.text || content?.text ||
          (content?.kind === 'reaction' ? content.emoji || 'Reaction removed'
            : message.display?.eventLabel || message.display?.label || (message.type === 'text' ? 'No text captured' : ''))} /></p>
        {content?.contacts?.map((contact, index) => (
          <div className="shared-message-contact" key={index}>
            <strong>{contact.name || 'Shared contact'}</strong>
            {contact.phones?.map((phone, i) => <div key={i}>{phone}</div>)}
          </div>
        ))}
        {content?.buttons?.length > 0 && <div className="source-template-options">{content.buttons.map((label, index) => <span key={index}>{label}</span>)}</div>}
        {(message.display?.mediaType || (message.type && message.type !== 'text')) && message.authorType !== 'system' && (
          <ServiceMedia message={message} conversationId={idOf(message.conversationId) || conversationId} />
        )}
        {message.internalNote && <small>Visible to the team only</small>}
      </div>
    </article>
  );
}

function AccountPanel({ ticket }) {
  const confirmed = useServiceResource(
    '/workspace/conversations/' +
      encodeURIComponent(ticket.conversationId) +
      '/account', {}, ticket.version,
    { revalidateOnFocus: true }
  );
  const account = confirmed.data;
  const current =
    !confirmed.error && !confirmed.loading &&
    account?.user_id &&
    (!ticket.user_id || account.user_id === ticket.user_id);
  const context = useServiceResource(
    current
      ? '/customers/' + encodeURIComponent(account.customerId) + '/context'
      : null, {}, ticket.version,
    { revalidateOnFocus: true }
  );
  const subscriptions =
    !context.error && !context.loading && context.data?.sourceState === 'available' &&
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
          {!context.loading && !context.error && context.data?.sourceState !== 'available' && <p>Current subscription information is unavailable. Check Matter Admin before recording a change.</p>}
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

function Decisions({ ticket, definitions, owners, saved, accessPending, caps }) {
  const [selection, setSelection] = useState(null);
  const [classification, setClassification] = useState({
    kind: ticket.classification?.kind || '',
    topic: ticket.classification?.topic || '',
    subtopic: ticket.classification?.subtopic || ''
  });
  const cmd = useCommand(result => { setSelection(null); saved(result); });
  const priorityCmd = useCommand(saved);
  const editable =
    ticket.canWork && !caps.previewReadOnly && ['open', 'waiting'].includes(ticket.status);
  function openDecision(choice) {
    setClassification({ kind: ticket.classification?.kind || '', topic: ticket.classification?.topic || '', subtopic: ticket.classification?.subtopic || '' });
    setSelection({ ...choice, requestVersion: ticket.version });
  }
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
      version: selection.requestVersion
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
        <button disabled={accessPending} onClick={() => openDecision({ manual: true })}>
          Edit classification
        </button>
      )}
      <RequestInsights
        request={ticket}
        owners={owners}
        onChoose={(s, decision, version) =>
          openDecision({ s, decision, version })
        }
      />
      {editable && selection && definitions && (
        <form className="support-form" aria-label="Ticket classification" onSubmit={submit}>
          <fieldset className="ticket-edit-guard" disabled={accessPending || cmd.pending}>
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
          </fieldset>
        </form>
      )}
      {cmd.error && <p role="alert">{cmd.error}</p>}
      {priorityCmd.error && <p role="alert">{priorityCmd.error}</p>}
      <label>
        Priority{' '}
        <select
          aria-label="Request priority"
          disabled={!editable || accessPending || priorityCmd.pending}
          value={ticket.priority || ''}
          onChange={(e) =>
            priorityCmd.save('/requests/' + ticket._id + '/commands', {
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

function TicketDetailView({ requestId, definitions, owners = [], caps = {}, staffId }) {
  const navigate = useNavigate();
  const record = useServiceResource(
    '/requests/' + encodeURIComponent(requestId), {}, 0,
    { revalidateOnFocus: true }
  );
  const [savedTicket, setSavedTicket] = useState(null);
  // A confirmed command is newer evidence than the preceding read. Keep its
  // state visible if the follow-up refresh fails, until a current read arrives.
  const t = record.data && savedTicket?.version > record.data.version
    ? { ...record.data, ...savedTicket }
    : record.data;
  const [tab, setTab] = useState('Conversation');
  const [cursor, setCursor] = useState('');
  const [reopening, setReopening] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const history = useServiceResource(
    t ? '/conversations/' + encodeURIComponent(t.conversationId) : null,
    cursor ? { cursor } : {}, 0,
    { revalidateOnFocus: true }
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
  function saved(result) {
    if (idOf(result) === requestId && Number.isInteger(result.version)) setSavedTicket({
      ...result,
      canWork: Boolean(caps.assignRequests || (staffId && idOf(result.ownerId) === idOf(staffId)))
    });
    setSavedNotice(result?.status === 'resolved' ? 'Outcome saved. The ticket is resolved.' : 'Ticket update saved.');
    setReopening(false);
    record.refresh();
    history.refresh();
  }
  function viewMessage(messageId) {
    const message = (history.data?.messages || []).find(item => idOf(item) === idOf(messageId));
    navigate(workspaceRoot + '/inbox?conversation=' + encodeURIComponent(idOf(message?.conversationId) || t.conversationId) + '&message=' + encodeURIComponent(messageId));
  }
  if (!t) return <Load state={record} />;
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
            {(t.canWork || caps.assignRequests) && !caps.previewReadOnly && (
              <button className="primary" disabled={Boolean(record.error)} onClick={() => { setTab('Actions'); setReopening(['resolved', 'non_customer'].includes(t.status)); }}>
                {['resolved', 'non_customer'].includes(t.status)
                  ? 'Reopen ticket'
                  : 'Work on ticket'}
              </button>
            )}
          </div>
        </div>
        {savedNotice && <p role="status" className="ticket-saved-notice">{savedNotice}</p>}
        {t.operationLinks?.length > 0 && (
          <section className="operational-panel">
            <div className="operation-copy">
              <div>
                <strong>Linked operational records</strong>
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
          {['Conversation', 'Actions', 'Internal notes', 'Activity'].map((item) => (
            <button
              key={item}
              className={tab === item ? 'active' : ''}
              aria-pressed={tab === item}
              onClick={() => setTab(item)}
            >
              {item}
            </button>
          ))}
        </nav>
        <div className="ticket-body">
          <Load state={record} />
          {tab === 'Actions' ? (
            <>
              <Load state={history} />
              <TicketActions
                ticket={t}
                definitions={definitions}
                owners={owners}
                staffId={staffId}
                caps={caps}
                messages={history.data?.messages || []}
                reopening={reopening}
                saved={saved}
                viewMessage={viewMessage}
                accessPending={Boolean(record.error)}
              />
              {history.data?.hasMore && <button type="button" className="text-link" onClick={() => setCursor(history.data.nextCursor)}>Load earlier evidence messages</button>}
              {cursor && <button type="button" className="text-link" onClick={() => setCursor('')}>Load latest evidence messages</button>}
            </>
          ) : tab === 'Activity' ? (
            (t.history || []).map((event, index) => {
              const summary = historySummary(event);
              const actor = owners.find(owner => idOf(owner.userId || owner) === idOf(event.actorId));
              return (
              <article className="support-message" key={index}>
                <strong>{summary.label}</strong>
                <time>{formatDubai(event.at)} · {actor?.displayName || actor?.name || 'Recorded staff'}</time>
                {summary.changes.map(change => <p key={change}>{change}</p>)}
                <p>
                  {event.reason ||
                    (event.event === 'priority'
                      ? event.after?.priority || 'Unset'
                      : '')}
                </p>
              </article>
            );})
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
                    conversationId={t.conversationId}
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
        <div className="ticket-source-handoff">
          <span>Customer replies are sent in Gallabox.</span>
          <Link className="text-link" to={workspaceRoot + '/inbox?conversation=' + encodeURIComponent(t.conversationId)}>View conversation</Link>
        </div>
      </section>
      <aside className="ticket-sidebar">
        <AccountPanel ticket={t} />
        <section className="sidebar-section">
          <h2>Ticket details</h2>
          <TicketOwnership key={requestId + ':' + staffId} ticket={t} owners={owners} caps={caps} saved={saved} accessPending={Boolean(record.error)} />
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
        <Decisions
          key={'decision:' + requestId + ':' + staffId}
          ticket={t}
          definitions={definitions}
          owners={owners}
          saved={saved}
          accessPending={Boolean(record.error)}
          caps={caps}
        />
        <Link className="text-link" to={legacy}>
          More request options
        </Link>
      </aside>
    </div>
  );
}

export default function TicketDetail(props) {
  const { requestId } = useParams();
  return <TicketDetailView key={requestId} requestId={requestId} {...props} />;
}
