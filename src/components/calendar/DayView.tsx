'use client'

import { useMemo, useEffect, useState, useRef } from 'react'
import { isSameDay } from 'date-fns'
import { SessionBlock } from './SessionBlock'
import { layoutSessions } from './layoutSessions'
import { externalEventStyle } from './externalEventStyle'
import type { Session, User, Service } from '@/types'

const START_HOUR = 6
const TOTAL_HOURS = 16 // 06:00 → 22:00
const HOUR_PX = 64
const TOTAL_HEIGHT = TOTAL_HOURS * HOUR_PX
const HOURS = Array.from({ length: TOTAL_HOURS + 1 }, (_, i) => START_HOUR + i)

function toTopPx(date: Date): number {
  return (date.getHours() * 60 + date.getMinutes() - START_HOUR * 60) * (HOUR_PX / 60)
}

// tone : 'google' (agenda Google, défaut) ou 'busy' (lieu occupé par une séance d'un autre coach
// ou bloqué par l'admin — affiché sans détail)
interface ExternalEvent { uid: string; title: string; start: string; end: string; tone?: 'google' | 'busy' }

interface Props {
  date: Date
  sessions: Session[]
  coachMap: Map<string, User>
  serviceMap: Map<string, Service>
  externalEvents?: ExternalEvent[]
  onSessionClick: (session: Session) => void
  onSlotClick: (hour: number) => void
}

export function DayView({ date, sessions, coachMap, serviceMap, externalEvents = [], onSessionClick, onSlotClick }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [nowPx, setNowPx] = useState<number | null>(null)

  const daySessions = useMemo(
    () => sessions.filter((s) => isSameDay(s.startAt.toDate(), date)),
    [sessions, date]
  )

  const laid = useMemo(() => layoutSessions(daySessions, 'day'), [daySessions])

  // Current time indicator
  useEffect(() => {
    function update() {
      const now = new Date()
      if (isSameDay(now, date)) {
        const px = toTopPx(now)
        setNowPx(px >= 0 && px <= TOTAL_HEIGHT ? px : null)
      } else {
        setNowPx(null)
      }
    }
    update()
    const timer = setInterval(update, 30000)
    return () => clearInterval(timer)
  }, [date])

  // Scroll to current time (or 8h) on mount
  useEffect(() => {
    if (!scrollRef.current) return
    const now = new Date()
    const targetPx = isSameDay(now, date)
      ? Math.max(0, toTopPx(now) - 80)
      : (8 - START_HOUR) * HOUR_PX
    scrollRef.current.scrollTop = targetPx
  }, [date])

  return (
    <div ref={scrollRef} className="overflow-y-auto flex-1">
      <div className="flex" style={{ height: TOTAL_HEIGHT }}>
        {/* Time labels */}
        <div className="shrink-0 w-12 relative select-none" style={{ height: TOTAL_HEIGHT }}>
          {HOURS.map((h) => (
            <div
              key={h}
              className="absolute right-2 text-[10px] leading-none"
              style={{ top: (h - START_HOUR) * HOUR_PX - 6, color: '#A09890' }}
            >
              {String(h).padStart(2, '0')}
            </div>
          ))}
        </div>

        {/* Grid */}
        <div className="flex-1 relative border-l border-[var(--color-border)]" style={{ height: TOTAL_HEIGHT }}>
          {/* Hour lines */}
          {HOURS.map((h) => (
            <div
              key={h}
              className="absolute inset-x-0 border-t"
              style={{ top: (h - START_HOUR) * HOUR_PX, borderColor: '#E5E1DA' }}
            />
          ))}

          {/* Half-hour lines (dashed) */}
          {Array.from({ length: TOTAL_HOURS }, (_, i) => (
            <div
              key={`half-${i}`}
              className="absolute inset-x-0 border-t border-dashed"
              style={{ top: (i + 0.5) * HOUR_PX, borderColor: '#F0EDE8' }}
            />
          ))}

          {/* Tap slots (create session) */}
          {Array.from({ length: TOTAL_HOURS }, (_, i) => (
            <button
              key={`slot-${i}`}
              className="absolute inset-x-0 hover:bg-[#F0EDE8]/50 transition-colors"
              style={{ top: i * HOUR_PX, height: HOUR_PX }}
              onClick={() => onSlotClick(START_HOUR + i)}
            />
          ))}

          {/* Current time */}
          {nowPx !== null && (
            <div className="absolute inset-x-0 z-20 flex items-center pointer-events-none" style={{ top: nowPx }}>
              <div className="w-2 h-2 rounded-full bg-red-500 -ml-1 shrink-0" />
              <div className="flex-1 h-px bg-red-500" />
            </div>
          )}

          {/* Événements Google Calendar */}
          {externalEvents.filter(e => isSameDay(new Date(e.start), date)).map(e => {
            const s = new Date(e.start), en = new Date(e.end)
            const top = toTopPx(s), height = Math.max(24, (en.getTime() - s.getTime()) / 60000 * (HOUR_PX / 60))
            return (
              <div key={e.uid} className="absolute z-5 pointer-events-none" style={{ top, height, right: 2, left: 2 }}>
                <div style={{ position: 'absolute', inset: 0, borderRadius: 6, ...externalEventStyle(e.tone).box, padding: '2px 6px', overflow: 'hidden' }}>
                  <p style={{ fontSize: 11, color: externalEventStyle(e.tone).text, fontWeight: 600, margin: 0, lineHeight: 1.3 }}>{e.title}</p>
                </div>
              </div>
            )
          })}

          {/* Sessions */}
          {laid.map(({ session, top, height, col, numCols }) => {
            const coachColor = session.coachIds[0] ? (coachMap.get(session.coachIds[0])?.color ?? '#6366F1') : '#6366F1'
            const serviceName = serviceMap.get(session.serviceId)?.name ?? session.priceSnapshot?.serviceName ?? ''
            return (
              <div key={session.id} className="absolute inset-x-1 z-10 pointer-events-none" style={{ top, height }}>
                <SessionBlock
                  session={session}
                  coachColor={coachColor}
                  serviceName={serviceName}
                  totalCols={numCols}
                  colIndex={col}
                  compact={height < 44}
                  onClick={() => onSessionClick(session)}
                />
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
