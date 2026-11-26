import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Check,
  Clock,
  Copy,
  MapPin,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import { getSeededArticlesForTenant, getSeededDoctorBySlug } from '../data/directorySeed';
import {
  DAYS_OF_WEEK,
  computeDailySlots,
  formatFee,
  formatTime12Hour,
} from '../data/plans';
import {
  formatShortDate,
  formatTokenNumber,
  getCachedPublicClinicBySlug,
  getTodayIsoDate,
  getUpcomingDateForDay,
  loadLocalArticles,
  loadTenantAppointments,
  loadTenantExtrasFromStorage,
} from '../lib/clinicStore';
import { fetchPublicDoctorBySlug, getApiHeaders, isSupabaseConfigured } from '../lib/supabase';
import type {
  AppointmentRecord,
  ClinicKnowledgeBaseExtras,
  DayOfWeek,
  DoctorArticle,
  DoctorProfile,
  DoctorSchedule,
  PracticeBundle,
  Tenant,
} from '../types/database';
import { FrontDeskReceptionist } from './FrontDeskReceptionist';
import { SlotBookingModal } from './SlotBookingModal';

interface PublicDoctorProfileProps {
  slug: string;
  localPracticeBundle: PracticeBundle | null;
  knowledgeBase: ClinicKnowledgeBaseExtras;
  isAuthenticatedOwner: boolean;
  onNavigateHome: () => void;
  onOpenDirectory?: () => void;
}

