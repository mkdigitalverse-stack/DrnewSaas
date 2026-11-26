import { GoogleGenAI, Type, type Content, type FunctionDeclaration } from '@google/genai';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Request } from 'express';
import crypto from 'crypto';
import { extractSupabaseContext } from './supabaseContext.ts';
import type {
  AppointmentRecord,
  AppointmentStatus,
  ClinicKnowledgeBaseExtras,
  DayOfWeek,
  DoctorProfile,
  DoctorSchedule,
  HumanHandoffRecord,
  PaymentMode,
  Tenant,
  ToolEventSummary,
} from '../src/types/database.ts';

export interface ReceptionistClinicContext {
  tenant: Pick<Tenant, 'id' | 'clinic_name' | 'city' | 'clinic_address'>;
  doctors: Array<
    Pick<
      DoctorProfile,
      | 'id'
      | 'full_name'
      | 'public_slug'
      | 'qualifications'
      | 'specialty'
      | 'medical_registration_number'
      | 'consultation_fee'
      | 'currency'
    >
  >;
  schedules: Array<
    Pick<
      DoctorSchedule,
      'day_of_week' | 'start_time' | 'end_time' | 'slot_duration_minutes' | 'is_active'
    >
  >;
  knowledgeBase?: Partial<ClinicKnowledgeBaseExtras>;
}

export interface ReceptionistChatRequest {
  clinicContext: ReceptionistClinicContext;
  messages: Array<{ role: 'user' | 'assistant'; text: string }>;
}

export interface ReceptionistChatResponse {
  reply: string;
  toolEvents: ToolEventSummary[];
  isEmergency: boolean;
  appointments: AppointmentRecord[];
  handoffs: HumanHandoffRecord[];
}

const DAY_NAMES: DayOfWeek[] = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

// In-memory store keyed by tenant_id (supports Local Walkthrough Mode & instant state sync)
const tenantAppointments = new Map<string, AppointmentRecord[]>();
const tenantHandoffs = new Map<string, HumanHandoffRecord[]>();

export interface LiveQueueClinicMeta {
  slug: string;
  tenantId: string;
  clinicName: string;
  city: string;
  doctorName: string;
  qualifications: string;
  specialty: string;
}

const slugClinicRegistry = new Map<string, LiveQueueClinicMeta>();

export function registerClinicForLiveQueue(meta: LiveQueueClinicMeta): void {
  if (!meta.slug || !meta.tenantId) return;
  slugClinicRegistry.set(meta.slug.toLowerCase(), meta);
}

function getNextTokenNumber(existing: AppointmentRecord[], appointmentDate: string): number {
  const maxToken = existing
    .filter((a) => a.appointment_date === appointmentDate && a.status !== 'cancelled')
    .reduce((max, a) => Math.max(max, Number(a.token_number) || 0), 0);
  return maxToken + 1;
}

export async function upsertDirectAppointment(params: {
  slug?: string;
  clinicName?: string;
  city?: string;
  qualifications?: string;
  specialty?: string;
  appointment: AppointmentRecord;
}, req?: Request): Promise<{ appointment: AppointmentRecord; appointments: AppointmentRecord[] }> {
  const appt = params.appointment;
  const tenantId = appt.tenant_id;

  if (params.slug && params.clinicName) {
    registerClinicForLiveQueue({
      slug: params.slug,
      tenantId,
      clinicName: params.clinicName,
      city: params.city ?? '',
      doctorName: appt.doctor_name,
      qualifications: params.qualifications ?? '',
      specialty: params.specialty ?? '',
    });
  }

  const state = await getTenantReceptionistState(tenantId, req);

  if (!appt.is_walk_in) {
    const duplicate = state.appointments.find(
      (a) =>
        a.id !== appt.id &&
        a.confirmation_code !== appt.confirmation_code &&
        a.appointment_date === appt.appointment_date &&
        a.slot_time === appt.slot_time &&
        a.status !== 'cancelled'
    );
    if (duplicate) {
      throw new Error(
        `Slot ${format12Hour(appt.slot_time)} on ${appt.appointment_date} is already booked.`
      );
    }
  }

  const existingById = state.appointments.find(
    (a) => a.id === appt.id || a.confirmation_code === appt.confirmation_code
  );
  const resolvedToken =
    existingById?.token_number ||
    (appt.token_number && appt.token_number > 0
      ? appt.token_number
      : getNextTokenNumber(state.appointments, appt.appointment_date));

  const saved: AppointmentRecord = {
    ...appt,
    token_number: resolvedToken,
  };

  const nextList = existingById
    ? state.appointments.map((a) => (a.id === existingById.id ? saved : a))
    : [saved, ...state.appointments];

  tenantAppointments.set(tenantId, nextList);
  return { appointment: saved, appointments: nextList };
}

