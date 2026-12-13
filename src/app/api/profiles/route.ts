import { NextResponse } from 'next/server';
import { createClient } from "@/lib/supabase/server";

const PROFILE_COLUMNS = 'id, username, theme, mode, access';

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in' }, { status: 401 });

  const { data, error } = await supabase
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', user.id)
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ profile: { ...data, email: user.email } });
}

export async function PUT(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Send profile changes as a JSON object' }, { status: 400 });
  }
  const { theme, mode, access } = body as { theme?: unknown; mode?: unknown; access?: unknown };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not logged in' }, { status: 401 });
  if (theme !== undefined && theme !== 'light' && theme !== 'dark' && theme !== 'system') {
    return NextResponse.json({ error: 'Invalid theme' }, { status: 400 });
  }
  if (mode !== undefined && mode !== 'foot' && mode !== 'bike' && mode !== 'car' && mode !== 'bus') {
    return NextResponse.json({ error: 'Invalid transport mode' }, { status: 400 });
  }
  if (access !== undefined && typeof access !== 'boolean') {
    return NextResponse.json({ error: 'Invalid accessibility setting' }, { status: 400 });
  }

  const updates: Record<string, unknown> = {};
  if (theme !== undefined) updates.theme = theme;
  if (mode !== undefined) updates.mode = mode;
  if (access !== undefined) updates.access = access;
  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No profile changes supplied' }, { status: 400 });
  }

  const { data, error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', user.id)
    .select(PROFILE_COLUMNS)
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ profile: { ...data, email: user.email } });
}