"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import maplibregl from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"
import { cn } from "cn"

type Stop = {
  label: string
  lng: number
  lat: number
  start?: boolean
}

type IcsEventLite = {
  name: string
  location: string
  startTime: string
}

const CAMPUS = { lng: -72.5255, lat: 42.3909 }

const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty"

// Keyless OSRM instance (OpenStreetMap Germany). The path still says
// "driving" for every profile; routed-foot selects the pedestrian graph.
const ROUTING_BASE =
  "https://routing.openstreetmap.de/routed-foot/route/v1/driving"

// Known UMass Amherst campus buildings. Worcester coords are approximate;
// the rest come from OSM/Nominatim.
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

const START: Stop = { label: "ILC", lng: -72.5259025, lat: 42.3910382, start: true }

const normalizeName = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()

function lookupBuilding(location: string) {
  const has = normalizeName(location)
  if (!has) return null
  return BUILDINGS.find((b) => b.keys.some((key) => has.includes(key))) ?? null
}

// Nominatim results cached for the session; campus-biased and bounded.
const geocodeCache = new Map<string, { lng: number; lat: number } | null>()
// Nominatim's public API allows one request per second, so serialize calls.
let lastNominatimCall = 0

async function nominatim(url: URL): Promise<{ lng: number; lat: number } | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const wait = 1100 - (Date.now() - lastNominatimCall)
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    lastNominatimCall = Date.now()
    const res = await fetch(url, { headers: { Accept: "application/json" } })
    if (res.ok) {
      const hit = (await res.json())?.[0]
      return hit ? { lng: Number(hit.lon), lat: Number(hit.lat) } : null
    }
    if (res.status !== 429 && res.status !== 503) throw new Error(`Geocode failed: ${res.status}`)
    await new Promise((resolve) => setTimeout(resolve, 1200))
  }
  throw new Error("Geocode rate limited")
}

async function geocode(location: string): Promise<{ lng: number; lat: number } | null> {
  const key = normalizeName(location)
  if (geocodeCache.has(key)) return geocodeCache.get(key) ?? null

  const url = new URL("https://nominatim.openstreetmap.org/search")
  url.searchParams.set("q", location)
  url.searchParams.set("format", "jsonv2")
  url.searchParams.set("limit", "1")
  // Campus bounding box: west,south,east,north.
  url.searchParams.set("viewbox", "-72.545,42.380,-72.510,42.400")
  url.searchParams.set("bounded", "1")

  try {
    const result = await nominatim(url)
    geocodeCache.set(key, result)
    return result
  } catch {
    return null
  }
}

/**
 * Turn the day's located events into an ordered stop list: start at the ILC,
 * then each class sorted by start time. Locations are matched against known
 * campus buildings first, then geocoded via Nominatim.
 */
