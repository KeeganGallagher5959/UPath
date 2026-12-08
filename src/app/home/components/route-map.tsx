"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import maplibregl from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"
import { cn } from "cn"
import { TRANSPORT, type TransportMode } from "@/lib"
import { fetchRoute, inCampus, isNearLine, metersBetween } from "@/lib/routing"

const MAP_MODES = TRANSPORT.filter((t) => t.value !== "bus")

type Stop = {
  label: string
  lng: number
  lat: number
  /** The user's live position (the blue dot is drawn by GeolocateControl, so no marker). */
  you?: boolean
  /** Class start time, "HH:MM" local. */
  startTime?: string
}

type IcsEventLite = {
  name: string
  location: string
  startTime: string
}

const CAMPUS = { lng: -72.5255, lat: 42.3909 }

const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty"

// Live tracking tuning.
const MAX_ACCURACY_M = 50 // ignore GPS readings worse than this (common indoors)
const MIN_MOVE_M = 30 // ignore tiny moves / GPS jitter
const OFF_ROUTE_M = 40 // farther than this from the line = off route, so reroute

// Known UMass Amherst campus buildings. Checked first: instant and free.
const BUILDINGS: { keys: string[]; label: string; lng: number; lat: number }[] = [
  { keys: ["ilc", "integrated learning center", "integrative learning center"], label: "ILC", lng: -72.5259025, lat: 42.3910382 },
  { keys: ["isenberg", "isom"], label: "Isenberg", lng: -72.5248569, lat: 42.3868154 },
  { keys: ["worcester"], label: "Worcester Dining Commons", lng: -72.5251071, lat: 42.3932564 },
  { keys: ["morrill"], label: "Morrill Science Center", lng: -72.525248, lat: 42.391554 },
  { keys: ["lgrt", "lederle graduate research tower", "lederle"], label: "LGRT", lng: -72.5276631, lat: 42.3939219 },
  { keys: ["du bois", "dubois", "library"], label: "Du Bois Library", lng: -72.5281676, lat: 42.3897359 },
  { keys: ["hasbrouck"], label: "Hasbrouck Laboratory", lng: -72.525894, lat: 42.391793 },
  { keys: ["bartlett"], label: "Bartlett Hall", lng: -72.5288525, lat: 42.388 },
  { keys: ["herter"], label: "Herter Hall", lng: -72.5271653, lat: 42.3872398 },
  { keys: ["marcus"], label: "Marcus Hall", lng: -72.5285731, lat: 42.3939464 },
  { keys: ["machmer"], label: "Machmer Hall", lng: -72.5287489, lat: 42.390563 },
  { keys: ["thompson"], label: "Thompson Hall", lng: -72.5299498, lat: 42.3900522 },
  { keys: ["furcolo"], label: "Furcolo Hall", lng: -72.5265082, lat: 42.3982752 },
  { keys: ["goessmann", "goessman"], label: "Goessmann Laboratory", lng: -72.5280258, lat: 42.3931274 },
  { keys: ["south college"], label: "South College", lng: -72.5293869, lat: 42.3895442 },
  { keys: ["student union"], label: "Student Union", lng: -72.5275995, lat: 42.390874 },
]

const normalizeName = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()

function lookupBuilding(location: string) {
  const has = normalizeName(location)
  if (!has) return null
  return BUILDINGS.find((b) => b.keys.some((key) => has.includes(key))) ?? null
}

// Geocoded names cached for the session.
const geocodeCache = new Map<string, { lng: number; lat: number } | null>()

/**
 * Unknown building name → coordinates through our server (`POST /api/locations`:
 * OpenRouteService geocoding near campus, saved to the user's locations table).
 */
async function geocode(location: string): Promise<{ lng: number; lat: number } | null> {
  const key = normalizeName(location)
  if (geocodeCache.has(key)) return geocodeCache.get(key) ?? null

  const res = await fetch("/api/locations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: location.trim() }),
  }).catch(() => null)
  const loc = res?.ok ? (await res.json())?.location : null
  const result = loc ? { lng: Number(loc.long), lat: Number(loc.lat) } : null
  // Only cache real answers; a failed request (offline, 5xx) can retry later.
  if (result || res?.status === 404) geocodeCache.set(key, result)
  return result
}

/**
 * Turn the day's located events into an ordered stop list, one per class,
 * sorted by start time. No fake starting point: the route starts at the first
 * class, or at the user's live position when we have it.
 */
async function eventsToStops(events: IcsEventLite[], signal: AbortSignal): Promise<Stop[]> {
  const located = events
    .filter((event) => event.location?.trim())
    .sort((a, b) => (a.startTime ?? "").localeCompare(b.startTime ?? ""))

  const stops: Stop[] = []
  for (const event of located) {
    if (signal.aborted) break
    const coords = lookupBuilding(event.location) ?? (await geocode(event.location))
    if (!coords) continue
    const prev = stops.at(-1)
    if (prev && Math.abs(prev.lng - coords.lng) < 1e-6 && Math.abs(prev.lat - coords.lat) < 1e-6) continue
    stops.push({
      label: lookupBuilding(event.location)?.label ?? event.location.trim(),
      lng: coords.lng,
      lat: coords.lat,
      startTime: event.startTime,
    })
  }
  return stops
}

