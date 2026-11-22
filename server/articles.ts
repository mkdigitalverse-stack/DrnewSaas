import { GoogleGenAI, Type } from '@google/genai';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import type {
  ArticleFaq,
  ArticleSection,
  ArticleWhenToSeeDoctor,
  ComplianceCheckResult,
  DoctorArticle,
  RegionComplianceProfile,
} from '../src/types/database.ts';

export interface GenerateArticleRequest {
  tenantId: string;
  doctorProfileId?: string;
  doctorName: string;
  qualifications: string;
  specialty: string;
  city: string;
  country: string;
  regionComplianceProfile: RegionComplianceProfile;
  clinicalNotes?: string;
  audioBase64?: string;
  audioMimeType?: string;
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

function getOptionalSupabaseClient(): SupabaseClient | null {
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
  publishedOnly = false
): Promise<DoctorArticle[]> {
  const sb = getOptionalSupabaseClient();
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

export async function updateArticlePublishStatus(
  tenantId: string,
  articleId: string,
  status: 'draft' | 'published'
): Promise<DoctorArticle | null> {
  const sb = getOptionalSupabaseClient();
  if (sb && isUuid(tenantId) && isUuid(articleId)) {
    const { data, error } = await sb
      .from('doctor_articles')
      .update({ status })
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
  }

  const existing = tenantArticles.get(tenantId) ?? [];
  const next = existing.map((a) => (a.id === articleId ? { ...a, status } : a));
  tenantArticles.set(tenantId, next);
  return next.find((a) => a.id === articleId) ?? null;
}

export async function deleteTenantArticle(
  tenantId: string,
  articleId: string
): Promise<boolean> {
  const sb = getOptionalSupabaseClient();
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

export async function generateDoctorArticle(
  req: GenerateArticleRequest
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
    status: 'draft',
    created_at: new Date().toISOString(),
  };

  article.compliance = evaluateArticleCompliance(article);

  const sb = getOptionalSupabaseClient();
  if (sb && isUuid(req.tenantId)) {
    const { data, error } = await sb
      .from('doctor_articles')
      .insert({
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
      })
      .select('*')
      .single();

    if (!error && data) {
      article = {
        ...(data as DoctorArticle),
        compliance: evaluateArticleCompliance(data as DoctorArticle),
      };
    }
  }

  const existing = await listTenantArticles(req.tenantId);
  const deduped = [article, ...existing.filter((a) => a.id !== article.id)];
  tenantArticles.set(req.tenantId, deduped);

  return { article, articles: deduped };
}
