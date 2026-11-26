import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Clock, Monitor, RefreshCw, Users } from 'lucide-react';
import { formatTime12Hour } from '../data/plans';
import {
  formatTokenNumber,
  getCachedPublicClinicBySlug,
  getPatientInitials,
  getTodayIsoDate,
  loadTenantAppointments,
} from '../lib/clinicStore';
import { fetchPublicDoctorBySlug, getApiHeaders, isSupabaseConfigured } from '../lib/supabase';
import type { AppointmentStatus, PracticeBundle } from '../types/database';

interface LiveQueueScreenProps {
  slug: string;
  localPracticeBundle: PracticeBundle | null;
  isAuthenticatedOwner: boolean;
  onNavigateBack: () => void;
}

interface LiveQueueSnapshot {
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
}

export function LiveQueueScreen({
  slug,
  localPracticeBundle,
  isAuthenticatedOwner,
  onNavigateBack,
}: LiveQueueScreenProps) {
  const [snapshot, setSnapshot] = useState<LiveQueueSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [clockLabel, setClockLabel] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );
  const [lastSyncedLabel, setLastSyncedLabel] = useState<string>('');

  const buildSnapshotFromBundle = useCallback(
    async (bundle: {
      tenant: { id: string; clinic_name: string; city: string };
      doctorProfile: { full_name: string; qualifications: string; specialty: string };
    }): Promise<LiveQueueSnapshot> => {
      const todayIso = getTodayIsoDate();
      const all = await loadTenantAppointments(bundle.tenant.id);
      const todays = all
        .filter((a) => a.appointment_date === todayIso && a.status !== 'cancelled')
        .sort((a, b) => (a.token_number || 0) - (b.token_number || 0));

      const checkedIn = todays.filter((a) => a.status === 'checked_in');
      const waitingConfirmed = todays.filter(
        (a) => a.status === 'confirmed' || a.status === 'rescheduled'
      );
      const completedCount = todays.filter((a) => a.status === 'completed').length;

      const current = checkedIn[0] ?? null;
      const upcomingPool = [...checkedIn.slice(1), ...waitingConfirmed];

      return {
        clinicName: bundle.tenant.clinic_name,
        city: bundle.tenant.city,
        doctorName: bundle.doctorProfile.full_name,
        qualifications: bundle.doctorProfile.qualifications,
        specialty: bundle.doctorProfile.specialty,
        date: todayIso,
        nowServing: current
          ? {
              token_number: current.token_number || 1,
              initials: getPatientInitials(current.patient_full_name),
              slot_time: current.slot_time,
              visit_type: current.visit_type,
              is_walk_in: Boolean(current.is_walk_in),
            }
          : null,
        nextTokens: upcomingPool.slice(0, 3).map((item) => ({
          token_number: item.token_number || 1,
          initials: getPatientInitials(item.patient_full_name),
          slot_time: item.slot_time,
          visit_type: item.visit_type,
          status: item.status,
          is_walk_in: Boolean(item.is_walk_in),
        })),
        completedCount,
        waitingCount: upcomingPool.length,
      };
    },
    []
  );

  const refreshQueue = useCallback(async () => {
    const todayIso = getTodayIsoDate();

    // 1. Check active in-memory/persisted local bundle first for instant updates
    const matchedLocal =
      (localPracticeBundle && localPracticeBundle.doctorProfile.public_slug === slug
        ? localPracticeBundle
        : null) ?? getCachedPublicClinicBySlug(slug);

    if (matchedLocal) {
      const localSnap = await buildSnapshotFromBundle(matchedLocal);
      setSnapshot(localSnap);
      setNotFound(false);
      setLoading(false);
      setLastSyncedLabel(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
      return;
    }

    // 2. Try server live-queue endpoint
    try {
      const res = await fetch(
        `/api/live-queue/${encodeURIComponent(slug)}?date=${encodeURIComponent(todayIso)}`,
        { headers: await getApiHeaders() }
      );
      if (res.ok) {
        const data = (await res.json()) as LiveQueueSnapshot;
        setSnapshot(data);
        setNotFound(false);
        setLoading(false);
        setLastSyncedLabel(
          new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        );
        return;
      }
    } catch {
      // fall through to Supabase public read
    }

    // 3. Fall back to direct Supabase public read by slug
    if (isSupabaseConfigured) {
      try {
        const remote = await fetchPublicDoctorBySlug(slug);
        if (remote) {
          const remoteSnap = await buildSnapshotFromBundle(remote);
          setSnapshot(remoteSnap);
          setNotFound(false);
          setLoading(false);
          setLastSyncedLabel(
            new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })
          );
          return;
        }
      } catch {
        // ignore
      }
    }

    setNotFound(true);
    setLoading(false);
  }, [slug, localPracticeBundle, buildSnapshotFromBundle]);

  // Initial load + 5-second live polling + cross-tab localStorage sync
  useEffect(() => {
    void refreshQueue();
    const pollId = window.setInterval(() => {
      void refreshQueue();
    }, 5000);

    const onStorage = () => {
      void refreshQueue();
    };
    window.addEventListener('storage', onStorage);

    return () => {
      window.clearInterval(pollId);
      window.removeEventListener('storage', onStorage);
    };
  }, [refreshQueue]);

  // Live waiting-room wall clock
  useEffect(() => {
    const tick = window.setInterval(() => {
      setClockLabel(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    }, 1000);
    return () => window.clearInterval(tick);
  }, []);

  const todayFormatted = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-8">
        <Monitor className="w-8 h-8 text-teal-400" />
        <p className="mt-4 font-display text-lg text-slate-200">
          Connecting to waiting-room token display…
        </p>
      </div>
    );
  }

  if (notFound || !snapshot) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-8 text-center">
        <Monitor className="w-10 h-10 text-slate-500 mb-4" />
        <h1 className="font-display text-2xl font-bold">Live Queue Display Not Found</h1>
        <p className="mt-2 text-sm text-slate-400 max-w-md">
          No active clinic waiting room was found for{' '}
          <span className="font-mono text-teal-300">/live-queue/{slug}</span>.
        </p>
        <button
          type="button"
          onClick={onNavigateBack}
          className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-950 bg-teal-400 hover:bg-teal-300 rounded-lg cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Return to Cliniva</span>
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#070D14] text-white flex flex-col selection:bg-teal-500 selection:text-slate-950">
      {/* High-Contrast Top Banner */}
      <header className="border-b border-slate-800/90 bg-slate-950/90 px-6 lg:px-12 py-5 flex flex-wrap items-center justify-between gap-6">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono font-semibold uppercase tracking-wider text-teal-300 bg-teal-950/90 border border-teal-700/70 rounded-md">
              Live Waiting Room
            </span>
            <span className="text-xs text-slate-400 font-mono">{todayFormatted}</span>
          </div>
          <h1 className="mt-2 font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-white truncate">
            {snapshot.clinicName}
          </h1>
          <p className="mt-1 text-sm sm:text-base text-slate-300">
            {snapshot.doctorName}
            {snapshot.qualifications ? ` · ${snapshot.qualifications}` : ''}
            {snapshot.specialty ? ` · ${snapshot.specialty}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-5 shrink-0">
          <div className="text-right">
            <div className="flex items-center justify-end gap-2 font-mono text-2xl sm:text-3xl font-bold text-white tabular-nums">
              <Clock className="w-5 h-5 text-teal-400" />
              <span>{clockLabel}</span>
            </div>
            <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
              {snapshot.waitingCount} waiting · {snapshot.completedCount} seen today
            </p>
          </div>
        </div>
      </header>

      {/* Main Split TV Board */}
      <main className="flex-1 px-6 lg:px-12 py-8 lg:py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch max-w-[1600px] w-full mx-auto">
        {/* Left 7 Columns: Giant "NOW SERVING" Display */}
        <section
          aria-label="Now serving token"
          className="lg:col-span-7 rounded-3xl bg-gradient-to-b from-teal-950/90 to-slate-900 border-2 border-teal-500/60 p-8 sm:p-12 flex flex-col justify-between shadow-2xl"
        >
          <div className="flex items-center justify-between gap-4">
            <p className="font-display text-lg sm:text-2xl font-bold uppercase tracking-[0.18em] text-teal-300">
              Now Serving
            </p>
            <span className="font-mono text-xs sm:text-sm text-teal-200/80 uppercase tracking-wider">
              Consultation Room
            </span>
          </div>

          <div className="my-10 sm:my-14 text-center">
            {snapshot.nowServing ? (
              <>
                <p
                  data-testid="now-serving-token"
                  className="font-mono font-bold tracking-tight text-white tabular-nums leading-none"
                  style={{ fontSize: 'clamp(5.5rem, 15vw, 12.5rem)' }}
                >
                  {formatTokenNumber(snapshot.nowServing.token_number)}
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3 text-base sm:text-xl text-teal-100">
                  <span className="font-semibold text-white">
                    Patient {snapshot.nowServing.initials}
                  </span>
                  <span className="text-teal-500" aria-hidden="true">
                    ·
                  </span>
                  <span>{snapshot.nowServing.visit_type}</span>
                  <span className="text-teal-500" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono tabular-nums">
                    {snapshot.nowServing.is_walk_in
                      ? 'Walk-In'
                      : formatTime12Hour(snapshot.nowServing.slot_time)}
                  </span>
                </div>
              </>
            ) : (
              <div className="py-8 space-y-3">
                <p
                  data-testid="now-serving-token"
                  className="font-mono font-bold text-slate-500 tabular-nums leading-none"
                  style={{ fontSize: 'clamp(4.5rem, 12vw, 9rem)' }}
                >
                  — —
                </p>
                <p className="text-lg sm:text-xl text-slate-300">
                  Waiting for the next patient to be checked in
                </p>
              </div>
            )}
          </div>

          <div className="pt-6 border-t border-teal-800/60 flex flex-wrap items-center justify-between gap-4 text-xs sm:text-sm text-teal-200/80">
            <span>Please proceed to the consultation room when your token is called.</span>
            <span className="font-mono text-teal-300">/doctor/{slug}</span>
          </div>
        </section>

        {/* Right 5 Columns: Next 3 Waiting Tokens */}
        <section
          aria-label="Up next tokens"
          className="lg:col-span-5 rounded-3xl bg-slate-900/90 border border-slate-800 p-7 sm:p-9 flex flex-col"
        >
          <div className="flex items-center justify-between gap-3 pb-5 border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              <Users className="w-5 h-5 text-amber-400" />
              <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white">
                Up Next
              </h2>
            </div>
            <span className="font-mono text-xs uppercase tracking-wider text-slate-400">
              Next 3 Tokens
            </span>
          </div>

          <div className="flex-1 mt-6 flex flex-col justify-between gap-4">
            {snapshot.nextTokens.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4 rounded-2xl border border-dashed border-slate-800">
                <p className="font-display text-lg font-semibold text-slate-300">
                  No waiting tokens in queue
                </p>
                <p className="mt-2 text-sm text-slate-500 max-w-xs">
                  New bookings from <span className="font-mono text-slate-400">/doctor/{slug}</span>{' '}
                  or desk walk-ins appear here automatically.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {snapshot.nextTokens.map((item, idx) => (
                  <div
                    key={`${item.token_number}-${idx}`}
                    className={`rounded-2xl border px-6 py-5 flex items-center justify-between gap-4 ${
                      idx === 0
                        ? 'bg-slate-800/90 border-amber-400/50'
                        : 'bg-slate-950/70 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-5 min-w-0">
                      <span
                        className={`font-mono text-4xl sm:text-5xl font-bold tabular-nums shrink-0 ${
                          idx === 0 ? 'text-amber-300' : 'text-white'
                        }`}
                      >
                        {formatTokenNumber(item.token_number)}
                      </span>
                      <div className="min-w-0">
                        <p className="text-base sm:text-lg font-semibold text-white truncate">
                          Patient {item.initials}
                        </p>
                        <p className="text-xs sm:text-sm text-slate-400 truncate">
                          {item.visit_type} ·{' '}
                          <span className="font-mono tabular-nums">
                            {item.is_walk_in ? 'Walk-In' : formatTime12Hour(item.slot_time)}
                          </span>
                        </p>
                      </div>
                    </div>

                    <span
                      className={`px-3 py-1 text-xs font-mono font-semibold rounded-md shrink-0 ${
                        idx === 0
                          ? 'bg-amber-400/15 text-amber-300 border border-amber-400/30'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {idx === 0 ? 'NEXT' : `WAIT #${idx + 1}`}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-4 border-t border-slate-800 flex items-center justify-between gap-3 text-xs text-slate-500">
              <span className="font-mono tabular-nums">
                Auto-syncs every 5s{lastSyncedLabel ? ` · Updated ${lastSyncedLabel}` : ''}
              </span>
              <button
                type="button"
                onClick={() => void refreshQueue()}
                className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh</span>
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Bottom Utility Strip */}
      <footer className="border-t border-slate-800/80 px-6 lg:px-12 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400">
        <span>
          {snapshot.clinicName} · {snapshot.city} · Powered by Cliniva
        </span>
        <button
          type="button"
          onClick={onNavigateBack}
          className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{isAuthenticatedOwner ? 'Back to Clinic Dashboard' : 'View Doctor Profile'}</span>
        </button>
      </footer>
    </div>
  );
}
