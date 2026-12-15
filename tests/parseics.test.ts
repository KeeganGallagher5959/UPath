import {
  parseIcs,
  parseDuration,
  ensureUids,
  stripTrailingStars,
  searchEvents,
  getOccurrences,
  eventsOnDate,
  deduplicateEvents,
  setCalendarName,
} from "../src/lib/ics/parseIcs";
import { addEvent, updateEvent, deleteEvent } from "../src/lib/ics/editics";
 
const SAMPLE = `BEGIN:VCALENDAR
CALSCALE:GREGORIAN
METHOD:PUBLISH
X-WR-CALNAME:Work
X-WR-TIMEZONE:America/New_York
X-WR-CALDESC:
BEGIN:VEVENT
DTSTART:20260909T132500
DURATION:PT0H50M
RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261215
LOCATION:Computer Science Labs E110   *
STATUS:CONFIRMED
SUMMARY:COMPSCI 250-01 LEC(12052)      *
END:VEVENT
BEGIN:VEVENT
DTSTART:20260909T122000
DURATION:PT0H50M
RRULE:FREQ=WEEKLY;BYDAY=WE;UNTIL=20261215
LOCATION:Marston Hall room 220        *
STATUS:CONFIRMED
SUMMARY:COMPSCI 250-99AC DIS(19944)    *
END:VEVENT
BEGIN:VEVENT
DTSTART:20260908T143000
DURATION:PT3H0M
RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20261215
LOCATION:Integrated Science Labs155-165
STATUS:CONFIRMED
SUMMARY:CHEM 112-99LM LAB(11301)       *
END:VEVENT
BEGIN:VEVENT
DTSTART:20260924T100000
DURATION:PT1H15M
RRULE:FREQ=WEEKLY;BYDAY=TH;UNTIL=20260924
LOCATION:Computer Science Bldg rm W150*
STATUS:CONFIRMED
SUMMARY:COMPSCI 320-01 LEC(12056)      *
END:VEVENT
END:VCALENDAR`;
 
describe("helpers", () => {
  it("parses durations", () => {
    expect(parseDuration("PT0H50M")).toBe(50);
    expect(parseDuration("PT1H15M")).toBe(75);
    expect(parseDuration("PT3H0M")).toBe(180);
    expect(parseDuration("garbage")).toBeNull();
  });
 
});
 
