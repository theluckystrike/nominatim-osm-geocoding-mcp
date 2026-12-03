import { describe, expect, it } from 'vitest';
import {
  geocodePlace,
  getPlaceBoundingBox,
  InputError,
  lookupOsmObject,
  reverseGeocode,
  searchStructuredAddress,
} from '../src/core.js';
import { normalizeProtocolVersion } from '../src/worker.js';
import { TOOL_INFO } from '../src/tools.js';
import type { FetchText } from '../src/types.js';

const PLACE_OBJ = {
  place_id: 359102139,
  osm_type: 'way',
  osm_id: 34633854,
  name: 'Empire State Building',
  display_name: 'Empire State Building, 350, 5th Avenue, Manhattan, New York, 10118, United States',
  category: 'office',
  type: 'yes',
  addresstype: 'office',
  lat: '40.7484421',
  lon: '-73.9856589',
  importance: 0.5803,
  boundingbox: ['40.7479226', '40.7489422', '-73.9864855', '-73.9848259'],
  address: { city: 'New York', state: 'New York', postcode: '10118', country_code: 'us' },
};

const mockFetch: FetchText = async (url) => {
  if (url.includes('/reverse?')) return JSON.stringify(PLACE_OBJ);
  if (url.includes('/lookup?')) return JSON.stringify([PLACE_OBJ]);
  if (url.includes('/search?')) return JSON.stringify([PLACE_OBJ]);
  throw new Error(`Unexpected URL: ${url}`);
};

describe('nominatim-osm-geocoding-mcp', () => {
  it('registers all 5 expected tools', () => {
    expect(TOOL_INFO.map((t) => t.name)).toEqual([
      'geocode_place',
      'reverse_geocode',
      'lookup_osm_object',
      'search_structured_address',
      'get_place_bounding_box',
    ]);
  });

  it('geocodePlace returns parsed coordinates and bounding box', async () => {
    const res = await geocodePlace(mockFetch, { query: 'Empire State Building', countrycodes: 'US' });
    expect(res.count).toBe(1);
    expect(res.places[0].latitude).toBeCloseTo(40.7484421);
    expect(res.places[0].bounding_box?.south).toBeCloseTo(40.7479226);
    expect(res.source_url).toContain('countrycodes=us');
  });

  it('geocodePlace rejects invalid countrycodes', async () => {
    await expect(geocodePlace(mockFetch, { query: 'NYC', countrycodes: 'USA' })).rejects.toThrow(InputError);
  });

  it('reverseGeocode resolves coordinates to display name', async () => {
    const res = await reverseGeocode(mockFetch, { latitude: 40.7484, longitude: -73.9857, zoom: 18 });
    expect(res.place?.name).toBe('Empire State Building');
    expect(res.source_url).toContain('zoom=18');
  });

  it('reverseGeocode rejects out-of-range coordinates', async () => {
    await expect(reverseGeocode(mockFetch, { latitude: 100, longitude: 0 })).rejects.toThrow(InputError);
  });

  it('lookupOsmObject normalizes typed OSM IDs', async () => {
    const res = await lookupOsmObject(mockFetch, { osm_ids: 'w34633854' });
    expect(res.osm_ids).toBe('W34633854');
    expect(res.count).toBe(1);
    expect(res.objects[0].osm_id).toBe(34633854);
  });

  it('lookupOsmObject rejects untyped OSM ID', async () => {
    await expect(lookupOsmObject(mockFetch, { osm_ids: '34633854' })).rejects.toThrow(InputError);
  });

  it('searchStructuredAddress matches structured fields', async () => {
    const res = await searchStructuredAddress(mockFetch, { street: '350 5th Ave', city: 'New York', postalcode: '10118' });
    expect(res.count).toBe(1);
    expect(res.source_url).toContain('postalcode=10118');
  });

  it('searchStructuredAddress requires at least one address field', async () => {
    await expect(searchStructuredAddress(mockFetch, {})).rejects.toThrow(InputError);
  });

  it('getPlaceBoundingBox returns bounding box and center', async () => {
    const res = await getPlaceBoundingBox(mockFetch, { query: 'Empire State Building' });
    expect(res.count).toBe(1);
    expect(res.bounding_boxes[0].center.latitude).toBeCloseTo(40.7484421);
    expect(res.bounding_boxes[0].bounding_box?.east).toBeCloseTo(-73.9848259);
  });

  it('normalizeProtocolVersion clamps 2026-07-28 to SDK version', () => {
    const req = new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    const norm = normalizeProtocolVersion(req);
    expect(norm.headers.get('mcp-protocol-version')).not.toBe('2026-07-28');
  });
});
