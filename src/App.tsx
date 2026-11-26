import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Loader2, RefreshCw } from 'lucide-react';
import { AuthModal } from './components/AuthModal';
import { ClinicDashboard } from './components/ClinicDashboard';
import { LandingPage } from './components/LandingPage';
import { LiveQueueScreen } from './components/LiveQueueScreen';
import { OnboardingWizard } from './components/OnboardingWizard';
import { PatientDirectory } from './components/PatientDirectory';
import { PublicDoctorProfile } from './components/PublicDoctorProfile';
import {
  ConnectSupabaseScreen,
  DatabaseSettingsButton,
  DatabaseSettingsModal,
} from './components/SupabaseSetupCard';
import { generateDoctorSlug, getPlanById } from './data/plans';
import {
  cachePublicClinicBundle,
  clearPersistedWalkthroughState,
  loadPersistedWalkthroughState,
  loadTenantExtrasFromStorage,
  normalizeCustomDomain,
  savePersistedWalkthroughState,
  syncClinicMetadataToServer,
} from './lib/clinicStore';
import {
  completeDoctorOnboarding,
  createTeamDoctorInSupabase,
  fetchUserPracticeBundle,
  isSupabaseConfigured,
  replaceDoctorSchedules,
  saveTenantSettingsExtras,
  supabase,
  updatePracticeProfile,
  updateTeamDoctorInSupabase,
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
  StaffMember,
  TeamDoctorFormInput,
} from './types/database';

function extractDoctorSlugFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/doctor\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function extractLiveQueueSlugFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/live-queue\/([^/]+)\/?$/);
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

  // Hydrate persisted Local Walkthrough state from localStorage so page reloads keep the session
  const [initialWalkthrough] = useState(() =>
    !isSupabaseConfigured ? loadPersistedWalkthroughState() : null
  );

  // Local walkthrough fallback state (only used when Supabase is not configured)
  const [previewUserEmail, setPreviewUserEmail] = useState<string | null>(
    () => initialWalkthrough?.previewUserEmail ?? null
  );

  // Multi-Tenant Practice Bundle State
  const [practiceBundle, setPracticeBundle] = useState<PracticeBundle | null>(
    () => initialWalkthrough?.practiceBundle ?? null
  );
  const [knowledgeBase, setKnowledgeBase] = useState<ClinicKnowledgeBaseExtras>(
    () => initialWalkthrough?.knowledgeBase ?? defaultKnowledgeBaseFor()
  );
  const [loadingPractice, setLoadingPractice] = useState<boolean>(false);
  const [practiceLoadError, setPracticeLoadError] = useState<string | null>(null);

  // Auth Modal & Database Settings State
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signup' | 'login'>('signup');
  const [selectedPlanContext, setSelectedPlanContext] = useState<PlanTier | null>(null);
  const [dbSettingsOpen, setDbSettingsOpen] = useState(false);
  const [dismissedSetupScreen, setDismissedSetupScreen] = useState<boolean>(() =>
    Boolean(initialWalkthrough?.previewUserEmail)
  );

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
        const storedExtras = loadTenantExtrasFromStorage(bundle.tenant.id);
        setKnowledgeBase(
          bundle.tenant.knowledge_base ??
            storedExtras?.knowledgeBase ??
            defaultKnowledgeBaseFor(bundle.doctorProfile.specialty)
        );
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

  // Persist Local Walkthrough Mode state in localStorage so refreshes never lose the session
  useEffect(() => {
    if (!isSupabaseConfigured) {
      if (previewUserEmail) {
        savePersistedWalkthroughState({
          previewUserEmail,
          practiceBundle,
          knowledgeBase,
        });
      }
    }
  }, [previewUserEmail, practiceBundle, knowledgeBase]);

  // Register active clinic metadata on Express server & public clinic cache so /doctor/[slug], /directory, and /live-queue/[slug] work across tabs
  useEffect(() => {
    if (practiceBundle) {
      cachePublicClinicBundle(practiceBundle, knowledgeBase);
      void syncClinicMetadataToServer(practiceBundle);
    }
  }, [practiceBundle, knowledgeBase]);

  // Synchronize URL path for protected routes (/onboarding and /dashboard)
  useEffect(() => {
    const doctorSlug = extractDoctorSlugFromPath(pathname);
    const liveQueueSlug = extractLiveQueueSlugFromPath(pathname);
    const isDirectoryRoute = pathname === '/directory' || pathname === '/directory/';
    if (doctorSlug || liveQueueSlug || isDirectoryRoute || !authInitialized || loadingPractice) {
      return;
    }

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
    clearPersistedWalkthroughState();
    setPreviewUserEmail(null);
    setPracticeBundle(null);
    setPracticeLoadError(null);
    navigate('/');
  };

  // Screen 2 -> Screen 3 Onboarding Submission (redirects to /dashboard)
  const handleCompleteOnboarding = async (input: OnboardingFormInput) => {
    const initialKb = defaultKnowledgeBaseFor(input.specialty);

    if (session?.user?.id && isSupabaseConfigured) {
      const createdBundle = await completeDoctorOnboarding(session.user.id, input);
      const hydratedBundle: PracticeBundle = {
        ...createdBundle,
        tenant: {
          ...createdBundle.tenant,
          ai_receptionist_enabled: true,
          knowledge_base: initialKb,
          staff_members: [],
        },
        teamDoctors: [{ profile: createdBundle.doctorProfile, schedules: createdBundle.schedules }],
        staffMembers: [],
      };
      setKnowledgeBase(initialKb);
      setPracticeBundle(hydratedBundle);
      await saveTenantSettingsExtras(createdBundle.tenant.id, {
        knowledgeBase: initialKb,
        aiReceptionistEnabled: true,
        staffMembers: [],
      });
      navigate('/dashboard');
      return;
    }

    // Local walkthrough mode (only reachable when Supabase env vars are not configured)
    const nowIso = new Date().toISOString();
    const tenantId = `local-tenant-${Date.now()}`;
    const doctorProfileId = `local-doc-${Date.now()}`;
    const resolvedSlug =
      generateDoctorSlug(input.publicSlug || input.doctorFullName) || 'dr-arjun-sharma';

    const localProfile = {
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
    };

    const localSchedules = input.weeklyTimings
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
      }));

    setKnowledgeBase(initialKb);
    await saveTenantSettingsExtras(tenantId, {
      knowledgeBase: initialKb,
      aiReceptionistEnabled: true,
      staffMembers: [],
    });
    setPracticeBundle({
      tenant: {
        id: tenantId,
        owner_user_id: 'local-preview-user',
        clinic_name: input.clinicName,
        city: input.city,
        clinic_address: input.clinicAddress,
        country: input.country,
        google_review_url: input.googleReviewUrl || null,
        custom_domain: null,
        ai_receptionist_enabled: true,
        knowledge_base: initialKb,
        staff_members: [],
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
      doctorProfile: localProfile,
      schedules: localSchedules,
      teamDoctors: [{ profile: localProfile, schedules: localSchedules }],
      staffMembers: [],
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

  const handleUpdateKnowledgeBase = async (nextKb: ClinicKnowledgeBaseExtras) => {
    setKnowledgeBase(nextKb);
    if (!practiceBundle) return;
    await saveTenantSettingsExtras(practiceBundle.tenant.id, { knowledgeBase: nextKb });
    setPracticeBundle((prev) =>
      prev
        ? {
            ...prev,
            tenant: {
              ...prev.tenant,
              knowledge_base: nextKb,
            },
          }
        : null
    );
  };

  const handleUpdateCustomDomain = async (domain: string) => {
    if (!practiceBundle) return;
    const cleaned = normalizeCustomDomain(domain);
    await saveTenantSettingsExtras(practiceBundle.tenant.id, {
      customDomain: cleaned || null,
    });
    setPracticeBundle((prev) =>
      prev
        ? {
            ...prev,
            tenant: {
              ...prev.tenant,
              custom_domain: cleaned || null,
            },
          }
        : null
    );
  };

  const handleToggleAiReceptionist = async (enabled: boolean) => {
    if (!practiceBundle) return;
    await saveTenantSettingsExtras(practiceBundle.tenant.id, {
      aiReceptionistEnabled: enabled,
    });
    setPracticeBundle((prev) =>
      prev
        ? {
            ...prev,
            tenant: {
              ...prev.tenant,
              ai_receptionist_enabled: enabled,
            },
          }
        : null
    );
  };

  const handleAddTeamDoctor = async (input: TeamDoctorFormInput) => {
    if (!practiceBundle) return;

    if (session?.user?.id && isSupabaseConfigured) {
      const created = await createTeamDoctorInSupabase(
        practiceBundle.tenant.id,
        session.user.id,
        practiceBundle.tenant.city,
        practiceBundle.tenant.clinic_address,
        input
      );
      setPracticeBundle((prev) => {
        if (!prev) return null;
        const currentTeam =
          prev.teamDoctors && prev.teamDoctors.length > 0
            ? prev.teamDoctors
            : [{ profile: prev.doctorProfile, schedules: prev.schedules }];
        return {
          ...prev,
          teamDoctors: [...currentTeam, created],
        };
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const newDocId = `local-doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const existingSlugs = new Set(
      (practiceBundle.teamDoctors ?? [{ profile: practiceBundle.doctorProfile, schedules: [] }]).map(
        (d) => d.profile.public_slug.toLowerCase()
      )
    );
    const baseSlug = generateDoctorSlug(input.fullName) || `dr-team-${Date.now().toString(36).slice(-4)}`;
    let uniqueSlug = baseSlug;
    let suffix = 2;
    while (existingSlugs.has(uniqueSlug.toLowerCase())) {
      uniqueSlug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }

    const newProfile = {
      id: newDocId,
      tenant_id: practiceBundle.tenant.id,
      user_id: practiceBundle.tenant.owner_user_id,
      full_name: input.fullName.trim(),
      public_slug: uniqueSlug,
      qualifications: input.qualifications.trim(),
      specialty: input.specialty.trim(),
      medical_registration_number: input.medicalRegistrationNumber.trim(),
      city: practiceBundle.tenant.city,
      clinic_address: practiceBundle.tenant.clinic_address,
      consultation_fee: Number(input.consultationFee),
      currency: input.currency,
      short_bio: input.shortBio.trim(),
      include_in_directory: input.includeInDirectory,
      created_at: nowIso,
    };

    const newSchedules = input.weeklyTimings
      .filter((d) => d.is_active)
      .map((d, idx) => ({
        id: `local-sched-${newDocId}-${idx}`,
        tenant_id: practiceBundle.tenant.id,
        doctor_profile_id: newDocId,
        day_of_week: d.day_of_week,
        start_time: d.start_time,
        end_time: d.end_time,
        slot_duration_minutes: input.slotDurationMinutes,
        is_active: true,
      }));

    setPracticeBundle((prev) => {
      if (!prev) return null;
      const currentTeam =
        prev.teamDoctors && prev.teamDoctors.length > 0
          ? prev.teamDoctors
          : [{ profile: prev.doctorProfile, schedules: prev.schedules }];
      return {
        ...prev,
        teamDoctors: [...currentTeam, { profile: newProfile, schedules: newSchedules }],
      };
    });
  };

  const handleUpdateTeamDoctor = async (
    doctorProfileId: string,
    input: TeamDoctorFormInput
  ) => {
    if (!practiceBundle) return;

    if (session?.user?.id && isSupabaseConfigured) {
      const updated = await updateTeamDoctorInSupabase(
        practiceBundle.tenant.id,
        doctorProfileId,
        practiceBundle.tenant.city,
        practiceBundle.tenant.clinic_address,
        input
      );
      setPracticeBundle((prev) => {
        if (!prev) return null;
        const currentTeam =
          prev.teamDoctors && prev.teamDoctors.length > 0
            ? prev.teamDoctors
            : [{ profile: prev.doctorProfile, schedules: prev.schedules }];
        const nextTeam = currentTeam.map((item) =>
          item.profile.id === doctorProfileId ? updated : item
        );
        const isPrimary = prev.doctorProfile.id === doctorProfileId;
        return {
          ...prev,
          doctorProfile: isPrimary ? updated.profile : prev.doctorProfile,
          schedules: isPrimary ? updated.schedules : prev.schedules,
          teamDoctors: nextTeam,
        };
      });
      return;
    }

    setPracticeBundle((prev) => {
      if (!prev) return null;
      const currentTeam =
        prev.teamDoctors && prev.teamDoctors.length > 0
          ? prev.teamDoctors
          : [{ profile: prev.doctorProfile, schedules: prev.schedules }];
      const nextTeam = currentTeam.map((item) => {
        if (item.profile.id !== doctorProfileId) return item;
        const nextProfile = {
          ...item.profile,
          full_name: input.fullName.trim(),
          qualifications: input.qualifications.trim(),
          specialty: input.specialty.trim(),
          medical_registration_number: input.medicalRegistrationNumber.trim(),
          consultation_fee: Number(input.consultationFee),
          currency: input.currency,
          short_bio: input.shortBio.trim(),
          include_in_directory: input.includeInDirectory,
        };
        const nextSchedules = input.weeklyTimings
          .filter((d) => d.is_active)
          .map((d, idx) => ({
            id: `local-sched-${doctorProfileId}-${idx}-${Date.now()}`,
            tenant_id: prev.tenant.id,
            doctor_profile_id: doctorProfileId,
            day_of_week: d.day_of_week,
            start_time: d.start_time,
            end_time: d.end_time,
            slot_duration_minutes: input.slotDurationMinutes,
            is_active: true,
          }));
        return { profile: nextProfile, schedules: nextSchedules };
      });

      const primaryRecord = nextTeam.find((d) => d.profile.id === prev.doctorProfile.id);
      return {
        ...prev,
        doctorProfile: primaryRecord ? primaryRecord.profile : prev.doctorProfile,
        schedules: primaryRecord ? primaryRecord.schedules : prev.schedules,
        teamDoctors: nextTeam,
      };
    });
  };

  const handleUpdateStaffMembers = async (nextStaff: StaffMember[]) => {
    if (!practiceBundle) return;
    await saveTenantSettingsExtras(practiceBundle.tenant.id, { staffMembers: nextStaff });
    setPracticeBundle((prev) =>
      prev
        ? {
            ...prev,
            staffMembers: nextStaff,
            tenant: {
              ...prev.tenant,
              staff_members: nextStaff,
            },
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

  // Route 1A: Public Patient Directory (`/directory`)
  if (pathname === '/directory' || pathname === '/directory/') {
    return (
      <>
        <PatientDirectory
          localPracticeBundle={practiceBundle}
          isAuthenticated={isAuthenticated}
          onOpenDoctorProfile={(slug) => navigate(`/doctor/${slug}`)}
          onNavigateHome={() => navigate('/')}
          onOpenDashboard={() => navigate('/dashboard')}
          onOpenAuth={(mode) => {
            navigate('/');
            handleOpenAuth(mode);
          }}
        />
        {renderDbSettingsModal()}
      </>
    );
  }

  // Route 1B: Public Waiting-Room Live Token TV Screen (`/live-queue/[public_slug]`)
  const liveQueueSlug = extractLiveQueueSlugFromPath(pathname);
  if (liveQueueSlug) {
    const isOwner = Boolean(
      practiceBundle &&
        (practiceBundle.doctorProfile.public_slug === liveQueueSlug ||
          practiceBundle.teamDoctors?.some((d) => d.profile.public_slug === liveQueueSlug))
    );
    return (
      <LiveQueueScreen
        slug={liveQueueSlug}
        localPracticeBundle={practiceBundle}
        isAuthenticatedOwner={isOwner}
        onNavigateBack={() => navigate(isOwner ? '/dashboard' : `/doctor/${liveQueueSlug}`)}
      />
    );
  }

  // Route 1C: Public Doctor Profile (`/doctor/[public_slug]`)
  const doctorSlug = extractDoctorSlugFromPath(pathname);
  if (doctorSlug) {
    const isOwner = Boolean(
      practiceBundle &&
        (practiceBundle.doctorProfile.public_slug === doctorSlug ||
          practiceBundle.teamDoctors?.some((d) => d.profile.public_slug === doctorSlug))
    );
    return (
      <>
        <PublicDoctorProfile
          slug={doctorSlug}
          localPracticeBundle={practiceBundle}
          knowledgeBase={knowledgeBase}
          isAuthenticatedOwner={isOwner}
          onNavigateHome={() => navigate(isOwner ? '/dashboard' : '/')}
          onOpenDirectory={() => navigate('/directory')}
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
          onUpdateKnowledgeBase={handleUpdateKnowledgeBase}
          onUpdateCustomDomain={handleUpdateCustomDomain}
          onToggleAiReceptionist={handleToggleAiReceptionist}
          onAddTeamDoctor={handleAddTeamDoctor}
          onUpdateTeamDoctor={handleUpdateTeamDoctor}
          onUpdateStaffMembers={handleUpdateStaffMembers}
          onUpdateProfile={handleUpdateProfile}
          onUpdateSchedules={handleUpdateSchedules}
          onUpdatePlanTier={handleUpdatePlanTier}
          onOpenPublicProfile={(slug) => navigate(`/doctor/${slug}`)}
          onOpenLiveQueue={(slug) => navigate(`/live-queue/${slug}`)}
          onOpenDirectory={() => navigate('/directory')}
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
        onOpenDirectory={() => navigate('/directory')}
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
