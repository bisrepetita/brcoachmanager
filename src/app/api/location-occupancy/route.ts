import { NextRequest, NextResponse } from 'next/server'
import { Timestamp } from 'firebase-admin/firestore'
import { getAdminDb, getAdminAuth } from '@/lib/firebase/admin'
import { canUseLocation } from '@/lib/utils/location-access'
import type { Location } from '@/types'

// Occupation des lieux sur une plage : un coach ne peut pas lire les séances des autres coachs
// (Firestore rules), cette route Admin SDK lui renvoie seulement lieu + horaires — aucun détail
// (service, clients, coach) — pour les lieux auxquels il a accès. Sert à l'agenda (« Occupé ·
// lieu ») et au contrôle de disponibilité des lieux à la création de séance.
export async function POST(req: NextRequest) {
  const token = req.headers.get('authorization')?.replace('Bearer ', '')
  if (!token) return NextResponse.json({ error: 'Non authentifié' }, { status: 401 })

  let uid: string
  try {
    uid = (await getAdminAuth().verifyIdToken(token)).uid
  } catch {
    return NextResponse.json({ error: 'Token invalide' }, { status: 401 })
  }

  const { start, end } = (await req.json()) as { start?: string; end?: string }
  const startMs = start ? new Date(start).getTime() : NaN
  const endMs = end ? new Date(end).getTime() : NaN
  if (isNaN(startMs) || isNaN(endMs) || endMs <= startMs) {
    return NextResponse.json({ error: 'Plage invalide' }, { status: 400 })
  }
  // Garde-fou : une vue mois fait ~6 semaines
  if (endMs - startMs > 62 * 24 * 60 * 60 * 1000) {
    return NextResponse.json({ error: 'Plage trop longue' }, { status: 400 })
  }

  try {
    const adminDb = getAdminDb()
    const userSnap = await adminDb.collection('users').doc(uid).get()
    const roles = (userSnap.data()?.['roles'] as string[] | undefined) ?? []
    const isAdmin = roles.includes('admin')
    if (!isAdmin && !roles.includes('coach')) {
      return NextResponse.json({ error: 'Accès refusé' }, { status: 403 })
    }

    const locationsSnap = await adminDb.collection('locations').get()
    const accessible = new Set(
      locationsSnap.docs
        .filter(d => canUseLocation(d.data() as Location, uid, isAdmin))
        .map(d => d.id)
    )

    // On remonte 12h pour capter les séances commencées avant la plage et encore en cours
    const windowStart = Timestamp.fromMillis(startMs - 12 * 60 * 60 * 1000)
    const windowEnd = Timestamp.fromMillis(endMs)
    const [sessionsSnap, groupSessionsSnap] = await Promise.all([
      adminDb.collection('sessions').where('startAt', '>=', windowStart).where('startAt', '<', windowEnd).get(),
      adminDb.collection('groupSessions').where('startAt', '>=', windowStart).where('startAt', '<', windowEnd).get(),
    ])

    const busy: { locationId: string; start: string; end: string; own: boolean }[] = []
    for (const d of [...sessionsSnap.docs, ...groupSessionsSnap.docs]) {
      const s = d.data()
      if (s['status'] === 'cancelled') continue
      const locationId = s['locationId'] as string | undefined
      if (!locationId || !accessible.has(locationId)) continue
      const sStart = (s['startAt'] as Timestamp).toMillis()
      const sEnd = (s['endAt'] as Timestamp).toMillis()
      if (sEnd <= startMs || sStart >= endMs) continue
      busy.push({
        locationId,
        start: new Date(sStart).toISOString(),
        end: new Date(sEnd).toISOString(),
        own: ((s['coachIds'] as string[] | undefined) ?? []).includes(uid),
      })
    }

    return NextResponse.json({ busy })
  } catch (err) {
    console.error('[location-occupancy]', err)
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 })
  }
}
