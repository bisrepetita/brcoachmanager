import type { Timestamp } from 'firebase/firestore'

// ─── Rôles ───────────────────────────────────────────────────────────────────

export type UserRole = 'admin' | 'coach' | 'client'

// ─── Utilisateur / Coach ─────────────────────────────────────────────────────

export interface User {
  id: string
  firstName: string
  lastName: string
  email: string
  phone?: string
  roles: UserRole[]
  active: boolean
  color: string
  fcmToken?: string | null
  googleCalendarUrl?: string
  icalSecret?: string
  createdAt: Timestamp
  updatedAt: Timestamp
}

// ─── Client ──────────────────────────────────────────────────────────────────

export interface Client {
  id: string
  firstName: string
  lastName: string
  email?: string
  phone?: string
  address?: string
  postalCode?: string
  city?: string
  additionalInfo?: string
  notesAdminOnly?: string
  sessionCredits: number
  visibleToCoachIds: string[]
  uid?: string
  hasEverBooked?: boolean
  activeSubscriptionId?: string
  // Parrainage : code personnel partagé par ce client (généré à la 1re demande), et pour un
  // filleul, son parrain (renseigné uniquement par /api/client-signup). Le filleul a droit à une
  // séance offerte tant que referralFreeSessionUsed n'est pas vrai (cf. lib/utils/referral).
  referralCode?: string
  referredByClientId?: string
  referredByName?: string
  referredAt?: Timestamp
  referralFreeSessionUsed?: boolean
  // Renseigné par l'admin quand le parrain de ce filleul a été récompensé (à la main)
  referralRewardedAt?: Timestamp
  createdAt: Timestamp
  updatedAt: Timestamp
}

// ─── Groupe de clients ────────────────────────────────────────────────────────

export interface ClientGroup {
  id: string
  name: string
  clientIds: string[]
  notes?: string
  createdAt: Timestamp
  updatedAt: Timestamp
}

// ─── Bâtiment ─────────────────────────────────────────────────────────────────
// Regroupe plusieurs Lieux au même endroit géographique (ex: Ring / Fitness 1 / Fitness 2
// sont 3 Lieux dans le même bâtiment Swiss Gun Center) — les instructions d'accès sont
// rattachées ici plutôt que sur chaque Lieu pour éviter de les dupliquer.

export interface Building {
  id: string
  name: string
  accessInstructions?: string
  photos?: string[] // data URLs compressées côté client, comme Service.imageUrl — pas d'hébergement
  createdAt: Timestamp
  updatedAt: Timestamp
}

// ─── Lieu ─────────────────────────────────────────────────────────────────────

export interface Location {
  id: string
  name: string
  address?: string
  notes?: string
  buildingId?: string
  active: boolean
  allowMultipleBookings: boolean
  maxSimultaneous: number
  allowCoachTraining?: boolean
  // Coachs pouvant choisir ce lieu (vide/absent = tous) — même logique que Service.assignedCoachIds
  assignedCoachIds?: string[]
  order?: number
  createdAt: Timestamp
  updatedAt: Timestamp
}

// ─── Blocage de lieu ──────────────────────────────────────────────────────────

// Créneau où un ou plusieurs lieux sont indisponibles, sans séance (posé par l'admin depuis
// « Nouvelle séance » → Blocage). Une seule fois (`date`) ou toutes les `intervalWeeks` semaines sur
// `daysOfWeek` à partir de `date`, jusqu'à `untilDate` incluse (absente = sans fin). Heures locales
// (Europe/Zurich), développées à l'affichage — pas de documents générés par occurrence.
export interface LocationBlock {
  id: string
  locationIds: string[]
  recurrence: 'none' | 'weekly'
  date: string // YYYY-MM-DD (jour du blocage, ou début de la récurrence)
  daysOfWeek?: number[] // 0 = dimanche … 6 = samedi (récurrence hebdomadaire)
  intervalWeeks?: number // 1 (défaut) = chaque semaine, 2 = toutes les deux semaines
  untilDate?: string | null // YYYY-MM-DD
  startTime: string // HH:mm
  endTime: string // HH:mm
  reason?: string
  createdAt: Timestamp
  updatedAt: Timestamp
}

