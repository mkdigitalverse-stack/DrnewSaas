import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  ExternalLink,
  Loader2,
  Lock,
  Mail,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  DAYS_OF_WEEK,
  DEFAULT_WEEKLY_TIMINGS,
  MEDICAL_SPECIALTIES,
  SLOT_DURATION_OPTIONS,
  computeDailySlots,
  formatFee,
  generateDoctorSlug,
  getPlanById,
} from '../data/plans';
import { isValidEmailAddress } from '../lib/clinicStore';
import type {
  CurrencyCode,
  DayTimingInput,
  PlanTier,
  StaffMember,
  TeamDoctorFormInput,
  TeamDoctorRecord,
  Tenant,
} from '../types/database';

interface TeamDoctorsSectionProps {
  tenant: Tenant;
  planTier: PlanTier;
  teamDoctors: TeamDoctorRecord[];
  staffMembers: StaffMember[];
  onAddTeamDoctor: (input: TeamDoctorFormInput) => Promise<void>;
  onUpdateTeamDoctor: (doctorProfileId: string, input: TeamDoctorFormInput) => Promise<void>;
  onUpdateStaffMembers: (nextStaff: StaffMember[]) => Promise<void>;
  onOpenPublicProfile: (slug: string) => void;
  onUpgradePlan: (tier: PlanTier) => Promise<void>;
}

