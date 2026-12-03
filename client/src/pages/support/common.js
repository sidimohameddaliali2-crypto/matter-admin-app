import React, { useRef, useState } from 'react';
import api from '../../utils/api';
import {
  errorMessage,
  newRequestId,
  unpack
} from '../../components/customerService/serviceUtils';

export function useCommand(onSaved) {
  const attempt = useRef(null);
  const locked = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function save(path, payload, method = 'post') {
    if (locked.current) return;
    locked.current = true;
    const fingerprint = JSON.stringify([path, payload, method]);
    if (fingerprint !== attempt.current?.fingerprint)
      attempt.current = { fingerprint, requestId: newRequestId() };
    setError('');
    setPending(true);
    try {
      const result = unpack(
        await api[method]('/customer-service' + path, {
          ...payload,
          requestId: attempt.current.requestId
        })
      );
      attempt.current = null;
      onSaved(result);
    } catch (cause) {
      setError(
        errorMessage(cause) +
          (cause.response?.status === 409
            ? ' Review the current record before resubmitting. Copy any unsaved notes before reloading.'
            : '')
      );
    } finally {
      locked.current = false;
      setPending(false);
    }
  }
  return { save, pending, error };
}

export function Load({ state }) {
  if (state.error)
    return (
      <p role="alert">
        {state.error} <button onClick={state.refresh} disabled={state.loading}>Retry</button>
      </p>
    );
  return state.loading && state.data == null ? <p role="status">Loading…</p> : null;
}

export function verifiedContext(conversation, context, confirmed) {
  if (
    !conversation ||
    conversation.sourceAccountMatched === false ||
    conversation.identityConflict ||
    conversation.groupingUnverified ||
    conversation.linkOverride ||
    (confirmed?.customerId && conversation.customerId &&
      confirmed.customerId !== conversation.customerId) ||
    (!confirmed && !conversation.sourceAccountMatched) ||
    context?.sourceState !== 'available'
  )
    return null;
  const customer = context.customer;
  const customerId = confirmed?.customerId || conversation.customerId;
  return customer?.customerId === customerId && customer.user_id &&
    (!confirmed || confirmed.user_id === customer.user_id)
    ? customer
    : null;
}
