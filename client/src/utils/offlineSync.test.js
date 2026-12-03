import api from './api';
import {syncOfflineData, hasPendingSync, syncAttemptTime, retryDeliverySync} from './offlineSync';
import {uploadPhoto} from './fileUpload';
import * as storage from './offlineStorage';
jest.mock('./api',()=>({__esModule:true,default:{post:jest.fn(),patch:jest.fn()}}));
jest.mock('./fileUpload',()=>({uploadPhoto:jest.fn()}));
jest.mock('./offlineStorage',()=>({getPendingPhotos:jest.fn(),getPendingSyncQueue:jest.fn(),markPhotoSynced:jest.fn(),saveQueuedPhotoUpload:jest.fn(),markQueueItemSynced:jest.fn(),cleanupOldPhotos:jest.fn(),cleanupOldQueueItems:jest.fn(),updateQueueItemSyncStatus:jest.fn(),getQueueItemsByStatus:jest.fn()}));
beforeEach(()=>{Object.values(storage).filter(jest.isMockFunction).forEach(fn=>fn.mockReset());api.post.mockReset();api.patch.mockReset();uploadPhoto.mockReset();storage.saveQueuedPhotoUpload.mockImplementation(async (_id,_photoId,url)=>url);storage.getPendingPhotos.mockResolvedValue([]);storage.getPendingSyncQueue.mockResolvedValue([]);storage.getQueueItemsByStatus.mockResolvedValue([]);Object.defineProperty(navigator,'onLine',{configurable:true,value:true});jest.spyOn(console,'log').mockImplementation(()=>{});jest.spyOn(console,'error').mockImplementation(()=>{});});
afterEach(()=>jest.restoreAllMocks());
test('collection completion replays the original attempt and confirms the dedicated result before discarding proof', async () => {
  storage.getPendingSyncQueue.mockResolvedValue([{id:30,kind:'collection_completion',deliveryId:'c1',eventId:'collection-stable',occurredAt:'2026-12-04T02:00:00Z',photoId:31,noBagsAvailable:false}]);
  storage.getPendingPhotos.mockResolvedValue([{id:31,deliveryId:'c1',photoDataUrl:'original-photo'}]);
  uploadPhoto.mockResolvedValue('https://photos.example.com/original.jpg');
  api.post.mockResolvedValue({data:{success:true,data:{delivery:{_id:'c1',status:'collected'}}}});
  await syncOfflineData();
  expect(api.post).toHaveBeenCalledWith('/deliveries/c1/collect',expect.objectContaining({eventId:'collection-stable',occurredAt:'2026-12-04T02:00:00Z',photoUrl:'https://photos.example.com/original.jpg'}));
  expect(api.patch).not.toHaveBeenCalled(); expect(storage.markQueueItemSynced).toHaveBeenCalledWith(30); expect(storage.markPhotoSynced).toHaveBeenCalledWith(31);
});
test('collection reassignment or archive rejection keeps the exact queued photo and attempt', async () => {
  storage.getPendingSyncQueue.mockResolvedValue([{id:32,kind:'collection_completion',deliveryId:'c2',eventId:'stable',photoId:33}]);
  storage.getPendingPhotos.mockResolvedValue([{id:33,deliveryId:'c2',photoDataUrl:'original'}]);
  uploadPhoto.mockResolvedValue('https://photos.example.com/original.jpg'); api.post.mockRejectedValue(new Error('Collection reassigned'));
  await syncOfflineData();
  expect(storage.markQueueItemSynced).not.toHaveBeenCalled(); expect(storage.markPhotoSynced).not.toHaveBeenCalled();
  expect(storage.updateQueueItemSyncStatus).toHaveBeenCalledWith(32,'failed','Collection reassigned');
});
test('no-bag completion never consumes an unrelated photo for the same customer stop', async () => {
  storage.getPendingSyncQueue.mockResolvedValue([{id:34,kind:'collection_completion',deliveryId:'c3',eventId:'stable',noBagsAvailable:true,photoId:null}]);
  storage.getPendingPhotos.mockResolvedValue([{id:35,deliveryId:'c3',photoDataUrl:'unrelated'}]);
  api.post.mockResolvedValue({data:{success:true,data:{delivery:{_id:'c3',status:'completed'}}}});
  await syncOfflineData();
  expect(uploadPhoto).not.toHaveBeenCalled(); expect(storage.markPhotoSynced).not.toHaveBeenCalled();
  expect(storage.markQueueItemSynced).toHaveBeenCalledWith(34);
});
test('offline collection keeps its typed proof and sends no reassignment or warehouse return',async()=>{
  storage.getPendingSyncQueue.mockResolvedValue([{id:1,deliveryId:'d1',status:'completed',bagIds:['BAG-0001'],proof:{type:'bag_collection',scannedBags:['BAG-0001']}}]);
  api.patch.mockResolvedValue({data:{success:true,delivery:{_id:'d1',status:'completed'}}});await syncOfflineData();
  expect(api.patch).toHaveBeenCalledTimes(1);
  expect(api.patch).toHaveBeenCalledWith('/deliveries/d1/status',expect.objectContaining({bagIds:['BAG-0001'],bagId:undefined,operationId:'web-offline:1:',proof:expect.objectContaining({type:'bag_collection'})}));
  expect(storage.markQueueItemSynced).toHaveBeenCalledWith(1);
});
test('failed bag movements are left failed and not marked synced',async()=>{
  storage.getPendingSyncQueue.mockResolvedValue([{id:2,kind:'bag_collection',eventId:'stable',bagIds:['BAG-0001','BAG-0002']}]);
  api.post.mockResolvedValueOnce({data:{success:true}}).mockRejectedValueOnce(new Error('Custody conflict'));
  await syncOfflineData();
  expect(storage.updateQueueItemSyncStatus).toHaveBeenCalledWith(2,'failed','Custody conflict');
  expect(storage.markQueueItemSynced).not.toHaveBeenCalled();
  expect(api.post.mock.calls[0][1].eventId).toBe('stable:BAG-0001');
});
test('proof upload failure cannot mark delivery or photo synchronized',async()=>{
  storage.getPendingSyncQueue.mockResolvedValue([{id:3,deliveryId:'d3',status:'delivered',proof:{}}]);
  storage.getPendingPhotos.mockResolvedValue([{id:9,deliveryId:'d3',photoDataUrl:'photo'}]);
  uploadPhoto.mockRejectedValue(new Error('Upload unavailable'));await syncOfflineData();
  expect(api.patch).not.toHaveBeenCalled();expect(storage.markPhotoSynced).not.toHaveBeenCalled();expect(storage.markQueueItemSynced).not.toHaveBeenCalled();
});
test('offline delivery keeps shutter time when photo uploads hours later',async()=>{
  const capturedAt='2026-10-22T04:05:00.000Z';
  storage.getPendingSyncQueue.mockResolvedValue([{id:4,deliveryId:'d4',status:'delivered',
    proof:{photoCapturedAt:capturedAt,photoSource:'camera',timestamp:'2026-10-22T04:06:00.000Z'}}]);
  storage.getPendingPhotos.mockResolvedValue([{id:10,deliveryId:'d4',photoDataUrl:'offline-photo'}]);
  uploadPhoto.mockResolvedValue('/uploaded-photo.jpg');
  api.patch.mockResolvedValue({data:{success:true,delivery:{_id:'d4',status:'delivered'}}});
  await syncOfflineData();
  expect(api.patch).toHaveBeenCalledWith('/deliveries/d4/status',expect.objectContaining({proof:expect.objectContaining({
    photoCapturedAt:capturedAt,photoSource:'camera',photoUrl:'/uploaded-photo.jpg'
  })}));
  expect(storage.markPhotoSynced).toHaveBeenCalledWith(10);
  expect(storage.markQueueItemSynced).toHaveBeenCalledWith(4);
});
test('a success envelope with an unchanged status never discards the photo or queued update',async()=>{
 storage.getPendingSyncQueue.mockResolvedValue([{id:5,deliveryId:'d5',status:'delivered',proof:{}}]);
 storage.getPendingPhotos.mockResolvedValue([{id:11,deliveryId:'d5',photoDataUrl:'photo'}]);
 uploadPhoto.mockResolvedValue('/photo.jpg');
 api.patch.mockResolvedValue({data:{success:true,delivery:{_id:'d5',status:'assigned'}}});
 await syncOfflineData();
 expect(storage.markQueueItemSynced).not.toHaveBeenCalled();
 expect(storage.markPhotoSynced).not.toHaveBeenCalled();
 expect(storage.updateQueueItemSyncStatus).toHaveBeenCalledWith(5,'failed',expect.stringContaining('not confirmed'));
});
test('interrupted syncing resumes after reopening and retains its photo until server acknowledgement',async()=>{
 const item={id:6,deliveryId:'d6',status:'delivered',lastSyncAttempt:new Date(Date.now()-180000).toISOString(),proof:{}};
 let recovered=false;
 storage.getQueueItemsByStatus.mockImplementation(async status=>status==='syncing'&&!recovered?[item]:[]);
 storage.updateQueueItemSyncStatus.mockImplementation(async(_id,status)=>{if(status==='pending')recovered=true;});
 storage.getPendingSyncQueue.mockImplementation(async()=>recovered?[item]:[]);
 storage.getPendingPhotos.mockResolvedValue([{id:12,deliveryId:'d6',photoDataUrl:'photo'}]);
 uploadPhoto.mockResolvedValue('/photo.jpg');
 api.patch.mockResolvedValue({data:{success:true,delivery:{_id:'d6',status:'delivered'}}});
 expect(await hasPendingSync()).toBe(true);
 await syncOfflineData();
 expect(storage.updateQueueItemSyncStatus).toHaveBeenCalledWith(6,'pending');
 expect(storage.markQueueItemSynced).toHaveBeenCalledWith(6);
 expect(storage.markPhotoSynced).toHaveBeenCalledWith(12);
});
test('photos associated with recently syncing or failed work are never treated as orphaned',async()=>{
 storage.getPendingPhotos.mockResolvedValue([{id:13,deliveryId:'d7',photoDataUrl:'photo'}]);
 storage.getQueueItemsByStatus.mockImplementation(async status=>status==='syncing'?[{id:7,deliveryId:'d7',lastSyncAttempt:new Date().toISOString()}]:[]);
 await syncOfflineData();
 expect(uploadPhoto).not.toHaveBeenCalled();
 expect(storage.markPhotoSynced).not.toHaveBeenCalled();
 expect(syncAttemptTime('2026-10-24T00:00:00Z')).toBe(Date.parse('2026-10-24T00:00:00Z'));
});
test('manual retry uses the queue record id rather than the delivery Mongo id',async()=>{
 storage.getQueueItemsByStatus.mockImplementation(async status=>status==='failed'?[{id:8,deliveryId:'mongo-id'}]:[]);
 await retryDeliverySync('mongo-id');
 expect(storage.updateQueueItemSyncStatus).toHaveBeenCalledWith(8,'pending');
 expect(storage.updateQueueItemSyncStatus).not.toHaveBeenCalledWith('mongo-id','pending');
});