// ─── Service ──────────────────────────────────────────────────────────────────

export type PricingMode = 'per_person' | 'split_between_group'

export interface Service {
  id: string
  name: string
  price: number
  pricingMode: PricingMode
  independentRoomRentalPrice: number
  active: boolean
  assignedCoachIds?: string[]
  isPublic?: boolean
  firstBookingFree?: boolean
  imageUrl?: string
  order?: number
  createdAt: Timestamp
  updatedAt: Timestamp
}

// ─── Récurrence ───────────────────────────────────────────────────────────────

export type RecurrenceFrequency = 'weekly' | 'biweekly' | 'monthly'

export interface RecurrenceRule {
  frequency: RecurrenceFrequency
  dayOfWeek: number
  startTime: string
  duration: number
  startDate: Timestamp
  endDate?: Timestamp
  count?: number
}

export interface Recurrence {
  id: string
  coachIds: string[]
  serviceId: string
  locationId: string
  clientIds: string[]
  clientGroupId?: string
  rule: RecurrenceRule
  createdAt: Timestamp
  updatedAt: Timestamp
}

// ─── Séance ───────────────────────────────────────────────────────────────────

export type SessionStatus = 'planned' | 'done' | 'cancelled'

export type PaymentStatus =
  | 'payment_to_request'
  | 'link_sent'
  | 'paid'
  | 'offered'
  | 'credits'
  | 'cancelled'

export interface PriceSnapshot {
  serviceName: string
  basePrice: number
  pricingMode: PricingMode
  customTotalPrice?: number
  customPricePerClient?: number
}

export interface ClientPayment {
  clientId: string
  amountDue: number
  amountPaid: number
  paymentStatus: PaymentStatus
  twintLink?: string
  payrexxTransactionId?: string
  paidAt?: Timestamp
  discountId?: string
  discountLabel?: string
  originalAmountDue?: number
}

export interface RoomRentalEntry {
  coachId: string
  amountDueToCompany: number
  status: 'pending' | 'paid' | 'waived'
  paidAt?: Timestamp
}

export type SessionType = 'standard' | 'coach_training'

export interface Session {
  id: string
  sessionType?: SessionType
  coachIds: string[]
  clientIds: string[]
  clientGroupId?: string
  locationId: string
  serviceId: string
  startAt: Timestamp
  endAt: Timestamp
  isIndependent: boolean
  recurrenceId?: string
  status: SessionStatus
  paymentStatus: PaymentStatus
  paymentDistribution: ClientPayment[]
  priceSnapshot: PriceSnapshot
  roomRentalSnapshot?: RoomRentalEntry[]
  sessionNote?: string
  offeredReason?: string
  whatsappMessageSentAt?: Timestamp
  reminderSentAt?: Timestamp
  createdAt: Timestamp
  updatedAt: Timestamp
  completedAt?: Timestamp
  cancelledAt?: Timestamp
}

// ─── Séance collective (auto-inscription client) ─────────────────────────────

export type GroupSessionStatus = 'planned' | 'done' | 'cancelled'

export type GroupSessionLevel = 'debutant' | 'intermediaire' | 'avance' | 'tous_niveaux'

export type GroupSessionEnrollmentStatus = 'pending_payment' | 'confirmed' | 'cancelled'

