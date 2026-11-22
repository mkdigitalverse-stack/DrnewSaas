import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  LayoutDashboard,
  ListOrdered,
  Loader2,
  LogOut,
  Menu,
  MessageSquareText,
  QrCode,
  Settings,
  Share2,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  DAYS_OF_WEEK,
  MEDICAL_SPECIALTIES,
  PLANS,
  SLOT_DURATION_OPTIONS,
  computeDailySlots,
  formatFee,
  formatPlanPrice,
  formatTime12Hour,
  getPlanById,
} from '../data/plans';
import type {
  AppointmentRecord,
  ClinicCountry,
  ClinicKnowledgeBaseExtras,
  CurrencyCode,
  DayTimingInput,
  HumanHandoffRecord,
  PlanTier,
  PracticeBundle,
} from '../types/database';
import { ArticleStudio } from './ArticleStudio';
import { DeskQrPosterModal } from './DeskQrPosterModal';
import { FrontDeskReceptionist } from './FrontDeskReceptionist';
import { DatabaseSettingsButton } from './SupabaseSetupCard';

type DashboardTab =
  | 'overview'
  | 'queue'
  | 'website'
  | 'articles'
  | 'receptionist'
  | 'settings';

interface ClinicDashboardProps {
  bundle: PracticeBundle;
  knowledgeBase: ClinicKnowledgeBaseExtras;
  userEmail: string;
  isPreviewMode: boolean;
  onUpdateKnowledgeBase: (next: ClinicKnowledgeBaseExtras) => void;
  onUpdateProfile: (updates: {
    clinicName: string;
    fullName: string;
    qualifications: string;
    specialty: string;
    medicalRegistrationNumber: string;
    city: string;
    clinicAddress: string;
    country: ClinicCountry;
    googleReviewUrl: string;
    consultationFee: number;
    currency: CurrencyCode;
    shortBio: string;
    includeInDirectory: boolean;
  }) => Promise<void>;
  onUpdateSchedules: (
    weeklyTimings: DayTimingInput[],
    slotDurationMinutes: number
  ) => Promise<void>;
  onUpdatePlanTier: (tier: PlanTier) => Promise<void>;
  onOpenPublicProfile: (slug: string) => void;
  onSignOut: () => void;
  onOpenDatabaseSettings: () => void;
}

const NAV_ITEMS: Array<{ id: DashboardTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'queue', label: "Today's Queue", icon: ListOrdered },
  { id: 'website', label: 'My 1-Page Website', icon: Globe },
  { id: 'articles', label: 'Authority Articles', icon: FileText },
  { id: 'receptionist', label: 'AI Receptionist', icon: MessageSquareText },
  { id: 'settings', label: 'Clinic Settings', icon: Settings },
];

