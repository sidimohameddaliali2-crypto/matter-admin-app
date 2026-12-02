import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight, ListChecks, Plus, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { workspaceRoot } from './navigation';

const temporary = new Map();

function readWorkflows(key) {
  if (temporary.has(key))
    return { items: temporary.get(key), persistent: false };
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || '[]');
    if (!Array.isArray(saved)) throw new Error('Invalid workflow list');
    return { items: saved, persistent: true };
  } catch {
    return { items: [], persistent: false };
  }
}

function onBackdrop(event) {
  if (event.target !== event.currentTarget) return false;
  const { left, right, top, bottom } =
    event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < left ||
    event.clientX >= right ||
    event.clientY < top ||
    event.clientY >= bottom
  );
}

export default function PreviewWorkflows({ definitions, staffId, children }) {
  const key = 'matter-helpdesk-preview:workflows:v1:' + staffId;
  const [store, setStore] = useState(() => readWorkflows(key));
  const [mode, setMode] = useState('');
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const dialog = useRef(null);
  const opener = useRef(null);
  const backdropPress = useRef(false);
  const types = definitions?.ticketTypes?.types || [];
  const active = types.filter((t) => t.active);
  const typeName = (id) => types.find((t) => t.id === id)?.name || id;
  const builtinNames = ['move a delivery', 'collect bags after expiry'];

  useEffect(() => {
    if (!mode) return;
    const node = dialog.current;
    if (!node.open) node.showModal();
    return () => {
      if (node.open) node.close();
    };
  }, [mode]);

  function open(event, nextMode, item = null) {
    opener.current = event.currentTarget;
    setError('');
    setSelected(item);
    setMode(nextMode);
  }
  function close() {
    backdropPress.current = false;
    if (dialog.current?.open) dialog.current.close();
    setMode('');
    if (opener.current?.isConnected) opener.current.focus();
  }
  function save(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = fields.get('name').trim();
    const type = fields.get('type');
    const steps = fields
      .get('steps')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!name || !steps.length || !active.some((t) => t.id === type)) {
      setError(
        'Enter a name, choose an active ticket type and add at least one step.'
      );
      return;
    }
    if (
      builtinNames.includes(name.toLowerCase()) ||
      store.items.some(
        (w) =>
          w.id !== selected?.id && w.name.toLowerCase() === name.toLowerCase()
      )
    ) {
      setError('A workflow already has that name.');
      return;
    }
    const item = { id: selected?.id || crypto.randomUUID(), name, type, steps };
    const items = selected
      ? store.items.map((w) => (w.id === item.id ? item : w))
      : [...store.items, item];
    let persistent = true;
    try {
      sessionStorage.setItem(key, JSON.stringify(items));
    } catch {
      persistent = false;
      temporary.set(key, items);
    }
    if (persistent) temporary.delete(key);
    setStore({ items, persistent });
    close();
  }

  return (
    <>
      <div className="workflow-heading">
        <h2 id="workflows-title">Try a complete workflow</h2>
        <button
          type="button"
          onClick={(e) => open(e, 'edit')}
          disabled={!active.length}
        >
          <Plus size={15} aria-hidden="true" /> Add workflow
        </button>
      </div>
      {children}
      {store.items.map((w) => (
        <button
          key={w.id}
          type="button"
          className="scenario-link"
          onClick={(e) => open(e, 'view', w)}
        >
          <ListChecks size={20} aria-hidden="true" />
          <div>
            <strong>{w.name}</strong>
            <p>
              {typeName(w.type)} · {w.steps.length}{' '}
              {w.steps.length === 1 ? 'step' : 'steps'}
            </p>
          </div>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      ))}
      {!store.persistent && store.items.length > 0 && (
        <p role="status">
          Browser storage is unavailable. Workflows last until this page
          reloads.
        </p>
      )}
      {mode && (
        <dialog
          ref={dialog}
          className="workflow-dialog"
          onPointerDown={(event) => {
            backdropPress.current = event.button === 0 && onBackdrop(event);
          }}
          onPointerCancel={() => {
            backdropPress.current = false;
          }}
          onClick={(event) => {
            const dismiss = backdropPress.current && onBackdrop(event);
            backdropPress.current = false;
            if (dismiss) close();
          }}
          aria-labelledby="workflow-dialog-title"
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
        >
          <div className="workflow-dialog-header">
            <h2 id="workflow-dialog-title">
              {mode === 'view'
                ? selected.name
                : selected
                  ? 'Edit workflow'
                  : 'Add workflow'}
            </h2>
            <button
              className="workflow-dismiss"
              type="button"
              aria-label="Close workflow dialog"
              onClick={close}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          {mode === 'view' ? (
            <div className="support-form workflow-form">
              <p>{typeName(selected.type)}</p>
              <ol>
                {selected.steps.map((step, index) => (
                  <li key={index}>{step}</li>
                ))}
              </ol>
              <div className="workflow-actions">
                <button type="button" onClick={close}>
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMode('edit');
                  }}
                >
                  Edit
                </button>
                <Link
                  className="primary"
                  to={
                    workspaceRoot +
                    '/tickets?type=' +
                    encodeURIComponent(selected.type)
                  }
                >
                  Open matching tickets
                </Link>
              </div>
            </div>
          ) : (
            <form className="support-form workflow-form" onSubmit={save}>
              <label>
                Workflow name
                <input
                  name="name"
                  required
                  autoFocus
                  maxLength={90}
                  defaultValue={selected?.name}
                  placeholder="Review a missed collection"
                />
              </label>
              <label>
                Ticket type
                <select
                  name="type"
                  required
                  defaultValue={selected?.type || ''}
                >
                  <option value="" disabled>
                    Choose a ticket type
                  </option>
                  {definitions?.topics.map((topic) => (
                    <optgroup label={topic.label} key={topic.id}>
                      {active
                        .filter((t) => t.topic === topic.id)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label>
                Staff steps{' '}
                <small>
                  One step per line, in the order staff should follow.
                </small>
                <textarea
                  name="steps"
                  required
                  rows={4}
                  maxLength={2400}
                  defaultValue={selected?.steps.join('\n')}
                  placeholder={
                    'Check the customer’s message\nReview the linked collection record'
                  }
                />
              </label>
              <p>
                {store.persistent
                  ? 'Saved in this preview tab.'
                  : 'Browser storage is unavailable. Workflows last until this page reloads.'}
              </p>
              {error && <p role="alert">{error}</p>}
              <div className="workflow-actions">
                <button type="button" onClick={close}>
                  Cancel
                </button>
                <button className="primary" type="submit">
                  Save workflow
                </button>
              </div>
            </form>
          )}
        </dialog>
      )}
    </>
  );
}