export interface GroupSessionEnrollment {
  // Identifiant stable de l'inscription — obligatoire pour un invité (pas de clientId), sert alors
  // à l'identifier pour l'annulation (voir admin-cancel-enrollment). Absent sur les inscriptions
  // client historiques, qui restent identifiées par clientId.
  id?: string
  // Absent pour un invité ajouté manuellement par le coach/admin (guestName renseigné à la place) —
  // ce participant n'a pas de fiche dans la collection `clients`.
  clientId?: string
  guestName?: string
  status: GroupSessionEnrollmentStatus
  amountDue: number
  amountPaid: number
  paymentStatus: PaymentStatus
  stripeCheckoutUrl?: string
  stripeSessionId?: string
  enrolledAt: Timestamp
  cancelledAt?: Timestamp
  paidAt?: Timestamp
  discountId?: string
  discountLabel?: string
  originalAmountDue?: number
  offeredReason?: string
  subscriptionId?: string
  // Inscription réglée avec 1 crédit d'un pack (paymentStatus 'credits', amountDue 0) :
  // `packCreditValue` = prix du pack / nombre de séances, figé au décompte — c'est ce montant que
  // les statistiques comptent dans le CA (reconnaissance du revenu à l'usage).
  clientPackId?: string
  packCreditValue?: number
  // Séance offerte au filleul d'un parrainage — rendue (referralFreeSessionUsed repasse à false)
  // si l'inscription est annulée.
  referralFreeSession?: boolean
  // Renseigné si cette inscription vient de l'import automatique des mails de réservation
  // ClassPass (voir src/lib/server/classpass-import.ts) — sert à afficher le badge "ClassPass".
  classPassBookingId?: string
}

export interface GroupSession {
  id: string
  title: string
  description?: string
  coachIds: string[]
  coachNames?: string[]
  locationId: string
  serviceId?: string
  startAt: Timestamp
  endAt: Timestamp
  // Dénormalisés depuis startAt au moment de la création (heure locale du navigateur) — évite
  // tout recalcul de jour/heure depuis le Timestamp côté serveur (Admin SDK tourne en UTC, pas
  // en Europe/Zurich), nécessaire pour matcher un créneau fixe d'abonnement de façon fiable.
  dayOfWeek?: number
  startTime?: string
  maxParticipants: number
  price: number
  level?: GroupSessionLevel
  status: GroupSessionStatus
  isPublic: boolean
  enrollments: GroupSessionEnrollment[]
  // clientId des inscriptions actives, dénormalisé pour les requêtes (cf. lib/server/group-session-enrollments)
  enrolledClientIds?: string[]
  recurrenceId?: string
  // Séance privée d'un groupe (ex. une société qui paie pour ses employés) : isPublic reste false,
  // la séance n'est visible et réservable que par les membres du groupe (voir PrivateGroup). `price`
  // est alors la participation payée par chaque participant (0 = entièrement pris en charge).
  privateGroupId?: string
  privateGroupName?: string
  sponsorAmount?: number
  sponsorPaymentStatus?: SponsorPaymentStatus
  createdBy: string
  createdAt: Timestamp
  updatedAt: Timestamp
  cancelledAt?: Timestamp
}

export type ClassPassImportStatus = 'matched' | 'unmatched' | 'error'

// Trace de chaque mail de réservation ClassPass traité par le webhook — sert d'abord à la
// déduplication (classPassBookingId, un mail peut être renvoyé par Mailgun), et garde un
// historique consultable même quand aucune séance correspondante n'est trouvée.
export interface ClassPassImport {
  id: string
  classPassBookingId: string
  memberName: string
  memberEmail: string
  serviceTitle: string
  parsedStartAt?: Timestamp
  status: ClassPassImportStatus
  groupSessionId?: string
  clientId?: string
  errorMessage?: string
  createdAt: Timestamp
}

export interface GroupSessionRecurrence {
  id: string
  title: string
  description?: string
  coachIds: string[]
  coachNames?: string[]
  locationId: string
  serviceId?: string
  maxParticipants: number
  price: number
  level?: GroupSessionLevel
  isPublic: boolean
  privateGroupId?: string
  privateGroupName?: string
  sponsorAmount?: number
  createdBy: string
  rule: RecurrenceRule
  createdAt: Timestamp
  updatedAt: Timestamp
}

// ─── Abonnements ────────────────────────────────────────────────────────────

export type SubscriptionDurationUnit = 'weeks' | 'months'

export interface SubscriptionFixedSlot {
  dayOfWeek: number // convention JS : 0=dimanche .. 6=samedi (comme RecurrenceRule.dayOfWeek)
  startTime: string // "HH:mm"
  serviceId: string
}

