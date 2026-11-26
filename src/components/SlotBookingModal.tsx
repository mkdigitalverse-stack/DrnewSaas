import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  MessageCircle,
  X,
} from 'lucide-react';
import { formatFee, formatTime12Hour } from '../data/plans';
import {
  buildWhatsAppLink,
  createClinicAppointment,
  downloadAppointmentIcs,
  formatShortDate,
  formatTokenNumber,
  normalizeTenDigitPhone,
} from '../lib/clinicStore';
import type { AppointmentRecord, DoctorProfile, Tenant } from '../types/database';

interface SlotBookingModalProps {
  isOpen: boolean;
  tenant: Tenant;
  doctorProfile: DoctorProfile;
  appointmentDate: string;
  dayOfWeek: string;
  slotTime: string;
  slotDurationMinutes: number;
  onClose: () => void;
  onBooked: (appointment: AppointmentRecord, allAppointments: AppointmentRecord[]) => void;
}

type VisitTypeOption = 'In-Clinic' | 'Follow-Up';

export function SlotBookingModal({
  isOpen,
  tenant,
  doctorProfile,
  appointmentDate,
  dayOfWeek,
  slotTime,
  slotDurationMinutes,
  onClose,
  onBooked,
}: SlotBookingModalProps) {
  const [patientFullName, setPatientFullName] = useState('');
  const [patientPhone, setPatientPhone] = useState('');
  const [visitType, setVisitType] = useState<VisitTypeOption>('In-Clinic');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmedAppointment, setConfirmedAppointment] = useState<AppointmentRecord | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!patientFullName.trim()) {
      setErrorMessage('Enter your full name to reserve this slot.');
      return;
    }

    const normalizedPhone = normalizeTenDigitPhone(patientPhone);
    if (!normalizedPhone) {
      setErrorMessage('Enter a valid 10-digit mobile number.');
      return;
    }

    setSubmitting(true);
    try {
      const { appointment, appointments } = await createClinicAppointment({
        tenant,
        doctorProfile,
        appointmentDate,
        slotTime,
        visitType,
        patientFullName: patientFullName.trim(),
        patientPhone: normalizedPhone,
        isWalkIn: false,
        initialStatus: 'confirmed',
      });
      setConfirmedAppointment(appointment);
      onBooked(appointment, appointments);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to confirm this slot. Please try another time.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const whatsappShareUrl = confirmedAppointment
    ? buildWhatsAppLink({
        phone: null,
        country: tenant.country,
        message: [
          `Appointment Confirmed — ${tenant.clinic_name}`,
          `Doctor: ${doctorProfile.full_name} (${doctorProfile.specialty})`,
          `Token: ${formatTokenNumber(confirmedAppointment.token_number)}`,
          `Code: ${confirmedAppointment.confirmation_code}`,
          `Patient: ${confirmedAppointment.patient_full_name}`,
          `Visit Type: ${confirmedAppointment.visit_type}`,
          `Date & Time: ${dayOfWeek}, ${formatShortDate(confirmedAppointment.appointment_date)} at ${formatTime12Hour(confirmedAppointment.slot_time)}`,
          `Address: ${tenant.clinic_address}, ${tenant.city}`,
        ].join('\n'),
      })
    : '#';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="slot-booking-title"
    >
      <div className="relative w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
        {/* Header */}
        <div className="px-6 pt-6 pb-4 border-b border-slate-100 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-teal-800 truncate">{tenant.clinic_name}</p>
            <h2
              id="slot-booking-title"
              className="mt-0.5 font-display text-lg font-bold tracking-tight text-slate-900"
            >
              {confirmedAppointment ? 'Appointment Confirmed' : 'Book Consultation Slot'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close slot booking modal"
            className="p-2 -mr-2 -mt-1 text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Selected Slot Context Strip */}
        <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-slate-700 min-w-0">
            <Clock className="w-4 h-4 text-teal-700 shrink-0" />
            <span className="font-medium truncate">
              {dayOfWeek}, {formatShortDate(appointmentDate)} ·{' '}
              <span className="font-mono text-slate-900 tabular-nums">
                {formatTime12Hour(slotTime)}
              </span>
            </span>
          </div>
          <span className="font-mono font-medium text-slate-900 tabular-nums shrink-0">
            {formatFee(doctorProfile.consultation_fee, doctorProfile.currency)}
          </span>
        </div>

        {confirmedAppointment ? (
          <div className="p-6 space-y-5">
            <div className="p-5 rounded-xl bg-teal-50/70 border border-teal-200 text-center space-y-2">
              <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-teal-700 text-white mx-auto">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <p className="text-xs font-medium text-teal-900 uppercase tracking-wider">
                Assigned Token Number
              </p>
              <p className="font-mono text-4xl font-bold text-slate-900 tabular-nums">
                {formatTokenNumber(confirmedAppointment.token_number)}
              </p>
              <p className="font-mono text-xs text-teal-900">
                Confirmation Code: {confirmedAppointment.confirmation_code}
              </p>
            </div>

            <dl className="divide-y divide-slate-100 text-sm border border-slate-200 rounded-xl px-4">
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-xs text-slate-500">Doctor</dt>
                <dd className="font-medium text-slate-900 text-right">{doctorProfile.full_name}</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-xs text-slate-500">Patient</dt>
                <dd className="font-medium text-slate-900 text-right">
                  {confirmedAppointment.patient_full_name}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-xs text-slate-500">Visit Type</dt>
                <dd className="text-slate-700 text-right">{confirmedAppointment.visit_type}</dd>
              </div>
              <div className="py-2.5 flex items-start justify-between gap-4">
                <dt className="text-xs text-slate-500 shrink-0">Clinic Address</dt>
                <dd className="text-xs text-slate-700 text-right leading-relaxed flex items-start justify-end gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                  <span>
                    {tenant.clinic_address}, {tenant.city}
                  </span>
                </dd>
              </div>
            </dl>

            <div className="space-y-2.5">
              <a
                href={whatsappShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-11 px-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Share Booking via WhatsApp</span>
              </a>

              <button
                type="button"
                onClick={() =>
                  downloadAppointmentIcs({
                    appointment: confirmedAppointment,
                    tenant,
                    doctorProfile,
                    slotDurationMinutes,
                  })
                }
                className="w-full h-11 px-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <CalendarPlus className="w-4 h-4 text-teal-700" />
                <span>Download Calendar Invite (.ics)</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="w-full py-2 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4" noValidate>
            <div>
              <label
                htmlFor="booking-patient-name"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                Patient Full Name
              </label>
              <input
                id="booking-patient-name"
                type="text"
                autoComplete="name"
                required
                value={patientFullName}
                onChange={(e) => setPatientFullName(e.target.value)}
                placeholder="e.g., Rohan Kulkarni"
                className="w-full h-11 px-3.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="booking-patient-phone"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                10-Digit Mobile Number
              </label>
              <input
                id="booking-patient-phone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                required
                value={patientPhone}
                onChange={(e) => setPatientPhone(e.target.value)}
                placeholder="9876543210"
                className="w-full h-11 px-3.5 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
              />
            </div>

            <div>
              <span className="block text-sm font-medium text-slate-800 mb-1.5">Visit Type</span>
              <div className="grid grid-cols-2 gap-2">
                {(['In-Clinic', 'Follow-Up'] as const).map((option) => {
                  const active = visitType === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setVisitType(option)}
                      className={`h-10 px-3 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {option}
                    </button>
                  );
                })}
              </div>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="h-11 px-4 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 h-11 px-5 inline-flex items-center justify-center gap-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{submitting ? 'Confirming Slot…' : 'Confirm Booking'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
