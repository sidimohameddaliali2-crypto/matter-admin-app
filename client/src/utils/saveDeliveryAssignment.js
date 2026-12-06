import api from './api';

const pending = new Map();

function currentAccount() {
  try {
    const user = JSON.parse(globalThis.localStorage?.getItem('user') || 'null');
    return user?._id || user?.id || null;
  } catch {
    return null;
  }
}

export default function saveDeliveryAssignment(action, payload) {
  const { deliveryIds, driverId, expectedUpdatedAt } = payload;
  const selection = [...new Set(deliveryIds)].sort();
  const request = JSON.stringify([currentAccount(), action, selection, driverId, expectedUpdatedAt, payload.note || null]);
  let attempt = pending.get(request);
  if (!attempt) {
    const operationId = globalThis.crypto?.randomUUID?.() ||
      `delivery-assignment-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    attempt = { operationId };
    pending.set(request, attempt);
  }
  if (!attempt.inFlight) {
    attempt.inFlight = api.patch(`/deliveries/${action}-driver`, { ...payload, operationId: attempt.operationId }).then(
      response => {
        pending.delete(request);
        return response;
      },
      error => {
        const status = error.response?.status;
        const rejected = status >= 400 && status < 500 && status !== 408 && status !== 429;
        if (rejected && !attempt.uncertain) pending.delete(request);
        else {
          attempt.uncertain = true;
          attempt.inFlight = null;
        }
        throw error;
      },
    );
  }
  return attempt.inFlight;
}
