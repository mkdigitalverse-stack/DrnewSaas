import { formatFee, formatTime12Hour } from '../data/plans';
import { getApiHeaders, isSupabaseConfigured, supabase } from './supabase';
import type {
  AppointmentRecord,
  AppointmentStatus,
  ClinicKnowledgeBaseExtras,
  DayOfWeek,
  DoctorProfile,
  PaymentMode,
  PracticeBundle,
  Tenant,
} from '../types/database';

const WALKTHROUGH_SESSION_KEY = 'cliniva_local_walkthrough_v1';
const APPOINTMENTS_STORAGE_PREFIX = 'cliniva_appointments_v1_';
const PUBLIC_DIRECTORY_CACHE_KEY = 'cliniva_public_clinics_v1';
const TENANT_EXTRAS_PREFIX = 'cliniva_tenant_extras_v1_';
const ARTICLES_STORAGE_PREFIX = 'cliniva_articles_v1_';

export interface PersistedTenantExtras {
  knowledgeBase?: ClinicKnowledgeBaseExtras;
  customDomain?: string | null;
  aiReceptionistEnabled?: boolean;
  staffMembers?: import('../types/database').StaffMember[];
}

export interface PersistedWalkthroughState {
  previewUserEmail: string | null;
  practiceBundle: PracticeBundle | null;
  knowledgeBase: ClinicKnowledgeBaseExtras;
}

export function loadTenantExtrasFromStorage(tenantId: string): PersistedTenantExtras | null {
  if (typeof window === 'undefined' || !tenantId) return null;
  try {
    const raw = window.localStorage.getItem(`${TENANT_EXTRAS_PREFIX}${tenantId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedTenantExtras;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveTenantExtrasToStorage(tenantId: string, extras: PersistedTenantExtras): void {
  if (typeof window === 'undefined' || !tenantId) return;
  try {
    const existing = loadTenantExtrasFromStorage(tenantId) ?? {};
    window.localStorage.setItem(
      `${TENANT_EXTRAS_PREFIX}${tenantId}`,
      JSON.stringify({ ...existing, ...extras })
    );
  } catch {
    // ignore storage quota issues
  }
}

export function loadLocalArticles(tenantId: string): import('../types/database').DoctorArticle[] {
  if (typeof window === 'undefined' || !tenantId) return [];
  try {
    const raw = window.localStorage.getItem(`${ARTICLES_STORAGE_PREFIX}${tenantId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as import('../types/database').DoctorArticle[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalArticles(
  tenantId: string,
  articles: import('../types/database').DoctorArticle[]
): void {
  if (typeof window === 'undefined' || !tenantId) return;
  try {
    window.localStorage.setItem(`${ARTICLES_STORAGE_PREFIX}${tenantId}`, JSON.stringify(articles));
  } catch {
    // ignore
  }
}

export function listAllLocalPublishedArticles(): import('../types/database').DoctorArticle[] {
  if (typeof window === 'undefined') return [];
  const collected: import('../types/database').DoctorArticle[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(ARTICLES_STORAGE_PREFIX)) {
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const art of parsed as import('../types/database').DoctorArticle[]) {
            if (art && art.status === 'published') {
              collected.push(art);
            }
          }
        }
      }
    }
  } catch {
    // ignore
  }
  return collected;
}

export function validateCustomDomain(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!cleaned) return null; // empty means clear custom domain
  const domainRegex =
    /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
  if (!domainRegex.test(cleaned) || cleaned.length > 253) {
    return 'Enter a valid clinic domain like clinic.drsharma.in or care.yourclinic.com (without https://).';
  }
  return null;
}

export function normalizeCustomDomain(raw: string): string {
  return raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
}

