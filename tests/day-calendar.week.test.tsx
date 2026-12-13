/** @jest-environment jsdom */

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/jest-globals";
import { jest, describe, expect, it, beforeEach } from "@jest/globals";

import { DayCalendar } from "@/app/home/components/day-calendar";

const setView = jest.fn();
const goTo = jest.fn();
const today = jest.fn();
const calendarRange = jest.fn<(start: number, end: number) => void>();
const mockDropdownOnValueChange = jest.fn<(value: string) => void>();

jest.mock("@/components/reui/event-calendar/event-calendar", () => ({
  EventCalendar: ({
    events,
    children,
    onEventClick,
    dayStartHour,
    dayEndHour,
  }: {
    events: Array<{
      id: string;
      title: string;
      start: Date;
      end: Date;
      allDay?: boolean;
      recurrence?: unknown;
      data?: unknown;
    }>;
    children: React.ReactNode;
    dayStartHour?: number;
    dayEndHour?: number;
    onEventClick?: (occurrence: {
      key: string;
      eventId: string;
      event: (typeof events)[number];
      start: Date;
      end: Date;
      allDay: boolean;
      isRecurring: boolean;
    }) => void;
  }) => {
    calendarRange(dayStartHour ?? -1, dayEndHour ?? -1);
    return (
    <div data-testid="event-calendar" data-event-count={events.length}>
      {children}
      {events[0] && (
        <button
          type="button"
          onClick={() => {
            const event = events[0];
            onEventClick?.({
              key: event.id,
              eventId: event.id,
              event,
              start: event.start,
              end: event.end,
              allDay: event.allDay ?? false,
              isRecurring: Boolean(event.recurrence),
            });
          }}
        >
          Open calendar event
        </button>
      )}
    </div>
    );
  },
  useEventCalendarDay: () => ({ segments: { allDay: [], timed: [] } }),
  useEventCalendarNavigation: () => ({
    date: new Date("2026-12-10T12:00:00"),
    goTo,
    today,
  }),
  useEventCalendarView: () => ({
    setView,
  }),
}));

jest.mock("@/components/reui/event-calendar/event-calendar-content", () => ({
  EventCalendarContent: () => <div data-testid="calendar-content" />,
}));

jest.mock("@/components/reui/event-calendar/event-calendar-nav", () => ({
  EventCalendarDatePicker: () => <button type="button">Date picker</button>,
  EventCalendarNavToday: () => <button type="button" onClick={today}>Today</button>,
  EventCalendarNavNext: () => <button type="button" aria-label="Next">Next</button>,
  EventCalendarNavPrev: () => <button type="button" aria-label="Previous">Previous</button>,
  EventCalendarTitle: () => <div>December 2026</div>,
}));

jest.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children, ...props }: React.HTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>{children}</button>
  ),
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuRadioGroup: ({
    children,
    onValueChange,
  }: {
    children: React.ReactNode;
    onValueChange?: (value: string) => void;
  }) => (
    <div
      ref={() => {
        mockDropdownOnValueChange.mockReset();
        if (onValueChange) mockDropdownOnValueChange.mockImplementation(onValueChange);
      }}
    >
      {children}
    </div>
  ),
  DropdownMenuRadioItem: ({
    children,
    value,
  }: {
    children: React.ReactNode;
    value: string;
  }) => (
    <button type="button" onClick={() => mockDropdownOnValueChange(value)}>
      {children}
    </button>
  ),
}));

beforeEach(() => {
  setView.mockReset();
  goTo.mockReset();
  today.mockReset();
  calendarRange.mockReset();
  mockDropdownOnValueChange.mockReset();
  global.fetch = jest.fn(
    () => new Promise<Response>(() => undefined),
  ) as unknown as typeof fetch;
});

describe("DayCalendar weekly view", () => {
  it("shows the full 24-hour day instead of a fixed 8 AM to 6 PM window", () => {
    render(<DayCalendar scheduleId="schedule-1" calendarName="Fall classes" />);

    expect(calendarRange).toHaveBeenCalledWith(0, 24);
  });

  it("switches from list mode to calendar mode and then to week mode", async () => {
    render(<DayCalendar scheduleId="schedule-1" calendarName="Fall classes" />);

    fireEvent.click(screen.getByRole("radio", { name: "Calendar" }));
    fireEvent.click(screen.getByRole("button", { name: "Week" }));

    await waitFor(() => {
      expect(setView).toHaveBeenCalledWith("week");
    });
    expect(screen.getByTestId("calendar-content")).toBeInTheDocument();
  });

  it("keeps the day view as the default synchronized view in list mode", () => {
    render(<DayCalendar scheduleId="schedule-1" calendarName="Fall classes" />);

    expect(setView).toHaveBeenCalledWith("day");
  });

  it("navigates to today from the calendar toolbar", () => {
    render(<DayCalendar scheduleId="schedule-1" calendarName="Fall classes" />);

    fireEvent.click(screen.getByRole("button", { name: "Today" }));

    expect(today).toHaveBeenCalledTimes(1);
  });

  it("loads weekly recurring events into the calendar", async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        events: [{
          id: "weekly-class",
          name: "Physics",
          location: "LGRT",
          startDate: "2026-12-10",
          startTime: "10:00",
          endTime: "11:15",
          allDay: false,
          durationMinutes: 75,
          timezone: "America/New_York",
          days: ["Thursday"],
          recurrence: { raw: "FREQ=WEEKLY;BYDAY=TH" },
          supportedRecurrence: true,
          status: null,
        }],
      }),
    })) as unknown as typeof fetch;

    render(<DayCalendar scheduleId="schedule-1" calendarName="Fall classes" />);

    await waitFor(() => {
      expect(screen.getByTestId("event-calendar")).toHaveAttribute("data-event-count", "1");
    });
  });

  it("asks whether to delete one occurrence or the recurring series", async () => {
    const fetchMock = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        events: [{
          id: "weekly-class",
          name: "Physics",
          location: "LGRT",
          startDate: "2026-12-10",
          startTime: "10:00",
          endTime: "11:15",
          allDay: false,
          durationMinutes: 75,
          timezone: "America/New_York",
          days: ["Thursday"],
          recurrence: { raw: "FREQ=WEEKLY;BYDAY=TH" },
          supportedRecurrence: true,
          status: null,
        }],
      }),
    }));
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<DayCalendar scheduleId="schedule-1" calendarName="Fall classes" />);
    await waitFor(() => {
      expect(screen.getByTestId("event-calendar")).toHaveAttribute("data-event-count", "1");
    });

    fireEvent.click(screen.getByRole("button", { name: "Open calendar event" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit event" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    expect(await screen.findByRole("button", { name: "Only this occurrence" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Entire series" })).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
