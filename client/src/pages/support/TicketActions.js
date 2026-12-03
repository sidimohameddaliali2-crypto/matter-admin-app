import React, { useState } from 'react';
import RequestActionForm from '../../components/customerService/RequestActionForm';
import OutcomeEvidence from '../../components/customerService/OutcomeEvidence';
import { formatDubai, fromDubaiInput, idOf, toDubaiInput } from '../../components/customerService/serviceUtils';
import { topicDetailName, workflowTopic } from '../../components/customerService/requestTopics';
import { useCommand } from './common';
import './ticketActions.css';

// Keep the existing action registry and command validation. A cancellation
// detail should not offer a financial refund as its completion outcome.
export function ticketActionDefinitions(ticket, definitions) {
  if (!definitions?.actions) return definitions;
  const classification = ticket.classification || {};
  const detail = classification.typeSnapshot?.template || classification.subtopic;
  const cancellation = classification.topic === 'tag_plan' && detail === 'cancellation';
  const refund = classification.topic === 'tag_payments' && ['refund_status', 'refund_not_received'].includes(detail);
  if (!cancellation && !refund) return definitions;
  const codes = cancellation
    ? ['answer', 'cancel_check', 'cancellation', 'decision', 'followup_other']
    : ['answer', 'approval_check', 'processing_check', 'refund', 'decision', 'followup_other'];
  return {
    ...definitions,
    actions: {
      ...definitions.actions,
      refund: (definitions.actions.refund || []).filter(action => codes.includes(action.code))
    }
  };
}

export function TicketOwnership({ ticket, owners = [], caps = {}, saved, accessPending = false }) {
  const [editing, setEditing] = useState(false);
  const [version, setVersion] = useState(ticket.version);
  const cmd = useCommand(result => { setEditing(false); saved(result); });
  const assigned = owners.find(owner => idOf(owner.userId || owner) === idOf(ticket.ownerId));
  const open = ['open', 'waiting'].includes(ticket.status);
  const canEdit = open && (ticket.canWork || caps.assignRequests) && !caps.previewReadOnly;
  function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    cmd.save('/requests/' + encodeURIComponent(ticket._id) + '/commands', {
      version,
      operation: caps.assignRequests ? 'assign' : 'request_transfer',
      reason: values.reason,
      ...(caps.assignRequests ? { ownerId: values.ownerId } : {})
    });
  }
  return (
    <fieldset className="ticket-ownership ticket-edit-guard" disabled={accessPending}>
      <div className="desk-field"><span>Owner</span><strong>{assigned?.displayName || assigned?.name || (ticket.ownerId ? 'Recorded staff' : 'No one')}</strong></div>
      {ticket.reassignment?.status === 'pending' && <p className="muted">Reassignment requested: {ticket.reassignment.reason}</p>}
      {canEdit && !editing && (
        <button type="button" className="text-link" onClick={() => { setVersion(ticket.version); setEditing(true); }}>
          {caps.assignRequests ? 'Change owner' : 'Request reassignment'}
        </button>
      )}
      {canEdit && editing && (
        <form className="support-form" aria-label="Ticket ownership" onSubmit={submit}>
          {caps.assignRequests && (
            <label>New owner
              <select name="ownerId" aria-label="New ticket owner" defaultValue={idOf(ticket.ownerId)} required disabled={cmd.pending}>
                <option value="">Choose staff</option>
                {owners.map(owner => <option key={idOf(owner.userId || owner)} value={idOf(owner.userId || owner)}>{owner.displayName || owner.name}</option>)}
              </select>
            </label>
          )}
          <label>Reason<textarea name="reason" aria-label="Ownership change reason" required disabled={cmd.pending} /></label>
          {cmd.error && <p role="alert">{cmd.error}</p>}
          <div className="ticket-action-buttons">
            <button className="primary" disabled={cmd.pending}>{caps.assignRequests ? 'Save owner' : 'Request reassignment'}</button>
            <button type="button" disabled={cmd.pending} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}
    </fieldset>
  );
}

