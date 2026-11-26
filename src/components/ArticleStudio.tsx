import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  FileAudio,
  Globe,
  Loader2,
  Lock,
  MessageCircle,
  Mic,
  Send,
  Share2,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import { getPlanById } from '../data/plans';
import {
  buildWhatsAppLink,
  generateSocialRepurposingPack,
  loadLocalArticles,
  saveLocalArticles,
} from '../lib/clinicStore';
import { getApiHeaders } from '../lib/supabase';
import type {
  ArticleWorkflowStatus,
  DoctorArticle,
  DoctorProfile,
  PlanTier,
  RegionComplianceProfile,
  Tenant,
} from '../types/database';

interface ArticleStudioProps {
  tenant: Tenant;
  doctorProfile: DoctorProfile;
  planTier: PlanTier;
  articlesLimit: number;
  onOpenPublicProfile: (slug: string) => void;
  onUpgradePlan: (tier: PlanTier) => Promise<void>;
}

const COMPLIANCE_PROFILES: Array<{
  id: RegionComplianceProfile;
  label: string;
  regionHint: string;
  defaultCountry: string;
}> = [
  {
    id: 'IN_NMC',
    label: 'IN_NMC (India NMC Ethics)',
    regionHint: 'Zero superlatives, zero guaranteed cures, strictly educational public-health tone',
    defaultCountry: 'India',
  },
  {
    id: 'US_HIPAA_FTC',
    label: 'US_HIPAA_FTC (United States)',
    regionHint: 'Clear educational disclaimers, evidence-aligned language, no unsubstantiated efficacy claims',
    defaultCountry: 'United States',
  },
  {
    id: 'GLOBAL',
    label: 'GLOBAL (Ethical Standards)',
    regionHint: 'International medical communication standards with zero guaranteed-outcome claims',
    defaultCountry: 'United Kingdom',
  },
];

function articleToMarkdown(article: DoctorArticle): string {
  const lines: string[] = [];
  lines.push(`# ${article.title}`);
  lines.push('');
  lines.push(`> Meta Description: ${article.meta_description}`);
  lines.push(
    `> Author: ${article.doctor_name} · ${article.city}, ${article.country} · Profile: ${article.region_compliance_profile}`
  );
  lines.push('');
  lines.push(article.intro);
  lines.push('');

  for (const sec of article.sections) {
    lines.push(`## ${sec.heading}`);
    lines.push('');
    for (const para of sec.paragraphs) {
      lines.push(para);
      lines.push('');
    }
    if (sec.bullets && sec.bullets.length > 0) {
      for (const b of sec.bullets) {
        lines.push(`- ${b}`);
      }
      lines.push('');
    }
  }

  lines.push(`## ${article.when_to_see_doctor.heading || 'When to See a Doctor'}`);
  lines.push('');
  lines.push(article.when_to_see_doctor.summary);
  lines.push('');
  for (const flag of article.when_to_see_doctor.red_flags ?? []) {
    lines.push(`- ${flag}`);
  }
  lines.push('');

  lines.push('## Frequently Asked Questions');
  lines.push('');
  for (const faq of article.faqs) {
    lines.push(`### ${faq.question}`);
    lines.push(faq.answer);
    lines.push('');
  }

  lines.push('---');
  lines.push(`*Medical Disclaimer: ${article.disclaimer}*`);
  return lines.join('\n');
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Unable to read audio file.'));
    reader.readAsDataURL(blob);
  });
}

