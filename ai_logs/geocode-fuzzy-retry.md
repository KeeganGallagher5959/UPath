# Add fuzzy retries to campus geocoding

## Main takeaways

* Added `geocodeFuzzy()` in `src/lib/ors.ts` to retry the Pelias geocoder with shorter prefixes of the place name.
* Full class locations like "Isenberg School of Management" often do not match OSM names exactly; dropping trailing words ("Isenberg School of", "Isenberg School", "Isenberg") finds the building.
* Reuses the existing `geocode()` call, which already biases results to a 3 km circle around campus.
* Used by `POST /api/locations` when a user enters a new location name.

## Resource Usage

Tool and Model(s) Used: Claude Code + DeepSeek
Tokens Used & Dollar Equivalent (DeepSeek API): ~7,600 tokens ≈ $0.03

## Chat Log

**User:**

My geocoder fails on long building names like "Isenberg School of Management" because OSM has shorter names. Can you add a fuzzy version that tries shorter prefixes? Keep the existing `geocode()` and bias around campus.

**Claude Code (DeepSeek):**

Add this to `src/lib/ors.ts`:

```ts
/**
 * geocode() with retries: "Isenberg School of Management" -> "Isenberg School of"
 * -> "Isenberg School" -> "Isenberg". Campus buildings in OSM often have short names.
 */
export async function geocodeFuzzy(text: string): Promise<Geocoded | null> {
  const words = text.trim().split(/\s+/);
  for (let n = words.length; n >= 1; n--) {
    const hit = await geocode(words.slice(0, n).join(" "));
    if (hit) return hit;
  }
  return null;
}
```

Each iteration uses a shorter prefix of the original words, so the full string is tried first and `"Isenberg"` last. The existing `geocode()` already sets the campus focus point and 3 km boundary circle.

**User:**

Good. Any case where it loops too much?

**Claude Code (DeepSeek):**

Worst case it makes one request per word. Class locations are short, so that's a handful of requests. Note `geocode()` throws on non-OK responses, so a failed prefix request bubbles up rather than falling through to shorter prefixes; if you want it to keep shortening on errors we'd wrap the call in try/catch. As written it retries only when the geocoder returns no match.

---

> **Note on this transcript.** This chat log is a summary of the real session that Claude Code reconstructed afterward, it is not a verbatim export. Claude Code does not provide a way to export the exact chat history, and copy-pasting the raw session would have pulled in a large amount of Bash commands and other tool-call output. The summary keeps the substantive prompts, reasoning, and code while omitting that tool-call noise.
