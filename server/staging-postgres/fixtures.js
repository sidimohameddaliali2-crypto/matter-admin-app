import bcrypt from 'bcryptjs';
import { transaction,assertDatabase,verifySchema } from './database.js';
export const fixtureIds={driver:'111111111111111111111111',other:'222222222222222222222222',admin:'333333333333333333333333',food:'aaaaaaaaaaaaaaaaaaaaaaaa',collection:'bbbbbbbbbbbbbbbbbbbbbbbb',gps:'cccccccccccccccccccccccc'};
export async function seedFixtures(pool,{driverPassword,adminPassword,otherPassword=driverPassword}) {
  for(const pw of [driverPassword,adminPassword,otherPassword]) if(typeof pw!=='string'||pw.length<12||Buffer.byteLength(pw)>72) throw new Error('Use synthetic passwords of 12–72 UTF-8 bytes.');
  await assertDatabase(pool,'matter_staging_app'); await verifySchema(pool);
  const users=[
    [fixtureIds.driver,'driver.staging@matter.com','driver',driverPassword,'Staging Driver'],
    [fixtureIds.other,'other.staging@matter.com','driver',otherPassword,'Other Staging Driver'],
    [fixtureIds.admin,'admin.staging@matter.com','admin',adminPassword,'Staging Admin'],
  ];
  const rows=await Promise.all(users.map(async([id,email,role,pw,name])=>[id,email,role,await bcrypt.hash(pw,12),{firstName:name,lastName:'TEST ONLY',status:'active',isAvailable:true}]));
  return transaction(pool,async db=>{
    for(const row of rows) await db.query('INSERT INTO driver_staging_users(id,email,role,password_hash,profile) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',row);
    const stamp=new Date().toISOString(), observed=new Date(Date.now()-120000).toISOString();
    for(const [id,type,name] of [[fixtureIds.food,'Delivery','STAGING PHOTO AND BAG TEST'],[fixtureIds.collection,'Collection','STAGING COLLECTION REVIEW TEST'],[fixtureIds.gps,'Delivery','STAGING GPS PHOTO TEST']]) {
      const doc={_id:id,type,status:'assigned',scheduledTime:stamp,customerId:'C-STAGING',customerName:'Synthetic customer',address:'SYNTHETIC TEST ADDRESS',notes:name,driver:fixtureIds.driver,proof:{},timeline:[]};
      await db.query('INSERT INTO driver_staging_deliveries(id,driver_id,status,scheduled_at,document) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[id,fixtureIds.driver,'assigned',stamp,doc]);
    }
    const bags=[
      {_id:'dddddddddddddddddddddddd',bagId:'BAG-T61202001',lifecycleState:'packed',location:'warehouse',status:'assigned',quantity:1,isActive:true,custodyVersion:1,verifiedAt:observed,pendingHandover:{driver:fixtureIds.driver,preparedBy:fixtureIds.admin,preparedAt:observed},history:[{eventType:'release',timestamp:observed}]},
      {_id:'eeeeeeeeeeeeeeeeeeeeeeee',bagId:'BAG-T61202002',lifecycleState:'with_customer',location:'customer',status:'in_use',quantity:1,isActive:true,custodyVersion:1,verifiedAt:observed,currentDelivery:fixtureIds.food,assignedTo:{driver:fixtureIds.driver,customer:{customerId:'C-STAGING',customerName:'Synthetic customer'}},history:[{eventType:'deliver',timestamp:observed}]},
      {_id:'ffffffffffffffffffffffff',bagId:'BAG-T61202003',lifecycleState:'with_customer',location:'customer',status:'in_use',quantity:1,isActive:true,custodyVersion:1,verifiedAt:observed,currentDelivery:fixtureIds.gps,assignedTo:{driver:fixtureIds.driver,customer:{customerId:'C-STAGING',customerName:'Synthetic customer'}},history:[{eventType:'deliver',timestamp:observed}]},
    ];
    for(const bag of bags) await db.query('INSERT INTO driver_staging_bags(code,id,version,document) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[bag.bagId,bag._id,bag.custodyVersion,bag]);
    return {users:users.map(u=>u[1]),deliveries:[fixtureIds.food,fixtureIds.collection,fixtureIds.gps],bags:bags.map(b=>b.bagId)};
  });
}