export function ClinicDashboard({
  bundle,
  knowledgeBase,
  userEmail,
  isPreviewMode,
  onUpdateKnowledgeBase,
  onUpdateProfile,
  onUpdateSchedules,
  onUpdatePlanTier,
  onOpenPublicProfile,
  onSignOut,
  onOpenDatabaseSettings,
}: ClinicDashboardProps) {
  const { tenant, entitlement, doctorProfile, schedules } = bundle;
  const activePlan = getPlanById(entitlement.plan_tier);

  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);

  // Receptionist Appointments & Human Handoff State
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [handoffs, setHandoffs] = useState<HumanHandoffRecord[]>([]);
  const [queueCheckins, setQueueCheckins] = useState<Record<string, 'waiting' | 'in_room' | 'done'>>({});
  const [showPromptInspector, setShowPromptInspector] = useState(false);

  // Knowledge Base Editor Form State
  const [kbServicesText, setKbServicesText] = useState(() => knowledgeBase.services.join(', '));
  const [kbVisitTypesText, setKbVisitTypesText] = useState(() =>
    knowledgeBase.visitTypes.join(', ')
  );
  const [kbPreVisit, setKbPreVisit] = useState(knowledgeBase.preVisitInstructions);
  const [kbInsurance, setKbInsurance] = useState(knowledgeBase.insuranceNotes);
  const [kbSavedNotice, setKbSavedNotice] = useState(false);

  // Editable Profile & Clinic Settings State
  const [profileForm, setProfileForm] = useState({
    clinicName: tenant.clinic_name,
    fullName: doctorProfile.full_name,
    qualifications: doctorProfile.qualifications,
    specialty: doctorProfile.specialty,
    medicalRegistrationNumber: doctorProfile.medical_registration_number,
    city: doctorProfile.city,
    clinicAddress: doctorProfile.clinic_address,
    country: tenant.country,
    googleReviewUrl: tenant.google_review_url ?? '',
    consultationFee: String(doctorProfile.consultation_fee),
    currency: doctorProfile.currency,
    shortBio: doctorProfile.short_bio ?? '',
    includeInDirectory: doctorProfile.include_in_directory ?? true,
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Editable Weekly Timings State
  const initialSlotDuration = schedules[0]?.slot_duration_minutes ?? 15;
  const [slotDurationMinutes, setSlotDurationMinutes] = useState<number>(initialSlotDuration);
  const [timingsForm, setTimingsForm] = useState<DayTimingInput[]>(() =>
    DAYS_OF_WEEK.map((day) => {
      const existing = schedules.find((s) => s.day_of_week === day);
      return {
        day_of_week: day,
        is_active: Boolean(existing?.is_active),
        start_time: existing?.start_time ?? '09:30',
        end_time: existing?.end_time ?? '17:30',
      };
    })
  );
  const [savingTimings, setSavingTimings] = useState(false);
  const [timingsNotice, setTimingsNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Plan Switching State
  const [billingCurrency, setBillingCurrency] = useState<CurrencyCode>(
    tenant.country === 'International' ? 'USD' : 'INR'
  );
  const [updatingPlan, setUpdatingPlan] = useState<PlanTier | null>(null);
  const [billingNotice, setBillingNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadReceptionistState = useCallback(async () => {
    try {
      const res = await fetch(`/api/receptionist/state/${encodeURIComponent(tenant.id)}`);
      if (!res.ok) return;
      const data = await res.json();
      setAppointments(data.appointments ?? []);
      setHandoffs(data.handoffs ?? []);
    } catch {
      // Ignore network errors while background syncing
    }
  }, [tenant.id]);

  useEffect(() => {
    loadReceptionistState();
  }, [loadReceptionistState]);

  const openHandoffsCount = useMemo(
    () => handoffs.filter((h) => h.status === 'open').length,
    [handoffs]
  );

  const relativeProfilePath = `/doctor/${doctorProfile.public_slug}`;
  const fullProfileUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${relativeProfilePath}`
      : relativeProfilePath;

  const totalWeeklySlots = useMemo(() => {
    return schedules.reduce((sum, s) => {
      if (!s.is_active) return sum;
      return sum + computeDailySlots(s.start_time, s.end_time, s.slot_duration_minutes).length;
    }, 0);
  }, [schedules]);

  const todayName = useMemo(() => {
    const dayIdx = new Date().getDay();
    const map = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return map[dayIdx];
  }, []);

  const todaySchedule = useMemo(
    () => schedules.find((s) => s.day_of_week === todayName && s.is_active) ?? null,
    [schedules, todayName]
  );

  const compiledSystemPromptPreview = useMemo(() => {
    const clinicProfileJson = JSON.stringify(
      {
        clinic_name: tenant.clinic_name,
        city: tenant.city,
        clinic_address: tenant.clinic_address,
        doctors: [
          {
            full_name: doctorProfile.full_name,
            qualifications: doctorProfile.qualifications,
            specialty: doctorProfile.specialty,
            medical_registration_number: doctorProfile.medical_registration_number,
            consultation_fee: doctorProfile.consultation_fee,
            currency: doctorProfile.currency,
          },
        ],
        weekly_timings: schedules
          .filter((s) => s.is_active)
          .map((s) => ({
            day: s.day_of_week,
            start_time: s.start_time,
            end_time: s.end_time,
            slot_duration_minutes: s.slot_duration_minutes,
          })),
        services: knowledgeBase.services,
        visit_types: knowledgeBase.visitTypes,
        pre_visit_instructions: knowledgeBase.preVisitInstructions,
        insurance_coverage: knowledgeBase.insuranceNotes.trim() || null,
      },
      null,
      2
    );

    return `You are the virtual front-desk receptionist for ${tenant.clinic_name} (${doctorProfile.full_name}).
Your ONLY job is to help visitors with clinic information (timings, consultation fees, location, services, pre-visit instructions) and book or reschedule appointments using your provided tools.

STRICT SAFETY & COMPLIANCE RULES:
1. NEVER provide medical advice, symptom triage, diagnosis, or medication recommendations. If a user describes symptoms or asks a medical question, respond warmly: "I am an automated front-desk assistant and cannot provide medical advice. I can help you book a consultation with ${doctorProfile.full_name} right away, or have our clinic team call you."
2. EMERGENCY PROTOCOL: If the user mentions severe chest pain, difficulty breathing, heavy bleeding, stroke symptoms, or self-harm, immediately instruct them to call local emergency services or visit the nearest hospital emergency room, and trigger \`flag_human_handoff\`.
3. GROUNDING RULE: Answer ONLY using the verified Clinic Knowledge Base provided below. Never guess fees, insurance coverage, or timings. If information is missing, call \`flag_human_handoff\` and tell the user the clinic staff will follow up.
4. BOOKING RULE: Before calling \`create_appointment\`, you MUST confirm: (a) Doctor name (if multi-doctor clinic), (b) Visit type, (c) Date and exact slot time from \`get_available_slots\`, (d) Patient full name, and (e) Patient 10-digit phone number.

CLINIC KNOWLEDGE BASE:
${clinicProfileJson}`;
  }, [tenant, doctorProfile, schedules, knowledgeBase]);

  const handleCopyLink = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(fullProfileUrl);
      } else {
        const tempInput = document.createElement('input');
        tempInput.value = fullProfileUrl;
        document.body.appendChild(tempInput);
        tempInput.select();
        document.execCommand('copy');
        document.body.removeChild(tempInput);
      }
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleSaveKnowledgeBase = (e: FormEvent) => {
    e.preventDefault();
    const services = kbServicesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const visitTypes = kbVisitTypesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    onUpdateKnowledgeBase({
      services: services.length > 0 ? services : [`General ${doctorProfile.specialty} Consultation`],
      visitTypes:
        visitTypes.length > 0 ? visitTypes : ['New In-Clinic Consultation', 'Follow-Up Visit'],
      preVisitInstructions: kbPreVisit.trim(),
      insuranceNotes: kbInsurance.trim(),
    });
    setKbSavedNotice(true);
    window.setTimeout(() => setKbSavedNotice(false), 2400);
  };

  const handleResolveHandoff = async (handoffId: string) => {
    try {
      const res = await fetch(
        `/api/receptionist/handoffs/${encodeURIComponent(tenant.id)}/${encodeURIComponent(handoffId)}/resolve`,
        { method: 'PATCH' }
      );
      if (!res.ok) return;
      setHandoffs((prev) =>
        prev.map((h) => (h.id === handoffId ? { ...h, status: 'resolved' } : h))
      );
    } catch {
      // ignore
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileNotice(null);
    const feeNum = Number(profileForm.consultationFee);
    if (
      !profileForm.clinicName.trim() ||
      !profileForm.fullName.trim() ||
      Number.isNaN(feeNum) ||
      feeNum < 0
    ) {
      setProfileNotice({
        type: 'error',
        text: 'Verify clinic name, doctor name, and consultation fee.',
      });
      return;
    }

    setSavingProfile(true);
    try {
      await onUpdateProfile({
        clinicName: profileForm.clinicName.trim(),
        fullName: profileForm.fullName.trim(),
        qualifications: profileForm.qualifications.trim(),
        specialty: profileForm.specialty.trim(),
        medicalRegistrationNumber: profileForm.medicalRegistrationNumber.trim(),
        city: profileForm.city.trim(),
        clinicAddress: profileForm.clinicAddress.trim(),
        country: profileForm.country,
        googleReviewUrl: profileForm.googleReviewUrl.trim(),
        consultationFee: feeNum,
        currency: profileForm.currency,
        shortBio: profileForm.shortBio.trim(),
        includeInDirectory: profileForm.includeInDirectory,
      });
      setProfileNotice({ type: 'success', text: 'Clinic and doctor details saved.' });
    } catch (err) {
      setProfileNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save updates.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveTimings = async (e: FormEvent) => {
    e.preventDefault();
    setTimingsNotice(null);
    const enabled = timingsForm.filter((d) => d.is_active);
    if (enabled.length === 0) {
      setTimingsNotice({ type: 'error', text: 'Enable at least one active consultation day.' });
      return;
    }
    for (const day of enabled) {
      if (computeDailySlots(day.start_time, day.end_time, slotDurationMinutes).length === 0) {
        setTimingsNotice({
          type: 'error',
          text: `${day.day_of_week} end time must be at least ${slotDurationMinutes} minutes after start time.`,
        });
        return;
      }
    }

    setSavingTimings(true);
    try {
      await onUpdateSchedules(timingsForm, slotDurationMinutes);
      setTimingsNotice({ type: 'success', text: 'Weekly timings and slot duration saved.' });
    } catch (err) {
      setTimingsNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save weekly schedule.',
      });
    } finally {
      setSavingTimings(false);
    }
  };

  const handleSelectPlan = async (tier: PlanTier) => {
    if (tier === entitlement.plan_tier) return;
    setBillingNotice(null);
    setUpdatingPlan(tier);
    try {
      await onUpdatePlanTier(tier);
      setBillingNotice({
        type: 'success',
        text: `Active clinic entitlement updated to ${getPlanById(tier).name}.`,
      });
    } catch (err) {
      setBillingNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update plan entitlement.',
      });
    } finally {
      setUpdatingPlan(null);
    }
  };

  const cycleQueueStatus = (id: string) => {
    setQueueCheckins((prev) => {
      const current = prev[id] ?? 'waiting';
      const next = current === 'waiting' ? 'in_room' : current === 'in_room' ? 'done' : 'waiting';
      return { ...prev, [id]: next };
    });
  };

  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `Book an appointment or view consultation timings for ${doctorProfile.full_name} (${tenant.clinic_name}): ${fullProfileUrl}`
  )}`;

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-white">
      {/* Brand + Clinic Summary */}
      <div className="px-5 py-5 border-b border-slate-200">
        <div className="flex items-center justify-between gap-2">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900">
            Cliniva
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation drawer"
            className="lg:hidden p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="mt-3 text-sm font-semibold text-slate-900 truncate">{tenant.clinic_name}</p>
        <p className="text-xs text-slate-500 truncate">{doctorProfile.full_name}</p>

        <div className="mt-4 pt-3.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-500">Active Plan</span>
          <span className="inline-flex items-center px-2.5 py-0.5 font-semibold text-teal-900 bg-teal-50 border border-teal-200 rounded-md whitespace-nowrap">
            {activePlan.name}
          </span>
        </div>
      </div>

      {/* 6 Core Sidebar Navigation Items */}
      <nav aria-label="Clinic dashboard navigation" className="flex-1 px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'receptionist' && openHandoffsCount > 0 && (
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    isActive ? 'text-amber-300' : 'text-amber-700'
                  }`}
                >
                  {openHandoffsCount}
                </span>
              )}
              {item.id === 'queue' && appointments.length > 0 && (
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    isActive ? 'text-teal-300' : 'text-teal-800'
                  }`}
                >
                  {appointments.length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Account Footer */}
      <div className="px-4 py-4 border-t border-slate-200">
        <p className="text-xs text-slate-500 truncate mb-2.5" title={userEmail}>
          {userEmail}
        </p>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Fixed Sidebar (260px) */}
      <aside className="hidden lg:block w-[260px] shrink-0 border-r border-slate-200 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-[272px] max-w-[85vw] h-full border-r border-slate-200 shadow-xl">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar: Clinic Name, Active Plan Badge, Preview /doctor/[slug], Copy Profile Link, Download Desk QR Poster */}
        <header className="sticky top-0 z-20 min-h-16 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-5 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2.5 min-w-0">
              <span className="font-display text-sm sm:text-base font-bold text-slate-900 truncate max-w-[180px] sm:max-w-[260px]">
                {tenant.clinic_name}
              </span>
              <span
                data-testid="active-plan-badge"
                className="inline-flex items-center px-2.5 py-0.5 text-xs font-semibold text-teal-900 bg-teal-50 border border-teal-200 rounded-md whitespace-nowrap shrink-0"
              >
                {activePlan.name}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenPublicProfile(doctorProfile.public_slug)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-mono text-teal-800 bg-teal-50/70 hover:bg-teal-100/80 border border-teal-200/80 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="max-w-[160px] truncate">{relativeProfilePath}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </button>

            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-teal-700" />
                  <span className="text-teal-800">Link Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                  <span>Copy Profile Link</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setQrModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Download Desk QR Poster</span>
            </button>

            <DatabaseSettingsButton onClick={onOpenDatabaseSettings} />
          </div>
        </header>

        <main className="flex-1 p-5 lg:p-8 max-w-6xl w-full mx-auto space-y-8">
          {isPreviewMode && (
            <div className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              Running in Local Walkthrough Mode. Add <code className="font-mono">VITE_SUPABASE_URL</code>{' '}
              and <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> to persist clinic
              records to Supabase Postgres.
            </div>
          )}

          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-8">
              {/* Primary Clinic Hub Card */}
              <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                  <div className="min-w-0">
                    <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                      {doctorProfile.full_name}
                    </h1>
                    <p className="mt-1 text-sm text-slate-600">
                      {doctorProfile.qualifications} · {doctorProfile.specialty} ·{' '}
                      <span className="font-mono text-xs text-slate-700">
                        Reg. {doctorProfile.medical_registration_number}
                      </span>
                    </p>
                    {doctorProfile.short_bio && (
                      <p className="mt-2.5 text-sm text-slate-600 max-w-2xl leading-relaxed">
                        {doctorProfile.short_bio}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <a
                      href={whatsappShareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>1-Click WhatsApp Share</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => setQrModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>Desk QR Standee</span>
                    </button>
                  </div>
                </div>
              </section>

              {/* 4-Column Entitlements & Practice KPIs */}
              <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                <div className="bg-white rounded-xl border border-slate-200 p-5">
                  <p className="text-xs text-slate-500">Active Plan</p>
                  <p className="mt-2 font-display text-xl font-bold text-slate-900">
                    {activePlan.name}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                    Max {entitlement.max_doctors}{' '}
                    {entitlement.max_doctors === 1 ? 'Doctor' : 'Doctors'} ·{' '}
                    {entitlement.articles_limit} Articles/mo
                  </p>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-5">
                  <p className="text-xs text-slate-500">Consultation Fee</p>
                  <p className="mt-2 font-mono text-xl font-medium text-slate-900 tabular-nums">
                    {formatFee(doctorProfile.consultation_fee, doctorProfile.currency)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {tenant.country === 'IN' ? 'India (INR)' : 'International (USD)'}
                  </p>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-5">
                  <p className="text-xs text-slate-500">Weekly Slot Capacity</p>
                  <p className="mt-2 font-mono text-xl font-medium text-slate-900 tabular-nums">
                    {totalWeeklySlots} slots
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {schedules.filter((s) => s.is_active).length} active days ·{' '}
                    {initialSlotDuration}-min slots
                  </p>
                </div>

                <div className="bg-white rounded-xl border border-slate-200 p-5">
                  <p className="text-xs text-slate-500">Queue &amp; Front Desk</p>
                  <p className="mt-2 font-mono text-xl font-medium text-slate-900 tabular-nums">
                    {appointments.length} booked
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('receptionist')}
                    className="mt-1 text-xs font-medium text-teal-800 hover:underline cursor-pointer"
                  >
                    {openHandoffsCount > 0
                      ? `${openHandoffsCount} open staff handoff${openHandoffsCount === 1 ? '' : 's'}`
                      : 'Open AI Receptionist'}
                  </button>
                </div>
              </section>

              {/* Two-Column Practice Details & Schedule Summary */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6">
                  <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Clinic &amp; Verification
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('website')}
                      className="text-xs font-medium text-teal-800 hover:underline cursor-pointer"
                    >
                      Edit Website
                    </button>
                  </div>

                  <dl className="mt-4 space-y-4 text-sm">
                    <div>
                      <dt className="text-xs text-slate-500">Clinic Name</dt>
                      <dd className="mt-0.5 font-medium text-slate-900">{tenant.clinic_name}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Medical Registration</dt>
                      <dd className="mt-0.5 font-mono text-xs text-slate-900 inline-flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-teal-700" />
                        <span>{doctorProfile.medical_registration_number}</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Public Patient Directory</dt>
                      <dd className="mt-0.5 text-xs font-medium text-slate-800">
                        {doctorProfile.include_in_directory
                          ? 'Listed in verified patient directory'
                          : 'Private link only (hidden from directory)'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Location</dt>
                      <dd className="mt-0.5 text-slate-700 leading-relaxed">
                        {doctorProfile.clinic_address} ({doctorProfile.city}, {tenant.country})
                      </dd>
                    </div>
                  </dl>
                </section>

                <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Weekly Consultation Timings
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('website')}
                      className="text-xs font-medium text-teal-800 hover:underline cursor-pointer"
                    >
                      Update Schedule
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                          <th className="py-3 px-6">Day</th>
                          <th className="py-3 px-4">Consultation Hours</th>
                          <th className="py-3 px-6 text-right">Slots</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {DAYS_OF_WEEK.map((day) => {
                          const row = schedules.find((s) => s.day_of_week === day && s.is_active);
                          const count = row
                            ? computeDailySlots(
                                row.start_time,
                                row.end_time,
                                row.slot_duration_minutes
                              ).length
                            : 0;
                          return (
                            <tr key={day} className="hover:bg-slate-50/70">
                              <td className="py-3 px-6 font-medium text-slate-900">{day}</td>
                              <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums">
                                {row
                                  ? `${formatTime12Hour(row.start_time)} – ${formatTime12Hour(row.end_time)}`
                                  : 'Closed'}
                              </td>
                              <td className="py-3 px-6 text-right font-mono text-xs tabular-nums text-slate-700">
                                {row ? `${count} slots` : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* TAB 2: TODAY'S QUEUE */}
          {activeTab === 'queue' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                    Today&apos;s Queue ({todayName})
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    {todaySchedule
                      ? `Clinic hours today: ${formatTime12Hour(todaySchedule.start_time)} – ${formatTime12Hour(todaySchedule.end_time)} (${todaySchedule.slot_duration_minutes}-min slots)`
                      : `Clinic is scheduled as closed on ${todayName}.`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('receptionist')}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto cursor-pointer"
                >
                  Book Test Slot via AI Receptionist
                </button>
              </div>

              <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Patient Queue &amp; Confirmed Bookings
                  </h2>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {appointments.length} total bookings
                  </span>
                </div>

                {appointments.length === 0 ? (
                  <div className="px-6 py-12 text-center space-y-3">
                    <p className="text-sm font-medium text-slate-800">
                      No patients checked into the queue yet
                    </p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                      Share your Desk QR Standee or test a booking in the AI Receptionist tab —
                      confirmed slots appear here immediately with token tracking.
                    </p>
                    <div className="pt-2 flex items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => setQrModalOpen(true)}
                        className="px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                      >
                        Download Desk QR Poster
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('receptionist')}
                        className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                      >
                        Open AI Receptionist
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[700px]">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                          <th className="py-3 px-6">Token / Code</th>
                          <th className="py-3 px-4">Patient</th>
                          <th className="py-3 px-4">Visit Type</th>
                          <th className="py-3 px-4">Date &amp; Slot</th>
                          <th className="py-3 px-4">Queue Stage</th>
                          <th className="py-3 px-6 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {appointments.map((appt, index) => {
                          const stage = queueCheckins[appt.id] ?? 'waiting';
                          return (
                            <tr key={appt.id} className="hover:bg-slate-50/70">
                              <td className="py-3.5 px-6 font-mono text-xs font-medium text-slate-900 tabular-nums">
                                #{String(index + 1).padStart(2, '0')} · {appt.confirmation_code}
                              </td>
                              <td className="py-3.5 px-4">
                                <p className="font-medium text-slate-900">
                                  {appt.patient_full_name}
                                </p>
                                <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                                  {appt.patient_phone}
                                </p>
                              </td>
                              <td className="py-3.5 px-4 text-xs text-slate-600">
                                {appt.visit_type}
                              </td>
                              <td className="py-3.5 px-4 font-mono text-xs text-slate-800 tabular-nums">
                                {appt.appointment_date} · {formatTime12Hour(appt.slot_time)}
                              </td>
                              <td className="py-3.5 px-4 text-xs font-medium">
                                {stage === 'waiting' && (
                                  <span className="text-amber-800">Waiting Room</span>
                                )}
                                {stage === 'in_room' && (
                                  <span className="text-teal-800">In Consultation</span>
                                )}
                                {stage === 'done' && (
                                  <span className="text-slate-500">Completed</span>
                                )}
                              </td>
                              <td className="py-3.5 px-6 text-right">
                                <button
                                  type="button"
                                  onClick={() => cycleQueueStatus(appt.id)}
                                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
                                >
                                  {stage === 'waiting'
                                    ? 'Call In'
                                    : stage === 'in_room'
                                      ? 'Mark Complete'
                                      : 'Reopen'}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 3: MY 1-PAGE WEBSITE (Doctor Profile + Weekly Schedule + Distribution) */}
          {activeTab === 'website' && (
            <div className="space-y-8 max-w-4xl">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                    My 1-Page Clinic Website
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    Live at{' '}
                    <span className="font-mono text-xs text-slate-800">{relativeProfilePath}</span>.
                    Edit your doctor profile, bio, directory visibility, and weekly consultation
                    timings below.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenPublicProfile(doctorProfile.public_slug)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto cursor-pointer"
                >
                  <span>Preview Live Site</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Doctor Profile Form */}
              <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8">
                <h2 className="font-display text-lg font-semibold text-slate-900 pb-4 border-b border-slate-100">
                  Doctor Profile &amp; Credentials
                </h2>

                <form onSubmit={handleSaveProfile} className="mt-6 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                      <label
                        htmlFor="edit-full-name"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Doctor Full Name
                      </label>
                      <input
                        id="edit-full-name"
                        type="text"
                        required
                        value={profileForm.fullName}
                        onChange={(e) =>
                          setProfileForm((prev) => ({ ...prev, fullName: e.target.value }))
                        }
                        className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="edit-qualifications"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Qualifications
                      </label>
                      <input
                        id="edit-qualifications"
                        type="text"
                        required
                        value={profileForm.qualifications}
                        onChange={(e) =>
                          setProfileForm((prev) => ({ ...prev, qualifications: e.target.value }))
                        }
                        className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="edit-specialty"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Primary Specialty
                      </label>
                      <input
                        id="edit-specialty"
                        type="text"
                        list="specialty-suggestions"
                        required
                        value={profileForm.specialty}
                        onChange={(e) =>
                          setProfileForm((prev) => ({ ...prev, specialty: e.target.value }))
                        }
                        className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                      <datalist id="specialty-suggestions">
                        {MEDICAL_SPECIALTIES.map((spec) => (
                          <option key={spec} value={spec} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label
                        htmlFor="edit-reg-number"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Medical Registration Number
                      </label>
                      <input
                        id="edit-reg-number"
                        type="text"
                        required
                        value={profileForm.medicalRegistrationNumber}
                        onChange={(e) =>
                          setProfileForm((prev) => ({
                            ...prev,
                            medicalRegistrationNumber: e.target.value,
                          }))
                        }
                        className="w-full h-11 px-3.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="edit-fee"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Consultation Fee
                      </label>
                      <div className="flex items-center gap-2">
                        <select
                          aria-label="Fee currency"
                          value={profileForm.currency}
                          onChange={(e) =>
                            setProfileForm((prev) => ({
                              ...prev,
                              currency: e.target.value as CurrencyCode,
                            }))
                          }
                          className="h-11 px-3 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                        >
                          <option value="INR">INR ₹</option>
                          <option value="USD">USD $</option>
                        </select>
                        <input
                          id="edit-fee"
                          type="number"
                          min={0}
                          required
                          value={profileForm.consultationFee}
                          onChange={(e) =>
                            setProfileForm((prev) => ({
                              ...prev,
                              consultationFee: e.target.value,
                            }))
                          }
                          className="w-full h-11 px-3.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="edit-city"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        City
                      </label>
                      <input
                        id="edit-city"
                        type="text"
                        required
                        value={profileForm.city}
                        onChange={(e) =>
                          setProfileForm((prev) => ({ ...prev, city: e.target.value }))
                        }
                        className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label
                        htmlFor="edit-short-bio"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Short Clinical Bio
                      </label>
                      <textarea
                        id="edit-short-bio"
                        rows={3}
                        value={profileForm.shortBio}
                        onChange={(e) =>
                          setProfileForm((prev) => ({ ...prev, shortBio: e.target.value }))
                        }
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15 resize-none"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="flex items-center gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={profileForm.includeInDirectory}
                          onChange={(e) =>
                            setProfileForm((prev) => ({
                              ...prev,
                              includeInDirectory: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                        />
                        <span className="text-sm text-slate-800">
                          Include my verified profile in the public patient directory
                        </span>
                      </label>
                    </div>
                  </div>

                  {profileNotice && (
                    <div
                      role="status"
                      className={`flex items-center gap-2 p-3.5 rounded-lg text-xs border ${
                        profileNotice.type === 'success'
                          ? 'bg-teal-50 border-teal-200 text-teal-900'
                          : 'bg-red-50 border-red-200 text-red-800'
                      }`}
                    >
                      {profileNotice.type === 'success' ? (
                        <Check className="w-4 h-4 text-teal-700 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                      )}
                      <span>{profileNotice.text}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {savingProfile && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Save Website Profile</span>
                  </button>
                </form>
              </section>

              {/* Weekly Schedule Editor */}
              <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8">
                <h2 className="font-display text-lg font-semibold text-slate-900 pb-4 border-b border-slate-100">
                  Weekly Consultation Schedule
                </h2>

                <form onSubmit={handleSaveTimings} className="mt-6 space-y-6">
                  <div>
                    <span className="block text-sm font-medium text-slate-700 mb-2">
                      Slot Duration
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {SLOT_DURATION_OPTIONS.map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => setSlotDurationMinutes(mins)}
                          className={`px-4 py-2 text-xs font-mono font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                            slotDurationMinutes === mins
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {mins} mins
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
                    {timingsForm.map((row, idx) => {
                      const count = row.is_active
                        ? computeDailySlots(row.start_time, row.end_time, slotDurationMinutes)
                            .length
                        : 0;
                      return (
                        <div
                          key={row.day_of_week}
                          className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                            row.is_active ? 'bg-white' : 'bg-slate-50/70'
                          }`}
                        >
                          <label className="flex items-center gap-3 min-w-[130px] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.is_active}
                              onChange={(e) =>
                                setTimingsForm((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, is_active: e.target.checked } : item
                                  )
                                )
                              }
                              className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                            />
                            <span
                              className={`text-sm font-medium ${
                                row.is_active ? 'text-slate-900' : 'text-slate-400'
                              }`}
                            >
                              {row.day_of_week}
                            </span>
                          </label>

                          {row.is_active ? (
                            <div className="flex flex-wrap items-center gap-2.5 sm:ml-auto">
                              <input
                                type="time"
                                aria-label={`${row.day_of_week} start time`}
                                value={row.start_time}
                                onChange={(e) =>
                                  setTimingsForm((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, start_time: e.target.value } : item
                                    )
                                  )
                                }
                                className="h-9 px-2.5 text-xs font-mono tabular-nums border border-slate-300 rounded-lg"
                              />
                              <span className="text-xs text-slate-400">to</span>
                              <input
                                type="time"
                                aria-label={`${row.day_of_week} end time`}
                                value={row.end_time}
                                onChange={(e) =>
                                  setTimingsForm((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, end_time: e.target.value } : item
                                    )
                                  )
                                }
                                className="h-9 px-2.5 text-xs font-mono tabular-nums border border-slate-300 rounded-lg"
                              />
                              <span className="min-w-[68px] text-right font-mono text-xs text-slate-500 tabular-nums">
                                {count} {count === 1 ? 'slot' : 'slots'}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 sm:ml-auto">Closed</span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {timingsNotice && (
                    <div
                      role="status"
                      className={`flex items-center gap-2 p-3.5 rounded-lg text-xs border ${
                        timingsNotice.type === 'success'
                          ? 'bg-teal-50 border-teal-200 text-teal-900'
                          : 'bg-red-50 border-red-200 text-red-800'
                      }`}
                    >
                      {timingsNotice.type === 'success' ? (
                        <Check className="w-4 h-4 text-teal-700 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                      )}
                      <span>{timingsNotice.text}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingTimings}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {savingTimings && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Save Weekly Schedule</span>
                  </button>
                </form>
              </section>
            </div>
          )}

          {/* TAB 4: AUTHORITY ARTICLES */}
          {activeTab === 'articles' && (
            <div className="space-y-4">
              <div className="px-4 py-3 rounded-xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Monthly Authority Article Quota ({activePlan.name} Plan):{' '}
                  <strong className="font-mono text-slate-900 tabular-nums">
                    {entitlement.articles_limit} articles / month
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className="font-medium text-teal-800 hover:underline cursor-pointer"
                >
                  Upgrade Quota
                </button>
              </div>
              <ArticleStudio
                tenant={tenant}
                doctorProfile={doctorProfile}
                onOpenPublicProfile={onOpenPublicProfile}
              />
            </div>
          )}

          {/* TAB 5: AI RECEPTIONIST */}
          {activeTab === 'receptionist' && (
            <div className="space-y-8">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                  24/7 AI Receptionist
                </h1>
                <p className="mt-1.5 text-sm text-slate-600">
                  Grounded exclusively in your verified Clinic Knowledge Base with strict medical
                  safety refusals, emergency escalation, and 5-point confirmed slot booking.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-7">
                  <FrontDeskReceptionist
                    tenant={tenant}
                    doctorProfile={doctorProfile}
                    schedules={schedules}
                    knowledgeBase={knowledgeBase}
                    mode="dashboard_test"
                    onStateSynced={({ appointments: nextAppts, handoffs: nextHandoffs }) => {
                      setAppointments(nextAppts);
                      setHandoffs(nextHandoffs);
                    }}
                  />
                </div>

                <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Clinic Knowledge Base
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                    The receptionist answers only from these verified fields. Leaving Insurance
                    blank causes it to trigger <code className="font-mono">flag_human_handoff</code>{' '}
                    instead of guessing.
                  </p>

                  <form onSubmit={handleSaveKnowledgeBase} className="mt-5 space-y-4">
                    <div>
                      <label
                        htmlFor="kb-services"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Clinic Services (comma-separated)
                      </label>
                      <input
                        id="kb-services"
                        type="text"
                        value={kbServicesText}
                        onChange={(e) => setKbServicesText(e.target.value)}
                        className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="kb-visit-types"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Allowed Visit Types (comma-separated)
                      </label>
                      <input
                        id="kb-visit-types"
                        type="text"
                        value={kbVisitTypesText}
                        onChange={(e) => setKbVisitTypesText(e.target.value)}
                        className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="kb-previsit"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Pre-Visit Instructions
                      </label>
                      <textarea
                        id="kb-previsit"
                        rows={3}
                        value={kbPreVisit}
                        onChange={(e) => setKbPreVisit(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15 resize-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="kb-insurance"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Insurance &amp; Cashless Notes (leave blank to defer to staff)
                      </label>
                      <textarea
                        id="kb-insurance"
                        rows={2}
                        value={kbInsurance}
                        onChange={(e) => setKbInsurance(e.target.value)}
                        placeholder="Leave empty if staff must verify coverage manually"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15 resize-none"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <button
                        type="submit"
                        className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Update Knowledge Base
                      </button>
                      {kbSavedNotice && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-800">
                          <Check className="w-3.5 h-3.5" />
                          <span>Synced to AI</span>
                        </span>
                      )}
                    </div>
                  </form>
                </section>
              </div>

              {/* Human Handoff Queue */}
              <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Human Handoff &amp; Escalation Queue
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Triggered by <code className="font-mono">flag_human_handoff</code> for
                      emergencies, missing clinic info, or callback requests.
                    </p>
                  </div>
                  <span className="font-mono text-xs text-slate-600 tabular-nums">
                    {openHandoffsCount} open
                  </span>
                </div>

                {handoffs.length === 0 ? (
                  <div className="px-6 py-10 text-center text-sm text-slate-500">
                    No escalations logged yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {handoffs.map((h) => (
                      <div
                        key={h.id}
                        className={`px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                          h.urgency === 'emergency' && h.status === 'open' ? 'bg-red-50/60' : ''
                        }`}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            {h.urgency === 'emergency' ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-red-800">
                                <ShieldAlert className="w-3.5 h-3.5" />
                                Emergency Escalation
                              </span>
                            ) : (
                              <span className="font-semibold text-amber-800 capitalize">
                                {h.urgency} Priority Follow-Up
                              </span>
                            )}
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="font-medium text-slate-900">{h.reason}</span>
                            {h.status === 'resolved' && (
                              <>
                                <span aria-hidden="true" className="text-slate-300">
                                  ·
                                </span>
                                <span className="text-teal-800 font-medium">Resolved</span>
                              </>
                            )}
                          </div>
                          <p className="text-sm text-slate-700 leading-relaxed">{h.summary}</p>
                        </div>

                        {h.status === 'open' && (
                          <button
                            type="button"
                            onClick={() => handleResolveHandoff(h.id)}
                            className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer"
                          >
                            Mark Resolved
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Active Safety & System Prompt Inspector */}
              <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowPromptInspector((prev) => !prev)}
                  className="w-full px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
                >
                  <div>
                    <h2 className="font-display text-sm font-semibold text-slate-900">
                      Compiled Safety Rules &amp; System Prompt Inspector
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Inspect the exact grounded prompt sent server-side to Gemini.
                    </p>
                  </div>
                  {showPromptInspector ? (
                    <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                </button>
                {showPromptInspector && (
                  <div className="px-6 pb-6 pt-2 border-t border-slate-100">
                    <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 font-mono text-xs leading-relaxed overflow-x-auto whitespace-pre-wrap">
                      {compiledSystemPromptPreview}
                    </pre>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 6: CLINIC SETTINGS (Clinic Info + Subscription Plan & Entitlements) */}
          {activeTab === 'settings' && (
            <div className="space-y-10">
              {/* Clinic Metadata Form */}
              <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 max-w-3xl">
                <h1 className="font-display text-xl font-bold text-slate-900 pb-4 border-b border-slate-100">
                  Clinic Settings
                </h1>
                <form onSubmit={handleSaveProfile} className="mt-6 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="settings-clinic-name"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Clinic Name
                      </label>
                      <input
                        id="settings-clinic-name"
                        type="text"
                        required
                        value={profileForm.clinicName}
                        onChange={(e) =>
                          setProfileForm((prev) => ({ ...prev, clinicName: e.target.value }))
                        }
                        className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="settings-city"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        City
                      </label>
                      <input
                        id="settings-city"
                        type="text"
                        required
                        value={profileForm.city}
                        onChange={(e) =>
                          setProfileForm((prev) => ({ ...prev, city: e.target.value }))
                        }
                        className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="settings-country"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Country
                      </label>
                      <select
                        id="settings-country"
                        value={profileForm.country}
                        onChange={(e) =>
                          setProfileForm((prev) => ({
                            ...prev,
                            country: e.target.value as ClinicCountry,
                          }))
                        }
                        className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                      >
                        <option value="IN">India (IN)</option>
                        <option value="International">International</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label
                        htmlFor="settings-address"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Clinic Address
                      </label>
                      <textarea
                        id="settings-address"
                        rows={3}
                        required
                        value={profileForm.clinicAddress}
                        onChange={(e) =>
                          setProfileForm((prev) => ({ ...prev, clinicAddress: e.target.value }))
                        }
                        className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15 resize-none"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label
                        htmlFor="settings-google-review"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Google Business Review URL
                      </label>
                      <input
                        id="settings-google-review"
                        type="url"
                        value={profileForm.googleReviewUrl}
                        onChange={(e) =>
                          setProfileForm((prev) => ({ ...prev, googleReviewUrl: e.target.value }))
                        }
                        placeholder="https://g.page/r/your-clinic-review-link/review"
                        className="w-full h-11 px-3.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>
                  </div>

                  {profileNotice && (
                    <div
                      role="status"
                      className={`flex items-center gap-2 p-3.5 rounded-lg text-xs border ${
                        profileNotice.type === 'success'
                          ? 'bg-teal-50 border-teal-200 text-teal-900'
                          : 'bg-red-50 border-red-200 text-red-800'
                      }`}
                    >
                      {profileNotice.type === 'success' ? (
                        <Check className="w-4 h-4 text-teal-700 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                      )}
                      <span>{profileNotice.text}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {savingProfile && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Save Clinic Settings</span>
                  </button>
                </form>
              </section>

              {/* Subscription Plan & Tenant Entitlements */}
              <section className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h2 className="font-display text-xl font-bold text-slate-900">
                      Plan &amp; Tenant Entitlements
                    </h2>
                    <p className="mt-1 text-sm text-slate-500">
                      Active tier: <span className="font-semibold text-teal-800">{activePlan.name}</span>{' '}
                      (Max {entitlement.max_doctors} doctor{entitlement.max_doctors === 1 ? '' : 's'},{' '}
                      {entitlement.articles_limit} articles/mo).
                    </p>
                  </div>

                  <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setBillingCurrency('INR')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        billingCurrency === 'INR'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      India (INR + 18% GST)
                    </button>
                    <button
                      type="button"
                      onClick={() => setBillingCurrency('USD')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        billingCurrency === 'USD'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      International (USD)
                    </button>
                  </div>
                </div>

                {billingNotice && (
                  <div
                    role="status"
                    className={`flex items-center gap-2 p-3.5 rounded-lg text-xs border ${
                      billingNotice.type === 'success'
                        ? 'bg-teal-50 border-teal-200 text-teal-900'
                        : 'bg-red-50 border-red-200 text-red-800'
                    }`}
                  >
                    {billingNotice.type === 'success' ? (
                      <Check className="w-4 h-4 text-teal-700 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    )}
                    <span>{billingNotice.text}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 items-stretch">
                  {PLANS.map((plan) => {
                    const isCurrent = plan.id === entitlement.plan_tier;
                    const isUpdating = updatingPlan === plan.id;

                    return (
                      <div
                        key={plan.id}
                        className={`flex flex-col rounded-2xl p-5 border ${
                          isCurrent
                            ? 'bg-white border-teal-700 ring-1 ring-teal-700/20'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <h3 className="font-display text-base font-bold text-slate-900">
                            {plan.name}
                          </h3>
                          {isCurrent && (
                            <span className="text-xs font-semibold text-teal-800">Active</span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-500">{plan.audience}</p>

                        <div className="mt-4 pb-4 border-b border-slate-100">
                          <span className="font-mono text-2xl font-medium text-slate-900 tabular-nums">
                            {formatPlanPrice(plan, billingCurrency)}
                          </span>
                          <span className="text-xs text-slate-500">
                            {' '}
                            / mo{billingCurrency === 'INR' ? ' + GST' : ''}
                          </span>
                        </div>

                        <ul className="mt-4 space-y-2 text-xs text-slate-600">
                          {plan.features.map((feat) => (
                            <li key={feat} className="flex items-start gap-2">
                              <Check className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>

                        <div className="mt-auto pt-5">
                          <button
                            type="button"
                            disabled={isCurrent || Boolean(updatingPlan)}
                            onClick={() => handleSelectPlan(plan.id)}
                            className={`w-full py-2 px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap flex items-center justify-center gap-1.5 ${
                              isCurrent
                                ? 'bg-slate-100 text-slate-500 cursor-default'
                                : 'bg-slate-900 hover:bg-slate-800 text-white cursor-pointer'
                            }`}
                          >
                            {isUpdating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            <span>{isCurrent ? 'Current Plan' : `Switch to ${plan.name}`}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}
        </main>
      </div>

      {/* Printable Desk QR Standee Modal */}
      <DeskQrPosterModal
        isOpen={qrModalOpen}
        tenant={tenant}
        doctorProfile={doctorProfile}
        publicUrl={fullProfileUrl}
        onClose={() => setQrModalOpen(false)}
      />
    </div>
  );
}