describe("parseIcs", () => {
  const cal = parseIcs(SAMPLE);
 
  it("reads calendar metadata", () => {
    expect(cal.name).toBe("Work");
    expect(cal.timezone).toBe("America/New_York");
    expect(cal.events).toHaveLength(4);
  });
 
  it("extracts fields and cleans the padding", () => {
    const e = cal.events[0];
    expect(e.name).toBe("COMPSCI 250-01 LEC(12052)");
    expect(e.location).toBe("Computer Science Labs E110");
    expect(e.startDate).toBe("2026-09-09");
    expect(e.startTime).toBe("13:25");
    expect(e.endTime).toBe("14:15");
    expect(e.days).toEqual(["Monday", "Wednesday", "Friday"]);
    expect(e.recurrence?.until).toBe("2026-12-15");
    expect(e.recurrence?.raw).toBe("FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261215");
  });
 
  it("handles a trailing * with no space", () => {
    expect(cal.events[3].location).toBe("Computer Science Bldg rm W150");
  });
 
  it("handles unfolded long lines", () => {
    const folded = SAMPLE.replace("SUMMARY:COMPSCI 250-01", "SUMMARY:COMPSCI\r\n  250-01");
    expect(parseIcs(folded).events[0].name).toBe("COMPSCI 250-01 LEC(12052)");
  });

  it("converts UTC event times to New York time and leaves local times unchanged", () => {
    const calendar = parseIcs(`BEGIN:VCALENDAR
X-WR-TIMEZONE:America/New_York
BEGIN:VEVENT
DTSTART:20260115T140000Z
DURATION:PT1H
SUMMARY:Winter UTC event
END:VEVENT
BEGIN:VEVENT
DTSTART:20260715T140000Z
DURATION:PT1H
SUMMARY:Summer UTC event
END:VEVENT
BEGIN:VEVENT
DTSTART:20260308T063000Z
DURATION:PT1H
SUMMARY:DST transition event
END:VEVENT
BEGIN:VEVENT
DTSTART:20260715T140000
DURATION:PT1H
SUMMARY:Local event
END:VEVENT
END:VCALENDAR`);

    expect(calendar.events.map(({ startDate, startTime, endTime, timezone }) => ({
      startDate,
      startTime,
      endTime,
      timezone,
    }))).toEqual([
      { startDate: "2026-01-15", startTime: "09:00", endTime: "10:00", timezone: "America/New_York" },
      { startDate: "2026-07-15", startTime: "10:00", endTime: "11:00", timezone: "America/New_York" },
      { startDate: "2026-03-08", startTime: "01:30", endTime: "03:30", timezone: "America/New_York" },
      { startDate: "2026-07-15", startTime: "14:00", endTime: "15:00", timezone: "America/New_York" },
    ]);
  });

  it("uses an event TZID before the calendar timezone", () => {
    const calendar = parseIcs(`BEGIN:VCALENDAR
X-WR-TIMEZONE:America/New_York
BEGIN:VEVENT
DTSTART;TZID=America/Los_Angeles:20260715T090000
DURATION:PT1H
SUMMARY:TZID event
END:VEVENT
END:VCALENDAR`);

    expect(calendar.events[0].timezone).toBe("America/Los_Angeles");
  });

  it("shifts UTC recurrence weekdays and converts UTC UNTIL to New York date", () => {
    const calendar = parseIcs(`BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART:20260908T010000Z
DURATION:PT1H
RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20260908T010000Z
SUMMARY:UTC recurring event
END:VEVENT
END:VCALENDAR`);
    const event = calendar.events[0];

    expect(event.startDate).toBe("2026-09-07");
    expect(event.days).toEqual(["Monday"]);
    expect(event.recurrence?.until).toBe("2026-09-07");
    expect(getOccurrences(event, "2026-09-01", "2026-09-20")).toEqual(["2026-09-07"]);
  });

  it("parses all-day dates with an exclusive end date", () => {
    const calendar = parseIcs(`BEGIN:VCALENDAR
BEGIN:VEVENT
UID:two-day-event
DTSTART;VALUE=DATE:20260601
DTEND;VALUE=DATE:20260603
SUMMARY:Two day event
END:VEVENT
BEGIN:VEVENT
UID:single-day-event
DTSTART;VALUE=DATE:20260604
SUMMARY:Single day event
END:VEVENT
END:VCALENDAR`);

    expect(calendar.events).toMatchObject([
      {
        allDay: true,
        startDate: "2026-06-01",
        startTime: "00:00",
        endTime: "00:00",
        durationMinutes: 2880,
      },
      {
        allDay: true,
        startDate: "2026-06-04",
        durationMinutes: 1440,
      },
    ]);
  });

  it("does not deduplicate all-day events with timed midnight events", () => {
    const event = parseIcs(`BEGIN:VCALENDAR
BEGIN:VEVENT
UID:midnight-event
DTSTART;VALUE=DATE:20260604
DTEND;VALUE=DATE:20260605
SUMMARY:Same title
END:VEVENT
END:VCALENDAR`).events[0];

    expect(deduplicateEvents([
      event,
      { ...event, id: "timed-midnight-event", allDay: false },
    ])).toHaveLength(2);
  });
});
 
describe("occurrences", () => {
  const { events } = parseIcs(SAMPLE);
  const [cs250, , chemLab, cs320] = events;
 
  it("expands weekly BYDAY rules", () => {
    const dates = getOccurrences(cs250, "2026-09-07", "2026-09-14");
    expect(dates).toEqual(["2026-09-09", "2026-09-11", "2026-09-14"]);
  });
 
  it("includes UNTIL date and stops after", () => {
    expect(getOccurrences(chemLab, "2026-12-15", "2026-12-31")).toEqual(["2026-12-15"]);
  });
 
  it("treats UNTIL == DTSTART as a single occurrence", () => {
    expect(getOccurrences(cs320, "2026-09-01", "2026-12-31")).toEqual(["2026-09-24"]);
  });
 
  it("returns a sorted day view", () => {
    const day = eventsOnDate(events, "2026-09-09");
    expect(day.map((e) => e.startTime)).toEqual(["12:20", "13:25"]);
  });
});
 