export interface SubscriptionPlan {
  id: string
  name: string
  description?: string
  durationValue: number
  durationUnit: SubscriptionDurationUnit
  serviceIds: string[]
  sessionsPerWeek: number
  fixedSlot?: SubscriptionFixedSlot
  price: number
  isPublic: boolean
  active: boolean
  // Offre temporaire : badge affiché au client et date de fin facultative (cf. lib/utils/limited-offer)
  limitedOffer?: boolean
  limitedOfferLabel?: string
  limitedOfferEndsAt?: Timestamp
  createdBy: string
  createdAt: Timestamp
  updatedAt: Timestamp
}

export interface ClientSubscriptionPlanSnapshot {
  name: string
  serviceIds: string[]
  sessionsPerWeek: number
  fixedSlot?: SubscriptionFixedSlot
  durationValue: number
  durationUnit: SubscriptionDurationUnit
  price: number
}

// 'pending_payment' : créé par l'achat en self-service, en attente de confirmation du webhook
// Stripe — jamais posé comme Client.activeSubscriptionId tant qu'il n'est pas passé à 'active'.
export type ClientSubscriptionStatus = 'pending_payment' | 'active' | 'cancelled'

export interface ClientSubscription {
  id: string
  clientId: string
  uid?: string
  planId: string
  planSnapshot: ClientSubscriptionPlanSnapshot
  startAt: Timestamp
  endAt: Timestamp
  status: ClientSubscriptionStatus
  paymentStatus: PaymentStatus
  amountDue: number
  amountPaid: number
  source: 'manual' | 'self_purchase'
  stripeCheckoutUrl?: string
  stripeSessionId?: string
  createdBy: string
  createdAt: Timestamp
  updatedAt: Timestamp
}

export interface SubscriptionConsumption {
  id: string
  clientId: string
  uid: string
  groupSessionId: string
  sessionStartAt: Timestamp
  consumedAt: Timestamp
}

// ─── Packs de séances ─────────────────────────────────────────────────────────
// Carnet de N séances à utiliser librement sur les séances collectives du Planning (services
// couverts), valable un temps limité. Acheté en ligne (Stripe) ou attribué à la main par l'admin.
// CA reconnu à l'usage (packCreditValue par séance) puis, à l'expiration, les crédits restants.

export interface PackPlan {
  id: string
  name: string
  description?: string
  sessionCount: number
  price: number
  validityValue: number
  validityUnit: SubscriptionDurationUnit
  serviceIds: string[]
  isPublic: boolean
  active: boolean
  // Offre temporaire : badge affiché au client et date de fin facultative (cf. lib/utils/limited-offer)
  limitedOffer?: boolean
  limitedOfferLabel?: string
  limitedOfferEndsAt?: Timestamp
  createdAt: Timestamp
  updatedAt: Timestamp
}

export interface ClientPackSnapshot {
  name: string
  sessionCount: number
  price: number
  validityValue: number
  validityUnit: SubscriptionDurationUnit
  serviceIds: string[]
}

// 'pending_payment' : achat en ligne en attente du webhook Stripe. 'exhausted' / 'expired' ne sont
// pas forcément écrits : un pack actif est "utilisable" si creditsRemaining > 0 et expiresAt > now.
export type ClientPackStatus = 'pending_payment' | 'active' | 'cancelled'

export interface ClientPack {
  id: string
  clientId: string
  uid?: string
  packPlanId: string
  packSnapshot: ClientPackSnapshot
  creditsTotal: number
  creditsRemaining: number
  purchasedAt: Timestamp
  expiresAt: Timestamp
  status: ClientPackStatus
  paymentStatus: PaymentStatus
  amountDue: number
  amountPaid: number
  source: 'manual' | 'self_purchase'
  stripeCheckoutUrl?: string
  stripeSessionId?: string
  createdBy: string
  createdAt: Timestamp
  updatedAt: Timestamp
}

// ─── Vente hors séance ────────────────────────────────────────────────────────

export interface Sale {
  id: string
  serviceId: string
  coachIds: string[]
  clientIds: string[]
  clientGroupId?: string
  pricingMode: PricingMode
  paymentDistribution: ClientPayment[]
  paymentStatus: PaymentStatus
  note?: string
  offeredReason?: string
  priceSnapshot: {
    serviceName: string
    basePrice: number
    pricingMode: PricingMode
    customTotalPrice?: number
    customPricePerClient?: number
  }
  createdAt: Timestamp
  updatedAt: Timestamp
}

