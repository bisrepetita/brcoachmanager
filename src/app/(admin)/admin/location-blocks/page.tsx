'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { format } from 'date-fns'
import { fr } from 'date-fns/locale'
import { deleteField, orderBy } from 'firebase/firestore'
import { Plus, ArrowLeft, Ban, Pencil, Trash2, Repeat } from 'lucide-react'
import { useCollection } from '@/lib/hooks/useCollection'
import { updateDocById, deleteDocById } from '@/lib/services/crud.service'
import { TopBar, TopBarSpacer } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { FormField } from '@/components/ui/form-field'
import { EmptyState } from '@/components/shared/EmptyState'
import { ListSkeleton } from '@/components/shared/LoadingSkeleton'
import type { Location, LocationBlock } from '@/types'

// Lundi → dimanche (valeurs Date.getDay())
const WEEK_DAYS = [
  { value: 1, label: 'L' }, { value: 2, label: 'M' }, { value: 3, label: 'M' }, { value: 4, label: 'J' },
  { value: 5, label: 'V' }, { value: 6, label: 'S' }, { value: 0, label: 'D' },
] as const
const DAY_NAMES = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.']

function formatDay(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number)
  return format(new Date(y!, m! - 1, d!), 'EEE d MMM yyyy', { locale: fr })
}

function describe(b: LocationBlock): string {
  const hours = `${b.startTime}–${b.endTime}`
  if (b.recurrence !== 'weekly') return `${formatDay(b.date)} · ${hours}`
  const days = WEEK_DAYS.filter(d => b.daysOfWeek?.includes(d.value)).map(d => DAY_NAMES[d.value]).join(', ')
  const until = b.untilDate ? ` jusqu'au ${formatDay(b.untilDate)}` : ''
  const every = (b.intervalWeeks ?? 1) === 2 ? 'Un sur deux' : 'Chaque'
  return `${every} ${days} · ${hours} · dès le ${formatDay(b.date)}${until}`
}

/** Blocage terminé : date passée (une fois) ou fin de récurrence passée */
function isPast(b: LocationBlock, today: string): boolean {
  if (b.recurrence === 'weekly') return !!b.untilDate && b.untilDate < today
  return b.date < today
}

function chipStyle(active: boolean): React.CSSProperties {
  return {
    background: active ? '#1A1A18' : 'var(--color-surface)',
    color: active ? '#fff' : 'var(--color-text-primary)',
    borderColor: active ? '#1A1A18' : 'var(--color-border)',
  }
}

