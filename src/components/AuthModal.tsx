import { useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, X } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { PlanTier } from '../types/database';
import { getPlanById } from '../data/plans';

interface AuthModalProps {
  isOpen: boolean;
  initialMode: 'signup' | 'login';
  selectedPlan?: PlanTier | null;
  onClose: () => void;
  onEnterPreviewSandbox: (email: string) => void;
  onOpenDatabaseSettings: () => void;
}

export function AuthModal({
  isOpen,
  initialMode,
  selectedPlan,
  onClose,
  onEnterPreviewSandbox,
  onOpenDatabaseSettings,
}: AuthModalProps) {
  const [mode, setMode] = useState<'signup' | 'login'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmationSent, setConfirmationSent] = useState(false);

  if (!isOpen) return null;

  const planMeta = selectedPlan ? getPlanById(selectedPlan) : null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const normalizedEmail = email.trim();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setErrorMessage('Enter a valid clinic or personal email address.');
      return;
    }
    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters long.');
      return;
    }

    if (!isSupabaseConfigured || !supabase) {
      setErrorMessage(
        'Supabase is not connected yet. Click "Connect Supabase Keys" below to paste your Project URL and Anon Public Key, or continue in Local Walkthrough Mode.'
      );
      return;
    }

    setLoading(true);
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            emailRedirectTo: window.location.origin,
          },
        });

        if (error) {
          setErrorMessage(error.message);
          return;
        }

        if (data.session) {
          onClose();
        } else {
          setConfirmationSent(true);
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });

        if (error) {
          setErrorMessage(error.message);
          return;
        }

        onClose();
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-heading"
    >
      <div className="relative w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
        <div className="flex items-start justify-between px-7 pt-7 pb-5 border-b border-slate-100">
          <div>
            <h2
              id="auth-modal-heading"
              className="text-xl font-semibold tracking-tight text-slate-900"
            >
              {mode === 'signup' ? 'Create your clinic account' : 'Sign in to your clinic'}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {mode === 'signup'
                ? 'Set up your clinic workspace and doctor portfolio in 5 minutes.'
                : 'Access your clinic schedule, doctor profile, and shareable link.'}
            </p>
            {mode === 'signup' && planMeta && (
              <p className="mt-2 text-xs text-teal-800 font-medium">
                Selected reference: {planMeta.name} · Starts on Starter entitlement during onboarding
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="p-2 -mr-2 -mt-1 text-slate-400 hover:text-slate-700 rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-teal-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-7 pt-5 pb-7">
          {/* Mode Switcher */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setErrorMessage(null);
                setConfirmationSent(false);
              }}
              className={`py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'signup'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign Up
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMessage(null);
                setConfirmationSent(false);
              }}
              className={`py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Log In
            </button>
          </div>

          {confirmationSent ? (
            <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-5 text-sm text-teal-950">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-teal-950">Check your inbox to confirm</p>
                  <p className="mt-1 text-teal-900/80 leading-relaxed">
                    We sent a Supabase verification link to{' '}
                    <span className="font-medium text-teal-950">{email}</span>. Once confirmed,
                    sign in to launch the 5-minute clinic onboarding wizard.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmationSent(false);
                      setMode('login');
                    }}
                    className="mt-4 inline-flex items-center px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Proceed to Log In
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Work or Clinic Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="dr.arjun.sharma@clinic.in"
                  className="w-full h-11 px-3.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15 transition-colors"
                />
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'signup' ? 'At least 6 characters' : 'Enter your password'}
                    className="w-full h-11 pl-3.5 pr-11 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                {mode === 'signup' ? 'Create Clinic Account' : 'Sign In to Dashboard'}
              </button>
            </form>
          )}

          {!isSupabaseConfigured && (
            <div className="mt-5 pt-5 border-t border-slate-200 space-y-2.5">
              <p className="text-xs text-slate-600 leading-relaxed">
                Supabase is not connected yet. Paste your Project URL and Anon Public Key in
                Database Settings, or test the Onboarding Wizard and Dashboard locally.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDatabaseSettings();
                }}
                className="w-full h-10 px-4 text-xs font-medium text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Connect Supabase Keys
              </button>
              <button
                type="button"
                onClick={() => {
                  onEnterPreviewSandbox(email.trim() || 'dr.arjun.sharma@arogyaclinic.in');
                  onClose();
                }}
                className="w-full h-10 px-4 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Continue in Local Walkthrough Mode
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