// ─── Remises (codes promo & rabais clients) ──────────────────────────────────

export type DiscountKind = 'code' | 'client'
export type DiscountValueType = 'percentage' | 'fixed_amount'

export interface DiscountScope {
  serviceIds: string[]        // vide = tous les services (ignoré si allPublicServices=true)
  allPublicServices: boolean  // matche dynamiquement tout service isPublic===true
}

export interface Discount {
  id: string
  kind: DiscountKind
  code?: string                 // kind='code' uniquement, stocké en majuscules, unique
  clientId?: string              // kind='client' uniquement — id du doc `clients`
  discountType: DiscountValueType
  value: number                  // pourcentage (0-100) ou montant CHF selon discountType
  scope: DiscountScope
  startAt?: Timestamp
  endAt?: Timestamp
  maxUsesGlobal?: number
  maxUsesPerClient?: number
  usesCount: number
  active: boolean
  note?: string
  createdBy: string
  createdAt: Timestamp
  updatedAt: Timestamp
}

export interface DiscountRedemption {
  id: string
  clientId: string
  context: 'session' | 'sale' | 'group_session'
  refId: string
  amountBefore: number
  amountAfter: number
  createdAt: Timestamp
}

// ─── Disponibilités ───────────────────────────────────────────────────────────

export interface AvailabilitySlot {
  id: string
  coachId: string
  startAt: Timestamp
  endAt: Timestamp
  createdAt: Timestamp
  updatedAt: Timestamp
}

export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6

export interface RecurringAvailability {
  id: string
  coachId: string
  dayOfWeek: DayOfWeek
  startTime: string  // 'HH:mm'
  endTime: string    // 'HH:mm'
  active: boolean
  createdAt: Timestamp
  updatedAt: Timestamp
}

// ─── Suivi indépendant ────────────────────────────────────────────────────────

export interface RoomRentalPayment {
  id: string
  coachId: string
  amount: number
  note?: string
  appliedToSessionIds: string[]
  createdBy: string
  createdAt: Timestamp
}

// ─── Crédits ──────────────────────────────────────────────────────────────────

export type CreditTransactionType = 'add' | 'use' | 'correction'

export interface CreditTransaction {
  id: string
  clientId: string
  type: CreditTransactionType
  quantity: number
  sessionId?: string
  note?: string
  createdBy: string
  createdAt: Timestamp
}

// ─── Groupes privés ────────────────────────────────────────────────────────────
// Groupe (typiquement une société) dont les séances collectives ne sont visibles et réservables
// que par ses membres. On devient membre en ouvrant le lien /groupe/{token} une fois connecté
// (sous-collection privateGroups/{id}/members/{uid}, écrite uniquement côté serveur). La société
// paie `sponsorAmountPerSession` par séance, chaque participant paie `participantPrice`.

export type SponsorPaymentStatus = 'to_invoice' | 'invoiced' | 'paid'

export interface PrivateGroup {
  id: string
  name: string
  token: string
  sponsorAmountPerSession: number
  participantPrice: number
  contactName?: string
  contactEmail?: string
  notes?: string
  active: boolean
  createdAt: Timestamp
  updatedAt: Timestamp
}

// Vue réduite d'une séance de groupe privé renvoyée par les routes /api/private-groups/* (dates
// en ISO, pas d'enrollments).
export interface PrivateSessionView {
  id: string
  title: string
  description?: string
  coachNames?: string[]
  startAt: string
  endAt: string
  maxParticipants: number
  price: number
  level?: string
  privateGroupName?: string
  confirmedCount: number
  serviceId?: string
  status: GroupSessionStatus
  // Statut de l'inscription du client courant (absent = pas inscrit / visiteur anonyme)
  myStatus?: GroupSessionEnrollmentStatus
  myEnrollment?: Pick<GroupSessionEnrollment, 'status' | 'amountDue' | 'paymentStatus' | 'offeredReason'>
}

export interface PrivateGroupMember {
  id: string // = uid du compte client
  clientId: string
  firstName?: string
  lastName?: string
  email?: string
  joinedAt: Timestamp
}

