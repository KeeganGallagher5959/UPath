// Server only. HeiGIT / openrouteservice helpers.
// Needs ORS_API_KEY in .env.local.

const GEOCODE_URL = "https://api.heigit.org/pelias/v1/search";

// UMass Amherst center. Biases results so "ILC" finds the campus ILC.
const CAMPUS = { lat: 42.3909, lon: -72.5255 };
const CAMPUS_RADIUS_KM = 3;

function apiKey() {
  const key = process.env.ORS_API_KEY;
  if (!key) throw new Error("ORS_API_KEY is not set");
  return key;
}

export type Geocoded = { lat: number; long: number; address: string };

/** Place name → coordinates, searched within 3 km of campus. */
export async function geocode(text: string): Promise<Geocoded | null> {
  const url = new URL(GEOCODE_URL);
  url.searchParams.set("text", text);
  url.searchParams.set("size", "1");
  url.searchParams.set("focus.point.lat", String(CAMPUS.lat));
  url.searchParams.set("focus.point.lon", String(CAMPUS.lon));
  url.searchParams.set("boundary.circle.lat", String(CAMPUS.lat));
  url.searchParams.set("boundary.circle.lon", String(CAMPUS.lon));
  url.searchParams.set("boundary.circle.radius", String(CAMPUS_RADIUS_KM));

  const res = await fetch(url, { headers: { Authorization: apiKey() } });
  if (!res.ok) throw new Error(`Geocode failed: ${res.status}`);

  const feature = (await res.json()).features?.[0];
  if (!feature) return null;

  const [long, lat] = feature.geometry.coordinates; // GeoJSON is [lng, lat]
  return { lat, long, address: feature.properties.label };
}

/**
 * geocode() with retries: "Isenberg School of Management" → "Isenberg School of"
 * → "Isenberg School" → "Isenberg". Campus buildings in OSM often have short names.
 */
export async function geocodeFuzzy(text: string): Promise<Geocoded | null> {
  const words = text.trim().split(/\s+/);
  for (let n = words.length; n >= 1; n--) {
    const hit = await geocode(words.slice(0, n).join(" "));
    if (hit) return hit;
  }
  return null;
}

const DIRECTIONS_URL = "https://api.heigit.org/openrouteservice/v2/directions";

// DB `mode` values → ORS profiles. ORS has no bus routing; fall back to walking.
const PROFILE: Record<string, string> = {
  foot: "foot-walking",
  bike: "cycling-regular",
  car: "driving-car",
};

export type Route = {
  duration_s: number;
  distance_m: number;
  /** [lng, lat] pairs — drop straight into a GeoJSON LineString for the map. */
  coordinates: [number, number][];
  /** One entry per stop-to-stop leg, in order. */
  legs: { duration_s: number; distance_m: number }[];
};

/**
 * Route through all `points`, in order, in one ORS request.
 * Returns total time and distance, each leg's time and distance, and the line to draw.
 * With `accessible`, walking routes use ORS's wheelchair profile.
 */
export async function route(
  points: { lat: number; long: number }[],
  mode: string,
  accessible = false
): Promise<Route> {
  const isWalking = mode === "foot";
  const profile = accessible && isWalking ? "wheelchair" : (PROFILE[mode] ?? PROFILE.foot);
  const profiles = accessible && isWalking
    ? ["wheelchair", "foot-walking"]
    : [profile];
  let lastError = "Directions failed";

  for (const candidate of profiles) {
    const res = await fetch(`${DIRECTIONS_URL}/${candidate}/geojson`, {
      method: "POST",
      headers: { Authorization: apiKey(), "Content-Type": "application/json" },
      body: JSON.stringify({ coordinates: points.map((p) => [p.long, p.lat]) }),
    });
    if (!res.ok) {
      lastError = `Directions failed for ${candidate}: ${res.status}`;
      continue;
    }

    const feature = (await res.json()).features?.[0];
    if (!feature) {
      lastError = `No route returned for ${candidate}`;
      continue;
    }

    const segments: { duration?: number; distance?: number }[] = feature.properties.segments ?? [];
    return {
      duration_s: feature.properties.summary.duration ?? 0,
      distance_m: feature.properties.summary.distance ?? 0,
      coordinates: feature.geometry.coordinates,
      legs: segments.map((s) => ({ duration_s: s.duration ?? 0, distance_m: s.distance ?? 0 })),
    };
  }

  throw new Error(lastError);
}