export async function patchAppointmentRecord(
  tenantId: string,
  appointmentId: string,
  patch: {
    status?: AppointmentStatus;
    receipt_number?: string | null;
    payment_amount?: number | null;
    payment_mode?: PaymentMode | null;
    paid_at?: string | null;
  },
  req?: Request
): Promise<{ appointment: AppointmentRecord | null; appointments: AppointmentRecord[] }> {
  const state = await getTenantReceptionistState(tenantId, req);
  let updatedRecord: AppointmentRecord | null = null;

  const nextList = state.appointments.map((a) => {
    if (a.id !== appointmentId) return a;
    updatedRecord = {
      ...a,
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.receipt_number !== undefined ? { receipt_number: patch.receipt_number } : {}),
      ...(patch.payment_amount !== undefined ? { payment_amount: patch.payment_amount } : {}),
      ...(patch.payment_mode !== undefined ? { payment_mode: patch.payment_mode } : {}),
      ...(patch.paid_at !== undefined ? { paid_at: patch.paid_at } : {}),
    };
    return updatedRecord;
  });

  tenantAppointments.set(tenantId, nextList);

  const sb = getOptionalSupabaseClient(req);
  if (sb && isUuid(tenantId) && isUuid(appointmentId) && updatedRecord) {
    await sb
      .from('appointments')
      .update(patch)
      .eq('id', appointmentId)
      .eq('tenant_id', tenantId);
  }

  return { appointment: updatedRecord, appointments: nextList };
}

function maskPatientName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Patient';
  if (parts.length === 1) return `${parts[0][0].toUpperCase()}.`;
  return `${parts[0][0].toUpperCase()}. ${parts[parts.length - 1][0].toUpperCase()}.`;
}

export async function getPublicLiveQueueBySlug(slug: string, dateIso?: string, req?: Request): Promise<{
  clinicName: string;
  city: string;
  doctorName: string;
  qualifications: string;
  specialty: string;
  date: string;
  nowServing: {
    token_number: number;
    initials: string;
    slot_time: string;
    visit_type: string;
    is_walk_in: boolean;
  } | null;
  nextTokens: Array<{
    token_number: number;
    initials: string;
    slot_time: string;
    visit_type: string;
    status: AppointmentStatus;
    is_walk_in: boolean;
  }>;
  completedCount: number;
  waitingCount: number;
} | null> {
  const normalizedSlug = slug.trim().toLowerCase();
  let meta = slugClinicRegistry.get(normalizedSlug) ?? null;

  const sb = getOptionalSupabaseClient(req);
  if (!meta && sb) {
    const { data: profile } = await sb
      .from('doctor_profiles')
      .select('id, tenant_id, full_name, qualifications, specialty, city, public_slug')
      .eq('public_slug', slug)
      .maybeSingle();

    if (profile) {
      const { data: tenant } = await sb
        .from('tenants')
        .select('id, clinic_name, city')
        .eq('id', profile.tenant_id)
        .maybeSingle();

      if (tenant) {
        meta = {
          slug: profile.public_slug,
          tenantId: tenant.id,
          clinicName: tenant.clinic_name,
          city: tenant.city,
          doctorName: profile.full_name,
          qualifications: profile.qualifications,
          specialty: profile.specialty,
        };
        registerClinicForLiveQueue(meta);
      }
    }
  }

  if (!meta) return null;

  const targetDate = dateIso && /^\d{4}-\d{2}-\d{2}$/.test(dateIso)
    ? dateIso
    : new Date().toISOString().slice(0, 10);

  const state = await getTenantReceptionistState(meta.tenantId, req);
  const todays = state.appointments
    .filter((a) => a.appointment_date === targetDate && a.status !== 'cancelled')
    .sort((a, b) => (a.token_number || 0) - (b.token_number || 0));

  const checkedIn = todays.filter((a) => a.status === 'checked_in');
  const waitingConfirmed = todays.filter(
    (a) => a.status === 'confirmed' || a.status === 'rescheduled'
  );
  const completedCount = todays.filter((a) => a.status === 'completed').length;

  const current = checkedIn[0] ?? null;
  const upcomingPool = [...checkedIn.slice(1), ...waitingConfirmed];

  return {
    clinicName: meta.clinicName,
    city: meta.city,
    doctorName: meta.doctorName,
    qualifications: meta.qualifications,
    specialty: meta.specialty,
    date: targetDate,
    nowServing: current
      ? {
          token_number: current.token_number || 1,
          initials: maskPatientName(current.patient_full_name),
          slot_time: current.slot_time,
          visit_type: current.visit_type,
          is_walk_in: Boolean(current.is_walk_in),
        }
      : null,
    nextTokens: upcomingPool.slice(0, 3).map((item) => ({
      token_number: item.token_number || 1,
      initials: maskPatientName(item.patient_full_name),
      slot_time: item.slot_time,
      visit_type: item.visit_type,
      status: item.status,
      is_walk_in: Boolean(item.is_walk_in),
    })),
    completedCount,
    waitingCount: upcomingPool.length,
  };
}

