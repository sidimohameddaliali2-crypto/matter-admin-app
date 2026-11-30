import {requestCameraHandsetFix} from './cameraHandsetFix';

const shutter='2026-01-10T04:00:00.000Z';
const position={timestamp:Date.parse(shutter)+1000,coords:{latitude:24.5,longitude:54.5,accuracy:12}};
const observed = sample => ({getCurrentPosition:success=>success(sample)});

test('uses the acquisition time and uncertainty from a fresh device position at shutter',async()=>{
  const geolocation={getCurrentPosition:jest.fn(success=>success(position))};
  expect(await requestCameraHandsetFix(geolocation,shutter)).toEqual({location:{lat:24.5,lng:54.5},
    handsetFix:{version:1,observedAt:'2026-01-10T04:00:01.000Z',accuracyMetres:12}});
  expect(geolocation.getCurrentPosition.mock.calls[0][2]).toMatchObject({maximumAge:0,enableHighAccuracy:true});
});

test('missing, too old, invalid or denied readings allow completion without an attributed location', async()=>{
  for(const option of [null,observed({...position,timestamp:Date.parse(shutter)-61000}),
    observed({...position,coords:{...position.coords,accuracy:0}}),
    {getCurrentPosition:(_success,denied)=>denied()},
    {getCurrentPosition:()=>{throw Error('unavailable')}}]){
    expect(await requestCameraHandsetFix(option,shutter)).toBeNull();
  }
});

test('a browser that does not finish permission negotiation never blocks completion indefinitely',async()=>{
  jest.useFakeTimers();
  try {
    const reading=requestCameraHandsetFix({getCurrentPosition:()=>{}},shutter);
    jest.advanceTimersByTime(4001);
    expect(await reading).toBeNull();
  } finally {jest.useRealTimers();}
});

test('a coarse position retains its uncertainty for downstream review',async()=>{
 const reading=await requestCameraHandsetFix(observed({...position,coords:{...position.coords,accuracy:95}}),shutter);
 expect(reading.handsetFix.accuracyMetres).toBe(95);
});
