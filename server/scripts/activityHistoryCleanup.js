import '../loadEnv.js';
import mongoose from 'mongoose';

export const personKinds = ['staff', 'partner', 'member', 'api_client'];
export const keptStages = ['record_saved', 'record_not_saved', 'record_batch_result', 'action_response', 'form_validation_failed'];
export const customerSelfServiceModels = ['WeeklyMenu', 'MenuSelectionRecord', 'Customer'];
export const deleteFilter = {
  $nor: [
    { 'actor.kind': { $in: personKinds }, stage: { $in: keptStages } },
    { 'actor.kind': 'anonymous', stage: 'record_saved', 'record.type': { $in: customerSelfServiceModels } },
    { 'actor.kind': 'anonymous', stage: 'action_response', outcome: { $ne: 'accepted' }, 'source.route': { $regex: '^/api/(auth|partner/auth|member/auth|menus/customers)/' } },
  ],
};

const apply = process.argv.includes('--apply');
const batchSize = 5000;

async function main() {
  if (!process.env.MONGODB_URI) throw Error('MONGODB_URI is required.');
  await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false });
  const events = mongoose.connection.db.collection('activity_audit_events');
  const total = await events.estimatedDocumentCount();
  const toDelete = await events.countDocuments(deleteFilter);
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', total, toDelete, toKeep: total - toDelete }));
  if (!apply) return;
  let deleted = 0;
  for (;;) {
    const ids = (await events.find(deleteFilter, { projection: { _id: 1 } }).limit(batchSize).toArray()).map(e => e._id);
    if (!ids.length) break;
    deleted += (await events.deleteMany({ _id: { $in: ids } })).deletedCount;
    console.log(JSON.stringify({ deleted }));
  }
  console.log(JSON.stringify({ done: true, deleted, remaining: await events.countDocuments({}) }));
}

main()
  .catch(error => { console.error('ACTIVITY_CLEANUP_FAILED', error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
