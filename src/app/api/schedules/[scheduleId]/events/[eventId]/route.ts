import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { loadCalendar } from "@/lib/schedules/loadCalendar";
import { applyEdit } from "@/lib/schedules/applyEdit";
import { parseIcs } from "@/lib/ics/parseIcs";
import { updateEvent, deleteEvent } from "@/lib/ics/editics";
 
type Ctx = { params: Promise<{ scheduleId: string; eventId: string }> };
 
function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
 
// GET /api/schedules/:scheduleId/events/:eventId -> one event, found by its UID
export async function GET(_request: Request, { params }: Ctx) {
  const { scheduleId, eventId } = await params;
 
  const client = await createClient();
  const {
    data: { user },
  } = await client.auth.getUser();
 
  if (!user) {
    return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  }
 
  const result = await loadCalendar(client, scheduleId);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
 
  const event =
    result.calendar.events.find((e) => e.id === eventId) ??
    result.calendar.events.find((e) => e.id === decode(eventId));
  if (!event) {
    return NextResponse.json({ error: 'Event not found' }, { status: 404 });
  }
 
  return NextResponse.json({ event });
}
 
/**
 * PUT /api/schedules/:scheduleId/events/:eventId -> changes only the fields you send.
 * Body: any of { name, color, startDate, startTime, allDay, location, endTime, durationMinutes, days, until }
 *       location: null removes it, days: null makes the event one-time, until: null removes the end date.
 *       scope: "occurrence" edits one recurrence; "following" splits the series at occurrenceDate.
 * Returns { event }.
 */
export async function PUT(request: Request, { params }: Ctx) {
  const { scheduleId, eventId } = await params;
 
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Send the changes as a JSON object' }, { status: 400 });
  }
 
  const done = await applyEdit(scheduleId, (text) => updateEvent(text, eventId, body));
  if ('response' in done) return done.response;
 
  const event = parseIcs(done.text).events.find((e) => e.id === done.id);
  return NextResponse.json({ event });
}
 
// DELETE /api/schedules/:scheduleId/events/:eventId -> removes an occurrence or recurring series
export async function DELETE(request: Request, { params }: Ctx) {
  const { scheduleId, eventId } = await params;
 
  const body = request.body === null
    ? null
    : await request.json().catch(() => undefined);
  if (body === undefined) {
    return NextResponse.json({ error: "Send valid JSON for the delete scope" }, { status: 400 });
  }
  if (body !== null && (typeof body !== "object" || Array.isArray(body))) {
    return NextResponse.json({ error: "Send the delete scope as a JSON object" }, { status: 400 });
  }
  const options = body as { scope?: unknown; occurrenceDate?: unknown } | null;
  if (
    options?.scope !== undefined &&
    options.scope !== "occurrence" &&
    options.scope !== "series"
  ) {
    return NextResponse.json(
      { error: "Choose whether to delete this occurrence or the entire series." },
      { status: 400 },
    );
  }
  if (options?.occurrenceDate !== undefined && typeof options.occurrenceDate !== "string") {
    return NextResponse.json({ error: "Choose a valid occurrence date." }, { status: 400 });
  }
  const scope: "occurrence" | "series" | undefined =
    options?.scope === "occurrence" || options?.scope === "series"
      ? options.scope
      : undefined;
  const occurrenceDate =
    typeof options?.occurrenceDate === "string"
      ? options.occurrenceDate
      : undefined;

  const done = await applyEdit(scheduleId, (text) =>
    deleteEvent(text, eventId, {
      ...(scope ? { scope } : {}),
      ...(occurrenceDate !== undefined ? { occurrenceDate } : {}),
    }),
  );
  if ('response' in done) return done.response;
 
  return NextResponse.json({ success: true });
}
 