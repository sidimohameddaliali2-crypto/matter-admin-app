import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { workspaceToolsRoot } from './navigation';
import { useCommand } from './common';

function TypeDialog({ existing, definitions, close, saved }) {
  const ref = useRef(null);
  const [version] = useState(definitions.ticketTypes.version);
  const [type, setType] = useState(
    existing || { name: '', topic: '', template: '', active: true }
  );
  const cmd = useCommand(saved);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  function edit(key, value) {
    setType((t) => ({
      ...t,
      [key]: value,
      ...(key === 'topic' ? { template: '' } : {})
    }));
  }
  const originals = definitions.ticketTypes.types.filter(
    (t) => t.builtin && t.topic === type.topic
  );
  return (
    <dialog
      ref={ref}
      aria-labelledby="ticket-type-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!cmd.pending) close();
      }}
    >
      <form
        className="support-form"
        onSubmit={(e) => {
          e.preventDefault();
          cmd.save(
            '/requests/definitions/ticket-types',
            {
              version,
              type: {
                id: type.id,
                name: type.name,
                topic: type.topic,
                template: type.template,
                active: type.active
              }
            },
            'put'
          );
        }}
      >
        <h2 id="ticket-type-heading">
          {existing ? 'Edit ticket type' : 'Add ticket type'}
        </h2>
        <label>
          Name
          <input
            autoFocus
            required
            maxLength={100}
            value={type.name}
            onChange={(e) => edit('name', e.target.value)}
          />
        </label>
        <label>
          Topic / group
          <select
            disabled={!!existing}
            required
            value={type.topic}
            onChange={(e) => edit('topic', e.target.value)}
          >
            <option value="">Select topic</option>
            {definitions.topics.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label} · {t.group}
              </option>
            ))}
          </select>
        </label>
        <label>
          Reviewed workflow template
          <select
            disabled={!!existing}
            required
            value={type.template}
            onChange={(e) => edit('template', e.target.value)}
          >
            <option value="">Select template</option>
            {originals.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · {t.workflowTopic}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>
            <input
              type="checkbox"
              checked={type.active}
              onChange={(e) => edit('active', e.target.checked)}
            />{' '}
            Active
          </span>
        </label>
        {cmd.error && <p role="alert">{cmd.error}</p>}
        <div>
          <button type="button" disabled={cmd.pending} onClick={close}>
            Cancel
          </button>{' '}
          <button className="primary" disabled={cmd.pending}>
            Save type
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function Settings({ definitions, caps, refresh }) {
  const [editing, setEditing] = useState(undefined);
  const [search, setSearch] = useState('');
  if (!definitions) return null;
  return (
    <section className="settings-page">
      <div className="page-heading">
        <h1>Settings</h1>
      </div>
      <section className="settings-section">
        <div className="section-heading">
          <h2>Ticket types</h2>
          {caps.supervise && (
            <button onClick={() => setEditing(null)}>Add type</button>
          )}
        </div>
        <input
          aria-label="Find a ticket type"
          placeholder="Find a type"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <table className="plain-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Topic</th>
              <th>Status</th>
              {caps.supervise && <th>Edit</th>}
            </tr>
          </thead>
          <tbody>
            {definitions.ticketTypes.types
              .filter((t) =>
                t.name.toLowerCase().includes(search.toLowerCase())
              )
              .map((t) => (
                <tr key={t.id}>
                  <td>{t.name}</td>
                  <td>
                    {definitions.topics.find((g) => g.id === t.topic)?.label}
                  </td>
                  <td>{t.active ? 'Active' : 'Archived'}</td>
                  {caps.supervise && (
                    <td>
                      <button
                        aria-label={'Edit ' + t.name}
                        onClick={() => setEditing(t)}
                      >
                        Edit
                      </button>
                    </td>
                  )}
                </tr>
              ))}
          </tbody>
        </table>
        {editing !== undefined && (
          <TypeDialog
            existing={editing}
            definitions={definitions}
            close={() => setEditing(undefined)}
            saved={() => {
              setEditing(undefined);
              refresh();
            }}
          />
        )}
      </section>
      <section className="settings-section">
        <h2>Warning policies</h2>
        {definitions.rules.map((r) => (
          <p key={r.id}>
            {r.id.replaceAll('_', ' ')} · {r.active ? 'Active' : 'Inactive'}
          </p>
        ))}
      </section>
      <section className="settings-section">
        <h2>Connections</h2>
        <p>
          Outgoing messages and provider tags are managed in Gallabox. Ticket
          types and QA categories are separate staff records.
        </p>
      </section>
      <section className="settings-section">
        <h2>Review and source tools</h2>
        <p><Link to={workspaceToolsRoot + '/reviews'}>Quality reviews</Link></p>
        <p><Link to={workspaceToolsRoot + '/reporting'}>Customer service reporting</Link></p>
        {(caps.supervise || caps.setup) && <p><Link to={workspaceToolsRoot + '/summary'}>Sources and team settings</Link></p>}
      </section>
      <section className="settings-section">
        <h2>Source and licences</h2>
        <p>
          Adapted from Frappe Helpdesk v16.2.2 and the approved Matter Helpdesk
          prototype.
        </p>
        <a href="/licenses/support/frappe-helpdesk.txt">AGPL-3.0</a> ·{' '}
        <a href="/licenses/support/frappe-ui.txt">Frappe UI licence</a> ·{' '}
        <a href="/licenses/support/prototype-provenance.md">Source notices</a>
        {process.env.REACT_APP_SUPPORT_SOURCE_URL && (
          <>
            {' '}
            ·{' '}
            <a href={process.env.REACT_APP_SUPPORT_SOURCE_URL}>
              Workspace source
            </a>
          </>
        )}
      </section>
    </section>
  );
}
