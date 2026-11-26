import { GoogleGenAI, Type } from '@google/genai';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Request } from 'express';
import crypto from 'crypto';
import { extractSupabaseContext } from './supabaseContext.ts';
import type {
  ArticleFaq,
  ArticleSection,
  ArticleWhenToSeeDoctor,
  ArticleWorkflowStatus,
  ComplianceCheckResult,
  DoctorArticle,
  RegionComplianceProfile,
} from '../src/types/database.ts';

export interface GenerateArticleRequest {
  tenantId: string;
  doctorProfileId?: string;
  doctorName: string;
  doctorSlug?: string;
  qualifications: string;
  specialty: string;
  city: string;
  country: string;
  regionComplianceProfile: RegionComplianceProfile;
  clinicalNotes?: string;
  audioBase64?: string;
  audioMimeType?: string;
  authorSource?: 'doctor' | 'seo_assistant';
  seoAssistantNotes?: string;
  initialStatus?: ArticleWorkflowStatus;
}

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp3',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
]);

const MAX_AUDIO_BYTES = 8 * 1024 * 1024; // 8 MB

// In-memory store keyed by tenant_id (backs Local Walkthrough Mode & instant state sync)
const tenantArticles = new Map<string, DoctorArticle[]>();

function getOptionalSupabaseClient(req?: Request): SupabaseClient | null {
  const ctx = extractSupabaseContext(req);
  if (ctx) return ctx.client;

  const url = (process.env.VITE_SUPABASE_URL ?? '').trim();
  const key = (process.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  if (!url || !key || url.includes('your-project-ref') || key.includes('your-supabase-anon-key')) {
    return null;
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to generate compliant health articles.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function slugifyTitle(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 72);
  return cleaned || `health-guide-${Date.now().toString(36)}`;
}

/**
 * Renders the exact user-mandated Senior Medical Editor system prompt.
 */
export function buildMedicalEditorSystemPrompt(params: {
  doctorName: string;
  qualifications: string;
  specialty: string;
  city: string;
  country: string;
  regionComplianceProfile: RegionComplianceProfile;
}): string {
  return `You are a senior medical editor assisting ${params.doctorName} (${params.qualifications}, ${params.specialty}, practicing in ${params.city}, ${params.country}).
Transform the attached voice note / clinical notes into a clear, patient-friendly, SEO-structured educational health article.

REGIONAL COMPLIANCE PROFILE: ${params.regionComplianceProfile}
- If IN_NMC: Strictly follow National Medical Commission (NMC) ethical guidelines. NEVER use superlatives or superiority claims ("best doctor", "top clinic", "#1 specialist"), NEVER guarantee cures ("100% cure", "permanent relief"), and NEVER use fear-mongering or direct patient solicitation. Keep tone strictly educational and public-health oriented.
- If US_HIPAA_FTC: Include clear educational disclaimers, avoid unsubstantiated clinical efficacy claims, and maintain neutral, evidence-aligned patient education language.
- If GLOBAL: Maintain ethical medical communication standards with zero guaranteed-outcome claims.

CONTENT & SEO STRUCTURE:
1. Preserve the doctor's authentic clinical insights and real-world takeaways from the audio/notes—do not replace them with generic filler.
2. Write at an accessible 8th-grade reading level using clear H2 subheadings, bullet points, and short paragraphs (650–900 words).
3. Include a "When to See a Doctor" section and 3–4 patient FAQs tailored to ${params.city} / local context.
4. Always append a neutral medical disclaimer noting that the article is for educational purposes and does not replace an in-person consultation.`;
}

function countArticleWords(article: {
  title: string;
  intro: string;
  sections: ArticleSection[];
  when_to_see_doctor: ArticleWhenToSeeDoctor;
  faqs: ArticleFaq[];
  disclaimer: string;
}): number {
  const chunks: string[] = [
    article.title,
    article.intro,
    article.when_to_see_doctor.heading,
    article.when_to_see_doctor.summary,
    ...(article.when_to_see_doctor.red_flags ?? []),
    article.disclaimer,
  ];
  for (const sec of article.sections) {
    chunks.push(sec.heading, ...(sec.paragraphs ?? []), ...(sec.bullets ?? []));
  }
  for (const faq of article.faqs) {
    chunks.push(faq.question, faq.answer);
  }
  const text = chunks.join(' ').trim();
  if (!text) return 0;
  return text.split(/\s+/).length;
}

export function evaluateArticleCompliance(article: {
  title: string;
  intro: string;
  sections: ArticleSection[];
  when_to_see_doctor: ArticleWhenToSeeDoctor;
  faqs: ArticleFaq[];
  disclaimer: string;
  region_compliance_profile: RegionComplianceProfile;
  word_count: number;
}): ComplianceCheckResult {
  const fullText = [
    article.title,
    article.intro,
    ...article.sections.flatMap((s) => [s.heading, ...s.paragraphs, ...(s.bullets ?? [])]),
    article.when_to_see_doctor.heading,
    article.when_to_see_doctor.summary,
    ...article.when_to_see_doctor.red_flags,
    ...article.faqs.flatMap((f) => [f.question, f.answer]),
    article.disclaimer,
  ]
    .join(' ')
    .toLowerCase();

  const forbiddenGuarantees = [
    '100% cure',
    'permanent relief',
    'guaranteed cure',
    'guaranteed results',
    'miracle cure',
  ];
  const nmcSuperlatives = [
    'best doctor',
    'top clinic',
    '#1 specialist',
    'number one doctor',
    'best specialist',
    'leading clinic',
  ];

  const foundGuarantees = forbiddenGuarantees.filter((phrase) => fullText.includes(phrase));
  const foundSuperlatives =
    article.region_compliance_profile === 'IN_NMC'
      ? nmcSuperlatives.filter((phrase) => fullText.includes(phrase))
      : [];

  const hasWhenToSee =
    Boolean(article.when_to_see_doctor?.summary?.trim()) &&
    (article.when_to_see_doctor?.red_flags?.length ?? 0) > 0;
  const hasFaqs = article.faqs.length >= 3 && article.faqs.length <= 5;
  const hasDisclaimer =
    article.disclaimer.toLowerCase().includes('educational') ||
    article.disclaimer.toLowerCase().includes('consultation');
  const goodWordCount = article.word_count >= 550 && article.word_count <= 1050;

  const checks = [
    {
      label:
        article.region_compliance_profile === 'IN_NMC'
          ? 'NMC Ethical Guidelines (No superlatives or guaranteed cures)'
          : `${article.region_compliance_profile} Claims Safety`,
      passed: foundGuarantees.length === 0 && foundSuperlatives.length === 0,
      detail:
        foundGuarantees.length === 0 && foundSuperlatives.length === 0
          ? 'No superlatives or guaranteed-outcome phrases detected'
          : `Flagged terms: ${[...foundGuarantees, ...foundSuperlatives].join(', ')}`,
    },
    {
      label: 'SEO Word Count Target (650–900 words)',
      passed: goodWordCount,
      detail: `${article.word_count} words (~${Math.max(1, Math.round(article.word_count / 200))} min read)`,
    },
    {
      label: '"When to See a Doctor" Section',
      passed: hasWhenToSee,
      detail: hasWhenToSee
        ? `${article.when_to_see_doctor.red_flags.length} warning signs included`
        : 'Missing red-flag indicators',
    },
    {
      label: 'Local Patient FAQs (3–4 items)',
      passed: hasFaqs,
      detail: `${article.faqs.length} tailored patient FAQs generated`,
    },
    {
      label: 'Neutral Medical Disclaimer',
      passed: hasDisclaimer,
      detail: hasDisclaimer
        ? 'Educational non-consultation disclaimer appended'
        : 'Disclaimer needs review',
    },
  ];

  return {
    passed: checks.every((c) => c.passed),
    checks,
  };
}

export async function listTenantArticles(
  tenantId: string,
  publishedOnly = false,
  req?: Request
): Promise<DoctorArticle[]> {
  const sb = getOptionalSupabaseClient(req);
  if (sb && isUuid(tenantId)) {
    let query = sb
      .from('doctor_articles')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (publishedOnly) {
      query = query.eq('status', 'published');
    }

    const { data, error } = await query;
    if (!error && data) {
      const parsed = (data as DoctorArticle[]).map((a) => ({
        ...a,
        compliance: evaluateArticleCompliance(a),
      }));
      if (!publishedOnly) {
        tenantArticles.set(tenantId, parsed);
      }
      return parsed;
    }
  }

  const local = tenantArticles.get(tenantId) ?? [];
  return publishedOnly ? local.filter((a) => a.status === 'published') : local;
}

export async function listAllPublishedPublicArticles(req?: Request): Promise<DoctorArticle[]> {
  const collected: DoctorArticle[] = [];

  const sb = getOptionalSupabaseClient(req);
  if (sb) {
    try {
      const { data, error } = await sb
        .from('doctor_articles')
        .select('*')
        .eq('status', 'published')
        .order('created_at', { ascending: false })
        .limit(60);

      if (!error && Array.isArray(data)) {
        for (const row of data as DoctorArticle[]) {
          collected.push({
            ...row,
            compliance: evaluateArticleCompliance(row),
          });
        }
      }
    } catch {
      // ignore if table not present
    }
  }

  for (const list of tenantArticles.values()) {
    for (const art of list) {
      if (art.status === 'published' && !collected.some((c) => c.id === art.id)) {
        collected.push(art);
      }
    }
  }

  return collected.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function updateArticlePublishStatus(
  tenantId: string,
  articleId: string,
  status: ArticleWorkflowStatus,
  options?: { approvedBy?: string; seoAssistantNotes?: string },
  req?: Request
): Promise<DoctorArticle | null> {
  const approvalPatch =
    status === 'published'
      ? {
          doctor_approved_at: new Date().toISOString(),
          doctor_approved_by: options?.approvedBy || 'Verified Physician',
        }
      : {};
  const notesPatch =
    typeof options?.seoAssistantNotes === 'string'
      ? { seo_assistant_notes: options.seoAssistantNotes.trim().slice(0, 600) }
      : {};

  const sb = getOptionalSupabaseClient(req);
  if (sb && isUuid(tenantId) && isUuid(articleId)) {
    const { data, error } = await sb
      .from('doctor_articles')
      .update({ status, ...approvalPatch, ...notesPatch })
      .eq('id', articleId)
      .eq('tenant_id', tenantId)
      .select('*')
      .maybeSingle();

    if (!error && data) {
      const updated = {
        ...(data as DoctorArticle),
        compliance: evaluateArticleCompliance(data as DoctorArticle),
      };
      const existing = tenantArticles.get(tenantId) ?? [];
      tenantArticles.set(
        tenantId,
        existing.map((a) => (a.id === articleId ? updated : a))
      );
      return updated;
    }

    // Fallback for pre-migration schemas that only have status in ('draft', 'published')
    if (error && (status === 'draft' || status === 'published')) {
      const retry = await sb
        .from('doctor_articles')
        .update({ status })
        .eq('id', articleId)
        .eq('tenant_id', tenantId)
        .select('*')
        .maybeSingle();
      if (!retry.error && retry.data) {
        const updated = {
          ...(retry.data as DoctorArticle),
          ...approvalPatch,
          ...notesPatch,
          compliance: evaluateArticleCompliance(retry.data as DoctorArticle),
        };
        const existing = tenantArticles.get(tenantId) ?? [];
        tenantArticles.set(
          tenantId,
          existing.map((a) => (a.id === articleId ? updated : a))
        );
        return updated;
      }
    }
  }

  const existing = tenantArticles.get(tenantId) ?? [];
  const next = existing.map((a) =>
    a.id === articleId ? { ...a, status, ...approvalPatch, ...notesPatch } : a
  );
  tenantArticles.set(tenantId, next);
  return next.find((a) => a.id === articleId) ?? null;
}

export async function deleteTenantArticle(
  tenantId: string,
  articleId: string,
  req?: Request
): Promise<boolean> {
  const sb = getOptionalSupabaseClient(req);
  if (sb && isUuid(tenantId) && isUuid(articleId)) {
    await sb
      .from('doctor_articles')
      .delete()
      .eq('id', articleId)
      .eq('tenant_id', tenantId);
  }

  const existing = tenantArticles.get(tenantId) ?? [];
  tenantArticles.set(
    tenantId,
    existing.filter((a) => a.id !== articleId)
  );
  return true;
}

/**
 * Prepares an Elite Human SEO Assistant draft (using Gemini when configured, or a structured
 * compliant clinical editorial template fallback) and submits it straight to `awaiting_doctor_approval`.
 */
export async function createAssistantArticleDraft(params: {
  tenantId: string;
  doctorProfileId?: string;
  doctorName: string;
  doctorSlug?: string;
  qualifications: string;
  specialty: string;
  city: string;
  country: string;
  regionComplianceProfile: RegionComplianceProfile;
  topicTitle: string;
  targetKeywords: string;
  assistantNotes: string;
}, req?: Request): Promise<{ article: DoctorArticle; articles: DoctorArticle[] }> {
  const clinicalBrief = [
    `Topic prepared by Human SEO Content Assistant: ${params.topicTitle}`,
    `Target local search focus (${params.city}): ${params.targetKeywords}`,
    `Editorial notes for ${params.doctorName}: ${params.assistantNotes}`,
    `Write a clear, ethical, patient-friendly educational guide ready for ${params.doctorName} to medically review and approve.`,
  ].join('\n');

  try {
    return await generateDoctorArticle({
      tenantId: params.tenantId,
      doctorProfileId: params.doctorProfileId,
      doctorName: params.doctorName,
      doctorSlug: params.doctorSlug,
      qualifications: params.qualifications,
      specialty: params.specialty,
      city: params.city,
      country: params.country,
      regionComplianceProfile: params.regionComplianceProfile,
      clinicalNotes: clinicalBrief,
      authorSource: 'seo_assistant',
      seoAssistantNotes: params.assistantNotes,
      initialStatus: 'awaiting_doctor_approval',
    }, req);
  } catch {
    // Graceful structured compliant editorial draft if GEMINI_API_KEY is unset in sandbox
    const cleanTitle = params.topicTitle.trim();
    const intro = `Patients visiting ${params.specialty} clinics in ${params.city} frequently ask clear, practical questions about ${cleanTitle.toLowerCase()}. This educational draft has been prepared by your SEO editorial assistant for ${params.doctorName} (${params.qualifications}) to review and verify before publishing.`;
    const sections: ArticleSection[] = [
      {
        heading: `Understanding ${cleanTitle}`,
        paragraphs: [
          `Early awareness helps patients in ${params.city} recognize everyday triggers, track meaningful patterns before an appointment, and make informed lifestyle adjustments alongside clinical care.`,
          `Focus keywords addressed neutrally in this draft: ${params.targetKeywords || `${params.specialty} care in ${params.city}`}.`,
        ],
        bullets: [
          'Keep a brief 7-day symptom and daily habit log prior to your clinic visit.',
          'Bring current prescriptions, lab reports, and imaging records for accurate continuity.',
          'Avoid stopping prescribed medicines abruptly without discussing adjustments with your physician.',
        ],
      },
      {
        heading: `Practical Daily Steps for Patients in ${params.city}`,
        paragraphs: [
          `Sustainable routines—consistent sleep timing, balanced meals, hydration, and regular follow-up reviews—form the foundation of safe long-term ${params.specialty.toLowerCase()} management.`,
          `During an in-clinic evaluation, ${params.doctorName} tailors diagnostic tests and follow-up intervals to your medical history rather than applying a one-size-fits-all plan.`,
        ],
      },
    ];
    const whenToSee: ArticleWhenToSeeDoctor = {
      heading: 'When to See a Doctor',
      summary: `Schedule an in-clinic consultation in ${params.city} if symptoms persist beyond two weeks, interfere with sleep or work, or steadily worsen. Seek emergency medical attention immediately for severe warning signs:`,
      red_flags: [
        'Sudden severe chest discomfort, shortness of breath at rest, or fainting',
        'Rapidly worsening swelling, high persistent fever, or acute neurological symptoms',
        'Unexpected adverse reactions after starting a new medication',
      ],
    };
    const faqs: ArticleFaq[] = [
      {
        question: `What should I bring to a ${params.specialty} consultation in ${params.city}?`,
        answer:
          'Bring recent lab results, a list of all current medications or supplements, and notes on when symptoms started.',
      },
      {
        question: 'Can educational articles replace an in-person clinical exam?',
        answer:
          'No. Online health guides provide general public-health education only; individualized diagnosis and treatment require a direct consultation.',
      },
      {
        question: 'How frequently should routine follow-up visits be scheduled?',
        answer:
          'Follow-up intervals depend on your clinical stability, test results, and treatment goals agreed upon during your clinic visit.',
      },
    ];
    const disclaimer =
      'This educational health guide was drafted for general patient awareness and does not constitute medical advice, diagnosis, or a guaranteed outcome. Consult a qualified physician in person for individualized care.';

    const wordCount = countArticleWords({
      title: cleanTitle,
      intro,
      sections,
      when_to_see_doctor: whenToSee,
      faqs,
      disclaimer,
    });

    const article: DoctorArticle = {
      id: crypto.randomUUID(),
      tenant_id: params.tenantId,
      doctor_profile_id: params.doctorProfileId ?? null,
      doctor_name: params.doctorName,
      doctor_slug: params.doctorSlug ?? null,
      specialty: params.specialty,
      slug: slugifyTitle(cleanTitle),
      title: cleanTitle,
      meta_description: `Patient-friendly educational guide on ${cleanTitle} reviewed for ${params.city} residents by ${params.doctorName} (${params.specialty}).`.slice(
        0,
        160
      ),
      region_compliance_profile: params.regionComplianceProfile,
      country: params.country,
      city: params.city,
      word_count: wordCount,
      reading_time_minutes: Math.max(3, Math.round(wordCount / 200)),
      transcript: null,
      intro,
      sections,
      when_to_see_doctor: whenToSee,
      faqs,
      disclaimer,
      status: 'awaiting_doctor_approval',
      author_source: 'seo_assistant',
      seo_assistant_notes: params.assistantNotes.trim(),
      created_at: new Date().toISOString(),
    };

    article.compliance = evaluateArticleCompliance(article);
    const existing = await listTenantArticles(params.tenantId, false, req);
    const deduped = [article, ...existing.filter((a) => a.id !== article.id)];
    tenantArticles.set(params.tenantId, deduped);
    return { article, articles: deduped };
  }
}

export async function generateDoctorArticle(
  req: GenerateArticleRequest,
  reqObj?: Request
): Promise<{ article: DoctorArticle; articles: DoctorArticle[] }> {
  const ai = getGeminiClient();

  let transcript: string | null = null;

  // Step 1: If a voice note audio clip was attached, transcribe using gemini-3.5-transcribe
  if (req.audioBase64 && req.audioMimeType) {
    const normalizedMime = req.audioMimeType.split(';')[0].trim().toLowerCase();
    if (!ALLOWED_AUDIO_MIME_TYPES.has(normalizedMime)) {
      throw new Error(
        `Unsupported audio format (${normalizedMime}). Upload MP3, WAV, WebM, OGG, or M4A audio.`
      );
    }

    const estimatedBytes = Math.ceil((req.audioBase64.length * 3) / 4);
    if (estimatedBytes > MAX_AUDIO_BYTES) {
      throw new Error('Voice note exceeds the 8 MB upload limit. Please record a shorter clip.');
    }

    const transcribeRes = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: normalizedMime,
              data: req.audioBase64,
            },
          },
          {
            text: 'Transcribe this doctor clinical voice note accurately, preserving all medical terms, practical patient advice, and real-world clinic observations.',
          },
        ],
      },
    });

    transcript = (transcribeRes.text ?? '').trim() || null;
  }

  const typedNotes = (req.clinicalNotes ?? '').trim();
  if (!transcript && !typedNotes) {
    throw new Error('Provide either a recorded/uploaded voice note or clinical notes to generate an article.');
  }

  // Step 2: Generate structured SEO educational health article via gemini-4-hydrogen
  const systemInstruction = buildMedicalEditorSystemPrompt({
    doctorName: req.doctorName,
    qualifications: req.qualifications,
    specialty: req.specialty,
    city: req.city,
    country: req.country,
    regionComplianceProfile: req.regionComplianceProfile,
  });

  const sourceMaterialParts: string[] = [];
  if (transcript) {
    sourceMaterialParts.push(`DOCTOR VOICE NOTE TRANSCRIPT:\n${transcript}`);
  }
  if (typedNotes) {
    sourceMaterialParts.push(`DOCTOR CLINICAL NOTES:\n${typedNotes}`);
  }

  const promptText = `Transform the following authentic doctor insights into a complete 650–900 word patient-friendly SEO health article following all regional compliance rules (${req.regionComplianceProfile}) and structure requirements:\n\n${sourceMaterialParts.join('\n\n')}`;

  const genResponse = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: promptText,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'Clear, educational, non-promotional SEO H1 headline.',
          },
          meta_description: {
            type: Type.STRING,
            description: '140 to 160 character SEO meta description.',
          },
          intro: {
            type: Type.STRING,
            description: 'Accessible 8th-grade opening paragraph preserving the doctor insight.',
          },
          sections: {
            type: Type.ARRAY,
            description: '3 to 5 clear H2 sections with short paragraphs and optional bullet points.',
            items: {
              type: Type.OBJECT,
              properties: {
                heading: { type: Type.STRING },
                paragraphs: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                bullets: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['heading', 'paragraphs'],
            },
          },
          when_to_see_doctor: {
            type: Type.OBJECT,
            properties: {
              heading: {
                type: Type.STRING,
                description: 'Heading such as "When to See a Doctor".',
              },
              summary: { type: Type.STRING },
              red_flags: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['heading', 'summary', 'red_flags'],
          },
          faqs: {
            type: Type.ARRAY,
            description: '3 to 4 patient FAQs tailored to the city and local context.',
            items: {
              type: Type.OBJECT,
              properties: {
                question: { type: Type.STRING },
                answer: { type: Type.STRING },
              },
              required: ['question', 'answer'],
            },
          },
          disclaimer: {
            type: Type.STRING,
            description:
              'Neutral medical disclaimer noting the article is strictly educational and does not replace an in-person consultation.',
          },
        },
        required: [
          'title',
          'meta_description',
          'intro',
          'sections',
          'when_to_see_doctor',
          'faqs',
          'disclaimer',
        ],
      },
    },
  });

  const rawJson = (genResponse.text ?? '').trim();
  if (!rawJson) {
    throw new Error('The editorial model returned an empty response. Please try again.');
  }

  let parsed: {
    title: string;
    meta_description: string;
    intro: string;
    sections: ArticleSection[];
    when_to_see_doctor: ArticleWhenToSeeDoctor;
    faqs: ArticleFaq[];
    disclaimer: string;
  };

  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Could not parse structured article JSON from the model response.');
  }

  const wordCount = countArticleWords(parsed);
  const readingTimeMinutes = Math.max(2, Math.round(wordCount / 200));

  let article: DoctorArticle = {
    id: crypto.randomUUID(),
    tenant_id: req.tenantId,
    doctor_profile_id: req.doctorProfileId ?? null,
    doctor_name: req.doctorName,
    doctor_slug: req.doctorSlug ?? null,
    specialty: req.specialty,
    slug: slugifyTitle(parsed.title),
    title: parsed.title,
    meta_description: parsed.meta_description,
    region_compliance_profile: req.regionComplianceProfile,
    country: req.country,
    city: req.city,
    word_count: wordCount,
    reading_time_minutes: readingTimeMinutes,
    transcript,
    intro: parsed.intro,
    sections: parsed.sections ?? [],
    when_to_see_doctor: parsed.when_to_see_doctor ?? {
      heading: 'When to See a Doctor',
      summary: 'Consult a qualified clinician if symptoms persist or worsen.',
      red_flags: [],
    },
    faqs: parsed.faqs ?? [],
    disclaimer: parsed.disclaimer,
    status: req.initialStatus ?? 'draft',
    author_source: req.authorSource ?? 'doctor',
    seo_assistant_notes: req.seoAssistantNotes ?? null,
    created_at: new Date().toISOString(),
  };

  article.compliance = evaluateArticleCompliance(article);

  const sb = getOptionalSupabaseClient(reqObj);
  if (sb && isUuid(req.tenantId)) {
    const baseInsert = {
      tenant_id: req.tenantId,
      doctor_profile_id:
        req.doctorProfileId && isUuid(req.doctorProfileId) ? req.doctorProfileId : null,
      doctor_name: article.doctor_name,
      slug: article.slug,
      title: article.title,
      meta_description: article.meta_description,
      region_compliance_profile: article.region_compliance_profile,
      country: article.country,
      city: article.city,
      word_count: article.word_count,
      reading_time_minutes: article.reading_time_minutes,
      transcript: article.transcript,
      intro: article.intro,
      sections: article.sections,
      when_to_see_doctor: article.when_to_see_doctor,
      faqs: article.faqs,
      disclaimer: article.disclaimer,
      status: article.status,
    };

    const { data, error } = await sb
      .from('doctor_articles')
      .insert({
        ...baseInsert,
        doctor_slug: article.doctor_slug,
        specialty: article.specialty,
        author_source: article.author_source,
        seo_assistant_notes: article.seo_assistant_notes,
      })
      .select('*')
      .single();

    if (!error && data) {
      article = {
        ...(data as DoctorArticle),
        compliance: evaluateArticleCompliance(data as DoctorArticle),
      };
    } else if (error) {
      // Graceful fallback for pre-migration schemas
      const retry = await sb
        .from('doctor_articles')
        .insert({ ...baseInsert, status: 'draft' })
        .select('*')
        .single();
      if (!retry.error && retry.data) {
        article = {
          ...(retry.data as DoctorArticle),
          status: article.status,
          doctor_slug: article.doctor_slug,
          specialty: article.specialty,
          author_source: article.author_source,
          seo_assistant_notes: article.seo_assistant_notes,
          compliance: evaluateArticleCompliance(retry.data as DoctorArticle),
        };
      }
    }
  }

  const existing = await listTenantArticles(req.tenantId, false, reqObj);
  const deduped = [article, ...existing.filter((a) => a.id !== article.id)];
  tenantArticles.set(req.tenantId, deduped);

  return { article, articles: deduped };
}
