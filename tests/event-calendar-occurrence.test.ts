import { buildEventIndex } from "@/components/reui/event-calendar/event-calendar-lib";
import type {
  CalendarEvent,
  EventCalendarDateRange,
} from "@/components/reui/event-calendar/event-calendar-types";

describe("event calendar recurring occurrence overrides", () => {
  it("renders the override and removes only the replaced parent occurrence", () => {
    const originalStart = new Date("2026-09-14T09:00:00");
    const parent: CalendarEvent = {
      id: "weekly-class",
      title: "Weekly class",
      start: new Date("2026-09-07T09:00:00"),
      end: new Date("2026-09-07T10:00:00"),
      recurrence: "RRULE:FREQ=WEEKLY;BYDAY=MO",
      excludedOccurrences: [originalStart],
    };
    const override: CalendarEvent = {
      id: "weekly-class",
      title: "Changed class",
      start: originalStart,
      end: new Date("2026-09-14T10:00:00"),
      recurringEventId: "weekly-class",
      originalStart,
    };
    const range: EventCalendarDateRange = {
      start: new Date("2026-09-14T00:00:00"),
      end: new Date("2026-09-15T00:00:00"),
    };

    const index = buildEventIndex([parent, override], range, {
      timeZone: "UTC",
      weekStartsOn: 1,
    });

    expect(index.occurrences).toHaveLength(1);
    expect(index.occurrences[0]).toMatchObject({
      eventId: "weekly-class",
      start: originalStart,
      event: { title: "Changed class" },
    });
  });
});
