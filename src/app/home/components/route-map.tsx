"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import maplibregl from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"
import { cn } from "cn"
import { TRANSPORT, type TransportMode } from "@/lib"
import { fetchRoute } from "@/lib/routing"


const MAP_MODES = TRANSPORT.filter((t) => t.value !== "bus")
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


// Known UMass Amherst campus buildings. Worcester coords are approximate;
// the rest come from OSM/Nominatim.
const BUILDINGS: { keys: string[]; label: string; lng: number; lat: number }[] = [
  { keys: ["ilc", "integrated learning center"], label: "ILC", lng: -72.5259025, lat: 42.3910382 },
  { keys: ["isenberg", "isom"], label: "Isenberg", lng: -72.5248569, lat: 42.3868154 },
  { keys: ["worcester", "dining commons"], label: "Worcester Dining Commons", lng: -72.52377, lat: 42.39266 },
  { keys: ["morrill"], label: "Morrill Science Center", lng: -72.525248, lat: 42.391554 },
  { keys: ["lgrt", "life science laboratory", "life sciences laboratory"], label: "LGRT", lng: -72.5276631, lat: 42.3939219 },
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
    const res = await fetch(url, { headers: { Accept: "application/json" } })
    if (!res.ok) throw new Error(`Geocode failed: ${res.status}`)
    const hit = (await res.json())?.[0]
    const result = hit ? { lng: Number(hit.lon), lat: Number(hit.lat) } : null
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

function todayLocal() {
  const now = new Date()
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-")
}

/**
 * Road-following walking route through the stops, in order. OSRM returns the
 * full geometry per leg; legs share endpoints, so drop each joint duplicate.
 */

/**
 * Campus map showing today's route. Stops come from the active calendar's
 * events (same `/api/schedules/:id/events` fetch the day view uses); the
 * walking route between them is drawn from keyless OSRM.
 */
export function RouteMap({
  scheduleId,
  mode,
  onModeChange,
  className,
}: {
  scheduleId?: string
  mode: TransportMode
  onModeChange: (mode: TransportMode) => void
  className?: string
}) {
  const [minutes, setMinutes] = useState<{ key: string; value: number } | null>(null)
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const markersRef = useRef<maplibregl.Marker[]>([])
  const [loaded, setLoaded] = useState<{ scheduleId?: string; stops: Stop[] }>({ stops: [] })
  const [styleReady, setStyleReady] = useState(false)
  // Ignore stops cached for a different calendar (e.g. after switching tabs).
  const stops = useMemo(
    () => (loaded.scheduleId === scheduleId ? loaded.stops : []),
    [loaded, scheduleId]
  )

  useEffect(() => {
    if (!scheduleId) return

    const controller = new AbortController()
    const url = `/api/schedules/${encodeURIComponent(scheduleId)}/events?date=${todayLocal()}`
    void fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Failed to load calendar: ${response.status}`)
        const result = await response.json()
        return eventsToStops(result.events ?? [], controller.signal)
      })
      .then((next) => {
        if (!controller.signal.aborted) setLoaded({ scheduleId, stops: next })
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ scheduleId, stops: [] })
      })

    return () => controller.abort()
  }, [scheduleId])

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
    const key = `${mode}:${stops.map((s) => `${s.lng},${s.lat}`).join(";")}`
    // Clear the old mode's line, then draw nothing until the real route arrives.
    source?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [] } })
    fetchRoute(stops, mode)
      .then(({ coordinates, duration_s }) => {
        if (cancelled) return
        source?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } })
        setMinutes({ key, value: Math.max(1, Math.round(duration_s / 60)) })
      })
      .catch(() => {
        // Keep the map readable; the route line simply stays hidden.
      })

    return () => {
      cancelled = true
    }
  }, [stops, styleReady, mode])


  const routeKey = `${mode}:${stops.map((s) => `${s.lng},${s.lat}`).join(";")}`
  const total = minutes?.key === routeKey ? minutes.value : null

  return (
    <div className={cn("relative min-h-80 overflow-hidden rounded-2xl border border-border bg-muted", className)}>
      <div
        ref={container}
        className="absolute inset-0"
        role="img"
        aria-label="Campus map showing today's route between calendar stops"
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
    </div>
  )
}