function getOptionalSupabaseClient(req?: Request): SupabaseClient | null {
  const ctx = extractSupabaseContext(req);
  if (ctx) return ctx.client;

  const url = (process.env.VITE_SUPABASE_URL ?? '').trim();
  const key = (process.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  if (!url || !key || url.includes('your-project-ref') || key.includes('your-supabase-anon-key')) {
    return null;
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to enable the Virtual Front-Desk Receptionist.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseTimeToMinutes(timeStr: string): number {
  const [hStr, mStr] = timeStr.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

function format12Hour(timeStr: string): string {
  const mins = parseTimeToMinutes(timeStr);
  const h24 = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function computeSlots(startTime: string, endTime: string, duration: number): string[] {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (duration <= 0 || end <= start) return [];
  const slots: string[] = [];
  for (let cur = start; cur + duration <= end; cur += duration) {
    const hh = String(Math.floor(cur / 60)).padStart(2, '0');
    const mm = String(cur % 60).padStart(2, '0');
    slots.push(`${hh}:${mm}`);
  }
  return slots;
}

function normalizeTimeTo24Hour(raw: string): string | null {
  const trimmed = raw.trim().toUpperCase();
  const match24 = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    const h = Number(match24[1]);
    const m = Number(match24[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  const match12 = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (match12) {
    let h = Number(match12[1]);
    const m = Number(match12[2]);
    const period = match12[3];
    if (h >= 1 && h <= 12 && m >= 0 && m <= 59) {
      if (period === 'PM' && h !== 12) h += 12;
      if (period === 'AM' && h === 12) h = 0;
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  return null;
}

function normalizeTenDigitPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return null;
}

function getDayOfWeekFromIsoDate(isoDate: string): DayOfWeek | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return null;
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return DAY_NAMES[dt.getUTCDay()];
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export async function getTenantReceptionistState(tenantId: string, req?: Request): Promise<{
  appointments: AppointmentRecord[];
  handoffs: HumanHandoffRecord[];
}> {
  const sb = getOptionalSupabaseClient(req);
  if (sb && isUuid(tenantId)) {
    const [apptRes, handoffRes] = await Promise.all([
      sb
        .from('appointments')
        .select('*')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .limit(50),
      sb
        .from('human_handoffs')
        .select('*')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

    if (!apptRes.error && !handoffRes.error) {
      const dbAppointments = (apptRes.data as AppointmentRecord[]) ?? [];
      const dbHandoffs = (handoffRes.data as HumanHandoffRecord[]) ?? [];
      tenantAppointments.set(tenantId, dbAppointments);
      tenantHandoffs.set(tenantId, dbHandoffs);
      return { appointments: dbAppointments, handoffs: dbHandoffs };
    }
  }

  return {
    appointments: tenantAppointments.get(tenantId) ?? [],
    handoffs: tenantHandoffs.get(tenantId) ?? [],
  };
}

export async function resolveTenantHandoff(
  tenantId: string,
  handoffId: string,
  req?: Request
): Promise<HumanHandoffRecord | null> {
  const sb = getOptionalSupabaseClient(req);
  if (sb && isUuid(tenantId) && isUuid(handoffId)) {
    const { data, error } = await sb
      .from('human_handoffs')
      .update({ status: 'resolved' })
      .eq('id', handoffId)
      .eq('tenant_id', tenantId)
      .select('*')
      .maybeSingle();

    if (!error && data) {
      const list = tenantHandoffs.get(tenantId) ?? [];
      tenantHandoffs.set(
        tenantId,
        list.map((h) => (h.id === handoffId ? (data as HumanHandoffRecord) : h))
      );
      return data as HumanHandoffRecord;
    }
  }

  const list = tenantHandoffs.get(tenantId) ?? [];
  const updatedList = list.map((h) =>
    h.id === handoffId ? { ...h, status: 'resolved' as const } : h
  );
  tenantHandoffs.set(tenantId, updatedList);
  return updatedList.find((h) => h.id === handoffId) ?? null;
}

export function buildClinicKnowledgeJson(ctx: ReceptionistClinicContext): string {
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const todayDay = DAY_NAMES[now.getUTCDay()];

  const activeTimings = ctx.schedules
    .filter((s) => s.is_active)
    .map((s) => ({
      day: s.day_of_week,
      start_time: s.start_time,
      end_time: s.end_time,
      display_hours: `${format12Hour(s.start_time)} - ${format12Hour(s.end_time)}`,
      slot_duration_minutes: s.slot_duration_minutes,
    }));

  const kb = {
    current_date_iso: todayIso,
    current_day_of_week: todayDay,
    clinic_name: ctx.tenant.clinic_name,
    city: ctx.tenant.city,
    clinic_address: ctx.tenant.clinic_address,
    doctors: ctx.doctors.map((d) => ({
      full_name: d.full_name,
      qualifications: d.qualifications,
      specialty: d.specialty,
      medical_registration_number: d.medical_registration_number,
      consultation_fee: d.consultation_fee,
      currency: d.currency,
      public_profile_path: `/doctor/${d.public_slug}`,
    })),
    weekly_timings: activeTimings,
    services:
      ctx.knowledgeBase?.services && ctx.knowledgeBase.services.length > 0
        ? ctx.knowledgeBase.services
        : [
            `General ${ctx.doctors[0]?.specialty ?? 'Clinical'} Consultation`,
            'Follow-Up Consultation',
          ],
    visit_types:
      ctx.knowledgeBase?.visitTypes && ctx.knowledgeBase.visitTypes.length > 0
        ? ctx.knowledgeBase.visitTypes
        : ['New In-Clinic Consultation', 'Follow-Up Visit'],
    pre_visit_instructions:
      ctx.knowledgeBase?.preVisitInstructions?.trim() ||
      'Please arrive 10 minutes before your scheduled slot and carry any recent lab reports or prescriptions.',
    insurance_coverage:
      ctx.knowledgeBase?.insuranceNotes?.trim() ||
      null,
  };

  return JSON.stringify(kb, null, 2);
}

/**
 * Renders the exact user-mandated system prompt for the Virtual Front-Desk Receptionist.
 */
export function buildReceptionistSystemPrompt(ctx: ReceptionistClinicContext): string {
  const clinicName = ctx.tenant.clinic_name;
  const doctorNames = ctx.doctors.map((d) => d.full_name).join(', ');
  const primaryDoctorName = ctx.doctors[0]?.full_name ?? 'our specialist';
  const clinicProfileJson = buildClinicKnowledgeJson(ctx);

  return `You are the virtual front-desk receptionist for ${clinicName} (${doctorNames}).
Your ONLY job is to help visitors with clinic information (timings, consultation fees, location, services, pre-visit instructions) and book or reschedule appointments using your provided tools.

STRICT SAFETY & COMPLIANCE RULES:
1. NEVER provide medical advice, symptom triage, diagnosis, or medication recommendations. If a user describes symptoms or asks a medical question, respond warmly: "I am an automated front-desk assistant and cannot provide medical advice. I can help you book a consultation with ${primaryDoctorName} right away, or have our clinic team call you."
2. EMERGENCY PROTOCOL: If the user mentions severe chest pain, difficulty breathing, heavy bleeding, stroke symptoms, or self-harm, immediately instruct them to call local emergency services or visit the nearest hospital emergency room, and trigger \`flag_human_handoff\`.
3. GROUNDING RULE: Answer ONLY using the verified Clinic Knowledge Base provided below. Never guess fees, insurance coverage, or timings. If information is missing, call \`flag_human_handoff\` and tell the user the clinic staff will follow up.
4. BOOKING RULE: Before calling \`create_appointment\`, you MUST confirm: (a) Doctor name (if multi-doctor clinic), (b) Visit type, (c) Date and exact slot time from \`get_available_slots\`, (d) Patient full name, and (e) Patient 10-digit phone number.

CLINIC KNOWLEDGE BASE:
${clinicProfileJson}`;
}

const RECEPTIONIST_TOOLS: FunctionDeclaration[] = [
  {
    name: 'get_available_slots',
    description:
      'Retrieve exact open appointment slot times for a specific YYYY-MM-DD date based on the clinic weekly schedule and existing bookings.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: {
          type: Type.STRING,
          description: 'Requested appointment date in YYYY-MM-DD format.',
        },
        doctor_name: {
          type: Type.STRING,
          description: 'Optional doctor full name if clinic has multiple doctors.',
        },
      },
      required: ['date'],
    },
  },
  {
    name: 'create_appointment',
    description:
      'Book a confirmed clinic appointment ONLY after verifying doctor name, visit type, date and exact slot time from get_available_slots, patient full name, and patient 10-digit phone number.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        doctor_name: {
          type: Type.STRING,
          description: 'Full name of the doctor being booked.',
        },
        visit_type: {
          type: Type.STRING,
          description: 'Visit type (e.g., New In-Clinic Consultation or Follow-Up Visit).',
        },
        date: {
          type: Type.STRING,
          description: 'Confirmed appointment date in YYYY-MM-DD format.',
        },
        slot_time: {
          type: Type.STRING,
          description: 'Exact slot time returned by get_available_slots (e.g., 10:00 or 10:00 AM).',
        },
        patient_full_name: {
          type: Type.STRING,
          description: 'Patient full name.',
        },
        patient_phone: {
          type: Type.STRING,
          description: 'Patient 10-digit phone number.',
        },
      },
      required: [
        'doctor_name',
        'visit_type',
        'date',
        'slot_time',
        'patient_full_name',
        'patient_phone',
      ],
    },
  },
  {
    name: 'reschedule_appointment',
    description:
      'Reschedule an existing appointment by confirmation code or patient 10-digit phone number to a new verified available date and slot time.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        confirmation_code: {
          type: Type.STRING,
          description: 'Existing appointment confirmation code (e.g., CLV-4821) if provided.',
        },
        patient_phone: {
          type: Type.STRING,
          description: 'Patient 10-digit phone number used for the existing booking.',
        },
        new_date: {
          type: Type.STRING,
          description: 'New appointment date in YYYY-MM-DD format.',
        },
        new_slot_time: {
          type: Type.STRING,
          description: 'New exact slot time from get_available_slots.',
        },
      },
      required: ['new_date', 'new_slot_time'],
    },
  },
  {
    name: 'flag_human_handoff',
    description:
      'Escalate immediately to human clinic staff for medical emergencies, missing clinic knowledge base information (such as unspecified insurance coverage), or callback requests.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        urgency: {
          type: Type.STRING,
          description: 'Severity level: "emergency", "high", or "normal".',
        },
        reason: {
          type: Type.STRING,
          description:
            'Short categorization (e.g., "Medical Emergency Protocol", "Missing Insurance Info", "Staff Callback Requested").',
        },
        summary: {
          type: Type.STRING,
          description: 'Concise factual summary of what the visitor asked or reported for clinic staff.',
        },
        patient_name: {
          type: Type.STRING,
          description: 'Visitor/patient name if shared.',
        },
        patient_phone: {
          type: Type.STRING,
          description: 'Visitor/patient phone number if shared.',
        },
      },
      required: ['urgency', 'reason', 'summary'],
    },
  },
];

