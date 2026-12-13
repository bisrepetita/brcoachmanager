'use client'

import { useEffect, useState } from 'react'
import { auth } from '@/lib/firebase/auth'

export interface BusySlot {
  locationId: string
  start: Date
  end: Date
  /** Séance dont l'utilisateur est l'un des coachs */
  own: boolean
}

/** Occupation des lieux accessibles sur [start, end] (cf. /api/location-occupancy). */
export function useLocationOccupancy(start: Date | null, end: Date | null, enabled = true) {
  const [busy, setBusy] = useState<BusySlot[]>([])
  const [loading, setLoading] = useState(false)

  const startMs = start?.getTime() ?? null
  const endMs = end?.getTime() ?? null

  useEffect(() => {
    if (!enabled || startMs === null || endMs === null || endMs <= startMs) { setBusy([]); return }
    let cancelled = false
    setLoading(true)
    ;(async () => {
      try {
        const token = await auth.currentUser?.getIdToken()
        if (!token) return
        const res = await fetch('/api/location-occupancy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString() }),
        })
        const data = await res.json() as { busy?: { locationId: string; start: string; end: string; own: boolean }[] }
        if (!cancelled) {
          setBusy((data.busy ?? []).map(b => ({ ...b, start: new Date(b.start), end: new Date(b.end) })))
        }
      } catch (err) {
        console.error('[location-occupancy]', err)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [startMs, endMs, enabled])

  return { busy, loading }
}
