export type PlanTier = 'starter' | 'growth' | 'pro' | 'elite';

export type CurrencyCode = 'INR' | 'USD';

export type ClinicCountry = 'IN' | 'International';

export type DayOfWeek =
  | 'Monday'
  | 'Tuesday'
  | 'Wednesday'
  | 'Thursday'
  | 'Friday'
  | 'Saturday'
  | 'Sunday';

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: 'receptionist' | 'clinic_manager';
  added_at: string;
}

export interface ClinicKnowledgeBaseExtras {
  services: string[];
  visitTypes: string[];
  preVisitInstructions: string;
  insuranceNotes: string;
}

export interface Tenant {
  id: string;
  owner_user_id: string;
  clinic_name: string;
  city: string;
  clinic_address: string;
  country: ClinicCountry;
  google_review_url?: string | null;
  custom_domain?: string | null;
  ai_receptionist_enabled?: boolean | null;
  knowledge_base?: ClinicKnowledgeBaseExtras | null;
  staff_members?: StaffMember[] | null;
  created_at: string;
}

export interface TenantEntitlement {
  id: string;
  tenant_id: string;
  plan_tier: PlanTier;
  max_doctors: number;
  articles_limit: number;
  status: 'active' | 'trialing' | 'past_due' | 'canceled';
  created_at: string;
}

export interface DoctorProfile {
  id: string;
  tenant_id: string;
  user_id: string;
  full_name: string;
  public_slug: string;
  qualifications: string;
  specialty: string;
  medical_registration_number: string;
  city: string;
  clinic_address: string;
  consultation_fee: number;
  currency: CurrencyCode;
  short_bio: string;
  include_in_directory: boolean;
  created_at: string;
}

export interface DoctorSchedule {
  id: string;
  tenant_id: string;
  doctor_profile_id: string;
  day_of_week: DayOfWeek;
  start_time: string;
  end_time: string;
  slot_duration_minutes: number;
  is_active: boolean;
  created_at?: string;
}

export interface TeamDoctorRecord {
  profile: DoctorProfile;
  schedules: DoctorSchedule[];
}

export interface PracticeBundle {
  tenant: Tenant;
  entitlement: TenantEntitlement;
  doctorProfile: DoctorProfile;
  schedules: DoctorSchedule[];
  teamDoctors?: TeamDoctorRecord[];
  staffMembers?: StaffMember[];
}

export interface DayTimingInput {
  day_of_week: DayOfWeek;
  is_active: boolean;
  start_time: string;
  end_time: string;
}

export interface OnboardingFormInput {
  clinicName: string;
  city: string;
  clinicAddress: string;
  country: ClinicCountry;
  googleReviewUrl: string;
  doctorFullName: string;
  publicSlug: string;
  qualifications: string;
  specialty: string;
  medicalRegistrationNumber: string;
  consultationFee: number;
  currency: CurrencyCode;
  shortBio: string;
  includeInDirectory: boolean;
  slotDurationMinutes: number;
  weeklyTimings: DayTimingInput[];
}

export interface TeamDoctorFormInput {
  fullName: string;
  qualifications: string;
  specialty: string;
  medicalRegistrationNumber: string;
  consultationFee: number;
  currency: CurrencyCode;
  shortBio: string;
  includeInDirectory: boolean;
  slotDurationMinutes: number;
  weeklyTimings: DayTimingInput[];
}

export interface PlanDefinition {
  id: PlanTier;
  name: string;
  audience: string;
  priceInr: number;
  priceUsd: number;
  maxDoctors: number;
  maxStaff: number;
  articlesLimit: number;
  hasAiReceptionist: boolean;
  hasLiveTv: boolean;
  hasCustomDomain: boolean;
  hasHumanSeoQueue: boolean;
  hasSocialRepurposing: boolean;
  summary: string;
  recommended?: boolean;
  limits: {
    doctors: string;
    staff: string;
    articles: string;
    highlights: string;
  };
  features: string[];
}

export type AppointmentStatus =
  | 'confirmed'
  | 'checked_in'
  | 'completed'
  | 'rescheduled'
  | 'cancelled';

export type PaymentMode = 'UPI' | 'Cash' | 'Card';

export interface AppointmentRecord {
  id: string;
  tenant_id: string;
  doctor_profile_id?: string | null;
  confirmation_code: string;
  token_number: number;
  doctor_name: string;
  visit_type: string;
  appointment_date: string;
  slot_time: string;
  patient_full_name: string;
  patient_phone: string;
  status: AppointmentStatus;
  is_walk_in?: boolean;
  receipt_number?: string | null;
  payment_amount?: number | null;
  payment_mode?: PaymentMode | null;
  paid_at?: string | null;
  created_at: string;
}

export interface HumanHandoffRecord {
  id: string;
  tenant_id: string;
  urgency: 'emergency' | 'high' | 'normal';
  reason: string;
  summary: string;
  patient_name?: string | null;
  patient_phone?: string | null;
  status: 'open' | 'resolved';
  created_at: string;
}

export interface ToolEventSummary {
  name: 'get_available_slots' | 'create_appointment' | 'reschedule_appointment' | 'flag_human_handoff';
  label: string;
  status: 'ok' | 'warning' | 'emergency';
  detail: string;
}

export interface ReceptionistChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  toolEvents?: ToolEventSummary[];
  isEmergency?: boolean;
}

export type RegionComplianceProfile = 'IN_NMC' | 'US_HIPAA_FTC' | 'GLOBAL';

export type ArticleWorkflowStatus = 'draft' | 'awaiting_doctor_approval' | 'published';

export interface ArticleSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface ArticleWhenToSeeDoctor {
  heading: string;
  summary: string;
  red_flags: string[];
}

export interface ArticleFaq {
  question: string;
  answer: string;
}

export interface ComplianceCheckResult {
  passed: boolean;
  checks: Array<{
    label: string;
    passed: boolean;
    detail: string;
  }>;
}

export interface DoctorArticle {
  id: string;
  tenant_id: string;
  doctor_profile_id?: string | null;
  doctor_name: string;
  doctor_slug?: string | null;
  specialty?: string | null;
  slug: string;
  title: string;
  meta_description: string;
  region_compliance_profile: RegionComplianceProfile;
  country: string;
  city: string;
  word_count: number;
  reading_time_minutes: number;
  transcript?: string | null;
  intro: string;
  sections: ArticleSection[];
  when_to_see_doctor: ArticleWhenToSeeDoctor;
  faqs: ArticleFaq[];
  disclaimer: string;
  status: ArticleWorkflowStatus;
  author_source?: 'doctor' | 'seo_assistant';
  seo_assistant_notes?: string | null;
  doctor_approved_at?: string | null;
  doctor_approved_by?: string | null;
  compliance?: ComplianceCheckResult;
  created_at: string;
}

export interface DirectoryDoctorEntry {
  tenant: Tenant;
  doctorProfile: DoctorProfile;
  schedules: DoctorSchedule[];
  knowledgeBase?: ClinicKnowledgeBaseExtras;
  isSeededSample?: boolean;
}
