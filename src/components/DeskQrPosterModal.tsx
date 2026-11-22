import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Printer, ShieldCheck, X } from 'lucide-react';
import { formatFee } from '../data/plans';
import type { DoctorProfile, Tenant } from '../types/database';

interface DeskQrPosterModalProps {
  isOpen: boolean;
  tenant: Tenant;
  doctorProfile: DoctorProfile;
  publicUrl: string;
  onClose: () => void;
}

export function DeskQrPosterModal({
  isOpen,
  tenant,
  doctorProfile,
  publicUrl,
  onClose,
}: DeskQrPosterModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!isOpen || !publicUrl) return;
    let active = true;
    QRCode.toDataURL(publicUrl, {
      width: 520,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
      errorCorrectionLevel: 'H',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [isOpen, publicUrl]);

  if (!isOpen) return null;

  const handleDownloadPng = async () => {
    if (!qrDataUrl) return;
    setDownloading(true);
    try {
      const width = 1200;
      const height = 1680;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Crisp white background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);

      // Top clinical teal header band
      ctx.fillStyle = '#0f766e';
      ctx.fillRect(0, 0, width, 260);

      // Clinic Name
      ctx.fillStyle = '#ccfbf1';
      ctx.font = '600 30px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(tenant.clinic_name.toUpperCase(), width / 2, 102);

      // Standee Headline
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 54px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Scan to Book & View Timings', width / 2, 185);

      // Outer border frame
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 4;
      ctx.strokeRect(72, 315, width - 144, 1220);

      // Doctor Identity
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 56px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(doctorProfile.full_name, width / 2, 420);

      ctx.fillStyle = '#334155';
      ctx.font = '500 32px "DM Sans", sans-serif';
      ctx.fillText(
        `${doctorProfile.qualifications} · ${doctorProfile.specialty}`,
        width / 2,
        478
      );

      ctx.fillStyle = '#0f766e';
      ctx.font = '500 26px "IBM Plex Mono", monospace';
      ctx.fillText(
        `Reg. ${doctorProfile.medical_registration_number} · Fee: ${formatFee(
          doctorProfile.consultation_fee,
          doctorProfile.currency
        )}`,
        width / 2,
        532
      );

      // Draw scannable QR image centered
      const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = qrDataUrl;
      });

      const qrSize = 580;
      const qrX = (width - qrSize) / 2;
      const qrY = 590;
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 3;
      ctx.strokeRect(qrX - 24, qrY - 24, qrSize + 48, qrSize + 48);
      ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

      // Instructions & URL
      ctx.fillStyle = '#0f172a';
      ctx.font = '600 32px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(
        'Point your phone camera at the QR code',
        width / 2,
        1275
      );

      ctx.fillStyle = '#475569';
      ctx.font = '400 26px "DM Sans", sans-serif';
      ctx.fillText(
        'View weekly clinic hours, book slots, or ask our 24/7 front desk',
        width / 2,
        1325
      );

      ctx.fillStyle = '#0f766e';
      ctx.font = '500 26px "IBM Plex Mono", monospace';
      const displayPath = `/doctor/${doctorProfile.public_slug}`;
      ctx.fillText(displayPath, width / 2, 1410);

      ctx.fillStyle = '#64748b';
      ctx.font = '400 24px "DM Sans", sans-serif';
      ctx.fillText(
        `${tenant.city} · Powered by Cliniva`,
        width / 2,
        1490
      );

      const pngUrl = canvas.toDataURL('image/png');
      const anchor = document.createElement('a');
      anchor.href = pngUrl;
      anchor.download = `desk-qr-poster-${doctorProfile.public_slug}.png`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } finally {
      setDownloading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="desk-qr-modal-title"
    >
      <div className="relative w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2
              id="desk-qr-modal-title"
              className="font-display text-base font-semibold text-slate-900"
            >
              Printable Clinic Desk QR Standee
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Place on your reception desk or waiting room counter for instant patient access.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR poster preview"
            className="p-2 -mr-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Printable Standee Preview Card */}
        <div className="p-6 bg-slate-100/70 flex justify-center">
          <div className="w-full max-w-[340px] bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs text-center">
            <div className="bg-teal-700 text-white px-5 py-4">
              <p className="text-[11px] font-medium tracking-wide text-teal-100 truncate">
                {tenant.clinic_name}
              </p>
              <p className="mt-1 font-display text-base font-bold">
                Scan to Book &amp; View Timings
              </p>
            </div>

            <div className="px-6 py-5 space-y-4">
              <div>
                <p className="font-display text-lg font-bold text-slate-900">
                  {doctorProfile.full_name}
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  {doctorProfile.qualifications} · {doctorProfile.specialty}
                </p>
                <p className="mt-1 inline-flex items-center justify-center gap-1 font-mono text-[11px] text-teal-800">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>
                    Reg. {doctorProfile.medical_registration_number} ·{' '}
                    {formatFee(doctorProfile.consultation_fee, doctorProfile.currency)}
                  </span>
                </p>
              </div>

              <div className="mx-auto w-48 h-48 p-2.5 bg-white border border-slate-200 rounded-xl flex items-center justify-center">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`QR code for ${doctorProfile.full_name} clinic profile`}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-slate-400">Generating QR…</span>
                )}
              </div>

              <div className="space-y-1">
                <p className="text-xs font-medium text-slate-800">
                  Point your phone camera to scan
                </p>
                <p className="font-mono text-[11px] text-teal-800 break-all">
                  /doctor/{doctorProfile.public_slug}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-white flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Standee</span>
          </button>
          <button
            type="button"
            disabled={!qrDataUrl || downloading}
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading ? 'Rendering PNG…' : 'Download High-Res PNG'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
