'use client'

import { useState, useMemo, useCallback, useEffect, useRef, useReducer } from 'react'
import { extendInfiniteRecurrences, extendInfiniteGroupSessionRecurrences } from '@/lib/services/recurrence.service'
import { sendNotification } from '@/lib/services/notification.service'
import { useRouter } from 'next/navigation'
import {
  format, startOfDay, startOfWeek, endOfWeek,
  startOfMonth, endOfMonth, addDays, addWeeks, addMonths,
  subDays, subWeeks, subMonths,
} from 'date-fns'
import { fr } from 'date-fns/locale'
import { orderBy, where, getDocs, query, collection, doc, updateDoc, Timestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase/firestore'
import { useAuth } from '@/lib/hooks/useAuth'
import { ChevronLeft, ChevronRight, Plus, RefreshCw, Users } from 'lucide-react'
import { TopBar, TopBarSpacer } from '@/components/layout/TopBar'
import { DayView } from '@/components/calendar/DayView'
import { WeekView } from '@/components/calendar/WeekView'
import { MonthView } from '@/components/calendar/MonthView'
import { useSessions } from '@/lib/hooks/useSessions'
import { useGroupSessions } from '@/lib/hooks/useGroupSessions'
import { useCollection } from '@/lib/hooks/useCollection'
import { useVisibleClients } from '@/lib/hooks/useVisibleClients'
import { useLocationOccupancy } from '@/lib/hooks/useLocationOccupancy'
import { canUseLocation, expandLocationBlocks } from '@/lib/utils/location-access'
import type { User, Service, Session, Client, ClientGroup, Location, LocationBlock } from '@/types'

type CalView = 'day' | 'week' | 'month'

// Height of the view-switcher bar (px) — must match the div below
const SWITCHER_H = 44

function getRange(view: CalView, anchor: Date): { start: Date; end: Date } {
  switch (view) {
    case 'day':
      return { start: startOfDay(anchor), end: new Date(startOfDay(anchor).getTime() + 86399999) }
    case 'week':
      return {
        start: startOfWeek(anchor, { weekStartsOn: 1 }),
        end: endOfWeek(anchor, { weekStartsOn: 1 }),
      }
    case 'month': {
      const ms = startOfMonth(anchor)
      const me = endOfMonth(anchor)
      return {
        start: startOfWeek(ms, { weekStartsOn: 1 }),
        end: endOfWeek(me, { weekStartsOn: 1 }),
      }
    }
  }
}

function getTitle(view: CalView, anchor: Date): string {
  switch (view) {
    case 'day':
      return format(anchor, 'EEEE d MMMM', { locale: fr })
    case 'week': {
      const ws = startOfWeek(anchor, { weekStartsOn: 1 })
      const we = endOfWeek(anchor, { weekStartsOn: 1 })
      return ws.getMonth() === we.getMonth()
        ? `${format(ws, 'd')}–${format(we, 'd MMM yyyy', { locale: fr })}`
        : `${format(ws, 'd MMM', { locale: fr })} – ${format(we, 'd MMM yyyy', { locale: fr })}`
    }
    case 'month':
      return format(anchor, 'MMMM yyyy', { locale: fr })
  }
}

function navigate(view: CalView, anchor: Date, dir: 1 | -1): Date {
  if (view === 'day') return dir === 1 ? addDays(anchor, 1) : subDays(anchor, 1)
  if (view === 'week') return dir === 1 ? addWeeks(anchor, 1) : subWeeks(anchor, 1)
  return dir === 1 ? addMonths(anchor, 1) : subMonths(anchor, 1)
}

export default function CalendarPage() {
  const router = useRouter()
  const { user, isAdmin } = useAuth()
  const [view, setView] = useState<CalView>(() => {
    if (typeof window === 'undefined') return 'week'
    return (sessionStorage.getItem('calView') as CalView) ?? 'week'
  })
  const [anchor, setAnchor] = useState(() => {
    if (typeof window === 'undefined') return startOfDay(new Date())
    const saved = sessionStorage.getItem('calAnchor')
    return saved ? startOfDay(new Date(saved)) : startOfDay(new Date())
  })

  useEffect(() => {
    sessionStorage.setItem('calAnchor', anchor.toISOString())
    sessionStorage.setItem('calView', view)
  }, [anchor, view])

  const range = useMemo(() => getRange(view, anchor), [view, anchor])
  const { sessions } = useSessions(range.start, range.end)
  const { groupSessions } = useGroupSessions(range.start, range.end)
  const { data: coaches } = useCollection<User>('users', [where('roles', 'array-contains', 'coach'), orderBy('firstName')])
  const { data: services } = useCollection<Service>('services', [orderBy('name')])
  const { data: clients } = useVisibleClients('firstName')
  const { data: groups } = useCollection<ClientGroup>('clientGroups', [orderBy('name')])

  const coachMap = useMemo(() => new Map(coaches.map((c) => [c.id, c])), [coaches])
  const baseServiceMap = useMemo(() => new Map(services.map((s) => [s.id, s])), [services])
  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients])
  const baseGroupMap = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups])

  // Séances collectives : projetées en objets Session "virtuels" pour être affichées dans
  // les mêmes vues (Day/Week/Month/SessionBlock) sans dupliquer leur logique de rendu.
  const groupSessionIds = useMemo(() => new Set(groupSessions.map((gs) => gs.id)), [groupSessions])

  const { virtualSessions, serviceMap, groupMap } = useMemo(() => {
    const svcMap = new Map(baseServiceMap)
    const grpMap = new Map(baseGroupMap)
    const virtuals: Session[] = groupSessions.map((gs) => {
      const confirmedCount = gs.enrollments.filter((e) => e.status !== 'cancelled').length
      const fakeId = `__group__${gs.id}`
      svcMap.set(fakeId, {
        id: fakeId,
        name: `${gs.title} (collectif)`,
        price: gs.price,
        pricingMode: 'per_person',
        independentRoomRentalPrice: 0,
        active: true,
      } as Service)
      grpMap.set(fakeId, {
        id: fakeId,
        name: `${confirmedCount}/${gs.maxParticipants} inscrits`,
        clientIds: [],
      } as unknown as ClientGroup)
      return {
        id: gs.id,
        coachIds: gs.coachIds,
        clientIds: new Array(confirmedCount).fill('_'),
        clientGroupId: fakeId,
        locationId: gs.locationId,
        serviceId: fakeId,
        startAt: gs.startAt,
        endAt: gs.endAt,
        isIndependent: false,
        status: gs.status,
        paymentStatus: 'payment_to_request',
        paymentDistribution: [],
        priceSnapshot: { serviceName: gs.title, basePrice: gs.price, pricingMode: 'per_person' },
        createdAt: gs.createdAt,
        updatedAt: gs.updatedAt,
      } as Session
    })
    return { virtualSessions: virtuals, serviceMap: svcMap, groupMap: grpMap }
  }, [groupSessions, baseServiceMap, baseGroupMap])

  // Événements Google Calendar
  const [externalEvents, setExternalEvents] = useState<{ uid: string; title: string; start: string; end: string }[]>([])
  const [gcalLoading, setGcalLoading] = useState(false)
  const [showGcal, setShowGcal] = useState(true)
  const [gcalRefreshCount, forceGcalRefresh] = useReducer(x => x + 1, 0)

  useEffect(() => {
    if (!user?.googleCalendarUrl || !user?.id) return
    setGcalLoading(true)
    import('firebase/auth').then(({ getAuth }) => {
      const auth = getAuth()
      return auth.currentUser?.getIdToken().then(token =>
        fetch('/api/ical-proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ url: user.googleCalendarUrl }),
        }).then(r => r.json()).then(data => {
          if (data.events) setExternalEvents(data.events)
        })
      )
    }).finally(() => setGcalLoading(false))
  }, [user?.googleCalendarUrl, user?.id, gcalRefreshCount])

  // Lieux. Coach : séances des autres coachs ET blocages posés par l'admin, affichés pareil
  // (« Occupé · lieu », sans détail) sur les lieux auxquels il a accès. Admin : il voit déjà toutes
  // les séances ; les blocages lui sont montrés comme des séances « Bloqué » cliquables.
  const { data: allLocations } = useCollection<Location>('locations', [orderBy('name')])
  const { data: locationBlocks } = useCollection<LocationBlock>('locationBlocks', [orderBy('date')])
  const { busy } = useLocationOccupancy(range.start, range.end, !!user && !isAdmin)
  const blockOccurrences = useMemo(
    () => expandLocationBlocks(locationBlocks, range.start, range.end),
    [locationBlocks, range]
  )

  const locationEvents = useMemo(() => {
    if (isAdmin) return []
    const accessible = new Map(
      allLocations.filter(l => l.active !== false && canUseLocation(l, user?.id, false)).map(l => [l.id, l.name])
    )
    // Créneaux occupés fusionnés par lieu (plusieurs séances/blocages simultanés = un seul bloc)
    const byLocation = new Map<string, { start: Date; end: Date }[]>()
    const add = (locationId: string, start: Date, end: Date) => {
      if (!accessible.has(locationId)) return
      byLocation.set(locationId, [...(byLocation.get(locationId) ?? []), { start, end }])
    }
    for (const b of busy) if (!b.own) add(b.locationId, b.start, b.end)
    for (const o of blockOccurrences) add(o.locationId, o.start, o.end)

    const events: { uid: string; title: string; start: string; end: string; tone: 'busy' }[] = []
    for (const [locationId, slots] of byLocation) {
      slots.sort((a, b) => a.start.getTime() - b.start.getTime())
      const merged: { start: Date; end: Date }[] = []
      for (const slot of slots) {
        const last = merged[merged.length - 1]
        if (last && slot.start < last.end) { if (slot.end > last.end) last.end = slot.end }
        else merged.push({ ...slot })
      }
      for (const m of merged) {
        events.push({ uid: `busy_${locationId}_${m.start.getTime()}`, title: `Occupé · ${accessible.get(locationId)}`, start: m.start.toISOString(), end: m.end.toISOString(), tone: 'busy' })
      }
    }
    return events
  }, [allLocations, blockOccurrences, busy, user?.id, isAdmin])

  const visibleExternalEvents = useMemo(() => {
    const google = !showGcal ? [] : externalEvents.filter(e => {
      const s = new Date(e.start)
      const en = new Date(e.end)
      return s < range.end && en > range.start
    })
    return [...locationEvents, ...google]
  }, [externalEvents, range, showGcal, locationEvents])

  // Admin : blocages projetés en séances virtuelles (même principe que les séances collectives)
  const BLOCK_COACH_ID = '__block__'
  const { blockSessions, blockServiceMap } = useMemo(() => {
    const svc = new Map<string, Service>()
    if (!isAdmin) return { blockSessions: [] as Session[], blockServiceMap: svc }
    const names = new Map(allLocations.map(l => [l.id, l.name]))
    const sessions = blockOccurrences.map(o => {
      const fakeId = `__block__${o.key}`
      svc.set(fakeId, {
        id: fakeId,
        name: `Bloqué · ${names.get(o.locationId) ?? 'Lieu'}${o.reason ? ` · ${o.reason}` : ''}`,
        price: 0, pricingMode: 'per_person', independentRoomRentalPrice: 0, active: true,
      } as Service)
      return {
        id: fakeId,
        coachIds: [BLOCK_COACH_ID],
        clientIds: [],
        locationId: o.locationId,
        serviceId: fakeId,
        startAt: Timestamp.fromDate(o.start),
        endAt: Timestamp.fromDate(o.end),
        isIndependent: false,
        status: 'planned',
        paymentStatus: 'offered',
        paymentDistribution: [],
        priceSnapshot: { serviceName: 'Blocage', basePrice: 0, pricingMode: 'per_person' },
      } as unknown as Session
    })
    return { blockSessions: sessions, blockServiceMap: svc }
  }, [isAdmin, allLocations, blockOccurrences])
  const blockIdBySession = useMemo(
    () => new Map(blockOccurrences.map(o => [`__block__${o.key}`, o.blockId])),
    [blockOccurrences]
  )

  // Prolonge les récurrences infinies si besoin (une fois par chargement de page)
  useEffect(() => {
    extendInfiniteRecurrences().catch(() => {})
    extendInfiniteGroupSessionRecurrences().catch(() => {})
  }, [])

  // Rappels J-1 : cherche les séances de demain sans reminderSentAt
  useEffect(() => {
    if (!user?.id) return
    const tomorrow = addDays(startOfDay(new Date()), 1)
    const dayAfter = addDays(tomorrow, 1)

    getDocs(query(
      collection(db, 'sessions'),
      where('coachIds', 'array-contains', user.id),
      where('status', '==', 'planned'),
      where('startAt', '>=', Timestamp.fromDate(tomorrow)),
      where('startAt', '<', Timestamp.fromDate(dayAfter)),
    )).then(async snap => {
      for (const d of snap.docs) {
        const data = d.data()
        if (data.reminderSentAt) continue
        const startDate = data.startAt.toDate()
        await sendNotification({
          userIds: data.coachIds as string[],
          title: 'Rappel séance demain',
          body: `${data.priceSnapshot?.serviceName ?? 'Séance'} · ${format(startDate, 'HH:mm', { locale: fr })}`,
          link: `/sessions/${d.id}`,
        })
        await updateDoc(doc(db, 'sessions', d.id), { reminderSentAt: Timestamp.now() })
      }
    }).catch(() => {})
  }, [user?.id])

  const handleSessionClick = useCallback((session: Session) => {
    const blockId = blockIdBySession.get(session.id)
    if (blockId) {
      router.push(`/admin/location-blocks?edit=${blockId}` as never)
    } else if (groupSessionIds.has(session.id)) {
      router.push(`/manage-group-sessions/${session.id}` as never)
    } else {
      router.push(`/sessions/${session.id}` as never)
    }
  }, [router, groupSessionIds, blockIdBySession])

  const handleDaySlotClick = useCallback((hour: number) => {
    const d = new Date(anchor)
    d.setHours(hour, 0, 0, 0)
    router.push(`/sessions/new?date=${d.toISOString()}` as never)
  }, [anchor, router])

  const handleWeekSlotClick = useCallback((date: Date, hour: number) => {
    const d = new Date(date)
    d.setHours(hour, 0, 0, 0)
    router.push(`/sessions/new?date=${d.toISOString()}` as never)
  }, [router])

  const handleDayClick = useCallback((day: Date) => {
    setAnchor(startOfDay(day))
    setView('day')
  }, [])

  // Filtre coachs (admin uniquement)
  const [visibleCoachIds, setVisibleCoachIds] = useState<Set<string> | null>(null) // null = tous
  const [showCoachFilter, setShowCoachFilter] = useState(false)

  const filteredSessions = useMemo(() => {
    const merged = [...sessions, ...virtualSessions]
    if (!isAdmin || !visibleCoachIds) return [...merged, ...blockSessions]
    return [...merged.filter(s => s.coachIds?.some(id => visibleCoachIds.has(id))), ...blockSessions]
  }, [sessions, virtualSessions, blockSessions, isAdmin, visibleCoachIds])

  // Maps étendues aux blocages (couleur sombre, libellé « Bloqué · lieu »)
  const viewCoachMap = useMemo(() => {
    if (blockSessions.length === 0) return coachMap
    const m = new Map(coachMap)
    m.set(BLOCK_COACH_ID, { id: BLOCK_COACH_ID, firstName: 'Blocage', lastName: '', color: '#1A1A18' } as User)
    return m
  }, [coachMap, blockSessions.length])
  const viewServiceMap = useMemo(() => {
    if (blockServiceMap.size === 0) return serviceMap
    return new Map([...serviceMap, ...blockServiceMap])
  }, [serviceMap, blockServiceMap])

  const [slideDir, setSlideDir] = useState<'left' | 'right'>('left')
  const [slideKey, setSlideKey] = useState(0)

  const navigateTo = useCallback((dir: 1 | -1) => {
    setSlideDir(dir === 1 ? 'left' : 'right')
    setSlideKey(k => k + 1)
    setAnchor(prev => startOfDay(navigate(view, prev, dir)))
  }, [view])

  const goToToday = useCallback(() => {
    const today = startOfDay(new Date())
    const currentRange = getRange(view, anchor)
    if (today >= currentRange.start && today <= currentRange.end) return
    const isFuture = today > anchor
    setSlideDir(isFuture ? 'left' : 'right')
    setSlideKey(k => k + 1)
    setAnchor(today)
  }, [view, anchor])

  const isOnToday = useMemo(() => {
    const today = startOfDay(new Date())
    const r = getRange(view, anchor)
    return today >= r.start && today <= r.end
  }, [view, anchor])

  const touchStartX = useRef<number | null>(null)
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null
  }, [])
  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    if (touchStartX.current === null) return
    const endX = e.changedTouches[0]?.clientX
    if (endX === undefined) return
    const delta = endX - touchStartX.current
    touchStartX.current = null
    if (Math.abs(delta) < 50) return
    navigateTo(delta < 0 ? 1 : -1)
  }, [navigateTo])

  const title = getTitle(view, anchor)

  // Calendar content height = viewport - topbar - switcher - bottomnav
  // Using CSS calc with CSS variables — always works regardless of Tailwind scanning
  const calendarContentStyle = {
    height: `calc(100dvh - var(--top-bar-height) - ${SWITCHER_H}px - var(--bottom-nav-height))`,
    overflow: 'hidden' as const,
    display: 'flex' as const,
    flexDirection: 'column' as const,
  }

  return (
    <>
      <TopBar
        title={
          <div className="flex items-center gap-1">
            <button onClick={() => navigateTo(-1)} className="p-1">
              <ChevronLeft size={18} style={{ color: '#7A7570' }} />
            </button>
            <button
              onClick={goToToday}
              className="text-[14px] font-semibold capitalize"
              style={{ minWidth: 150, textAlign: 'center', color: '#1A1A18' }}
            >
              {title}
            </button>
            <button onClick={() => navigateTo(1)} className="p-1">
              <ChevronRight size={18} style={{ color: '#7A7570' }} />
            </button>
          </div>
        }
        right={
          <div className="flex items-center gap-2">
            {user?.googleCalendarUrl && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <button onClick={() => setShowGcal(v => !v)}
                  style={{ display: 'flex', alignItems: 'center', gap: 4, height: 30, padding: '0 8px', borderRadius: 8, border: '1px solid', cursor: 'pointer', fontSize: 11, fontWeight: 600, background: showGcal ? 'rgba(66,133,244,0.1)' : '#fff', borderColor: showGcal ? '#4285F4' : '#E5E1DA', color: showGcal ? '#4285F4' : '#A09890' }}>
                  <div style={{ width: 8, height: 8, borderRadius: 2, background: showGcal ? '#4285F4' : '#E5E1DA', flexShrink: 0 }} />
                  Google
                </button>
                {showGcal && (
                  <button onClick={() => forceGcalRefresh()}
                    style={{ width: 30, height: 30, borderRadius: 8, border: '1px solid #E5E1DA', background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <RefreshCw size={13} color={gcalLoading ? '#A09890' : '#7A7570'} className={gcalLoading ? 'animate-spin' : ''} />
                  </button>
                )}
              </div>
            )}
            <button
              onClick={() => router.push('/sessions/new' as never)}
              style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: '#1A1A18', color: '#fff', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
            >
              <Plus size={18} />
            </button>
          </div>
        }
        noBorder
      />
      <TopBarSpacer />

      {/* View switcher */}
      <div
        className="sticky z-30 flex px-3 gap-1 border-b border-[var(--color-border)]"
        style={{
          top: 'var(--top-bar-height)',
          height: SWITCHER_H,
          alignItems: 'center',
          background: 'var(--color-surface)',
        }}
      >
        {(['day', 'week', 'month'] as CalView[]).map((v) => (
          <button
            key={v}
            onClick={() => setView(v)}
            className="flex-1 rounded-[6px] text-[12px] font-medium transition-colors"
            style={{
              height: 30,
              background: view === v ? '#1A1A18' : 'transparent',
              color: view === v ? '#FFFFFF' : '#7A7570',
            }}
          >
            {v === 'day' ? 'Jour' : v === 'week' ? 'Semaine' : 'Mois'}
          </button>
        ))}
        {!isOnToday && (
          <button onClick={goToToday}
            style={{ height: 30, padding: '0 10px', borderRadius: 6, border: '1px solid #E5E1DA', background: '#fff', fontSize: 12, fontWeight: 600, color: '#1A1A18', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}>
            Aujourd'hui
          </button>
        )}
        {isAdmin && (
          <button onClick={() => setShowCoachFilter(v => !v)}
            style={{ height: 30, width: 30, borderRadius: 6, border: '1px solid', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', background: showCoachFilter || visibleCoachIds ? '#1A1A18' : '#fff', borderColor: showCoachFilter || visibleCoachIds ? '#1A1A18' : '#E5E1DA' }}>
            <Users size={13} color={showCoachFilter || visibleCoachIds ? '#fff' : '#7A7570'} />
          </button>
        )}
      </div>

      {/* Panneau filtre coachs */}
      {isAdmin && showCoachFilter && (
        <div style={{ position: 'sticky', top: `calc(var(--top-bar-height) + ${SWITCHER_H}px)`, zIndex: 29, background: '#fff', borderBottom: '1px solid #E5E1DA', padding: '8px 12px', display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <button
            onClick={() => setVisibleCoachIds(null)}
            style={{ height: 26, padding: '0 10px', borderRadius: 6, border: '1px solid', fontSize: 11, fontWeight: 600, cursor: 'pointer', background: !visibleCoachIds ? '#1A1A18' : '#fff', borderColor: !visibleCoachIds ? '#1A1A18' : '#E5E1DA', color: !visibleCoachIds ? '#fff' : '#7A7570' }}>
            Tous
          </button>
          {coaches.map(c => {
            const checked = visibleCoachIds ? visibleCoachIds.has(c.id) : true
            return (
              <button key={c.id}
                onClick={() => {
                  setVisibleCoachIds(prev => {
                    const base = prev ?? new Set(coaches.map(x => x.id))
                    const next = new Set(base)
                    if (next.has(c.id)) { next.delete(c.id) } else { next.add(c.id) }
                    return next.size === coaches.length ? null : next
                  })
                }}
                style={{ height: 26, padding: '0 10px', borderRadius: 6, border: '1px solid', fontSize: 11, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, background: checked ? `${c.color}22` : '#fff', borderColor: checked ? c.color : '#E5E1DA', color: checked ? c.color : '#A09890' }}>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: checked ? c.color : '#E5E1DA', flexShrink: 0 }} />
                {c.firstName}
              </button>
            )
          })}
        </div>
      )}

      <style>{`
        @keyframes slideInLeft { from { transform: translateX(100%) } to { transform: translateX(0) } }
        @keyframes slideInRight { from { transform: translateX(-100%) } to { transform: translateX(0) } }
        .cal-slide-left { animation: slideInLeft 0.22s ease-out; }
        .cal-slide-right { animation: slideInRight 0.22s ease-out; }
      `}</style>

      {/* Calendar content — height calculated via CSS variables (not Tailwind arbitrary values) */}
      <div style={{ ...calendarContentStyle, overflow: 'hidden' }} onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
        <div key={slideKey} className={slideDir === 'left' ? 'cal-slide-left' : 'cal-slide-right'} style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
        {view === 'day' ? (
          <DayView
            date={anchor}
            sessions={filteredSessions}
            externalEvents={visibleExternalEvents}
            coachMap={viewCoachMap}
            serviceMap={viewServiceMap}
            onSessionClick={handleSessionClick}
            onSlotClick={handleDaySlotClick}
          />
        ) : view === 'week' ? (
          <WeekView
            anchor={anchor}
            sessions={filteredSessions}
            coachMap={viewCoachMap}
            serviceMap={viewServiceMap}
            clientMap={clientMap}
            groupMap={groupMap}
            externalEvents={visibleExternalEvents}
            onSessionClick={handleSessionClick}
            onDayClick={handleDayClick}
            onSlotClick={handleWeekSlotClick}
          />
        ) : (
          <MonthView
            anchor={anchor}
            sessions={filteredSessions}
            coachMap={viewCoachMap}
            serviceMap={viewServiceMap}
            onSessionClick={handleSessionClick}
            onDayClick={handleDayClick}
          />
        )}
        </div>
      </div>
    </>
  )
}
