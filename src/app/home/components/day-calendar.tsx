"use client"

import * as React from "react"
import { useEffect, useState } from "react"
import { format } from "date-fns"
import {
  Bus,
  Calendar,
  ChevronDown,
  ChevronLeft,
  CalendarDays,
  CalendarRange,
  Flag,
  List,
  Pencil,
  PersonStanding,
  Plus,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { cn } from "cn"

import {
  EventCalendar,
  useEventCalendarDay,
  useEventCalendarNavigation,
  useEventCalendarView,
  type EventCalendarRenderEventProps,
} from "@/components/reui/event-calendar/event-calendar"
import { EventCalendarContent } from "@/components/reui/event-calendar/event-calendar-content"
import {
  EventCalendarDatePicker,
  EventCalendarNavNext,
  EventCalendarNavPrev,
  EventCalendarNavToday,
  EventCalendarTitle,
} from "@/components/reui/event-calendar/event-calendar-nav"
import type {
  CalendarEvent,
  EventCalendarOccurrence,
} from "@/components/reui/event-calendar/event-calendar-types"
import { deduplicateEvents, type IcsEvent } from "@/lib/ics/parseIcs"
import { EVENT_COLOR_OPTIONS, getEventColor } from "@/lib/ics/eventColors"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

type ClassData = {
  eventId: string
  location: string
  building: string
  colorName: string
  recurrenceId?: string
}
type Mode = "list" | "calendar"
type CalendarView = "day" | "week" | "month"

const INITIAL_DATE = new Date("1970-01-01T12:00:00")

const WALK_FROM_ILC: Record<string, number> = {
  ILC: 0,
  "Morrill Science Center": 3,
  "Worcester Dining Commons": 6,
  LGRT: 8,
  Isenberg: 9,
}

function makeDate(date: string, time: string) {
  const value = new Date(`${date}T${time}:00`)
  return Number.isNaN(value.getTime()) ? null : value
}

function buildEvents(events: IcsEvent[]): CalendarEvent<ClassData>[] {
  return deduplicateEvents(events).flatMap((event, index) => {
    const start = makeDate(event.startDate, event.startTime)
    if (!start) return []

    const end = makeDate(event.startDate, event.endTime)
    const safeEnd = event.allDay
      ? new Date(
          start.getFullYear(),
          start.getMonth(),
          start.getDate() + Math.max(1, Math.ceil(event.durationMinutes / 1440)),
        )
      : end && end > start
        ? end
        : new Date(start.getTime() + Math.max(event.durationMinutes, 1) * 60_000)

    const recurrence = event.recurrence?.raw
    const recurrenceRule =
      recurrence && !/^RRULE:/i.test(recurrence)
        ? `RRULE:${recurrence}`
        : recurrence
    const [originalDate, originalTime] = event.recurrenceId?.split("T") ?? []
    const originalStart =
      originalDate && originalTime ? makeDate(originalDate, originalTime) ?? undefined : undefined
    const excludedOccurrences = event.excludedOccurrences?.flatMap((value) => {
      const [date, time] = value.split("T")
      const excluded = date && time ? makeDate(date, time) : null
      return excluded ? [excluded] : []
    })
    const color = getEventColor(event.color) ?? EVENT_COLOR_OPTIONS[index % EVENT_COLOR_OPTIONS.length]

    return [{
      id: event.recurrenceId ? `${event.id}::${event.recurrenceId}` : event.id,
      title: event.name,
      start,
      end: safeEnd,
      allDay: event.allDay,
      color: color.hex,
      readOnly: true,
      recurrence: recurrenceRule,
      recurringEventId: event.recurrenceId ? event.id : undefined,
      originalStart,
      excludedOccurrences,
      data: {
        eventId: event.id,
        location: event.location,
        building: event.location,
        colorName: color.name,
        recurrenceId: event.recurrenceId ?? undefined,
      },
    }]
  })
}

type EventForm = {
  name: string
  color: string
  location: string
  allDay: boolean
  startDate: string
  startTime: string
  endTime: string
  repeatWeekly: boolean
  repeatUntil: string
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

function localDate(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-")
}

function localTime(date: Date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
}

function renderChip({ occurrence, segment, view }: EventCalendarRenderEventProps<ClassData>) {
  if (view === "month") return null

  const location = occurrence.event.data?.location
  const minutes = (segment.endMin ?? 0) - (segment.startMin ?? 0)

  return (
    <span className="flex h-full w-full min-w-0 flex-col gap-0.5">
      <span
        className={cn(
          "w-full font-semibold",
          view === "week"
            ? "whitespace-normal break-words [overflow-wrap:anywhere] text-[11px] leading-tight"
            : "truncate",
        )}
      >
        {occurrence.event.title}
      </span>
      {location && minutes >= 45 && (
        <span className="truncate text-[11px] font-medium text-(--ec-event-color)">
          {location}
        </span>
      )}
    </span>
  )
}

type Leg = { kind: "walk" | "bus" | "tight" | "same" | "last"; label: string }

const LEG_STYLES: Record<Leg["kind"], { icon: React.ElementType; avatar: string; meta: string }> = {
  walk: { icon: PersonStanding, avatar: "bg-muted text-muted-foreground", meta: "text-muted-foreground" },
  same: { icon: PersonStanding, avatar: "bg-muted text-muted-foreground", meta: "text-muted-foreground" },
  bus: { icon: Bus, avatar: "bg-blue-500/10 text-blue-600 dark:text-blue-400", meta: "text-blue-600 dark:text-blue-400" },
  tight: { icon: TriangleAlert, avatar: "bg-destructive/10 text-destructive", meta: "text-destructive" },
  last: { icon: Flag, avatar: "bg-muted text-muted-foreground", meta: "text-muted-foreground" },
}

function legTo(
  from: EventCalendarOccurrence<ClassData>,
  to: EventCalendarOccurrence<ClassData> | undefined
): Leg {
  if (!to) return { kind: "last", label: "Last stop" }
  const a = from.event.data?.building ?? ""
  const b = to.event.data?.building ?? ""
  if (a === b) return { kind: "same", label: "Same building" }

  const walk = Math.max(3, Math.abs((WALK_FROM_ILC[a] ?? 5) - (WALK_FROM_ILC[b] ?? 5)) + 3)
  const gap = Math.round((to.start.getTime() - from.end.getTime()) / 60_000)
  if (gap < walk + 2) return { kind: "tight", label: `Tight connection · ${walk} min` }
  if (walk >= 10) return { kind: "bus", label: `Bus 30 · ${walk - 4} min` }
  return { kind: "walk", label: `${walk} min walk` }
}

function DayList({
  onEdit,
}: {
  onEdit: (occurrence: EventCalendarOccurrence<ClassData>) => void
}) {
  const { date } = useEventCalendarNavigation()
  const { segments } = useEventCalendarDay<ClassData>(date)
  const stopsByKey = new Map<string, EventCalendarOccurrence<ClassData>>()
  for (const segment of [...segments.allDay, ...segments.timed]) {
    const stop = segment.occurrence
    if (!stopsByKey.has(stop.key)) {
      stopsByKey.set(stop.key, stop)
    }
  }
  const stops = [...stopsByKey.values()].sort(
    (a, b) => a.start.getTime() - b.start.getTime(),
  )

  if (stops.length === 0) {
    return (
      <div className="flex flex-col items-center gap-1 border-t border-border px-4 py-12 text-center">
        <p className="text-base font-semibold">No classes</p>
        <p className="text-sm text-muted-foreground">Nothing scheduled for this day.</p>
      </div>
    )
  }

  return (
    <ul className="flex flex-col border-t border-border px-2 sm:px-3">
      {stops.map((stop, i) => {
        const leg = legTo(stop, stops[i + 1])
        const { icon: Icon, avatar, meta } = LEG_STYLES[leg.kind]
        const RowIcon = stop.event.allDay ? CalendarDays : Icon
        const rowAvatar = stop.event.allDay
          ? "bg-muted text-muted-foreground"
          : avatar

        return (
          <li
            key={stop.key}
            className="flex items-center gap-3 border-b border-border/60 px-2 py-3 last:border-b-0"
          >
            <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", rowAvatar)}>
              <RowIcon className="size-5" />
            </span>

            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 truncate text-base font-semibold">
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: stop.event.color }}
                  aria-hidden
                />
                <span className="truncate">{stop.event.title}</span>
              </p>
              <p className="truncate text-sm text-muted-foreground">
                {stop.event.data?.location || "Location not set"}
              </p>
            </div>

            <div className="flex shrink-0 flex-col items-end text-right">
              <span className="text-sm font-semibold tabular-nums">
                {stop.event.allDay ? "All day" : format(stop.start, "h:mm a")}
              </span>
              {!stop.event.allDay && (
                <span className={cn("text-xs font-medium", meta)}>{leg.label}</span>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Edit ${stop.event.title}`}
              onClick={() => onEdit(stop)}
            >
              <Pencil className="size-4" />
            </Button>
          </li>
        )
      })}
    </ul>
  )
}

function AddEventButton({ onAdd, disabled }: {
  onAdd: (date: Date) => void,
  disabled?: boolean,
}) {
  const { date } = useEventCalendarNavigation()
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="shrink-0 gap-1.5"
      disabled={disabled}
      onClick={() => onAdd(date)}
    >
      <Plus className="size-4" />
      <span className="sr-only sm:not-sr-only">Add event</span>
    </Button>
  )
}

function InitializeToday() {
  const { goTo } = useEventCalendarNavigation()

  useEffect(() => {
    goTo(new Date())
  }, [goTo])

  return null
}

function SyncCalendarView({ view }: { view: CalendarView }) {
  const { setView } = useEventCalendarView()

  useEffect(() => {
    setView(view)
  }, [view, setView])

  return null
}

const MODES: { value: Mode; label: string; icon: React.ElementType }[] = [
  { value: "list", label: "List", icon: List },
  { value: "calendar", label: "Calendar", icon: CalendarDays },
]

const CALENDAR_VIEWS: Record<CalendarView, { label: string; icon: React.ElementType }> = {
  day: { label: "Day", icon: CalendarDays },
  week: { label: "Week", icon: CalendarRange },
  month: { label: "Month", icon: Calendar },
}

function CalendarViewMenu({
  value,
  onChange,
}: {
  value: CalendarView
  onChange: (view: CalendarView) => void
}) {
  const { label, icon: Icon } = CALENDAR_VIEWS[value]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Calendar time range"
        className="flex shrink-0 items-center gap-1.5 justify-self-end rounded-full bg-muted px-3 py-1.5 text-xs font-semibold transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Icon className="size-3.5" />
        {label}
        <ChevronDown className="size-3.5 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-32">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {Object.entries(CALENDAR_VIEWS).map(([view, { label, icon: Icon }]) => (
            <DropdownMenuRadioItem key={view} value={view} closeOnClick>
              <Icon className="size-4" />
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function DayCalendar({
  scheduleId,
  calendarName,
  className,
}: {
  scheduleId?: string
  calendarName: string
  className?: string
}) {
  const [events, setEvents] = useState<CalendarEvent<ClassData>[]>([])
  const [mode, setMode] = useState<Mode>("list")
  const [calendarView, setCalendarView] = useState<CalendarView>("day")
  const [selectedEvent, setSelectedEvent] =
    useState<EventCalendarOccurrence<ClassData> | null>(null)
  const [editing, setEditing] = useState<EventCalendarOccurrence<ClassData> | null>(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState<EventForm | null>(null)
  const [editScope, setEditScope] = useState<"occurrence" | "following" | null>(null)
  const [scopePromptOpen, setScopePromptOpen] = useState(false)
  const [deletePromptOpen, setDeletePromptOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const loadEvents = async () => {
    if (!scheduleId) return
    const response = await fetch(`/api/schedules/${encodeURIComponent(scheduleId)}/events`)
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || "Failed to load schedule.")
    setEvents(buildEvents(result.events ?? []))
    setLoadError(null)
  }

  useEffect(() => {
    if (!scheduleId) return

    const controller = new AbortController()
    void fetch(`/api/schedules/${encodeURIComponent(scheduleId)}/events`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = await response.json()
        if (!response.ok) throw new Error(result.error || "Failed to load schedule.")
        setEvents(buildEvents(result.events ?? []))
        setLoadError(null)
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return
        setEvents([])
        setLoadError(error instanceof Error ? error.message : "Failed to load schedule.")
      })

    return () => controller.abort()
  }, [scheduleId])

  const openEditor = (occurrence: EventCalendarOccurrence<ClassData>) => {
    setEditing(occurrence)
    const isRecurring = Boolean(occurrence.event.recurrence || occurrence.event.data?.recurrenceId)
    setEditScope(isRecurring ? null : "following")
    setScopePromptOpen(false)
    setDeletePromptOpen(false)
    setForm({
      name: occurrence.event.title,
      color: occurrence.event.data?.colorName ?? EVENT_COLOR_OPTIONS[0].name,
      location: occurrence.event.data?.location ?? "",
      allDay: occurrence.event.allDay ?? false,
      startDate: localDate(occurrence.start),
      startTime: localTime(occurrence.start),
      endTime: localTime(occurrence.end),
      repeatWeekly: false,
      repeatUntil: "",
    })
    setError(null)
  }

  const openCreator = (date: Date) => {
    setEditing(null)
    setEditScope(null)
    setScopePromptOpen(false)
    setDeletePromptOpen(false)
    setCreating(true)
    setForm({
      name: "",
      color: EVENT_COLOR_OPTIONS[0].name,
      location: "",
      allDay: false,
      startDate: localDate(date),
      startTime: "09:00",
      endTime: "10:00",
      repeatWeekly: false,
      repeatUntil: "",
    })
    setError(null)
  }
  
  const createEvent = async () => {
    if (!scheduleId || !form) return
    const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim()
    const duplicate = events.some(
      (e) =>
        norm(e.title) === norm(form.name) &&
        Boolean(e.allDay) === form.allDay &&
        localDate(e.start) === form.startDate &&
        (form.allDay ||
          (localTime(e.start) === form.startTime && localTime(e.end) === form.endTime)),
    )
    if (duplicate) {
      setError("You already have an event with this name at this time.")
      return
    }
    setSaving(true)
    setError(null)
    try {
      const response = await fetch(
        `/api/schedules/${encodeURIComponent(scheduleId)}/events`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: form.name.trim(),
            color: form.color, // remove this line if addEvent rejects unknown fields
            location: form.location.trim() || undefined,
            allDay: form.allDay,
            startDate: form.startDate,
            ...(form.allDay
              ? {}
              : { startTime: form.startTime, endTime: form.endTime }),
            ...(form.repeatWeekly
              ? {
                  days: [WEEKDAYS[new Date(`${form.startDate}T12:00:00`).getDay()]],
                  ...(form.repeatUntil ? { until: form.repeatUntil } : {}),
                }
              : {}),
          }),
        },
      )
      const result = await response.json().catch(() => null)
      if (!response.ok) throw new Error(result?.error || "Failed to add event.")
      await loadEvents()
      setCreating(false)
      setForm(null)
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Failed to add event.")
    } finally {
      setSaving(false)
    }
  }

  const chooseEditScope = (scope: "occurrence" | "following") => {
    setEditScope(scope)
    setScopePromptOpen(false)
    void saveEvent(scope)
  }

  const saveEvent = async (scopeChoice?: "occurrence" | "following") => {
    if (!scheduleId || !editing || !form) return
    const eventId = editing.event.data?.eventId
    if (!eventId) return
    const isRecurring = Boolean(editing.event.recurrence || editing.event.data?.recurrenceId)
    const scope = scopeChoice ?? editScope
    if (isRecurring && !scope) {
      setScopePromptOpen(true)
      return
    }

    setSaving(true)
    setError(null)
    try {
      const response = await fetch(
        `/api/schedules/${encodeURIComponent(scheduleId)}/events/${encodeURIComponent(eventId)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: form.name,
            color: form.color,
            location: form.location.trim() ? form.location.trim() : null,
            allDay: form.allDay,
            startDate: form.startDate,
            startTime: form.startTime,
            endTime: form.endTime,
            ...(isRecurring && scope
              ? {
                  scope,
                  occurrenceDate:
                    editing.event.data?.recurrenceId ??
                    `${localDate(editing.start)}T${localTime(editing.start)}`,
                }
              : {}),
          }),
        },
      )
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || "Failed to save event.")
      await loadEvents()
      setEditing(null)
      setForm(null)
      setEditScope(null)
      setScopePromptOpen(false)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Failed to save event.")
    } finally {
      setSaving(false)
    }
  }

  const deleteEvent = async (scopeChoice?: "occurrence" | "series") => {
    if (!scheduleId || !editing) return
    const eventId = editing.event.data?.eventId
    if (!eventId) return
    const isRecurring = Boolean(editing.event.recurrence || editing.event.data?.recurrenceId)
    const scope = scopeChoice ?? (isRecurring ? undefined : "series")
    if (isRecurring && !scope) {
      setDeletePromptOpen(true)
      return
    }
    const deleteScope = scope ?? "series"

    setSaving(true)
    setError(null)
    setDeletePromptOpen(false)
    try {
      const response = await fetch(
        `/api/schedules/${encodeURIComponent(scheduleId)}/events/${encodeURIComponent(eventId)}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scope: deleteScope,
            ...(deleteScope === "occurrence"
              ? {
                  occurrenceDate:
                    editing.event.data?.recurrenceId ??
                    `${localDate(editing.start)}T${localTime(editing.start)}`,
                }
              : {}),
          }),
        },
      )
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || "Failed to delete event.")
      await loadEvents()
      setEditing(null)
      setForm(null)
      setEditScope(null)
      setScopePromptOpen(false)
      setDeletePromptOpen(false)
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Failed to delete event.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      className={cn(
        "flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-card",
        mode !== "list" && "flex-1",
        className
      )}
    >
      <EventCalendar
        events={scheduleId ? events : []}
        defaultDate={INITIAL_DATE}
        defaultView="day"
        views={["day", "week", "month"]}
        dayStartHour={8}
        dayEndHour={18}
        onEventClick={(occurrence) => setSelectedEvent(occurrence)}
        interactions={{ drag: false, resize: false, selectSlot: false }}
        renderEvent={renderChip}
        eventTooltip={{ side: "top", delay: 250 }}
        renderEventTooltip={({ label, occurrence }) => (
          <div className="flex max-w-64 flex-col gap-1 whitespace-normal break-words">
            {label && <p className="font-semibold">{label}</p>}
            {occurrence.event.data?.location && (
              <p className="text-xs text-muted-foreground">
                {occurrence.event.data.location}
              </p>
            )}
          </div>
        )}
        classNames={{ eventTooltip: "max-w-64 whitespace-normal" }}
        className={cn(
          "min-h-0 w-full flex-1",
          mode !== "list" && "lg:h-[32rem] lg:flex-none",
          mode === "calendar" && calendarView === "week" && "[--ec-event-min-h:2rem]",
        )}
      >
        <InitializeToday />
        <SyncCalendarView view={mode === "list" ? "day" : calendarView} />
        <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 pt-3">
          <h2 className="min-w-0 truncate text-lg font-bold tracking-tight">{calendarName}</h2>

          <div
            role="radiogroup"
            aria-label="Schedule view"
            className="flex items-center gap-0.5 rounded-full bg-muted p-0.5"
          >
            {MODES.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={mode === value}
                onClick={() => setMode(value)}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  mode === value
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Icon className="size-3.5" />
                <span className="sr-only sm:not-sr-only">{label}</span>
              </button>
            ))}
          </div>

          {mode === "calendar" && (
            <CalendarViewMenu value={calendarView} onChange={setCalendarView} />
          )}
        </header>

        {scheduleId && loadError && (
          <p role="alert" className="px-4 pb-2 text-sm text-destructive">
            Could not load calendar events: {loadError}
          </p>
        )}

        <div className="flex items-center gap-1 px-2 py-2">
          <EventCalendarNavPrev />
          <EventCalendarNavToday className="min-w-16 bg-primary px-3 font-semibold text-primary-foreground shadow-sm hover:bg-primary/90" />
          <EventCalendarNavNext />
          <EventCalendarTitle className="ms-1 flex-1" />
          <AddEventButton onAdd={openCreator} disabled={!scheduleId} />
          <EventCalendarDatePicker />
        </div>

        {mode === "list" ? (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <DayList onEdit={openEditor} />
          </div>
        ) : (
          <EventCalendarContent />
        )}
      </EventCalendar>

      <Dialog
        open={editing !== null || creating}
        onOpenChange={(open) => {
          if (!open && !saving) {
            setCreating(false)
            setEditing(null)
            setForm(null)
            setEditScope(null)
            setScopePromptOpen(false)
            setDeletePromptOpen(false)
            setError(null)
          }
        }}
      >
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
          {(scopePromptOpen || deletePromptOpen) && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Back to editing"
              className="absolute top-3 left-3"
              onClick={() => {
                setScopePromptOpen(false)
                setDeletePromptOpen(false)
              }}
            >
              <ChevronLeft className="size-4" />
            </Button>
          )}
          <DialogHeader className={cn((scopePromptOpen || deletePromptOpen) && "pl-10")}>
            <DialogTitle>
              {creating ? "Add event" : deletePromptOpen ? "Delete event" : "Edit event"}
            </DialogTitle>
          </DialogHeader>
          {editing && scopePromptOpen && (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                This event repeats. Which events should your changes apply to?
              </p>
              <Button type="button" variant="outline" onClick={() => chooseEditScope("occurrence")}>
                Only this occurrence
              </Button>
              <Button type="button" onClick={() => chooseEditScope("following")}>
                This and the following
              </Button>
            </div>
          )}
          {editing && deletePromptOpen && (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                This event repeats. Which would you like to delete?
              </p>
              {error && <p className="text-sm text-destructive">{error}</p>}
              <Button
                type="button"
                variant="outline"
                onClick={() => void deleteEvent("occurrence")}
                disabled={saving}
              >
                Only this occurrence
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void deleteEvent("series")}
                disabled={saving}
              >
                Entire series
              </Button>
            </div>
          )}
          {form && !scopePromptOpen && !deletePromptOpen && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="calendar-event-name">Name</Label>
                <Input
                  id="calendar-event-name"
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="calendar-event-location">Location</Label>
                <Input
                  id="calendar-event-location"
                  value={form.location}
                  onChange={(event) => setForm({ ...form, location: event.target.value })}
                />
              </div>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={form.allDay}
                  onChange={(event) => {
                    const allDay = event.target.checked
                    setForm({
                      ...form,
                      allDay,
                      ...(!allDay && form.startTime === "00:00" && form.endTime === "00:00"
                        ? { startTime: "09:00", endTime: "10:00" }
                        : {}),
                    })
                  }}
                />
                <span>All day</span>
              </label>
              <div className="flex flex-col gap-2">
                <Label>Event color</Label>
                <div role="radiogroup" aria-label="Event color" className="flex flex-wrap gap-3">
                  {EVENT_COLOR_OPTIONS.map((option) => (
                    <button
                      key={option.name}
                      type="button"
                      role="radio"
                      aria-label={option.label}
                      aria-checked={form.color === option.name}
                      title={option.label}
                      onClick={() => setForm({ ...form, color: option.name })}
                      className={cn(
                        "size-11 rounded-full border border-border outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                        form.color === option.name && "ring-2 ring-ring ring-offset-2",
                      )}
                      style={{ backgroundColor: option.hex }}
                    />
                  ))}
                </div>
                <span className="text-sm text-muted-foreground">
                  {getEventColor(form.color)?.label}
                </span>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="calendar-event-date">Date</Label>
                <Input
                  id="calendar-event-date"
                  type="date"
                  value={form.startDate}
                  onChange={(event) => setForm({ ...form, startDate: event.target.value })}
                />
              </div>
              {creating && (
                <div className="flex flex-col gap-3">
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={form.repeatWeekly}
                      onChange={(event) =>
                        setForm({ ...form, repeatWeekly: event.target.checked })
                      }
                    />
                    <span>Repeat weekly</span>
                  </label>
                  {form.repeatWeekly && (
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="calendar-event-repeat-until">
                        Repeat until (optional)
                      </Label>
                      <Input
                        id="calendar-event-repeat-until"
                        type="date"
                        min={form.startDate}
                        value={form.repeatUntil}
                        onChange={(event) =>
                          setForm({ ...form, repeatUntil: event.target.value })
                        }
                      />
                      <p className="text-xs text-muted-foreground">
                        Leave blank to repeat indefinitely.
                      </p>
                    </div>
                  )}
                </div>
              )}
              {!form.allDay && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="calendar-event-start">Starts</Label>
                    <Input
                      id="calendar-event-start"
                      type="time"
                      value={form.startTime}
                      onChange={(event) => setForm({ ...form, startTime: event.target.value })}
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="calendar-event-end">Ends</Label>
                    <Input
                      id="calendar-event-end"
                      type="time"
                      value={form.endTime}
                      onChange={(event) => setForm({ ...form, endTime: event.target.value })}
                    />
                  </div>
                </div>
              )}
              {error && <p className="text-sm text-destructive">{error}</p>}
              <div className="flex gap-2">
                {editScope !== "occurrence" && !creating && (
                  <Button
                    type="button"
                    variant="destructive"
                    className="gap-2"
                    onClick={() => void deleteEvent()}
                    disabled={saving}
                  >
                    <Trash2 className="size-4" />
                    Delete
                  </Button>
                )}
                <Button
                  type="button"
                  className="flex-1"
                  onClick={() => void (creating ? createEvent() : saveEvent())}
                  disabled={saving || !form.name.trim()}
                >
                  {saving ? "Saving..." : creating ? "Add event" : "Save changes"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={selectedEvent !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedEvent(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="break-words">
              {selectedEvent?.event.title}
            </DialogTitle>
          </DialogHeader>
          {selectedEvent && (
            <div className="flex flex-col gap-2 text-sm">
              <p>{format(selectedEvent.start, "EEEE, MMMM d, yyyy")}</p>
              <p className="text-muted-foreground">
                {selectedEvent.allDay
                  ? "All day"
                  : `${format(selectedEvent.start, "h:mm a")} – ${format(selectedEvent.end, "h:mm a")}`}
              </p>
              {selectedEvent.event.data?.location && (
                <p className="break-words text-muted-foreground">
                  {selectedEvent.event.data.location}
                </p>
              )}
              <Button
                type="button"
                className="mt-2"
                disabled={!scheduleId}
                onClick={() => {
                  openEditor(selectedEvent)
                  setSelectedEvent(null)
                }}
              >
                <Pencil className="size-4" />
                Edit event
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}
