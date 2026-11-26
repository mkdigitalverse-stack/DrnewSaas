import { useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  MessageCircle,
  Printer,
  ReceiptText,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import { formatFee, formatTime12Hour } from '../data/plans';
import {
  buildWhatsAppLink,
  formatTokenNumber,
  generateReceiptNumber,
  isSafeHttpUrl,
} from '../lib/clinicStore';
import type { AppointmentRecord, DoctorProfile, PaymentMode, Tenant } from '../types/database';

interface PaymentReceiptModalProps {
  isOpen: boolean;
  appointment: AppointmentRecord | null;
  tenant: Tenant;
  doctorProfile: DoctorProfile;
  onClose: () => void;
  onSaveReceipt: (
    appointmentId: string,
    receipt: {
      receipt_number: string;
      payment_amount: number;
      payment_mode: PaymentMode;
      paid_at: string;
    }
  ) => Promise<void>;
}

const PAYMENT_MODES: PaymentMode[] = ['UPI', 'Cash', 'Card'];

export function PaymentReceiptModal({
  isOpen,
  appointment,
  tenant,
  doctorProfile,
  onClose,
  onSaveReceipt,
}: PaymentReceiptModalProps) {
  const [amountInput, setAmountInput] = useState<string>('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('UPI');
  const [receiptNumber, setReceiptNumber] = useState<string>('');
  const [paidAtIso, setPaidAtIso] = useState<string>('');
  const [reviewQrDataUrl, setReviewQrDataUrl] = useState<string>('');
  const [savedReceipt, setSavedReceipt] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);

  const hasValidReviewUrl = isSafeHttpUrl(tenant.google_review_url);
  const safeReviewUrl = hasValidReviewUrl ? tenant.google_review_url!.trim() : '';

  useEffect(() => {
    if (!isOpen || !appointment) return;
    setAmountInput(String(appointment.payment_amount ?? doctorProfile.consultation_fee));
    setPaymentMode(appointment.payment_mode ?? 'UPI');
    setReceiptNumber(generateReceiptNumber(appointment));
    setPaidAtIso(appointment.paid_at ?? new Date().toISOString());
    setSavedReceipt(Boolean(appointment.receipt_number));
  }, [isOpen, appointment, doctorProfile.consultation_fee]);

  useEffect(() => {
    if (!isOpen || !safeReviewUrl) {
      setReviewQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(safeReviewUrl, {
      width: 240,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setReviewQrDataUrl(url);
      })
      .catch(() => {
        if (active) setReviewQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [isOpen, safeReviewUrl]);

  if (!isOpen || !appointment) return null;

  const numericAmount = Math.max(0, Number(amountInput) || 0);
  const formattedAmount = formatFee(numericAmount, doctorProfile.currency);
  const pdfAmountText =
    doctorProfile.currency === 'USD'
      ? `$${numericAmount.toLocaleString('en-US')}`
      : `INR ${numericAmount.toLocaleString('en-IN')}`;
  const paidDateLabel = new Date(paidAtIso || Date.now()).toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const persistReceiptIfNeeded = async () => {
    setSaving(true);
    try {
      const timestamp = paidAtIso || new Date().toISOString();
      await onSaveReceipt(appointment.id, {
        receipt_number: receiptNumber,
        payment_amount: numericAmount,
        payment_mode: paymentMode,
        paid_at: timestamp,
      });
      setPaidAtIso(timestamp);
      setSavedReceipt(true);
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadPdf = async () => {
    await persistReceiptIfNeeded();

    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 44;

    // Top clinical teal header band
    doc.setFillColor(15, 118, 110);
    doc.rect(0, 0, pageWidth, 108, 'F');

    doc.setTextColor(204, 251, 241);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('OFFICIAL CLINIC PAYMENT RECEIPT', margin, 34);

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(22);
    doc.text(tenant.clinic_name, margin, 64);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`${tenant.clinic_address}, ${tenant.city}`, margin, 86);

    // PAID badge on header right
    doc.setFillColor(236, 253, 245);
    doc.roundedRect(pageWidth - margin - 86, 36, 86, 32, 6, 6, 'F');
    doc.setTextColor(6, 95, 70);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('PAID', pageWidth - margin - 43, 57, { align: 'center' });

    // Metadata Row
    let y = 142;
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('RECEIPT NUMBER', margin, y);
    doc.text('RECEIPT DATE', margin + 190, y);
    doc.text('TOKEN & CODE', margin + 350, y);

    y += 17;
    doc.setTextColor(15, 23, 42);
    doc.setFont('courier', 'bold');
    doc.setFontSize(11);
    doc.text(receiptNumber, margin, y);
    doc.text(paidDateLabel, margin + 190, y);
    doc.text(
      `${formatTokenNumber(appointment.token_number)} / ${appointment.confirmation_code}`,
      margin + 350,
      y
    );

    y += 18;
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, pageWidth - margin, y);

    // Doctor & Patient Columns
    y += 26;
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('CONSULTING DOCTOR', margin, y);
    doc.text('PATIENT DETAILS', pageWidth / 2 + 12, y);

    y += 18;
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(doctorProfile.full_name, margin, y);
    doc.text(appointment.patient_full_name, pageWidth / 2 + 12, y);

    y += 16;
    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`${doctorProfile.qualifications} - ${doctorProfile.specialty}`, margin, y);
    doc.text(`Phone: ${appointment.patient_phone}`, pageWidth / 2 + 12, y);

    y += 16;
    doc.setFont('courier', 'normal');
    doc.setFontSize(9.5);
    doc.text(`Reg. No: ${doctorProfile.medical_registration_number}`, margin, y);
    doc.setFont('helvetica', 'normal');
    doc.text(
      `Visit: ${appointment.visit_type} (${appointment.appointment_date}, ${formatTime12Hour(
        appointment.slot_time
      )})`,
      pageWidth / 2 + 12,
      y
    );

    // Line-Item Payment Box
    y += 34;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, pageWidth - margin * 2, 106, 8, 8, 'FD');

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('DESCRIPTION', margin + 16, y + 24);
    doc.text('PAYMENT MODE', margin + 280, y + 24);
    doc.text('AMOUNT PAID', pageWidth - margin - 16, y + 24, { align: 'right' });

    doc.line(margin + 16, y + 34, pageWidth - margin - 16, y + 34);

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.text(`${appointment.visit_type} (${doctorProfile.specialty})`, margin + 16, y + 58);
    doc.text(paymentMode, margin + 280, y + 58);
    doc.setFont('courier', 'bold');
    doc.setFontSize(13);
    doc.text(pdfAmountText, pageWidth - margin - 16, y + 58, { align: 'right' });

    doc.setDrawColor(203, 213, 225);
    doc.line(margin + 16, y + 74, pageWidth - margin - 16, y + 74);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 118, 110);
    doc.text(`Total Received (${paymentMode}) — PAID`, margin + 16, y + 94);
    doc.setFont('courier', 'bold');
    doc.setFontSize(13);
    doc.text(pdfAmountText, pageWidth - margin - 16, y + 94, { align: 'right' });

    // Google Review Booster Section (with scannable QR if configured)
    y += 136;
    if (hasValidReviewUrl) {
      doc.setFillColor(240, 253, 250);
      doc.setDrawColor(153, 246, 228);
      doc.roundedRect(margin, y, pageWidth - margin * 2, 112, 8, 8, 'FD');

      if (reviewQrDataUrl) {
        doc.addImage(reviewQrDataUrl, 'PNG', margin + 16, y + 14, 84, 84);
      }

      const textX = reviewQrDataUrl ? margin + 116 : margin + 20;
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.text('Happy with your visit? Leave a Google Review', textX, y + 36);

      doc.setTextColor(51, 65, 85);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.text(
        `Scan the QR code or visit the review link below to share your experience at ${tenant.clinic_name}.`,
        textX,
        y + 56,
        { maxWidth: pageWidth - margin - textX - 18 }
      );

      doc.setTextColor(15, 118, 110);
      doc.setFont('courier', 'normal');
      doc.setFontSize(8.5);
      doc.text(safeReviewUrl.slice(0, 74), textX, y + 90);
      y += 136;
    }

    // Footer
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(
      'This is a computer-generated clinic payment receipt and does not require a physical signature.',
      margin,
      Math.max(y + 12, 760)
    );

    doc.save(`${receiptNumber.toLowerCase()}.pdf`);
  };

  const whatsappReceiptUrl = buildWhatsAppLink({
    phone: appointment.patient_phone,
    country: tenant.country,
    message: [
      `Payment Receipt — ${tenant.clinic_name}`,
      `Receipt No: ${receiptNumber}`,
      `Status: PAID (${paymentMode})`,
      `Amount Paid: ${formattedAmount}`,
      `Patient: ${appointment.patient_full_name}`,
      `Doctor: ${doctorProfile.full_name} (Reg. ${doctorProfile.medical_registration_number})`,
      `Visit: ${appointment.visit_type} · ${appointment.appointment_date} (${formatTokenNumber(appointment.token_number)})`,
      hasValidReviewUrl
        ? `\nHappy with your visit? Leave us a quick Google Review:\n${safeReviewUrl}`
        : '',
    ]
      .filter(Boolean)
      .join('\n'),
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
    >
      <div className="relative w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden my-auto">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0">
              <ReceiptText className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="receipt-modal-title"
                className="font-display text-base font-bold text-slate-900"
              >
                Digital Payment Receipt &amp; Review Booster
              </h2>
              <p className="text-xs text-slate-500">
                Token {formatTokenNumber(appointment.token_number)} · {appointment.patient_full_name}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt modal"
            className="p-2 -mr-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Amount & Payment Mode Controls */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
          <div className="sm:col-span-5">
            <label
              htmlFor="receipt-amount"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Consultation Amount ({doctorProfile.currency})
            </label>
            <input
              id="receipt-amount"
              type="number"
              min={0}
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
            />
          </div>

          <div className="sm:col-span-7">
            <span className="block text-xs font-medium text-slate-700 mb-1.5">Payment Mode</span>
            <div className="grid grid-cols-3 gap-2">
              {PAYMENT_MODES.map((mode) => {
                const active = paymentMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPaymentMode(mode)}
                    className={`h-10 px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {mode}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Printable Receipt Card Preview */}
        <div className="p-6 max-h-[60vh] overflow-y-auto bg-slate-100/60">
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="bg-teal-700 text-white px-6 py-5 flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-teal-100">
                  Official Clinic Payment Receipt
                </p>
                <h3 className="mt-1 font-display text-xl font-bold">{tenant.clinic_name}</h3>
                <p className="mt-0.5 text-xs text-teal-100">
                  {tenant.clinic_address}, {tenant.city}
                </p>
              </div>

              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold tracking-wide text-emerald-950 bg-emerald-100 rounded-lg shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                PAID
              </span>
            </div>

            <div className="p-6 space-y-5">
              {/* Receipt Meta Strip */}
              <div className="grid grid-cols-3 gap-4 pb-4 border-b border-slate-100 text-xs">
                <div>
                  <p className="text-slate-500">Receipt No.</p>
                  <p className="mt-0.5 font-mono font-semibold text-slate-900">{receiptNumber}</p>
                </div>
                <div>
                  <p className="text-slate-500">Date</p>
                  <p className="mt-0.5 font-mono text-slate-900 tabular-nums">{paidDateLabel}</p>
                </div>
                <div className="text-right">
                  <p className="text-slate-500">Token / Code</p>
                  <p className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                    {formatTokenNumber(appointment.token_number)} · {appointment.confirmation_code}
                  </p>
                </div>
              </div>

              {/* Doctor & Patient Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-sm">
                <div>
                  <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                    Consulting Doctor
                  </p>
                  <p className="mt-1 font-semibold text-slate-900">{doctorProfile.full_name}</p>
                  <p className="text-xs text-slate-600">
                    {doctorProfile.qualifications} · {doctorProfile.specialty}
                  </p>
                  <p className="mt-1 inline-flex items-center gap-1 font-mono text-xs text-teal-900">
                    <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
                    Reg. {doctorProfile.medical_registration_number}
                  </p>
                </div>

                <div>
                  <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                    Patient Details
                  </p>
                  <p className="mt-1 font-semibold text-slate-900">
                    {appointment.patient_full_name}
                  </p>
                  <p className="font-mono text-xs text-slate-600 tabular-nums">
                    {appointment.patient_phone}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {appointment.visit_type} · {appointment.appointment_date} (
                    {formatTime12Hour(appointment.slot_time)})
                  </p>
                </div>
              </div>

              {/* Payment Breakdown */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500">Payment Received ({paymentMode})</p>
                  <p className="text-sm font-medium text-slate-800 mt-0.5">
                    {appointment.visit_type} — {doctorProfile.specialty}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {formattedAmount}
                  </p>
                  <p className="text-[11px] font-medium text-emerald-800">
                    Settled via {paymentMode}
                  </p>
                </div>
              </div>

              {/* Google Review Booster Block */}
              <div className="rounded-xl bg-teal-50/70 border border-teal-200/80 p-4 flex flex-col sm:flex-row items-center gap-4">
                {reviewQrDataUrl && (
                  <div className="w-24 h-24 p-1.5 bg-white border border-teal-200 rounded-lg shrink-0">
                    <img
                      src={reviewQrDataUrl}
                      alt="Scan to leave a Google Review"
                      className="w-full h-full object-contain"
                    />
                  </div>
                )}

                <div className="flex-1 min-w-0 text-center sm:text-left">
                  <p className="inline-flex items-center gap-1.5 font-display text-sm font-bold text-slate-900">
                    <Star className="w-4 h-4 text-amber-500 fill-amber-400" />
                    <span>Happy with your visit? Leave a Google Review</span>
                  </p>
                  {hasValidReviewUrl ? (
                    <>
                      <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                        Your feedback helps families in {tenant.city} find trusted care at{' '}
                        {tenant.clinic_name}. Scan the QR code or tap below.
                      </p>
                      <a
                        href={safeReviewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-900 bg-white border border-teal-300 hover:bg-teal-50 rounded-lg transition-colors"
                      >
                        <span>Leave a Google Review</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </>
                  ) : (
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                      Add your Google Business Review URL inside Clinic Settings to embed a
                      scannable review QR code on every patient receipt.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            {savedReceipt ? 'Receipt recorded on appointment.' : 'Saving automatically on export.'}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await persistReceiptIfNeeded();
                window.print();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>

            <a
              href={whatsappReceiptUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                void persistReceiptIfNeeded();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Send Receipt via WhatsApp</span>
            </a>

            <button
              type="button"
              disabled={saving}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{saving ? 'Generating PDF…' : 'Download PDF Receipt'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
