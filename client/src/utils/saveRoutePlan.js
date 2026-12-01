import api from './api';

// Keep the operation key across a lost response. A different reviewed plan
// gets its own key, and a confirmed save ends the pending attempt.
export default async function saveRoutePlan(pending, plan) {
  const revision = JSON.stringify(plan);
  if (pending.current?.revision !== revision) {
    const operationId = globalThis.crypto?.randomUUID?.() ||
      `route-plan-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    pending.current = { revision, operationId };
  }
  const attempt = pending.current;
  const response = await api.post('/deliveries/optimize-routes/apply', { ...plan, operationId: attempt.operationId });
  if (pending.current === attempt) pending.current = null;
  return response;
}
