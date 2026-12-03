// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  geocodePlace,
  getPlaceBoundingBox,
  InputError,
  lookupOsmObject,
  REPO,
  reverseGeocode,
  searchStructuredAddress,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'nominatim-osm-geocoding',
  metaDescription:
    'Live OpenStreetMap Nominatim global geocoding, reverse geocoding, OSM object lookups, structured address search, and geographic bounding boxes over MCP.',
  intro:
    'Live OpenStreetMap Nominatim global forward geocoding, coordinate reverse geocoding, OSM object lookups, structured address search, and geographic bounding boxes.',
};

export const TOOL_INFO = [
  {
    name: 'geocode_place',
    blurb: 'Forward geocode any global place name, landmark, city, or street address to coordinates and OSM metadata.',
  },
  {
    name: 'reverse_geocode',
    blurb: 'Resolve global latitude and longitude coordinates to street address, city, postal code, and country.',
  },
  {
    name: 'lookup_osm_object',
    blurb: 'Look up OpenStreetMap objects by typed IDs (N, W, or R prefix such as W34633854).',
  },
  {
    name: 'search_structured_address',
    blurb: 'Geocode structured street, city, county, state, postal code, and country fields worldwide.',
  },
  {
    name: 'get_place_bounding_box',
    blurb: 'Retrieve geographic bounding boxes (south, north, west, east) and center points for cities or regions.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream Nominatim OSM API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'geocode_place',
    {
      title: 'Forward geocode a global place or address',
      description:
        'Search OpenStreetMap Nominatim for any worldwide address, city, landmark, or POI, returning coordinates, address breakdown, and OSM metadata.',
      inputSchema: {
        query: z.string().min(2).describe('Free-text place or address query (e.g. "Empire State Building", "10 Downing Street, London").'),
        countrycodes: z.string().optional().describe('Optional comma-separated 2-letter ISO country codes (e.g. "us,gb").'),
        limit: z.number().int().min(1).max(20).optional().describe('Maximum results to return (default 5).'),
      },
      annotations: { title: 'Forward geocode a global place or address', ...RO },
    },
    wrap((a: any) => geocodePlace(fetchText, a))
  );

  server.registerTool(
    'reverse_geocode',
    {
      title: 'Reverse geocode global coordinates',
      description:
        'Convert any global latitude and longitude into a human-readable street address, neighborhood, city, postal code, and country via OpenStreetMap Nominatim.',
      inputSchema: {
        latitude: z.number().min(-90).max(90).describe('Latitude in decimal degrees (e.g. 40.7484).'),
        longitude: z.number().min(-180).max(180).describe('Longitude in decimal degrees (e.g. -73.9857).'),
        zoom: z.number().int().min(0).max(18).optional().describe('Address detail zoom level (0=country to 18=building, default 18).'),
      },
      annotations: { title: 'Reverse geocode global coordinates', ...RO },
    },
    wrap((a: any) => reverseGeocode(fetchText, a))
  );

  server.registerTool(
    'lookup_osm_object',
    {
      title: 'Look up OpenStreetMap objects by OSM ID',
      description:
        'Fetch coordinates, address details, and bounding boxes for one or more OpenStreetMap nodes (N), ways (W), or relations (R).',
      inputSchema: {
        osm_ids: z.string().min(2).describe('Comma-separated typed OSM IDs (e.g. "W34633854" or "R146656,W34633854").'),
      },
      annotations: { title: 'Look up OpenStreetMap objects by OSM ID', ...RO },
    },
    wrap((a: any) => lookupOsmObject(fetchText, a))
  );

  server.registerTool(
    'search_structured_address',
    {
      title: 'Geocode a structured global address',
      description:
        'Search OpenStreetMap Nominatim using separate street, city, county, state, country, and postalcode parameters.',
      inputSchema: {
        street: z.string().optional().describe('House number and street name (e.g. "350 5th Ave").'),
        city: z.string().optional().describe('City or town name (e.g. "New York").'),
        county: z.string().optional().describe('County or district name.'),
        state: z.string().optional().describe('State, province, or region.'),
        country: z.string().optional().describe('Country name (e.g. "United States", "Germany").'),
        postalcode: z.string().optional().describe('Postal or ZIP code (e.g. "10118").'),
        limit: z.number().int().min(1).max(20).optional().describe('Maximum matches to return (default 5).'),
      },
      annotations: { title: 'Geocode a structured global address', ...RO },
    },
    wrap((a: any) => searchStructuredAddress(fetchText, a))
  );

  server.registerTool(
    'get_place_bounding_box',
    {
      title: 'Get geographic bounding box for a place',
      description:
        'Retrieve south, north, west, and east bounding box coordinates and center points for any global city, state, country, or landmark.',
      inputSchema: {
        query: z.string().min(2).describe('Place, city, or region name (e.g. "Manhattan, New York", "Greater London").'),
        countrycodes: z.string().optional().describe('Optional comma-separated 2-letter ISO country codes.'),
        limit: z.number().int().min(1).max(10).optional().describe('Maximum bounding boxes to return (default 3).'),
      },
      annotations: { title: 'Get geographic bounding box for a place', ...RO },
    },
    wrap((a: any) => getPlaceBoundingBox(fetchText, a))
  );

  return server;
}
