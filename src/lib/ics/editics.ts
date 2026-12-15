/**
 * ICS editing helpers. Every function takes the ICS text and returns new ICS text,
 * so they never touch the database or the bucket and are easy to test.
 */

import {
    WEEKDAYS,
    escapeText,
    foldLine,
    generateUid,
    eventDeduplicationKey,
    getOccurrences,
    parseIcs,
    type IcsEvent,
    type Weekday
} from "./parseIcs"
import { getEventColor } from "./eventColors"

export interface EventInput {
    name: string;
    color?: string;
    startDate: string; // "YYYY-MM-DD", the first day of the event
    startTime?: string; // "HH:mm", required for timed events
    allDay?: boolean;
    location?: string;
    endTime?: string; // "HH:mm", same day, after startTime
    durationMinutes?: number; // used instead of endTime
    days?: Weekday[]; // weekly repeat; omit for a one-time event
    until?: string; // "YYYY-MM-DD", last repeat date (needs days)
}

export interface EventChanges {
    name?: string;
    startDate?: string;
    startTime?: string;
    allDay?: boolean;
    location?: string | null;
    color?: string | null;
    endTime?: string;
    durationMinutes?: number;
    days?: Weekday[] | null;
    until?: string | null;
    scope?: "occurrence" | "following";
    occurrenceDate?: string;
}

export interface DeleteEventOptions {
    scope?: "occurrence" | "series";
    occurrenceDate?: string;
}
 
export type EditResult =
    | { ok: true; text: string; id: string }
    | { ok: false; code: "invalid" | "not_found"; error: string };
 
const fail = (code: "invalid" | "not_found", error: string): EditResult => ({
    ok: false,
    code,
    error,
});
 
const DAY_CODE: Record<Weekday, string> = {
    Monday: "MO",
    Tuesday: "TU",
    Wednesday: "WE",
    Thursday: "TH",
    Friday: "FR",
    Saturday: "SA",
    Sunday: "SU",
};
 
const DEFAULT_DURATION_MINUTES = 50; // a typical class
const MAX_TEXT_LENGTH = 200;

/* ----------------------------- helpers ---------------------------- */

const splitLines = (text: string) => text.split(/\r\n|\n|\r/);
const eolOf = (text: string) => (text.includes("\r\n") ? "\r\n" : "\n");
 
/** Folds a long line; returns the physical lines. */
const fold = (line: string): string[] => foldLine(line, "\n").split("\n");

