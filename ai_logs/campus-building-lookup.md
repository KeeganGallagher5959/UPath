# Add a fast campus building lookup for event locations

## Main takeaways

* Added `src/lib/buildings.ts` with a small hard-coded table of 16 UMass Amherst buildings and their coordinates.
* `normalizeName()` lowercases and strips punctuation so `"ILC 131"` or `"Worcester Dining Commons"` still match keys like `ilc` / `worcester`.
* `lookupBuilding()` does a substring match against the keys and returns the building, avoiding a network geocode when a known campus building is named.
* `walkMinutesBetween()` gives a rough walking estimate (78 m/min, 1.35x path factor, minimum 3 min) using the haversine distance from `routing.ts`.
* The day calendar and route map call `lookupBuilding()` first and only fall back to the API geocoder when nothing matches.

## Resource Usage

Tool and Model(s) Used: Claude Code + DeepSeek
Tokens Used & Dollar Equivalent (DeepSeek API): ~9,400 tokens ≈ $0.04

## Chat Log

**User:**

Write a lib that maps UMass building names from event locations to coordinates. It should be checked before the API geocoder so common buildings are instant and free. Also a helper for rough walking minutes between two coordinates. Type: `{ keys: string[]; label: string; lng: number; lat: number }`. Buildings: ILC, Isenberg, Worcester Dining Commons, Morrill, LGRT, Du Bois Library, Hasbrouck, Bartlett, Herter, Marcus, Machmer, Thompson, Furcolo, Goessmann, South College, Student Union.

**Claude Code (DeepSeek):**

Created `src/lib/buildings.ts`:

```ts
import { metersBetween } from "@/lib/routing"

export type Building = { keys: string[]; label: string; lng: number; lat: number }
/** Known UMass Amherst campus buildings. Checked first: instant and free. */
export const BUILDINGS: Building[] = [ /* 16 entries */ ]

export const normalizeName = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()

/** Best-effort building match for a free-text location like "ILC 131". */
export function lookupBuilding(location: string): Building | null {
  const has = normalizeName(location)
  if (!has) return null
  return BUILDINGS.find((b) => b.keys.some((key) => has.includes(key))) ?? null
}
```

`normalizeName` lowercases and replaces non-alphanumerics with spaces so `"ILC 131"` becomes `"ilc 131"`. `lookupBuilding` returns the first building whose key is a substring of the normalized location, or `null` so the caller can fall back to geocoding.

For walking time:

```ts
const WALK_M_PER_MIN = 78 // ~1.3 m/s
const PATH_FACTOR = 1.35 // straight-line -> walked path

export function walkMinutesBetween(a: { lng: number; lat: number }, b: { lng: number; lat: number }) {
  return Math.max(3, Math.round((metersBetween(a, b) * PATH_FACTOR) / WALK_M_PER_MIN))
}
```

**User:**

Confirm the coordinates are right for Worcester and LGRT.

**Claude Code (DeepSeek):**

They use the same coordinates as the building table in `route-map.tsx`: Worcester `(-72.5251071, 42.3932564)`, LGRT `(-72.5276631, 42.3939219)`. Kept them consistent so the map and the estimator agree.

---

> **Note on this transcript.** This chat log is a summary of the real session that Claude Code reconstructed afterward, it is not a verbatim export. Claude Code does not provide a way to export the exact chat history, and copy-pasting the raw session would have pulled in a large amount of Bash commands and other tool-call output. The summary keeps the substantive prompts, reasoning, and code while omitting that tool-call noise.
