// Pure domain logic for OpenStreetMap Nominatim (nominatim.openstreetmap.org) API.
import type { FetchText } from './types.js';

export const REPO = 'nominatim-osm-geocoding-mcp';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

export const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org';

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

function validateLatLon(lat: number, lon: number) {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new InputError('latitude must be between -90 and 90.');
  }
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new InputError('longitude must be between -180 and 180.');
  }
}

function mapPlace(r: any) {
  const bb = Array.isArray(r.boundingbox) && r.boundingbox.length === 4 ? r.boundingbox.map(Number) : null;
  return {
    place_id: r.place_id ?? null,
    osm_type: r.osm_type ?? null,
    osm_id: r.osm_id ?? null,
    name: r.name || null,
    display_name: r.display_name ?? null,
    category: r.category ?? r.class ?? null,
    type: r.type ?? null,
    address_type: r.addresstype ?? null,
    latitude: r.lat !== undefined ? Number(r.lat) : null,
    longitude: r.lon !== undefined ? Number(r.lon) : null,
    importance: r.importance ?? null,
    bounding_box: bb
      ? { south: bb[0], north: bb[1], west: bb[2], east: bb[3] }
      : null,
    address: r.address ?? null,
  };
}

export async function geocodePlace(
  fetchText: FetchText,
  args: { query: string; countrycodes?: string; limit?: number }
) {
  const query = args.query?.trim();
  if (!query || query.length < 2) {
    throw new InputError('query must be at least 2 characters (e.g. "Empire State Building", "Tokyo Station").');
  }
  const limit = Math.min(Math.max(Math.trunc(args.limit ?? 5), 1), 20);
  const params = new URLSearchParams({
    q: query,
    format: 'jsonv2',
    addressdetails: '1',
    limit: String(limit),
  });
  if (args.countrycodes?.trim()) {
    const cc = args.countrycodes
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (cc.some((c) => !/^[a-z]{2}$/.test(c))) {
      throw new InputError('countrycodes must be comma-separated 2-letter ISO country codes (e.g. "us,ca").');
    }
    params.set('countrycodes', cc.join(','));
  }

  const url = `${NOMINATIM_BASE}/search?${params.toString()}`;
  const rows: any[] = JSON.parse(await fetchText(url, { cacheTtl: 3600 }));
  const places = Array.isArray(rows) ? rows.map(mapPlace) : [];

  return {
    summary: `Found ${places.length} Nominatim place match(es) for "${query}".`,
    query,
    count: places.length,
    places,
    source_url: url,
  };
}

export async function reverseGeocode(
  fetchText: FetchText,
  args: { latitude: number; longitude: number; zoom?: number }
) {
  validateLatLon(args.latitude, args.longitude);
  const zoom = args.zoom !== undefined ? Math.min(Math.max(Math.trunc(args.zoom), 0), 18) : 18;
  const params = new URLSearchParams({
    lat: String(args.latitude),
    lon: String(args.longitude),
    zoom: String(zoom),
    format: 'jsonv2',
    addressdetails: '1',
  });

  const url = `${NOMINATIM_BASE}/reverse?${params.toString()}`;
  const data = JSON.parse(await fetchText(url, { cacheTtl: 3600 }));
  if (data?.error) {
    return {
      summary: `No reverse geocode match for (${args.latitude}, ${args.longitude}): ${data.error}.`,
      latitude: args.latitude,
      longitude: args.longitude,
      place: null,
      source_url: url,
    };
  }
  const place = mapPlace(data);

  return {
    summary: `Reverse geocoded (${args.latitude}, ${args.longitude}) to "${place.display_name ?? 'Unknown'}".`,
    latitude: args.latitude,
    longitude: args.longitude,
    zoom,
    place,
    source_url: url,
  };
}

export async function lookupOsmObject(
  fetchText: FetchText,
  args: { osm_ids: string }
) {
  const parts = (args.osm_ids ?? '')
    .split(/[\s,]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > 50) {
    throw new InputError('osm_ids must contain 1 to 50 typed OSM IDs prefixed with N, W, or R (e.g. "W34633854,R146656").');
  }
  for (const id of parts) {
    if (!/^[NWR]\d+$/.test(id)) {
      throw new InputError(`Invalid OSM ID "${id}". Expected N, W, or R followed by digits (e.g. "W34633854").`);
    }
  }
  const cleanIds = parts.join(',');
  const params = new URLSearchParams({
    osm_ids: cleanIds,
    format: 'jsonv2',
    addressdetails: '1',
  });
  const url = `${NOMINATIM_BASE}/lookup?${params.toString()}`;
  const rows: any[] = JSON.parse(await fetchText(url, { cacheTtl: 86400 }));
  const objects = Array.isArray(rows) ? rows.map(mapPlace) : [];

  return {
    summary: `Retrieved ${objects.length} OSM object(s) for ${cleanIds}.`,
    osm_ids: cleanIds,
    count: objects.length,
    objects,
    source_url: url,
  };
}

export async function searchStructuredAddress(
  fetchText: FetchText,
  args: {
    street?: string;
    city?: string;
    county?: string;
    state?: string;
    country?: string;
    postalcode?: string;
    limit?: number;
  }
) {
  const params = new URLSearchParams({ format: 'jsonv2', addressdetails: '1' });
  let hasField = false;
  for (const key of ['street', 'city', 'county', 'state', 'country', 'postalcode'] as const) {
    const val = args[key]?.trim();
    if (val) {
      params.set(key, val);
      hasField = true;
    }
  }
  if (!hasField) {
    throw new InputError('Provide at least one structured address field (street, city, county, state, country, or postalcode).');
  }
  const limit = Math.min(Math.max(Math.trunc(args.limit ?? 5), 1), 20);
  params.set('limit', String(limit));

  const url = `${NOMINATIM_BASE}/search?${params.toString()}`;
  const rows: any[] = JSON.parse(await fetchText(url, { cacheTtl: 3600 }));
  const matches = Array.isArray(rows) ? rows.map(mapPlace) : [];

  return {
    summary: `Found ${matches.length} structured address match(es).`,
    count: matches.length,
    matches,
    source_url: url,
  };
}

export async function getPlaceBoundingBox(
  fetchText: FetchText,
  args: { query: string; countrycodes?: string; limit?: number }
) {
  const res = await geocodePlace(fetchText, {
    query: args.query,
    countrycodes: args.countrycodes,
    limit: args.limit ?? 3,
  });
  const boxes = res.places.map((p) => ({
    name: p.name ?? p.display_name,
    display_name: p.display_name,
    osm_type: p.osm_type,
    osm_id: p.osm_id,
    center: { latitude: p.latitude, longitude: p.longitude },
    bounding_box: p.bounding_box,
  }));

  return {
    summary: `Retrieved ${boxes.length} bounding box(es) for "${res.query}".`,
    query: res.query,
    count: boxes.length,
    bounding_boxes: boxes,
    source_url: res.source_url,
  };
}
