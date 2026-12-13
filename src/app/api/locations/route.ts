import { NextResponse } from 'next/server';
import { createClient } from "@/lib/supabase/server";
import { geocodeFuzzy } from "@/lib/ors";

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in' }, { status: 401 });

  const { data, error } = await supabase
    .from('locations')
    .select('*')
    .eq('uid', user.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ locations: data });
}

/**
 * POST { name: string }
 * Geocodes the name and saves it as one of the user's locations.
 * If the user already has a location with that name, returns it instead.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const name = typeof body?.name === 'string' ? body.name : '';
  if (!name?.trim()) return NextResponse.json({ error: 'name required' }, { status: 400 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in' }, { status: 401 });

  // Already saved? Skip the API call.
  const { data: existing } = await supabase
    .from('locations')
    .select('*')
    .eq('uid', user.id)
    .eq('name', name.trim())
    .maybeSingle();
  if (existing) return NextResponse.json({ location: existing });

  const geo = await geocodeFuzzy(name.trim());
  if (!geo) return NextResponse.json({ error: `Could not find "${name}"` }, { status: 404 });

  const { data, error } = await supabase
    .from('locations')
    .insert({ uid: user.id, name: name.trim(), address: geo.address, lat: geo.lat, long: geo.long })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ location: data }, { status: 201 });
}

export async function PUT(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Send location changes as a JSON object' }, { status: 400 });
  }
  const { id, ...updates } = body as { id?: unknown; [key: string]: unknown };
  if (typeof id !== 'string' || !id) {
    return NextResponse.json({ error: 'id required' }, { status: 400 });
  }
  if (!['name', 'address', 'lat', 'long'].some((key) => Object.prototype.hasOwnProperty.call(updates, key))) {
    return NextResponse.json({ error: 'No supported location changes supplied' }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in' }, { status: 401 });

  const allowed: Record<string, unknown> = {};
  for (const key of ['name', 'address', 'lat', 'long']) {
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      const value = updates[key];
      if (key === 'name' || key === 'address') {
        if (typeof value !== 'string') {
          return NextResponse.json({ error: `Invalid ${key}` }, { status: 400 });
        }
        if (key === 'name' && !value.trim()) {
          return NextResponse.json({ error: 'Location name required' }, { status: 400 });
        }
      }
      if ((key === 'lat' || key === 'long') && (
        typeof value !== 'number' || !Number.isFinite(value)
      )) {
        return NextResponse.json({ error: `Invalid ${key}` }, { status: 400 });
      }
      allowed[key] = value;
    }
  }

  const { data, error } = await supabase
    .from('locations')
    .update(allowed)
    .eq('id', id)
    .eq('uid', user.id)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ location: data });
}
