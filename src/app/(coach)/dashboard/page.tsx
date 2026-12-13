'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { format, addDays } from 'date-fns'
import { fr } from 'date-fns/locale'
import { orderBy, where, doc, updateDoc, serverTimestamp } from 'firebase/firestore'
import { Menu, ChevronRight, CalendarDays, CheckCircle2, Wallet, KeyRound, Check } from 'lucide-react'
import { useBurgerMenu } from '@/components/layout/BurgerMenu'
import { ClientPage, SectionTitle, EmptyCard } from '@/components/client/ClientPage'
import { C, card, arrowCircle, DateBox, Pill } from '@/components/client/ClientUI'
import { useAuth } from '@/lib/hooks/useAuth'
import { useCollection } from '@/lib/hooks/useCollection'
import { useSessions } from '@/lib/hooks/useSessions'
import { useGroupSessions } from '@/lib/hooks/useGroupSessions'
import { useVisibleClients } from '@/lib/hooks/useVisibleClients'
import { logActivity } from '@/lib/services/activity.service'
import { db } from '@/lib/firebase/firestore'
import type { Session, GroupSession, User, Client, PaymentStatus } from '@/types'

// Accueil coach/admin : prochaines séances, séances à clôturer, coachings (non indépendants)
// impayés et location de salle due. L'admin voit tout (filtre par coach sur les prochaines
// séances) ; un coach ne voit que ses propres séances et sa propre location de salle.
// Design « Chaleureux monochrome » (.client-theme).

const UPCOMING_PREVIEW = 6
const UPCOMING_DAYS = 30
const TO_CLOSE_PREVIEW = 4
const UNPAID_PREVIEW = 5
const UNPAID_STATUSES: PaymentStatus[] = ['payment_to_request', 'link_sent']

const chf = (n: number) => `${n.toFixed(2)} CHF`

function clientNames(ids: string[], clientMap: Map<string, Client>): string {
  return ids
    .map(id => { const c = clientMap.get(id); return c ? `${c.firstName} ${c.lastName}` : null })
    .filter(Boolean)
    .join(', ')
}

function coachNames(ids: string[], coachMap: Map<string, User>): string {
  return ids.map(id => coachMap.get(id)?.firstName).filter(Boolean).join(' & ')
}

// ─── Briques ────────────────────────────────────────────────────────────────

