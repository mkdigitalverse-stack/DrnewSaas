import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Loader2, RefreshCw } from 'lucide-react';
import { AuthModal } from './components/AuthModal';
import { ClinicDashboard } from './components/ClinicDashboard';
import { LandingPage } from './components/LandingPage';
import { OnboardingWizard } from './components/OnboardingWizard';
import { PublicDoctorProfile } from './components/PublicDoctorProfile';
import {
  ConnectSupabaseScreen,
  DatabaseSettingsButton,
  DatabaseSettingsModal,
} from './components/SupabaseSetupCard';
import { generateDoctorSlug, getPlanById } from './data/plans';
import {
  completeDoctorOnboarding,
  fetchUserPracticeBundle,
  isSupabaseConfigured,
  replaceDoctorSchedules,
  supabase,
  updatePracticeProfile,
  updateTenantPlanTier,
} from './lib/supabase';
import type {
  ClinicCountry,
  ClinicKnowledgeBaseExtras,
  CurrencyCode,
  DayTimingInput,
  OnboardingFormInput,
  PlanTier,
  PracticeBundle,
} from './types/database';

function extractDoctorSlugFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/doctor\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function defaultKnowledgeBaseFor(specialty?: string): ClinicKnowledgeBaseExtras {
  return {
    services: [
      `General ${specialty || 'Clinical'} Consultation`,
      'Follow-Up Review',
      'Preventive Health Check',
    ],
    visitTypes: ['New In-Clinic Consultation', 'Follow-Up Visit'],
    preVisitInstructions:
      'Please arrive 10 minutes before your scheduled slot and carry any previous prescriptions or diagnostic reports.',
    insuranceNotes: '',
  };
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);

  // Supabase Auth State
  const [session, setSession] = useState<Session | null>(null);
  const [authInitialized, setAuthInitialized] = useState<boolean>(!isSupabaseConfigured);

  // Local walkthrough fallback state (only used when VITE_SUPABASE_URL/ANON_KEY are unset)
  const [previewUserEmail, setPreviewUserEmail] = useState<string | null>(null);

  // Multi-Tenant Practice Bundle State
  const [practiceBundle, setPracticeBundle] = useState<PracticeBundle | null>(null);
  const [knowledgeBase, setKnowledgeBase] = useState<ClinicKnowledgeBaseExtras>(() =>
    defaultKnowledgeBaseFor()
  );
  const [loadingPractice, setLoadingPractice] = useState<boolean>(false);
  const [practiceLoadError, setPracticeLoadError] = useState<string | null>(null);

  // Auth Modal & Database Settings State
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signup' | 'login'>('signup');
  const [selectedPlanContext, setSelectedPlanContext] = useState<PlanTier | null>(null);
  const [dbSettingsOpen, setDbSettingsOpen] = useState(false);
  const [dismissedSetupScreen, setDismissedSetupScreen] = useState(false);

  const isPreviewMode = !isSupabaseConfigured && Boolean(previewUserEmail);
  const isAuthenticated = Boolean(session || isPreviewMode);
  const activeUserEmail = session?.user?.email ?? previewUserEmail ?? '';

  // Handle browser back/forward navigation
  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextPath: string, replace = false) => {
    if (window.location.pathname !== nextPath) {
      if (replace) {
        window.history.replaceState({}, '', nextPath);
      } else {
        window.history.pushState({}, '', nextPath);
      }
    }
    setPathname(nextPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  // Subscribe to Supabase Auth Session
  useEffect(() => {
    if (!supabase) {
      setAuthInitialized(true);
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session ?? null);
      setAuthInitialized(true);
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession ?? null);
      if (!nextSession) {
        setPracticeBundle(null);
        setPracticeLoadError(null);
      }
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  // Load tenant / practice bundle whenever a real Supabase session becomes active
  const loadPracticeForUser = useCallback(async (userId: string) => {
    setLoadingPractice(true);
    setPracticeLoadError(null);
    try {
      const bundle = await fetchUserPracticeBundle(userId);
      setPracticeBundle(bundle);
      if (bundle) {
        setKnowledgeBase(defaultKnowledgeBaseFor(bundle.doctorProfile.specialty));
      }
    } catch (err) {
      setPracticeLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to query your clinic tenant from Supabase. Verify your database schema.'
      );
    } finally {
      setLoadingPractice(false);
    }
  }, []);

  useEffect(() => {
    if (session?.user?.id && isSupabaseConfigured) {
      loadPracticeForUser(session.user.id);
    }
  }, [session?.user?.id, loadPracticeForUser]);

  // Synchronize URL path for protected routes (/onboarding and /dashboard)
  useEffect(() => {
    const doctorSlug = extractDoctorSlugFromPath(pathname);
    if (doctorSlug || !authInitialized || loadingPractice) return;

    if (isAuthenticated && !practiceLoadError) {
      if (practiceBundle && pathname !== '/dashboard') {
        navigate('/dashboard', true);
      } else if (!practiceBundle && pathname !== '/onboarding') {
        navigate('/onboarding', true);
      }
    } else if (!isAuthenticated && (pathname === '/dashboard' || pathname === '/onboarding')) {
      navigate('/', true);
    }
  }, [
    pathname,
    authInitialized,
    loadingPractice,
    isAuthenticated,
    practiceBundle,
    practiceLoadError,
    navigate,
  ]);

  const handleOpenAuth = (mode: 'signup' | 'login', plan?: PlanTier) => {
    setAuthModalMode(mode);
    setSelectedPlanContext(plan ?? null);
    setAuthModalOpen(true);
  };

  const handleSignOut = async () => {
    if (supabase && session) {
      await supabase.auth.signOut();
    }
    setPreviewUserEmail(null);
    setPracticeBundle(null);
    setPracticeLoadError(null);
    navigate('/');
  };

  // Screen 2 -> Screen 3 Onboarding Submission (redirects to /dashboard)
  const handleCompleteOnboarding = async (input: OnboardingFormInput) => {
    if (session?.user?.id && isSupabaseConfigured) {
      const createdBundle = await completeDoctorOnboarding(session.user.id, input);
      setPracticeBundle(createdBundle);
      setKnowledgeBase(defaultKnowledgeBaseFor(createdBundle.doctorProfile.specialty));
      navigate('/dashboard');
      return;
    }

    // Local walkthrough mode (only reachable when Supabase env vars are not configured)
    const nowIso = new Date().toISOString();
    const tenantId = `local-tenant-${Date.now()}`;
    const doctorProfileId = `local-doc-${Date.now()}`;
    const resolvedSlug =
      generateDoctorSlug(input.publicSlug || input.doctorFullName) || 'dr-arjun-sharma';

    setKnowledgeBase(defaultKnowledgeBaseFor(input.specialty));
    setPracticeBundle({
      tenant: {
        id: tenantId,
        owner_user_id: 'local-preview-user',
        clinic_name: input.clinicName,
        city: input.city,
        clinic_address: input.clinicAddress,
        country: input.country,
        google_review_url: input.googleReviewUrl || null,
        created_at: nowIso,
      },
      entitlement: {
        id: `local-ent-${Date.now()}`,
        tenant_id: tenantId,
        plan_tier: 'starter',
        max_doctors: 1,
        articles_limit: 2,
        status: 'active',
        created_at: nowIso,
      },
      doctorProfile: {
        id: doctorProfileId,
        tenant_id: tenantId,
        user_id: 'local-preview-user',
        full_name: input.doctorFullName,
        public_slug: resolvedSlug,
        qualifications: input.qualifications,
        specialty: input.specialty,
        medical_registration_number: input.medicalRegistrationNumber,
        city: input.city,
        clinic_address: input.clinicAddress,
        consultation_fee: input.consultationFee,
        currency: input.currency,
        short_bio: input.shortBio,
        include_in_directory: input.includeInDirectory,
        created_at: nowIso,
      },
      schedules: input.weeklyTimings
        .filter((d) => d.is_active)
        .map((d, index) => ({
          id: `local-sched-${index}-${Date.now()}`,
          tenant_id: tenantId,
          doctor_profile_id: doctorProfileId,
          day_of_week: d.day_of_week,
          start_time: d.start_time,
          end_time: d.end_time,
          slot_duration_minutes: input.slotDurationMinutes,
          is_active: true,
        })),
    });
    navigate('/dashboard');
  };

  const handleUpdateProfile = async (updates: {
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
  }) => {
    if (!practiceBundle) return;

    if (session?.user?.id && isSupabaseConfigured) {
      const updated = await updatePracticeProfile(
        practiceBundle.tenant.id,
        practiceBundle.doctorProfile.id,
        updates
      );
      setPracticeBundle((prev) =>
        prev
          ? {
              ...prev,
              tenant: updated.tenant,
              doctorProfile: updated.doctorProfile,
            }
          : null
      );
      return;
    }

    setPracticeBundle((prev) =>
      prev
        ? {
            ...prev,
            tenant: {
              ...prev.tenant,
              clinic_name: updates.clinicName,
              city: updates.city,
              clinic_address: updates.clinicAddress,
              country: updates.country,
              google_review_url: updates.googleReviewUrl || null,
            },
            doctorProfile: {
              ...prev.doctorProfile,
              full_name: updates.fullName,
              qualifications: updates.qualifications,
              specialty: updates.specialty,
              medical_registration_number: updates.medicalRegistrationNumber,
              city: updates.city,
              clinic_address: updates.clinicAddress,
              consultation_fee: updates.consultationFee,
              currency: updates.currency,
              short_bio: updates.shortBio,
              include_in_directory: updates.includeInDirectory,
            },
          }
        : null
    );
  };

  const handleUpdateSchedules = async (
    weeklyTimings: DayTimingInput[],
    slotDurationMinutes: number
  ) => {
    if (!practiceBundle) return;

    if (session?.user?.id && isSupabaseConfigured) {
      const nextSchedules = await replaceDoctorSchedules(
        practiceBundle.tenant.id,
        practiceBundle.doctorProfile.id,
        weeklyTimings,
        slotDurationMinutes
      );
      setPracticeBundle((prev) => (prev ? { ...prev, schedules: nextSchedules } : null));
      return;
    }

    setPracticeBundle((prev) =>
      prev
        ? {
            ...prev,
            schedules: weeklyTimings
              .filter((d) => d.is_active)
              .map((d, index) => ({
                id: `local-sched-${index}-${Date.now()}`,
                tenant_id: prev.tenant.id,
                doctor_profile_id: prev.doctorProfile.id,
                day_of_week: d.day_of_week,
                start_time: d.start_time,
                end_time: d.end_time,
                slot_duration_minutes: slotDurationMinutes,
                is_active: true,
              })),
          }
        : null
    );
  };

  const handleUpdatePlanTier = async (tier: PlanTier) => {
    if (!practiceBundle) return;
    const plan = getPlanById(tier);

    if (session?.user?.id && isSupabaseConfigured) {
      const nextEntitlement = await updateTenantPlanTier(practiceBundle.tenant.id, tier);
      setPracticeBundle((prev) => (prev ? { ...prev, entitlement: nextEntitlement } : null));
      return;
    }

    setPracticeBundle((prev) =>
      prev
        ? {
            ...prev,
            entitlement: {
              ...prev.entitlement,
              plan_tier: tier,
              max_doctors: plan.maxDoctors,
              articles_limit: plan.articlesLimit,
            },
          }
        : null
    );
  };

  const openDatabaseSettings = () => setDbSettingsOpen(true);
  const renderDbSettingsModal = () => (
    <DatabaseSettingsModal isOpen={dbSettingsOpen} onClose={() => setDbSettingsOpen(false)} />
  );

  // Route 1: Public Doctor Profile (`/doctor/[public_slug]`)
  const doctorSlug = extractDoctorSlugFromPath(pathname);
  if (doctorSlug) {
    const isOwner = Boolean(
      practiceBundle && practiceBundle.doctorProfile.public_slug === doctorSlug
    );
    return (
      <>
        <PublicDoctorProfile
          slug={doctorSlug}
          localPracticeBundle={practiceBundle}
          knowledgeBase={knowledgeBase}
          isAuthenticatedOwner={isOwner}
          onNavigateHome={() => navigate(isOwner ? '/dashboard' : '/')}
        />
        {renderDbSettingsModal()}
      </>
    );
  }

  // Initial Auth Loading State
  if (!authInitialized || loadingPractice) {
    return (
      <>
        <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 text-slate-600">
          <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
          <p className="mt-3 text-sm font-medium text-slate-700">Loading your clinic workspace…</p>
        </div>
        {renderDbSettingsModal()}
      </>
    );
  }

  // Authenticated State (Protected Routes: /onboarding and /dashboard)
  if (isAuthenticated) {
    if (practiceLoadError) {
      return (
        <>
          <div className="min-h-screen bg-slate-50 flex flex-col">
            <header className="bg-white border-b border-slate-200 px-6 h-16 flex items-center justify-between">
              <span className="font-display text-lg font-bold tracking-tight text-slate-900">
                Cliniva
              </span>
              <DatabaseSettingsButton onClick={openDatabaseSettings} />
            </header>
            <div className="flex-1 flex items-center justify-center p-6">
              <div className="max-w-lg w-full bg-white rounded-2xl border border-slate-200 p-7 space-y-4">
                <h1 className="font-display text-lg font-bold text-slate-900">
                  Unable to connect to clinic tables
                </h1>
                <p className="text-sm text-red-700 leading-relaxed">{practiceLoadError}</p>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Ensure you have executed the SQL schema in{' '}
                  <code className="font-mono text-slate-700">supabase/schema.sql</code> inside your
                  Supabase SQL Editor to create <code className="font-mono">tenants</code>,{' '}
                  <code className="font-mono">tenant_entitlements</code>,{' '}
                  <code className="font-mono">doctor_profiles</code>, and{' '}
                  <code className="font-mono">doctor_schedules</code>.
                </p>
                <div className="pt-2 flex flex-wrap items-center gap-3">
                  {session?.user?.id && (
                    <button
                      type="button"
                      onClick={() => loadPracticeForUser(session.user.id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry Connection</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={openDatabaseSettings}
                    className="px-4 py-2 text-xs font-medium text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg cursor-pointer"
                  >
                    Update Database Keys
                  </button>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    Sign Out
                  </button>
                </div>
              </div>
            </div>
          </div>
          {renderDbSettingsModal()}
        </>
      );
    }

    // Screen 2: No clinic in `tenants` yet (`owner_user_id = user.id`) -> Onboarding Wizard
    if (!practiceBundle) {
      return (
        <>
          <OnboardingWizard
            userEmail={activeUserEmail}
            isPreviewMode={isPreviewMode}
            onComplete={handleCompleteOnboarding}
            onSignOut={handleSignOut}
            onOpenDatabaseSettings={openDatabaseSettings}
          />
          {renderDbSettingsModal()}
        </>
      );
    }

    // Screen 3: Clinic Dashboard Shell (`/dashboard`)
    return (
      <>
        <ClinicDashboard
          bundle={practiceBundle}
          knowledgeBase={knowledgeBase}
          userEmail={activeUserEmail}
          isPreviewMode={isPreviewMode}
          onUpdateKnowledgeBase={setKnowledgeBase}
          onUpdateProfile={handleUpdateProfile}
          onUpdateSchedules={handleUpdateSchedules}
          onUpdatePlanTier={handleUpdatePlanTier}
          onOpenPublicProfile={(slug) => navigate(`/doctor/${slug}`)}
          onSignOut={handleSignOut}
          onOpenDatabaseSettings={openDatabaseSettings}
        />
        {renderDbSettingsModal()}
      </>
    );
  }

  // Screen 0: Connect Supabase setup card when env vars & localStorage keys are both missing
  if (!isSupabaseConfigured && !dismissedSetupScreen) {
    return (
      <>
        <ConnectSupabaseScreen
          onContinuePreview={() => setDismissedSetupScreen(true)}
          onOpenDatabaseSettings={openDatabaseSettings}
        />
        {renderDbSettingsModal()}
      </>
    );
  }

  // Screen 1: Landing & Auth Page
  return (
    <>
      <LandingPage
        onOpenAuth={handleOpenAuth}
        onOpenDatabaseSettings={openDatabaseSettings}
      />
      <AuthModal
        key={`${authModalMode}-${selectedPlanContext ?? 'none'}-${authModalOpen ? 'open' : 'closed'}`}
        isOpen={authModalOpen}
        initialMode={authModalMode}
        selectedPlan={selectedPlanContext}
        onClose={() => setAuthModalOpen(false)}
        onOpenDatabaseSettings={openDatabaseSettings}
        onEnterPreviewSandbox={(email) => {
          setPreviewUserEmail(email);
          setPracticeBundle(null);
          navigate('/onboarding');
        }}
      />
      {renderDbSettingsModal()}
    </>
  );
}
