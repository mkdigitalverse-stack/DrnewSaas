import { useState } from 'react';
import { ArrowRight, Check, Clock, MapPin, ShieldCheck } from 'lucide-react';
import { PLANS, formatPlanPrice } from '../data/plans';
import type { CurrencyCode, PlanTier } from '../types/database';
import { ResilientImage } from './ResilientImage';
import { DatabaseSettingsButton } from './SupabaseSetupCard';

interface LandingPageProps {
  onOpenAuth: (mode: 'signup' | 'login', plan?: PlanTier) => void;
  onOpenDirectory: () => void;
  onOpenDatabaseSettings: () => void;
}

const HERO_IMAGE = '/src/assets/images/hero_clinic_suite_1795339249575.jpg';
const WORKFLOW_IMAGE = '/src/assets/images/workflow_consultation_1795339250284.jpg';
const DOCTOR_PORTRAIT = '/src/assets/images/doctor_portrait_default_1795339248293.jpg';

const WORKFLOW_STEPS = [
  {
    number: '01.',
    title: '1-Page Clinic Website & Desk QR Standee',
    description:
      'Complete 5-minute onboarding to publish /doctor/your-name with verified credentials, clinic timings, consultation fees, and a printable counter QR poster.',
  },
  {
    number: '02.',
    title: '24/7 Web AI Receptionist & Slot Booking',
    description:
      'Answer patient questions about timings, fees, and pre-visit instructions around the clock while booking confirmed slots with strict medical-safety guardrails.',
  },
  {
    number: '03.',
    title: 'Voice-to-Article Patient Authority Hub',
    description:
      'Turn 60-second clinical voice notes into regionally compliant, SEO-structured patient education guides tailored to your city and specialty.',
  },
  {
    number: '04.',
    title: 'Multi-Tenant Clinic Scale & Queue Display',
    description:
      'Start cleanly on Starter with 1 doctor and 2 monthly articles, then add staff seats, multi-doctor directories, waiting-room TV tokens, and custom domains.',
  },
];

const COMPARISON_ROWS: Array<{
  label: string;
  values: Record<PlanTier, string>;
}> = [
  {
    label: 'India Rate (INR + 18% GST)',
    values: {
      starter: '₹999 + GST',
      growth: '₹1,999 + GST',
      pro: '₹3,499 + GST',
      elite: '₹5,999 + GST',
    },
  },
  {
    label: 'International Rate (USD)',
    values: { starter: '$49 / mo', growth: '$99 / mo', pro: '$299 / mo', elite: '$499 / mo' },
  },
  {
    label: 'Doctors & Staff',
    values: {
      starter: '1 Doctor',
      growth: '1 Doctor · 1 Staff',
      pro: '3 Doctors · 2 Staff',
      elite: '10 Doctors · 5 Staff',
    },
  },
  {
    label: 'Authority Articles / Month',
    values: {
      starter: '2 Articles / mo',
      growth: '4 Articles / mo',
      pro: '8 Articles / mo',
      elite: '12 + Human SEO Asst.',
    },
  },
  {
    label: 'AI Receptionist & Booking',
    values: {
      starter: 'Slots + PDF Receipts',
      growth: '24/7 Web AI Receptionist',
      pro: 'AI + TV Token Screen',
      elite: 'Multi-Branch AI Hub',
    },
  },
  {
    label: 'Growth & Distribution',
    values: {
      starter: 'Desk QR Standee',
      growth: 'WhatsApp + Review Booster',
      pro: 'Custom Domain + Voice AI',
      elite: 'Social Repurposing',
    },
  },
];

