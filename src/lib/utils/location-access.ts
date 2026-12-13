import type { Location, LocationBlock } from '@/types'

/** Le coach peut-il choisir ce lieu ? (vide/absent = tous les coachs ; l'admin voit tout) */
export function canUseLocation(
  loc: Pick<Location, 'assignedCoachIds'>,
  userId: string | undefined,
  isAdmin: boolean,
): boolean {
  if (!loc.assignedCoachIds || loc.assignedCoachIds.length === 0) return true
  if (isAdmin) return true
  return userId ? loc.assignedCoachIds.includes(userId) : false
}

export interface BlockOccurrence {
  key: string
  blockId: string
  locationId: string
  start: Date
  end: Date
  reason?: string
}

function parseDay(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y!, m! - 1, d!)
}

/** Lundi de la semaine (minuit local) — sert à compter les semaines d'une récurrence */
function mondayOf(day: Date): number {
  const d = new Date(day.getFullYear(), day.getMonth(), day.getDate())
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d.getTime()
}

function atTime(day: Date, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number)
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h!, m!, 0, 0)
}

/**
 * Développe les blocages en occurrences concrètes (une par lieu) qui chevauchent [start, end].
 * Calcul en heure locale du navigateur — les blocages sont saisis en heure locale.
 */
export function expandLocationBlocks(blocks: LocationBlock[], start: Date, end: Date): BlockOccurrence[] {
  const out: BlockOccurrence[] = []
  const rangeStart = start.getTime()
  const rangeEnd = end.getTime()
  for (const b of blocks) {
    const first = parseDay(b.date)
    const days: Date[] = []
    if (b.recurrence === 'weekly') {
      const until = b.untilDate ? parseDay(b.untilDate) : null
      const dow = new Set(b.daysOfWeek ?? [])
      const interval = Math.max(1, b.intervalWeeks ?? 1)
      const firstMonday = mondayOf(first)
      // Un jour avant le début de la plage : un blocage qui finit après minuit reste visible
      const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1)
      while (cursor.getTime() <= rangeEnd) {
        const weekIndex = Math.round((mondayOf(cursor) - firstMonday) / (7 * 86_400_000))
        if (cursor >= first && (!until || cursor <= until) && dow.has(cursor.getDay()) && weekIndex % interval === 0) {
          days.push(new Date(cursor))
        }
        cursor.setDate(cursor.getDate() + 1)
      }
    } else {
      days.push(first)
    }
    for (const day of days) {
      const s = atTime(day, b.startTime)
      const e = atTime(day, b.endTime)
      if (e <= s) e.setDate(e.getDate() + 1) // fin le lendemain (ex. 22:00 → 01:00)
      if (s.getTime() >= rangeEnd || e.getTime() <= rangeStart) continue
      for (const locationId of b.locationIds ?? []) {
        out.push({ key: `${b.id}_${locationId}_${s.getTime()}`, blockId: b.id, locationId, start: s, end: e, reason: b.reason })
      }
    }
  }
  return out
}
