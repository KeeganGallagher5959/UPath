import { NextResponse } from 'next/server';
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { route } from "@/lib/ors";
import { inCampus } from "@/lib/routing";

/**
 * GET /api/routes?from=<location id>&to=<location id>&mode=foot|bike|car
 * Returns duration, distance, and the line to draw between two of the user's
 * locations. Duration/distance are cached in route_cache.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  const mode = searchParams.get('mode') ?? 'foot';
  if (!from || !to) return NextResponse.json({ error: 'from and to required' }, { status: 400 });
  if (mode !== 'foot' && mode !== 'bike' && mode !== 'car' && mode !== 'bus') {
    return NextResponse.json({ error: 'Invalid transport mode' }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  // The profile's access toggle makes walking routes step-free.
  const { data: profile } = await supabase
    .from('profiles')
    .select('access')
    .eq('id', user.id)
    .maybeSingle();

  // RLS only returns the user's own locations, so this doubles as an ownership check.
  const { data: locs, error: locError } = await supabase
    .from('locations')
    .select('id, lat, long')
    .in('id', [from, to]);
  if (locError) return NextResponse.json({ error: locError.message }, { status: 400 });

  const origin = locs?.find((l) => l.id === from);
  const dest = locs?.find((l) => l.id === to);
  if (!origin || !dest) return NextResponse.json({ error: 'Location not found' }, { status: 404 });

  const { data: cached } = await supabase
    .from('route_cache')
    .select('*')
    .eq('origin_loc_id', from)
    .eq('dest_loc_id', to)
    .eq('mode', mode)
    .maybeSingle();

  // The line isn't cached, so always ask ORS; the cache just skips the DB write.
  let result;
  try {
    result = await route([origin, dest], mode, profile?.access === true);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }

  if (!cached) {
    // Users can't write route_cache (RLS), so use the service role.
    await createAdminClient().from('route_cache').insert({
      origin_loc_id: from,
      dest_loc_id: to,
      mode,
      duration_s: result.duration_s,
      distance_m: result.distance_m,
    });
  }

  return NextResponse.json({ route: { from, to, mode, ...result } });
}

/**
 * POST { stops: { lat, lng }[], mode }
 * One route through all the stops, in order. Takes raw coordinates (not saved
 * location ids) so the map can start the route at the user's live position
 * without saving GPS points to the database.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const body = await request.json().catch(() => null);
  const stops: unknown = body?.stops;
  const mode = typeof body?.mode === 'string' ? body.mode : 'foot';

  if (!Array.isArray(stops) || stops.length < 2 || stops.length > 20) {
    return NextResponse.json({ error: 'Need 2-20 stops' }, { status: 400 });
  }
  if (mode !== 'foot' && mode !== 'bike' && mode !== 'car' && mode !== 'bus') {
    return NextResponse.json({ error: 'Invalid transport mode' }, { status: 400 });
  }
  // Campus only, so the shared ORS key can't be used to route anywhere in the world.
  const valid = stops.every(
    (s) => Number.isFinite(s?.lat) && Number.isFinite(s?.lng) && inCampus(s)
  );
  if (!valid) return NextResponse.json({ error: 'Stops must be on campus' }, { status: 400 });

  const { data: profile } = await supabase
    .from('profiles')
    .select('access')
    .eq('id', user.id)
    .maybeSingle();

  try {
    const result = await route(
      stops.map((s: { lat: number; lng: number }) => ({ lat: s.lat, long: s.lng })),
      mode,
      profile?.access === true
    );
    return NextResponse.json({ route: result });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}