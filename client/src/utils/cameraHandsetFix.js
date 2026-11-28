// Start a one-shot reading at the shutter. A denied or slow location request
// must still allow the original delivery proof to be submitted.
export function requestCameraHandsetFix(geolocation, capturedAt) {
  if (!geolocation?.getCurrentPosition) return Promise.resolve(null);
  const shutter = Date.parse(capturedAt);
  return new Promise(resolve => {
    const finish = value => { clearTimeout(timer); resolve(value); };
    const timer = setTimeout(() => finish(null), 4000);
    try {
      geolocation.getCurrentPosition(({ coords, timestamp }) => {
        const {latitude:lat, longitude:lng, accuracy:accuracyMetres} = coords || {};
        if (!Number.isFinite(lat) || Math.abs(lat)>90 || !Number.isFinite(lng) || Math.abs(lng)>180 || (lat===0 && lng===0)
            || !Number.isFinite(accuracyMetres) || accuracyMetres<=0
            || !Number.isFinite(timestamp) || !Number.isFinite(shutter) || Math.abs(timestamp-shutter)>60000) return finish(null);
        finish({location:{lat,lng},handsetFix:{version:1,observedAt:new Date(timestamp).toISOString(),accuracyMetres}});
      }, () => finish(null), {enableHighAccuracy:true,maximumAge:0,timeout:3500});
    } catch { finish(null); }
  });
}
