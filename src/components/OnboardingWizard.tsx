import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Loader2,
  LogOut,
} from 'lucide-react';
import {
  DEFAULT_WEEKLY_TIMINGS,
  MEDICAL_SPECIALTIES,
  SLOT_DURATION_OPTIONS,
  computeDailySlots,
  formatFee,
  generateDoctorSlug,
} from '../data/plans';
import type {
  ClinicCountry,
  CurrencyCode,
  DayTimingInput,
  OnboardingFormInput,
} from '../types/database';
import { DatabaseSettingsButton } from './SupabaseSetupCard';

interface OnboardingWizardProps {
  userEmail: string;
  isPreviewMode: boolean;
  onComplete: (input: OnboardingFormInput) => Promise<void>;
  onSignOut: () => void;
  onOpenDatabaseSettings: () => void;
}

const STEPS = [
  { id: 1, title: 'Clinic Info', subtitle: 'Clinic name, city, address, country & Google reviews' },
  { id: 2, title: 'Doctor Profile', subtitle: 'Name, credentials, fee, bio & public directory' },
  { id: 3, title: 'Weekly Schedule', subtitle: 'Working days, hours & slot duration (10–30 mins)' },
] as const;

export function OnboardingWizard({
  userEmail,
  isPreviewMode,
  onComplete,
  onSignOut,
  onOpenDatabaseSettings,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Clinic Info
  const [clinicName, setClinicName] = useState('');
  const [city, setCity] = useState('');
  const [clinicAddress, setClinicAddress] = useState('');
  const [country, setCountry] = useState<ClinicCountry>('IN');
  const [googleReviewUrl, setGoogleReviewUrl] = useState('');

  // Step 2: Doctor Profile
  const [doctorFullName, setDoctorFullName] = useState('');
  const [customSlugEdited, setCustomSlugEdited] = useState(false);
  const [publicSlug, setPublicSlug] = useState('');
  const [qualifications, setQualifications] = useState('');
  const [specialty, setSpecialty] = useState<string>(MEDICAL_SPECIALTIES[0]);
  const [customSpecialty, setCustomSpecialty] = useState('');
  const [medicalRegistrationNumber, setMedicalRegistrationNumber] = useState('');
  const [consultationFee, setConsultationFee] = useState('800');
  const [currency, setCurrency] = useState<CurrencyCode>('INR');
  const [shortBio, setShortBio] = useState('');
  const [includeInDirectory, setIncludeInDirectory] = useState(true);

  // Step 3: Weekly Schedule
  const [slotDurationMinutes, setSlotDurationMinutes] = useState<number>(15);
  const [weeklyTimings, setWeeklyTimings] = useState<DayTimingInput[]>(DEFAULT_WEEKLY_TIMINGS);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const effectiveSlug = useMemo(() => {
    if (customSlugEdited) {
      return generateDoctorSlug(publicSlug);
    }
    return generateDoctorSlug(doctorFullName);
  }, [customSlugEdited, publicSlug, doctorFullName]);

  const effectiveSpecialty = specialty === '__custom__' ? customSpecialty.trim() : specialty;

  const activeDaysCount = useMemo(
    () => weeklyTimings.filter((d) => d.is_active).length,
    [weeklyTimings]
  );

  const totalWeeklySlots = useMemo(() => {
    return weeklyTimings.reduce((acc, day) => {
      if (!day.is_active) return acc;
      return acc + computeDailySlots(day.start_time, day.end_time, slotDurationMinutes).length;
    }, 0);
  }, [weeklyTimings, slotDurationMinutes]);

  const handleCountryChange = (nextCountry: ClinicCountry) => {
    setCountry(nextCountry);
    setCurrency(nextCountry === 'IN' ? 'INR' : 'USD');
    if (nextCountry === 'International' && consultationFee === '800') {
      setConsultationFee('120');
    } else if (nextCountry === 'IN' && consultationFee === '120') {
      setConsultationFee('800');
    }
  };

  const handleDoctorNameChange = (value: string) => {
    setDoctorFullName(value);
    if (!customSlugEdited) {
      setPublicSlug(generateDoctorSlug(value));
    }
  };

  const handleSlugChange = (value: string) => {
    setCustomSlugEdited(true);
    setPublicSlug(
      value
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/-+/g, '-')
    );
  };

  const updateTimingRow = (index: number, patch: Partial<DayTimingInput>) => {
    setWeeklyTimings((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row))
    );
  };

  const applyMondayToWeekdays = () => {
    const monday = weeklyTimings[0];
    setWeeklyTimings((prev) =>
      prev.map((row, idx) =>
        idx >= 1 && idx <= 4
          ? {
              ...row,
              is_active: monday.is_active,
              start_time: monday.start_time,
              end_time: monday.end_time,
            }
          : row
      )
    );
  };

  const validateStep = (targetStep: 1 | 2 | 3): string | null => {
    if (targetStep === 1) {
      if (!clinicName.trim()) return 'Enter your clinic or practice name.';
      if (!city.trim()) return 'Enter your clinic city.';
      if (!clinicAddress.trim()) return 'Enter your complete clinic street address.';
      const reviewUrl = googleReviewUrl.trim();
      if (reviewUrl && !/^https?:\/\//i.test(reviewUrl)) {
        return 'Google Business Review URL must start with https:// or http://.';
      }
    }

    if (targetStep === 2) {
      if (!doctorFullName.trim()) return 'Enter the primary doctor’s full name.';
      if (!effectiveSlug) return 'A valid public URL slug is required.';
      if (!qualifications.trim()) return 'Enter medical qualifications (e.g., MBBS, MD).';
      if (!effectiveSpecialty) return 'Select or enter a primary specialty.';
      if (!medicalRegistrationNumber.trim()) return 'Enter your medical registration number.';
      const numericFee = Number(consultationFee);
      if (consultationFee.trim() === '' || Number.isNaN(numericFee) || numericFee < 0) {
        return 'Enter a valid consultation fee (0 or higher).';
      }
    }

    if (targetStep === 3) {
      const enabled = weeklyTimings.filter((d) => d.is_active);
      if (enabled.length === 0) {
        return 'Enable at least one working day in your weekly schedule.';
      }
      for (const day of enabled) {
        const slots = computeDailySlots(day.start_time, day.end_time, slotDurationMinutes);
        if (slots.length === 0) {
          return `${day.day_of_week} end time must be at least ${slotDurationMinutes} minutes after start time.`;
        }
      }
    }

    return null;
  };

  const handleNext = () => {
    setErrorMessage(null);
    const err = validateStep(step);
    if (err) {
      setErrorMessage(err);
      return;
    }
    if (step === 1) setStep(2);
    else if (step === 2) setStep(3);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const firstError = validateStep(1) || validateStep(2) || validateStep(3);
    if (firstError) {
      setErrorMessage(firstError);
      return;
    }

    setSubmitting(true);
    try {
      await onComplete({
        clinicName: clinicName.trim(),
        city: city.trim(),
        clinicAddress: clinicAddress.trim(),
        country,
        googleReviewUrl: googleReviewUrl.trim(),
        doctorFullName: doctorFullName.trim(),
        publicSlug: effectiveSlug,
        qualifications: qualifications.trim(),
        specialty: effectiveSpecialty,
        medicalRegistrationNumber: medicalRegistrationNumber.trim(),
        consultationFee: Number(consultationFee),
        currency,
        shortBio: shortBio.trim(),
        includeInDirectory,
        slotDurationMinutes,
        weeklyTimings,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Could not save clinic setup. Verify your Supabase tables and RLS policies.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Minimal Workspace Header */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-4 min-w-0">
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              Cliniva
            </span>
            <span className="text-slate-300" aria-hidden="true">
              /
            </span>
            <span className="text-sm text-slate-600 truncate">5-Minute Doctor Onboarding</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-slate-500 truncate max-w-[200px]">
              {userEmail}
            </span>
            <DatabaseSettingsButton onClick={onOpenDatabaseSettings} />
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 hover:border-slate-300 rounded-lg bg-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-10 lg:py-12">
        {isPreviewMode && (
          <div className="mb-6 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
            Local Walkthrough Mode is active because <code className="font-mono">VITE_SUPABASE_URL</code>{' '}
            and <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> are not set. Completing
            this wizard redirects to <code className="font-mono">/dashboard</code> locally.
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Progress Rail + Live Provisioning Summary */}
          <aside className="lg:col-span-4 space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 text-balance">
                Launch your digital clinic
              </h1>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Complete three steps to provision your clinic tenant, Starter plan entitlements
                (1 doctor, 2 articles/mo), verified doctor URL, and weekly slots.
              </p>
            </div>

            <nav aria-label="Onboarding progress" className="space-y-2">
              {STEPS.map((item) => {
                const isDone = step > item.id;
                const isActive = step === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id < step) {
                        setErrorMessage(null);
                        setStep(item.id);
                      }
                    }}
                    disabled={item.id > step}
                    className={`w-full text-left p-3.5 rounded-xl border transition-colors flex items-start gap-3.5 ${
                      isActive
                        ? 'bg-white border-teal-700/40 shadow-xs'
                        : isDone
                          ? 'bg-white border-slate-200 hover:border-slate-300 cursor-pointer'
                          : 'bg-slate-100/70 border-transparent text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-full text-xs font-mono font-medium flex items-center justify-center shrink-0 mt-0.5 ${
                        isDone
                          ? 'bg-teal-700 text-white'
                          : isActive
                            ? 'bg-teal-50 text-teal-800 border border-teal-700/40'
                            : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      {isDone ? <Check className="w-3.5 h-3.5" /> : item.id}
                    </span>
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-semibold ${
                          isActive || isDone ? 'text-slate-900' : 'text-slate-500'
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">{item.subtitle}</p>
                    </div>
                  </button>
                );
              })}
            </nav>

            {/* Live Entitlements & Public URL Preview */}
            <div className="p-5 bg-white rounded-xl border border-slate-200 space-y-3 text-xs">
              <div className="flex items-center justify-between text-slate-500">
                <span>Initial Plan</span>
                <span className="font-semibold text-teal-800">Starter (1 Doctor · 2 Articles/mo)</span>
              </div>
              <div className="pt-3 border-t border-slate-100">
                <p className="text-slate-500">Public 1-Page Clinic URL</p>
                <p className="mt-1 font-mono text-slate-900 break-all">
                  /doctor/{effectiveSlug || 'dr-arjun-sharma'}
                </p>
              </div>
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-slate-500">
                <span>Consultation Fee</span>
                <span className="font-mono font-medium text-slate-900 tabular-nums">
                  {consultationFee ? formatFee(Number(consultationFee) || 0, currency) : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-500">
                <span>Weekly Availability</span>
                <span className="font-mono font-medium text-slate-900 tabular-nums">
                  {activeDaysCount} days · {totalWeeklySlots} slots
                </span>
              </div>
            </div>
          </aside>

          {/* Right Form Canvas */}
          <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-6 sm:p-8">
            <form onSubmit={handleSubmit} noValidate>
              {/* STEP 1: Clinic Info */}
              {step === 1 && (
                <div className="space-y-6">
                  <div className="pb-4 border-b border-slate-100">
                    <p className="font-mono text-xs text-teal-800">Step 1 of 3</p>
                    <h2 className="mt-1 font-display text-xl font-semibold text-slate-900">
                      Clinic Info
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="clinic-name"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Clinic Name
                      </label>
                      <input
                        id="clinic-name"
                        type="text"
                        required
                        value={clinicName}
                        onChange={(e) => setClinicName(e.target.value)}
                        placeholder="e.g., Arogya Heart & Wellness Clinic"
                        className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="city"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        City
                      </label>
                      <input
                        id="city"
                        type="text"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="e.g., Bengaluru"
                        className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <span className="block text-sm font-medium text-slate-700 mb-1.5">
                        Country
                      </span>
                      <div className="grid grid-cols-2 gap-2 h-11">
                        <button
                          type="button"
                          onClick={() => handleCountryChange('IN')}
                          className={`text-sm font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                            country === 'IN'
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          India (IN)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCountryChange('International')}
                          className={`text-sm font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                            country === 'International'
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          International
                        </button>
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <label
                        htmlFor="clinic-address"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Clinic Address
                      </label>
                      <textarea
                        id="clinic-address"
                        rows={3}
                        required
                        value={clinicAddress}
                        onChange={(e) => setClinicAddress(e.target.value)}
                        placeholder="Suite 204, 100 Feet Road, HAL 2nd Stage, Indiranagar, Bengaluru 560038"
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15 resize-none"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label
                        htmlFor="google-review-url"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Google Business Review URL{' '}
                        <span className="font-normal text-slate-400">(optional)</span>
                      </label>
                      <input
                        id="google-review-url"
                        type="url"
                        value={googleReviewUrl}
                        onChange={(e) => setGoogleReviewUrl(e.target.value)}
                        placeholder="https://g.page/r/your-clinic-review-link/review"
                        className="w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                      <p className="mt-1.5 text-xs text-slate-500">
                        Used to power one-click post-visit patient reviews from your clinic dashboard.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 2: Doctor Profile */}
              {step === 2 && (
                <div className="space-y-6">
                  <div className="pb-4 border-b border-slate-100">
                    <p className="font-mono text-xs text-teal-800">Step 2 of 3</p>
                    <h2 className="mt-1 font-display text-xl font-semibold text-slate-900">
                      Doctor Profile
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                      <label
                        htmlFor="doctor-full-name"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Doctor Full Name
                      </label>
                      <input
                        id="doctor-full-name"
                        type="text"
                        required
                        value={doctorFullName}
                        onChange={(e) => handleDoctorNameChange(e.target.value)}
                        placeholder="e.g., Dr. Arjun Sharma"
                        className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="public-slug"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Public URL Slug
                      </label>
                      <div className="flex items-center h-11 border border-slate-300 rounded-lg overflow-hidden focus-within:border-teal-700 focus-within:ring-2 focus-within:ring-teal-700/15">
                        <span className="px-3 text-xs font-mono text-slate-500 bg-slate-50 h-full flex items-center border-r border-slate-200 shrink-0">
                          /doctor/
                        </span>
                        <input
                          id="public-slug"
                          type="text"
                          value={customSlugEdited ? publicSlug : effectiveSlug}
                          onChange={(e) => handleSlugChange(e.target.value)}
                          placeholder="dr-arjun-sharma"
                          className="w-full h-full px-3 text-sm font-mono bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="qualifications"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Qualifications
                      </label>
                      <input
                        id="qualifications"
                        type="text"
                        required
                        value={qualifications}
                        onChange={(e) => setQualifications(e.target.value)}
                        placeholder="e.g., MBBS, MD (Internal Medicine)"
                        className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="specialty"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Primary Specialty
                      </label>
                      <select
                        id="specialty"
                        value={specialty}
                        onChange={(e) => setSpecialty(e.target.value)}
                        className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      >
                        {MEDICAL_SPECIALTIES.map((spec) => (
                          <option key={spec} value={spec}>
                            {spec}
                          </option>
                        ))}
                        <option value="__custom__">Other Specialty…</option>
                      </select>
                    </div>

                    {specialty === '__custom__' && (
                      <div className="sm:col-span-2">
                        <label
                          htmlFor="custom-specialty"
                          className="block text-sm font-medium text-slate-700 mb-1.5"
                        >
                          Specify Specialty
                        </label>
                        <input
                          id="custom-specialty"
                          type="text"
                          value={customSpecialty}
                          onChange={(e) => setCustomSpecialty(e.target.value)}
                          placeholder="e.g., Sports Medicine"
                          className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                        />
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="medical-reg-number"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Medical Registration Number
                      </label>
                      <input
                        id="medical-reg-number"
                        type="text"
                        required
                        value={medicalRegistrationNumber}
                        onChange={(e) => setMedicalRegistrationNumber(e.target.value)}
                        placeholder="e.g., MCI-2018-48291"
                        className="w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="consultation-fee"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Consultation Fee
                      </label>
                      <div className="flex items-center gap-2">
                        <select
                          aria-label="Consultation fee currency"
                          value={currency}
                          onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                          className="h-11 px-3 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-teal-700"
                        >
                          <option value="INR">INR ₹</option>
                          <option value="USD">USD $</option>
                        </select>
                        <input
                          id="consultation-fee"
                          type="number"
                          min={0}
                          step="1"
                          required
                          value={consultationFee}
                          onChange={(e) => setConsultationFee(e.target.value)}
                          placeholder="800"
                          className="w-full h-11 px-3.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <label
                        htmlFor="short-bio"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Short Clinical Bio
                      </label>
                      <textarea
                        id="short-bio"
                        rows={3}
                        value={shortBio}
                        onChange={(e) => setShortBio(e.target.value)}
                        placeholder="e.g., Senior physician with 12 years of experience in preventive cardiology, hypertension management, and metabolic health."
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15 resize-none"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="flex items-start gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeInDirectory}
                          onChange={(e) => setIncludeInDirectory(e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                        />
                        <span className="text-sm text-slate-800 leading-snug">
                          <span className="font-medium block">
                            Include my verified profile in the public patient directory
                          </span>
                          <span className="text-xs text-slate-500 mt-0.5 block">
                            Allows patients searching by specialty and city to discover your
                            verified 1-page clinic profile.
                          </span>
                        </span>
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 3: Weekly Schedule */}
              {step === 3 && (
                <div className="space-y-6">
                  <div className="pb-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div>
                      <p className="font-mono text-xs text-teal-800">Step 3 of 3</p>
                      <h2 className="mt-1 font-display text-xl font-semibold text-slate-900">
                        Weekly Schedule
                      </h2>
                    </div>

                    <button
                      type="button"
                      onClick={applyMondayToWeekdays}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Monday to Tue–Fri</span>
                    </button>
                  </div>

                  {/* Slot Duration Selector (10, 15, 20, or 30 mins) */}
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

                  {/* Weekly Schedule Rows (Mon–Sun) */}
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
                    {weeklyTimings.map((row, idx) => {
                      const slotCount = row.is_active
                        ? computeDailySlots(row.start_time, row.end_time, slotDurationMinutes)
                            .length
                        : 0;

                      return (
                        <div
                          key={row.day_of_week}
                          className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                            row.is_active ? 'bg-white' : 'bg-slate-50/80'
                          }`}
                        >
                          <label className="flex items-center gap-3 min-w-[130px] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.is_active}
                              onChange={(e) =>
                                updateTimingRow(idx, { is_active: e.target.checked })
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
                                  updateTimingRow(idx, { start_time: e.target.value })
                                }
                                className="h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
                              />
                              <span className="text-xs text-slate-400">to</span>
                              <input
                                type="time"
                                aria-label={`${row.day_of_week} end time`}
                                value={row.end_time}
                                onChange={(e) =>
                                  updateTimingRow(idx, { end_time: e.target.value })
                                }
                                className="h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-teal-700"
                              />
                              <span className="min-w-[68px] text-right font-mono text-xs text-slate-500 tabular-nums">
                                {slotCount} {slotCount === 1 ? 'slot' : 'slots'}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 sm:ml-auto">Closed</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Validation or Supabase Error Alert */}
              {errorMessage && (
                <div
                  role="alert"
                  className="mt-6 flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* Footer Actions */}
              <div className="mt-8 pt-6 border-t border-slate-100 flex items-center justify-between gap-4">
                {step > 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setStep((prev) => (prev === 3 ? 2 : 1));
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Previous</span>
                  </button>
                ) : (
                  <div />
                )}

                {step < 3 ? (
                  <button
                    type="button"
                    onClick={handleNext}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <span>Continue</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Creating Clinic Workspace…</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" />
                        <span>Complete Setup &amp; Open Dashboard</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
