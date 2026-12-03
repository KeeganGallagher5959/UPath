import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { setCalendarName } from '@/lib/ics/editics';

export async function PATCH(request: Request, { params }: { params: Promise<{ scheduleId: string }> }) {
  const { scheduleId } = await params;
  const client = await createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const body = await request.json().catch(() => null);
  const name = typeof body?.name === 'string' ? body.name.replace(/[\r\n]+/g, ' ').trim() : '';
  if (!name || name.length > 100) {
    return NextResponse.json({ error: 'name required (max 100 chars)' }, { status: 400 });
  }

  const { data: row } = await client.from('schedules').select('ics').eq('id', scheduleId).maybeSingle();
  if (!row) return NextResponse.json({ error: 'Schedule not found' }, { status: 404 });

  const update: { name: string; ics?: string } = { name };
  if (typeof row.ics === 'string') update.ics = setCalendarName(row.ics, name);

  const { data, error } = await client
    .from('schedules').update(update).eq('id', scheduleId)
    .select('id, name').maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not rename' }, { status: 400 });
  if (!data) return NextResponse.json({ error: 'Schedule not found' }, { status: 404 });
  return NextResponse.json({ schedule: data });
}

export async function DELETE(
  _: Request,
  { params }: { params: Promise<{ scheduleId: string }> }
) {
  const { scheduleId } = await params;
  const client = await createClient();
  const {
    data: { user },
  } = await client.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "You must be signed in." }, { status: 401 });
  }

  const { data, error } = await client
    .from("schedules")
    .delete()
    .eq("id", scheduleId)
    .eq("uid", user.id)
    .select("id");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  if (!data?.length) return NextResponse.json({ error: 'schedule not found.' }, { status: 404 });
  return NextResponse.json({ success: true });
}

