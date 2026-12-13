import { metersBetween } from "@/lib/routing"

export type Building = { keys: string[]; label: string; lng: number; lat: number }

/** Known UMass Amherst campus buildings. Checked first: instant and free. */
export const BUILDINGS: Building[] = [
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

export const normalizeName = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()

/** Best-effort building match for a free-text location like "ILC 131". */
export function lookupBuilding(location: string): Building | null {
    const has = normalizeName(location)
    if (!has) return null
    return BUILDINGS.find((b) => b.keys.some((key) => has.includes(key))) ?? null
}

export function sameBuilding(a: string, b: string): boolean {
    const from = lookupBuilding(a)
    const to = lookupBuilding(b)
    if (from && to) return from.label === to.label
    if (!from || !to) return false
    return normalizeName(a) !== "" && normalizeName(a) === normalizeName(b)
}

const WALK_M_PER_MIN = 78 // ~1.3 m/s
const PATH_FACTOR = 1.35 // straight-line → walked path

/** Rough walking minutes between two points, from their real coordinates. */
export function walkMinutesBetween(a: { lng: number; lat: number }, b: { lng: number; lat: number }) {
    return Math.max(3, Math.round((metersBetween(a, b) * PATH_FACTOR) / WALK_M_PER_MIN))
}