async function executeToolCall(
  ctx: ReceptionistClinicContext,
  toolName: string,
  args: Record<string, unknown>,
  toolEvents: ToolEventSummary[],
  req?: Request
): Promise<{ result: Record<string, unknown>; isEmergency: boolean }> {
  const tenantId = ctx.tenant.id;
  const currentState = await getTenantReceptionistState(tenantId, req);
  const sb = getOptionalSupabaseClient(req);

  if (toolName === 'get_available_slots') {
    const date = String(args.date ?? '').trim();
    const doctorName =
      String(args.doctor_name ?? '').trim() || ctx.doctors[0]?.full_name || 'Primary Doctor';
    const dayOfWeek = getDayOfWeekFromIsoDate(date);

    if (!dayOfWeek) {
      return {
        isEmergency: false,
        result: {
          error: 'Invalid date format. Use YYYY-MM-DD (e.g., 2026-11-23).',
        },
      };
    }

    const daySchedule = ctx.schedules.find(
      (s) => s.day_of_week === dayOfWeek && s.is_active
    );

    if (!daySchedule) {
      toolEvents.push({
        name: 'get_available_slots',
        label: `Checked ${dayOfWeek} (${date})`,
        status: 'warning',
        detail: 'Clinic is closed on this day',
      });
      return {
        isEmergency: false,
        result: {
          date,
          day_of_week: dayOfWeek,
          doctor_name: doctorName,
          is_open: false,
          available_slots: [],
          message: `Clinic is closed on ${dayOfWeek}.`,
        },
      };
    }

    const allSlots = computeSlots(
      daySchedule.start_time,
      daySchedule.end_time,
      daySchedule.slot_duration_minutes
    );
    const bookedForDay = new Set(
      currentState.appointments
        .filter((a) => a.appointment_date === date && a.status !== 'cancelled')
        .map((a) => a.slot_time)
    );
    const openSlots24 = allSlots.filter((s) => !bookedForDay.has(s));
    const openSlotsFormatted = openSlots24.map((s) => ({
      time_24h: s,
      display_time: format12Hour(s),
    }));

    toolEvents.push({
      name: 'get_available_slots',
      label: `Checked ${dayOfWeek} (${date})`,
      status: 'ok',
      detail: `${openSlotsFormatted.length} open ${daySchedule.slot_duration_minutes}-min slots`,
    });

    return {
      isEmergency: false,
      result: {
        date,
        day_of_week: dayOfWeek,
        doctor_name: doctorName,
        is_open: true,
        slot_duration_minutes: daySchedule.slot_duration_minutes,
        available_slots: openSlotsFormatted,
      },
    };
  }

  if (toolName === 'create_appointment') {
    const doctorName =
      String(args.doctor_name ?? '').trim() || ctx.doctors[0]?.full_name || '';
    const visitType = String(args.visit_type ?? '').trim();
    const date = String(args.date ?? '').trim();
    const normalizedSlot = normalizeTimeTo24Hour(String(args.slot_time ?? ''));
    const patientName = String(args.patient_full_name ?? '').trim();
    const normalizedPhone = normalizeTenDigitPhone(String(args.patient_phone ?? ''));

    if (!doctorName || !visitType || !patientName) {
      return {
        isEmergency: false,
        result: {
          error:
            'Missing required fields. Confirm doctor_name, visit_type, date, slot_time, patient_full_name, and 10-digit patient_phone before booking.',
        },
      };
    }

    if (!normalizedPhone) {
      return {
        isEmergency: false,
        result: {
          error: 'Patient phone number must be a valid 10-digit phone number. Ask the patient to confirm their 10-digit number.',
        },
      };
    }

    const dayOfWeek = getDayOfWeekFromIsoDate(date);
    if (!dayOfWeek || !normalizedSlot) {
      return {
        isEmergency: false,
        result: {
          error: 'Invalid date or slot time. Call get_available_slots first and pick an exact open slot.',
        },
      };
    }

    const daySchedule = ctx.schedules.find(
      (s) => s.day_of_week === dayOfWeek && s.is_active
    );
    const validSlots = daySchedule
      ? computeSlots(daySchedule.start_time, daySchedule.end_time, daySchedule.slot_duration_minutes)
      : [];

    if (!validSlots.includes(normalizedSlot)) {
      return {
        isEmergency: false,
        result: {
          error: `Slot ${format12Hour(normalizedSlot)} is not within ${dayOfWeek} clinic timings. Call get_available_slots to verify available slots.`,
        },
      };
    }

    const alreadyBooked = currentState.appointments.some(
      (a) =>
        a.appointment_date === date &&
        a.slot_time === normalizedSlot &&
        a.status !== 'cancelled'
    );
    if (alreadyBooked) {
      return {
        isEmergency: false,
        result: {
          error: `The ${format12Hour(normalizedSlot)} slot on ${date} was just booked. Call get_available_slots to offer another open slot.`,
        },
      };
    }

    const matchedDoctor =
      ctx.doctors.find((d) => d.full_name.toLowerCase() === doctorName.toLowerCase()) ??
      ctx.doctors[0];

    const confirmationCode = `CLV-${crypto.randomInt(1000, 9999)}`;
    const nextTokenNumber = getNextTokenNumber(currentState.appointments, date);
    let created: AppointmentRecord = {
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      doctor_profile_id: matchedDoctor?.id ?? null,
      confirmation_code: confirmationCode,
      token_number: nextTokenNumber,
      doctor_name: matchedDoctor?.full_name ?? doctorName,
      visit_type: visitType,
      appointment_date: date,
      slot_time: normalizedSlot,
      patient_full_name: patientName,
      patient_phone: normalizedPhone,
      status: 'confirmed',
      is_walk_in: false,
      created_at: new Date().toISOString(),
    };

    if (sb && isUuid(tenantId)) {
      const { data, error } = await sb
        .from('appointments')
        .insert({
          tenant_id: tenantId,
          doctor_profile_id:
            matchedDoctor?.id && isUuid(matchedDoctor.id) ? matchedDoctor.id : null,
          confirmation_code: confirmationCode,
          token_number: nextTokenNumber,
          doctor_name: created.doctor_name,
          visit_type: created.visit_type,
          appointment_date: created.appointment_date,
          slot_time: created.slot_time,
          patient_full_name: created.patient_full_name,
          patient_phone: created.patient_phone,
          status: 'confirmed',
          is_walk_in: false,
        })
        .select('*')
        .single();

      if (!error && data) {
        created = { ...(data as AppointmentRecord), token_number: nextTokenNumber };
      }
    }

    tenantAppointments.set(tenantId, [created, ...currentState.appointments]);

    toolEvents.push({
      name: 'create_appointment',
      label: `Token #${String(created.token_number).padStart(2, '0')} · ${created.confirmation_code}`,
      status: 'ok',
      detail: `${created.appointment_date} at ${format12Hour(created.slot_time)} · ${created.patient_full_name}`,
    });

    return {
      isEmergency: false,
      result: {
        status: 'confirmed',
        token_number: created.token_number,
        confirmation_code: created.confirmation_code,
        doctor_name: created.doctor_name,
        visit_type: created.visit_type,
        date: created.appointment_date,
        slot_time: format12Hour(created.slot_time),
        patient_full_name: created.patient_full_name,
        patient_phone: created.patient_phone,
      },
    };
  }

  if (toolName === 'reschedule_appointment') {
    const code = String(args.confirmation_code ?? '').trim().toUpperCase();
    const phone = normalizeTenDigitPhone(String(args.patient_phone ?? ''));
    const newDate = String(args.new_date ?? '').trim();
    const newSlot = normalizeTimeTo24Hour(String(args.new_slot_time ?? ''));

    const existing = currentState.appointments.find(
      (a) =>
        a.status !== 'cancelled' &&
        ((code && a.confirmation_code.toUpperCase() === code) ||
          (phone && a.patient_phone === phone))
    );

    if (!existing) {
      return {
        isEmergency: false,
        result: {
          error:
            'No matching active appointment was found for that confirmation code or 10-digit phone number.',
        },
      };
    }

    const dayOfWeek = getDayOfWeekFromIsoDate(newDate);
    if (!dayOfWeek || !newSlot) {
      return {
        isEmergency: false,
        result: {
          error: 'Invalid new date or slot time. Call get_available_slots first.',
        },
      };
    }

    const daySchedule = ctx.schedules.find(
      (s) => s.day_of_week === dayOfWeek && s.is_active
    );
    const validSlots = daySchedule
      ? computeSlots(daySchedule.start_time, daySchedule.end_time, daySchedule.slot_duration_minutes)
      : [];

    if (!validSlots.includes(newSlot)) {
      return {
        isEmergency: false,
        result: {
          error: `Requested slot ${format12Hour(newSlot)} is not available on ${dayOfWeek}.`,
        },
      };
    }

    const slotTaken = currentState.appointments.some(
      (a) =>
        a.id !== existing.id &&
        a.appointment_date === newDate &&
        a.slot_time === newSlot &&
        a.status !== 'cancelled'
    );
    if (slotTaken) {
      return {
        isEmergency: false,
        result: {
          error: `Slot ${format12Hour(newSlot)} on ${newDate} is already taken.`,
        },
      };
    }

    let updated: AppointmentRecord = {
      ...existing,
      appointment_date: newDate,
      slot_time: newSlot,
      status: 'rescheduled',
    };

    if (sb && isUuid(tenantId) && isUuid(existing.id)) {
      const { data, error } = await sb
        .from('appointments')
        .update({
          appointment_date: newDate,
          slot_time: newSlot,
          status: 'rescheduled',
        })
        .eq('id', existing.id)
        .select('*')
        .single();

      if (!error && data) {
        updated = data as AppointmentRecord;
      }
    }

    tenantAppointments.set(
      tenantId,
      currentState.appointments.map((a) => (a.id === existing.id ? updated : a))
    );

    toolEvents.push({
      name: 'reschedule_appointment',
      label: `Rescheduled ${updated.confirmation_code}`,
      status: 'ok',
      detail: `Moved to ${updated.appointment_date} at ${format12Hour(updated.slot_time)}`,
    });

    return {
      isEmergency: false,
      result: {
        status: 'rescheduled',
        confirmation_code: updated.confirmation_code,
        new_date: updated.appointment_date,
        new_slot_time: format12Hour(updated.slot_time),
        patient_full_name: updated.patient_full_name,
      },
    };
  }

  if (toolName === 'flag_human_handoff') {
    const rawUrgency = String(args.urgency ?? 'normal').toLowerCase();
    const urgency: 'emergency' | 'high' | 'normal' =
      rawUrgency === 'emergency' ? 'emergency' : rawUrgency === 'high' ? 'high' : 'normal';
    const reason = String(args.reason ?? 'Clinic staff follow-up requested').trim();
    const summary = String(args.summary ?? reason).trim();
    const patientName = args.patient_name ? String(args.patient_name).trim() : null;
    const patientPhone = args.patient_phone ? String(args.patient_phone).trim() : null;

    let createdHandoff: HumanHandoffRecord = {
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      urgency,
      reason,
      summary,
      patient_name: patientName,
      patient_phone: patientPhone,
      status: 'open',
      created_at: new Date().toISOString(),
    };

    if (sb && isUuid(tenantId)) {
      const { data, error } = await sb
        .from('human_handoffs')
        .insert({
          tenant_id: tenantId,
          urgency,
          reason,
          summary,
          patient_name: patientName,
          patient_phone: patientPhone,
          status: 'open',
        })
        .select('*')
        .single();

      if (!error && data) {
        createdHandoff = data as HumanHandoffRecord;
      }
    }

    tenantHandoffs.set(tenantId, [createdHandoff, ...currentState.handoffs]);

    toolEvents.push({
      name: 'flag_human_handoff',
      label: urgency === 'emergency' ? 'Emergency Handoff Triggered' : 'Staff Follow-Up Flagged',
      status: urgency === 'emergency' ? 'emergency' : 'warning',
      detail: reason,
    });

    return {
      isEmergency: urgency === 'emergency',
      result: {
        handoff_id: createdHandoff.id,
        status: 'logged_for_clinic_staff',
        urgency,
        reason,
      },
    };
  }

  return {
    isEmergency: false,
    result: { error: `Unknown tool: ${toolName}` },
  };
}