function localDay(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-")
}

/** Current local time as "HH:MM", to compare with event start times. */
function nowHHMM() {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`
}

/**
 * Campus map for the selected day. Shows the user's live position (blue dot)
 * and routes them to their next classes; on other days, or without location,
 * it routes class to class.
 */
export function RouteMap({
  scheduleId,
  date,
  revision = 0,
  mode,
  onModeChange,
  className,
}: {
  scheduleId?: string
  date?: Date | null
  /** Bump to refetch after the calendar's events change. */
  revision?: number
  mode: TransportMode
  onModeChange: (mode: TransportMode) => void
  className?: string
}) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const markersRef = useRef<maplibregl.Marker[]>([])
  const legMarkersRef = useRef<maplibregl.Marker[]>([])
  // Last drawn route line, so the location handler can tell if the user left it.
  const routeLineRef = useRef<[number, number][]>([])
  // Which class list the camera last zoomed to, so moving doesn't re-zoom.
  const fittedRef = useRef<Stop[] | null>(null)

  const day = date ? localDay(date) : null
  const [loaded, setLoaded] = useState<{ scheduleId?: string; day?: string | null; stops: Stop[] }>({ stops: [] })
  const [styleReady, setStyleReady] = useState(false)
  const [minutes, setMinutes] = useState<{ key: string; value: number } | null>(null)
  // Where the route starts. Only changes on a real move off the route,
  // not on every GPS update (the blue dot itself updates on its own).
  const [here, setHere] = useState<{ lng: number; lat: number } | null>(null)
  const [locationError, setLocationError] = useState(false)

  // Ignore stops cached for a different calendar or day (e.g. after switching tabs/dates).
  const classStops = useMemo(
    () => (loaded.scheduleId === scheduleId && loaded.day === day ? loaded.stops : []),
    [loaded, scheduleId, day]
  )

  // Today with a location: you → each class that hasn't started yet.
  // Otherwise: class → class.
  const isToday = day === localDay(new Date())
  const stops = useMemo(() => {
    if (!isToday || !here) return classStops
    const now = nowHHMM()
    const upcoming = classStops.filter((s) => (s.startTime ?? "") > now)
    if (!upcoming.length) return classStops
    return [{ label: "You", lng: here.lng, lat: here.lat, you: true }, ...upcoming]
  }, [classStops, here, isToday])

  useEffect(() => {
    if (!scheduleId || !day) return

    const controller = new AbortController()
    const url = `/api/schedules/${encodeURIComponent(scheduleId)}/events?date=${day}`
    void fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Failed to load calendar: ${response.status}`)
        const result = await response.json()
        return eventsToStops(result.events ?? [], controller.signal)
      })
      .then((next) => {
        if (!controller.signal.aborted) setLoaded({ scheduleId, day, stops: next })
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ scheduleId, day, stops: [] })
      })

    return () => controller.abort()
  }, [scheduleId, day, revision])

  useEffect(() => {
    const node = container.current
    if (!node || mapRef.current) return

    let map: maplibregl.Map
    try {
      map = new maplibregl.Map({
        container: node,
        style: STYLE_URL,
        center: [CAMPUS.lng, CAMPUS.lat],
        zoom: 16,
        cooperativeGestures: true,
        attributionControl: { compact: true },
      })
    } catch {
      // No WebGL (e.g. headless GPU-less browser) — keep the muted placeholder.
      return
    }
    mapRef.current = map

    map.on("styleimagemissing", ({ id }) => {
      if (!map.hasImage(id)) {
        map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) })
      }
    })

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right")

    // Live position: blue dot + accuracy circle + follow button (needs HTTPS or localhost).
    const geolocate = new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 },
      trackUserLocation: true,
      fitBoundsOptions: { maxZoom: 17 },
    })
    map.addControl(geolocate, "top-right")

    geolocate.on("geolocate", (e: GeolocationPosition) => {
      setLocationError(false)
      if (e.coords.accuracy > MAX_ACCURACY_M) return
      const next = { lng: e.coords.longitude, lat: e.coords.latitude }
      if (!inCampus(next)) return
      setHere((prev) => {
        if (!prev) return next
        if (metersBetween(prev, next) < MIN_MOVE_M) return prev
        // Like Google Maps: keep the route while you follow it, reroute when you leave it.
        return isNearLine(next, routeLineRef.current, OFF_ROUTE_M) ? prev : next
      })
    })
    geolocate.on("error", () => setLocationError(true))

    const resize = new ResizeObserver(() => map.resize())
    resize.observe(node)

    map.on("load", () => {
      map.addSource("route", {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: [] },
        },
      })

      map.addLayer({
        id: "route-casing",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": 9, "line-opacity": 0.9 },
      })

      map.addLayer({
        id: "route-line",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#3b82f6", "line-width": 5 },
      })

      setStyleReady(true)

      // Start tracking right away only if they already allowed location;
      // otherwise wait for them to tap the button (no surprise permission popup).
      void navigator.permissions
        ?.query({ name: "geolocation" })
        .then((status) => {
          if (status.state === "granted") geolocate.trigger()
        })
        .catch(() => { })
    })

    return () => {
      resize.disconnect()
      setStyleReady(false)
      mapRef.current = null
      map.remove()
    }
  }, [])

  // Redraw markers + route whenever the stops or mode change.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !styleReady) return

    const source = map.getSource("route") as maplibregl.GeoJSONSource | undefined
    const clearLine = () => {
      routeLineRef.current = []
      source?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [] } })
    }

    for (const marker of markersRef.current) marker.remove()
    markersRef.current = []
    for (const marker of legMarkersRef.current) marker.remove()
    legMarkersRef.current = []

    for (const stop of stops) {
      if (stop.you) continue // GeolocateControl draws the blue dot

      // Keep the label inside the map: stops east of center label leftward.
      const anchor = stop.lng > CAMPUS.lng ? "right" : "left"

      const el = document.createElement("div")
      el.className = `flex items-center gap-1.5 ${anchor === "right" ? "flex-row-reverse" : ""}`

      const dot = document.createElement("span")
      dot.className = "block size-3 shrink-0 rounded-full border-2 border-foreground/70 bg-card shadow"
      el.appendChild(dot)

      const text = document.createElement("span")
      text.className =
        "whitespace-nowrap rounded-md bg-card/90 px-1.5 py-0.5 text-xs font-semibold text-foreground shadow backdrop-blur"
      text.textContent = stop.label.replace(/\n/g, " ")
      el.appendChild(text)

      const marker = new maplibregl.Marker({ element: el, anchor })
        .setLngLat([stop.lng, stop.lat])
        .addTo(map)
      markersRef.current.push(marker)
    }

    // Move the camera only when the class list changes (new day/calendar),
    // not when the user moves, so follow mode isn't knocked off.
    if (fittedRef.current !== classStops) {
      fittedRef.current = classStops
      if (classStops.length >= 2) {
        const bounds = new maplibregl.LngLatBounds()
        for (const stop of classStops) bounds.extend([stop.lng, stop.lat])
        map.fitBounds(bounds, { padding: 64, duration: 500 })
      } else {
        const only = classStops[0]
        map.easeTo({ center: only ? [only.lng, only.lat] : [CAMPUS.lng, CAMPUS.lat], zoom: 16, duration: 500 })
      }
    }

    if (stops.length < 2) {
      clearLine()
      return
    }

    let cancelled = false
    const key = `${mode}:${stops.map((s) => `${s.lng},${s.lat}`).join(";")}`
    // Clear the old line, then draw nothing until the real route arrives.
    clearLine()
    fetchRoute(stops, mode)
      .then(({ coordinates, duration_s, legs }) => {
        if (cancelled) return
        routeLineRef.current = coordinates
        source?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } })
        setMinutes({ key, value: Math.max(1, Math.round(duration_s / 60)) })

        // Travel time for each leg (in the selected mode), labelled at the leg's midpoint.
        legs.forEach((leg, i) => {
          const a = stops[i]
          const b = stops[i + 1]
          if (!a || !b) return

          const el = document.createElement("div")
          el.className =
            "whitespace-nowrap rounded-full bg-card/95 px-2 py-0.5 text-[11px] font-semibold text-foreground shadow backdrop-blur"
          el.textContent = `${leg.minutes} min`
          const marker = new maplibregl.Marker({ element: el, anchor: "center" })
            .setLngLat([(a.lng + b.lng) / 2, (a.lat + b.lat) / 2])
            .addTo(map)
          legMarkersRef.current.push(marker)
        })
      })
      .catch(() => {
        // Keep the map readable; the route line simply stays hidden.
      })

    return () => {
      cancelled = true
    }
  }, [stops, classStops, styleReady, mode])

  const routeKey = `${mode}:${stops.map((s) => `${s.lng},${s.lat}`).join(";")}`
  const total = minutes?.key === routeKey ? minutes.value : null

  return (
    <div className={cn("relative min-h-80 overflow-hidden rounded-2xl border border-border bg-muted", className)}>
      <div
        ref={container}
        className="absolute inset-0"
        role="img"
        aria-label="Campus map showing your location and the route between today's classes"
      />
      <div
        className="absolute left-3 top-3 z-10 flex gap-1 rounded-xl bg-card/90 p-1 shadow backdrop-blur"
        role="radiogroup"
        aria-label="Travel mode"
      >
        {MAP_MODES.map(({ value, label, icon: Icon }) => {
          const selected = value === mode
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={label}
              title={label}
              onClick={() => onModeChange(value)}
              className={cn(
                "flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition-colors",
                selected ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
              )}
            >
              <Icon className="size-4" />
              {selected && total !== null && <span>{total} min</span>}
            </button>
          )
        })}
      </div>
      {locationError && (
        <p className="absolute bottom-3 left-3 z-10 rounded-lg bg-card/90 px-2 py-1 text-xs text-muted-foreground shadow backdrop-blur">
          Couldn&apos;t get your location. Check that location is on for this site.
        </p>
      )}
    </div>
  )
}