describe("searchEvents", () => {
  const { events } = parseIcs(SAMPLE);
 
  it("searches by course, location, and type", () => {
    expect(searchEvents(events, { query: "compsci 250" })).toHaveLength(2);
    expect(searchEvents(events, { query: "marston" })).toHaveLength(1);
    expect(searchEvents(events, { query: "lab" })).toHaveLength(2); // CS Labs + CHEM LAB
  });
 
  it("filters by weekday and date", () => {
    expect(searchEvents(events, { day: "tuesday" }).map((e) => e.name)).toEqual(["CHEM 112-99LM LAB(11301)"]);
    expect(searchEvents(events, { onDate: "2026-09-24" })).toHaveLength(1);
  });
 
  it("combines query and time filter", () => {
    const r = searchEvents(events, { query: "compsci", startsAfter: "13:00" });
    expect(r).toHaveLength(1);
    expect(r[0].name).toBe("COMPSCI 250-01 LEC(12052)");
  });
});
 
describe("ensureUids", () => {
  it("adds a unique UID to every event without one", () => {
    const { text, added } = ensureUids(SAMPLE);
    expect(added).toBe(4);
    const events = parseIcs(text).events;
    const ids = events.map((e) => e.id);
    expect(new Set(ids).size).toBe(4);
    ids.forEach((id) => expect(id).toMatch(/@upath$/));
  });
 
  it("is safe to run twice and keeps existing UIDs", () => {
    const once = ensureUids(SAMPLE).text;
    const twice = ensureUids(once);
    expect(twice.added).toBe(0);
    expect(twice.text).toBe(once);
  });
 
  it("does not change event data or CRLF line endings", () => {
    const crlf = SAMPLE.replace(/\n/g, "\r\n");
    const { text } = ensureUids(crlf);
    expect(text).toContain("\r\n");
    expect(text).not.toMatch(/[^\r]\n/);
    expect(parseIcs(text).events[0].name).toBe("COMPSCI 250-01 LEC(12052)");
  });
});
 
describe("stripTrailingStars", () => {
  it("removes stars from SUMMARY and LOCATION only", () => {
    const out = stripTrailingStars(SAMPLE);
    expect(out).toContain("SUMMARY:COMPSCI 250-01 LEC(12052)\n");
    expect(out).toContain("LOCATION:Computer Science Bldg rm W150\n");
    expect(out).not.toMatch(/\*\s*$/m);
    expect(out).toContain("X-WR-CALNAME:Work");
  });
 
  it("keeps a star that is not at the end of the line", () => {
    const out = stripTrailingStars("BEGIN:VEVENT\nSUMMARY:A*B\nEND:VEVENT");
    expect(out).toContain("SUMMARY:A*B");
  });
 
  it("handles folded lines and CRLF", () => {
    const out = stripTrailingStars("SUMMARY:COMPSCI\r\n  250   *\r\nLOCATION:Hall *\r\n");
    expect(out).toBe("SUMMARY:COMPSCI\r\n  250\r\nLOCATION:Hall\r\n");
  });
});

describe("setCalendarName", () => {
  it("replaces the existing calendar name", () => {
    const out = setCalendarName(SAMPLE, "Fall 2026");
    expect(out).toContain("X-WR-CALNAME:Fall 2026");
    expect(out).not.toContain("X-WR-CALNAME:Work");
    expect(parseIcs(out).name).toBe("Fall 2026");
    expect(parseIcs(out).events).toHaveLength(4);
  });
 
  it("adds the name when the file has none", () => {
    const noName = SAMPLE.replace("X-WR-CALNAME:Work\n", "");
    expect(parseIcs(setCalendarName(noName, "My Plan")).name).toBe("My Plan");
  });
 
  it("escapes special characters and round-trips them", () => {
    const out = setCalendarName(SAMPLE, "Fall, 2026; Plan");
    expect(out).toContain("X-WR-CALNAME:Fall\\, 2026\\; Plan");
    expect(parseIcs(out).name).toBe("Fall, 2026; Plan");
  });
 
  it("folds a long name and still reads it back", () => {
    const long = "A".repeat(150);
    const out = setCalendarName(SAMPLE, long);
    expect(parseIcs(out).name).toBe(long);
  });
 
  it("only touches the calendar name, not event lines", () => {
    const out = setCalendarName(SAMPLE, "Z");
    expect(out.replace(/X-WR-CALNAME:.*\n/, "")).toBe(SAMPLE.replace(/X-WR-CALNAME:.*\n/, ""));
  });
});