// Liste, modification et suppression des blocages — la création se fait depuis « Nouvelle
// séance » → Blocage (comme une séance ou un entraînement). ?edit=<id> ouvre directement un
// blocage (clic sur un blocage dans le calendrier admin).
function LocationBlocksContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { data: blocks, loading } = useCollection<LocationBlock>('locationBlocks', [orderBy('date')])
  const { data: allLocations } = useCollection<Location>('locations', [orderBy('name')])
  const locations = useMemo(() =>
    allLocations
      .filter(l => l.active !== false)
      .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.name.localeCompare(b.name)),
  [allLocations])
  const locationName = useMemo(() => new Map(allLocations.map(l => [l.id, l.name])), [allLocations])

  const today = format(new Date(), 'yyyy-MM-dd')
  const upcoming = blocks.filter(b => !isPast(b, today))
  const past = blocks.filter(b => isPast(b, today)).reverse()
  const [showPast, setShowPast] = useState(false)

  const [sheet, setSheet] = useState<'edit' | null>(null)
  const [editing, setEditing] = useState<LocationBlock | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [locationIds, setLocationIds] = useState<string[]>([])
  const [recurrence, setRecurrence] = useState<'none' | 'weekly'>('none')
  const [intervalWeeks, setIntervalWeeks] = useState(1)
  const [date, setDate] = useState(today)
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([])
  const [untilDate, setUntilDate] = useState('')
  const [startTime, setStartTime] = useState('08:00')
  const [endTime, setEndTime] = useState('12:00')
  const [reason, setReason] = useState('')

  function openCreate() {
    router.push('/sessions/new?mode=block' as never)
  }
  function openEdit(b: LocationBlock) {
    setEditing(b); setLocationIds(b.locationIds ?? []); setRecurrence(b.recurrence); setIntervalWeeks(b.intervalWeeks ?? 1); setDate(b.date)
    setDaysOfWeek(b.daysOfWeek ?? []); setUntilDate(b.untilDate ?? ''); setStartTime(b.startTime)
    setEndTime(b.endTime); setReason(b.reason ?? ''); setError(null); setSheet('edit')
  }
  function close() {
    setSheet(null); setEditing(null)
    if (searchParams.get('edit')) router.replace('/admin/location-blocks' as never)
  }

  // Ouverture directe depuis le calendrier
  const editParam = searchParams.get('edit')
  useEffect(() => {
    if (!editParam || sheet) return
    const b = blocks.find(x => x.id === editParam)
    if (b) openEdit(b)
  }, [editParam, blocks]) // eslint-disable-line react-hooks/exhaustive-deps

  function toggle<T>(list: T[], value: T): T[] {
    return list.includes(value) ? list.filter(v => v !== value) : [...list, value]
  }

  async function handleSave() {
    if (locationIds.length === 0) { setError('Choisis au moins un lieu.'); return }
    if (!date) { setError('La date est requise.'); return }
    if (!startTime || !endTime || startTime === endTime) { setError('Horaire invalide.'); return }
    if (recurrence === 'weekly' && daysOfWeek.length === 0) { setError('Choisis au moins un jour.'); return }
    if (recurrence === 'weekly' && untilDate && untilDate < date) { setError('La date de fin est avant la date de début.'); return }
    setSaving(true); setError(null)
    const weekly = recurrence === 'weekly'
    const data: Record<string, unknown> = {
      locationIds, recurrence, date, startTime, endTime,
      reason: reason.trim(),
      ...(weekly
        ? { daysOfWeek, intervalWeeks, untilDate: untilDate || null }
        : { daysOfWeek: deleteField(), intervalWeeks: deleteField(), untilDate: deleteField() }),
    }
    try {
      if (editing) await updateDocById('locationBlocks', editing.id, data)
      close()
    } catch (err) { setError((err as Error).message) }
    finally { setSaving(false) }
  }

  async function handleDelete(id: string) {
    await deleteDocById('locationBlocks', id)
    setConfirmDelete(null)
  }

  function renderRow(b: LocationBlock, muted?: boolean) {
    return (
      <div key={b.id} className="flex items-center gap-2 p-3 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface)]" style={{ opacity: muted ? 0.6 : 1 }}>
        {b.recurrence === 'weekly'
          ? <Repeat size={16} className="shrink-0" style={{ color: '#7A7570' }} />
          : <Ban size={16} className="shrink-0" style={{ color: '#7A7570' }} />}
        <div className="flex-1 min-w-0">
          <p className="text-[14px] font-medium text-[var(--color-text-primary)] truncate">
            {(b.locationIds ?? []).map(id => locationName.get(id) ?? 'Lieu supprimé').join(', ')}
          </p>
          <p className="text-[12px] text-[var(--color-text-tertiary)]">{describe(b)}</p>
          {b.reason && <p className="text-[12px] text-[var(--color-text-secondary)] truncate">{b.reason}</p>}
        </div>
        <div className="flex gap-1 shrink-0">
          <button onClick={() => openEdit(b)} className="p-2 rounded-[var(--radius-md)] hover:bg-[var(--color-surface-elevated)]">
            <Pencil size={14} style={{ color: '#7A7570' }} />
          </button>
          <button onClick={() => setConfirmDelete(b.id)} className="p-2 rounded-[var(--radius-md)] hover:bg-[var(--color-danger-bg)]">
            <Trash2 size={14} style={{ color: 'var(--color-danger)' }} />
          </button>
        </div>
      </div>
    )
  }

  return (
    <>
      <TopBar
        title="Blocages de lieux"
        left={<button onClick={() => router.back()}><ArrowLeft size={20} style={{ color: '#7A7570' }} /></button>}
        right={<Button size="icon-sm" onClick={openCreate}><Plus size={18} /></Button>}
      />
      <TopBarSpacer />

      {loading ? <ListSkeleton /> : blocks.length === 0 ? (
        <EmptyState
          icon={Ban}
          title="Aucun blocage"
          description="Rends un lieu indisponible sur un créneau, une fois ou chaque semaine, sans créer de séance."
          action={<Button onClick={openCreate}><Plus size={16} />Bloquer un créneau</Button>}
        />
      ) : (
        <div className="p-4 space-y-2">
          {upcoming.length === 0 && <p className="text-[13px] text-[var(--color-text-tertiary)] text-center py-4">Aucun blocage en cours ou à venir.</p>}
          {upcoming.map(b => renderRow(b))}
          {past.length > 0 && (
            <>
              <button onClick={() => setShowPast(v => !v)} className="w-full text-[13px] font-medium text-[var(--color-text-secondary)] py-3">
                {showPast ? 'Masquer' : 'Afficher'} les blocages passés ({past.length})
              </button>
              {showPast && past.map(b => renderRow(b, true))}
            </>
          )}
        </div>
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40" onClick={() => setConfirmDelete(null)} />
          <div className="relative bg-[var(--color-surface)] rounded-[var(--radius-card)] p-6 w-full max-w-sm" style={{ boxShadow: 'var(--shadow-card)' }}>
            <h3 className="text-[16px] font-semibold mb-2">Supprimer ce blocage ?</h3>
            <p className="text-[13px] text-[var(--color-text-secondary)] mb-4">Le lieu redeviendra disponible sur ces créneaux (toutes les occurrences).</p>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={() => setConfirmDelete(null)}>Annuler</Button>
              <Button variant="destructive" className="flex-1" onClick={() => handleDelete(confirmDelete)}>Supprimer</Button>
            </div>
          </div>
        </div>
      )}

      {sheet && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          <div className="absolute inset-0 bg-black/40" onClick={close} />
          <div className="relative bg-[var(--color-surface)] rounded-t-[20px] p-6 space-y-4 max-h-[90dvh] overflow-y-auto" style={{ boxShadow: 'var(--shadow-sheet)' }}>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-[17px] font-semibold">Modifier le blocage</h2>
              <button onClick={close} className="text-[13px] text-[var(--color-text-tertiary)]">Annuler</button>
            </div>

            <FormField label="Lieux" required>
              <div className="flex flex-wrap gap-1.5">
                {locations.map(l => (
                  <button key={l.id} type="button" onClick={() => setLocationIds(prev => toggle(prev, l.id))}
                    className="px-3 py-1.5 rounded-full border text-[12px] font-medium" style={chipStyle(locationIds.includes(l.id))}>
                    {l.name}
                  </button>
                ))}
              </div>
            </FormField>

            <FormField label="Fréquence">
              <div className="flex gap-2">
                {([
                  { rec: 'none', interval: 1, label: 'Une fois' },
                  { rec: 'weekly', interval: 1, label: 'Chaque semaine' },
                  { rec: 'weekly', interval: 2, label: 'Une sur deux' },
                ] as const).map(opt => {
                  const active = recurrence === opt.rec && (opt.rec === 'none' || intervalWeeks === opt.interval)
                  return (
                    <button key={opt.label} type="button" onClick={() => { setRecurrence(opt.rec); setIntervalWeeks(opt.interval) }}
                      className="flex-1 py-2 rounded-[var(--radius-md)] border text-[13px] font-medium" style={chipStyle(active)}>
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </FormField>

            {recurrence === 'weekly' && (
              <FormField label="Jours" required>
                <div className="flex gap-1.5">
                  {WEEK_DAYS.map(d => (
                    <button key={d.value} type="button" onClick={() => setDaysOfWeek(prev => toggle(prev, d.value))}
                      className="flex-1 h-9 rounded-full border text-[13px] font-semibold" style={chipStyle(daysOfWeek.includes(d.value))}>
                      {d.label}
                    </button>
                  ))}
                </div>
              </FormField>
            )}

            <div className="flex gap-3">
              <FormField label={recurrence === 'weekly' ? 'À partir du' : 'Date'} required className="flex-1">
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </FormField>
              {recurrence === 'weekly' && (
                <FormField label="Jusqu'au" hint="Vide = sans fin" className="flex-1">
                  <Input type="date" value={untilDate} onChange={(e) => setUntilDate(e.target.value)} />
                </FormField>
              )}
            </div>

            <div className="flex gap-3">
              <FormField label="De" required className="flex-1">
                <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
              </FormField>
              <FormField label="À" required className="flex-1">
                <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
              </FormField>
            </div>

            <FormField label="Motif" hint="Visible par les coachs dans leur agenda">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Travaux, événement, entretien…" />
            </FormField>

            {error && <p className="text-[13px] text-[var(--color-danger)]">{error}</p>}
            <Button size="lg" className="w-full" onClick={handleSave} loading={saving}>
              Enregistrer
            </Button>
            {editing && (
              <Button variant="outline" size="lg" className="w-full" onClick={() => { const id = editing.id; close(); setConfirmDelete(id) }}>
                <Trash2 size={16} />Supprimer le blocage
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  )
}

export default function LocationBlocksPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <LocationBlocksContent />
    </Suspense>
  )
}