function isRealDate(s: string): boolean {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return false;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const date = new Date(Date.UTC(y, mo - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}
 
const isTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
 
const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
 
function fromMinutes(total: number): string {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${p(Math.floor(total / 60))}:${p(total % 60)}`;
}
 
const dtValue = (date: string, time: string) =>
    `${date.replace(/-/g, "")}T${time.replace(":", "")}00`;
const dateValue = (date: string) => date.replace(/-/g, "");
 
const durationValue = (minutes: number) => `PT${Math.floor(minutes / 60)}H${minutes % 60}M`;
 
function stamp(): string {
    return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}
 
function sortDays(days: Weekday[]): Weekday[] {
    return [...days].sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b));
}
 
function buildRrule(f: Fields): string {
    const parts = ["FREQ=WEEKLY"];
    if (f.interval > 1) parts.push(`INTERVAL=${f.interval}`);
    parts.push(`BYDAY=${sortDays(f.days ?? []).map((d) => DAY_CODE[d]).join(",")}`);
    if (f.until) parts.push(`UNTIL=${f.until.replace(/-/g, "")}`);
    else if (f.count !== null) parts.push(`COUNT=${f.count}`);
    return parts.join(";");
}
 
/* --------------------------- validation --------------------------- */

interface Fields {
    name: string,
    color: string;
    location: string,
    startDate: string;
    startTime: string;
    allDay: boolean;
    durationMinutes: number;
    days: Weekday[] | null;
    until: string | null;
    interval: number;
    count: number | null;
}

interface Touch {
    name: boolean;
    color: boolean;
    location: boolean;
    timing: boolean;
    repeat: boolean;
}

function validate(f: Fields, touch: Touch): string | null {
    //Check name field
    if (touch.name) {
        if (!f.name) return "Enter an event name.";
        if (f.name.length > MAX_TEXT_LENGTH) return `Event name must be ${MAX_TEXT_LENGTH} characters or fewer.`;
    }
    if (touch.color && f.color && !getEventColor(f.color)) {
        return "Choose a supported event color.";
    }
    //Check location field
    if (touch.location && f.location.length > MAX_TEXT_LENGTH) {
        return `Location must be ${MAX_TEXT_LENGTH} characters or fewer.`;
    }
    //Check time related field
    if (touch.timing) {
        if (!isRealDate(f.startDate)) return "Choose a valid start date.";
        if (f.allDay) {
            if (!Number.isInteger(f.durationMinutes) || f.durationMinutes < 1440) {
                return "Choose a valid all-day duration.";
            }
        } else {
            if (!isTime(f.startTime)) return "Choose a valid start time.";
            if (!Number.isInteger(f.durationMinutes) || f.durationMinutes < 1) {
                return "Choose an end time later than the start time.";
            }
            if (toMinutes(f.startTime) + f.durationMinutes >= 1440) {
                return "The event must end before midnight.";
            }
        }
    }
    if (touch.repeat || touch.timing) {
        if (f.days === null && f.until !== null) {
            return "An end date only applies to repeating events.";
        }
        if (f.until !== null && (!isRealDate(f.until) || f.until < f.startDate )) {
            return "Choose a valid end date on or after the start date.";
        }
    }
    return null;
}

// Turns user day list into an actual day of the week.
function normalizeDays(value: unknown): {days: Weekday[]} | {error: string} {
    if (!Array.isArray(value) || value.length === 0) {
        return { error: "days must be a non-empty list of weekday name" };
    }
    const out: Weekday[] = [];
    for (const v of value) {
        const day = 
            typeof v === "string"
                ? WEEKDAYS.find((w) => w.toLowerCase() === v.trim().toLowerCase())
                : undefined;
        if (!day) return { error : `Unknown weekday: ${String(v)}` };
        if (!out.includes(day)) out.push(day);
    }
    return { days: sortDays(out) }
}

// Figure out the duration out of durationMinutes or endTime, else the fallback.
function resolveDuration(
    startTime: string,
    durationMinutes: unknown,
    endTime: unknown,
    fallback: number,
): {value: number} | {error: string} {
    if (durationMinutes !== undefined) {
        return typeof durationMinutes === "number"
            ? { value: durationMinutes }
            : { error: "Enter a valid event duration."};
    }
    if (endTime !== undefined) {
        if (typeof endTime !== "string" || !isTime(endTime)) {
            return { error: "Choose a valid end time." };
        }
        if (!isTime(startTime)) return { value: fallback };
        const diff = toMinutes(endTime) - toMinutes(startTime);
        if (diff <= 0) return { error: "Choose an end time later than the start time." };
        return { value: diff };
    }
    return { value: fallback };
}

/* --------------------------- Line level model --------------------------- */
/** Groups folded lines into one property 
 * Find the matching event and change the relevant property.
 * Preserve the order of other property in the event.
 */

interface Entry {
    name : string;
    lines: string[];
    nested: boolean;
}

function toEntries(lines: string[]): Entry[] {
    const entries: Entry[] = [];
    let depth = 0;
    for (const line of lines) {
        if (/^[ \t]/.test(line) && entries.length > 0) {
            entries[entries.length - 1].lines.push(line);
            continue;
        }
        const name = line.split(/[;:]/)[0].trim().toUpperCase();
        let nested: boolean;
        if (name === "BEGIN") {
            depth++;
            nested = depth > 1;
        } else if (name === "END") {
            nested = depth > 1;
            depth--;
        } else {
            nested = depth > 1
        }
        entries.push({ name, lines: [line], nested })
    }
    return entries;
}

// Unfold a property (everything after a colon)
function valueOf(entry: Entry): string {
    const full = entry.lines.map((l,i) => i === 0 ? l : l.slice(1)).join("");
    return full.slice(full.indexOf(":") + 1);
}

// Get header (everything before the colon).
const headOf = (entry: Entry) => entry.lines[0].slice(0, entry.lines[0].indexOf(":"));

const topLevel = (entries: Entry[], name: string) =>
    entries.findIndex((e) => e.name === name && !e.nested);

/**
 * Replace a top-level property / remove it when newLines is null.
 * If it doesn't exist yet it is inserted before the last property named in.
 * 'after' or just before END:VEVENT
 */
function setProp(
    entries: Entry[], 
    name: string, 
    newLines: string[] | null,
    after: string[] = []
) {
    const idx = topLevel(entries, name);
    if (idx >= 0) {
        if(newLines === null) entries.splice(idx, 1);
        else entries[idx] = { name, lines: newLines, nested: false };
        return;
    }
    if (newLines === null) return;

    let at = entries.length - 1; // default: just before vevent
    let last = -1;
    for (const a of after) last = Math.max(last, topLevel(entries, a));
    if (last >=0) at = last + 1;
    entries.splice(at, 0, { name, lines: newLines, nested: false });
}

interface EventBlock {
    start: number;
    end: number;
    event: IcsEvent;
}

function findBlocks(lines: string[]): EventBlock[] {
    const blocks: EventBlock[] = [];
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].trim().toUpperCase() !== "BEGIN:VEVENT") continue;
        let end = -1;
        for (let j = i + 1; j < lines.length; j++) {
            if (lines[j].trim().toUpperCase() === "END:VEVENT") {
                end = j;
                break;
            }
        }
        if (end === -1) return blocks;

        const eventText = [
            "BEGIN:VCALENDAR",
            ...lines.slice(i, end + 1),
            "END:VCALENDAR",
        ].join("\r\n");
        const event = parseIcs(eventText).events[0];
        if (event) blocks.push({ start: i, end, event });
        i = end;
    }
    return blocks;
}

/** Final safety check: the edited text must still contain a readable event. */
function verify(text: string, id: string): EditResult {
  const parsed = parseIcs(text);
  return parsed.events.length > 0
    ? { ok: true, text, id }
    : fail("invalid", "We couldn't save that change. Check the event details and try again.");
}

/* --------------------------- Add event --------------------------- */
function buildEventLines(f: Fields, uid: string): string[] {
    const lines = [
        "BEGIN:VEVENT",
        `UID:${uid}`,
        `DTSTAMP:${stamp()}`,
        ...(f.allDay
            ? [
                `DTSTART;VALUE=DATE:${dateValue(f.startDate)}`,
                `DTEND;VALUE=DATE:${dateValue(shiftDate(f.startDate, Math.max(1, Math.ceil(f.durationMinutes / 1440))))}`,
            ]
            : [
                `DTSTART:${dtValue(f.startDate, f.startTime)}`,
                `DURATION:${durationValue(f.durationMinutes)}`,
            ]),
    ];
    if (f.days) lines.push(`RRULE:${buildRrule(f)}`);
    if (f.location) lines.push(`LOCATION:${escapeText(f.location)}`);
    if (f.color) lines.push(`COLOR:${f.color}`);
    lines.push("STATUS:CONFIRMED", ...fold(`SUMMARY:${escapeText(f.name)}`), "END:VEVENT");
    return lines;
}

export function addEvent(text: string, input: EventInput): EditResult {
    if (!input || typeof input !== "object") return fail("invalid", "Event data is required.");
    
    //Check text inserted on
    const lines = splitLines(text);
    const endIdx = lines.map( (l) => l.trim().toUpperCase()).lastIndexOf("END:VCALENDAR");
    if (endIdx === -1) return fail("invalid", "Not a valid file.");
    
    //Check inserted event
    const str = (v:unknown) => (typeof v === "string" ? v.trim() : "");
    if (input.allDay !== undefined && typeof input.allDay !== "boolean") {
        return fail("invalid", "Choose whether the event lasts all day.");
    }
    const allDay = input.allDay ?? false;
    const startTime = allDay ? "00:00" : str(input.startTime);
    if (allDay && input.durationMinutes !== undefined && typeof input.durationMinutes !== "number") {
        return fail("invalid", "Enter a valid event duration.");
    }
    const colorName = str(input.color);
    if (colorName && !getEventColor(colorName)) {
        return fail("invalid", "Choose a supported event color.");
    }

    if (input.location !== undefined && typeof input.location !== "string") {
        return fail("invalid", "Location must be text.");
    }
    if (input.color !== undefined && typeof input.color !== "string") {
        return fail("invalid", "Choose a supported event color.");
    }

    let days: Weekday[] | null = null;
    if (input.days !== undefined && input.days !== null) {
        const n =normalizeDays(input.days);
        if ("error" in n) return fail("invalid", n.error);
        days = n.days;
    }

    let until: string | null = null;
    if (input.until !== undefined && input.until !== null) {
        if (typeof input.until !== "string") return fail("invalid", "until must be a date like 2026-12-15");
        until = input.until.trim();
    }

    const dur = allDay
        ? { value: typeof input.durationMinutes === "number" ? input.durationMinutes : 1440 }
        : resolveDuration(startTime, input.durationMinutes, input.endTime, DEFAULT_DURATION_MINUTES);
    if ("error" in dur) return fail("invalid", dur.error);

    const fields: Fields = {
        name: str(input.name),
        color: getEventColor(colorName)?.name ?? "",
        location: str(input.location),
        startDate: str(input.startDate),
        startTime,
        allDay,
        durationMinutes: dur.value,
        days,
        until,
        interval: 1,
        count: null,
    };

    const error = validate(fields, {
        name: true,
        color: input.color !== undefined,
        location: true,
        timing: true,
        repeat: true,
    })
    if (error) return fail("invalid", error);

    const uid = generateUid();
    lines.splice(endIdx, 0, ...buildEventLines(fields,uid));
    return verify(lines.join(eolOf(text)), uid);
}

/* --------------------------- Update event --------------------------- */

function rewriteTiming(entries: Entry[], f:Fields) {
    // Start time
    const startIdx = topLevel(entries, "DTSTART");
    const old = entries[startIdx];
    if (f.allDay) {
        const durationDays = Math.max(1, Math.ceil(f.durationMinutes / 1440));
        setProp(entries, "DTSTART", [`DTSTART;VALUE=DATE:${dateValue(f.startDate)}`]);
        setProp(entries, "DTEND", [`DTEND;VALUE=DATE:${dateValue(shiftDate(f.startDate, durationDays))}`]);
        setProp(entries, "DURATION", null);
        return;
    }
    const zulu = /Z$/i.test(valueOf(old).trim()) ? "Z" : ""; // z at the end of date to indicate UTC
    const head =headOf(old).replace(/;VALUE=DATE(?=;|$)/i, ""); //drop all-day marker
    entries[startIdx] = {
        name: "DTSTART",
        nested: false,
        lines: [`${head}:${dtValue(f.startDate, f.startTime)}${zulu}`]
    };

    // End time
    const endIdx = topLevel(entries, "DTEND");
    if (endIdx >= 0 && topLevel(entries, "DURATION") < 0){
        const oldEnd = entries[endIdx];
        const endZulu = /Z$/i.test(valueOf(oldEnd).trim()) ? "Z" : "";
        const endHead = headOf(oldEnd).replace(/;VALUE=DATE(?=;|$)/i, "");
        const endTIme = fromMinutes(toMinutes(f.startTime) + f.durationMinutes);
        entries[endIdx] = {
        name: "DTEND",
        nested: false,
        lines: [`${endHead}:${dtValue(f.startDate, endTIme)}${endZulu}`]
        };
    } else {
        setProp(entries, "DURATION", [`DURATION:${durationValue(f.durationMinutes)}`], ["DTSTART"]);
        setProp(entries, "DTEND", null);
    }
}

function applyTouchedChanges(entries: Entry[], fields: Fields, touch: Touch) {
    if (touch.name) setProp(entries, "SUMMARY", fold(`SUMMARY:${escapeText(fields.name)}`));
    if (touch.color) {
        setProp(entries, "COLOR", fields.color ? [`COLOR:${fields.color}`] : null);
    }
    if (touch.location) {
        setProp(entries, "LOCATION", fields.location ? fold(`LOCATION:${escapeText(fields.location)}`) : null);
    }
    if (touch.timing) rewriteTiming(entries, fields);
    if (touch.repeat) {
        setProp(
            entries,
            "RRULE",
            fields.days ? [`RRULE:${buildRrule(fields)}`] : null,
            ["DTSTART", "DURATION", "DTEND"],
        );
    }
}

function buildOccurrenceLines(
    fields: Fields,
    uid: string,
    occurrenceDate: string,
    segmentId?: string | null,
    recurrenceAllDay = fields.allDay,
): string[] {
    const [date, time] = occurrenceDate.split("T");
    return [
        "BEGIN:VEVENT",
        `UID:${uid}`,
        ...(segmentId ? [`X-UPATH-SERIES-SEGMENT:${segmentId}`] : []),
        ...(recurrenceAllDay
            ? [`RECURRENCE-ID;VALUE=DATE:${dateValue(date)}`]
            : [`RECURRENCE-ID:${dtValue(date, time)}`]),
        `DTSTAMP:${stamp()}`,
        ...(fields.allDay
            ? [
                `DTSTART;VALUE=DATE:${dateValue(fields.startDate)}`,
                `DTEND;VALUE=DATE:${dateValue(shiftDate(fields.startDate, Math.max(1, Math.ceil(fields.durationMinutes / 1440))))}`,
            ]
            : [
                `DTSTART:${dtValue(fields.startDate, fields.startTime)}`,
                `DURATION:${durationValue(fields.durationMinutes)}`,
            ]),
        ...(fields.location ? [`LOCATION:${escapeText(fields.location)}`] : []),
        ...(fields.color && getEventColor(fields.color) ? [`COLOR:${fields.color}`] : []),
        "STATUS:CONFIRMED",
        ...fold(`SUMMARY:${escapeText(fields.name)}`),
        "END:VEVENT",
    ];
}

function shiftDate(date: string, days: number): string {
    const shifted = new Date(`${date}T00:00:00Z`);
    shifted.setUTCDate(shifted.getUTCDate() + days);
    return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-${String(shifted.getUTCDate()).padStart(2, "0")}`;
}

function daysBetweenDates(start: string, end: string): number {
    return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000);
}

function updateOccurrence(
    text: string,
    lines: string[],
    blocks: EventBlock[],
    existing: IcsEvent,
    occurrenceDate: string,
    fields: Fields,
    touch: Touch,
): EditResult {
    const uidByStart = new Map<number, string>();
    const segmentByUid = new Map<string, string | null>();
    for (const block of blocks) {
        const entries = toEntries(lines.slice(block.start, block.end + 1));
        const uidIndex = topLevel(entries, "UID");
        const uid = uidIndex >= 0 ? valueOf(entries[uidIndex]).trim() : generateUid();
        if (uidIndex < 0) setProp(entries, "UID", [`UID:${uid}`], ["BEGIN"]);
        uidByStart.set(block.start, uid);
        segmentByUid.set(uid, block.event.seriesSegmentId ?? null);
    }

    const primaryBlock = blocks.find((block) => block.event.id === existing.id) ?? blocks[0];
    const resultId = uidByStart.get(primaryBlock.start) ?? existing.id;
    for (const block of [...blocks].reverse()) {
        const entries = toEntries(lines.slice(block.start, block.end + 1));
        const uid = uidByStart.get(block.start);
        if (uid && topLevel(entries, "UID") < 0) {
            setProp(entries, "UID", [`UID:${uid}`], ["BEGIN"]);
        }
        const edited = entries.flatMap((entry) => entry.lines);
        lines.splice(block.start, block.end - block.start + 1, ...edited);
    }

    const seriesIds = new Set(uidByStart.values());
    const overrides = findBlocks(lines).filter(
        ({ event }) => seriesIds.has(event.id) && event.recurrenceId === occurrenceDate,
    );
    for (const block of [...overrides].reverse()) {
        const entries = toEntries(lines.slice(block.start, block.end + 1));
        const segmentId = segmentByUid.get(block.event.id);
        setProp(
            entries,
            "X-UPATH-SERIES-SEGMENT",
            segmentId ? [`X-UPATH-SERIES-SEGMENT:${segmentId}`] : null,
            ["UID"],
        );
        applyTouchedChanges(entries, fields, touch);
        const edited = entries.flatMap((entry) => entry.lines);
        lines.splice(block.start, block.end - block.start + 1, ...edited);
    }

    const overriddenIds = new Set(overrides.map(({ event }) => event.id));
    const [selectedDate, selectedTime = existing.startTime] = occurrenceDate.split("T");
    const overrideFields = touch.timing
        ? fields
        : {
            ...fields,
            startDate: selectedDate,
            startTime: selectedTime,
            allDay: existing.allDay,
            durationMinutes: existing.durationMinutes,
        };
    const newOverrides = [...seriesIds]
        .filter((uid) => !overriddenIds.has(uid))
        .map((uid) =>
            buildOccurrenceLines(overrideFields, uid, occurrenceDate, segmentByUid.get(uid), existing.allDay),
        );
    if (newOverrides.length > 0) {
        const endIndex = lines.map((line) => line.trim().toUpperCase()).lastIndexOf("END:VCALENDAR");
        if (endIndex < 0) return fail("invalid", "Not a valid file.");
        lines.splice(endIndex, 0, ...newOverrides.flat());
    }

    return verify(lines.join(eolOf(text)), resultId);
}

interface FollowingPlan {
    block: EventBlock;
    oldUid: string;
    newUid: string;
    oldCount: number;
    keepOld: boolean;
    dateShift: number;
    segmentId: string | null;
    oldFields: Fields;
    newFields: Fields;
}

function shiftWeekdays(days: Weekday[], shift: number): Weekday[] {
    const offset = ((shift % WEEKDAYS.length) + WEEKDAYS.length) % WEEKDAYS.length;
    return days.map((day) => WEEKDAYS[(WEEKDAYS.indexOf(day) + offset) % WEEKDAYS.length]);
}

function setUid(entries: Entry[], uid: string) {
    setProp(entries, "UID", [`UID:${uid}`], ["BEGIN"]);
}

function setSegmentId(entries: Entry[], segmentId: string | null) {
    setProp(
        entries,
        "X-UPATH-SERIES-SEGMENT",
        segmentId ? [`X-UPATH-SERIES-SEGMENT:${segmentId}`] : null,
        ["UID"],
    );
}

function updateFollowing(
    text: string,
    lines: string[],
    blocks: EventBlock[],
    occurrenceDate: string,
    fields: Fields,
    changes: EventChanges,
    touch: Touch,
): EditResult {
    const [selectedDate] = occurrenceDate.split("T");
    const previousDate = shiftDate(selectedDate, -1);
    const nextStartDate = changes.startDate !== undefined ? fields.startDate : selectedDate;
    const dateShift = daysBetweenDates(selectedDate, nextStartDate);
    const newSegmentByGroup = new Map<string, string>();
    const newUidBySource = new Map<string, string>();

    const plans: FollowingPlan[] = [];
    for (const block of blocks) {
        const recurrence = block.event.recurrence;
        if (!recurrence || !block.event.supportedRecurrence) continue;

        const occurrences = getOccurrences(
            { ...block.event, excludedOccurrences: [] },
            selectedDate,
            selectedDate,
        );
        if (occurrences.length === 0) continue;

        const entries = toEntries(lines.slice(block.start, block.end + 1));
        const uidIndex = topLevel(entries, "UID");
        const hadUid = uidIndex >= 0 && valueOf(entries[uidIndex]).trim() !== "";
        const oldUid = hadUid ? valueOf(entries[uidIndex]).trim() : generateUid();
        const oldCount = getOccurrences(
            { ...block.event, excludedOccurrences: [] },
            block.event.startDate,
            previousDate,
        ).length;
        const keepOld = oldCount > 0;
        const sourceKey = hadUid ? oldUid : `block:${block.start}`;
        let newUid = oldUid;
        let segmentId = block.event.seriesSegmentId ?? null;

        if (keepOld) {
            newUid = newUidBySource.get(sourceKey) ?? generateUid();
            newUidBySource.set(sourceKey, newUid);
            const groupKey = eventDeduplicationKey(block.event);
            segmentId = newSegmentByGroup.get(groupKey) ?? generateUid();
            newSegmentByGroup.set(groupKey, segmentId);
        }

        const nextDays = changes.days !== undefined
            ? fields.days
            : shiftWeekdays(block.event.days, dateShift);
        const nextUntil = changes.until !== undefined
            ? fields.until
            : recurrence.until
                ? shiftDate(recurrence.until, dateShift)
                : null;
        const nextCount = recurrence.count === null
            ? null
            : Math.max(1, recurrence.count - oldCount);
        const newFields: Fields = {
            ...fields,
            startDate: nextStartDate,
            startTime: changes.startTime !== undefined ? fields.startTime : block.event.startTime,
            durationMinutes:
                changes.durationMinutes !== undefined || changes.endTime !== undefined
                    ? fields.durationMinutes
                    : block.event.durationMinutes,
            allDay: changes.allDay !== undefined ? fields.allDay : block.event.allDay,
            name: changes.name !== undefined ? fields.name : block.event.name,
            color: changes.color !== undefined ? fields.color : block.event.color ?? "",
            location: changes.location !== undefined ? fields.location : block.event.location,
            days: nextDays,
            until: nextUntil,
            interval: recurrence.interval,
            count: nextCount,
        };
        const oldFields: Fields = {
            name: block.event.name,
            color: block.event.color ?? "",
            location: block.event.location,
            startDate: block.event.startDate,
            startTime: block.event.startTime,
            allDay: block.event.allDay,
            durationMinutes: block.event.durationMinutes,
            days: block.event.days,
            until: recurrence.count === null ? previousDate : null,
            interval: recurrence.interval,
            count: recurrence.count === null ? null : oldCount,
        };

        plans.push({
            block,
            oldUid,
            newUid,
            oldCount,
            keepOld,
            dateShift,
            segmentId,
            oldFields,
            newFields,
        });
    }

    if (plans.length === 0) {
        return fail("invalid", "This date is not a supported occurrence of the selected event.");
    }

    const primaryPlan = plans.find(({ block }) => block.event.id === blocks[0].event.id) ?? plans[0];
    const mappedOverrides = new Map<string, FollowingPlan>();
    for (const plan of plans) mappedOverrides.set(plan.oldUid, plan);

    const appended = new Map<string, string[]>();
    for (const plan of [...plans].reverse()) {
        const original = lines.slice(plan.block.start, plan.block.end + 1);
        const futureEntries = toEntries(original);
        if (!plan.keepOld && topLevel(futureEntries, "UID") < 0) {
            setUid(futureEntries, plan.newUid);
        } else if (plan.keepOld && topLevel(futureEntries, "UID") < 0) {
            setUid(futureEntries, plan.oldUid);
        }
        applyTouchedChanges(futureEntries, plan.newFields, {
            ...touch,
            timing: true,
            repeat: false,
        });
        if (plan.newFields.days) {
            setProp(
                futureEntries,
                "RRULE",
                [`RRULE:${buildRrule(plan.newFields)}`],
                ["DTSTART", "DURATION", "DTEND"],
            );
        } else {
            setProp(futureEntries, "RRULE", null);
        }
        setUid(futureEntries, plan.newUid);
        setSegmentId(futureEntries, plan.segmentId);
        const futureLines = futureEntries.flatMap((entry) => entry.lines);

        if (!plan.keepOld) {
            lines.splice(plan.block.start, plan.block.end - plan.block.start + 1, ...futureLines);
            continue;
        }

        const oldEntries = toEntries(original);
        if (topLevel(oldEntries, "UID") < 0) setUid(oldEntries, plan.oldUid);
        setProp(
            oldEntries,
            "RRULE",
            [`RRULE:${buildRrule(plan.oldFields)}`],
            ["DTSTART", "DURATION", "DTEND"],
        );
        const oldLines = oldEntries.flatMap((entry) => entry.lines);
        lines.splice(plan.block.start, plan.block.end - plan.block.start + 1, ...oldLines);
        if (!appended.has(plan.newUid)) appended.set(plan.newUid, futureLines);
    }

    const overrides = findBlocks(lines).filter(({ event }) => {
        const plan = mappedOverrides.get(event.id);
        return Boolean(
            event.recurrenceId &&
            plan &&
            event.recurrenceId.split("T")[0] >= selectedDate,
        );
    });
    for (const block of [...overrides].reverse()) {
        const plan = mappedOverrides.get(block.event.id);
        if (!plan) continue;
        if (!plan.newFields.days) {
            lines.splice(block.start, block.end - block.start + 1);
            continue;
        }

        const entries = toEntries(lines.slice(block.start, block.end + 1));
        const recurrenceDate = block.event.recurrenceId?.split("T")[0];
        const overrideFields = {
            ...plan.newFields,
            startDate: shiftDate(block.event.startDate, plan.dateShift),
        };
        setUid(entries, plan.newUid);
        setSegmentId(entries, plan.segmentId);
        applyTouchedChanges(entries, overrideFields, {
            ...touch,
            timing: true,
            repeat: false,
        });
        if (recurrenceDate) {
            setProp(
                entries,
                "RECURRENCE-ID",
                plan.newFields.allDay
                    ? [`RECURRENCE-ID;VALUE=DATE:${dateValue(shiftDate(recurrenceDate, plan.dateShift))}`]
                    : [`RECURRENCE-ID:${dtValue(shiftDate(recurrenceDate, plan.dateShift), plan.newFields.startTime)}`],
            );
        }
        const edited = entries.flatMap((entry) => entry.lines);
        lines.splice(block.start, block.end - block.start + 1, ...edited);
    }

    if (appended.size > 0) {
        const endIndex = lines.map((line) => line.trim().toUpperCase()).lastIndexOf("END:VCALENDAR");
        if (endIndex < 0) return fail("invalid", "Not a valid file.");
        lines.splice(endIndex, 0, ...[...appended.values()].flat());
    }
    return verify(lines.join(eolOf(text)), primaryPlan.newUid);
}

export function updateEvent(text: string, eventId: string, changes: EventChanges): EditResult {
    if (!changes || typeof changes !== "object") return fail("invalid", "Enter an event change before saving.");
    if (changes.scope !== undefined && changes.scope !== "occurrence" && changes.scope !== "following") {
        return fail("invalid", "Choose whether to edit only this occurrence or this and the following.");
    }

    const lines = splitLines(text);
    const candidates = new Set([eventId.trim()]);
    try {
        candidates.add(decodeURIComponent(eventId).trim());
    } catch {
        // A malformed encoded ID can still be an exact calendar ID.
    }
    const parsedEvents = parseIcs(text).events;
    const requested = parsedEvents.find((event) => candidates.has(event.id.trim()));
    const existing = requested?.recurrenceId
        ? parsedEvents.find((event) => event.id === requested.id && event.recurrence) ?? requested
        : requested;
    if (!existing) return fail("not_found", "This event is no longer available. Refresh the calendar and try again.");
    const blocks = findBlocks(lines).filter(({ event }) =>
        event.status?.toUpperCase() !== "CANCELLED" &&
        !event.recurrenceId &&
        eventDeduplicationKey(event) === eventDeduplicationKey(existing)
    );
    if (blocks.length === 0) return fail("not_found", "This event is no longer available. Refresh the calendar and try again.");

    const touch:Touch = {
        name: changes.name !== undefined,
        color: changes.color !== undefined,
        location: changes.location !== undefined,
        timing: [changes.startDate, changes.startTime, changes.endTime, changes.durationMinutes, changes.allDay].some(
            (v) => v !== undefined
        ),
        repeat: changes.days !== undefined || changes.until !== undefined,
    };
    if (!Object.values(touch).some(Boolean)) return { ok: true, text, id: eventId };

    const rec = existing.recurrence;
    if (touch.repeat && rec && !existing.supportedRecurrence) {
        return fail("invalid", "Only weekly repeating events can be changed here.");
    }

    // Resolve every field: the new value if given, current if not.
    const textField = (v: unknown, label: string): string | { error: string } => 
        typeof v === "string" ? v.trim() : { error: `Check the ${label} field and try again.` };
    
    let name = existing.name;
    if (touch.name) {
        const v = textField(changes.name, "event name");
        if (typeof v !== "string") return fail("invalid", v.error);
        name = v;
    }

    let color = existing.color ?? "";
    if (touch.color) {
        if (changes.color === null) color = "";
        else {
            const v = textField(changes.color, "event color");
            if (typeof v !== "string") return fail("invalid", v.error);
            const option = getEventColor(v);
            if (!option) return fail("invalid", "Choose a supported event color.");
            color = option.name;
        }
    }

    let location = existing.location;
    if (touch.location) {
        if (changes.location === null) location = "";
        else {
            const v = textField(changes.location, "location");
            if (typeof v !== "string") return fail("invalid", v.error);
            location = v;
        }
    }

    let allDay = existing.allDay;
    if (changes.allDay !== undefined) {
        if (typeof changes.allDay !== "boolean") {
            return fail("invalid", "Choose whether the event lasts all day.");
        }
        allDay = changes.allDay;
    }

    let startDate = existing.startDate;
    if (changes.startDate) {
        const v = textField(changes.startDate, "start date");
        if (typeof v !== "string") return fail("invalid", v.error);
        startDate = v;
    }

    let startTime = existing.startTime;
    if (changes.startTime) {
        const v = textField(changes.startTime, "start time");
        if (typeof v !== "string") return fail("invalid", v.error);
        startTime = v;
    }

    if (changes.durationMinutes !== undefined && typeof changes.durationMinutes !== "number") {
        return fail("invalid", "Enter a valid event duration.");
    }
    const dur = allDay
        ? {
            value: changes.durationMinutes ??
                (existing.allDay ? existing.durationMinutes : 1440),
        }
        : resolveDuration(startTime, changes.durationMinutes, changes.endTime, existing.durationMinutes);
    if ("error" in dur) return fail("invalid", dur.error);

    let days: Weekday[] | null = rec ? existing.days : null;
    if (changes.days !== undefined) {
        if (changes.days === null) days = null;
        else {
            const n = normalizeDays(changes.days);
            if ("error" in n) return fail("invalid", n.error);
            days = n.days;
        }
    }

    let until: string | null = rec?.until ?? null;
    if (changes.until !== undefined) {
        if (changes.until === null) until = null;
        else {
            const v = textField(changes.until, "end date");
            if (typeof v !== "string") return fail("invalid", v.error);
            until = v;
        }
    } else if (days === null) {
        until = null; //make an event one-time also drop the end date.
    }

    const fields: Fields = {
        name,
        color,
        location,
        startDate,
        startTime,
        allDay,
        durationMinutes: dur.value,
        days,
        until,
        interval: rec?.interval ?? 1,
        count: rec?.count ?? null,
    };

    const error = validate(fields, touch);
    if (error) return fail("invalid", error);

    if (changes.scope === "occurrence" || changes.scope === "following") {
        if (!rec || !existing.supportedRecurrence) {
            return fail("invalid", "Only weekly recurring events support occurrence-level editing.");
        }
        const occurrenceDate = typeof changes.occurrenceDate === "string"
            ? changes.occurrenceDate.trim()
            : "";
        const [date, time, ...extra] = occurrenceDate.split("T");
        if (extra.length > 0 || !isRealDate(date ?? "") || !isTime(time ?? "")) {
            return fail("invalid", "Choose a valid occurrence to edit.");
        }
        const validOccurrences = getOccurrences(
            { ...existing, excludedOccurrences: [] },
            date,
            date,
        );
        if (validOccurrences.length === 0) {
            return fail("invalid", "This date is not an occurrence of the selected event.");
        }
        if (changes.scope === "occurrence") {
            if (touch.repeat) {
                return fail("invalid", "Recurrence settings cannot be changed for one occurrence.");
            }
            return updateOccurrence(text, lines, blocks, existing, occurrenceDate, fields, touch);
        }
        return updateFollowing(text, lines, blocks, occurrenceDate, fields, changes, touch);
    }

    const seriesIds = new Set(blocks.map(({ event }) => event.id));
    for (const block of [...blocks].reverse()) {
        const entries = toEntries(lines.slice(block.start, block.end + 1));
        applyTouchedChanges(entries, fields, touch);
        const edited = entries.flatMap((e) => e.lines);
        lines.splice(block.start, block.end - block.start + 1, ...edited);
    }

    const dateShift = daysBetweenDates(existing.startDate, fields.startDate);
    const overrides = findBlocks(lines).filter(
        ({ event }) => event.recurrenceId && seriesIds.has(event.id),
    );
    for (const block of [...overrides].reverse()) {
        const entries = toEntries(lines.slice(block.start, block.end + 1));
        const recurrenceDate = block.event.recurrenceId?.split("T")[0];
        const overrideFields = {
            ...fields,
            startDate: shiftDate(block.event.startDate, dateShift),
        };
        applyTouchedChanges(entries, overrideFields, { ...touch, repeat: false });
        if (touch.timing && recurrenceDate) {
            setProp(
                entries,
                "RECURRENCE-ID",
                fields.allDay
                    ? [`RECURRENCE-ID;VALUE=DATE:${dateValue(shiftDate(recurrenceDate, dateShift))}`]
                    : [`RECURRENCE-ID:${dtValue(shiftDate(recurrenceDate, dateShift), fields.startTime)}`],
            );
        }
        const edited = entries.flatMap((entry) => entry.lines);
        lines.splice(block.start, block.end - block.start + 1, ...edited);
    }
    return verify(lines.join(eolOf(text)), existing.id);
}

/* --------------------------- Delete event --------------------------- */

export function deleteEvent(
    text: string,
    eventId: string,
    options: DeleteEventOptions = {},
): EditResult {
    const lines = splitLines(text);
    const candidates = new Set([eventId.trim()]);
    try {
        candidates.add(decodeURIComponent(eventId).trim());
    } catch {
        // A malformed encoded ID can still be an exact calendar ID.
    }

    const blocks = findBlocks(lines);
    const selected = blocks.find(({ event }) => candidates.has(event.id.trim()));
    if (!selected) return fail("not_found", "Event not found.");

    const scope = options.scope ?? "series";
    if (scope !== "occurrence" && scope !== "series") {
        return fail("invalid", "Choose whether to delete this occurrence or the entire series.");
    }

    if (scope === "occurrence") {
        const master = blocks.find(
            ({ event }) => event.id === selected.event.id && event.recurrence,
        );
        if (!master?.event.supportedRecurrence) {
            return fail("invalid", "Only supported recurring events can be deleted one occurrence at a time.");
        }
        const masters = blocks.filter(
            ({ event }) =>
                event.recurrence &&
                eventDeduplicationKey(event) === eventDeduplicationKey(master.event),
        );
        const masterIds = new Set(masters.map(({ event }) => event.id));

        const occurrenceDate = options.occurrenceDate?.trim() ?? "";
        const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(occurrenceDate);
        if (
            !match ||
            !isRealDate(match[1]) ||
            !isTime(match[2]) ||
            !getOccurrences(
                { ...master.event, excludedOccurrences: [] },
                match[1],
                match[1],
            ).includes(match[1])
        ) {
            return fail("invalid", "Choose a valid occurrence of the selected event.");
        }

        const matchingOverrides = findBlocks(lines).filter(
            ({ event }) =>
                masterIds.has(event.id) && event.recurrenceId === occurrenceDate,
        );
        for (const block of matchingOverrides.reverse()) {
            lines.splice(block.start, block.end - block.start + 1);
        }

        const [date, time] = match.slice(1);
        const cancellations = masters.flatMap(({ event }) => [
            "BEGIN:VEVENT",
            `UID:${event.id}`,
            ...(event.allDay
                ? [`RECURRENCE-ID;VALUE=DATE:${dateValue(date)}`]
                : [`RECURRENCE-ID:${dtValue(date, time)}`]),
            `DTSTAMP:${stamp()}`,
            ...(event.allDay
                ? [`DTSTART;VALUE=DATE:${dateValue(date)}`]
                : [
                    `DTSTART:${dtValue(date, event.startTime)}`,
                    `DURATION:${durationValue(event.durationMinutes)}`,
                ]),
            "STATUS:CANCELLED",
            "END:VEVENT",
        ]);
        const endIndex = lines.map((line) => line.trim().toUpperCase()).lastIndexOf("END:VCALENDAR");
        if (endIndex < 0) return fail("invalid", "Not a valid file.");
        lines.splice(endIndex, 0, ...cancellations);
        return verify(lines.join(eolOf(text)), master.event.id);
    }

    const root = selected.event.recurrenceId
        ? blocks.find(({ event }) => event.id === selected.event.id && event.recurrence) ?? selected
        : selected;
    const matchingSeries = blocks.filter(
        ({ event }) =>
            event.id === root.event.id ||
            (eventDeduplicationKey(event) === eventDeduplicationKey(root.event) &&
                (Boolean(event.recurrence) || !event.recurrenceId)),
    );
    const seriesIds = new Set(
        blocks
            .filter(
                ({ event }) =>
                    matchingSeries.some((series) => series.event.id === event.id) ||
                    (root.event.seriesSegmentId &&
                        event.seriesSegmentId === root.event.seriesSegmentId),
            )
            .map(({ event }) => event.id),
    );
    for (const block of blocks.reverse()) {
        if (
            seriesIds.has(block.event.id) ||
            (root.event.seriesSegmentId &&
                block.event.seriesSegmentId === root.event.seriesSegmentId)
        ) {
            lines.splice(block.start, block.end - block.start + 1);
        }
    }

    return { ok: true, text: lines.join(eolOf(text)), id: root.event.id };
}

/* --------------------------- Calendar name --------------------------- */

export function setCalendarName(text: string, name: string): string {
    const eol = eolOf(text);
    const lines = splitLines(text);
    const newLines = fold(`X-WR-CALNAME:${escapeText(name)}`);
    const out: string[] = [];
    let depth = 0; // 1 = directly inside VCALENDAR
    let inserted = false;
    let skipping = false;

    for (const line of lines) {
        // folded continuation of the old name line: drop it too
        if (skipping && /^[ \t]/.test(line)) continue;
        skipping = false;

        const prop = line.split(/[;:]/)[0].trim().toUpperCase();
        if (prop === "BEGIN") {
            depth++;
            // first VEVENT/VTIMEZONE: calendar-level properties end here
            if (depth === 2 && !inserted) {
                out.push(...newLines);
                inserted = true;
            }
        } else if (prop === "END") {
            if (depth === 1 && !inserted) {
                out.push(...newLines);
                inserted = true;
            }
            depth--;
        } else if (depth === 1 && prop === "X-WR-CALNAME") {
            if (!inserted) {
                out.push(...newLines);
                inserted = true;
            }
            skipping = true;
            continue; // remove the old line
        }
        out.push(line);
    }
    return out.join(eol);
}