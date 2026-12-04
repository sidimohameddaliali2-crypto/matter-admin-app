import { createHash } from 'node:crypto';
import { assertDatabase, verifySchema, transaction } from './database.js';
import { toBusinessDateKey } from '../utils/businessDate.js';
import { hash } from './store.js';

const fixtureKind = 'driver-daily-staging-v1';
const driverId = '111111111111111111111111';
const scenarios = [
  ['offline-photo', 'Delivery', 'STAGING OFFLINE PHOTO'],
  ['photo-clock', 'Delivery', 'STAGING PHOTO CLOCK'],
  ['collection-review', 'Collection', 'STAGING COLLECTION REVIEW'],
];
const dayKey = now => {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new Error('A valid fixture date is required.');
  return toBusinessDateKey(now);
};
const checkedCampaign = campaign => {
  if(typeof campaign!=='string' || (campaign && !/^[a-z0-9][a-z0-9-]{0,31}$/.test(campaign))) throw new Error('Use a short synthetic campaign name.');
  return campaign;
};
export function parseFixtureCampaign(args) {
  if(!args.length) return '';
  if(args.length!==2 || args[0]!=='--campaign') throw new Error('Use --campaign NAME or no arguments.');
  return checkedCampaign(args[1]);
}
async function verifyFixtureDatabase(pool) {
  await assertDatabase(pool, 'matter_staging_app');
  await verifySchema(pool);
}

export async function prepareDailyFixtures(pool, now = new Date(), campaign = '') {
  checkedCampaign(campaign);
  const day = dayKey(now), stamp = now.toISOString();
  await verifyFixtureDatabase(pool);
  return transaction(pool, async db => {
    const driver = (await db.query('SELECT id,role,active FROM driver_staging_users WHERE email=$1', ['driver.staging@matter.com'])).rows[0];
    if (!driver?.active || driver.role !== 'driver' || driver.id !== driverId) throw new Error('The seeded synthetic driver is missing or inactive.');
    const deliveries = [];
    for (const [scenario, type, label] of scenarios) {
      const id = createHash('sha256').update(`${fixtureKind}|${day}|${driverId}|${scenario}${campaign?'|'+campaign:''}`).digest('hex').slice(0,24);
      const name = `${label} ${day}${campaign?' · '+campaign:''}`;
      const document = { _id:id, type, status:'assigned', scheduledTime:stamp, driver:driverId,
        customerId:'C-STAGING', customerName:name, address:'SYNTHETIC TEST ADDRESS', notes:`${name}. Fictional test stop only.`,
        proof:{}, timeline:[], stagingFixture:{kind:fixtureKind,day,scenario,campaign} };
      const inserted = await db.query('INSERT INTO driver_staging_deliveries(id,driver_id,status,scheduled_at,document) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id',
        [id,driverId,'assigned',stamp,document]);
      const row = (await db.query('SELECT id,driver_id,status,scheduled_at,document FROM driver_staging_deliveries WHERE id=$1',[id])).rows[0];
      const marker = row?.document.stagingFixture;
      if (marker?.kind !== fixtureKind || marker.day !== day || marker.scenario !== scenario || (marker.campaign||'')!==campaign) throw new Error('An unexpected fixture identity already exists; nothing was overwritten.');
      deliveries.push({id:row.id,name:row.document.customerName,status:row.status,driverId:row.driver_id,scheduledAt:row.scheduled_at,created:inserted.rowCount===1});
    }
    return {day,campaign,driver:'driver.staging@matter.com',deliveries};
  });
}

export async function inspectDailyFixtures(pool, now = new Date(), campaign = '') {
  checkedCampaign(campaign);
  const day = dayKey(now);
  await verifyFixtureDatabase(pool);
  const rows = (await pool.query("SELECT * FROM driver_staging_deliveries WHERE document#>>'{stagingFixture,kind}'=$1 AND document#>>'{stagingFixture,day}'=$2 AND coalesce(document#>>'{stagingFixture,campaign}','')=$3 ORDER BY id LIMIT 3", [fixtureKind,day,campaign])).rows;
  const deliveries = [];
  for (const row of rows) {
    const proof = row.document.proof || {}, url = proof.photoUrl || row.document.deliveryPhoto;
    const match = typeof url === 'string' && url.match(/^https?:\/\/(?:staging\.matterapp\.online|127\.0\.0\.1(?::[0-9]+)?)\/uploads\/([a-f0-9-]{36})$/);
    let photo = null;
    if (match) {
      const upload = (await pool.query('SELECT actor_id,delivery_id,sha256,bytes,created_at FROM driver_staging_uploads WHERE id=$1',[match[1]])).rows[0];
      if (upload) photo = {id:match[1],actorId:upload.actor_id,deliveryId:upload.delivery_id,byteSize:upload.bytes.length,
        sha256:createHash('sha256').update(upload.bytes).digest('hex'),storedSha256:upload.sha256,md5:createHash('md5').update(upload.bytes).digest('hex'),storedAt:upload.created_at};
    }
    const actionCount = (await pool.query("SELECT count(*)::int AS n FROM driver_staging_actions WHERE response#>>'{body,data,delivery,_id}'=$1",[row.id])).rows[0].n;
    deliveries.push({id:row.id,name:row.document.customerName,status:row.status,driverId:row.driver_id,proofHash:hash(proof),
      captureTime:proof.photoCapturedAt||null,captureTimeStatus:proof.photoCaptureTimeStatus||(proof.photoCapturedAt?'legacy_unverified':'unavailable'),submissionTime:proof.timestamp||null,receivedAt:proof.receivedAt||null,
      cameraBinding:proof.cameraBinding||null,captureEvidence:proof.photoEvidence||null,location:proof.location||null,handsetFix:proof.handsetFix||null,
      terminalTimelineEntries:(row.document.timeline||[]).filter(e=>['delivered','completed','collected'].includes(e.status)).length,
      actionReceipts:actionCount,photo});
  }
  return {day,campaign,readOnly:true,deliveries};
}