export function isValidEmailAddress(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function computeNextAvailableSlotLabel(
  schedules: import('../types/database').DoctorSchedule[]
): string {
  const active = schedules.filter((s) => s.is_active);
  if (active.length === 0) return 'By Appointment';
  const jsDayNames: DayOfWeek[] = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ];
  const now = new Date();
  const currentMins = now.getHours() * 60 + now.getMinutes();

  for (let offset = 0; offset < 7; offset += 1) {
    const dayName = jsDayNames[(now.getDay() + offset) % 7];
    const match = active.find((s) => s.day_of_week === dayName);
    if (!match) continue;
    const [sh, sm] = match.start_time.split(':').map(Number);
    const [eh, em] = match.end_time.split(':').map(Number);
    const startTotal = (sh || 9) * 60 + (sm || 0);
    const endTotal = (eh || 17) * 60 + (em || 0);
    const step = match.slot_duration_minutes || 15;

    if (offset === 0) {
      for (let t = startTotal; t + step <= endTotal; t += step) {
        if (t > currentMins + 15) {
          const hh = String(Math.floor(t / 60)).padStart(2, '0');
          const mm = String(t % 60).padStart(2, '0');
          return `Today · ${formatTime12Hour(`${hh}:${mm}`)}`;
        }
      }
      continue;
    }

    const prefix = offset === 1 ? 'Tomorrow' : dayName.slice(0, 3);
    return `${prefix} · ${formatTime12Hour(match.start_time)}`;
  }

  return `${active[0].day_of_week.slice(0, 3)} · ${formatTime12Hour(active[0].start_time)}`;
}

export function generateSocialRepurposingPack(params: {
  article: import('../types/database').DoctorArticle;
  doctorProfile: DoctorProfile;
  clinicName: string;
  publicUrl: string;
}): {
  whatsapp: string;
  linkedin: string;
  instagram: string;
} {
  const { article, doctorProfile, clinicName, publicUrl } = params;
  const keyBullets = article.sections
    .flatMap((s) => s.bullets ?? [])
    .slice(0, 3);
  const takeawayLines =
    keyBullets.length > 0
      ? keyBullets.map((b) => `• ${b}`).join('\n')
      : `• ${article.intro.slice(0, 140)}...`;
  const redFlags = (article.when_to_see_doctor.red_flags ?? []).slice(0, 2);

  const whatsapp = [
    `*${article.title}*`,
    `By ${doctorProfile.full_name} (${doctorProfile.qualifications}, ${doctorProfile.specialty}) — ${clinicName}, ${article.city}`,
    '',
    'Key patient takeaways:',
    takeawayLines,
    '',
    `Read the full medically reviewed guide or book a clinic slot:`,
    publicUrl,
    '',
    '_Educational health information only; does not replace an in-person consultation._',
  ].join('\n');

  const linkedin = [
    `${article.title}`,
    '',
    article.intro,
    '',
    'Practical points we discuss with patients in clinic:',
    takeawayLines,
    '',
    redFlags.length > 0
      ? `When to seek prompt clinical evaluation:\n${redFlags.map((r) => `- ${r}`).join('\n')}\n`
      : '',
    `Read the complete patient education guide (with ${article.city} FAQs): ${publicUrl}`,
    '',
    `— ${doctorProfile.full_name}, ${doctorProfile.qualifications} (${doctorProfile.specialty})`,
    `#${doctorProfile.specialty.replace(/[^a-zA-Z0-9]/g, '')} #PatientEducation #PublicHealth #${article.city.replace(/[^a-zA-Z0-9]/g, '')}Health`,
  ]
    .filter((line) => line !== undefined)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');

  const instagram = [
    `Slide 1 (Cover): ${article.title}`,
    `Slide 2 (Why It Matters): ${article.meta_description}`,
    ...(keyBullets.length > 0
      ? keyBullets.map((b, i) => `Slide ${i + 3}: ${b}`)
      : [`Slide 3: ${article.sections[0]?.heading || 'Key Clinical Guidance'}`]),
    `Final Slide: Save this educational guide by ${doctorProfile.full_name} (${clinicName}, ${article.city}). Link in bio: ${publicUrl}`,
    '',
    `Caption: Evidence-aligned patient education from ${doctorProfile.full_name} (${doctorProfile.specialty}, ${article.city}). Educational information only — consult a qualified physician for individualized care.`,
  ].join('\n');

  return { whatsapp, linkedin, instagram };
}

export function loadPersistedWalkthroughState(): PersistedWalkthroughState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(WALKTHROUGH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedWalkthroughState>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      previewUserEmail: typeof parsed.previewUserEmail === 'string' ? parsed.previewUserEmail : null,
      practiceBundle: parsed.practiceBundle ?? null,
      knowledgeBase: parsed.knowledgeBase ?? {
        services: ['General Clinical Consultation', 'Follow-Up Review', 'Preventive Health Check'],
        visitTypes: ['New In-Clinic Consultation', 'Follow-Up Visit'],
        preVisitInstructions:
          'Please arrive 10 minutes before your scheduled slot and carry any previous prescriptions or diagnostic reports.',
        insuranceNotes: '',
      },
    };
  } catch {
    return null;
  }
}