test('new camera submissions for one order upload their own originals and retain their original fix',async()=>{
 const order='same-order';
 const proof=at=>({photoSource:'camera',photoCapturedAt:at,cameraBinding:{orderId:order,actorId:'driver',capturedAt:at},
  handsetFix:{version:1,observedAt:at,accuracyMetres:7},location:{lat:24.5,lng:54.5}});
 const first=proof('2026-01-10T04:00:00.000Z'),second=proof('2026-01-10T04:04:00.000Z');
 storage.getPendingSyncQueue.mockResolvedValue([{id:1,deliveryId:order,photoId:32,status:'delivered',proof:first},
  {id:2,deliveryId:order,photoId:31,status:'delivered',proof:second}]);
 storage.getPendingPhotos.mockResolvedValue([{id:31,deliveryId:order,photoDataUrl:'later'},
  {id:32,deliveryId:order,photoDataUrl:'earlier'}]);
 uploadPhoto.mockImplementation(async photo=>'/'+photo);
 api.patch.mockResolvedValue({data:{success:true,delivery:{_id:order,status:'delivered'}}});
 await syncOfflineData();
 const proofs=api.patch.mock.calls.map(([,payload])=>payload.proof);
 expect(proofs).toEqual([expect.objectContaining({...first,photoUrl:'/earlier'}),
  expect.objectContaining({...second,photoUrl:'/later'})]);
});