describe("deduplicateEvents", () => {
  it("keeps separate events that use the same location but have different times", () => {
    const events = parseIcs(SAMPLE).events;
    if (events.length < 2) throw new Error("sample has no events");
    const base = events[0];
    const first = {
      ...base,
      id: "first-event",
      name: "First event",
      startTime: "09:00",
      endTime: "10:00",
      location: "ILC",
    };
    const second = {
      ...base,
      id: "second-event",
      name: "Second event",
      startTime: "10:30",
      endTime: "11:30",
      location: "ILC",
    };

    expect(deduplicateEvents([first, second])).toHaveLength(2);
  });

  it("merges duplicate recurring records and keeps the most common location", () => {
    const events = parseIcs(SAMPLE).events;
    if (events.length === 0) throw new Error("sample has no events");

    const base = events[0];
    const duplicate = {
      ...base,
      id: "same-class-different-record",
      location: "Computer Science Bldg rm W150",
    };
    const otherDuplicate = {
      ...base,
      id: "third-record",
      location: "Computer Science Labs E110",
    };

    const result = deduplicateEvents([
      { ...base, location: "" },
      duplicate,
      duplicate,
      otherDuplicate,
    ]);

    expect(result).toHaveLength(1);
    expect(result[0].location).toBe("Computer Science Bldg rm W150");
  });
});