export function savePersistedWalkthroughState(state: PersistedWalkthroughState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WALKTHROUGH_SESSION_KEY, JSON.stringify(state));
    if (state.practiceBundle) {
      saveTenantExtrasToStorage(state.practiceBundle.tenant.id, {
        knowledgeBase: state.knowledgeBase,
        customDomain: state.practiceBundle.tenant.custom_domain ?? null,
        aiReceptionistEnabled: state.practiceBundle.tenant.ai_receptionist_enabled ?? true,
        staffMembers: state.practiceBundle.staffMembers ?? state.practiceBundle.tenant.staff_members ?? [],
      });
      cachePublicClinicBundle(state.practiceBundle, state.knowledgeBase);
    }
  } catch {
    // ignore storage quota issues
  }
}

export function clearPersistedWalkthroughState(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(WALKTHROUGH_SESSION_KEY);
  } catch {
    // ignore
  }
}

/**
 * Caches public clinic metadata by slug (for primary + all team doctors) so `/doctor/[slug]`,
 * `/live-queue/[slug]`, and `/directory` resolve seamlessly across refreshes and tabs.
 */
export function cachePublicClinicBundle(
  bundle: PracticeBundle,
  knowledgeBase?: ClinicKnowledgeBaseExtras
): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(PUBLIC_DIRECTORY_CACHE_KEY);
    const map: Record<string, PracticeBundle> = raw ? JSON.parse(raw) : {};
    const tenantWithKb: Tenant = knowledgeBase
      ? { ...bundle.tenant, knowledge_base: knowledgeBase }
      : bundle.tenant;

    // Index primary doctor
    map[bundle.doctorProfile.public_slug] = {
      ...bundle,
      tenant: tenantWithKb,
    };

    // Index every additional team doctor under their own public_slug
    if (Array.isArray(bundle.teamDoctors)) {
      for (const td of bundle.teamDoctors) {
        if (!td?.profile?.public_slug) continue;
        map[td.profile.public_slug] = {
          ...bundle,
          tenant: tenantWithKb,
          doctorProfile: td.profile,
          schedules: td.schedules,
        };
      }
    }

    window.localStorage.setItem(PUBLIC_DIRECTORY_CACHE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function getCachedPublicClinicBySlug(slug: string): PracticeBundle | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PUBLIC_DIRECTORY_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, PracticeBundle>;
    return map[slug] ?? null;
  } catch {
    return null;
  }
}

export function listAllCachedPublicDoctors(): import('../types/database').DirectoryDoctorEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PUBLIC_DIRECTORY_CACHE_KEY);
    if (!raw) return [];
    const map = JSON.parse(raw) as Record<string, PracticeBundle>;
    return Object.values(map)
      .filter((b) => b && b.doctorProfile && b.tenant)
      .map((b) => ({
        tenant: b.tenant,
        doctorProfile: b.doctorProfile,
        schedules: b.schedules ?? [],
        knowledgeBase: b.tenant.knowledge_base ?? undefined,
      }));
  } catch {
    return [];
  }
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getUpcomingDateForDay(dayOfWeek: DayOfWeek): string {
  const jsDayIndex: Record<DayOfWeek, number> = {
    Sunday: 0,
    Monday: 1,
    Tuesday: 2,
    Wednesday: 3,
    Thursday: 4,
    Friday: 5,
    Saturday: 6,
  };
  const target = jsDayIndex[dayOfWeek];
  const now = new Date();
  const diff = (target - now.getDay() + 7) % 7;
  const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff);
  const y = candidate.getFullYear();
  const m = String(candidate.getMonth() + 1).padStart(2, '0');
  const d = String(candidate.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function normalizeTenDigitPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return null;
}

export function formatTokenNumber(token: number | undefined | null): string {
  const safe = typeof token === 'number' && Number.isFinite(token) && token > 0 ? token : 1;
  return `#${String(safe).padStart(2, '0')}`;
}

export function getPatientInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Patient';
  if (parts.length === 1) return `${parts[0][0].toUpperCase()}.`;
  return `${parts[0][0].toUpperCase()}. ${parts[parts.length - 1][0].toUpperCase()}.`;
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function readLocalAppointments(tenantId: string): AppointmentRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${APPOINTMENTS_STORAGE_PREFIX}${tenantId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AppointmentRecord[]) : [];
  } catch {
    return [];
  }
}