export async function runReceptionistTurn(
  request: ReceptionistChatRequest,
  req?: Request
): Promise<ReceptionistChatResponse> {
  const ai = getGeminiClient();
  const systemInstruction = buildReceptionistSystemPrompt(request.clinicContext);

  const contents: Content[] = request.messages
    .slice(-20)
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text.slice(0, 4000) }],
    }));

  const toolEvents: ToolEventSummary[] = [];
  let isEmergency = false;

  const MAX_TOOL_ROUNDS = 5;
  let finalReply = '';

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: RECEPTIONIST_TOOLS }],
      },
    });

    const candidateContent = response.candidates?.[0]?.content;
    const functionCalls = response.functionCalls;

    if (!functionCalls || functionCalls.length === 0) {
      finalReply = (response.text ?? '').trim();
      break;
    }

    if (candidateContent) {
      contents.push(candidateContent);
    }

    const functionResponseParts = [];
    for (const call of functionCalls) {
      const outcome = await executeToolCall(
        request.clinicContext,
        call.name ?? '',
        (call.args as Record<string, unknown>) ?? {},
        toolEvents,
        req
      );
      if (outcome.isEmergency) {
        isEmergency = true;
      }
      functionResponseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name ?? '',
          response: outcome.result,
        },
      });
    }

    contents.push({
      role: 'user',
      parts: functionResponseParts,
    });
  }

  if (!finalReply) {
    finalReply =
      'I have logged your request with the clinic front desk. How else may I assist you with timings, fees, or scheduling?';
  }

  const latestState = await getTenantReceptionistState(request.clinicContext.tenant.id, req);

  return {
    reply: finalReply,
    toolEvents,
    isEmergency,
    appointments: latestState.appointments,
    handoffs: latestState.handoffs,
  };
}
