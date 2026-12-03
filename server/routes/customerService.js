import {manageTicketType} from '../services/customerServiceTicketTypes.js';
import {workspaceOperations,workspaceTickets,verifiedWorkspaceAccount} from '../services/customerServiceWorkspaceReads.js';
import {readCaptureHealth} from '../services/customerServiceCaptureHealth.js';
import {workspaceTicket,getRequestInsights,listRequestReport,metricsCalendar,configureMetricsCalendar,listRequestFollowups,requestDefinitions,listRequests,commandRequest,configureRequestRule,configureRequestGrants} from '../services/customerServiceRequests.js';
import {cloudInbox} from '../services/customerServiceCloudStore.js';
import {cloudFollowups,cloudIssueOptions} from '../services/customerServiceCloudLists.js';
import express from 'express';
import {protectService as protect} from '../services/customerServiceStaffAuth.js';
import { loadServiceAccess } from '../middleware/serviceAccess.js';
import { SERVICE_CATEGORIES, SERVICE_TAXONOMY_VERSION, SERVICE_RUBRIC_VERSION } from '../config/customerServiceCategories.js';
import {
  claimNextReview, saveReviewDraft, submitServiceReview, skipServiceReview, reassignServiceReview,
  createServiceAction, updateServiceAction, allocateServiceReviews, configureServiceStaff,
  getServiceTeam, getServiceOwners, getOwnServiceReviews, getScopedServiceData, getServiceIssueDetail,
  requestServiceCorrection, createServiceCalibration, resolveServiceCorrection, createServiceEpisode,
} from '../services/customerServiceWorkflow.js';

import {listServiceConversations,getServiceConversationDetail} from '../services/customerServiceInbox.js';

const router = express.Router();
const endpoint = handler => async (req, res) => {
  try { const data = await handler(req); res.json({ success: true, data }); }
  catch (error) {
    const status = error.code === 11000 ? 409 : error.statusCode || (['ValidationError', 'CastError'].includes(error.name) ? 400 : 503);
    res.status(status).json({ success: false, message: error.code === 11000 ? 'A matching record already exists. Reload before retrying.' : error.statusCode ? error.message : status === 400 ? 'Provide valid customer-service fields.' : 'Customer-service data could not be saved or loaded. Your last saved work is retained; retry when the service is available.' });
  }
};
const actor = req => ({ actor: req.user, profile: req.serviceProfile });

