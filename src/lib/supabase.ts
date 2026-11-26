import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { DAYS_OF_WEEK, generateDoctorSlug, getPlanById } from '../data/plans';
import { loadTenantExtrasFromStorage, saveTenantExtrasToStorage } from './clinicStore';
import type {
  ClinicCountry,
  ClinicKnowledgeBaseExtras,
  DayTimingInput,
  DirectoryDoctorEntry,
  DoctorProfile,
  DoctorSchedule,
  OnboardingFormInput,
  PlanTier,
  PracticeBundle,
  StaffMember,
  TeamDoctorFormInput,
  TeamDoctorRecord,
  Tenant,
  TenantEntitlement,
} from '../types/database';

export const SUPABASE_URL_STORAGE_KEY = 'supabase_url';
export const SUPABASE_ANON_KEY_STORAGE_KEY = 'supabase_anon_key';

export function validateSupabaseUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return 'Enter your Supabase Project URL (e.g., https://your-project-ref.supabase.co).';
  }
  if (trimmed.includes('your-project-ref')) {
    return 'Replace the placeholder Project URL with your real Supabase Project URL.';
  }
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) {
      return 'Project URL must start with https:// (or http://localhost for local Supabase).';
    }
    return null;
  } catch {
    return 'Enter a valid URL starting with https:// (e.g., https://xyzcompany.supabase.co).';
  }
}

export function validateSupabaseAnonKey(rawKey: string): string | null {
  const trimmed = rawKey.trim();
  if (!trimmed) {
    return 'Enter your Supabase Anon Public Key.';
  }
  if (trimmed.includes('your-supabase-anon-key')) {
    return 'Replace the placeholder key with your real Supabase Anon Public Key.';
  }
  if (trimmed.length < 20) {
    return 'The Anon Public Key looks too short. Copy the full anon public key from Project Settings → API.';
  }
  return null;
}

export function getStoredSupabaseConfig(): { url: string; anonKey: string } {
  if (typeof window === 'undefined') {
    return { url: '', anonKey: '' };
  }
  try {
    return {
      url: (window.localStorage.getItem(SUPABASE_URL_STORAGE_KEY) ?? '').trim(),
      anonKey: (window.localStorage.getItem(SUPABASE_ANON_KEY_STORAGE_KEY) ?? '').trim(),
    };
  } catch {
    return { url: '', anonKey: '' };
  }
}

export function saveSupabaseConfigToStorage(url: string, anonKey: string): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(SUPABASE_URL_STORAGE_KEY, url.trim().replace(/\/+$/, ''));
  window.localStorage.setItem(SUPABASE_ANON_KEY_STORAGE_KEY, anonKey.trim());
}

export function clearSupabaseConfigFromStorage(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(SUPABASE_URL_STORAGE_KEY);
  window.localStorage.removeItem(SUPABASE_ANON_KEY_STORAGE_KEY);
}

const envSupabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const envSupabaseAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

const hasEnvConfig =
  validateSupabaseUrl(envSupabaseUrl) === null &&
  validateSupabaseAnonKey(envSupabaseAnonKey) === null;

const storedSupabaseConfig = getStoredSupabaseConfig();
const hasStoredConfig =
  validateSupabaseUrl(storedSupabaseConfig.url) === null &&
  validateSupabaseAnonKey(storedSupabaseConfig.anonKey) === null;

export const supabaseConfigSource: 'env' | 'localStorage' | 'none' = hasEnvConfig
  ? 'env'
  : hasStoredConfig
    ? 'localStorage'
    : 'none';

export const activeSupabaseUrl = hasEnvConfig
  ? envSupabaseUrl
  : hasStoredConfig
    ? storedSupabaseConfig.url
    : '';

export const activeSupabaseAnonKey = hasEnvConfig
  ? envSupabaseAnonKey
  : hasStoredConfig
    ? storedSupabaseConfig.anonKey
    : '';