function Followup({ ticket, followup, saved }) {
  const [editing, setEditing] = useState(false);
  const [version, setVersion] = useState(ticket.version);
  const cmd = useCommand(result => { setEditing(false); saved(result); });
  function submit(event) {
    event.preventDefault();
    const evidence = new FormData(event.currentTarget).get('evidence');
    cmd.save('/requests/' + encodeURIComponent(ticket._id) + '/commands', {
      version,
      operation: 'followup_update',
      followupId: followup.id,
      completed: true,
      evidence,
      reason: evidence
    });
  }
  return (
    <li>
      <p><strong>{followup.action}</strong> · {formatDubai(followup.dueAt)}</p>
      {!editing ? (
        <button type="button" className="text-link" onClick={() => { setVersion(ticket.version); setEditing(true); }}>Record follow-up completion</button>
      ) : (
        <form className="support-form" aria-label={'Complete follow-up: ' + followup.action} onSubmit={submit}>
          <label>Completion evidence<textarea name="evidence" aria-label="Follow-up completion evidence" required disabled={cmd.pending} /></label>
          {cmd.error && <p role="alert">{cmd.error}</p>}
          <div className="ticket-action-buttons">
            <button className="primary" disabled={cmd.pending}>Save follow-up completion</button>
            <button type="button" disabled={cmd.pending} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}
    </li>
  );
}

function ProgressNote({ ticket, saved, initiallyOpen }) {
  const [editing, setEditing] = useState(Boolean(initiallyOpen));
  const [version, setVersion] = useState(ticket.version);
  const cmd = useCommand(result => { setEditing(false); saved(result); });
  function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    cmd.save('/requests/' + encodeURIComponent(ticket._id) + '/commands', {
      ...fields,
      version,
      operation: 'progress',
      dueAt: fromDubaiInput(fields.dueAt)
    });
  }
  if (!editing) return <button type="button" className="text-link" onClick={() => { setVersion(ticket.version); setEditing(true); }}>Add progress note</button>;
  return (
    <form className="support-form" aria-label="Ticket progress" onSubmit={submit}>
      <label>Next action<input name="action" aria-label="Progress next action" defaultValue={ticket.nextAction?.action} required disabled={cmd.pending} /></label>
      <label>Due in Dubai<input name="dueAt" aria-label="Progress due in Dubai" type="datetime-local" defaultValue={toDubaiInput(ticket.nextAction?.dueAt)} required disabled={cmd.pending} /></label>
      <label>Waiting on<select name="waitingOn" defaultValue={ticket.waitingOn || ''} disabled={cmd.pending}>
        <option value="">No team</option>
        {['Delivery', 'Kitchen', 'Finance', 'Technical Support'].map(team => <option key={team}>{team}</option>)}
      </select></label>
      <label>Progress note<textarea name="reason" aria-label="Progress note" required disabled={cmd.pending} /></label>
      {cmd.error && <p role="alert">{cmd.error}</p>}
      <div className="ticket-action-buttons">
        <button className="primary" disabled={cmd.pending}>Save progress</button>
        <button type="button" disabled={cmd.pending} onClick={() => setEditing(false)}>Cancel</button>
      </div>
    </form>
  );
}

export default function TicketActions({ ticket, definitions, owners = [], staffId, caps = {}, messages = [], reopening, noteRequested = false, saved, viewMessage, accessPending = false }) {
  const choices = ticketActionDefinitions(ticket, definitions);
  const closed = ['resolved', 'non_customer'].includes(ticket.status);
  const canWork = (ticket.canWork || caps.assignRequests) && !caps.previewReadOnly;
  const pending = (ticket.followups || []).filter(item => item.status !== 'completed');
  const family = workflowTopic(ticket.classification, definitions || {});
  const available = choices?.actions?.[family]?.length > 0 ||
    (reopening && ['spam', 'vendor', 'non_customer'].includes(ticket.classification?.kind));
  return (
    <section className="ticket-guided-actions" aria-label="Ticket actions">
      <div>
        <h2>{reopening ? 'Reopen with a next step' : topicDetailName(ticket.classification, definitions) || 'Next step'}</h2>
        <p className="muted">
          {family === 'refund'
            ? 'Subscription changes and payments are completed in Matter Admin. Record the confirmed result here with its reference. Saving this form does not cancel a plan or issue a refund.'
            : 'Choose the next action, keep its due time, and link evidence before recording a completed outcome.'}
        </p>
      </div>
      <OutcomeEvidence request={ticket} definitions={definitions || {}} owners={owners} messages={messages} onViewMessage={viewMessage} />
      {accessPending && <p role="status">Refresh the ticket to verify current access before another change. Your draft is retained.</p>}
      {!canWork && <p className="muted">Only the accountable owner or an authorized supervisor can update this ticket.</p>}
      {canWork && closed && !reopening && <p>This ticket is resolved. Use Reopen ticket to record a new customer follow-up.</p>}
      <fieldset className="ticket-edit-guard" disabled={accessPending}>
      {canWork && (!closed || reopening) && (
        !staffId || !definitions
          ? <p role="status">Loading the staff identity and action definitions…</p>
          : !available
            ? <p role="alert">No reviewed actions are available for this classification. Review the ticket classification before continuing.</p>
            : <RequestActionForm
                key={staffId + ':' + ticket._id + ':' + (reopening ? 'reopen' : 'work')}
                request={ticket}
                message={messages.find(message => idOf(message) === idOf(ticket.originMessageId))}
                messages={messages}
                definitions={choices}
                owners={owners}
                actorId={staffId}
                conversationId={ticket.conversationId}
                capabilities={caps}
                reopen={reopening}
                onSaved={saved}
              />
      )}
      {canWork && !closed && pending.length > 0 && (
        <section aria-label="Pending follow-ups" className="ticket-pending-followups">
          <h3>Pending follow-ups</h3>
          <ul>{pending.map(followup => <Followup key={followup.id} ticket={ticket} followup={followup} saved={saved} />)}</ul>
        </section>
      )}
      {canWork && !closed && <ProgressNote ticket={ticket} saved={saved} initiallyOpen={noteRequested} />}
      </fieldset>
    </section>
  );
}
