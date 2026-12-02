import { randomUUID } from 'node:crypto';
import Rule from '../models/ServiceRule.js';
import { REQUEST_TOPIC_TAGS } from '../config/customerServiceTopicTags.js';
import { cloudInbox } from './customerServiceCloudStore.js';
import { classifyRequest } from './customerServiceRequestPolicy.js';
import { context, mutate } from './customerServiceWorkflow.js';
import { serviceError } from './customerServicePolicy.js';

const catalogKey = 'support_ticket_types';
const originals = REQUEST_TOPIC_TAGS.flatMap((topic) =>
  topic.includes.map((detail) => ({
    id: detail.id,
    name: detail.label,
    topic: topic.id,
    template: detail.id,
    active: true,
    builtin: true
  }))
);
const templates = new Map(
  REQUEST_TOPIC_TAGS.flatMap((topic) => topic.includes.map((d) => [d.id, d]))
);
function catalog(record) {
  const changes = record?.definition?.types || [];
  const byId = new Map(changes.map((type) => [type.id, type]));
  const types = [
    ...originals.map((type) => byId.get(type.id) || type),
    ...changes.filter((type) => !type.builtin)
  ];
  return {
    version: record?.version || 0,
    types: types.map((t) => ({
      ...t,
      originalName: t.builtin ? templates.get(t.id).label : null,
      workflowTopic: templates.get(t.template).workflowTopic
    }))
  };
}
export async function ticketTypeCatalog() {
  return catalog(
    cloudInbox()?.workflow ? await Rule.findById(catalogKey).lean() : null
  );
}
export function activeTopics(types) {
  return REQUEST_TOPIC_TAGS.map((topic) => ({
    ...topic,
    includes: types
      .filter((t) => t.topic === topic.id && t.active)
      .map((t) => ({
        id: t.id,
        label: t.name,
        workflowTopic: templates.get(t.template).workflowTopic
      }))
  }));
}
export async function classifyFromCatalog(input) {
  const topic = REQUEST_TOPIC_TAGS.find((t) => t.id === input?.topic);
  if (!topic || !['complaint', 'inquiry'].includes(input.kind))
    return classifyRequest(input);
  const { types, version } = await ticketTypeCatalog();
  const type = types.find(
    (t) => t.topic === topic.id && t.id === input.subtopic && t.active
  );
  if (!type)
    throw serviceError('Choose an active issue detail for this topic.', 400);
  // Persist the reviewed template and label at the time of staff confirmation.
  const classification = classifyRequest({ ...input, subtopic: type.template });
  return {
    ...classification,
    subtopic: type.id,
    typeSnapshot: {
      name: type.name,
      template: type.template,
      catalogVersion: version
    }
  };
}
export async function manageTicketType({ actor, requestId, version, type }) {
  if (!cloudInbox()?.workflow)
    throw serviceError('Canonical support storage unavailable.', 503);
  const requireSupervisor = (ctx) => {
    if (!ctx.capabilities.supervise)
      throw serviceError('A support supervisor is required.', 403);
  };
  requireSupervisor(await context(actor, null));
  return mutate(
    {
      actor,
      requestId,
      kind: 'request.ticket_type',
      payload: { version, type }
    },
    async (ctx) => {
      requireSupervisor(ctx);
      const record = await Rule.findById(catalogKey);
      const current = catalog(record);
      if (!Number.isInteger(version) || version !== current.version)
        throw serviceError('Ticket types changed. Reload before saving.', 409);
      const prior = type?.id && current.types.find((t) => t.id === type.id);
      const topic = REQUEST_TOPIC_TAGS.find((t) => t.id === type?.topic);
      const name = typeof type?.name === 'string' && type.name.trim();
      if (
        !name ||
        name.length > 100 ||
        typeof type.active !== 'boolean' ||
        !topic?.includes.some((d) => d.id === type.template) ||
        (type.id && !prior) ||
        (prior &&
          (prior.topic !== type.topic || prior.template !== type.template))
      )
        throw serviceError(
          'Use a name and a reviewed template in the selected topic. Existing template mappings are fixed.',
          400
        );
      if (
        current.types.some(
          (t) =>
            t.id !== prior?.id &&
            t.topic === topic.id &&
            t.name.toLowerCase() === name.toLowerCase()
        )
      )
        throw serviceError(
          'This topic already has a type with that name.',
          409
        );
      const after = {
        id: prior?.id || 'custom_' + randomUUID(),
        name,
        topic: topic.id,
        template: type.template,
        active: type.active,
        builtin: Boolean(prior?.builtin)
      };
      const definition = {
        types: [
          ...(record?.definition.types || []).filter((t) => t.id !== after.id),
          after
        ]
      };
      const entry = {
        actorId: actor._id,
        at: new Date(),
        before: prior || null,
        after
      };
      if (record) {
        record.definition = definition;
        record.version++;
        record.history.push(entry);
        await record.save();
      } else {
        await Rule.create({
          _id: catalogKey,
          definition,
          version: 1,
          history: [entry]
        });
      }
      return { type: after, version: version + 1 };
    }
  );
}