function BurgerButton() {
  const burger = useBurgerMenu()
  if (!burger) return null
  return (
    <button
      onClick={burger.open}
      aria-label="Menu"
      className="press-effect"
      style={{ width: 38, height: 38, borderRadius: 9999, border: 'none', background: '#E0E0DF', color: C.ink, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
    >
      <Menu size={18} />
    </button>
  )
}

function StatTile({ href, icon, value, label, dark }: {
  href: string
  icon: React.ReactNode
  value: string
  label: string
  dark?: boolean
}) {
  return (
    <Link
      href={href as never}
      className="press-effect"
      style={{
        ...card, padding: 14, display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0, textDecoration: 'none',
        background: dark ? C.charcoal : C.card, color: dark ? '#fff' : C.ink,
      }}
    >
      <span style={{ opacity: dark ? 0.85 : 0.6, display: 'flex' }}>{icon}</span>
      <span>
        <span style={{ display: 'block', fontSize: 20, fontWeight: 600, letterSpacing: '-0.02em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{value}</span>
        <span style={{ display: 'block', fontSize: 12, opacity: dark ? 0.75 : 1, color: dark ? undefined : C.muted, marginTop: 2 }}>{label}</span>
      </span>
    </Link>
  )
}

/** Ligne cliquable d'une carte-liste : bloc gauche, texte, élément droit, puis flèche — ou une
 *  action (bouton) placée hors du lien à la place de la flèche. */
function Row({ href, left, title, sub, right, action, divider }: {
  href: string
  left: React.ReactNode
  title: React.ReactNode
  sub?: React.ReactNode
  right?: React.ReactNode
  action?: React.ReactNode
  divider?: boolean
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, borderTop: divider ? `1px solid ${C.line}` : undefined }}>
      <Link
        href={href as never}
        style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', color: C.ink, textDecoration: 'none' }}
      >
        {left}
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 15, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
          {sub && <span style={{ display: 'block', fontSize: 13, color: C.muted, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</span>}
        </span>
        {right}
        {!action && <span style={{ ...arrowCircle, background: C.bg }}><ChevronRight size={15} /></span>}
      </Link>
      {action}
    </div>
  )
}

/** Bouton « Payé » en deux temps : 1er appui → « Confirmer », 2e appui → action. */
function MarkPaidButton({ onConfirm }: { onConfirm: () => Promise<void> }) {
  const [armed, setArmed] = useState(false)
  const [saving, setSaving] = useState(false)

  // Repasse au repos si le 2e appui ne vient pas
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 3000)
    return () => clearTimeout(t)
  }, [armed])

  async function handleClick() {
    if (!armed) { setArmed(true); return }
    setSaving(true)
    try {
      await onConfirm()
    } catch (err) {
      alert('Erreur : ' + String(err))
      setSaving(false)
      setArmed(false)
    }
  }

  return (
    <button
      onClick={handleClick}
      disabled={saving}
      className="press-effect"
      style={{
        height: 34, padding: '0 12px', borderRadius: 9999, flexShrink: 0, cursor: 'pointer', fontFamily: 'inherit',
        display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 600,
        border: armed ? 'none' : `1px solid ${C.border}`,
        background: armed ? C.green : 'transparent', color: armed ? '#fff' : C.ink, opacity: saving ? 0.5 : 1,
      }}
    >
      <Check size={14} />
      {saving ? '…' : armed ? 'Confirmer' : 'Payé'}
    </button>
  )
}

/** Pastilles de filtre par coach (« Tous », puis un par coach) — défilement horizontal. */
function CoachFilter({ coaches, value, onChange }: {
  coaches: User[]
  value: string | null
  onChange: (coachId: string | null) => void
}) {
  const chip = (active: boolean): React.CSSProperties => ({
    height: 34, padding: '0 14px', borderRadius: 9999, flexShrink: 0, cursor: 'pointer', fontFamily: 'inherit',
    display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap',
    border: active ? 'none' : `1px solid ${C.border}`, background: active ? C.charcoal : 'transparent', color: active ? '#fff' : C.ink,
  })
  return (
    <div className="no-scrollbar" style={{ display: 'flex', gap: 6, overflowX: 'auto', margin: '0 -20px', padding: '0 20px' }}>
      <button onClick={() => onChange(null)} style={chip(value === null)}>Tous</button>
      {coaches.map(c => (
        <button key={c.id} onClick={() => onChange(value === c.id ? null : c.id)} style={chip(value === c.id)}>
          <span style={{ width: 8, height: 8, borderRadius: 9999, background: c.color ?? C.graphite }} />
          {c.firstName}
        </button>
      ))}
    </div>
  )
}

function MoreLink({ href, onClick, children }: { href?: string; onClick?: () => void; children: React.ReactNode }) {
  const style: React.CSSProperties = {
    display: 'block', width: '100%', padding: '12px 0 2px', border: 'none', background: 'none', textAlign: 'center',
    fontSize: 14, fontWeight: 600, color: C.ink, textDecoration: 'none', cursor: 'pointer', fontFamily: 'inherit',
  }
  return (
    <div style={{ marginTop: 4, borderTop: `1px solid ${C.line}` }}>
      {href
        ? <Link href={href as never} style={style}>{children}</Link>
        : <button onClick={onClick} style={style}>{children}</button>}
    </div>
  )
}

// ─── Page ───────────────────────────────────────────────────────────────────

type UpcomingItem =
  | { kind: 'session'; start: Date; end: Date; session: Session }
  | { kind: 'group'; start: Date; end: Date; group: GroupSession }

function Dashboard() {
  const { user, isAdmin } = useAuth()
  const uid = user?.id
  const [showAllUnpaid, setShowAllUnpaid] = useState(false)
  const [showAllUpcoming, setShowAllUpcoming] = useState(false)
  const [coachFilter, setCoachFilter] = useState<string | null>(null)

  const today = useMemo(() => new Date(), [])
  const now = today.getTime()
  // On remonte 12h pour garder les séances en cours ; fenêtre de 30 jours à venir
  const upcomingStart = useMemo(() => new Date(now - 12 * 60 * 60 * 1000), [now])
  const upcomingEnd = useMemo(() => addDays(today, UPCOMING_DAYS), [today])

  const { sessions: upcomingSessions, loading: loadingUpcoming } = useSessions(upcomingStart, upcomingEnd)
  const { groupSessions: upcomingGroups } = useGroupSessions(upcomingStart, upcomingEnd)
  // Admin : requêtes globales. Coach : uniquement ses séances (les rules refusent les autres),
  // réparties ensuite côté client.
  const { data: adminPlanned } = useCollection<Session>('sessions', [where('status', '==', 'planned')], { enabled: isAdmin })
  const { data: adminDone } = useCollection<Session>('sessions', [where('status', '==', 'done')], { enabled: isAdmin })
  const { data: adminIndependent } = useCollection<Session>('sessions', [where('isIndependent', '==', true)], { enabled: isAdmin })
  const { data: mySessions } = useCollection<Session>(
    'sessions', uid ? [where('coachIds', 'array-contains', uid)] : [], { enabled: !isAdmin && !!uid }
  )
  const plannedSessions = useMemo(() => isAdmin ? adminPlanned : mySessions.filter(s => s.status === 'planned'), [isAdmin, adminPlanned, mySessions])
  const doneSessions = useMemo(() => isAdmin ? adminDone : mySessions.filter(s => s.status === 'done'), [isAdmin, adminDone, mySessions])
  const independentSessions = useMemo(() => isAdmin ? adminIndependent : mySessions.filter(s => s.isIndependent), [isAdmin, adminIndependent, mySessions])
  const { data: coaches } = useCollection<User>('users', [where('roles', 'array-contains', 'coach'), orderBy('firstName')])
  const { data: clients } = useVisibleClients('firstName')

  const coachMap = useMemo(() => new Map(coaches.map(c => [c.id, c])), [coaches])
  const clientMap = useMemo(() => new Map(clients.map(c => [c.id, c])), [clients])

  // Prochaines séances (individuelles + collectives, en cours comprises), filtrables par coach
  const activeCoaches = useMemo(() => coaches.filter(c => c.active !== false), [coaches])
  const upcomingItems = useMemo((): UpcomingItem[] => {
    const byCoach = (ids: string[] | undefined) => !coachFilter || (ids ?? []).includes(coachFilter)
    const items: UpcomingItem[] = [
      ...upcomingSessions
        .filter(s => s.status !== 'cancelled' && s.endAt.toMillis() > now && byCoach(s.coachIds))
        .map(s => ({ kind: 'session' as const, start: s.startAt.toDate(), end: s.endAt.toDate(), session: s })),
      ...upcomingGroups
        .filter(g => g.status !== 'cancelled' && g.endAt.toMillis() > now && byCoach(g.coachIds))
        .map(g => ({ kind: 'group' as const, start: g.startAt.toDate(), end: g.endAt.toDate(), group: g })),
    ]
    return items.sort((a, b) => a.start.getTime() - b.start.getTime())
  }, [upcomingSessions, upcomingGroups, coachFilter, now])
  const visibleUpcoming = showAllUpcoming ? upcomingItems : upcomingItems.slice(0, UPCOMING_PREVIEW)

  // Séances passées encore « planifiées » (même logique que /to-close), plus anciennes d'abord
  const toClose = useMemo(() =>
    plannedSessions
      .filter(s => s.endAt && s.endAt.toDate().getTime() <= now)
      .sort((a, b) => a.endAt.toMillis() - b.endAt.toMillis()),
  [plannedSessions, now])

  // Coachings clôturés, non indépendants, dont au moins un client n'a pas encore payé
  const unpaid = useMemo(() =>
    doneSessions
      .filter(s => !s.isIndependent && s.sessionType !== 'coach_training' && s.paymentStatus !== 'paid')
      .flatMap(s => {
        const dist = s.paymentDistribution ?? []
        const open = dist.filter(p => UNPAID_STATUSES.includes(p.paymentStatus ?? s.paymentStatus))
        if (dist.length === 0 && UNPAID_STATUSES.includes(s.paymentStatus)) {
          return [{ session: s, clientIds: s.clientIds ?? [], amount: null as number | null, linkSent: s.paymentStatus === 'link_sent' }]
        }
        if (open.length === 0) return []
        return [{
          session: s,
          clientIds: open.map(p => p.clientId),
          amount: open.reduce((sum, p) => sum + Math.max(0, (p.amountDue ?? 0) - (p.amountPaid ?? 0)), 0),
          linkSent: open.every(p => (p.paymentStatus ?? s.paymentStatus) === 'link_sent'),
        }]
      })
      .sort((a, b) => a.session.startAt.toMillis() - b.session.startAt.toMillis()),
  [doneSessions])
  // Passe en « payé » les clients encore impayés de la séance (même logique que la fiche séance)
  async function markSessionPaid(s: Session, clientIds: string[]) {
    const dist = s.paymentDistribution ?? []
    const updated = dist.map(p =>
      clientIds.includes(p.clientId) && UNPAID_STATUSES.includes(p.paymentStatus ?? s.paymentStatus)
        ? { ...p, paymentStatus: 'paid' as const, amountPaid: p.amountDue }
        : p
    )
    const allSettled = updated.every(p => p.paymentStatus === 'paid' || p.paymentStatus === 'offered' || p.paymentStatus === 'credits')
    await updateDoc(doc(db, 'sessions', s.id), {
      paymentDistribution: updated,
      paymentStatus: allSettled ? 'paid' : s.paymentStatus,
      updatedAt: serverTimestamp(),
    })
    if (user) {
      logActivity({
        userId: user.id, userFirstName: user.firstName, userLastName: user.lastName, action: 'payment_updated',
        description: `Marqué payé (accueil) · ${clientNames(clientIds, clientMap) || 'clients'} · ${s.priceSnapshot?.serviceName ?? 'Séance'} · ${format(s.startAt.toDate(), 'd MMM yyyy', { locale: fr })}`,
        sessionId: s.id,
      })
    }
  }

  const unpaidTotal = useMemo(() => unpaid.reduce((sum, u) => sum + (u.amount ?? 0), 0), [unpaid])

  // Location de salle due : séances indépendantes déjà passées, part du coach encore « pending »
  const coachDebts = useMemo(() => {
    const byCoach = new Map<string, { amount: number; count: number }>()
    for (const s of independentSessions) {
      if (s.status === 'cancelled' || s.startAt.toMillis() > now) continue
      for (const e of s.roomRentalSnapshot ?? []) {
        if (e.status !== 'pending' || !(e.amountDueToCompany > 0)) continue
        if (!isAdmin && e.coachId !== uid) continue
        const cur = byCoach.get(e.coachId) ?? { amount: 0, count: 0 }
        byCoach.set(e.coachId, { amount: cur.amount + e.amountDueToCompany, count: cur.count + 1 })
      }
    }
    return [...byCoach.entries()]
      .map(([coachId, v]) => ({ coachId, coach: coachMap.get(coachId), ...v }))
      .sort((a, b) => b.amount - a.amount)
  }, [independentSessions, coachMap, now, isAdmin, uid])
  const debtTotal = useMemo(() => coachDebts.reduce((sum, d) => sum + d.amount, 0), [coachDebts])

  const visibleUnpaid = showAllUnpaid ? unpaid : unpaid.slice(0, UNPAID_PREVIEW)
  const dateLabel = format(today, 'EEEE d MMMM', { locale: fr })

  return (
    <ClientPage
      title={`Bonjour ${user?.firstName ?? ''}`.trim()}
      subtitle={dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1)}
      right={<BurgerButton />}
    >
      {/* Chiffres clés */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        <StatTile href="/to-close" dark icon={<CheckCircle2 size={18} />} value={String(toClose.length)} label="À clôturer" />
        <StatTile href="/history" icon={<Wallet size={18} />} value={`${Math.round(unpaidTotal)}.-`} label="Impayés" />
        <StatTile href={isAdmin ? '/admin/independent-tracking' : '/independent'} icon={<KeyRound size={18} />} value={`${Math.round(debtTotal)}.-`} label="Location due" />
      </div>

      {/* Prochaines séances */}
      <SectionTitle aside={`${UPCOMING_DAYS} prochains jours`}>Prochaines séances</SectionTitle>
      {isAdmin && activeCoaches.length > 1 && (
        <CoachFilter coaches={activeCoaches} value={coachFilter} onChange={c => { setCoachFilter(c); setShowAllUpcoming(false) }} />
      )}
      {loadingUpcoming ? (
        <div style={{ ...card, color: C.muted, fontSize: 14 }}>Chargement…</div>
      ) : upcomingItems.length === 0 ? (
        <EmptyCard icon={<CalendarDays size={20} />} title="Aucune séance à venir" text={coachFilter ? 'Rien de prévu pour ce coach.' : undefined} action={
          <Link href="/calendar" style={{ fontSize: 14, fontWeight: 600, color: C.ink }}>Ouvrir le calendrier</Link>
        } />
      ) : (
        <div style={{ ...card, paddingTop: 6, paddingBottom: upcomingItems.length > UPCOMING_PREVIEW ? 12 : 6 }}>
          {visibleUpcoming.map((item, i) => {
            const ongoing = item.start.getTime() <= now
            const hours = `${format(item.start, 'HH:mm')}–${format(item.end, 'HH:mm')}`
            if (item.kind === 'group') {
              const g = item.group
              const enrolled = (g.enrollments ?? []).filter(e => e.status === 'confirmed').length
              return (
                <Row
                  key={`g-${g.id}`}
                  href={`/manage-group-sessions/${g.id}`}
                  divider={i > 0}
                  left={<DateBox date={item.start} />}
                  title={g.title}
                  sub={[hours, coachNames(g.coachIds ?? [], coachMap), `${enrolled}/${g.maxParticipants} inscrits`].filter(Boolean).join(' · ')}
                  right={ongoing ? <Pill tone="green">En cours</Pill> : <Pill tone="neutral">Collectif</Pill>}
                />
              )
            }
            const s = item.session
            const names = clientNames(s.clientIds ?? [], clientMap)
            const status = ongoing ? <Pill tone="green">En cours</Pill>
              : s.isIndependent ? <Pill tone="neutral">Indép.</Pill>
              : null
            return (
              <Row
                key={`s-${s.id}`}
                href={`/sessions/${s.id}`}
                divider={i > 0}
                left={<DateBox date={item.start} />}
                title={s.priceSnapshot?.serviceName ?? 'Coaching'}
                sub={[hours, coachNames(s.coachIds ?? [], coachMap), names].filter(Boolean).join(' · ')}
                right={status}
              />
            )
          })}
          {upcomingItems.length > UPCOMING_PREVIEW && (
            <MoreLink onClick={() => setShowAllUpcoming(v => !v)}>
              {showAllUpcoming ? 'Réduire' : `Voir les ${upcomingItems.length} séances`}
            </MoreLink>
          )}
        </div>
      )}

      {/* À clôturer */}
      <SectionTitle aside={toClose.length > 0 ? `${toClose.length} séance${toClose.length > 1 ? 's' : ''}` : undefined}>
        À clôturer
      </SectionTitle>
      {toClose.length === 0 ? (
        <EmptyCard icon={<CheckCircle2 size={20} />} title="Tout est clôturé" />
      ) : (
        <div style={{ ...card, paddingTop: 6, paddingBottom: toClose.length > TO_CLOSE_PREVIEW ? 12 : 6 }}>
          {toClose.slice(0, TO_CLOSE_PREVIEW).map((s, i) => {
            const start = s.startAt.toDate()
            const days = Math.floor((now - start.getTime()) / 86_400_000)
            return (
              <Row
                key={s.id}
                href={`/sessions/${s.id}`}
                divider={i > 0}
                left={<DateBox date={start} />}
                title={s.priceSnapshot?.serviceName ?? 'Coaching'}
                sub={[format(start, 'HH:mm'), coachNames(s.coachIds ?? [], coachMap)].filter(Boolean).join(' · ')}
                right={<Pill tone={days >= 2 ? 'red' : 'amber'}>{days < 1 ? "Aujourd'hui" : `${days} j`}</Pill>}
              />
            )
          })}
          {toClose.length > TO_CLOSE_PREVIEW && (
            <MoreLink href="/to-close">Voir les {toClose.length} séances</MoreLink>
          )}
        </div>
      )}

      {/* Coachings impayés (hors indépendants) */}
      <SectionTitle aside={unpaid.length > 0 ? chf(unpaidTotal) : undefined}>Coachings impayés</SectionTitle>
      {unpaid.length === 0 ? (
        <EmptyCard icon={<Wallet size={20} />} title="Aucun impayé" text="Tous les coachings clôturés sont réglés." />
      ) : (
        <div style={{ ...card, paddingTop: 6, paddingBottom: unpaid.length > UNPAID_PREVIEW ? 12 : 6 }}>
          {visibleUnpaid.map((u, i) => (
            <Row
              key={u.session.id}
              href={`/sessions/${u.session.id}`}
              divider={i > 0}
              left={<DateBox date={u.session.startAt.toDate()} month />}
              title={clientNames(u.clientIds, clientMap) || u.session.priceSnapshot?.serviceName || 'Coaching'}
              sub={
                <>
                  <span style={{ color: u.linkSent ? C.muted : C.amber, fontWeight: 600 }}>{u.linkSent ? 'Lien envoyé' : 'À demander'}</span>
                  {[u.session.priceSnapshot?.serviceName, coachNames(u.session.coachIds ?? [], coachMap)].filter(Boolean).map(t => ` · ${t}`).join('')}
                </>
              }
              right={u.amount !== null && <span style={{ fontSize: 14, fontWeight: 600, flexShrink: 0, whiteSpace: 'nowrap' }}>{u.amount.toFixed(2)}</span>}
              action={<MarkPaidButton onConfirm={() => markSessionPaid(u.session, u.clientIds)} />}
            />
          ))}
          {unpaid.length > UNPAID_PREVIEW && (
            <MoreLink onClick={() => setShowAllUnpaid(v => !v)}>
              {showAllUnpaid ? 'Réduire' : `Voir les ${unpaid.length} coachings`}
            </MoreLink>
          )}
        </div>
      )}

      {/* Location de salle due — coach : sa propre dette uniquement */}
      {!isAdmin && (
        <>
          <SectionTitle>Ma location de salle</SectionTitle>
          {coachDebts.length === 0 ? (
            <EmptyCard icon={<KeyRound size={20} />} title="Rien à verser" text="Aucune location de salle en attente." />
          ) : (
            <div style={{ ...card, paddingTop: 6, paddingBottom: 6 }}>
              <Row
                href="/independent"
                left={<span style={{ ...arrowCircle, width: 40, height: 40, background: C.stone }}><KeyRound size={18} /></span>}
                title="À verser à Bis Repetita"
                sub={`${coachDebts[0]!.count} séance${coachDebts[0]!.count > 1 ? 's' : ''} en attente`}
                right={<span style={{ fontSize: 14, fontWeight: 600, flexShrink: 0 }}>{chf(debtTotal)}</span>}
              />
            </div>
          )}
        </>
      )}

      {/* Location de salle due par les coachs indépendants — admin */}
      {isAdmin && <SectionTitle aside={coachDebts.length > 0 ? chf(debtTotal) : undefined}>Coachs à encaisser</SectionTitle>}
      {!isAdmin ? null : coachDebts.length === 0 ? (
        <EmptyCard icon={<KeyRound size={20} />} title="Rien à encaisser" text="Aucune location de salle en attente." />
      ) : (
        <div style={{ ...card, paddingTop: 6, paddingBottom: 6 }}>
          {coachDebts.map((d, i) => (
            <Row
              key={d.coachId}
              href="/admin/independent-tracking"
              divider={i > 0}
              left={
                <span style={{
                  width: 40, height: 40, borderRadius: 9999, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: d.coach?.color ?? C.graphite, color: '#fff', fontSize: 14, fontWeight: 600,
                }}>
                  {(d.coach?.firstName?.[0] ?? '?').toUpperCase()}
                </span>
              }
              title={d.coach ? `${d.coach.firstName} ${d.coach.lastName}` : 'Coach inconnu'}
              sub={`${d.count} séance${d.count > 1 ? 's' : ''} en attente`}
              right={<span style={{ fontSize: 14, fontWeight: 600, flexShrink: 0 }}>{chf(d.amount)}</span>}
            />
          ))}
        </div>
      )}
    </ClientPage>
  )
}

export default function DashboardPage() {
  return (
    <div className="client-theme" style={{ minHeight: '100dvh' }}>
      <Dashboard />
    </div>
  )
}