// ─── Conventions de groupe ─────────────────────────────────────────────────────
// Modèle de convention (conditions génériques + créneau/tarif variables) qu'un admin crée puis
// partage via un lien public /convention/{id}. La personne qui remplit le formulaire accepte les
// conditions, devient (ou est retrouvée comme) client, et reçoit une copie PDF par e-mail.

export type ConventionStatus = 'active' | 'archived'

export interface Convention {
  id: string
  title: string           // ex. "Coaching de groupe — Mardi 17h30"
  activityLabel: string   // ex. "coaching de boxe en groupe"
  dayTimeLabel: string    // ex. "tous les mardis à 17h30"
  pricePerSession: number // CHF, prix total du groupe par séance
  groupSize: number       // nombre nominal de participants (utilisé dans l'exemple de calcul)
  maxParticipants: number
  status: ConventionStatus
  version: string         // '1.0', incrémentée automatiquement si le tarif/créneau change après signatures
  versionDate: string     // 'YYYY-MM-DD', date de la version affichée sur la page et dans le PDF
  acceptanceCount: number // dénormalisé, incrémenté à chaque acceptation
  createdAt: Timestamp
  updatedAt: Timestamp
}

export interface ConventionAcceptance {
  id: string
  conventionId: string
  firstName: string
  lastName: string
  email: string
  phone: string
  version: string
  versionDate: string
  clientId: string
  acceptedAt: Timestamp
  ip?: string
  userAgent?: string
  emailSent: boolean
}

// ─── Paramètres app ───────────────────────────────────────────────────────────

export interface AppSettings {
  companyName: string
  phone?: string
  email?: string
  logoUrl?: string
  whatsappTemplate: string
  defaultSessionDuration: number
  twintBaseLink?: string
  groupSessionCancellationDeadlineHours?: number
  // Numéro joint par la carte « séance privée » de l'accueil client (vide = carte masquée)
  clientWhatsappPhone?: string
  updatedAt: Timestamp
}

// ─── Helpers de vues ─────────────────────────────────────────────────────────

export const SESSION_STATUS_LABELS: Record<SessionStatus, string> = {
  planned: 'Planifié',
  done: 'Effectué',
  cancelled: 'Annulé',
}

export const GROUP_SESSION_STATUS_LABELS: Record<GroupSessionStatus, string> = {
  planned: 'Planifié',
  done: 'Effectué',
  cancelled: 'Annulé',
}

export const GROUP_SESSION_LEVEL_LABELS: Record<GroupSessionLevel, string> = {
  debutant: 'Débutant',
  intermediaire: 'Intermédiaire',
  avance: 'Avancé',
  tous_niveaux: 'Tous niveaux',
}

export const SUBSCRIPTION_DURATION_UNIT_LABELS: Record<SubscriptionDurationUnit, string> = {
  weeks: 'semaine(s)',
  months: 'mois',
}

export const DAY_OF_WEEK_LABELS: Record<number, string> = {
  0: 'Dimanche',
  1: 'Lundi',
  2: 'Mardi',
  3: 'Mercredi',
  4: 'Jeudi',
  5: 'Vendredi',
  6: 'Samedi',
}

export const GROUP_SESSION_ENROLLMENT_STATUS_LABELS: Record<GroupSessionEnrollmentStatus, string> = {
  pending_payment: 'Paiement à effectuer',
  confirmed: 'Confirmé',
  cancelled: 'Annulé',
}

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  payment_to_request: 'Paiement à demander',
  link_sent: 'Lien envoyé',
  paid: 'Payé',
  offered: 'Offert',
  credits: 'Crédits',
  cancelled: 'Annulé',
}

export const DISCOUNT_VALUE_TYPE_LABELS: Record<DiscountValueType, string> = {
  percentage: 'Pourcentage',
  fixed_amount: 'Montant fixe',
}

export const COACH_COLORS = [
  '#6366F1',
  '#0EA5E9',
  '#10B981',
  '#F59E0B',
  '#EF4444',
  '#EC4899',
  '#8B5CF6',
  '#14B8A6',
] as const
