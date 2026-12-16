# Add shared routing and time helpers

## Main takeaways

* Added `src/lib/routing.ts` with pure helpers reused by the calendar, the map, and the routes API.
* `metersBetween()` implements the haversine formula so distances are in meters and work anywhere.
* `inCampus()` checks a bounding box around UMass/downtown Amherst; the API uses it to reject route requests outside campus.
* `minutesOfDay()` / `hasMissed()` turn `"HH:MM"` strings into minutes and mark a class missed after 20 minutes; `startMode()` sanitizes the saved transport mode.
* `isNearLine()` uses `metersBetween()` to check whether a GPS point is still close to the drawn route.
* `fetchRoute()` calls our own `POST /api/routes` endpoint and normalizes the response (coordinates, duration, per-leg minutes).

## Resource Usage

Tool and Model(s) Used: Claude Code + DeepSeek
Tokens Used & Dollar Equivalent (DeepSeek API): ~14,200 tokens ≈ $0.06

## Chat Log

**User:**

I keep duplicating the same helpers between `day-calendar.tsx` and `route-map.tsx`. Pull them into `src/lib/routing.ts`: `startMode`, `MISSED_AFTER_MIN`, `minutesOfDay`, `hasMissed`, `inCampus`, `metersBetween` (haversine), `isNearLine`, and `fetchRoute`. Keep it typed with the existing `TransportMode`.

**Claude Code (DeepSeek):**

Created `src/lib/routing.ts`. Key pieces:

```ts
export function minutesOfDay(hhmm: string | null | undefined): number | null {
  if (!hhmm) return null
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

export function hasMissed(hhmm: string | null | undefined, nowMin: number): boolean {
  const start = minutesOfDay(hhmm)
  if (start === null) return false
  return nowMin - start > MISSED_AFTER_MIN
}
```

```ts
const CAMPUS_AREA = { west: -72.56, south: 42.36, east: -72.48, north: 42.42 }

export function inCampus(p: Point) {
  return (
    p.lng >= CAMPUS_AREA.west && p.lng <= CAMPUS_AREA.east &&
    p.lat >= CAMPUS_AREA.south && p.lat <= CAMPUS_AREA.north
  )
}

/** Straight-line distance in meters between two points (haversine formula). */
export function metersBetween(a: Point, b: Point) {
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.sqrt(h))
}
```

`fetchRoute` POSTs `{ stops, mode }` to `/api/routes` and maps `route.legs` to `{ minutes }` with `Math.max(1, Math.round(duration_s / 60))`.

**User:**

Make sure `startMode` only accepts bike/car and defaults to foot.

**Claude Code (DeepSeek):**

```ts
export function startMode(saved: unknown): TransportMode {
  return saved === "bike" || saved === "car" ? saved : "foot"
}
```

Anything else (e.g. `"bus"` from old data) falls back to `"foot"`.

**User:**

Now update both components to import from this file.

**Claude Code (DeepSeek):**

Updated the imports in `src/app/home/components/day-calendar.tsx` and `src/app/home/components/route-map.tsx` to use `@/lib/routing`, and removed the local copies.

---

> **Note on this transcript.** This chat log is a summary of the real session that Claude Code reconstructed afterward, it is not a verbatim export. Claude Code does not provide a way to export the exact chat history, and copy-pasting the raw session would have pulled in a large amount of Bash commands and other tool-call output. The summary keeps the substantive prompts, reasoning, and code while omitting that tool-call noise.
