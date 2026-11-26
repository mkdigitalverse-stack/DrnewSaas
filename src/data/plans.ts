import type { CurrencyCode, DayOfWeek, DayTimingInput, PlanDefinition, PlanTier } from '../types/database';

export const DAYS_OF_WEEK: DayOfWeek[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

export const SLOT_DURATION_OPTIONS = [10, 15, 20, 30] as const;

export const MEDICAL_SPECIALTIES = [
  'Internal Medicine',
  'Cardiology',
  'Dermatology',
  'Pediatrics',
  'Orthopedics',
  'Obstetrics & Gynecology',
  'Neurology',
  'Ophthalmology',
  'ENT (Otolaryngology)',
  'Psychiatry',
  'Endocrinology',
  'Gastroenterology',
  'Pulmonology',
  'Dentistry',
  'General Practice',
] as const;

export const DEFAULT_WEEKLY_TIMINGS: DayTimingInput[] = [
  { day_of_week: 'Monday', is_active: true, start_time: '09:30', end_time: '17:30' },
  { day_of_week: 'Tuesday', is_active: true, start_time: '09:30', end_time: '17:30' },
  { day_of_week: 'Wednesday', is_active: true, start_time: '09:30', end_time: '17:30' },
  { day_of_week: 'Thursday', is_active: true, start_time: '09:30', end_time: '17:30' },
  { day_of_week: 'Friday', is_active: true, start_time: '09:30', end_time: '17:30' },
  { day_of_week: 'Saturday', is_active: true, start_time: '10:00', end_time: '14:00' },
  { day_of_week: 'Sunday', is_active: false, start_time: '10:00', end_time: '13:00' },
];

export const PLANS: PlanDefinition[] = [
  {
    id: 'starter',
    name: 'Starter',
    audience: 'For independent physicians',
    priceInr: 999,
    priceUsd: 49,
    maxDoctors: 1,
    maxStaff: 0,
    articlesLimit: 2,
    hasAiReceptionist: false,
    hasLiveTv: false,
    hasCustomDomain: false,
    hasHumanSeoQueue: false,
    hasSocialRepurposing: false,
    summary:
      'Launch a verified 1-page clinic website, structured slot booking, printable Desk QR Standee, and patient authority articles.',
    limits: {
      doctors: '1 Doctor',
      staff: 'Doctor Self-Managed',
      articles: '2 Authority Articles / mo',
      highlights: '1-Page Site + Desk QR',
    },
    features: [
      '1 Doctor verified profile & 1-Page Clinic Site',
      'Online slot booking & PDF appointment receipts',
      'Printable Desk QR Standee for your clinic counter',
      '2 compliant Authority Articles per month',
    ],
  },
  {
    id: 'growth',
    name: 'Growth',
    audience: 'For high-volume solo clinics',
    priceInr: 1999,
    priceUsd: 99,
    maxDoctors: 1,
    maxStaff: 1,
    articlesLimit: 4,
    hasAiReceptionist: true,
    hasLiveTv: false,
    hasCustomDomain: false,
    hasHumanSeoQueue: false,
    hasSocialRepurposing: false,
    recommended: true,
    summary:
      'Add a 24/7 Web AI Receptionist, front-desk staff login, 1-click WhatsApp sharing, and automated Google Review growth.',
    limits: {
      doctors: '1 Doctor',
      staff: '1 Receptionist Seat',
      articles: '4 Authority Articles / mo',
      highlights: '24/7 AI Receptionist',
    },
    features: [
      'Everything in Starter + 1 Receptionist staff account',
      '24/7 Web AI Receptionist with safety guardrails',
      '1-Click WhatsApp Share & Google Review Booster',
      '4 compliant Authority Articles per month',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    audience: 'For polyclinics & group practices',
    priceInr: 3499,
    priceUsd: 299,
    maxDoctors: 3,
    maxStaff: 2,
    articlesLimit: 8,
    hasAiReceptionist: true,
    hasLiveTv: true,
    hasCustomDomain: true,
    hasHumanSeoQueue: false,
    hasSocialRepurposing: false,
    summary:
      'Scale to 3 doctors with custom domain mapping, live Waiting-Room TV token display, and Voice-to-Article AI Co-Pilot.',
    limits: {
      doctors: 'Up to 3 Doctors',
      staff: '2 Staff Accounts',
      articles: '8 Authority Articles / mo',
      highlights: 'TV Token Screen + Voice AI',
    },
    features: [
      'Up to 3 Doctors & 2 front-desk staff accounts',
      'Custom clinic domain with SSL certificate',
      'Live Waiting-Room TV Token Screen',
      'Voice-to-Article AI Co-Pilot (8 Articles / mo)',
    ],
  },
  {
    id: 'elite',
    name: 'Elite',
    audience: 'For multi-branch clinics & hospitals',
    priceInr: 5999,
    priceUsd: 499,
    maxDoctors: 10,
    maxStaff: 5,
    articlesLimit: 12,
    hasAiReceptionist: true,
    hasLiveTv: true,
    hasCustomDomain: true,
    hasHumanSeoQueue: true,
    hasSocialRepurposing: true,
    summary:
      'Multi-branch practice hub with social repurposing, 12 monthly authority articles, and a dedicated human SEO content assistant.',
    limits: {
      doctors: 'Up to 10 Doctors',
      staff: '5 Staff Accounts',
      articles: '12 Authority Articles / mo',
      highlights: 'Multi-Branch + Human SEO',
    },
    features: [
      'Up to 10 Doctors, 5 Staff & Multi-Branch routing',
      'Social media repurposing from published guides',
      '12 compliant Authority Articles per month',
      'Dedicated Human SEO Content Assistant',
    ],
  },
];

export function getPlanById(tier: PlanTier | string): PlanDefinition {
  return PLANS.find((p) => p.id === tier) ?? PLANS[0];
}

export function formatPlanPrice(plan: PlanDefinition, currency: CurrencyCode): string {
  if (currency === 'INR') {
    return `₹${plan.priceInr.toLocaleString('en-IN')}`;
  }
  return `$${plan.priceUsd.toLocaleString('en-US')}`;
}

export function formatFee(amount: number, currency: CurrencyCode): string {
  if (currency === 'INR') {
    return `₹${Number(amount).toLocaleString('en-IN')}`;
  }
  return `$${Number(amount).toLocaleString('en-US')}`;
}

export function generateDoctorSlug(fullName: string): string {
  const cleaned = fullName
    .toLowerCase()
    .trim()
    .replace(/\./g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  if (!cleaned) return '';
  return cleaned.startsWith('dr-') ? cleaned : `dr-${cleaned}`;
}

export function parseTimeToMinutes(timeStr: string): number {
  const [hStr, mStr] = timeStr.split(':');
  const hours = Number(hStr);
  const minutes = Number(mStr);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return 0;
  return hours * 60 + minutes;
}

export function formatTime12Hour(timeStr: string): string {
  const total = parseTimeToMinutes(timeStr);
  const hours24 = Math.floor(total / 60) % 24;
  const minutes = total % 60;
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(minutes).padStart(2, '0')} ${period}`;
}

export function computeDailySlots(
  startTime: string,
  endTime: string,
  slotDurationMinutes: number
): string[] {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (slotDurationMinutes <= 0 || end <= start) return [];

  const slots: string[] = [];
  for (let current = start; current + slotDurationMinutes <= end; current += slotDurationMinutes) {
    const hh = String(Math.floor(current / 60)).padStart(2, '0');
    const mm = String(current % 60).padStart(2, '0');
    slots.push(`${hh}:${mm}`);
  }
  return slots;
}
