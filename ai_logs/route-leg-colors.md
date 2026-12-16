# Colour map route legs by destination event, and fade later legs

## Main takeaways

* Split the single ORS route line into one slice per leg (`legSlices` in `route-map.tsx`) so each leg can be drawn with its destination event's colour.
* Snapped each stop to its nearest vertex on the ORS line (ORS passes through every waypoint), then built a `LineString` feature per leg.
* Added `legStyle()`: for today, the first (next) leg is the focal point (width 6, opacity 1) and later legs fade by 0.22 each down to a floor of 0.3; other days keep every leg at width 5 / opacity 1.
* Emitted features last-to-first (`.reverse()`) because MapLibre paints in array order, so the first leg stays on top where legs overlap.
* Applied the same opacity to the per-leg time markers.

## Resource Usage

Tool and Model(s) Used: Claude Code + DeepSeek
Tokens Used & Dollar Equivalent (DeepSeek API): ~11,300 tokens ≈ $0.05

## Chat Log

**User:**

Make each leg of the route line the colour of the event it leads to. The route comes back from ORS as one big LineString and the stops are waypoints on it. Also for today only, fade the later legs so the next leg stands out.

**Claude Code (DeepSeek):**

Add a `legSlices` helper and use a `FeatureCollection` source:

```ts
function legSlices(coords: [number, number][], stops: Stop[]) {
  const nearest = (stop: Stop) => {
    let best = 0
    let bestD = Infinity
    for (let i = 0; i < coords.length; i++) {
      const d = (coords[i][0] - stop.lng) ** 2 + (coords[i][1] - stop.lat) ** 2
      if (d < bestD) { bestD = d; best = i }
    }
    return best
  }
  const at = stops.map(nearest)
  const slices: { coordinates: [number, number][]; color: string }[] = []
  for (let i = 0; i < stops.length - 1; i++) {
    const from = at[i]
    const to = Math.max(at[i + 1], from + 1)
    if (coords[to]) {
      slices.push({ coordinates: coords.slice(from, to + 1), color: stops[i + 1].color ?? "#3b82f6" })
    }
  }
  return slices
}
```

Then for the fade:

```ts
function legStyle(index: number, isToday: boolean) {
  if (!isToday) return { opacity: 1, width: 5 }
  return { opacity: Math.max(0.3, 1 - index * 0.22), width: index === 0 ? 6 : 4.5 }
}
```

**User:**

The later legs are drawing over the first one where they overlap. Can you fix the order?

**Claude Code (DeepSeek):**

MapLibre paints features in array order (last on top). Reverse the features before `setData`:

```ts
features: legSlices(coordinates, stops)
  .map((slice, index): GeoJSON.Feature<GeoJSON.LineString> => ({
    type: "Feature",
    properties: { color: slice.color, ...legStyle(index, isToday) },
    geometry: { type: "LineString", coordinates: slice.coordinates },
  }))
  .reverse(),
```

Then wire `opacity` and `width` into the line's paint expressions, and set the same opacity on the leg time markers.

**User:**

Also make sure the effect re-runs when the day changes.

**Claude Code (DeepSeek):**

Added `isToday` to the dependency array of the route-drawing effect.

---

> **Note on this transcript.** This chat log is a summary of the real session that Claude Code reconstructed afterward, it is not a verbatim export. Claude Code does not provide a way to export the exact chat history, and copy-pasting the raw session would have pulled in a large amount of Bash commands and other tool-call output. The summary keeps the substantive prompts, reasoning, and code while omitting that tool-call noise.
