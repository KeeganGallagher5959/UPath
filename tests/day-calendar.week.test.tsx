/** @jest-environment jsdom */

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { jest, describe, expect, it, beforeEach } from "@jest/globals";

import { DayCalendar } from "@/app/home/components/day-calendar";

const setView = jest.fn();
const goTo = jest.fn();
const mockDropdownOnValueChange = jest.fn();

jest.mock("@/components/reui/event-calendar/event-calendar", () => ({
  EventCalendar: ({ events, children }: { events: unknown[]; children: React.ReactNode }) => (
    <div data-testid="event-calendar" data-event-count={events.length}>
      {children}
    </div>
  ),
  useEventCalendarDay: () => ({ segments: { allDay: [], timed: [] } }),
  useEventCalendarNavigation: () => ({
    date: new Date("2026-12-10T12:00:00"),
    goTo,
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
  mockDropdownOnValueChange.mockReset();
  global.fetch = jest.fn(
    () => new Promise<Response>(() => undefined),
  ) as unknown as typeof fetch;
});

describe("DayCalendar weekly view", () => {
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
});