export function TeamDoctorsSection({
  tenant,
  planTier,
  teamDoctors,
  staffMembers,
  onAddTeamDoctor,
  onUpdateTeamDoctor,
  onUpdateStaffMembers,
  onOpenPublicProfile,
  onUpgradePlan,
}: TeamDoctorsSectionProps) {
  const activePlan = getPlanById(planTier);
  const canAddDoctor = teamDoctors.length < activePlan.maxDoctors;
  const canAddStaff = staffMembers.length < activePlan.maxStaff;

  // Doctor Modal State (Add / Edit)
  const [doctorModalOpen, setDoctorModalOpen] = useState(false);
  const [editingDoctorId, setEditingDoctorId] = useState<string | null>(null);
  const [docName, setDocName] = useState('');
  const [docQualifications, setDocQualifications] = useState('MBBS, MD');
  const [docSpecialty, setDocSpecialty] = useState<string>(MEDICAL_SPECIALTIES[0]);
  const [docRegNumber, setDocRegNumber] = useState('');
  const [docFee, setDocFee] = useState('700');
  const [docCurrency, setDocCurrency] = useState<CurrencyCode>(
    tenant.country === 'International' ? 'USD' : 'INR'
  );
  const [docBio, setDocBio] = useState('');
  const [docIncludeDirectory, setDocIncludeDirectory] = useState(true);
  const [docSlotDuration, setDocSlotDuration] = useState<number>(15);
  const [docTimings, setDocTimings] = useState<DayTimingInput[]>(DEFAULT_WEEKLY_TIMINGS);
  const [savingDoctor, setSavingDoctor] = useState(false);
  const [doctorError, setDoctorError] = useState<string | null>(null);

  // Staff Member Form State
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffRole, setStaffRole] = useState<'receptionist' | 'clinic_manager'>('receptionist');
  const [savingStaff, setSavingStaff] = useState(false);
  const [staffNotice, setStaffNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const openNewDoctorModal = () => {
    setEditingDoctorId(null);
    setDocName('');
    setDocQualifications('MBBS, MD');
    setDocSpecialty(MEDICAL_SPECIALTIES[0]);
    setDocRegNumber('');
    setDocFee(tenant.country === 'International' ? '120' : '700');
    setDocCurrency(tenant.country === 'International' ? 'USD' : 'INR');
    setDocBio('');
    setDocIncludeDirectory(true);
    setDocSlotDuration(15);
    setDocTimings(DEFAULT_WEEKLY_TIMINGS.map((d) => ({ ...d })));
    setDoctorError(null);
    setDoctorModalOpen(true);
  };

  const openEditDoctorModal = (record: TeamDoctorRecord) => {
    setEditingDoctorId(record.profile.id);
    setDocName(record.profile.full_name);
    setDocQualifications(record.profile.qualifications);
    setDocSpecialty(record.profile.specialty);
    setDocRegNumber(record.profile.medical_registration_number);
    setDocFee(String(record.profile.consultation_fee));
    setDocCurrency(record.profile.currency);
    setDocBio(record.profile.short_bio ?? '');
    setDocIncludeDirectory(record.profile.include_in_directory ?? true);
    setDocSlotDuration(record.schedules[0]?.slot_duration_minutes ?? 15);
    setDocTimings(
      DAYS_OF_WEEK.map((day) => {
        const match = record.schedules.find((s) => s.day_of_week === day);
        return {
          day_of_week: day,
          is_active: Boolean(match?.is_active),
          start_time: match?.start_time ?? '09:30',
          end_time: match?.end_time ?? '17:30',
        };
      })
    );
    setDoctorError(null);
    setDoctorModalOpen(true);
  };

  const handleSaveDoctor = async (e: FormEvent) => {
    e.preventDefault();
    setDoctorError(null);
    const feeNum = Number(docFee);
    if (!docName.trim() || !docQualifications.trim() || !docRegNumber.trim()) {
      setDoctorError('Enter full name, qualifications, and medical registration number.');
      return;
    }
    if (Number.isNaN(feeNum) || feeNum < 0) {
      setDoctorError('Enter a valid non-negative consultation fee.');
      return;
    }
    const activeDays = docTimings.filter((d) => d.is_active);
    if (activeDays.length === 0) {
      setDoctorError('Enable at least one working consultation day.');
      return;
    }
    for (const day of activeDays) {
      if (computeDailySlots(day.start_time, day.end_time, docSlotDuration).length === 0) {
        setDoctorError(
          `${day.day_of_week} end time must be at least ${docSlotDuration} minutes after start time.`
        );
        return;
      }
    }

    const payload: TeamDoctorFormInput = {
      fullName: docName.trim(),
      qualifications: docQualifications.trim(),
      specialty: docSpecialty.trim(),
      medicalRegistrationNumber: docRegNumber.trim(),
      consultationFee: feeNum,
      currency: docCurrency,
      shortBio: docBio.trim(),
      includeInDirectory: docIncludeDirectory,
      slotDurationMinutes: docSlotDuration,
      weeklyTimings: docTimings,
    };

    setSavingDoctor(true);
    try {
      if (editingDoctorId) {
        await onUpdateTeamDoctor(editingDoctorId, payload);
      } else {
        await onAddTeamDoctor(payload);
      }
      setDoctorModalOpen(false);
    } catch (err) {
      setDoctorError(err instanceof Error ? err.message : 'Unable to save doctor profile.');
    } finally {
      setSavingDoctor(false);
    }
  };

  const handleAddStaff = async (e: FormEvent) => {
    e.preventDefault();
    setStaffNotice(null);
    if (!canAddStaff) {
      setStaffNotice({
        type: 'error',
        text: `Your ${activePlan.name} plan allows up to ${activePlan.maxStaff} receptionist/staff seat(s). Upgrade to add more.`,
      });
      return;
    }
    if (!staffName.trim()) {
      setStaffNotice({ type: 'error', text: 'Enter the staff member name.' });
      return;
    }
    if (!isValidEmailAddress(staffEmail)) {
      setStaffNotice({ type: 'error', text: 'Enter a valid receptionist email address.' });
      return;
    }
    const cleanEmail = staffEmail.trim().toLowerCase();
    if (staffMembers.some((s) => s.email.toLowerCase() === cleanEmail)) {
      setStaffNotice({ type: 'error', text: 'This email is already added to your clinic team.' });
      return;
    }

    setSavingStaff(true);
    try {
      const nextStaff: StaffMember[] = [
        ...staffMembers,
        {
          id: `staff-${Date.now()}`,
          name: staffName.trim(),
          email: cleanEmail,
          role: staffRole,
          added_at: new Date().toISOString(),
        },
      ];
      await onUpdateStaffMembers(nextStaff);
      setStaffName('');
      setStaffEmail('');
      setStaffRole('receptionist');
      setStaffNotice({ type: 'success', text: `Added ${cleanEmail} to clinic front-desk team.` });
    } catch (err) {
      setStaffNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not save staff member.',
      });
    } finally {
      setSavingStaff(false);
    }
  };

  const handleRemoveStaff = async (id: string) => {
    const nextStaff = staffMembers.filter((s) => s.id !== id);
    await onUpdateStaffMembers(nextStaff);
  };

  const nextDoctorUpgradeTier: PlanTier =
    planTier === 'starter' || planTier === 'growth' ? 'pro' : 'elite';

  return (
    <div className="space-y-8">
      {/* Seat Allocation Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div className="bg-white rounded-xl border border-slate-200 p-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs text-slate-500">Doctor Seats ({activePlan.name} Plan)</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {teamDoctors.length} / {activePlan.maxDoctors}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Pro supports up to 3 doctors · Elite supports up to 10 doctors
            </p>
          </div>
          {!canAddDoctor && planTier !== 'elite' && (
            <button
              type="button"
              onClick={() => void onUpgradePlan(nextDoctorUpgradeTier)}
              className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              Upgrade to {getPlanById(nextDoctorUpgradeTier).name}
            </button>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs text-slate-500">Receptionist &amp; Staff Seats</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {staffMembers.length} / {activePlan.maxStaff}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Growth: 1 · Pro: 2 · Elite: 5 front-desk staff seats
            </p>
          </div>
          {activePlan.maxStaff === 0 && (
            <button
              type="button"
              onClick={() => void onUpgradePlan('growth')}
              className="px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              Unlock on Growth
            </button>
          )}
        </div>
      </div>

      {/* Multi-Doctor Roster */}
      <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Clinic Doctors &amp; Individual Booking Profiles
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Each doctor receives their own verified <code className="font-mono">/doctor/[slug]</code>{' '}
              portfolio, fee, and weekly slot schedule.
            </p>
          </div>

          {canAddDoctor ? (
            <button
              type="button"
              onClick={openNewDoctorModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Doctor</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>
                Seat limit reached ({teamDoctors.length}/{activePlan.maxDoctors})
              </span>
              {planTier !== 'elite' && (
                <button
                  type="button"
                  onClick={() => void onUpgradePlan(nextDoctorUpgradeTier)}
                  className="font-semibold underline cursor-pointer ml-1"
                >
                  Upgrade to {getPlanById(nextDoctorUpgradeTier).name}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="divide-y divide-slate-200">
          {teamDoctors.map((record, idx) => {
            const activeDays = record.schedules.filter((s) => s.is_active);
            return (
              <div
                key={record.profile.id}
                className="px-6 py-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-base font-bold text-slate-900">
                      {record.profile.full_name}
                    </h3>
                    {idx === 0 && (
                      <span className="text-xs font-medium text-teal-800">Primary Clinician</span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">
                    {record.profile.qualifications} · {record.profile.specialty} ·{' '}
                    <span className="font-mono text-slate-800 tabular-nums">
                      {formatFee(record.profile.consultation_fee, record.profile.currency)}
                    </span>
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 font-mono text-teal-900">
                      <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
                      Reg. {record.profile.medical_registration_number}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{activeDays.length} active days/wk</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-700">
                      /doctor/{record.profile.public_slug}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenPublicProfile(record.profile.public_slug)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>View Profile</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditDoctorModal(record)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Receptionist & Front-Desk Staff Seats */}
      <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Receptionist &amp; Front-Desk Staff Accounts
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Authorized front-desk emails for queue check-ins, walk-ins, and payment receipts.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-600 tabular-nums">
            {staffMembers.length} of {activePlan.maxStaff} seats used
          </span>
        </div>

        {activePlan.maxStaff === 0 ? (
          <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-600 space-y-1">
                <p className="font-semibold text-slate-900">
                  Receptionist staff seats unlock on Growth, Pro &amp; Elite
                </p>
                <p>
                  Starter is designed for solo self-managed doctors. Upgrade to add 1 receptionist
                  (Growth), 2 staff (Pro), or 5 staff accounts (Elite).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void onUpgradePlan('growth')}
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              Switch to Growth
            </button>
          </div>
        ) : (
          <>
            <form
              onSubmit={handleAddStaff}
              className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
            >
              <div className="md:col-span-3">
                <label
                  htmlFor="staff-name"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Staff Name
                </label>
                <input
                  id="staff-name"
                  type="text"
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="e.g., Kavya Menon"
                  disabled={!canAddStaff}
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg disabled:bg-slate-50 focus:outline-none focus:border-teal-700"
                />
              </div>

              <div className="md:col-span-4">
                <label
                  htmlFor="staff-email"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Staff Email Address
                </label>
                <input
                  id="staff-email"
                  type="email"
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="reception@yourclinic.in"
                  disabled={!canAddStaff}
                  className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg disabled:bg-slate-50 focus:outline-none focus:border-teal-700"
                />
              </div>

              <div className="md:col-span-3">
                <label
                  htmlFor="staff-role"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Role
                </label>
                <select
                  id="staff-role"
                  value={staffRole}
                  onChange={(e) =>
                    setStaffRole(e.target.value as 'receptionist' | 'clinic_manager')
                  }
                  disabled={!canAddStaff}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-50 focus:outline-none focus:border-teal-700"
                >
                  <option value="receptionist">Front-Desk Receptionist</option>
                  <option value="clinic_manager">Clinic Coordinator</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <button
                  type="submit"
                  disabled={!canAddStaff || savingStaff}
                  className="w-full h-10 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  {savingStaff ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <UserPlus className="w-3.5 h-3.5" />
                  )}
                  <span>Add Staff</span>
                </button>
              </div>
            </form>

            {staffNotice && (
              <div
                role="status"
                className={`flex items-center gap-2 p-3 rounded-lg text-xs border ${
                  staffNotice.type === 'success'
                    ? 'bg-teal-50 border-teal-200 text-teal-900'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {staffNotice.type === 'success' ? (
                  <Check className="w-4 h-4 text-teal-700 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                )}
                <span>{staffNotice.text}</span>
              </div>
            )}

            {staffMembers.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                <Users className="w-5 h-5 text-slate-400 mx-auto mb-1.5" />
                No front-desk staff emails added yet. Add up to {activePlan.maxStaff} team member
                {activePlan.maxStaff === 1 ? '' : 's'} above.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {staffMembers.map((member) => (
                  <div
                    key={member.id}
                    className="px-4 py-3 flex items-center justify-between gap-4 bg-white"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{member.name}</p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                        <span className="inline-flex items-center gap-1 font-mono text-slate-700">
                          <Mail className="w-3 h-3 text-slate-400" />
                          {member.email}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {member.role === 'clinic_manager'
                            ? 'Clinic Coordinator'
                            : 'Front-Desk Receptionist'}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRemoveStaff(member.id)}
                      aria-label={`Remove ${member.name}`}
                      className="p-1.5 text-slate-400 hover:text-red-700 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </section>

      {/* Add / Edit Team Doctor Modal */}
      {doctorModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="team-doctor-modal-title"
        >
          <div className="w-full max-w-2xl max-h-[90vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2
                  id="team-doctor-modal-title"
                  className="font-display text-base font-bold text-slate-900"
                >
                  {editingDoctorId ? 'Edit Clinic Doctor Profile' : 'Add Clinic Doctor'}
                </h2>
                <p className="text-xs text-slate-500">
                  {editingDoctorId
                    ? 'Updates profile details and weekly consultation hours.'
                    : `Auto-generates public URL: /doctor/${generateDoctorSlug(docName) || 'dr-name'}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDoctorModalOpen(false)}
                aria-label="Close doctor modal"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDoctor} className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Doctor Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={docName}
                    onChange={(e) => setDocName(e.target.value)}
                    placeholder="Dr. Ananya Rao"
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Qualifications
                  </label>
                  <input
                    type="text"
                    required
                    value={docQualifications}
                    onChange={(e) => setDocQualifications(e.target.value)}
                    placeholder="MBBS, MD (Dermatology)"
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Specialty</label>
                  <select
                    value={docSpecialty}
                    onChange={(e) => setDocSpecialty(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  >
                    {MEDICAL_SPECIALTIES.map((spec) => (
                      <option key={spec} value={spec}>
                        {spec}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Medical Registration Number
                  </label>
                  <input
                    type="text"
                    required
                    value={docRegNumber}
                    onChange={(e) => setDocRegNumber(e.target.value)}
                    placeholder="MCI-2019-54102"
                    className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Consultation Fee ({docCurrency})
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={docCurrency}
                      onChange={(e) => setDocCurrency(e.target.value as CurrencyCode)}
                      className="h-10 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="INR">INR</option>
                      <option value="USD">USD</option>
                    </select>
                    <input
                      type="number"
                      min="0"
                      required
                      value={docFee}
                      onChange={(e) => setDocFee(e.target.value)}
                      className="flex-1 h-10 px-3 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Slot Duration
                  </label>
                  <select
                    value={docSlotDuration}
                    onChange={(e) => setDocSlotDuration(Number(e.target.value))}
                    className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  >
                    {SLOT_DURATION_OPTIONS.map((mins) => (
                      <option key={mins} value={mins}>
                        {mins} minutes
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Short Bio</label>
                  <textarea
                    rows={2}
                    value={docBio}
                    onChange={(e) => setDocBio(e.target.value)}
                    placeholder="Clinical focus areas and patient care approach…"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 resize-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={docIncludeDirectory}
                      onChange={(e) => setDocIncludeDirectory(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                    />
                    <span>List this verified doctor in the public Cliniva Patient Directory (/directory)</span>
                  </label>
                </div>
              </div>

              {/* Weekly Timings */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-700">Weekly Consultation Schedule</p>
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
                  {docTimings.map((row, idx) => (
                    <div
                      key={row.day_of_week}
                      className={`px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
                        row.is_active ? 'bg-white' : 'bg-slate-50/70'
                      }`}
                    >
                      <label className="flex items-center gap-2 min-w-[110px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={row.is_active}
                          onChange={(e) =>
                            setDocTimings((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, is_active: e.target.checked } : item
                              )
                            )
                          }
                          className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700"
                        />
                        <span className={row.is_active ? 'font-medium text-slate-900' : 'text-slate-400'}>
                          {row.day_of_week}
                        </span>
                      </label>
                      {row.is_active ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="time"
                            value={row.start_time}
                            onChange={(e) =>
                              setDocTimings((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, start_time: e.target.value } : item
                                )
                              )
                            }
                            className="h-8 px-2 font-mono border border-slate-300 rounded-md"
                          />
                          <span className="text-slate-400">to</span>
                          <input
                            type="time"
                            value={row.end_time}
                            onChange={(e) =>
                              setDocTimings((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, end_time: e.target.value } : item
                                )
                              )
                            }
                            className="h-8 px-2 font-mono border border-slate-300 rounded-md"
                          />
                        </div>
                      ) : (
                        <span className="text-slate-400">Closed</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {doctorError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{doctorError}</span>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDoctorModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingDoctor}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {savingDoctor && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingDoctorId ? 'Save Changes' : 'Create Doctor Profile'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
