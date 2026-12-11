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