export function writeLocalAppointments(tenantId: string, list: AppointmentRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${APPOINTMENTS_STORAGE_PREFIX}${tenantId}`, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export function normalizeAppointmentList(list: AppointmentRecord[]): AppointmentRecord[] {
  const byKey = new Map<string, AppointmentRecord>();
  for (const item of list) {
    const key = item.confirmation_code || item.id;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, item);
    } else {
      // Merge richer fields (like local receipt / token / checked_in status)
      byKey.set(key, {
        ...existing,
        ...item,
        token_number: item.token_number || existing.token_number || 1,
        receipt_number: item.receipt_number ?? existing.receipt_number ?? null,
        payment_amount: item.payment_amount ?? existing.payment_amount ?? null,
        payment_mode: item.payment_mode ?? existing.payment_mode ?? null,
        paid_at: item.paid_at ?? existing.paid_at ?? null,
      });
    }
  }

  const deduped = Array.from(byKey.values());
  // Ensure sequential token numbers per date if any legacy record lacked one
  const maxByDate = new Map<string, number>();
  const sortedAsc = [...deduped].sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const appt of sortedAsc) {
    const currentMax = maxByDate.get(appt.appointment_date) ?? 0;
    if (!appt.token_number || appt.token_number <= 0) {
      appt.token_number = currentMax + 1;
    }
    if (appt.token_number > currentMax) {
      maxByDate.set(appt.appointment_date, appt.token_number);
    }
  }

  return sortedAsc.sort((a, b) => {
    if (a.appointment_date !== b.appointment_date) {
      return b.appointment_date.localeCompare(a.appointment_date);
    }
    return a.token_number - b.token_number;
  });
}

export async function loadTenantAppointments(tenantId: string): Promise<AppointmentRecord[]> {
  const local = readLocalAppointments(tenantId);
  let serverList: AppointmentRecord[] = [];
  let dbList: AppointmentRecord[] = [];

  try {
    const res = await fetch(`/api/receptionist/state/${encodeURIComponent(tenantId)}`, {
      headers: await getApiHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.appointments)) {
        serverList = data.appointments as AppointmentRecord[];
      }
    }
  } catch {
    // ignore transient network errors
  }

  if (isSupabaseConfigured && supabase && isUuid(tenantId)) {
    try {
      const { data, error } = await supabase
        .from('appointments')
        .select('*')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .limit(100);

      if (!error && Array.isArray(data)) {
        dbList = data as AppointmentRecord[];
      }
    } catch {
      // ignore if appointments table isn't created yet
    }
  }

  // Merge local -> server -> supabase (later entries overwrite older status if present,
  // while keeping local receipt metadata if DB lacks optional columns)
  const merged = normalizeAppointmentList([...local, ...serverList, ...dbList]);
  writeLocalAppointments(tenantId, merged);
  return merged;
}

export async function syncClinicMetadataToServer(bundle: PracticeBundle): Promise<void> {
  cachePublicClinicBundle(bundle);
  try {
    await fetch('/api/live-queue/register', {
      method: 'POST',
      headers: {
        ...(await getApiHeaders()),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        slug: bundle.doctorProfile.public_slug,
        tenantId: bundle.tenant.id,
        clinicName: bundle.tenant.clinic_name,
        city: bundle.tenant.city,
        doctorName: bundle.doctorProfile.full_name,
        qualifications: bundle.doctorProfile.qualifications,
        specialty: bundle.doctorProfile.specialty,
      }),
    });
  } catch {
    // non-fatal background sync
  }
}

export async function createClinicAppointment(params: {
  tenant: Tenant;
  doctorProfile: DoctorProfile;
  appointmentDate: string;
  slotTime: string;
  visitType: string;
  patientFullName: string;
  patientPhone: string;
  isWalkIn?: boolean;
  initialStatus?: AppointmentStatus;
}): Promise<{ appointment: AppointmentRecord; appointments: AppointmentRecord[] }> {
  const normalizedPhone = normalizeTenDigitPhone(params.patientPhone);
  if (!normalizedPhone) {
    throw new Error('Enter a valid 10-digit mobile number.');
  }
  const cleanName = params.patientFullName.trim();
  if (!cleanName) {
    throw new Error('Enter the patient full name.');
  }

  const existing = await loadTenantAppointments(params.tenant.id);

  // Strict double-booking prevention for scheduled slots
  if (!params.isWalkIn) {
    const conflict = existing.find(
      (a) =>
        a.appointment_date === params.appointmentDate &&
        a.slot_time === params.slotTime &&
        a.status !== 'cancelled'
    );
    if (conflict) {
      throw new Error(
        `The ${formatTime12Hour(params.slotTime)} slot on ${params.appointmentDate} is already booked. Please choose another available slot.`
      );
    }
  }

  const sameDateTokens = existing
    .filter((a) => a.appointment_date === params.appointmentDate && a.status !== 'cancelled')
    .map((a) => a.token_number || 0);
  const nextToken = (sameDateTokens.length > 0 ? Math.max(...sameDateTokens) : 0) + 1;

  const codeNumber = Math.floor(1000 + Math.random() * 9000);
  const confirmationCode = `CLV-${codeNumber}`;
  const status: AppointmentStatus = params.initialStatus ?? 'confirmed';

  let created: AppointmentRecord = {
    id:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `appt-${Date.now()}-${codeNumber}`,
    tenant_id: params.tenant.id,
    doctor_profile_id: params.doctorProfile.id,
    confirmation_code: confirmationCode,
    token_number: nextToken,
    doctor_name: params.doctorProfile.full_name,
    visit_type: params.visitType,
    appointment_date: params.appointmentDate,
    slot_time: params.slotTime,
    patient_full_name: cleanName,
    patient_phone: normalizedPhone,
    status,
    is_walk_in: Boolean(params.isWalkIn),
    receipt_number: null,
    payment_amount: null,
    payment_mode: null,
    paid_at: null,
    created_at: new Date().toISOString(),
  };

  // Persist to Supabase when configured with a UUID tenant
  if (isSupabaseConfigured && supabase && isUuid(params.tenant.id)) {
    const basePayload = {
      tenant_id: params.tenant.id,
      doctor_profile_id: isUuid(params.doctorProfile.id) ? params.doctorProfile.id : null,
      confirmation_code: created.confirmation_code,
      doctor_name: created.doctor_name,
      visit_type: created.visit_type,
      appointment_date: created.appointment_date,
      slot_time: created.slot_time,
      patient_full_name: created.patient_full_name,
      patient_phone: created.patient_phone,
      status: created.status,
    };

    const { data, error } = await supabase
      .from('appointments')
      .insert({
        ...basePayload,
        token_number: created.token_number,
        is_walk_in: created.is_walk_in,
      })
      .select('*')
      .single();

    if (!error && data) {
      created = { ...created, ...(data as AppointmentRecord), token_number: created.token_number };
    } else if (error) {
      // Fallback if DB table was created before token_number column was added
      const fallbackStatus = status === 'checked_in' || status === 'completed' ? 'confirmed' : status;
      const retry = await supabase
        .from('appointments')
        .insert({ ...basePayload, status: fallbackStatus })
        .select('*')
        .single();
      if (!retry.error && retry.data) {
        created = {
          ...created,
          ...(retry.data as AppointmentRecord),
          token_number: created.token_number,
          status: created.status,
          is_walk_in: created.is_walk_in,
        };
      }
    }
  }

  // Sync to Express server so AI Receptionist & /live-queue/[slug] reflect immediately
  try {
    const res = await fetch('/api/appointments', {
      method: 'POST',
      headers: {
        ...(await getApiHeaders()),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        slug: params.doctorProfile.public_slug,
        clinicName: params.tenant.clinic_name,
        city: params.tenant.city,
        qualifications: params.doctorProfile.qualifications,
        specialty: params.doctorProfile.specialty,
        appointment: created,
      }),
    });
    if (res.status === 409) {
      const errData = await res.json();
      throw new Error(errData?.error || 'This slot was just booked by another patient.');
    }
    if (res.ok) {
      const data = await res.json();
      if (data.appointment) {
        created = { ...created, ...data.appointment };
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.toLowerCase().includes('booked')) {
      throw err;
    }
  }

  const updatedList = normalizeAppointmentList([created, ...existing]);
  writeLocalAppointments(params.tenant.id, updatedList);
  return { appointment: created, appointments: updatedList };
}

export async function updateClinicAppointment(
  tenantId: string,
  appointmentId: string,
  patch: Partial<
    Pick<
      AppointmentRecord,
      'status' | 'receipt_number' | 'payment_amount' | 'payment_mode' | 'paid_at'
    >
  >
): Promise<AppointmentRecord[]> {
  const current = readLocalAppointments(tenantId);
  const updatedLocal = current.map((a) => (a.id === appointmentId ? { ...a, ...patch } : a));
  writeLocalAppointments(tenantId, updatedLocal);

  if (isSupabaseConfigured && supabase && isUuid(tenantId) && isUuid(appointmentId)) {
    try {
      await supabase.from('appointments').update(patch).eq('id', appointmentId);
    } catch {
      // ignore if schema columns are older
    }
  }

  try {
    const res = await fetch(
      `/api/appointments/${encodeURIComponent(tenantId)}/${encodeURIComponent(appointmentId)}`,
      {
        method: 'PATCH',
        headers: {
          ...(await getApiHeaders()),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(patch),
      }
    );
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.appointments)) {
        const merged = normalizeAppointmentList([...updatedLocal, ...data.appointments]);
        writeLocalAppointments(tenantId, merged);
        return merged;
      }
    }
  } catch {
    // keep optimistic local state
  }

  return normalizeAppointmentList(updatedLocal);
}

/**
 * Generates an RFC 5545 `.ics` calendar file and triggers browser download.
 */
export function downloadAppointmentIcs(params: {
  appointment: AppointmentRecord;
  tenant: Tenant;
  doctorProfile: DoctorProfile;
  slotDurationMinutes: number;
}): void {
  const { appointment, tenant, doctorProfile, slotDurationMinutes } = params;
  const [y, mo, d] = appointment.appointment_date.split('-').map(Number);
  const [hh, mm] = appointment.slot_time.split(':').map(Number);

  const start = new Date(y, (mo || 1) - 1, d || 1, hh || 9, mm || 0, 0);
  const end = new Date(start.getTime() + (slotDurationMinutes || 15) * 60 * 1000);

  const pad = (n: number) => String(n).padStart(2, '0');
  const formatIcsLocal = (dt: Date) =>
    `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}T${pad(dt.getHours())}${pad(
      dt.getMinutes()
    )}00`;

  const escapeIcs = (text: string) =>
    text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

  const uid = `${appointment.confirmation_code}@cliniva.local`;
  const summary = `Consultation with ${doctorProfile.full_name} (Token ${formatTokenNumber(
    appointment.token_number
  )})`;
  const description = [
    `Clinic: ${tenant.clinic_name}`,
    `Doctor: ${doctorProfile.full_name} (${doctorProfile.qualifications}, ${doctorProfile.specialty})`,
    `Token Number: ${formatTokenNumber(appointment.token_number)}`,
    `Confirmation Code: ${appointment.confirmation_code}`,
    `Visit Type: ${appointment.visit_type}`,
    `Consultation Fee: ${formatFee(doctorProfile.consultation_fee, doctorProfile.currency)}`,
  ].join('\n');

  const icsLines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Cliniva//Clinic Appointment//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${formatIcsLocal(new Date())}`,
    `DTSTART:${formatIcsLocal(start)}`,
    `DTEND:${formatIcsLocal(end)}`,
    `SUMMARY:${escapeIcs(summary)}`,
    `LOCATION:${escapeIcs(`${tenant.clinic_name}, ${tenant.clinic_address}, ${tenant.city}`)}`,
    `DESCRIPTION:${escapeIcs(description)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([icsLines], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `appointment-${appointment.confirmation_code.toLowerCase()}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Builds a clean WhatsApp (`wa.me`) deep link for booking confirmations, reminders, or payment receipts.
 */
export function buildWhatsAppLink(params: {
  phone?: string | null;
  country?: 'IN' | 'International';
  message: string;
}): string {
  const digits = params.phone ? params.phone.replace(/\D/g, '') : '';
  const encoded = encodeURIComponent(params.message);
  if (digits.length === 10) {
    const prefix = params.country === 'International' ? '1' : '91';
    return `https://wa.me/${prefix}${digits}?text=${encoded}`;
  }
  if (digits.length > 10) {
    return `https://wa.me/${digits}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function isSafeHttpUrl(url?: string | null): boolean {
  if (!url) return false;
  return /^https?:\/\//i.test(url.trim());
}

export function generateReceiptNumber(appointment: AppointmentRecord): string {
  if (appointment.receipt_number) return appointment.receipt_number;
  const dateCompact = appointment.appointment_date.replace(/-/g, '');
  const codeSuffix = appointment.confirmation_code.replace(/[^A-Z0-9]/gi, '').slice(-4);
  return `RCP-${dateCompact}-${codeSuffix || String(appointment.token_number).padStart(3, '0')}`;
}