const workspaceOnly = (req,res,next) => workspaceEnabled(req)?next():res.status(404).json({success:false,message:'Support workspace is disabled.'});
const workspaceCommand = (req,res,next) => ['priority','link_operation'].includes(req.body?.operation) || req.body?.priority !== undefined || req.body?.user_id !== undefined ? workspaceOnly(req,res,next) : next();
const fields = (req, keys) => Object.fromEntries(keys.filter(key => req.body?.[key] !== undefined).map(key => [key, req.body[key]]));
const staffFields = ['userId', 'mode', 'enabled', 'availableMinutes', 'displayName', 'externalAuthorIds', 'availabilityDate', 'reason', 'requestId'];
router.use(protect, loadServiceAccess);
router.get('/me', endpoint(req => ({ capabilities: req.serviceCapabilities, profile: req.serviceProfile, ...(workspaceEnabled(req)?{supportWorkspace:true}:{}), ...(req.app.get('supportWorkspaceFixture') === true ? {fictionalWorkspace:true} : {}) })));
// Initial setup exposes a minimal existing-account selector, never the staff
// administration document, password fields or arbitrary customer records.
router.get('/team', endpoint(req => getServiceTeam(actor(req))));
router.put('/team', endpoint(async req => ({ profile: await configureServiceStaff({ ...fields(req, staffFields), actor: req.user }) })));
router.post('/setup', endpoint(async req => ({ profile: await configureServiceStaff({ ...fields(req, staffFields), mode: 'supervisor', actor: req.user }) })));
router.use((req, res, next) => req.serviceCapabilities.view ? next() : res.status(403).json({ success: false, message: 'Active customer-service membership required.' }));
router.get('/capture-health', endpoint(() => {const cloud=cloudInbox();if(!cloud?.store)throw Object.assign(new Error('Cloud capture is not configured in this environment.'),{statusCode:503});return readCaptureHealth(cloud.store);}));
router.get('/conversations', endpoint(req => listServiceConversations({...actor(req),filters:req.query})));
router.get('/conversations/:id', endpoint(req => getServiceConversationDetail({...actor(req),conversationId:req.params.id,filters:req.query})));
router.get('/request-follow-ups',endpoint(req=>listRequestFollowups({...actor(req),filters:req.query})));
router.get('/request-report',endpoint(req=>listRequestReport({...actor(req),filters:req.query})));
router.get('/request-calendar',endpoint(()=>metricsCalendar()));
router.put('/request-calendar',endpoint(req=>configureMetricsCalendar({...req.body,actor:req.user})));
router.get('/workspace/tickets',workspaceOnly,endpoint(req=>workspaceTickets({...actor(req),filters:req.query})));
router.get('/workspace/conversations/:id/account',workspaceOnly,endpoint(req=>verifiedWorkspaceAccount({...actor(req),conversationId:req.params.id})));
router.get('/workspace/tickets/:id/operations',workspaceOnly,endpoint(async req=>workspaceOperations({...actor(req),ticket:await workspaceTicket({...actor(req),requestId:req.params.id}),kind:req.query.kind,before:req.query.before})));
router.put('/requests/definitions/ticket-types',workspaceOnly,endpoint(req=>manageTicketType({...fields(req,['version','type','requestId']),actor:req.user})));
router.get('/requests/:id/insights',endpoint(req=>getRequestInsights({...actor(req),requestId:req.params.id})));
router.get('/requests/definitions',endpoint(()=>requestDefinitions()));
router.get('/requests/:id',workspaceOnly,endpoint(req=>workspaceTicket({...actor(req),requestId:req.params.id})));
router.get('/requests',endpoint(req=>listRequests({...actor(req),filters:req.query})));
router.post('/work-items',workspaceCommand,endpoint(req=>commandRequest({...req.body,operation:'work',actor:req.user})));
router.post('/requests',workspaceCommand,endpoint(req=>commandRequest({...req.body,operation:'create',actor:req.user})));
router.post('/requests/:id/commands',workspaceCommand,endpoint(req=>commandRequest({...req.body,id:req.params.id,actor:req.user})));
router.put('/request-rules',endpoint(req=>configureRequestRule({...req.body,actor:req.user})));
router.put('/request-grants',endpoint(req=>configureRequestGrants({...req.body,actor:req.user})));
router.get('/categories', endpoint(() => SERVICE_CATEGORIES));
router.get('/policy', endpoint(() => ({ taxonomyVersion: SERVICE_TAXONOMY_VERSION, rubricVersion: SERVICE_RUBRIC_VERSION, pendingCap: 2, activeCap: 1, leaseMinutes: 15 })));
router.get('/owners', endpoint(async () => ({ owners: await getServiceOwners() })));
router.get('/follow-ups',endpoint(req=>cloudInbox()?.workflow?cloudFollowups({userId:req.user._id,supervise:req.serviceCapabilities.supervise,filters:req.query}):getScopedServiceData({...actor(req),filters:req.query})));
router.get('/issue-options',endpoint(req=>cloudInbox()?.workflow?cloudIssueOptions({userId:req.user._id,supervise:req.serviceCapabilities.supervise,filters:req.query}):getScopedServiceData({...actor(req),filters:req.query})));
router.get('/reviews', endpoint(async req => ({ reviews: await getOwnServiceReviews({ ...actor(req), filters: req.query }) })));
router.post('/reviews/next', endpoint(async req => ({ review: await claimNextReview({ actor: req.user, requestId: req.body?.requestId, filters:req.body?.filters!==undefined?req.body.filters:fields(req,['from','to','categoryId','q']) }) })));
router.put('/reviews/:id/draft', endpoint(async req => ({ review: await saveReviewDraft({ reviewId: req.params.id, version: req.body?.version, draft: req.body?.draft, actor: req.user }) })));
router.post('/reviews/:id/submit', endpoint(req => submitServiceReview({ ...fields(req, ['version', 'sourceRevision', 'verdict', 'summary', 'categoryIds', 'outcome', 'note', 'evidenceMessageIds', 'action', 'requestId', 'confirmIssueBoundary']), reviewId: req.params.id, actor: req.user })));
router.post('/reviews/:id/skip', endpoint(async req => ({ review: await skipServiceReview({ ...fields(req, ['version', 'reason', 'requestId']), reviewId: req.params.id, actor: req.user }) })));
router.post('/reviews/:id/reassign', endpoint(async req => ({ review: await reassignServiceReview({ ...fields(req, ['ownerId', 'reason', 'version', 'requestId']), reviewId: req.params.id, actor: req.user }) })));
router.post('/reviews/:id/corrections', endpoint(async req => ({ review: await requestServiceCorrection({ ...fields(req, ['version', 'reason', 'requestId']), reviewId: req.params.id, actor: req.user }) })));
router.post('/reviews/:id/corrections/:index/resolve', endpoint(async req => ({ review: await resolveServiceCorrection({ ...fields(req, ['version', 'decision', 'resolution', 'ownerId', 'requestId']), index: /^\d+$/.test(req.params.index) ? Number(req.params.index) : -1, reviewId: req.params.id, actor: req.user }) })));
router.post('/reviews/:id/calibration', endpoint(async req => ({ review: await createServiceCalibration({ ...fields(req, ['ownerId', 'requestId']), reviewId: req.params.id, actor: req.user }) })));
router.get('/issues', endpoint(async req => { const { issues, actions } = await getScopedServiceData({ ...actor(req), filters: req.query }); return { issues, actions }; }));
router.get('/issues/:id', endpoint(req => getServiceIssueDetail({ issueId: req.params.id, ...actor(req) })));
router.post('/issues/:id/episodes', endpoint(req => createServiceEpisode({ ...fields(req, ['version', 'evidenceMessageIds', 'summary', 'categoryIds', 'requestId']), issueId: req.params.id, actor: req.user })));
router.post('/issues/:id/actions', endpoint(async req => ({ action: await createServiceAction({ ...fields(req, ['description', 'ownerId', 'dueAt', 'promisedDueAt', 'promiseMessageId', 'note', 'requestId']), issueId: req.params.id, actor: req.user }) })));
router.patch('/actions/:id', endpoint(async req => ({ action: await updateServiceAction({ ...fields(req, ['version', 'status', 'ownerId', 'reason', 'note', 'dueAt', 'nextCheckAt', 'evidence', 'requestId']), id: req.params.id, actor: req.user }) })));
router.post('/allocate', endpoint(req => allocateServiceReviews({ actor: req.user, requestId: req.body?.requestId })));
export default router;

export function workspaceEnabled(req, env = process.env) {
  if (req.app.get('supportWorkspaceFixture') === true) return true;

  const configured = env.CUSTOMER_SERVICE_SUPPORT_WORKSPACE;
  if (configured) return configured === 'true';

  return env.NODE_ENV === 'production';
}