describe("editing events", () => {
  it("creates an all-day event without a time", () => {
    const added = addEvent("BEGIN:VCALENDAR\nEND:VCALENDAR", {
      name: "All-day event",
      startDate: "2026-06-04",
      allDay: true,
    });

    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.text).toContain("DTSTART;VALUE=DATE:20260604");
    expect(added.text).toContain("DTEND;VALUE=DATE:20260605");
    expect(parseIcs(added.text).events[0]).toMatchObject({
      allDay: true,
      durationMinutes: 1440,
    });
  });

  it("converts between timed and all-day events", () => {
    const text = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:convertible-event
DTSTART:20260909T090000
DTEND:20260909T100000
SUMMARY:Convertible event
END:VEVENT
END:VCALENDAR`;

    const madeAllDay = updateEvent(text, "convertible-event", {
      allDay: true,
      startDate: "2026-09-10",
    });
    expect(madeAllDay.ok).toBe(true);
    if (!madeAllDay.ok) return;
    expect(madeAllDay.text).toContain("DTSTART;VALUE=DATE:20260910");
    expect(madeAllDay.text).toContain("DTEND;VALUE=DATE:20260911");
    expect(parseIcs(madeAllDay.text).events[0]).toMatchObject({
      allDay: true,
      startDate: "2026-09-10",
      durationMinutes: 1440,
    });

    const madeTimed = updateEvent(madeAllDay.text, "convertible-event", {
      allDay: false,
      startTime: "09:30",
      endTime: "10:30",
    });
    expect(madeTimed.ok).toBe(true);
    if (!madeTimed.ok) return;
    expect(parseIcs(madeTimed.text).events[0]).toMatchObject({
      allDay: false,
      startTime: "09:30",
      endTime: "10:30",
      durationMinutes: 60,
    });
  });

  it("keeps the original date-only recurrence ID when editing one all-day occurrence", () => {
    const text = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:all-day-series
DTSTART;VALUE=DATE:20260907
DTEND;VALUE=DATE:20260908
RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20260928
SUMMARY:All-day series
END:VEVENT
END:VCALENDAR`;

    const updated = updateEvent(text, "all-day-series", {
      scope: "occurrence",
      occurrenceDate: "2026-09-14T00:00",
      allDay: false,
      startDate: "2026-09-14",
      startTime: "09:00",
      endTime: "10:00",
    });

    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.text).toContain("RECURRENCE-ID;VALUE=DATE:20260914");
    expect(parseIcs(updated.text).events.find((event) => event.recurrenceId)).toMatchObject({
      recurrenceId: "2026-09-14T00:00",
      allDay: false,
      startTime: "09:00",
    });
  });

  it("splits an all-day series into a timed following series", () => {
    const text = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:all-day-following-series
DTSTART;VALUE=DATE:20260907
DTEND;VALUE=DATE:20260908
RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20260928
SUMMARY:All-day series
END:VEVENT
BEGIN:VEVENT
UID:all-day-following-series
RECURRENCE-ID;VALUE=DATE:20260928
DTSTART;VALUE=DATE:20260929
DTEND;VALUE=DATE:20260930
SUMMARY:Moved all-day exception
END:VEVENT
END:VCALENDAR`;

    const updated = updateEvent(text, "all-day-following-series", {
      scope: "following",
      occurrenceDate: "2026-09-21T00:00",
      allDay: false,
      startDate: "2026-09-21",
      startTime: "09:00",
      endTime: "10:00",
    });

    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    const events = parseIcs(updated.text).events;
    const series = events.filter((event) => event.recurrence);
    expect(series).toHaveLength(2);
    expect(series[0]).toMatchObject({
      allDay: true,
      recurrence: { until: "2026-09-20" },
    });
    expect(series[1]).toMatchObject({ allDay: false, startTime: "09:00" });
    expect(updated.text).toContain("RECURRENCE-ID:20260928T090000");
    expect(events.find((event) => event.recurrenceId)).toMatchObject({
      allDay: false,
      recurrenceId: "2026-09-28T09:00",
      startTime: "09:00",
    });
  });

  it("finds and updates an event by UID", () => {
    const text = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:test-event-1
DTSTART:20260908T100000
DURATION:PT50M
LOCATION:Computer Science Bldg rm W150
SUMMARY:COMPSCI 320-01 LEC(12056)
END:VEVENT
END:VCALENDAR`;

    const updated = updateEvent(text, "test-event-1", { name: "Test Class" });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(parseIcs(updated.text).events[0].name).toBe("Test Class");

    const deleted = deleteEvent(updated.text, "test-event-1");
    expect(deleted.ok).toBe(true);
  });

  it("deletes only the selected occurrence of a recurring event", () => {
    const text = `BEGIN:VCALENDAR
X-WR-TIMEZONE:America/New_York
BEGIN:VEVENT
UID:weekly
DTSTART:20260909T101000
DURATION:PT0H50M
RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261215
SUMMARY:Weekly class
END:VEVENT
END:VCALENDAR`;

    const deleted = deleteEvent(text, "weekly", {
      scope: "occurrence",
      occurrenceDate: "2026-09-11T10:10",
    });

    expect(deleted.ok).toBe(true);
    if (!deleted.ok) return;
    const series = parseIcs(deleted.text).events.find((event) => event.id === "weekly");
    expect(series).toBeDefined();
    if (!series) return;
    expect(getOccurrences(series, "2026-09-11", "2026-09-11")).toEqual([]);
    expect(deleted.text).toContain("STATUS:CANCELLED");
    expect(getOccurrences(series, "2026-09-14", "2026-09-14")).toEqual(["2026-09-14"]);
  });

  it("deletes the recurring series and its occurrence overrides", () => {
    const text = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:weekly
DTSTART:20260909T101000
DURATION:PT0H50M
RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR
SUMMARY:Weekly class
END:VEVENT
BEGIN:VEVENT
UID:weekly
RECURRENCE-ID:20260911T101000
DTSTART:20260911T111000
DURATION:PT0H50M
SUMMARY:Weekly class
END:VEVENT
BEGIN:VEVENT
UID:other
DTSTART:20260909T130000
DURATION:PT0H50M
SUMMARY:Other class
END:VEVENT
END:VCALENDAR`;

    const deleted = deleteEvent(text, "weekly", { scope: "series" });

    expect(deleted.ok).toBe(true);
    if (!deleted.ok) return;
    expect(parseIcs(deleted.text).events.map((event) => event.id)).toEqual(["other"]);
  });

  it("rejects a date that is not an occurrence when deleting one", () => {
    const deleted = deleteEvent(SAMPLE, "COMPSCI 250-01 LEC(12052)|2026-09-09T13:25", {
      scope: "occurrence",
      occurrenceDate: "2026-09-10T13:25",
    });

    expect(deleted).toMatchObject({
      ok: false,
      error: "Choose a valid occurrence of the selected event.",
    });
  });

  it("finds a UID with folded continuation lines", () => {
    const text = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:folded-
 uid-value
DTSTART:20260908T100000
DURATION:PT50M
SUMMARY:Folded UID
END:VEVENT
END:VCALENDAR`;

    const updated = updateEvent(text, "folded-uid-value", { name: "Renamed" });
    expect(updated.ok).toBe(true);
  });

  it("finds an event by the parser fallback ID", () => {
    const text = `BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART:20260909T090500
DURATION:PT50M
SUMMARY:HISTORY 110-01 LEC(14020)
END:VEVENT
END:VCALENDAR`;

    const updated = updateEvent(
      text,
      "HISTORY 110-01 LEC(14020)|2026-09-09T09:05",
      { name: "HIST 110" },
    );
    expect(updated.ok).toBe(true);
  });

  it("updates DTSTART and DTEND on the existing event", () => {
    const text = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:google-event-1
DTSTART:20260909T090500
DTEND:20260909T095500
SUMMARY:Imported event
END:VEVENT
END:VCALENDAR`;

    const updated = updateEvent(text, "google-event-1", {
      startDate: "2026-09-10",
      startTime: "10:00",
      endTime: "11:15",
    });

    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    const events = parseIcs(updated.text).events;
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      id: "google-event-1",
      startDate: "2026-09-10",
      startTime: "10:00",
      endTime: "11:15",
    });
  });

  it("updates all ICS records hidden as duplicates in the calendar", () => {
    const text = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:class-event-1
DTSTART:20260909T090500
DURATION:PT50M
RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR
SUMMARY:Class
END:VEVENT
BEGIN:VEVENT
UID:class-event-2
DTSTART:20260909T090500
DURATION:PT50M
RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR
SUMMARY:Class
LOCATION:Science Building
END:VEVENT
END:VCALENDAR`;

    const updated = updateEvent(text, "class-event-1", { name: "Renamed class" });

    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    const events = parseIcs(updated.text).events;
    expect(events).toHaveLength(2);
    expect(events.map((event) => event.name)).toEqual(["Renamed class", "Renamed class"]);
    expect(deduplicateEvents(events)).toHaveLength(1);
  });

  it("keeps a name-only occurrence override on the selected date", () => {
    const text = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:weekly-class
DTSTART:20260907T090000
DURATION:PT1H
RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261214
SUMMARY:Weekly class
END:VEVENT
END:VCALENDAR`;

    const updated = updateEvent(text, "weekly-class", {
      scope: "occurrence",
      occurrenceDate: "2026-09-14T09:00",
      name: "One changed class",
    });

    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    const events = parseIcs(updated.text).events;
    const override = events.find((event) => event.recurrenceId);
    expect(override).toMatchObject({
      name: "One changed class",
      startDate: "2026-09-14",
      startTime: "09:00",
      recurrenceId: "2026-09-14T09:00",
    });
  });

  it("edits one recurring occurrence without changing the rest of the series", () => {
    const text = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:weekly-class
DTSTART:20260907T090000
DURATION:PT1H
RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261214
SUMMARY:Weekly class
END:VEVENT
END:VCALENDAR`;

    const updated = updateEvent(text, "weekly-class", {
      scope: "occurrence",
      occurrenceDate: "2026-09-14T09:00",
      name: "One changed class",
      startDate: "2026-09-14",
      startTime: "10:00",
      endTime: "11:00",
    });

    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    const events = parseIcs(updated.text).events;
    const series = events.find((event) => event.recurrence);
    const override = events.find((event) => event.recurrenceId);
    expect(series).toBeDefined();
    expect(override).toMatchObject({
      id: "weekly-class",
      name: "One changed class",
      startDate: "2026-09-14",
      startTime: "10:00",
      recurrenceId: "2026-09-14T09:00",
    });
    expect(getOccurrences(series!, "2026-09-14", "2026-09-14")).toEqual([]);
    expect(getOccurrences(series!, "2026-09-21", "2026-09-21")).toEqual(["2026-09-21"]);
    expect(getOccurrences(override!, "2026-09-14", "2026-09-14")).toEqual(["2026-09-14"]);
  });

  it("splits a recurring series so this and later occurrences change", () => {
    const text = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:weekly-class
DTSTART:20260907T090000
DURATION:PT1H
RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261214
SUMMARY:Weekly class
LOCATION:Old Hall
END:VEVENT
BEGIN:VEVENT
UID:weekly-class
RECURRENCE-ID:20260914T090000
DTSTART:20260914T080000
DURATION:PT1H
SUMMARY:Past exception
LOCATION:Past Room
END:VEVENT
BEGIN:VEVENT
UID:weekly-class
RECURRENCE-ID:20260928T090000
DTSTART:20260928T093000
DURATION:PT1H
SUMMARY:Future exception
LOCATION:Future Room
END:VEVENT
END:VCALENDAR`;

    const updated = updateEvent(text, "weekly-class", {
      scope: "following",
      occurrenceDate: "2026-09-21T09:00",
      name: "Weekly class",
      location: "New Hall",
      startDate: "2026-09-21",
      startTime: "10:00",
      endTime: "11:00",
    });

    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    const events = parseIcs(updated.text).events;
    const series = events.filter((event) => event.recurrence);
    expect(series).toHaveLength(2);
    expect(series[0]).toMatchObject({
      id: "weekly-class",
      name: "Weekly class",
      location: "Old Hall",
      recurrence: { until: "2026-09-20" },
    });
    expect(series[1]).toMatchObject({
      name: "Weekly class",
      location: "New Hall",
      startDate: "2026-09-21",
      startTime: "10:00",
      recurrence: { until: "2026-12-14" },
    });
    expect(series[1].id).not.toBe(series[0].id);
    expect(events.find((event) => event.name === "Past exception")?.id).toBe("weekly-class");
    expect(events.find((event) => event.recurrenceId === "2026-09-28T10:00")).toMatchObject({
      id: series[1].id,
      name: "Weekly class",
      location: "New Hall",
      startTime: "10:00",
    });
    expect(deduplicateEvents(events)).toHaveLength(4);
    expect(getOccurrences(series[0], "2026-09-14", "2026-09-14")).toEqual([]);
    expect(getOccurrences(series[0], "2026-09-21", "2026-09-21")).toEqual([]);
    expect(getOccurrences(series[1], "2026-09-21", "2026-09-21")).toEqual(["2026-09-21"]);
    expect(getOccurrences(series[1], "2026-09-28", "2026-09-28")).toEqual([]);
  });

  it("preserves COUNT when splitting a recurring series", () => {
    const text = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:counted-series
DTSTART:20260907T090000
DURATION:PT1H
RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=4
SUMMARY:Counted class
END:VEVENT
END:VCALENDAR`;

    const updated = updateEvent(text, "counted-series", {
      scope: "following",
      occurrenceDate: "2026-09-21T09:00",
      location: "New Hall",
    });

    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    const series = parseIcs(updated.text).events.filter((event) => event.recurrence);
    expect(series).toHaveLength(2);
    expect(series[0].recurrence?.count).toBe(2);
    expect(series[1].recurrence?.count).toBe(2);
    expect(getOccurrences(series[0], "2026-09-01", "2026-09-30")).toEqual([
      "2026-09-07",
      "2026-09-14",
    ]);
    expect(getOccurrences(series[1], "2026-09-01", "2026-09-30")).toEqual([
      "2026-09-21",
      "2026-09-28",
    ]);
  });

  it("updates and removes an event color", () => {
    const text = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:colored-event
DTSTART:20260909T090000
DURATION:PT1H
COLOR:blueviolet
SUMMARY:Colored event
END:VEVENT
END:VCALENDAR`;

    const updated = updateEvent(text, "colored-event", { color: "darkorange" });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(parseIcs(updated.text).events[0].color).toBe("darkorange");

    const cleared = updateEvent(updated.text, "colored-event", { color: null });
    expect(cleared.ok).toBe(true);
    if (!cleared.ok) return;
    expect(parseIcs(cleared.text).events[0].color).toBeNull();
    expect(cleared.text).not.toContain("COLOR:");
  });

  it("rejects unsafe or invalid event colors", () => {
    const text = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:colored-event
DTSTART:20260909T090000
DURATION:PT1H
SUMMARY:Colored event
END:VEVENT
END:VCALENDAR`;

    const updated = updateEvent(text, "colored-event", { color: "red; background:url(x)" });

    expect(updated).toMatchObject({
      ok: false,
      code: "invalid",
      error: "Choose a supported event color.",
    });
  });
});