export function PublicDoctorProfile({
  slug,
  localPracticeBundle,
  knowledgeBase,
  isAuthenticatedOwner,
  onNavigateHome,
  onOpenDirectory,
}: PublicDoctorProfileProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [record, setRecord] = useState<{
    doctorProfile: DoctorProfile;
    tenant: Tenant;
    schedules: DoctorSchedule[];
  } | null>(null);
  const [selectedDay, setSelectedDay] = useState<DayOfWeek | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [publishedArticles, setPublishedArticles] = useState<DoctorArticle[]>([]);
  const [openArticleId, setOpenArticleId] = useState<string | null>(null);
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [bookingSlot, setBookingSlot] = useState<string | null>(null);
  const [recentBookingBanner, setRecentBookingBanner] = useState<AppointmentRecord | null>(null);

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      setLoading(true);
      setError(null);

      let resolvedLocal: {
        doctorProfile: DoctorProfile;
        tenant: Tenant;
        schedules: DoctorSchedule[];
      } | null = null;

      if (localPracticeBundle) {
        if (localPracticeBundle.doctorProfile.public_slug === slug) {
          resolvedLocal = {
            doctorProfile: localPracticeBundle.doctorProfile,
            tenant: localPracticeBundle.tenant,
            schedules: localPracticeBundle.schedules,
          };
        } else if (localPracticeBundle.teamDoctors) {
          const teamMatch = localPracticeBundle.teamDoctors.find(
            (td) => td.profile.public_slug === slug
          );
          if (teamMatch) {
            resolvedLocal = {
              doctorProfile: teamMatch.profile,
              tenant: localPracticeBundle.tenant,
              schedules: teamMatch.schedules,
            };
          }
        }
      }

      if (!resolvedLocal) {
        const cached = getCachedPublicClinicBySlug(slug);
        if (cached) {
          resolvedLocal = {
            doctorProfile: cached.doctorProfile,
            tenant: cached.tenant,
            schedules: cached.schedules,
          };
        }
      }

      if (!resolvedLocal) {
        const seeded = getSeededDoctorBySlug(slug);
        if (seeded) {
          resolvedLocal = {
            doctorProfile: seeded.doctorProfile,
            tenant: seeded.tenant,
            schedules: seeded.schedules,
          };
        }
      }

      if (resolvedLocal) {
        if (!active) return;
        setRecord(resolvedLocal);
        const firstActive = resolvedLocal.schedules.find((s) => s.is_active);
        setSelectedDay(firstActive?.day_of_week ?? null);
        setLoading(false);
        return;
      }

      if (!isSupabaseConfigured) {
        if (!active) return;
        setRecord(null);
        setLoading(false);
        return;
      }

      try {
        const result = await fetchPublicDoctorBySlug(slug);
        if (!active) return;
        setRecord(result);
        const firstActive = result?.schedules.find((s) => s.is_active);
        setSelectedDay(firstActive?.day_of_week ?? null);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load doctor profile.');
      } finally {
        if (active) setLoading(false);
      }
    }

    loadProfile();
    return () => {
      active = false;
    };
  }, [slug, localPracticeBundle]);

  // Load existing bookings for this tenant so already-booked slots are marked unavailable
  useEffect(() => {
    const tenantId = record?.tenant?.id;
    if (!tenantId) return;
    let active = true;
    loadTenantAppointments(tenantId)
      .then((list) => {
        if (active) setAppointments(list);
      })
      .catch(() => {
        // ignore
      });
    return () => {
      active = false;
    };
  }, [record?.tenant?.id]);

  // Merge strictly medically-approved (`status === 'published'`) articles from server, localStorage, and seeded guides
  useEffect(() => {
    const tenantId = record?.tenant?.id;
    if (!tenantId) return;
    let active = true;

    const localPublished = loadLocalArticles(tenantId).filter((a) => a.status === 'published');
    const seededPublished = getSeededArticlesForTenant(tenantId).filter(
      (a) => a.status === 'published'
    );

    const mergeUnique = (lists: DoctorArticle[][]) => {
      const seen = new Map<string, DoctorArticle>();
      for (const list of lists) {
        for (const item of list) {
          if (item && item.status === 'published' && !seen.has(item.id)) {
            seen.set(item.id, item);
          }
        }
      }
      return Array.from(seen.values());
    };

    setPublishedArticles(mergeUnique([localPublished, seededPublished]));

    getApiHeaders()
      .then((headers) =>
        fetch(`/api/articles/${encodeURIComponent(tenantId)}?published=true`, { headers })
      )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const remote = ((data.articles as DoctorArticle[]) ?? []).filter(
          (a) => a.status === 'published'
        );
        setPublishedArticles(mergeUnique([remote, localPublished, seededPublished]));
      })
      .catch(() => {
        // ignore
      });
    return () => {
      active = false;
    };
  }, [record?.tenant?.id]);

  const effectiveKnowledgeBase = useMemo<ClinicKnowledgeBaseExtras>(() => {
    if (!record) return knowledgeBase;
    const storedExtras = loadTenantExtrasFromStorage(record.tenant.id);
    if (record.tenant.knowledge_base) return record.tenant.knowledge_base;
    if (storedExtras?.knowledgeBase) return storedExtras.knowledgeBase;
    const seeded = getSeededDoctorBySlug(slug);
    if (seeded?.knowledgeBase) return seeded.knowledgeBase;
    return knowledgeBase;
  }, [record, slug, knowledgeBase]);

  const isReceptionistActive = record?.tenant.ai_receptionist_enabled !== false;

  const activeSchedules = useMemo(
    () => (record?.schedules ?? []).filter((s) => s.is_active),
    [record]
  );

  const selectedSchedule = useMemo(
    () => activeSchedules.find((s) => s.day_of_week === selectedDay) ?? activeSchedules[0] ?? null,
    [activeSchedules, selectedDay]
  );

  const selectedDateIso = useMemo(
    () => (selectedSchedule ? getUpcomingDateForDay(selectedSchedule.day_of_week) : getTodayIsoDate()),
    [selectedSchedule]
  );

  const slotsForSelectedDay = useMemo(() => {
    if (!selectedSchedule) return [];
    return computeDailySlots(
      selectedSchedule.start_time,
      selectedSchedule.end_time,
      selectedSchedule.slot_duration_minutes
    );
  }, [selectedSchedule]);

  const bookedSlotsForSelectedDate = useMemo(() => {
    return new Set(
      appointments
        .filter(
          (a) =>
            a.appointment_date === selectedDateIso &&
            a.status !== 'cancelled' &&
            !a.is_walk_in
        )
        .map((a) => a.slot_time)
    );
  }, [appointments, selectedDateIso]);

  const handleCopyUrl = async () => {
    const shareUrl = `${window.location.origin}/doctor/${slug}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setCopiedUrl(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isAuthenticatedOwner ? 'Back to Clinic Dashboard' : 'Cliniva Home'}</span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenDirectory && (
              <button
                type="button"
                onClick={onOpenDirectory}
                className="px-3.5 py-2 text-xs font-medium text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Patient Directory
              </button>
            )}
            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {copiedUrl ? (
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
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-10">
        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 animate-pulse space-y-5">
            <div className="h-7 w-56 bg-slate-200 rounded" />
            <div className="h-4 w-80 bg-slate-100 rounded" />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4">
              <div className="h-20 bg-slate-100 rounded-xl" />
              <div className="h-20 bg-slate-100 rounded-xl" />
              <div className="h-20 bg-slate-100 rounded-xl" />
            </div>
          </div>
        ) : error ? (
          <div className="bg-white rounded-2xl border border-red-200 p-8 text-center">
            <p className="font-display text-lg font-semibold text-slate-900">
              Unable to load doctor portfolio
            </p>
            <p className="mt-2 text-sm text-red-700">{error}</p>
          </div>
        ) : !record ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center max-w-lg mx-auto">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-4">
              <Stethoscope className="w-6 h-6" />
            </div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              Doctor profile not found
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              No published clinic profile matches{' '}
              <span className="font-mono text-xs text-slate-900">/doctor/{slug}</span>.
            </p>
            <button
              type="button"
              onClick={onNavigateHome}
              className="mt-6 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer"
            >
              Return to Cliniva
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left 7 Columns: Doctor Portfolio & Schedule */}
            <div className="lg:col-span-7 space-y-6">
              <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6">
                  <div>
                    <p className="text-xs font-medium text-teal-800">{record.tenant.clinic_name}</p>
                    <h1 className="mt-1.5 font-display text-3xl font-bold tracking-tight text-slate-900">
                      {record.doctorProfile.full_name}
                    </h1>
                    <p className="mt-2 text-base text-slate-600">
                      {record.doctorProfile.qualifications} · {record.doctorProfile.specialty}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1.5 font-mono text-teal-900 font-medium">
                        <ShieldCheck className="w-4 h-4 text-teal-700" />
                        Reg. {record.doctorProfile.medical_registration_number}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{record.doctorProfile.city}</span>
                    </div>
                  </div>

                  <div className="sm:text-right shrink-0 pt-4 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                    <p className="text-xs text-slate-500">In-Clinic Consultation</p>
                    <p className="mt-1 font-mono text-2xl font-medium text-slate-900 tabular-nums">
                      {formatFee(
                        record.doctorProfile.consultation_fee,
                        record.doctorProfile.currency
                      )}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {activeSchedules[0]?.slot_duration_minutes ?? 20}-minute slot
                    </p>
                  </div>
                </div>

                <div className="mt-6 pt-6 border-t border-slate-100 space-y-4">
                  {record.doctorProfile.short_bio && (
                    <p className="text-sm text-slate-700 leading-relaxed">
                      {record.doctorProfile.short_bio}
                    </p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm text-slate-600">
                    <div className="flex items-start gap-2.5">
                      <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      <span>{record.doctorProfile.clinic_address}</span>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      <span>
                        Available {activeSchedules.length}{' '}
                        {activeSchedules.length === 1 ? 'day' : 'days'} per week
                      </span>
                    </div>
                  </div>
                  {record.tenant.google_review_url &&
                    /^https?:\/\//i.test(record.tenant.google_review_url) && (
                      <div className="pt-2">
                        <a
                          href={record.tenant.google_review_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-medium text-teal-800 hover:underline"
                        >
                          Leave a verified Google review for {record.tenant.clinic_name} →
                        </a>
                      </div>
                    )}
                </div>
              </section>

              {/* Weekly Schedule & Interactive 30-Second Slot Booking */}
              <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-teal-700" />
                    <h2 className="font-display text-lg font-semibold text-slate-900">
                      Book an Appointment Slot
                    </h2>
                  </div>
                  <p className="text-xs text-slate-500">Tap any open time to reserve in 30 seconds</p>
                </div>

                {recentBookingBanner && (
                  <div className="mt-4 px-4 py-3 rounded-xl bg-teal-50 border border-teal-200 flex flex-wrap items-center justify-between gap-2 text-xs text-teal-950">
                    <span>
                      Confirmed for <strong>{recentBookingBanner.patient_full_name}</strong> — Token{' '}
                      <strong className="font-mono">
                        {formatTokenNumber(recentBookingBanner.token_number)}
                      </strong>{' '}
                      ({recentBookingBanner.confirmation_code}) on{' '}
                      {formatShortDate(recentBookingBanner.appointment_date)} at{' '}
                      {formatTime12Hour(recentBookingBanner.slot_time)}.
                    </span>
                    <button
                      type="button"
                      onClick={() => setRecentBookingBanner(null)}
                      className="text-teal-800 hover:underline font-medium cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {activeSchedules.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-500">
                    No weekly consultation timings have been published yet.
                  </p>
                ) : (
                  <div className="mt-5 space-y-6">
                    <div className="flex flex-wrap gap-2">
                      {DAYS_OF_WEEK.map((day) => {
                        const hasDay = activeSchedules.some((s) => s.day_of_week === day);
                        const isSelected = selectedSchedule?.day_of_week === day;
                        const upcomingDate = getUpcomingDateForDay(day);
                        const isToday = upcomingDate === getTodayIsoDate();
                        return (
                          <button
                            key={day}
                            type="button"
                            disabled={!hasDay}
                            onClick={() => setSelectedDay(day)}
                            className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                              isSelected
                                ? 'bg-teal-700 text-white border-teal-700 cursor-pointer'
                                : hasDay
                                  ? 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 cursor-pointer'
                                  : 'bg-slate-50 text-slate-300 border-slate-100 cursor-not-allowed'
                            }`}
                          >
                            <span>{day.slice(0, 3)}</span>
                            {hasDay && (
                              <span
                                className={`ml-1.5 font-mono text-[10px] ${
                                  isSelected ? 'text-teal-100' : 'text-slate-400'
                                }`}
                              >
                                {isToday ? 'Today' : formatShortDate(upcomingDate)}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {selectedSchedule && (
                      <div>
                        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
                          <p className="text-sm font-semibold text-slate-900">
                            {selectedSchedule.day_of_week}, {formatShortDate(selectedDateIso)} ·{' '}
                            <span className="font-mono text-xs font-normal text-slate-600 tabular-nums">
                              {formatTime12Hour(selectedSchedule.start_time)} –{' '}
                              {formatTime12Hour(selectedSchedule.end_time)}
                            </span>
                          </p>
                          <p className="font-mono text-xs text-slate-500 tabular-nums">
                            {slotsForSelectedDay.length - bookedSlotsForSelectedDate.size} of{' '}
                            {slotsForSelectedDay.length} open ({selectedSchedule.slot_duration_minutes} min)
                          </p>
                        </div>

                        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
                          {slotsForSelectedDay.map((slot) => {
                            const isBooked = bookedSlotsForSelectedDate.has(slot);
                            return (
                              <button
                                key={slot}
                                type="button"
                                disabled={isBooked}
                                onClick={() => setBookingSlot(slot)}
                                className={`py-2.5 px-2.5 text-center font-mono text-xs tabular-nums rounded-lg border transition-colors ${
                                  isBooked
                                    ? 'bg-slate-100 text-slate-400 border-slate-200 line-through cursor-not-allowed'
                                    : 'bg-white text-slate-800 border-slate-200 hover:border-teal-600 hover:bg-teal-50 hover:text-teal-900 cursor-pointer'
                                }`}
                                title={
                                  isBooked
                                    ? 'This slot is already booked'
                                    : `Book ${formatTime12Hour(slot)} on ${formatShortDate(selectedDateIso)}`
                                }
                              >
                                {formatTime12Hour(slot)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Published Patient Education Articles */}
              {publishedArticles.length > 0 && (
                <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-5">
                  <div className="flex items-center gap-2 pb-4 border-b border-slate-100">
                    <BookOpen className="w-4 h-4 text-teal-700" />
                    <h2 className="font-display text-lg font-semibold text-slate-900">
                      Patient Education Guides
                    </h2>
                  </div>

                  <div className="divide-y divide-slate-200">
                    {publishedArticles.map((art) => {
                      const isExpanded = openArticleId === art.id;
                      return (
                        <div key={art.id} className="py-5 first:pt-1 last:pb-1">
                          <div className="flex items-start justify-between gap-4">
                            <div>
                              <h3 className="font-display text-base font-semibold text-slate-900">
                                {art.title}
                              </h3>
                              <p className="mt-1 text-xs text-slate-500">
                                {art.doctor_name} · {art.city} ·{' '}
                                <span className="font-mono tabular-nums">
                                  {art.reading_time_minutes} min read
                                </span>
                              </p>
                              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                                {art.meta_description}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setOpenArticleId(isExpanded ? null : art.id)}
                              className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {isExpanded ? 'Close Guide' : 'Read Guide'}
                            </button>
                          </div>

                          {isExpanded && (
                            <div className="mt-5 pt-5 border-t border-slate-100 space-y-5 text-sm text-slate-700 leading-relaxed">
                              <p>{art.intro}</p>
                              {art.sections.map((sec, idx) => (
                                <div key={idx} className="space-y-2">
                                  <h4 className="font-display text-base font-semibold text-slate-900">
                                    {sec.heading}
                                  </h4>
                                  {sec.paragraphs.map((p, pIdx) => (
                                    <p key={pIdx}>{p}</p>
                                  ))}
                                  {sec.bullets && sec.bullets.length > 0 && (
                                    <ul className="list-disc pl-5 space-y-1">
                                      {sec.bullets.map((b, bIdx) => (
                                        <li key={bIdx}>{b}</li>
                                      ))}
                                    </ul>
                                  )}
                                </div>
                              ))}

                              <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                                <h4 className="font-display text-sm font-semibold text-amber-950">
                                  {art.when_to_see_doctor.heading || 'When to See a Doctor'}
                                </h4>
                                <p className="text-xs text-amber-950/90">
                                  {art.when_to_see_doctor.summary}
                                </p>
                                {art.when_to_see_doctor.red_flags.length > 0 && (
                                  <ul className="list-disc pl-5 space-y-1 text-xs text-amber-950/90">
                                    {art.when_to_see_doctor.red_flags.map((rf, i) => (
                                      <li key={i}>{rf}</li>
                                    ))}
                                  </ul>
                                )}
                              </div>

                              <div className="space-y-2.5">
                                <h4 className="font-display text-sm font-semibold text-slate-900">
                                  Frequently Asked Questions ({art.city})
                                </h4>
                                {art.faqs.map((f, i) => (
                                  <div key={i} className="space-y-1">
                                    <p className="font-semibold text-slate-900 text-xs">
                                      {f.question}
                                    </p>
                                    <p className="text-xs text-slate-600">{f.answer}</p>
                                  </div>
                                ))}
                              </div>

                              <p className="pt-3 border-t border-slate-100 text-xs text-slate-500">
                                <span className="font-semibold text-slate-700">
                                  Medical Disclaimer:
                                </span>{' '}
                                {art.disclaimer}
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>

            {/* Right 5 Columns: Live Virtual Front-Desk Receptionist */}
            <aside className="lg:col-span-5 lg:sticky lg:top-6">
              {isReceptionistActive ? (
                <FrontDeskReceptionist
                  tenant={record.tenant}
                  doctorProfile={record.doctorProfile}
                  schedules={record.schedules}
                  knowledgeBase={effectiveKnowledgeBase}
                  mode="visitor"
                  onStateSynced={({ appointments: synced }) => {
                    if (synced && synced.length > 0) {
                      setAppointments(synced);
                    }
                  }}
                />
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
                  <p className="font-display text-base font-semibold text-slate-900">
                    Online Slot Booking Open
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    The automated front-desk chat is currently paused by {record.tenant.clinic_name}.
                    Select any available consultation slot on the left to reserve your visit and
                    receive an instant token number.
                  </p>
                </div>
              )}
            </aside>
          </div>
        )}
      </main>

      {record && selectedSchedule && bookingSlot && (
        <SlotBookingModal
          key={`${selectedDateIso}-${bookingSlot}`}
          isOpen={Boolean(bookingSlot)}
          tenant={record.tenant}
          doctorProfile={record.doctorProfile}
          appointmentDate={selectedDateIso}
          dayOfWeek={selectedSchedule.day_of_week}
          slotTime={bookingSlot}
          slotDurationMinutes={selectedSchedule.slot_duration_minutes}
          onClose={() => setBookingSlot(null)}
          onBooked={(created, allAppointments) => {
            setAppointments(allAppointments);
            setRecentBookingBanner(created);
          }}
        />
      )}
    </div>
  );
}
