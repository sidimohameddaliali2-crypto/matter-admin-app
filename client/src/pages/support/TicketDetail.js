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
import { Activity, MessageSquare, Zap, StickyNote, ExternalLink } from 'lucide-react';
import TicketInspector, { LinkedOperations } from './TicketInspector';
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
        {author.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('')}
      </span>
      <div
        className={
          'support-message' + (message.internalNote ? ' internal' : '')
        }
      >
        <header>
          <strong>{author}</strong>
          <span>
            {message.internalNote ? 'Internal note' : message.authorType === 'customer' ? 'Customer message' : message.authorType}
          </span>
          <time title={formatDubai(message.sentAt)}>{timeLabel(message.sentAt)}</time>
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

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' });
const calendar = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'long', year: 'numeric' });
const timeLabel = value => value && Number.isFinite(Date.parse(value)) ? clock.format(new Date(value)) : 'Time unavailable';
const tabIcons = { Conversation: MessageSquare, Actions: Zap, 'Internal notes': StickyNote, Activity };

function TicketFeed({ messages, events, owners, ticket }) {
  const items = [
    ...messages.map(message => ({ key: 'message-' + idOf(message), at: message.sentAt, message })),
    ...events.map((event, index) => ({ key: 'event-' + index, at: event.at, event }))
  ].sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
  let priorDay;
  return <div className="desk-feed">{items.map(item => {
    const date = item.at && Number.isFinite(Date.parse(item.at)) ? calendar.format(new Date(item.at)) : 'Date unavailable';
    const first = date !== priorDay;
    priorDay = date;
    const event = item.event;
    const owner = event && owners.find(o => idOf(o.userId || o) === idOf(event.actorId));
    const actor = owner?.displayName || owner?.name || 'Recorded staff';
    const summary = event && historySummary(event);
    return <React.Fragment key={item.key}>
      {first && <div className="desk-day">{date}</div>}
      {item.message ? <SourceMessage message={item.message} customerName={ticket.customerName} conversationId={ticket.conversationId} /> :
        <article className={'desk-event' + (event.event === 'progress' ? ' desk-note' : '')}>
          <span className="desk-avatar" aria-hidden="true">{actor.split(/\s+/).slice(0,2).map(part => part[0]).join('')}</span>
          <div><header><strong>{actor}</strong><span>{event.event === 'progress' ? 'Progress note' : summary.label}</span>
            <time title={formatDubai(item.at)}>{timeLabel(item.at)}</time></header>
            {event.reason && <p>{event.reason}</p>}
            {summary.changes.length > 0 && <p>{summary.changes.join(' · ')}</p>}
            {event.event === 'priority' && <p>{event.after?.priority || 'Unset'}</p>}
          </div>
        </article>}
    </React.Fragment>;
  })}</div>;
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
  const [tab, setTab] = useState('Activity');
  const [noteRequested, setNoteRequested] = useState(false);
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
    <div className="ticket-workspace dense-ticket">
        <header className="ticket-title-row">
          <div className="desk-title"><Link to={workspaceRoot + '/tickets'}>Tickets</Link><span aria-hidden="true">/</span>
            <h1 title={t.title || t.excerpt}>{t.title || t.excerpt}</h1>
          </div>
          <div className="ticket-status-actions">
            <span className="desk-status">{t.status}</span>
            {(t.canWork || caps.assignRequests) && !caps.previewReadOnly && (
              <button className="primary" disabled={Boolean(record.error)} onClick={() => { setNoteRequested(false); setTab('Actions'); setReopening(['resolved', 'non_customer'].includes(t.status)); }}>
                {['resolved', 'non_customer'].includes(t.status)
                  ? 'Reopen ticket'
                  : 'Work on ticket'}
              </button>
            )}
          </div>
        </header>
      <section className="ticket-main">
        {savedNotice && <p role="status" className="ticket-saved-notice">{savedNotice}</p>}
        <nav className="detail-tabs" aria-label="Ticket sections">
          {['Conversation', 'Actions', 'Internal notes', 'Activity'].map((item) => (
            <button
              key={item}
              className={tab === item ? 'active' : ''}
              aria-pressed={tab === item}
              onClick={() => { setNoteRequested(false); setTab(item); }}
            >
              {React.createElement(tabIcons[item], { size: 14, 'aria-hidden': true })}{item}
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
                noteRequested={noteRequested}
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
          ) : (
            <>
              <Load state={history} />
              <TicketFeed ticket={t} owners={owners}
                messages={messages.filter(m => tab === 'Activity' || Boolean(m.internalNote) === (tab === 'Internal notes'))}
                events={tab === 'Activity' ? t.history || [] : tab === 'Internal notes' ? (t.history || []).filter(e => e.event === 'progress') : []} />
              {!history.loading && !history.error && tab !== 'Activity' &&
                !messages.some(m => Boolean(m.internalNote) === (tab === 'Internal notes')) &&
                !(tab === 'Internal notes' && t.history?.some(e => e.event === 'progress')) &&
                <p>No linked {tab === 'Internal notes' ? 'internal notes' : 'messages'} on this page.</p>}
              {history.data?.hasMore && <button className="desk-link" onClick={() => setCursor(history.data.nextCursor)}>Earlier messages</button>}
              {cursor && <button className="desk-link" onClick={() => setCursor('')}>Latest messages</button>}
            </>
          )}
        </div>
        <footer className="ticket-source-handoff">
          {tab !== 'Actions' && (t.canWork || caps.assignRequests) && !caps.previewReadOnly && ['open','waiting'].includes(t.status) &&
            <button disabled={Boolean(record.error)} onClick={() => { setNoteRequested(true); setReopening(false); setTab('Actions'); }}><StickyNote size={14} />Add progress note</button>}
          <Link title={'Source message ' + String(t.originMessageId)} to={workspaceRoot + '/inbox?conversation=' + encodeURIComponent(t.conversationId) + (t.originMessageId ? '&message=' + encodeURIComponent(t.originMessageId) : '')}>
            <ExternalLink size={14} />Open source conversation</Link>
        </footer>
      </section>
      <TicketInspector ticket={t}>
        <section className="desk-group desk-ticket-details">
          <h2>Ticket details</h2>
          <TicketOwnership key={requestId + ':' + staffId} ticket={t} owners={owners} caps={caps} saved={saved} accessPending={Boolean(record.error)} />
          <div className="desk-field"><span>Due</span><span>{formatDubai(t.nextAction?.dueAt)}</span></div>
          <div className="desk-field"><span>Next action</span><span>{t.nextAction?.action || 'Unrecorded'}</span></div>
          <div className="desk-field"><span>Issue</span><span>{topicDetailName(t.classification, definitions) || t.classification?.group || 'Unclassified'}</span></div>
          {t.flags?.map(f => <p key={f.id}>{f.rule.replaceAll('_', ' ')} · {formatDubai(f.occurredAt)}</p>)}
          <LinkedOperations ticket={t} />
          <details className="desk-more"><summary>More ticket options</summary>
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
          </details>
        </section>
      </TicketInspector>
    </div>
  );
}

export default function TicketDetail(props) {
  const { requestId } = useParams();
  return <TicketDetailView key={requestId} requestId={requestId} {...props} />;
}
