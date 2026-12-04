// Keep the browser's original fix time through throttling and repeated
// normalization. A send time cannot establish when GPS was observed.
export function normalizeDriverPosition(position) {
  if (!position) return null;
  const coords=position.coords||position;
  const latitude=coords.latitude??position.lat,longitude=coords.longitude??position.lng;
  if (!Number.isFinite(latitude)||Math.abs(latitude)>90||!Number.isFinite(longitude)||Math.abs(longitude)>180) return null;
  const rawTime=position.timestamp;
  if (typeof rawTime!=='number'&&typeof rawTime!=='string') return null;
  if (typeof rawTime==='string'&&!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(rawTime)) return null;
  const time=new Date(rawTime);
  if (!Number.isFinite(+time)||+time<=0) return null;
  return {
    lat:latitude,lng:longitude,accuracy:coords.accuracy,timestamp:time.toISOString(),
    coords:{latitude,longitude,accuracy:coords.accuracy,heading:coords.heading,speed:coords.speed,altitude:coords.altitude},
  };
}
