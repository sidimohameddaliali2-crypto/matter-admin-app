import api from './api';

export default function scheduleCollectionFollowUp(attemptId, payload) {
  return api.post('/collections/' + encodeURIComponent(attemptId) + '/follow-up', payload);
}
