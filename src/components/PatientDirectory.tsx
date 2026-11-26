import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  MapPin,
  Search,
  ShieldCheck,
  Stethoscope,
  X,
} from 'lucide-react';
import { SEEDED_DIRECTORY_DOCTORS, SEEDED_PUBLISHED_ARTICLES } from '../data/directorySeed';
import { formatFee } from '../data/plans';
import {
  computeNextAvailableSlotLabel,
  listAllCachedPublicDoctors,
  listAllLocalPublishedArticles,
} from '../lib/clinicStore';
import { fetchPublicDirectoryDoctors, getApiHeaders, isSupabaseConfigured } from '../lib/supabase';
import type { DirectoryDoctorEntry, DoctorArticle, PracticeBundle } from '../types/database';

interface PatientDirectoryProps {
  localPracticeBundle: PracticeBundle | null;
  isAuthenticated: boolean;
  onOpenDoctorProfile: (slug: string) => void;
  onNavigateHome: () => void;
  onOpenDashboard: () => void;
  onOpenAuth: (mode: 'signup' | 'login') => void;
}

export function PatientDirectory({
  localPracticeBundle,
  isAuthenticated,
  onOpenDoctorProfile,
  onNavigateHome,
  onOpenDashboard,
  onOpenAuth,
}: PatientDirectoryProps) {
  const [remoteDoctors, setRemoteDoctors] = useState<DirectoryDoctorEntry[]>([]);
  const [remoteArticles, setRemoteArticles] = useState<DoctorArticle[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCity, setSelectedCity] = useState<string>('all');
  const [selectedSpecialty, setSelectedSpecialty] = useState<string>('all');
  const [activeGuide, setActiveGuide] = useState<DoctorArticle | null>(null);

  useEffect(() => {
    let active = true;

    async function loadDirectoryData() {
      setLoading(true);
      try {
        const [sbDoctors, serverArticlesRes] = await Promise.all([
          isSupabaseConfigured ? fetchPublicDirectoryDoctors().catch(() => []) : Promise.resolve([]),
          fetch('/api/directory/articles', { headers: await getApiHeaders() })
            .then((res) => (res.ok ? res.json() : { articles: [] }))
            .catch(() => ({ articles: [] })),
        ]);
        if (!active) return;
        setRemoteDoctors(sbDoctors);
        setRemoteArticles(Array.isArray(serverArticlesRes.articles) ? serverArticlesRes.articles : []);
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadDirectoryData();
    return () => {
      active = false;
    };
  }, []);

  // Merge user's active bundle doctors, cached local doctors, Supabase directory doctors, and 3 realistic seeded doctors
  const allDirectoryDoctors = useMemo(() => {
    const bySlug = new Map<string, DirectoryDoctorEntry>();

    // 1. Seeded verified doctors first so user-created doctors with the same slug override cleanly
    for (const seed of SEEDED_DIRECTORY_DOCTORS) {
      bySlug.set(seed.doctorProfile.public_slug, seed);
    }

    // 2. Cached local/walkthrough public doctors
    for (const cached of listAllCachedPublicDoctors()) {
      if (cached.doctorProfile.include_in_directory) {
        bySlug.set(cached.doctorProfile.public_slug, cached);
      }
    }

    // 3. Active logged-in practice bundle (primary + team doctors)
    if (localPracticeBundle) {
      const teamList =
        localPracticeBundle.teamDoctors && localPracticeBundle.teamDoctors.length > 0
          ? localPracticeBundle.teamDoctors
          : [
              {
                profile: localPracticeBundle.doctorProfile,
                schedules: localPracticeBundle.schedules,
              },
            ];

      for (const td of teamList) {
        if (td.profile.include_in_directory) {
          bySlug.set(td.profile.public_slug, {
            tenant: localPracticeBundle.tenant,
            doctorProfile: td.profile,
            schedules: td.schedules,
            knowledgeBase: localPracticeBundle.tenant.knowledge_base ?? undefined,
          });
        } else {
          // If the doctor opted out of the directory, ensure stale cache does not display them
          bySlug.delete(td.profile.public_slug);
        }
      }
    }

    // 4. Live Supabase public directory doctors
    for (const remote of remoteDoctors) {
      if (remote.doctorProfile.include_in_directory) {
        bySlug.set(remote.doctorProfile.public_slug, remote);
      }
    }

    // Sort user-created doctors first, then seeded doctors alphabetically
    return Array.from(bySlug.values()).sort((a, b) => {
      if (Boolean(a.isSeededSample) !== Boolean(b.isSeededSample)) {
        return a.isSeededSample ? 1 : -1;
      }
      return a.doctorProfile.full_name.localeCompare(b.doctorProfile.full_name);
    });
  }, [localPracticeBundle, remoteDoctors]);

  // Merge medically approved published articles across local storage, server API, and seeded guides
  const allPublishedGuides = useMemo(() => {
    const byId = new Map<string, DoctorArticle>();
    for (const art of SEEDED_PUBLISHED_ARTICLES) {
      byId.set(art.id, art);
    }
    for (const art of listAllLocalPublishedArticles()) {
      if (art.status === 'published') {
        byId.set(art.id, art);
      }
    }
    for (const art of remoteArticles) {
      if (art.status === 'published') {
        byId.set(art.id, art);
      }
    }

    // Attach doctor specialty & slug when missing from older article records
    const doctorByProfileId = new Map(
      allDirectoryDoctors.map((d) => [d.doctorProfile.id, d.doctorProfile])
    );
    const doctorByName = new Map(
      allDirectoryDoctors.map((d) => [d.doctorProfile.full_name.toLowerCase(), d.doctorProfile])
    );

    return Array.from(byId.values())
      .map((art) => {
        const matchedDoc =
          (art.doctor_profile_id ? doctorByProfileId.get(art.doctor_profile_id) : undefined) ??
          doctorByName.get(art.doctor_name.toLowerCase());
        return {
          ...art,
          specialty: art.specialty || matchedDoc?.specialty || 'General Practice',
          doctor_slug: art.doctor_slug || matchedDoc?.public_slug || null,
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [remoteArticles, allDirectoryDoctors]);

  const cityOptions = useMemo(() => {
    const set = new Set<string>();
    for (const d of allDirectoryDoctors) {
      if (d.doctorProfile.city) set.add(d.doctorProfile.city.trim());
    }
    for (const g of allPublishedGuides) {
      if (g.city) set.add(g.city.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allDirectoryDoctors, allPublishedGuides]);

  const specialtyOptions = useMemo(() => {
    const set = new Set<string>();
    for (const d of allDirectoryDoctors) {
      if (d.doctorProfile.specialty) set.add(d.doctorProfile.specialty.trim());
    }
    for (const g of allPublishedGuides) {
      if (g.specialty) set.add(g.specialty.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allDirectoryDoctors, allPublishedGuides]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredDoctors = useMemo(() => {
    return allDirectoryDoctors.filter((entry) => {
      const { doctorProfile, tenant } = entry;
      if (selectedCity !== 'all' && doctorProfile.city.toLowerCase() !== selectedCity.toLowerCase()) {
        return false;
      }
      if (
        selectedSpecialty !== 'all' &&
        doctorProfile.specialty.toLowerCase() !== selectedSpecialty.toLowerCase()
      ) {
        return false;
      }
      if (normalizedQuery) {
        const haystack = [
          doctorProfile.full_name,
          doctorProfile.specialty,
          doctorProfile.qualifications,
          doctorProfile.city,
          tenant.clinic_name,
          doctorProfile.short_bio,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [allDirectoryDoctors, selectedCity, selectedSpecialty, normalizedQuery]);

  const filteredGuides = useMemo(() => {
    return allPublishedGuides.filter((guide) => {
      if (selectedCity !== 'all' && guide.city.toLowerCase() !== selectedCity.toLowerCase()) {
        return false;
      }
      if (
        selectedSpecialty !== 'all' &&
        (guide.specialty ?? '').toLowerCase() !== selectedSpecialty.toLowerCase()
      ) {
        return false;
      }
      if (normalizedQuery) {
        const haystack = [
          guide.title,
          guide.meta_description,
          guide.doctor_name,
          guide.specialty ?? '',
          guide.city,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [allPublishedGuides, selectedCity, selectedSpecialty, normalizedQuery]);

  const hasActiveFilters =
    selectedCity !== 'all' || selectedSpecialty !== 'all' || normalizedQuery.length > 0;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={onNavigateHome}
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cliniva
          </button>

          <nav
            aria-label="Directory navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a
              href="#doctors"
              className="hover:text-slate-900 hover:underline underline-offset-4 decoration-slate-300 transition-colors whitespace-nowrap shrink-0"
            >
              Verified Doctors
            </a>
            <a
              href="#health-guides"
              className="hover:text-slate-900 hover:underline underline-offset-4 decoration-slate-300 transition-colors whitespace-nowrap shrink-0"
            >
              Health Guides
            </a>
            <button
              type="button"
              onClick={onNavigateHome}
              className="hover:text-slate-900 hover:underline underline-offset-4 decoration-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              For Clinics
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {isAuthenticated ? (
              <button
                type="button"
                onClick={onOpenDashboard}
                className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Clinic Dashboard
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth('signup')}
                className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                List Your Clinic
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Hero & Search Filter Bar */}
      <section className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-12 lg:py-16">
          <div className="max-w-3xl">
            <p className="text-sm font-medium text-teal-800">
              Verified Cliniva Patient Directory
            </p>
            <h1 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance">
              Find a verified specialist and book an in-clinic slot in 30 seconds.
            </h1>
            <p className="mt-3 text-base text-slate-600 leading-relaxed">
              Browse registered clinicians by city and specialty, verify medical council credentials,
              and read doctor-reviewed educational health guides.
            </p>
          </div>

          {/* Filter & Search Bar */}
          <div className="mt-8 grid grid-cols-1 md:grid-cols-12 gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200">
            <div className="md:col-span-5 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search doctors, clinics, or specialties"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search doctor name, clinic, symptom topic, or city…"
                className="w-full h-11 pl-10 pr-3.5 text-sm bg-white border border-slate-300 rounded-xl placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
              />
            </div>

            <div className="md:col-span-3">
              <select
                aria-label="Filter by city"
                value={selectedCity}
                onChange={(e) => setSelectedCity(e.target.value)}
                className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:border-teal-700"
              >
                <option value="all">All Cities ({cityOptions.length})</option>
                {cityOptions.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <select
                aria-label="Filter by specialty"
                value={selectedSpecialty}
                onChange={(e) => setSelectedSpecialty(e.target.value)}
                className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:border-teal-700"
              >
                <option value="all">All Specialties ({specialtyOptions.length})</option>
                {specialtyOptions.map((spec) => (
                  <option key={spec} value={spec}>
                    {spec}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-1 flex items-center">
              <button
                type="button"
                disabled={!hasActiveFilters}
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCity('all');
                  setSelectedSpecialty('all');
                }}
                className="w-full h-11 px-3 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 disabled:opacity-40 border border-slate-300 rounded-xl transition-colors whitespace-nowrap cursor-pointer disabled:cursor-default"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
            <span>{filteredDoctors.length} verified doctors</span>
            <span aria-hidden="true">·</span>
            <span>{filteredGuides.length} approved health guides</span>
            {selectedCity !== 'all' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-teal-800 font-sans font-medium">City: {selectedCity}</span>
              </>
            )}
            {selectedSpecialty !== 'all' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-teal-800 font-sans font-medium">
                  Specialty: {selectedSpecialty}
                </span>
              </>
            )}
          </div>
        </div>
      </section>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 lg:px-8 py-12 space-y-16">
        {/* Section 1: Verified Doctor Cards */}
        <section id="doctors" className="space-y-6">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                Verified Clinics &amp; Specialists
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Every clinician displays their medical council registration, consultation fee, and
                real-time booking calendar.
              </p>
            </div>
          </div>

          {loading && filteredDoctors.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="bg-white rounded-2xl border border-slate-200 p-6 animate-pulse space-y-4"
                >
                  <div className="h-4 w-32 bg-slate-100 rounded" />
                  <div className="h-6 w-48 bg-slate-200 rounded" />
                  <div className="h-4 w-full bg-slate-100 rounded" />
                  <div className="h-10 w-full bg-slate-100 rounded-lg" />
                </div>
              ))}
            </div>
          ) : filteredDoctors.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
              <Stethoscope className="w-8 h-8 text-slate-400 mx-auto" />
              <h3 className="font-display text-lg font-semibold text-slate-900">
                No clinicians match your current filters
              </h3>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                Try clearing your keyword search or selecting &ldquo;All Cities&rdquo; and &ldquo;All
                Specialties&rdquo; to explore all verified clinics.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCity('all');
                  setSelectedSpecialty('all');
                }}
                className="mt-2 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                Show All Verified Doctors
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
              {filteredDoctors.map((entry) => {
                const { doctorProfile, tenant, schedules } = entry;
                const nextSlot = computeNextAvailableSlotLabel(schedules);
                return (
                  <article
                    key={doctorProfile.public_slug}
                    className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col justify-between hover:border-slate-300 transition-colors"
                  >
                    <div>
                      <p className="text-xs font-medium text-teal-800 truncate">
                        {tenant.clinic_name}
                      </p>
                      <h3 className="mt-1.5 font-display text-xl font-bold tracking-tight text-slate-900">
                        {doctorProfile.full_name}
                      </h3>
                      <p className="mt-1 text-sm text-slate-600">
                        {doctorProfile.qualifications}
                      </p>

                      {/* Clean unboxed metadata with typographic separators */}
                      <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                        <span className="font-medium text-slate-800">{doctorProfile.specialty}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                          {doctorProfile.city}
                        </span>
                      </div>

                      <div className="mt-2 flex items-center gap-1.5 text-xs font-mono text-teal-900">
                        <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                        <span className="truncate">
                          Verified · Reg. {doctorProfile.medical_registration_number}
                        </span>
                      </div>

                      {doctorProfile.short_bio && (
                        <p className="mt-3.5 text-xs text-slate-600 leading-relaxed line-clamp-3">
                          {doctorProfile.short_bio}
                        </p>
                      )}
                    </div>

                    <div className="mt-6 pt-5 border-t border-slate-100 space-y-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-[11px] text-slate-500">Consultation Fee</p>
                          <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                            {formatFee(doctorProfile.consultation_fee, doctorProfile.currency)}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[11px] text-slate-500">Next Available Slot</p>
                          <p className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-teal-800 tabular-nums mt-0.5">
                            <Calendar className="w-3.5 h-3.5 text-teal-700" />
                            <span>{nextSlot}</span>
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenDoctorProfile(doctorProfile.public_slug)}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <span>View Profile &amp; Book</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 2: Verified Doctor Health Guides matching active City & Specialty filters */}
        <section id="health-guides" className="pt-10 border-t border-slate-200 space-y-6">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-teal-800">Doctor-Reviewed Patient Education</p>
              <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900">
                Verified Doctor Health Guides
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Only medically reviewed and explicitly approved articles appear here—tailored to your
                selected city and specialty.
              </p>
            </div>
          </div>

          {filteredGuides.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              No published health guides match the current city or specialty filter yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
              {filteredGuides.map((guide) => (
                <article
                  key={guide.id}
                  className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className="font-medium text-teal-800">{guide.specialty}</span>
                      <span aria-hidden="true">·</span>
                      <span>{guide.city}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {guide.reading_time_minutes} min read
                      </span>
                    </div>

                    <h3 className="mt-2 font-display text-lg font-bold tracking-tight text-slate-900 leading-snug">
                      {guide.title}
                    </h3>

                    <p className="mt-2.5 text-sm text-slate-600 leading-relaxed line-clamp-3">
                      {guide.meta_description}
                    </p>
                  </div>

                  <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {guide.doctor_name}
                      </p>
                      <p className="text-[11px] text-teal-800 inline-flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3 shrink-0" />
                        <span>Medically Reviewed</span>
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveGuide(guide)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Read Guide</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <span className="font-display text-sm font-bold text-slate-900">Cliniva</span>
            <span aria-hidden="true">·</span>
            <span>Verified Patient Directory &amp; Educational Health Library</span>
          </div>
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-1.5 text-slate-700 hover:text-slate-900 font-medium cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Cliniva Home</span>
          </button>
        </div>
      </footer>

      {/* Health Guide Reader Modal */}
      {activeGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="guide-reader-title"
        >
          <div className="w-full max-w-3xl max-h-[88vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50">
              <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-semibold text-teal-800 inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Medically Reviewed
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeGuide.doctor_name}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {activeGuide.specialty} ({activeGuide.city})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveGuide(null)}
                aria-label="Close health guide"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6 text-sm text-slate-700 leading-relaxed">
              <div>
                <h2
                  id="guide-reader-title"
                  className="font-display text-2xl font-bold tracking-tight text-slate-900 text-balance"
                >
                  {activeGuide.title}
                </h2>
                <p className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
                  {activeGuide.word_count} words · {activeGuide.reading_time_minutes} min read ·{' '}
                  {activeGuide.region_compliance_profile}
                </p>
              </div>

              <p className="text-[15px]">{activeGuide.intro}</p>

              {activeGuide.sections.map((sec, idx) => (
                <div key={idx} className="space-y-2.5">
                  <h3 className="font-display text-lg font-semibold text-slate-900">
                    {sec.heading}
                  </h3>
                  {sec.paragraphs.map((p, pIdx) => (
                    <p key={pIdx}>{p}</p>
                  ))}
                  {sec.bullets && sec.bullets.length > 0 && (
                    <ul className="list-disc pl-5 space-y-1.5">
                      {sec.bullets.map((b, bIdx) => (
                        <li key={bIdx}>{b}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}

              <div className="p-5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                <h3 className="font-display text-base font-semibold text-amber-950">
                  {activeGuide.when_to_see_doctor.heading || 'When to See a Doctor'}
                </h3>
                <p className="text-sm text-amber-950/90">{activeGuide.when_to_see_doctor.summary}</p>
                {activeGuide.when_to_see_doctor.red_flags.length > 0 && (
                  <ul className="list-disc pl-5 space-y-1 text-sm text-amber-950/90">
                    {activeGuide.when_to_see_doctor.red_flags.map((rf, i) => (
                      <li key={i}>{rf}</li>
                    ))}
                  </ul>
                )}
              </div>

              {activeGuide.faqs.length > 0 && (
                <div className="space-y-3">
                  <h3 className="font-display text-lg font-semibold text-slate-900">
                    Frequently Asked Questions ({activeGuide.city})
                  </h3>
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                    {activeGuide.faqs.map((faq, idx) => (
                      <div key={idx} className="p-4 space-y-1">
                        <p className="font-semibold text-slate-900 text-sm">{faq.question}</p>
                        <p className="text-sm text-slate-600">{faq.answer}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <p className="pt-4 border-t border-slate-200 text-xs text-slate-500">
                <span className="font-semibold text-slate-700">Medical Disclaimer:</span>{' '}
                {activeGuide.disclaimer}
              </p>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-600">
                Authored &amp; reviewed by <strong>{activeGuide.doctor_name}</strong>
              </span>
              <div className="flex items-center gap-2.5">
                {activeGuide.doctor_slug && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetSlug = activeGuide.doctor_slug!;
                      setActiveGuide(null);
                      onOpenDoctorProfile(targetSlug);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                  >
                    <span>Book with {activeGuide.doctor_name}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveGuide(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
