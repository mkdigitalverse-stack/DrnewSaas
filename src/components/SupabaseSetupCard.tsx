import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  activeSupabaseAnonKey,
  activeSupabaseUrl,
  clearSupabaseConfigFromStorage,
  getStoredSupabaseConfig,
  isSupabaseConfigured,
  saveSupabaseConfigToStorage,
  supabaseConfigSource,
  validateSupabaseAnonKey,
  validateSupabaseUrl,
} from '../lib/supabase';

interface SupabaseConfigFormProps {
  onCancel?: () => void;
  cancelLabel?: string;
}

function SupabaseConfigForm({ onCancel, cancelLabel }: SupabaseConfigFormProps) {
  const stored = getStoredSupabaseConfig();
  const [projectUrl, setProjectUrl] = useState(
    stored.url || (supabaseConfigSource === 'env' ? activeSupabaseUrl : '')
  );
  const [anonKey, setAnonKey] = useState(
    stored.anonKey || (supabaseConfigSource === 'env' ? activeSupabaseAnonKey : '')
  );
  const [showKey, setShowKey] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const hasSavedLocalKeys = Boolean(stored.url || stored.anonKey);

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const urlError = validateSupabaseUrl(projectUrl);
    if (urlError) {
      setErrorMessage(urlError);
      return;
    }

    const keyError = validateSupabaseAnonKey(anonKey);
    if (keyError) {
      setErrorMessage(keyError);
      return;
    }

    try {
      saveSupabaseConfigToStorage(projectUrl, anonKey);
      window.location.reload();
    } catch {
      setErrorMessage('Unable to write to browser localStorage. Check browser privacy settings.');
    }
  };

  const handleClear = () => {
    try {
      clearSupabaseConfigFromStorage();
      window.location.reload();
    } catch {
      setErrorMessage('Unable to clear saved keys from browser localStorage.');
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-5" noValidate>
      {supabaseConfigSource === 'env' && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-teal-50/70 border border-teal-200 text-xs text-teal-950 leading-relaxed">
          <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
          <span>
            Connected via environment variables (<code className="font-mono">VITE_SUPABASE_URL</code>
            ). Saving keys below stores a local fallback in <code className="font-mono">localStorage</code>{' '}
            if environment variables are unset.
          </span>
        </div>
      )}

      {supabaseConfigSource === 'localStorage' && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-teal-50/70 border border-teal-200 text-xs text-teal-950 leading-relaxed">
          <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
          <span>
            Connected using saved browser credentials (<code className="font-mono">supabase_url</code>{' '}
            &amp; <code className="font-mono">supabase_anon_key</code>). Update and click Save to
            switch projects.
          </span>
        </div>
      )}

      <div>
        <label
          htmlFor="supabase-project-url"
          className="block text-sm font-medium text-slate-800 mb-1.5"
        >
          Project URL
        </label>
        <input
          id="supabase-project-url"
          type="url"
          autoComplete="off"
          spellCheck={false}
          value={projectUrl}
          onChange={(e) => setProjectUrl(e.target.value)}
          placeholder="https://your-project-ref.supabase.co"
          className="w-full h-11 px-3.5 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15 transition-colors"
        />
      </div>

      <div>
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <label
            htmlFor="supabase-anon-key"
            className="block text-sm font-medium text-slate-800"
          >
            Anon Public Key
          </label>
          <span className="text-xs text-slate-500">Project Settings → API</span>
        </div>
        <div className="relative">
          <input
            id="supabase-anon-key"
            type={showKey ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            value={anonKey}
            onChange={(e) => setAnonKey(e.target.value)}
            placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
            className="w-full h-11 pl-3.5 pr-11 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15 transition-colors"
          />
          <button
            type="button"
            onClick={() => setShowKey((prev) => !prev)}
            aria-label={showKey ? 'Hide anon public key' : 'Show anon public key'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
          >
            {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
        <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">
          Paste only your publishable <code className="font-mono text-slate-700">anon</code> public
          key (never a <code className="font-mono text-slate-700">service_role</code> key).
        </p>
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

      <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {hasSavedLocalKeys && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Saved Keys</span>
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {cancelLabel ?? 'Cancel'}
            </button>
          )}
        </div>

        <button
          type="submit"
          className="inline-flex items-center justify-center gap-2 h-11 px-5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Save &amp; Reload</span>
        </button>
      </div>
    </form>
  );
}

interface DatabaseSettingsButtonProps {
  onClick: () => void;
  compact?: boolean;
}

export function DatabaseSettingsButton({ onClick, compact = false }: DatabaseSettingsButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      title="Configure Supabase Project URL and Anon Public Key"
    >
      <Database className="w-3.5 h-3.5 text-teal-700 shrink-0" />
      <span>{compact ? 'DB Settings' : 'Database Settings'}</span>
    </button>
  );
}

interface ConnectSupabaseScreenProps {
  onContinuePreview: () => void;
  onOpenDatabaseSettings: () => void;
}

export function ConnectSupabaseScreen({
  onContinuePreview,
  onOpenDatabaseSettings,
}: ConnectSupabaseScreenProps) {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-900">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap">
              Cliniva
            </span>
            <span className="text-slate-300" aria-hidden="true">
              /
            </span>
            <span className="text-sm text-slate-600 truncate">Database Setup</span>
          </div>

          <DatabaseSettingsButton onClick={onOpenDatabaseSettings} />
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-lg">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-7 pt-7 pb-5 border-b border-slate-100">
              <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 mb-4">
                <KeyRound className="w-5 h-5" />
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
                Connect Supabase
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Paste your Supabase Project URL and Anon Public Key below to enable clinic sign-up,
                doctor onboarding, and live multi-tenant storage. Keys are saved in your browser's{' '}
                <code className="font-mono text-xs text-slate-800">localStorage</code>.
              </p>
            </div>

            <div className="px-7 py-6">
              <SupabaseConfigForm />
            </div>

            <div className="px-7 py-4 bg-slate-50 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                Want to explore the interface first?
              </p>
              <button
                type="button"
                onClick={onContinuePreview}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-800 hover:text-teal-950 whitespace-nowrap cursor-pointer"
              >
                <span>Open Landing Page</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <p className="mt-4 text-center text-xs text-slate-500 leading-relaxed">
            Make sure you have run <code className="font-mono text-slate-700">supabase/schema.sql</code>{' '}
            in your Supabase SQL Editor to create the clinic tables and Row Level Security policies.
          </p>
        </div>
      </main>
    </div>
  );
}

interface DatabaseSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function DatabaseSettingsModal({ isOpen, onClose }: DatabaseSettingsModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="db-settings-heading"
    >
      <div className="relative w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
        <div className="flex items-start justify-between px-7 pt-6 pb-5 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0 mt-0.5">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="db-settings-heading"
                className="font-display text-lg font-bold tracking-tight text-slate-900"
              >
                Database Settings
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {isSupabaseConfigured
                  ? 'Update your Supabase Project URL or Anon Public Key anytime.'
                  : 'Connect your Supabase project to persist clinic accounts and doctor profiles.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close database settings"
            className="p-2 -mr-2 -mt-1 text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-7 py-6">
          <SupabaseConfigForm onCancel={onClose} cancelLabel="Close" />
        </div>
      </div>
    </div>
  );
}
