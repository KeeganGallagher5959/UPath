

import type { TransportMode } from "@/lib"


const ROUTED: Record<string, string> = { foot: "foot", bike: "bike", car: "car" }

export function routingBase(mode: TransportMode) {
    return `https://routing.openstreetmap.de/routed-${ROUTED[mode] ?? "foot"}/route/v1/driving`
}

export function startMode(saved: unknown): TransportMode {
    return saved === "bike" || saved === "car" ? saved : "foot"
}


export async function fetchRoute(
    stops: { lng: number; lat: number }[],
    mode: TransportMode
): Promise<{ coordinates: [number, number][]; duration_s: number }> {
    const base = routingBase(mode)
    const legs = await Promise.all(
        stops.slice(1).map(async (_, i) => {
            const a = stops[i]
            const b = stops[i + 1]
            const url = `${base}/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`
            const res = await fetch(url)
            if (!res.ok) throw new Error(`Routing failed: ${res.status}`)
            const route = (await res.json())?.routes?.[0]
            const line = route?.geometry?.coordinates
            if (!Array.isArray(line) || line.length < 2) throw new Error("No route returned")
            return { line: line as [number, number][], duration_s: Number(route.duration) || 0 }
        })
    )

    return {
        coordinates: legs.reduce<[number, number][]>(
            (acc, leg) => acc.concat(acc.length ? leg.line.slice(1) : leg.line),
            []
        ),
        duration_s: legs.reduce((sum, leg) => sum + leg.duration_s, 0),
    }
}