function mergeArticleLists(local: DoctorArticle[], remote: DoctorArticle[]): DoctorArticle[] {
  const byId = new Map<string, DoctorArticle>();
  for (const item of local) byId.set(item.id, item);
  for (const item of remote) {
    const existing = byId.get(item.id);
    byId.set(item.id, existing ? { ...existing, ...item } : item);
  }
  return Array.from(byId.values()).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

function formatStatusLabel(status: ArticleWorkflowStatus): string {
  if (status === 'published') return 'Published';
  if (status === 'awaiting_doctor_approval') return 'Awaiting Doctor Approval';
  return 'Draft';
}

export function ArticleStudio({
  tenant,
  doctorProfile,
  planTier,
  articlesLimit,
  onOpenPublicProfile,
  onUpgradePlan,
}: ArticleStudioProps) {
  const activePlan = getPlanById(planTier);
  const isElite = activePlan.hasHumanSeoQueue && activePlan.hasSocialRepurposing;

  const defaultProfile: RegionComplianceProfile =
    doctorProfile.currency === 'USD' ? 'US_HIPAA_FTC' : 'IN_NMC';
  const defaultCountry = doctorProfile.currency === 'USD' ? 'United States' : 'India';

  const [studioMode, setStudioMode] = useState<'composer' | 'seo_assistant'>('composer');
  const [statusFilter, setStatusFilter] = useState<'all' | ArticleWorkflowStatus>('all');
  const [complianceProfile, setComplianceProfile] =
    useState<RegionComplianceProfile>(defaultProfile);
  const [country, setCountry] = useState<string>(defaultCountry);
  const [clinicalNotes, setClinicalNotes] = useState<string>('');

  // Elite Human SEO Assistant Queue State
  const [assistantTopic, setAssistantTopic] = useState<string>('');
  const [assistantKeywords, setAssistantKeywords] = useState<string>('');
  const [assistantNotes, setAssistantNotes] = useState<string>('');
  const [assistantSubmitting, setAssistantSubmitting] = useState<boolean>(false);
  const [assistantNotice, setAssistantNotice] = useState<string | null>(null);

  // Social Repurposing Tab State
  const [socialChannel, setSocialChannel] = useState<'whatsapp' | 'linkedin' | 'instagram'>(
    'whatsapp'
  );
  const [copiedSocialChannel, setCopiedSocialChannel] = useState<string | null>(null);

  // Audio Voice Note State
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioFileName, setAudioFileName] = useState<string | null>(null);
  const [audioMimeType, setAudioMimeType] = useState<string | null>(null);
  const [audioBase64, setAudioBase64] = useState<string | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Articles List & Active Reader State
  const [articles, setArticles] = useState<DoctorArticle[]>(() => loadLocalArticles(tenant.id));
  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(
    () => loadLocalArticles(tenant.id)[0]?.id ?? null
  );
  const [generating, setGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedArticleId, setCopiedArticleId] = useState<string | null>(null);
  const [showPromptInspector, setShowPromptInspector] = useState(false);

  const loadArticles = useCallback(async () => {
    const local = loadLocalArticles(tenant.id);
    if (local.length > 0) {
      setArticles(local);
      setSelectedArticleId((prev) => prev ?? local[0]?.id ?? null);
    }

    try {
      const res = await fetch(`/api/articles/${encodeURIComponent(tenant.id)}`, {
        headers: await getApiHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      const remote: DoctorArticle[] = data.articles ?? [];
      const merged = mergeArticleLists(local, remote);
      saveLocalArticles(tenant.id, merged);
      setArticles(merged);
      setSelectedArticleId((prev) => prev ?? merged[0]?.id ?? null);
    } catch {
      // keep local articles if server is restarting
    }
  }, [tenant.id]);

  useEffect(() => {
    void loadArticles();
  }, [loadArticles]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    };
  }, [audioPreviewUrl]);

  // Enforce monthly quota (articles created in current calendar month)
  const articlesThisMonthCount = useMemo(() => {
    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return articles.filter((a) => (a.created_at || '').startsWith(ym)).length;
  }, [articles]);

  const isQuotaReached = articlesThisMonthCount >= articlesLimit;

  const awaitingApprovalCount = useMemo(
    () => articles.filter((a) => a.status === 'awaiting_doctor_approval').length,
    [articles]
  );

  const filteredArticles = useMemo(
    () => (statusFilter === 'all' ? articles : articles.filter((a) => a.status === statusFilter)),
    [articles, statusFilter]
  );

  const selectedArticle = useMemo(
    () =>
      filteredArticles.find((a) => a.id === selectedArticleId) ??
      articles.find((a) => a.id === selectedArticleId) ??
      filteredArticles[0] ??
      articles[0] ??
      null,
    [articles, filteredArticles, selectedArticleId]
  );

  const publicProfileUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/doctor/${doctorProfile.public_slug}`
      : `/doctor/${doctorProfile.public_slug}`;

  const socialPack = useMemo(() => {
    if (!selectedArticle || selectedArticle.status !== 'published') return null;
    return generateSocialRepurposingPack({
      article: selectedArticle,
      doctorProfile,
      clinicName: tenant.clinic_name,
      publicUrl: publicProfileUrl,
    });
  }, [selectedArticle, doctorProfile, tenant.clinic_name, publicProfileUrl]);

  const compiledEditorPrompt = useMemo(() => {
    return `You are a senior medical editor assisting ${doctorProfile.full_name} (${doctorProfile.qualifications}, ${doctorProfile.specialty}, practicing in ${doctorProfile.city}, ${country}).
Transform the attached voice note / clinical notes into a clear, patient-friendly, SEO-structured educational health article.

REGIONAL COMPLIANCE PROFILE: ${complianceProfile}
- If IN_NMC: Strictly follow National Medical Commission (NMC) ethical guidelines. NEVER use superlatives or superiority claims ("best doctor", "top clinic", "#1 specialist"), NEVER guarantee cures ("100% cure", "permanent relief"), and NEVER use fear-mongering or direct patient solicitation. Keep tone strictly educational and public-health oriented.
- If US_HIPAA_FTC: Include clear educational disclaimers, avoid unsubstantiated clinical efficacy claims, and maintain neutral, evidence-aligned patient education language.
- If GLOBAL: Maintain ethical medical communication standards with zero guaranteed-outcome claims.

CONTENT & SEO STRUCTURE:
1. Preserve the doctor's authentic clinical insights and real-world takeaways from the audio/notes—do not replace them with generic filler.
2. Write at an accessible 8th-grade reading level using clear H2 subheadings, bullet points, and short paragraphs (650–900 words).
3. Include a "When to See a Doctor" section and 3–4 patient FAQs tailored to ${doctorProfile.city} / local context.
4. Always append a neutral medical disclaimer noting that the article is for educational purposes and does not replace an in-person consultation.`;
  }, [doctorProfile, country, complianceProfile]);

  const clearAudio = () => {
    if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    setAudioFileName(null);
    setAudioMimeType(null);
    setAudioBase64(null);
    setAudioPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleStartRecording = async () => {
    setErrorMessage(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMessage(
        'Microphone recording is not available in this browser context. You can upload an audio file or type clinical notes below.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size > 8 * 1024 * 1024) {
          setErrorMessage('Recorded voice note exceeds 8 MB. Please record a shorter clip.');
          return;
        }
        const b64 = await blobToBase64(blob);
        if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
        setAudioPreviewUrl(URL.createObjectURL(blob));
        setAudioBase64(b64);
        setAudioMimeType(mimeType);
        setAudioFileName(`voice-note-${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.webm`);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setErrorMessage(
        'Microphone permission was denied. You can upload an audio file or paste clinical notes instead.'
      );
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    setErrorMessage(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 8 * 1024 * 1024) {
      setErrorMessage('Audio file must be smaller than 8 MB.');
      return;
    }

    try {
      const b64 = await blobToBase64(file);
      if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
      setAudioPreviewUrl(URL.createObjectURL(file));
      setAudioBase64(b64);
      setAudioMimeType(file.type || 'audio/mpeg');
      setAudioFileName(file.name);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to process audio file.');
    }
  };

  const loadSampleClinicalNotes = () => {
    setClinicalNotes(
      `Seeing a lot of working adults in ${doctorProfile.city} coming into my ${doctorProfile.specialty} clinic lately with late-evening meal habits, poor sleep, and skipped morning blood-pressure or routine follow-ups. Key clinical takeaways to share with patients:
- Explain why tracking morning readings for 7 days in a notebook before a visit helps us make much safer medication adjustments than a single rushed clinic reading.
- Emphasize practical local habits: brisk 30-minute walk before 8 AM or after dinner, reducing hidden sodium in restaurant lunches and packaged snacks, and staying well-hydrated in humid/warm weather.
- Clarify that stopping prescribed tablets abruptly just because a person feels fine can trigger rebound spikes.
- Red flags that should never wait: sudden severe chest tightness, shortness of breath at rest, slurred speech, fainting, or sudden vision changes.`
    );
  };

  const handleGenerateArticle = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (isQuotaReached) {
      setErrorMessage(
        `Monthly quota reached (${articlesThisMonthCount}/${articlesLimit} articles on ${activePlan.name}). Upgrade your plan to draft additional guides this month.`
      );
      return;
    }

    if (!audioBase64 && !clinicalNotes.trim()) {
      setErrorMessage('Record/upload a voice note or enter clinical notes before generating.');
      return;
    }

    setGenerating(true);
    try {
      const res = await fetch('/api/articles/generate', {
        method: 'POST',
        headers: {
          ...(await getApiHeaders()),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tenantId: tenant.id,
          doctorProfileId: doctorProfile.id,
          doctorName: doctorProfile.full_name,
          doctorSlug: doctorProfile.public_slug,
          qualifications: doctorProfile.qualifications,
          specialty: doctorProfile.specialty,
          city: doctorProfile.city,
          country: country.trim() || defaultCountry,
          regionComplianceProfile: complianceProfile,
          clinicalNotes: clinicalNotes.trim() || undefined,
          audioBase64: audioBase64 || undefined,
          audioMimeType: audioMimeType || undefined,
        }),
      });

      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || 'Could not generate educational article.');
      }

      const nextList = mergeArticleLists(articles, payload.articles ?? [payload.article]);
      saveLocalArticles(tenant.id, nextList);
      setArticles(nextList);
      setSelectedArticleId(payload.article.id);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to generate educational health article.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmitAssistantDraft = async (e: FormEvent) => {
    e.preventDefault();
    setAssistantNotice(null);
    setErrorMessage(null);

    if (isQuotaReached) {
      setErrorMessage(
        `Monthly quota reached (${articlesThisMonthCount}/${articlesLimit} articles).`
      );
      return;
    }
    if (!assistantTopic.trim()) {
      setErrorMessage('Enter an article topic headline for the Human SEO Assistant to prepare.');
      return;
    }

    setAssistantSubmitting(true);
    try {
      const res = await fetch('/api/articles/assistant-submit', {
        method: 'POST',
        headers: {
          ...(await getApiHeaders()),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          tenantId: tenant.id,
          doctorProfileId: doctorProfile.id,
          doctorName: doctorProfile.full_name,
          doctorSlug: doctorProfile.public_slug,
          qualifications: doctorProfile.qualifications,
          specialty: doctorProfile.specialty,
          city: doctorProfile.city,
          country: country.trim() || defaultCountry,
          regionComplianceProfile: complianceProfile,
          topicTitle: assistantTopic.trim(),
          targetKeywords: assistantKeywords.trim(),
          assistantNotes:
            assistantNotes.trim() ||
            `Prepared for ${doctorProfile.city} local patient search intent and verified against ${complianceProfile} ethical guidelines.`,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || 'Could not prepare SEO Assistant draft.');
      }

      const nextList = mergeArticleLists(articles, payload.articles ?? [payload.article]);
      saveLocalArticles(tenant.id, nextList);
      setArticles(nextList);
      setSelectedArticleId(payload.article.id);
      setStatusFilter('awaiting_doctor_approval');
      setAssistantTopic('');
      setAssistantKeywords('');
      setAssistantNotes('');
      setAssistantNotice(
        `Draft "${payload.article.title}" submitted to Awaiting Doctor Approval for ${doctorProfile.full_name}'s 1-click sign-off.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not submit assistant draft.'
      );
    } finally {
      setAssistantSubmitting(false);
    }
  };

  const handleTransitionStatus = async (
    article: DoctorArticle,
    nextStatus: ArticleWorkflowStatus
  ) => {
    const approvalMeta =
      nextStatus === 'published'
        ? {
            doctor_approved_at: new Date().toISOString(),
            doctor_approved_by: doctorProfile.full_name,
          }
        : {};

    // Optimistic local update + persistence
    const optimistic = articles.map((a) =>
      a.id === article.id ? { ...a, status: nextStatus, ...approvalMeta } : a
    );
    saveLocalArticles(tenant.id, optimistic);
    setArticles(optimistic);

    try {
      const res = await fetch(
        `/api/articles/${encodeURIComponent(tenant.id)}/${encodeURIComponent(article.id)}/status`,
        {
          method: 'PATCH',
          headers: {
            ...(await getApiHeaders()),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            status: nextStatus,
            approvedBy: nextStatus === 'published' ? doctorProfile.full_name : undefined,
          }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        if (data.article) {
          const synced = optimistic.map((a) =>
            a.id === article.id ? { ...a, ...data.article } : a
          );
          saveLocalArticles(tenant.id, synced);
          setArticles(synced);
        }
      }
    } catch {
      // keep optimistic local state
    }
  };

  const handleDeleteArticle = async (articleId: string) => {
    const filtered = articles.filter((a) => a.id !== articleId);
    saveLocalArticles(tenant.id, filtered);
    setArticles(filtered);
    if (selectedArticleId === articleId) {
      setSelectedArticleId(filtered[0]?.id ?? null);
    }
    try {
      await fetch(
        `/api/articles/${encodeURIComponent(tenant.id)}/${encodeURIComponent(articleId)}`,
        { method: 'DELETE', headers: await getApiHeaders() }
      );
    } catch {
      // ignore
    }
  };

  const handleCopyMarkdown = async (article: DoctorArticle) => {
    try {
      await navigator.clipboard.writeText(articleToMarkdown(article));
      setCopiedArticleId(article.id);
      window.setTimeout(() => setCopiedArticleId(null), 2000);
    } catch {
      setCopiedArticleId(null);
    }
  };

  const handleCopySocialSnippet = async (channel: 'whatsapp' | 'linkedin' | 'instagram', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSocialChannel(channel);
      window.setTimeout(() => setCopiedSocialChannel(null), 2000);
    } catch {
      setCopiedSocialChannel(null);
    }
  };

  const formatTimer = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  const nextUpgradeTier: PlanTier =
    planTier === 'starter' ? 'growth' : planTier === 'growth' ? 'pro' : 'elite';

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Patient Education &amp; Editorial Studio
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            3-stage verified workflow: <strong>Draft</strong> →{' '}
            <strong>Awaiting Doctor Approval</strong> → <strong>Published</strong> on{' '}
            <span className="font-mono text-xs text-slate-800">
              /doctor/{doctorProfile.public_slug}
            </span>{' '}
            &amp; <span className="font-mono text-xs text-slate-800">/directory</span>.
          </p>
        </div>

        {/* Workspace Switcher: Doctor Composer vs Elite Human SEO Assistant Queue */}
        <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setStudioMode('composer')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              studioMode === 'composer'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Doctor AI Co-Pilot
          </button>
          <button
            type="button"
            onClick={() => setStudioMode('seo_assistant')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              studioMode === 'seo_assistant'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {!isElite && <Lock className="w-3 h-3 text-slate-400" />}
            <span>Human SEO Assistant Queue</span>
            {awaitingApprovalCount > 0 && (
              <span className="font-mono text-[11px] text-amber-700 tabular-nums">
                ({awaitingApprovalCount})
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Monthly Quota Enforcement Banner */}
      <div
        className={`px-5 py-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-xs ${
          isQuotaReached
            ? 'bg-amber-50 border-amber-200 text-amber-950'
            : 'bg-white border-slate-200 text-slate-600'
        }`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Monthly Authority Article Quota ({activePlan.name} Plan):{' '}
            <strong className="font-mono text-slate-900 tabular-nums">
              {articlesThisMonthCount} / {articlesLimit} used this month
            </strong>
          </span>
          {awaitingApprovalCount > 0 && (
            <>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <button
                type="button"
                onClick={() => setStatusFilter('awaiting_doctor_approval')}
                className="font-semibold text-amber-800 hover:underline cursor-pointer"
              >
                {awaitingApprovalCount} awaiting doctor approval
              </button>
            </>
          )}
        </div>

        {planTier !== 'elite' && (
          <button
            type="button"
            onClick={() => void onUpgradePlan(nextUpgradeTier)}
            className="font-semibold text-teal-800 hover:underline whitespace-nowrap cursor-pointer"
          >
            Upgrade to {getPlanById(nextUpgradeTier).name} (
            {getPlanById(nextUpgradeTier).articlesLimit} articles/mo) →
          </button>
        )}
      </div>

      {/* Mode A: Doctor Voice-to-Article Composer */}
      {studioMode === 'composer' && (
        <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7">
          <form onSubmit={handleGenerateArticle} className="space-y-6">
            {/* Regional Compliance Profile & Country Row */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-end">
              <div className="lg:col-span-8">
                <span className="block text-xs font-medium text-slate-700 mb-2">
                  Regional Compliance Profile
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {COMPLIANCE_PROFILES.map((prof) => {
                    const isSelected = complianceProfile === prof.id;
                    return (
                      <button
                        key={prof.id}
                        type="button"
                        onClick={() => {
                          setComplianceProfile(prof.id);
                          setCountry(prof.defaultCountry);
                        }}
                        className={`text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <p className="font-mono text-xs font-medium">{prof.id}</p>
                        <p
                          className={`text-[11px] mt-0.5 truncate ${
                            isSelected ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          {prof.id === 'IN_NMC'
                            ? 'India NMC Ethics'
                            : prof.id === 'US_HIPAA_FTC'
                              ? 'US HIPAA & FTC'
                              : 'Global Standards'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-4">
                <label
                  htmlFor="article-country"
                  className="block text-xs font-medium text-slate-700 mb-2"
                >
                  Country ({doctorProfile.city})
                </label>
                <input
                  id="article-country"
                  type="text"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="India"
                  className="w-full h-[54px] px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
                />
              </div>
            </div>

            <p className="text-xs text-slate-500">
              Active guardrail:{' '}
              <span className="text-slate-700 font-medium">
                {COMPLIANCE_PROFILES.find((p) => p.id === complianceProfile)?.regionHint}
              </span>
            </p>

            {/* Voice Note Recording / Audio Upload */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">Doctor Voice Note (Optional)</p>
                  <p className="text-xs text-slate-500">
                    Transcribed server-side via Gemini Speech before editorial drafting.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {!isRecording ? (
                    <button
                      type="button"
                      onClick={handleStartRecording}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      <span>Record Voice Note</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleStopRecording}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span className="font-mono tabular-nums">
                        Stop ({formatTimer(recordingSeconds)})
                      </span>
                    </button>
                  )}

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="audio/*"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Audio</span>
                  </button>
                </div>
              </div>

              {audioPreviewUrl && (
                <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-slate-700 min-w-0">
                    <FileAudio className="w-4 h-4 text-teal-700 shrink-0" />
                    <span className="font-mono truncate">{audioFileName}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <audio controls src={audioPreviewUrl} className="h-8 max-w-[240px]" />
                    <button
                      type="button"
                      onClick={clearAudio}
                      aria-label="Remove attached audio"
                      className="p-1.5 text-slate-500 hover:text-red-700 rounded-md cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Clinical Notes Input */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="clinical-notes-input"
                  className="block text-sm font-medium text-slate-700"
                >
                  Clinical Notes / Real-World Patient Takeaways
                </label>
                <button
                  type="button"
                  onClick={loadSampleClinicalNotes}
                  className="text-xs font-medium text-teal-800 hover:underline cursor-pointer"
                >
                  Load Sample Dictation
                </button>
              </div>
              <textarea
                id="clinical-notes-input"
                rows={5}
                value={clinicalNotes}
                onChange={(e) => setClinicalNotes(e.target.value)}
                placeholder={`Paste rough clinical bullets, patient patterns you see in ${doctorProfile.city}, or key advice to preserve verbatim…`}
                className="w-full px-3.5 py-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl placeholder:text-slate-400 focus:outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15"
              />
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
              >
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <p className="text-xs text-slate-500">
                New articles start as <strong>Draft</strong> and require explicit doctor sign-off
                before publishing.
              </p>
              <button
                type="submit"
                disabled={generating || isQuotaReached}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {generating && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {isQuotaReached
                    ? `Quota Reached (${articlesLimit}/${articlesLimit})`
                    : generating
                      ? 'Drafting Compliant Article…'
                      : 'Generate Draft Article'}
                </span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Mode B: Elite Tier Human SEO Assistant Queue */}
      {studioMode === 'seo_assistant' && (
        <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 space-y-6">
          {!isElite ? (
            <div className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
              <div className="space-y-2 max-w-2xl">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <Lock className="w-4 h-4 text-amber-600" />
                  <span>Elite Plan Exclusive — Dedicated Human SEO Content Assistant</span>
                </div>
                <h2 className="font-display text-xl font-bold text-slate-900">
                  Let your editorial assistant prepare SEO drafts for 1-click doctor approval.
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  On the <strong>Elite</strong> plan (12 articles/month), a dedicated human SEO
                  assistant researches local search topics in {doctorProfile.city}, formats compliant
                  patient education drafts, and submits them into your{' '}
                  <strong>Awaiting Doctor Approval</strong> queue alongside WhatsApp, LinkedIn, and
                  Instagram repurposing packs.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onUpgradePlan('elite')}
                className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer"
              >
                Switch to Elite Plan
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmitAssistantDraft} className="space-y-5">
              <div className="pb-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Human SEO Assistant Queue (Elite)
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Prepare and optimize an educational draft on behalf of{' '}
                    <strong>{doctorProfile.full_name}</strong> and submit it directly to{' '}
                    <strong>Awaiting Doctor Approval</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAssistantTopic(
                      `Seasonal ${doctorProfile.specialty} Checklist for Working Adults in ${doctorProfile.city}`
                    );
                    setAssistantKeywords(
                      `${doctorProfile.specialty.toLowerCase()} checkup ${doctorProfile.city.toLowerCase()}, preventive care tips, when to see a specialist`
                    );
                    setAssistantNotes(
                      `Optimized H2 headings for ${doctorProfile.city} patient queries; checked against ${complianceProfile} guidelines with zero promotional claims.`
                    );
                  }}
                  className="text-xs font-medium text-teal-800 hover:underline cursor-pointer"
                >
                  Fill Sample SEO Brief
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label
                    htmlFor="assistant-topic"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Prepared Article Title / Topic
                  </label>
                  <input
                    id="assistant-topic"
                    type="text"
                    required
                    value={assistantTopic}
                    onChange={(e) => setAssistantTopic(e.target.value)}
                    placeholder={`e.g., Managing Early Morning Blood Pressure Spikes in ${doctorProfile.city}`}
                    className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div className="md:col-span-2">
                  <label
                    htmlFor="assistant-keywords"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Target Local Search Keywords ({doctorProfile.city})
                  </label>
                  <input
                    id="assistant-keywords"
                    type="text"
                    value={assistantKeywords}
                    onChange={(e) => setAssistantKeywords(e.target.value)}
                    placeholder={`e.g., ${doctorProfile.specialty.toLowerCase()} clinic ${doctorProfile.city}, preventive health guide`}
                    className="w-full h-10 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div className="md:col-span-2">
                  <label
                    htmlFor="assistant-notes"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Editorial Notes for Doctor Sign-Off
                  </label>
                  <textarea
                    id="assistant-notes"
                    rows={3}
                    value={assistantNotes}
                    onChange={(e) => setAssistantNotes(e.target.value)}
                    placeholder="Summarize SEO structure, local FAQs covered, and any clinical details you want the doctor to double-check…"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 resize-none"
                  />
                </div>
              </div>

              {assistantNotice && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 p-3.5 rounded-lg bg-teal-50 border border-teal-200 text-xs text-teal-900"
                >
                  <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                  <span>{assistantNotice}</span>
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-500">
                  Drafts prepared here are never auto-published—they enter{' '}
                  <strong>Awaiting Doctor Approval</strong> for 1-click medical sign-off.
                </p>
                <button
                  type="submit"
                  disabled={assistantSubmitting || isQuotaReached}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  {assistantSubmitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {assistantSubmitting
                      ? 'Preparing SEO Draft…'
                      : 'Prepare & Submit for Doctor Approval'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* 3-Stage Editorial Pipeline & Article Reader */}
      {articles.length > 0 && (
        <div className="space-y-4">
          {/* Pipeline Status Filter Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              {(
                [
                  { id: 'all', label: `All (${articles.length})` },
                  {
                    id: 'draft',
                    label: `Draft (${articles.filter((a) => a.status === 'draft').length})`,
                  },
                  {
                    id: 'awaiting_doctor_approval',
                    label: `Awaiting Doctor Approval (${awaitingApprovalCount})`,
                  },
                  {
                    id: 'published',
                    label: `Published (${articles.filter((a) => a.status === 'published').length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 4 Cols: Saved Articles List */}
            <aside className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Editorial Pipeline
                </h2>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  {filteredArticles.length} shown
                </span>
              </div>
              {filteredArticles.length === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-slate-500">
                  No articles in this stage.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredArticles.map((item) => {
                    const isSelected = selectedArticle?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedArticleId(item.id)}
                        className={`w-full text-left px-5 py-4 transition-colors cursor-pointer ${
                          isSelected ? 'bg-slate-50' : 'bg-white hover:bg-slate-50/70'
                        }`}
                      >
                        <p className="text-sm font-semibold text-slate-900 line-clamp-2">
                          {item.title}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                          <span
                            className={`font-medium ${
                              item.status === 'published'
                                ? 'text-teal-800'
                                : item.status === 'awaiting_doctor_approval'
                                  ? 'text-amber-800'
                                  : 'text-slate-600'
                            }`}
                          >
                            {formatStatusLabel(item.status)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{item.word_count} words</span>
                          {item.author_source === 'seo_assistant' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-700 font-medium">SEO Assistant</span>
                            </>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </aside>

            {/* Right 8 Cols: Selected Article Preview, Doctor Approval Sign-Off & Social Repurposing */}
            {selectedArticle && (
              <article className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 overflow-hidden">
                {/* Action Toolbar */}
                <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                    <span
                      className={`font-semibold ${
                        selectedArticle.status === 'published'
                          ? 'text-teal-800'
                          : selectedArticle.status === 'awaiting_doctor_approval'
                            ? 'text-amber-800'
                            : 'text-slate-700'
                      }`}
                    >
                      {formatStatusLabel(selectedArticle.status)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono font-medium text-slate-900">
                      {selectedArticle.region_compliance_profile}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {selectedArticle.word_count} words
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyMarkdown(selectedArticle)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {copiedArticleId === selectedArticle.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-teal-700" />
                          <span>Copied MD</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Markdown</span>
                        </>
                      )}
                    </button>

                    {selectedArticle.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleTransitionStatus(selectedArticle, 'awaiting_doctor_approval')
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>Send for Approval</span>
                      </button>
                    )}

                    {selectedArticle.status !== 'published' ? (
                      <button
                        type="button"
                        onClick={() => void handleTransitionStatus(selectedArticle, 'published')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-teal-700 text-white hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Medically Reviewed &amp; Publish</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleTransitionStatus(selectedArticle, 'draft')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-200 text-slate-800 hover:bg-slate-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Unpublish to Draft</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDeleteArticle(selectedArticle.id)}
                      aria-label="Delete article"
                      className="p-1.5 text-slate-400 hover:text-red-700 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="p-6 sm:p-8 space-y-6">
                  {/* Stage 2 Callout: Awaiting Explicit Doctor Approval Sign-Off */}
                  {selectedArticle.status === 'awaiting_doctor_approval' && (
                    <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <p className="text-xs font-semibold text-amber-950 inline-flex items-center gap-1.5">
                            <ShieldCheck className="w-4 h-4 text-amber-700" />
                            <span>Awaiting Doctor Medical Sign-Off</span>
                          </p>
                          <p className="text-xs text-amber-900 leading-relaxed">
                            {selectedArticle.author_source === 'seo_assistant'
                              ? 'Prepared by your Human SEO Content Assistant. '
                              : ''}
                            Verify clinical accuracy below and click{' '}
                            <strong>Medically Reviewed &amp; Publish</strong> to make it live on your
                            profile and the public Patient Directory.
                          </p>
                          {selectedArticle.seo_assistant_notes && (
                            <p className="text-xs text-amber-950/90 pt-1">
                              <strong>Assistant Note:</strong> {selectedArticle.seo_assistant_notes}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleTransitionStatus(selectedArticle, 'published')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Medically Reviewed &amp; Publish</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTransitionStatus(selectedArticle, 'draft')}
                            className="px-3 py-2 text-xs font-medium text-amber-900 bg-white hover:bg-amber-100 border border-amber-300 rounded-lg whitespace-nowrap cursor-pointer"
                          >
                            Return to Draft
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Stage 3 Callout: Published & Medically Signed Off */}
                  {selectedArticle.status === 'published' && (
                    <div className="px-4 py-3 rounded-xl bg-teal-50 border border-teal-200 flex flex-wrap items-center justify-between gap-2 text-xs text-teal-900">
                      <span className="inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
                        <span>
                          Medically reviewed by{' '}
                          <strong>
                            {selectedArticle.doctor_approved_by || doctorProfile.full_name}
                          </strong>{' '}
                          · Live on your doctor profile &amp; /directory.
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenPublicProfile(doctorProfile.public_slug)}
                        className="font-semibold underline cursor-pointer"
                      >
                        View on /doctor/{doctorProfile.public_slug}
                      </button>
                    </div>
                  )}

                  {/* Elite Tier Repurpose for Social & WhatsApp Panel (for Published Articles) */}
                  {selectedArticle.status === 'published' && (
                    <section className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50/70">
                      <div className="px-4 py-3 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <Share2 className="w-4 h-4 text-teal-700" />
                          <h3 className="font-display text-sm font-semibold text-slate-900">
                            Repurpose for Social &amp; WhatsApp
                          </h3>
                        </div>

                        {isElite ? (
                          <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
                            {(
                              [
                                { id: 'whatsapp', label: 'WhatsApp Broadcast' },
                                { id: 'linkedin', label: 'LinkedIn' },
                                { id: 'instagram', label: 'Instagram' },
                              ] as const
                            ).map((tab) => (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => setSocialChannel(tab.id)}
                                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                                  socialChannel === tab.id
                                    ? 'bg-white text-slate-900 shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {tab.label}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void onUpgradePlan('elite')}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:underline cursor-pointer"
                          >
                            <Lock className="w-3 h-3" />
                            <span>Unlock on Elite Plan</span>
                          </button>
                        )}
                      </div>

                      {isElite && socialPack ? (
                        <div className="p-4 space-y-3">
                          <pre className="p-3.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-800 whitespace-pre-wrap font-sans leading-relaxed">
                            {socialPack[socialChannel]}
                          </pre>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-500">
                              Pre-formatted with educational disclaimer &amp; your /doctor/
                              {doctorProfile.public_slug} booking link.
                            </span>
                            <div className="flex items-center gap-2">
                              {socialChannel === 'whatsapp' && (
                                <a
                                  href={buildWhatsAppLink({
                                    message: socialPack.whatsapp,
                                  })}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg whitespace-nowrap"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>Open in WhatsApp</span>
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopySocialSnippet(
                                    socialChannel,
                                    socialPack[socialChannel]
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap cursor-pointer"
                              >
                                {copiedSocialChannel === socialChannel ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-teal-300" />
                                    <span>Copied Snippet</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Copy Snippet</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="p-4 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-3">
                          <span>
                            Generate ready-to-copy WhatsApp Broadcast, LinkedIn, and Instagram
                            carousel snippets from every published guide on the Elite plan.
                          </span>
                          <button
                            type="button"
                            onClick={() => void onUpgradePlan('elite')}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap cursor-pointer"
                          >
                            Switch to Elite
                          </button>
                        </div>
                      )}
                    </section>
                  )}

                  {/* Regional Compliance Check Summary */}
                  {selectedArticle.compliance && (
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                      <p className="text-xs font-semibold text-slate-900">
                        Editorial &amp; Regional Compliance Verification
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {selectedArticle.compliance.checks.map((chk) => (
                          <div key={chk.label} className="flex items-start gap-2 text-xs">
                            {chk.passed ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" />
                            ) : (
                              <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                            )}
                            <div>
                              <p className="font-medium text-slate-800">{chk.label}</p>
                              <p className="text-slate-500">{chk.detail}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* SEO Meta Block */}
                  <div className="pb-5 border-b border-slate-100">
                    <p className="font-mono text-xs text-slate-500">/{selectedArticle.slug}</p>
                    <h2 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-slate-900 text-balance">
                      {selectedArticle.title}
                    </h2>
                    <p className="mt-2 text-xs text-slate-500">
                      <span className="font-medium text-slate-700">SEO Meta Description:</span>{' '}
                      {selectedArticle.meta_description}
                    </p>
                  </div>

                  {/* Voice Note Transcript (when audio was attached) */}
                  {selectedArticle.transcript && (
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                      <p className="font-semibold text-slate-900 mb-1">
                        Voice Note Transcript (Gemini Speech)
                      </p>
                      <p className="leading-relaxed whitespace-pre-wrap">
                        {selectedArticle.transcript}
                      </p>
                    </div>
                  )}

                  {/* Article Body */}
                  <div className="space-y-6 text-[15px] text-slate-700 leading-relaxed">
                    <p>{selectedArticle.intro}</p>

                    {selectedArticle.sections.map((section, idx) => (
                      <section key={`${section.heading}-${idx}`} className="space-y-3">
                        <h3 className="font-display text-lg font-semibold text-slate-900 pt-2">
                          {section.heading}
                        </h3>
                        {section.paragraphs.map((p, pIdx) => (
                          <p key={pIdx}>{p}</p>
                        ))}
                        {section.bullets && section.bullets.length > 0 && (
                          <ul className="list-disc pl-5 space-y-1.5 text-slate-700">
                            {section.bullets.map((b, bIdx) => (
                              <li key={bIdx}>{b}</li>
                            ))}
                          </ul>
                        )}
                      </section>
                    ))}

                    {/* When to See a Doctor */}
                    <section className="p-5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2.5">
                      <h3 className="font-display text-base font-semibold text-amber-950">
                        {selectedArticle.when_to_see_doctor.heading || 'When to See a Doctor'}
                      </h3>
                      <p className="text-sm text-amber-950/90">
                        {selectedArticle.when_to_see_doctor.summary}
                      </p>
                      {selectedArticle.when_to_see_doctor.red_flags.length > 0 && (
                        <ul className="list-disc pl-5 space-y-1 text-sm text-amber-950/90">
                          {selectedArticle.when_to_see_doctor.red_flags.map((rf, i) => (
                            <li key={i}>{rf}</li>
                          ))}
                        </ul>
                      )}
                    </section>

                    {/* Local Patient FAQs */}
                    <section className="space-y-3 pt-2">
                      <h3 className="font-display text-lg font-semibold text-slate-900">
                        Frequently Asked Questions ({selectedArticle.city})
                      </h3>
                      <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                        {selectedArticle.faqs.map((faq, idx) => (
                          <div key={idx} className="p-4 space-y-1.5">
                            <p className="font-display text-sm font-semibold text-slate-900">
                              {faq.question}
                            </p>
                            <p className="text-sm text-slate-600 leading-relaxed">{faq.answer}</p>
                          </div>
                        ))}
                      </div>
                    </section>

                    {/* Neutral Medical Disclaimer */}
                    <footer className="pt-5 border-t border-slate-200 text-xs text-slate-500 leading-relaxed">
                      <span className="font-semibold text-slate-700">Medical Disclaimer:</span>{' '}
                      {selectedArticle.disclaimer}
                    </footer>
                  </div>
                </div>
              </article>
            )}
          </div>
        </div>
      )}

      {/* Compiled Editorial System Prompt Inspector */}
      <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowPromptInspector((prev) => !prev)}
          className="w-full px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
        >
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Compiled Medical Editor Prompt Inspector
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Inspect the exact regional compliance prompt ({complianceProfile}) interpolated with{' '}
              {doctorProfile.full_name}’s credentials and {doctorProfile.city}, {country}.
            </p>
          </div>
          {showPromptInspector ? (
            <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
          )}
        </button>
        {showPromptInspector && (
          <div className="px-6 pb-6 pt-2 border-t border-slate-100">
            <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 font-mono text-xs leading-relaxed overflow-x-auto whitespace-pre-wrap">
              {compiledEditorPrompt}
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
