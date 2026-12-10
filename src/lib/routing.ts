import type { TransportMode } from "@/lib"

type Point = { lng: number; lat: number }

export function startMode(saved: unknown): TransportMode {
    return saved === "bike" || saved === "car" ? saved : "foot"
}

/** A class is "missed" once this many minutes have passed since its start. */
export const MISSED_AFTER_MIN = 20

/** "HH:MM" → minutes since midnight, or null if not a valid time. */
export function minutesOfDay(hhmm: string | null | undefined): number | null {
    if (!hhmm) return null
    const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim())
    if (!match) return null
    return Number(match[1]) * 60 + Number(match[2])
}

/** True if a class starting at `hhmm` started more than MISSED_AFTER_MIN minutes before `nowMin`. */
export function hasMissed(hhmm: string | null | undefined, nowMin: number): boolean {
    const start = minutesOfDay(hhmm)
    if (start === null) return false
    return nowMin - start > MISSED_AFTER_MIN
}

// Box around campus and downtown Amherst. Routes and live position only count inside it.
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

/** True if `p` is within `meters` of any point on the route line. */
export function isNearLine(p: Point, line: [number, number][], meters: number) {
    return line.some(([lng, lat]) => metersBetween(p, { lng, lat }) <= meters)
}

/**
 * One route through all stops, in order, from our server (`POST /api/routes`,
 * which uses OpenRouteService and the user's wheelchair setting).
 */
export async function fetchRoute(
    stops: Point[],
    mode: TransportMode
): Promise<{ coordinates: [number, number][]; duration_s: number; legs: { minutes: number }[] }> {
    const res = await fetch("/api/routes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stops: stops.map(({ lng, lat }) => ({ lng, lat })), mode }),
    })
    if (!res.ok) throw new Error(`Routing failed: ${res.status}`)

    const route = (await res.json())?.route
    const coordinates = route?.coordinates
    if (!Array.isArray(coordinates) || coordinates.length < 2) throw new Error("No route returned")

    return {
        coordinates,
        duration_s: Number(route.duration_s) || 0,
        legs: (route.legs ?? []).map((leg: { duration_s: number }) => ({
            minutes: Math.max(1, Math.round((Number(leg.duration_s) || 0) / 60)),
        })),
    }
}