function createSafeSupabaseClient(): SupabaseClient | null {
  if (!activeSupabaseUrl || !activeSupabaseAnonKey) {
    return null;
  }
  try {
    return createClient(activeSupabaseUrl, activeSupabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  } catch {
    return null;
  }
}

export const supabase: SupabaseClient | null = createSafeSupabaseClient();
export const isSupabaseConfigured = supabase !== null;

export async function getApiHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (activeSupabaseUrl) {
    headers['x-supabase-url'] = activeSupabaseUrl;
  }
  if (activeSupabaseAnonKey) {
    headers['x-supabase-anon-key'] = activeSupabaseAnonKey;
  }
  if (supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session?.access_token) {
        headers['Authorization'] = `Bearer ${data.session.access_token}`;
      }
    } catch {
      // ignore auth session errors
    }
  }
  return headers;
}

function requireClient(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Supabase is not connected yet. Open Database Settings to enter your Project URL and Anon Public Key.'
    );
  }
  return supabase;
}

function sortSchedulesByDay(schedules: DoctorSchedule[]): DoctorSchedule[] {
  return [...schedules].sort(
    (a, b) => DAYS_OF_WEEK.indexOf(a.day_of_week) - DAYS_OF_WEEK.indexOf(b.day_of_week)
  );
}

/**
 * Fetches the logged-in user's clinic tenant (`owner_user_id = user.id`),
 * entitlement, doctor profile, and weekly schedules.
 * Returns null if no clinic exists yet so the Onboarding Wizard renders.
 */
export async function fetchUserPracticeBundle(userId: string): Promise<PracticeBundle | null> {
  const client = requireClient();

  const { data: tenantRows, error: tenantError } = await client
    .from('tenants')
    .select('*')
    .eq('owner_user_id', userId)
    .order('created_at', { ascending: true })
    .limit(1);

  if (tenantError) {
    throw new Error(`Unable to check clinic workspace: ${tenantError.message}`);
  }

  const tenant = (tenantRows?.[0] as Tenant | undefined) ?? null;
  if (!tenant) {
    return null;
  }

  const [entitlementRes, profilesRes] = await Promise.all([
    client
      .from('tenant_entitlements')
      .select('*')
      .eq('tenant_id', tenant.id)
      .limit(1)
      .maybeSingle(),
    client
      .from('doctor_profiles')
      .select('*')
      .eq('tenant_id', tenant.id)
      .order('created_at', { ascending: true }),
  ]);

  if (entitlementRes.error) {
    throw new Error(`Unable to load plan entitlements: ${entitlementRes.error.message}`);
  }
  if (profilesRes.error) {
    throw new Error(`Unable to load doctor profiles: ${profilesRes.error.message}`);
  }

  const allProfiles = (profilesRes.data as DoctorProfile[] | null) ?? [];
  const doctorProfile = allProfiles[0] ?? null;
  if (!doctorProfile) {
    return null;
  }

  const entitlement: TenantEntitlement = (entitlementRes.data as TenantEntitlement | null) ?? {
    id: `fallback-${tenant.id}`,
    tenant_id: tenant.id,
    plan_tier: 'starter',
    max_doctors: 1,
    articles_limit: 2,
    status: 'active',
    created_at: tenant.created_at,
  };

  const { data: scheduleRows, error: scheduleError } = await client
    .from('doctor_schedules')
    .select('*')
    .eq('tenant_id', tenant.id);

  if (scheduleError) {
    throw new Error(`Unable to load consultation schedules: ${scheduleError.message}`);
  }

  const allSchedules = (scheduleRows as DoctorSchedule[]) ?? [];
  const teamDoctors: TeamDoctorRecord[] = allProfiles.map((prof) => ({
    profile: prof,
    schedules: sortSchedulesByDay(allSchedules.filter((s) => s.doctor_profile_id === prof.id)),
  }));

  const storedExtras = loadTenantExtrasFromStorage(tenant.id);
  const mergedTenant: Tenant = {
    ...tenant,
    custom_domain: tenant.custom_domain ?? storedExtras?.customDomain ?? null,
    ai_receptionist_enabled:
      typeof tenant.ai_receptionist_enabled === 'boolean'
        ? tenant.ai_receptionist_enabled
        : (storedExtras?.aiReceptionistEnabled ?? true),
    knowledge_base: tenant.knowledge_base ?? storedExtras?.knowledgeBase ?? null,
    staff_members:
      Array.isArray(tenant.staff_members) && tenant.staff_members.length > 0
        ? tenant.staff_members
        : (storedExtras?.staffMembers ?? []),
  };

  return {
    tenant: mergedTenant,
    entitlement,
    doctorProfile,
    schedules: teamDoctors[0]?.schedules ?? [],
    teamDoctors,
    staffMembers: mergedTenant.staff_members ?? [],
  };
}

