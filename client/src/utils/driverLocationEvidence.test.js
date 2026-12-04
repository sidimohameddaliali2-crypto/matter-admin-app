import {normalizeDriverPosition} from './driverLocationEvidence';

const timestamp=Date.parse('2026-12-01T05:01:00Z');
const point={timestamp,coords:{latitude:25.2,longitude:55.3,accuracy:12,heading:80,speed:6}};
test('native fix time survives throttle storage and repeated normalization',()=>{
  const once=normalizeDriverPosition(point);
  expect(once.timestamp).toBe('2026-12-01T05:01:00.000Z');
  expect(normalizeDriverPosition(once)).toEqual(once);
  expect(point.timestamp).toBe(timestamp);
});
test('an old cached position retains its observed time instead of the send time',()=>{
  jest.spyOn(Date,'now').mockReturnValue(timestamp+24*60*60*1000);
  try{expect(normalizeDriverPosition(point).timestamp).toBe('2026-12-01T05:01:00.000Z');}finally{jest.restoreAllMocks();}
});
test.each([undefined,null,'','invalid','2026-12-01 05:01:00',NaN,Infinity,0])('a missing or invalid observation clock is not invented: %s',time=>{
  expect(normalizeDriverPosition({...point,timestamp:time})).toBeNull();
});
test('explicit offsets normalize to the same observed instant',()=>{
  expect(normalizeDriverPosition({...point,timestamp:'2026-12-01T09:01:00+04:00'}).timestamp).toBe('2026-12-01T05:01:00.000Z');
});
test.each([{latitude:NaN},{latitude:91},{longitude:181},{longitude:null}])('invalid coordinates cannot be dispatched: %j',patch=>{
  expect(normalizeDriverPosition({...point,coords:{...point.coords,...patch}})).toBeNull();
});