test('a queued shutter with a missing original cannot borrow another draft photo',async()=>{
 storage.getPendingSyncQueue.mockResolvedValue([{id:4,deliveryId:'order',photoId:99,status:'delivered',proof:{}}]);
 storage.getPendingPhotos.mockResolvedValue([{id:98,deliveryId:'order',photoDataUrl:'other'}]);
 await syncOfflineData();
 expect(api.patch).not.toHaveBeenCalled();
 expect(storage.markQueueItemSynced).not.toHaveBeenCalled();
});

test('a lost status response replays the saved provider URL after reopening', async () => {
  const item = {id:41,deliveryId:'offline-order',photoId:51,status:'delivered',proof:{photoSource:'upload'}};
  const photo = {id:51,deliveryId:item.deliveryId,photoDataUrl:'original'};
  storage.getPendingSyncQueue.mockImplementation(async () => [{ ...item }]);
  storage.getPendingPhotos.mockResolvedValue([photo]);
  storage.saveQueuedPhotoUpload.mockImplementation(async (_id, _photoId, url) => {
    item.uploadedPhotoUrl = url;
    return url;
  });
  uploadPhoto.mockResolvedValue('/first-upload.jpg');
  api.patch.mockRejectedValueOnce(new Error('Response lost')).mockResolvedValueOnce({
    data:{success:true,delivery:{_id:item.deliveryId,status:'delivered'}}
  });
  expect((await syncOfflineData()).failed).toBe(1);
  expect(storage.markPhotoSynced).not.toHaveBeenCalled();
  await syncOfflineData();
  expect(uploadPhoto).toHaveBeenCalledTimes(1);
  expect(api.patch.mock.calls[1][1]).toEqual(api.patch.mock.calls[0][1]);
  expect(storage.markPhotoSynced).toHaveBeenCalledWith(photo.id);
});

