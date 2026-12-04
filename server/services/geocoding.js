import axios from 'axios';
import Customer from '../models/Customer.js';

const GOOGLE_GEOCODING_API_KEY = process.env.GOOGLE_GEOCODING_API_KEY || process.env.GOOGLE_MAPS_API_KEY;

async function geocodeWithGoogle(address) {
  if (!GOOGLE_GEOCODING_API_KEY) return null;
  try {
    const resp = await axios.get('https://maps.googleapis.com/maps/api/geocode/json', {
      params: {
        address,
        key: GOOGLE_GEOCODING_API_KEY,
        region: 'AE'
      },
      timeout: 7000
    });

    if (resp.data?.status === 'OK' && resp.data.results?.length) {
      const loc = resp.data.results[0].geometry?.location;
      if (loc?.lat !== undefined && loc?.lng !== undefined) {
        return { lat: loc.lat, lng: loc.lng, provider: 'google' };
      }
    } else {
      console.warn('Google geocode status:', resp.data?.status, 'for', address);
    }
  } catch (err) {
    console.warn('Google geocode error for address:', address, err.message);
  }
  return null;
}

export function extractCoordsFromGoogleMapsUrl(url) {
  if (!url || typeof url !== 'string') return null;

  try {
    const atMatch = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (atMatch) {
      return {
        lat: parseFloat(atMatch[1]),
        lng: parseFloat(atMatch[2])
      };
    }

    const locMatch = url.match(/loc:(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (locMatch) {
      return {
        lat: parseFloat(locMatch[1]),
        lng: parseFloat(locMatch[2])
      };
    }

    return null;
  } catch (err) {
    console.error('Error extracting coords from Google Maps URL:', err);
    return null;
  }
}

export function parsePinInput(input) {
  if (!input || typeof input !== 'string') return null;
  const text = input.trim();
  const plain = text.match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (plain) return { lat: parseFloat(plain[1]), lng: parseFloat(plain[2]) };
  const fromUrl = extractCoordsFromGoogleMapsUrl(text);
  if (fromUrl) return fromUrl;
  const q = text.match(/[?&](?:q|query|ll)=(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (q) return { lat: parseFloat(q[1]), lng: parseFloat(q[2]) };
  const d = text.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (d) return { lat: parseFloat(d[1]), lng: parseFloat(d[2]) };
  return null;
}

export async function geocodeAddress(address) {
  if (!address || typeof address !== 'string' || address.trim().length === 0) {
    return null;
  }
  return geocodeWithGoogle(address);
}

const DEPOT_LAT = Number(process.env.DELIVERY_DEPOT_LAT);
const DEPOT_LNG = Number(process.env.DELIVERY_DEPOT_LNG);
const MAX_PLAUSIBLE_DISTANCE_KM = 300;

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function isPlausibleCoordinate(lat, lng) {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (Number.isNaN(lat) || Number.isNaN(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (lat === 0 && lng === 0) return false;
  if (Number.isFinite(DEPOT_LAT) && Number.isFinite(DEPOT_LNG)) {
    if (haversineKm(lat, lng, DEPOT_LAT, DEPOT_LNG) > MAX_PLAUSIBLE_DISTANCE_KM) return false;
  }
  return true;
}

export async function resolveDeliveryCoordinates(delivery) {
  if (delivery.gpsLocation && typeof delivery.gpsLocation === 'object') {
    if (isPlausibleCoordinate(delivery.gpsLocation.lat, delivery.gpsLocation.lng)) {
      return {
        lat: delivery.gpsLocation.lat,
        lng: delivery.gpsLocation.lng
      };
    }
  }
  if (delivery.location && typeof delivery.location === 'object') {
    if (isPlausibleCoordinate(delivery.location.lat, delivery.location.lng)) {
      return {
        lat: delivery.location.lat,
        lng: delivery.location.lng
      };
    }
  }
  if (isPlausibleCoordinate(delivery.lat, delivery.lng)) {
    return {
      lat: delivery.lat,
      lng: delivery.lng
    };
  }

  if (delivery.mapsUrl && typeof delivery.mapsUrl === 'string') {
    const extracted = extractCoordsFromGoogleMapsUrl(delivery.mapsUrl);
    if (extracted && isPlausibleCoordinate(extracted.lat, extracted.lng)) {
      console.log(`✅ Extracted coords from Google Maps URL for ${delivery.customerName}:`, extracted);
      return extracted;
    }
  }

  return null;
}

export async function resolveDeliveryCoordinatesCached(delivery) {
  if (isPlausibleCoordinate(delivery.gpsLocation?.lat, delivery.gpsLocation?.lng)) {
    return { lat: delivery.gpsLocation.lat, lng: delivery.gpsLocation.lng };
  }

  const customerId = delivery.customerId;
  const normalizedAddress = String(delivery.address || '').trim();

  if (customerId) {
    const customer = await Customer.findOne({ customerId }).select('gpsLocation').lean();
    const cached = customer?.gpsLocation;
    const addressId = String(delivery.addressId ?? '').trim();
    const cachedAddressId = String(cached?.addressId ?? '').trim();
    if (cached && normalizedAddress && cached.address === normalizedAddress && addressId === cachedAddressId
      && isPlausibleCoordinate(cached.lat, cached.lng)) {
      return { lat: cached.lat, lng: cached.lng };
    }
  }

  return resolveDeliveryCoordinates(delivery);
}