export function LandingPage({
  onOpenAuth,
  onOpenDirectory,
  onOpenDatabaseSettings,
}: LandingPageProps) {
  const [currency, setCurrency] = useState<CurrencyCode>('INR');

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Top Navigation Bar — Strict 3-Zone Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Wordmark */}
          <a
            href="#top"
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Cliniva
          </a>

          {/* Zone 2: Clean Single-Line Nav Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a
              href="#workflow"
              className="hover:text-slate-900 hover:underline underline-offset-4 decoration-slate-300 transition-colors whitespace-nowrap shrink-0"
            >
              Platform
            </a>
            <a
              href="#plans"
              className="hover:text-slate-900 hover:underline underline-offset-4 decoration-slate-300 transition-colors whitespace-nowrap shrink-0"
            >
              Pricing
            </a>
            <a
              href="#comparison"
              className="hover:text-slate-900 hover:underline underline-offset-4 decoration-slate-300 transition-colors whitespace-nowrap shrink-0"
            >
              Comparison
            </a>
            <button
              type="button"
              onClick={onOpenDirectory}
              className="hover:text-slate-900 hover:underline underline-offset-4 decoration-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Directory
            </button>
            <a
              href="#portfolio"
              className="hover:text-slate-900 hover:underline underline-offset-4 decoration-slate-300 transition-colors whitespace-nowrap shrink-0"
            >
              Doctor Site
            </a>
          </nav>

          {/* Zone 3: Top-Right Actions */}
          <div className="flex items-center gap-2.5 shrink-0">
            <DatabaseSettingsButton onClick={onOpenDatabaseSettings} />
            <button
              type="button"
              onClick={() => onOpenAuth('signup')}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Start Practice
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero Section */}
        <section className="max-w-7xl mx-auto px-6 lg:px-8 pt-12 pb-16 lg:pt-18 lg:pb-22">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-sm font-medium text-teal-800 mb-4">
                Multi-tenant healthcare practice SaaS for modern clinics
              </p>

              <h1
                className="font-display font-bold tracking-tight text-slate-900 text-balance leading-[1.12]"
                style={{ fontSize: 'clamp(2.2rem, 3.6vw, 3.35rem)' }}
              >
                Your Digital Clinic, 24/7 AI Receptionist &amp; Patient Authority Hub
              </h1>

              <p className="mt-5 text-base lg:text-lg text-slate-600 leading-relaxed max-w-xl">
                Publish your verified 1-page doctor portfolio, generate a printable Desk QR Standee,
                automate slot bookings with a safety-guarded AI receptionist, and publish compliant
                patient education articles in five minutes.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup')}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Create Clinic Account</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="px-5 py-3 text-sm font-medium text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Log In to Dashboard
                </button>
              </div>

              <div className="mt-8 pt-6 border-t border-slate-200 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                <span>5-minute clinic setup</span>
                <span aria-hidden="true">·</span>
                <span>Starter from ₹999/mo + GST ($49 USD)</span>
                <span aria-hidden="true">·</span>
                <span>Desk QR Standee included</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="w-full h-72 sm:h-96 lg:h-full min-h-[380px] rounded-2xl overflow-hidden border border-slate-200 bg-slate-50">
                <ResilientImage
                  src={HERO_IMAGE}
                  alt="Modern private medical consultation suite with warm wood desk and daylight windows"
                  fallbackLabel="Cliniva Digital Clinic Suite"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* 4-Column Full-Width Quantitative Proof Strip */}
          <div className="mt-14 pt-10 border-t border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-8">
            <div>
              <p className="font-mono text-2xl lg:text-3xl font-medium text-slate-900 tabular-nums">
                5 min
              </p>
              <p className="mt-1.5 text-sm text-slate-600">
                Onboarding from email signup to live /doctor/slug &amp; Desk QR poster
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl lg:text-3xl font-medium text-slate-900 tabular-nums">
                24/7
              </p>
              <p className="mt-1.5 text-sm text-slate-600">
                Grounded Web AI Receptionist with zero medical-advice drift
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl lg:text-3xl font-medium text-slate-900 tabular-nums">
                2–12 / mo
              </p>
              <p className="mt-1.5 text-sm text-slate-600">
                NMC &amp; HIPAA/FTC-aligned patient education articles generated from voice notes
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl lg:text-3xl font-medium text-slate-900 tabular-nums">
                10–30 min
              </p>
              <p className="mt-1.5 text-sm text-slate-600">
                Configurable consultation slot cadence across your weekly schedule
              </p>
            </div>
          </div>
        </section>

        {/* Workflow & Capabilities Section */}
        <section id="workflow" className="bg-slate-50 border-y border-slate-200/80 py-20 lg:py-24">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-sm font-medium text-teal-800">Built for Clinical Trust</p>
              <h2 className="mt-2 font-display text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 text-balance">
                Every workflow a growing clinic needs, unified in one workspace.
              </h2>
            </div>

            <div className="mt-12 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
              {/* Left Column: Editorial Photo + Attributable Clinician Proof */}
              <div className="lg:col-span-5 space-y-6">
                <div className="aspect-[4/3] rounded-2xl overflow-hidden border border-slate-200 bg-white">
                  <ResilientImage
                    src={WORKFLOW_IMAGE}
                    alt="Physician reviewing consultation schedules on a tablet at a bright clinic desk"
                    fallbackLabel="Clinic Consultation Scheduling"
                    className="w-full h-full object-cover"
                  />
                </div>

                <figure className="p-6 bg-white rounded-xl border border-slate-200">
                  <blockquote className="text-sm text-slate-700 leading-relaxed">
                    “Placing the Cliniva Desk QR Standee at reception and publishing two weekly
                    educational guides reduced repetitive phone inquiries by 62% while doubling
                    verified patient bookings from Google Search.”
                  </blockquote>
                  <figcaption className="mt-4 pt-4 border-t border-slate-100 text-xs text-slate-500">
                    <span className="font-semibold text-slate-900">Dr. Meera Nair, MBBS, MD</span>
                    <span className="mx-2" aria-hidden="true">·</span>
                    <span>Consultant Endocrinologist, Prana Specialty Clinic, Kochi</span>
                  </figcaption>
                </figure>
              </div>

              {/* Right Column: Editorial Numbered Capabilities */}
              <div className="lg:col-span-7 divide-y divide-slate-200 border-t border-b border-slate-200 bg-white rounded-2xl px-7">
                {WORKFLOW_STEPS.map((step) => (
                  <div key={step.number} className="py-7 first:pt-7 last:pb-7">
                    <div className="flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-5">
                      <span className="font-mono text-sm font-medium text-teal-800 tabular-nums shrink-0">
                        {step.number}
                      </span>
                      <div>
                        <h3 className="font-display text-lg font-semibold text-slate-900">
                          {step.title}
                        </h3>
                        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                          {step.description}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 4-Tier Pricing Section with India (INR + 18% GST) and International (USD) Toggle */}
        <section id="plans" className="py-20 lg:py-24 max-w-7xl mx-auto px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="max-w-2xl">
              <p className="text-sm font-medium text-teal-800">Transparent Pricing</p>
              <h2 className="mt-2 font-display text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 text-balance">
                Four clinic tiers designed for India and international practices.
              </h2>
              <p className="mt-3 text-base text-slate-600">
                New accounts launch immediately on the Starter entitlement (1 Doctor, 2 Authority
                Articles/mo) after onboarding and can upgrade anytime inside Clinic Settings.
              </p>
            </div>

            {/* Interactive Segmented Currency Toggle */}
            <div
              role="group"
              aria-label="Pricing region and currency"
              className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200 self-start md:self-auto shrink-0"
            >
              <button
                type="button"
                onClick={() => setCurrency('INR')}
                className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  currency === 'INR'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                India (INR + 18% GST)
              </button>
              <button
                type="button"
                onClick={() => setCurrency('USD')}
                className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  currency === 'USD'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                International (USD)
              </button>
            </div>
          </div>

          {/* 4 Plan Cards */}
          <div className="mt-12 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6 items-stretch">
            {PLANS.map((plan) => {
              const primaryPrice = formatPlanPrice(plan, currency);
              const secondaryRate =
                currency === 'INR'
                  ? `Plus 18% GST · International: $${plan.priceUsd}/mo`
                  : `India rate: ₹${plan.priceInr.toLocaleString('en-IN')}/mo + 18% GST`;

              return (
                <div
                  key={plan.id}
                  className={`flex flex-col rounded-2xl p-6 transition-colors ${
                    plan.recommended
                      ? 'bg-slate-900 text-white border border-slate-900'
                      : 'bg-white text-slate-900 border border-slate-200'
                  }`}
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="font-display text-lg font-semibold">{plan.name}</h3>
                      {plan.recommended && (
                        <span className="text-xs font-medium text-teal-300">Most chosen</span>
                      )}
                    </div>
                    <p
                      className={`mt-1 text-xs ${
                        plan.recommended ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {plan.audience}
                    </p>

                    <div className="mt-5 pb-5 border-b border-current/10">
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-mono text-3xl font-medium tracking-tight tabular-nums">
                          {primaryPrice}
                        </span>
                        <span
                          className={`text-xs ${
                            plan.recommended ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          / mo{currency === 'INR' ? ' + GST' : ''}
                        </span>
                      </div>
                      <p
                        className={`mt-1 font-mono text-[11px] tabular-nums ${
                          plan.recommended ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      >
                        {secondaryRate}
                      </p>
                    </div>

                    <p
                      className={`mt-4 text-sm leading-relaxed ${
                        plan.recommended ? 'text-slate-200' : 'text-slate-600'
                      }`}
                    >
                      {plan.summary}
                    </p>

                    <div
                      className={`mt-5 pt-4 border-t text-xs space-y-1.5 ${
                        plan.recommended
                          ? 'border-white/10 text-slate-300'
                          : 'border-slate-100 text-slate-600'
                      }`}
                    >
                      <div className="flex justify-between gap-2">
                        <span className={plan.recommended ? 'text-slate-400' : 'text-slate-500'}>
                          Team Seats
                        </span>
                        <span className="font-medium text-right">
                          {plan.limits.doctors} · {plan.limits.staff}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className={plan.recommended ? 'text-slate-400' : 'text-slate-500'}>
                          Content Quota
                        </span>
                        <span className="font-medium text-right">{plan.limits.articles}</span>
                      </div>
                    </div>

                    <ul className="mt-5 space-y-2.5 text-sm">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2.5">
                          <Check
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              plan.recommended ? 'text-teal-300' : 'text-teal-700'
                            }`}
                          />
                          <span
                            className={`text-xs leading-relaxed ${
                              plan.recommended ? 'text-slate-200' : 'text-slate-600'
                            }`}
                          >
                            {feat}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-auto pt-7">
                    <button
                      type="button"
                      onClick={() => onOpenAuth('signup', plan.id)}
                      className={`w-full py-2.5 px-4 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                        plan.recommended
                          ? 'bg-teal-600 hover:bg-teal-500 text-white'
                          : 'bg-slate-900 hover:bg-slate-800 text-white'
                      }`}
                    >
                      Start with {plan.name}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Concrete Comparison Matrix */}
          <div id="comparison" className="mt-16 pt-14 border-t border-slate-200">
            <h3 className="font-display text-xl font-semibold text-slate-900">
              Plan limits &amp; entitlements at a glance
            </h3>
            <div className="mt-6 overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse min-w-[680px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3.5 px-5">Entitlement</th>
                    <th className="py-3.5 px-5">Starter</th>
                    <th className="py-3.5 px-5 text-teal-800">Growth</th>
                    <th className="py-3.5 px-5">Pro</th>
                    <th className="py-3.5 px-5">Elite</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {COMPARISON_ROWS.map((row) => (
                    <tr key={row.label} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-5 font-medium text-slate-700">{row.label}</td>
                      <td className="py-3.5 px-5 text-slate-600 font-mono text-xs tabular-nums">
                        {row.values.starter}
                      </td>
                      <td className="py-3.5 px-5 text-slate-900 font-medium font-mono text-xs tabular-nums">
                        {row.values.growth}
                      </td>
                      <td className="py-3.5 px-5 text-slate-600 font-mono text-xs tabular-nums">
                        {row.values.pro}
                      </td>
                      <td className="py-3.5 px-5 text-slate-600 font-mono text-xs tabular-nums">
                        {row.values.elite}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Public Doctor Portfolio Preview Section */}
        <section id="portfolio" className="bg-slate-50 border-t border-slate-200/80 py-20">
          <div className="max-w-7xl mx-auto px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-5">
                <p className="text-sm font-medium text-teal-800">Patient-Facing Output</p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900 text-balance">
                  Your 1-page clinic website and Desk QR standee go live immediately.
                </h2>
                <p className="mt-4 text-sm text-slate-600 leading-relaxed">
                  Share your clean <span className="font-mono text-xs text-slate-800">/doctor/[slug]</span>{' '}
                  link on WhatsApp, Google Business Profile, or your reception desk standee.
                  Patients see verified registration credentials, timings, fees, educational guides,
                  and a 24/7 front-desk booking assistant.
                </p>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup')}
                  className="mt-7 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>Claim Your Doctor URL</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <div className="lg:col-span-7">
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-4 text-xs text-slate-500">
                    <span className="font-mono text-slate-700 truncate">
                      cliniva.app/doctor/dr-arjun-sharma
                    </span>
                    <span className="shrink-0 text-teal-800 font-medium">1-Page Clinic Site</span>
                  </div>

                  <div className="p-6 sm:p-8">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-5">
                      <div className="w-20 h-20 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-slate-100">
                        <ResilientImage
                          src={DOCTOR_PORTRAIT}
                          alt="Dr. Arjun Sharma portrait"
                          fallbackLabel="Dr. Arjun Sharma"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-display text-xl font-bold text-slate-900">
                          Dr. Arjun Sharma
                        </h3>
                        <p className="mt-1 text-sm text-slate-600">
                          MBBS, MD (Cardiology) · Interventional Cardiology
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1 text-teal-800 font-medium">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Reg. MCI-2018-48291
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Arogya Heart Clinic, Bengaluru</span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-6 pt-6 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-5 text-sm">
                      <div>
                        <p className="text-xs text-slate-500">Consultation Fee</p>
                        <p className="mt-1 font-mono text-base font-medium text-slate-900 tabular-nums">
                          ₹800
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Clinic Hours</p>
                        <p className="mt-1 text-slate-800 flex items-center gap-1.5 text-xs font-medium">
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          Mon–Sat · 20 min slots
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Clinic Location</p>
                        <p className="mt-1 text-slate-800 flex items-center gap-1.5 text-xs font-medium">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          Indiranagar, Bengaluru
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-4">
            <span className="font-display text-sm font-bold text-slate-900">Cliniva</span>
            <span aria-hidden="true">·</span>
            <span>Digital Clinic, AI Receptionist &amp; Patient Authority Hub</span>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <a href="#workflow" className="hover:text-slate-900 transition-colors">
              Platform
            </a>
            <a href="#plans" className="hover:text-slate-900 transition-colors">
              Pricing
            </a>
            <a href="#comparison" className="hover:text-slate-900 transition-colors">
              Comparison
            </a>
            <button
              type="button"
              onClick={onOpenDirectory}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Patient Directory
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Doctor Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