test('legacy update cannot consume the original reserved by a failed delivery submission', async () => {
  const order = 'same-order';
  storage.getPendingPhotos.mockResolvedValue([{id:60,deliveryId:order,photoDataUrl:'reserved'},
    {id:61,deliveryId:order,photoDataUrl:'legacy'}]);
  storage.getQueueItemsByStatus.mockImplementation(async status => status === 'failed'
    ? [{id:1,deliveryId:order,photoId:60,status:'delivered'}] : []);
  storage.getPendingSyncQueue.mockResolvedValue([{id:2,deliveryId:order,status:'delivered',proof:{}}]);
  api.patch.mockResolvedValue({data:{success:true,delivery:{_id:order,status:'delivered'}}});
  uploadPhoto.mockResolvedValue('/legacy.jpg');
  await syncOfflineData();
  expect(uploadPhoto.mock.calls).toEqual([['legacy']]);
  expect(storage.markPhotoSynced.mock.calls).toEqual([[61]]);
});

test('unlinked legacy updates sharing distinguishable photos retain both originals for reconciliation', async () => {
  const order = 'ambiguous-order';
  storage.getPendingPhotos.mockResolvedValue([{id:70,deliveryId:order,photoDataUrl:'first'},
    {id:71,deliveryId:order,photoDataUrl:'second'}]);
  storage.getPendingSyncQueue.mockResolvedValue([7,8].map(id=>({id,deliveryId:order,status:'delivered',proof:{}})));
  expect((await syncOfflineData()).failed).toBe(2);
  expect(uploadPhoto).not.toHaveBeenCalled();
  expect(api.patch).not.toHaveBeenCalled();
  expect(storage.markPhotoSynced).not.toHaveBeenCalled();
});

test('legacy photo-only completion with a missing original waits for evidence', async () => {
  storage.getPendingSyncQueue.mockResolvedValue([{id:72,deliveryId:'missing-original',status:'delivered',
    proof:{type:'photo_only',photoSource:'camera',photoUrl:'',images:[]}}]);
  expect((await syncOfflineData()).failed).toBe(1);
  expect(api.patch).not.toHaveBeenCalled();
  expect(storage.updateQueueItemSyncStatus).toHaveBeenCalledWith(72,'failed',expect.stringContaining('unavailable'));
});