/**
 * Resolves a unique clean slug in `doctor_profiles`, appending a short numeric suffix if already taken.
 */
async function resolveAvailableSlug(client: SupabaseClient, desiredSlug: string): Promise<string> {
  const baseSlug = generateDoctorSlug(desiredSlug) || `dr-clinic-${Date.now().toString(36).slice(-4)}`;

  const { data: existing, error } = await client
    .from('doctor_profiles')
    .select('public_slug')
    .ilike('public_slug', `${baseSlug}%`);

  if (error || !existing || existing.length === 0) {
    return baseSlug;
  }

  const taken = new Set(existing.map((row: { public_slug: string }) => row.public_slug.toLowerCase()));
  if (!taken.has(baseSlug.toLowerCase())) {
    return baseSlug;
  }

  for (let suffix = 2; suffix < 99; suffix += 1) {
    const candidate = `${baseSlug}-${suffix}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }

  return `${baseSlug}-${Date.now().toString(36).slice(-4)}`;
}

/**
 * Executes the 5-minute onboarding transaction:
 * 1. Creates a row in `tenants` (`owner_user_id = userId`, `country`, `google_review_url`)
 * 2. Creates a row in `tenant_entitlements` (`plan_tier: 'starter'`, `max_doctors: 1`, `articles_limit: 2`)
 * 3. Creates a row in `doctor_profiles` (`public_slug`, `short_bio`, `include_in_directory`)
 * 4. Creates rows in `doctor_schedules` for each working day
 */
export async function completeDoctorOnboarding(
  userId: string,
  input: OnboardingFormInput
): Promise<PracticeBundle> {
  const client = requireClient();

  // 1. Insert tenant
  const { data: tenantData, error: tenantError } = await client
    .from('tenants')
    .insert({
      owner_user_id: userId,
      clinic_name: input.clinicName.trim(),
      city: input.city.trim(),
      clinic_address: input.clinicAddress.trim(),
      country: input.country,
      google_review_url: input.googleReviewUrl.trim() || null,
    })
    .select('*')
    .single();

  if (tenantError || !tenantData) {
    throw new Error(tenantError?.message ?? 'Failed to create clinic record in tenants table.');
  }

  const tenant = tenantData as Tenant;

  // 2. Insert entitlement defaulting to Starter (max_doctors: 1, articles_limit: 2)
  const { data: entitlementData, error: entitlementError } = await client
    .from('tenant_entitlements')
    .insert({
      tenant_id: tenant.id,
      plan_tier: 'starter',
      max_doctors: 1,
      articles_limit: 2,
      status: 'active',
    })
    .select('*')
    .single();

  if (entitlementError || !entitlementData) {
    await client.from('tenants').delete().eq('id', tenant.id);
    throw new Error(
      entitlementError?.message ?? 'Failed to initialize Starter plan in tenant_entitlements.'
    );
  }

  const entitlement = entitlementData as TenantEntitlement;

  // 3. Insert doctor profile with auto-generated unique slug
  const resolvedSlug = await resolveAvailableSlug(
    client,
    input.publicSlug.trim() || input.doctorFullName
  );

  const { data: profileData, error: profileError } = await client
    .from('doctor_profiles')
    .insert({
      tenant_id: tenant.id,
      user_id: userId,
      full_name: input.doctorFullName.trim(),
      public_slug: resolvedSlug,
      qualifications: input.qualifications.trim(),
      specialty: input.specialty.trim(),
      medical_registration_number: input.medicalRegistrationNumber.trim(),
      city: input.city.trim(),
      clinic_address: input.clinicAddress.trim(),
      consultation_fee: Number(input.consultationFee),
      currency: input.currency,
      short_bio: input.shortBio.trim(),
      include_in_directory: input.includeInDirectory,
    })
    .select('*')
    .single();

  if (profileError || !profileData) {
    await client.from('tenants').delete().eq('id', tenant.id);
    throw new Error(
      profileError?.message ?? 'Failed to create doctor record in doctor_profiles.'
    );
  }

  const doctorProfile = profileData as DoctorProfile;

  // 4. Insert weekly schedules
  const activeDays = input.weeklyTimings.filter((day) => day.is_active);
  const schedulePayloads = activeDays.map((day) => ({
    tenant_id: tenant.id,
    doctor_profile_id: doctorProfile.id,
    day_of_week: day.day_of_week,
    start_time: day.start_time,
    end_time: day.end_time,
    slot_duration_minutes: input.slotDurationMinutes,
    is_active: true,
  }));

  let insertedSchedules: DoctorSchedule[] = [];
  if (schedulePayloads.length > 0) {
    const { data: schedulesData, error: schedulesError } = await client
      .from('doctor_schedules')
      .insert(schedulePayloads)
      .select('*');

    if (schedulesError) {
      await client.from('tenants').delete().eq('id', tenant.id);
      throw new Error(
        schedulesError.message ?? 'Failed to save weekly timings in doctor_schedules.'
      );
    }

    insertedSchedules = sortSchedulesByDay((schedulesData as DoctorSchedule[]) ?? []);
  }

  return {
    tenant,
    entitlement,
    doctorProfile,
    schedules: insertedSchedules,
  };
}

/**
 * Updates clinic + doctor profile fields from the Dashboard Shell.
 */
export async function updatePracticeProfile(
  tenantId: string,
  doctorProfileId: string,
  updates: {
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
    currency: 'INR' | 'USD';
    shortBio: string;
    includeInDirectory: boolean;
  }
): Promise<{ tenant: Tenant; doctorProfile: DoctorProfile }> {
  const client = requireClient();

  const [tenantRes, profileRes] = await Promise.all([
    client
      .from('tenants')
      .update({
        clinic_name: updates.clinicName.trim(),
        city: updates.city.trim(),
        clinic_address: updates.clinicAddress.trim(),
        country: updates.country,
        google_review_url: updates.googleReviewUrl.trim() || null,
      })
      .eq('id', tenantId)
      .select('*')
      .single(),
    client
      .from('doctor_profiles')
      .update({
        full_name: updates.fullName.trim(),
        qualifications: updates.qualifications.trim(),
        specialty: updates.specialty.trim(),
        medical_registration_number: updates.medicalRegistrationNumber.trim(),
        city: updates.city.trim(),
        clinic_address: updates.clinicAddress.trim(),
        consultation_fee: Number(updates.consultationFee),
        currency: updates.currency,
        short_bio: updates.shortBio.trim(),
        include_in_directory: updates.includeInDirectory,
      })
      .eq('id', doctorProfileId)
      .select('*')
      .single(),
  ]);

  if (tenantRes.error || !tenantRes.data) {
    throw new Error(tenantRes.error?.message ?? 'Unable to update clinic details.');
  }
  if (profileRes.error || !profileRes.data) {
    throw new Error(profileRes.error?.message ?? 'Unable to update doctor profile.');
  }

  return {
    tenant: tenantRes.data as Tenant,
    doctorProfile: profileRes.data as DoctorProfile,
  };
}

/**
 * Replaces weekly timings in `doctor_schedules` for a given doctor profile.
 */
export async function replaceDoctorSchedules(
  tenantId: string,
  doctorProfileId: string,
  weeklyTimings: DayTimingInput[],
  slotDurationMinutes: number
): Promise<DoctorSchedule[]> {
  const client = requireClient();

  const { error: deleteError } = await client
    .from('doctor_schedules')
    .delete()
    .eq('doctor_profile_id', doctorProfileId);

  if (deleteError) {
    throw new Error(`Unable to clear previous timings: ${deleteError.message}`);
  }

  const activeRows = weeklyTimings
    .filter((d) => d.is_active)
    .map((d) => ({
      tenant_id: tenantId,
      doctor_profile_id: doctorProfileId,
      day_of_week: d.day_of_week,
      start_time: d.start_time,
      end_time: d.end_time,
      slot_duration_minutes: slotDurationMinutes,
      is_active: true,
    }));

  if (activeRows.length === 0) {
    return [];
  }

  const { data, error: insertError } = await client
    .from('doctor_schedules')
    .insert(activeRows)
    .select('*');

  if (insertError) {
    throw new Error(`Unable to save updated weekly timings: ${insertError.message}`);
  }

  return sortSchedulesByDay((data as DoctorSchedule[]) ?? []);
}

/**
 * Updates the active plan tier and quotas in `tenant_entitlements`.
 */
export async function updateTenantPlanTier(
  tenantId: string,
  planTier: PlanTier
): Promise<TenantEntitlement> {
  const client = requireClient();
  const plan = getPlanById(planTier);

  const { data, error } = await client
    .from('tenant_entitlements')
    .update({
      plan_tier: planTier,
      max_doctors: plan.maxDoctors,
      articles_limit: plan.articlesLimit,
    })
    .eq('tenant_id', tenantId)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Unable to update active plan tier.');
  }

  return data as TenantEntitlement;
}

/**
 * Public read for `/doctor/[public_slug]` patient-facing portfolio page.
 */
export async function fetchPublicDoctorBySlug(slug: string): Promise<{
  doctorProfile: DoctorProfile;
  tenant: Tenant;
  schedules: DoctorSchedule[];
} | null> {
  const client = requireClient();

  const { data: profileData, error: profileError } = await client
    .from('doctor_profiles')
    .select('*')
    .eq('public_slug', slug)
    .maybeSingle();

  if (profileError) {
    throw new Error(`Unable to load doctor portfolio: ${profileError.message}`);
  }

  const doctorProfile = profileData as DoctorProfile | null;
  if (!doctorProfile) {
    return null;
  }

  const [tenantRes, schedulesRes] = await Promise.all([
    client.from('tenants').select('*').eq('id', doctorProfile.tenant_id).single(),
    client
      .from('doctor_schedules')
      .select('*')
      .eq('doctor_profile_id', doctorProfile.id)
      .eq('is_active', true),
  ]);

  if (tenantRes.error || !tenantRes.data) {
    throw new Error(tenantRes.error?.message ?? 'Unable to load clinic location.');
  }

  return {
    doctorProfile,
    tenant: tenantRes.data as Tenant,
    schedules: sortSchedulesByDay((schedulesRes.data as DoctorSchedule[]) ?? []),
  };
}

/**
 * Saves Clinic Knowledge Base, Custom Domain, AI Receptionist toggle, and Staff Members
 * to `localStorage` and (when connected) Supabase `tenants` with graceful fallback if optional
 * schema columns have not been migrated yet.
 */
export async function saveTenantSettingsExtras(
  tenantId: string,
  extras: {
    knowledgeBase?: ClinicKnowledgeBaseExtras;
    customDomain?: string | null;
    aiReceptionistEnabled?: boolean;
    staffMembers?: StaffMember[];
  }
): Promise<void> {
  saveTenantExtrasToStorage(tenantId, extras);

  if (!supabase) return;
  const payload: Record<string, unknown> = {};
  if (extras.knowledgeBase !== undefined) payload.knowledge_base = extras.knowledgeBase;
  if (extras.customDomain !== undefined) payload.custom_domain = extras.customDomain || null;
  if (extras.aiReceptionistEnabled !== undefined) {
    payload.ai_receptionist_enabled = extras.aiReceptionistEnabled;
  }
  if (extras.staffMembers !== undefined) payload.staff_members = extras.staffMembers;

  if (Object.keys(payload).length === 0) return;

  try {
    await supabase.from('tenants').update(payload).eq('id', tenantId);
  } catch {
    // Graceful fallback: localStorage already persisted the clinic settings
  }
}

/**
 * Adds an additional doctor profile + weekly schedules for Pro / Elite multi-doctor clinics.
 */
export async function createTeamDoctorInSupabase(
  tenantId: string,
  userId: string,
  clinicCity: string,
  clinicAddress: string,
  input: TeamDoctorFormInput
): Promise<TeamDoctorRecord> {
  const client = requireClient();
  const resolvedSlug = await resolveAvailableSlug(client, input.fullName);

  const { data: profileData, error: profileError } = await client
    .from('doctor_profiles')
    .insert({
      tenant_id: tenantId,
      user_id: userId,
      full_name: input.fullName.trim(),
      public_slug: resolvedSlug,
      qualifications: input.qualifications.trim(),
      specialty: input.specialty.trim(),
      medical_registration_number: input.medicalRegistrationNumber.trim(),
      city: clinicCity.trim(),
      clinic_address: clinicAddress.trim(),
      consultation_fee: Number(input.consultationFee),
      currency: input.currency,
      short_bio: input.shortBio.trim(),
      include_in_directory: input.includeInDirectory,
    })
    .select('*')
    .single();

  if (profileError || !profileData) {
    throw new Error(profileError?.message ?? 'Unable to create additional doctor profile.');
  }

  const doctorProfile = profileData as DoctorProfile;
  const schedules = await replaceDoctorSchedules(
    tenantId,
    doctorProfile.id,
    input.weeklyTimings,
    input.slotDurationMinutes
  );

  return { profile: doctorProfile, schedules };
}

/**
 * Updates an existing team doctor's profile and weekly schedule in Supabase.
 */
export async function updateTeamDoctorInSupabase(
  tenantId: string,
  doctorProfileId: string,
  clinicCity: string,
  clinicAddress: string,
  input: TeamDoctorFormInput
): Promise<TeamDoctorRecord> {
  const client = requireClient();

  const { data: profileData, error: profileError } = await client
    .from('doctor_profiles')
    .update({
      full_name: input.fullName.trim(),
      qualifications: input.qualifications.trim(),
      specialty: input.specialty.trim(),
      medical_registration_number: input.medicalRegistrationNumber.trim(),
      city: clinicCity.trim(),
      clinic_address: clinicAddress.trim(),
      consultation_fee: Number(input.consultationFee),
      currency: input.currency,
      short_bio: input.shortBio.trim(),
      include_in_directory: input.includeInDirectory,
    })
    .eq('id', doctorProfileId)
    .eq('tenant_id', tenantId)
    .select('*')
    .single();

  if (profileError || !profileData) {
    throw new Error(profileError?.message ?? 'Unable to update doctor profile.');
  }

  const schedules = await replaceDoctorSchedules(
    tenantId,
    doctorProfileId,
    input.weeklyTimings,
    input.slotDurationMinutes
  );

  return { profile: profileData as DoctorProfile, schedules };
}

/**
 * Fetches all verified doctors opted into the public Patient Directory (`include_in_directory = true`).
 */
export async function fetchPublicDirectoryDoctors(): Promise<DirectoryDoctorEntry[]> {
  if (!supabase) return [];

  const { data: profiles, error: profilesError } = await supabase
    .from('doctor_profiles')
    .select('*')
    .eq('include_in_directory', true)
    .order('created_at', { ascending: false })
    .limit(60);

  if (profilesError || !profiles || profiles.length === 0) {
    return [];
  }

  const typedProfiles = profiles as DoctorProfile[];
  const tenantIds = Array.from(new Set(typedProfiles.map((p) => p.tenant_id)));
  const doctorIds = typedProfiles.map((p) => p.id);

  const [tenantsRes, schedulesRes] = await Promise.all([
    supabase.from('tenants').select('*').in('id', tenantIds),
    supabase
      .from('doctor_schedules')
      .select('*')
      .in('doctor_profile_id', doctorIds)
      .eq('is_active', true),
  ]);

  const tenantsById = new Map<string, Tenant>(
    ((tenantsRes.data as Tenant[] | null) ?? []).map((t) => [t.id, t])
  );
  const schedulesAll = (schedulesRes.data as DoctorSchedule[] | null) ?? [];

  const entries: DirectoryDoctorEntry[] = [];
  for (const prof of typedProfiles) {
    const tenant = tenantsById.get(prof.tenant_id);
    if (!tenant) continue;
    entries.push({
      tenant,
      doctorProfile: prof,
      schedules: sortSchedulesByDay(schedulesAll.filter((s) => s.doctor_profile_id === prof.id)),
      knowledgeBase: tenant.knowledge_base ?? undefined,
    });
  }

  return entries;
}