async function eventsToStops(events: IcsEventLite[], signal: AbortSignal): Promise<Stop[]> {
  const located = events
    .filter((event) => event.location?.trim())
    .sort((a, b) => (a.startTime ?? "").localeCompare(b.startTime ?? ""))

  const stops: Stop[] = [START]
  for (const event of located) {
    if (signal.aborted) break
    const coords = lookupBuilding(event.location) ?? (await geocode(event.location))
    if (!coords) continue
    const prev = stops[stops.length - 1]
    if (Math.abs(prev.lng - coords.lng) < 1e-6 && Math.abs(prev.lat - coords.lat) < 1e-6) continue
    stops.push({
      label: lookupBuilding(event.location)?.label ?? event.location.trim(),
      lng: coords.lng,
      lat: coords.lat,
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

type RouteLeg = { minutes: number }

/**
 * Road-following walking route through the stops, in order. OSRM returns the
 * full geometry and duration per leg; legs share endpoints, so drop each joint
 * duplicate.
 */
async function fetchWalkingRoute(stops: Stop[]): Promise<{ line: [number, number][]; legs: RouteLeg[] }> {
  const legs = await Promise.all(
    stops.slice(1).map(async (_, i) => {
      const a = stops[i]
      const b = stops[i + 1]
      const url = `${ROUTING_BASE}/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`
      const res = await fetch(url)
      if (!res.ok) throw new Error(`Routing failed: ${res.status}`)
      const data = await res.json()
      const line = data?.routes?.[0]?.geometry?.coordinates
      if (!Array.isArray(line) || line.length < 2) throw new Error("No route returned")
      const seconds = data?.routes?.[0]?.legs?.[0]?.duration ?? 0
      return {
        line: line as [number, number][],
        minutes: Math.max(1, Math.round(seconds / 60)),
      }
    })
  )

  return {
    line: legs.reduce<[number, number][]>(
      (acc, leg) => acc.concat(acc.length ? leg.line.slice(1) : leg.line),
      []
    ),
    legs: legs.map(({ minutes }) => ({ minutes })),
  }
}

/**
 * Campus map showing the selected day's route. Stops come from the active
 * calendar's events on `date` (same `/api/schedules/:id/events` fetch the day
 * view uses); the walking route between them is drawn from keyless OSRM.
 */
export function RouteMap({
  scheduleId,
  date,
  revision = 0,
  className,
}: {
  scheduleId?: string
  date?: Date | null
  /** Bump to refetch after the calendar's events change. */
  revision?: number
  className?: string
}) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const markersRef = useRef<maplibregl.Marker[]>([])
  const legMarkersRef = useRef<maplibregl.Marker[]>([])
  const day = date ? localDay(date) : null
  const [loaded, setLoaded] = useState<{ scheduleId?: string; day?: string | null; stops: Stop[] }>({ stops: [] })
  const [styleReady, setStyleReady] = useState(false)
  // Ignore stops cached for a different calendar or day (e.g. after switching tabs/dates).
  const stops = useMemo(
    () => (loaded.scheduleId === scheduleId && loaded.day === day ? loaded.stops : []),
    [loaded, scheduleId, day]
  )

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
    })

    return () => {
      resize.disconnect()
      setStyleReady(false)
      mapRef.current = null
      map.remove()
    }
  }, [])

  // Redraw markers + route whenever the stop list changes.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !styleReady) return

    const source = map.getSource("route") as maplibregl.GeoJSONSource | undefined

    for (const marker of markersRef.current) marker.remove()
    markersRef.current = []
    for (const marker of legMarkersRef.current) marker.remove()
    legMarkersRef.current = []

    for (const stop of stops) {
      // Keep the label inside the map: stops east of center label leftward.
      const anchor = stop.lng > CAMPUS.lng ? "right" : "left"

      const el = document.createElement("div")
      el.className = `flex items-center gap-1.5 ${anchor === "right" ? "flex-row-reverse" : ""}`

      const dot = document.createElement("span")
      dot.className = cn(
        "block shrink-0 rounded-full border-2 bg-card shadow",
        stop.start ? "size-4 border-primary" : "size-3 border-foreground/70"
      )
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

    if (stops.length < 2) {
      source?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [] } })
      const only = stops[0]
      map.easeTo({ center: only ? [only.lng, only.lat] : [CAMPUS.lng, CAMPUS.lat], zoom: 16, duration: 500 })
      return
    }

    const bounds = new maplibregl.LngLatBounds()
    for (const stop of stops) bounds.extend([stop.lng, stop.lat])
    map.fitBounds(bounds, { padding: 64, duration: 500 })

    let cancelled = false
    // Draw nothing until the real walking route arrives — the source stays
    // empty on failure instead of falling back to straight lines.
    fetchWalkingRoute(stops)
      .then(({ line, legs }) => {
        if (cancelled) return
        source?.setData({
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: line },
        })

        // Walking time for each leg, labelled at the leg's midpoint.
        legs.forEach((leg, i) => {
          const a = stops[i]
          const b = stops[i + 1]
          if (leg.minutes <= 0) return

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
  }, [stops, styleReady])

  return (
    <div
      ref={container}
      className={cn(
        "relative min-h-80 overflow-hidden rounded-2xl border border-border bg-muted",
        className
      )}
      role="img"
      aria-label="Campus map showing today's route between calendar stops"
    />
  )
}
