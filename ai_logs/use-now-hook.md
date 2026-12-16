# Add a `useNowMinutes` hook for live time-of-day

## Main takeaways

* Added `src/lib/use-now.ts`: a client-only hook that returns minutes since local midnight and recomputes it every 60 seconds with `setInterval`.
* Starts as `null` and only fills in after mount, so nothing time-dependent runs during server prerender (avoids React hydration mismatches).
* Cleans up the interval on unmount so it does not leak between tab/date switches.
* Used by the day calendar and the route map to decide which classes have been missed and to keep "now" fresh without re-rendering the whole page.

## Resource Usage

Tool and Model(s) Used: Claude Code + DeepSeek
Tokens Used & Dollar Equivalent (DeepSeek API): ~6,800 tokens ≈ $0.02

## Chat Log

**User:**

Add a small hook that gives me the current time in minutes since midnight and updates every minute. I use it in the day calendar and route map to know which classes are missed. It should be safe with Next.js prerender.

**Claude Code (DeepSeek):**

I'll create `src/lib/use-now.ts` with a `"use client"` directive:

```ts
"use client"
import { useEffect, useState } from "react"

/**
 * Minutes since local midnight, refreshed every minute.
 * Null until mounted, so nothing time-dependent runs during prerender.
 */
export function useNowMinutes(): number | null {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    const tick = () => {
      const d = new Date()
      setNow(d.getHours() * 60 + d.getMinutes())
    }
    tick()
    const id = setInterval(tick, 60_000)
    return () => clearInterval(id)
  }, [])
  return now
}
```

The `null` initial value is the important part: the server renders `null`, the first client render also uses `null`, and only the effect sets the real value, so hydration matches.

**User:**

Looks good. Does it need anything else?

**Claude Code (DeepSeek):**

No. The cleanup `return () => clearInterval(id)` handles unmounts. Callers should guard on `nowMin !== null` before filtering classes, which the day calendar and route map already do.

---

> **Note on this transcript.** This chat log is a summary of the real session that Claude Code reconstructed afterward, it is not a verbatim export. Claude Code does not provide a way to export the exact chat history, and copy-pasting the raw session would have pulled in a large amount of Bash commands and other tool-call output. The summary keeps the substantive prompts, reasoning, and code while omitting that tool-call noise.
