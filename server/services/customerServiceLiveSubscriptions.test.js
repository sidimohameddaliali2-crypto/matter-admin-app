import test from 'node:test';
import assert from 'node:assert/strict';
import {createSupportSubscriptionSource} from './customerServiceLiveSubscriptions.js';

const plan = (owner, id, status='active') => ({customer_id:owner,subscription_id:id,plan:{name:'Custom'},subscription_status:status,
  starting_date:'2026-12-03',cycle_end_date:'2026-12-31'});
const response = (data,page=1,total=data.length) => ({data,meta:{page,page_size:100,total_records:total,
  total_pages:Math.ceil(total/100),next_page:page<Math.ceil(total/100)?page+1:null}});

test('account refresh reads all plans by the exact roster user ID and never reuses an index',async()=>{
  let calls=0;
  const source=createSupportSubscriptionSource({list:async({customerId})=>{
    assert.equal(customerId,'0007'); calls++;
    return response([plan('0007',33,calls===1?'paused':'active'),plan('0007',34,'expired')]);
  }});
  const first=await source.account('0007'),second=await source.account('0007');
  assert.equal(first.subscriptionSource.state,'available');
  assert.equal(first.subscriptions[0].status,'paused');
  assert.deepEqual(second.subscriptions.map(s=>s.subscriptionId),['33','34']);
  assert.equal(second.subscriptions[0].status,'active');
  assert.equal(second.subscriptions[0].planName,'Custom');
  assert.equal((await source.account(null)).subscriptionSource.state,'unverified');
  assert.equal(calls,2);
});

test('owner mismatch, duplicate, upstream error and truncated page never mean zero subscriptions',async()=>{
  for(const result of [response([plan('7',1)]),response([plan('0007',1),plan('0007',1)]),response([],1,3),null]){
    const source=createSupportSubscriptionSource({list:async()=>result});
    assert.deepEqual(await source.account('0007'),{subscriptions:[],subscriptionSource:{state:'unavailable',observedAt:null}});
  }
  const empty=createSupportSubscriptionSource({list:async()=>response([])});
  assert.equal((await empty.account('0007')).subscriptionSource.state,'available');
});

test('directory index reconciles all pages, coalesces reads and expires independently of roster publication',async()=>{
  let now=1000,calls=0, fail=false;
  const rows=Array.from({length:101},(_,i)=>plan(String(i+1),i+40));
  const source=createSupportSubscriptionSource({clock:()=>now,list:async({page,customerId})=>{
    assert.equal(customerId,undefined); calls++; if(fail) throw Error();
    return response(rows.slice((page-1)*100,page*100),page,rows.length);
  }});
  const [first,second]=await Promise.all([source.index(),source.index()]);
  assert.equal(first,second);assert.equal(first.byUser.size,101);assert.equal(calls,2);
  assert.equal(await source.index(),first);
  now+=30000; fail=true;
  assert.equal((await source.index()).source.state,'unavailable');
  fail=false;
  assert.equal((await source.index()).byUser.size,101);
});
