import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  getPublicLiveQueueBySlug,
  getTenantReceptionistState,
  patchAppointmentRecord,
  registerClinicForLiveQueue,
  resolveTenantHandoff,
  runReceptionistTurn,
  upsertDirectAppointment,
  type ReceptionistChatRequest,
} from './server/receptionist.ts';
import {
  createAssistantArticleDraft,
  deleteTenantArticle,
  generateDoctorArticle,
  listAllPublishedPublicArticles,
  listTenantArticles,
  updateArticlePublishStatus,
  type GenerateArticleRequest,
} from './server/articles.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = 3000;

  // Dedicated 12mb JSON parser strictly for voice-note article generation route
  app.use('/api/articles/generate', express.json({ limit: '12mb' }));
  app.use(express.json({ limit: '1mb' }));

  // Virtual Front-Desk Receptionist chat endpoint (Gemini 4 Hydrogen + Function Calling)
  app.post('/api/receptionist/chat', async (req, res) => {
    try {
      const body = req.body as Partial<ReceptionistChatRequest> | undefined;
      if (
        !body ||
        !body.clinicContext?.tenant?.id ||
        !body.clinicContext?.tenant?.clinic_name ||
        !Array.isArray(body.messages) ||
        body.messages.length === 0
      ) {
        res.status(400).json({ error: 'Invalid receptionist request payload.' });
        return;
      }

      const sanitizedMessages = body.messages
        .filter(
          (m) =>
            m &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.text === 'string' &&
            m.text.trim().length > 0
        )
        .map((m) => ({
          role: m.role,
          text: m.text.trim().slice(0, 4000),
        }));

      if (sanitizedMessages.length === 0) {
        res.status(400).json({ error: 'At least one message is required.' });
        return;
      }

      const result = await runReceptionistTurn({
        clinicContext: body.clinicContext,
        messages: sanitizedMessages,
      }, req);

      res.json(result);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to reach the virtual front-desk receptionist.';
      res.status(500).json({ error: message });
    }
  });

  // Fetch appointments and human handoff queue for a clinic tenant
  app.get('/api/receptionist/state/:tenantId', async (req, res) => {
    try {
      const tenantId = String(req.params.tenantId ?? '').trim();
      if (!tenantId) {
        res.status(400).json({ error: 'tenantId is required.' });
        return;
      }
      const state = await getTenantReceptionistState(tenantId, req);
      res.json(state);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to fetch front-desk state.',
      });
    }
  });

  // Resolve a human handoff ticket
  app.patch('/api/receptionist/handoffs/:tenantId/:handoffId/resolve', async (req, res) => {
    try {
      const tenantId = String(req.params.tenantId ?? '').trim();
      const handoffId = String(req.params.handoffId ?? '').trim();
      if (!tenantId || !handoffId) {
        res.status(400).json({ error: 'tenantId and handoffId are required.' });
        return;
      }
      const updated = await resolveTenantHandoff(tenantId, handoffId, req);
      if (!updated) {
        res.status(404).json({ error: 'Handoff ticket not found.' });
        return;
      }
      res.json({ handoff: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to resolve handoff ticket.',
      });
    }
  });

  // Direct Slot Booking & Walk-In Appointment sync endpoint
  app.post('/api/appointments', async (req, res) => {
    try {
      const { slug, clinicName, city, qualifications, specialty, appointment } = req.body ?? {};
      if (!appointment?.tenant_id || !appointment?.patient_full_name || !appointment?.appointment_date) {
        res.status(400).json({ error: 'Invalid appointment payload.' });
        return;
      }
      const result = await upsertDirectAppointment({
        slug,
        clinicName,
        city,
        qualifications,
        specialty,
        appointment,
      }, req);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to save appointment.';
      const statusCode = message.toLowerCase().includes('already booked') ? 409 : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Update appointment workflow status (confirmed -> checked_in -> completed) or receipt details
  app.patch('/api/appointments/:tenantId/:appointmentId', async (req, res) => {
    try {
      const tenantId = String(req.params.tenantId ?? '').trim();
      const appointmentId = String(req.params.appointmentId ?? '').trim();
      if (!tenantId || !appointmentId) {
        res.status(400).json({ error: 'tenantId and appointmentId are required.' });
        return;
      }
      const validStatuses = new Set(['confirmed', 'checked_in', 'completed', 'rescheduled', 'cancelled']);
      const validModes = new Set(['UPI', 'Cash', 'Card']);
      const body = req.body ?? {};
      const patch = {
        ...(typeof body.status === 'string' && validStatuses.has(body.status)
          ? { status: body.status }
          : {}),
        ...(typeof body.receipt_number === 'string'
          ? { receipt_number: body.receipt_number.trim().slice(0, 64) }
          : {}),
        ...(typeof body.payment_amount === 'number' && Number.isFinite(body.payment_amount)
          ? { payment_amount: body.payment_amount }
          : {}),
        ...(typeof body.payment_mode === 'string' && validModes.has(body.payment_mode)
          ? { payment_mode: body.payment_mode }
          : {}),
        ...(typeof body.paid_at === 'string' ? { paid_at: body.paid_at } : {}),
      };
      const result = await patchAppointmentRecord(tenantId, appointmentId, patch, req);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update appointment.',
      });
    }
  });

  // Register clinic slug metadata for live waiting-room TV screen
  app.post('/api/live-queue/register', (req, res) => {
    const body = req.body ?? {};
    if (!body.slug || !body.tenantId || !body.clinicName) {
      res.status(400).json({ error: 'slug, tenantId, and clinicName are required.' });
      return;
    }
    registerClinicForLiveQueue({
      slug: String(body.slug).trim(),
      tenantId: String(body.tenantId).trim(),
      clinicName: String(body.clinicName).trim(),
      city: String(body.city ?? '').trim(),
      doctorName: String(body.doctorName ?? '').trim(),
      qualifications: String(body.qualifications ?? '').trim(),
      specialty: String(body.specialty ?? '').trim(),
    });
    res.json({ ok: true });
  });

  // Public read-only Waiting-Room TV / Tablet live token queue (no PII exposed)
  app.get('/api/live-queue/:slug', async (req, res) => {
    try {
      const slug = String(req.params.slug ?? '').trim();
      if (!slug) {
        res.status(400).json({ error: 'slug is required.' });
        return;
      }
      const dateQuery = typeof req.query.date === 'string' ? req.query.date : undefined;
      const queue = await getPublicLiveQueueBySlug(slug, dateQuery, req);
      if (!queue) {
        res.status(404).json({ error: 'Live queue not found for this clinic.' });
        return;
      }
      res.json(queue);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load waiting-room queue.',
      });
    }
  });

  // Medical Article Studio: Generate SEO-structured compliant health article from voice note / clinical notes
  app.post('/api/articles/generate', async (req, res) => {
    try {
      const body = req.body as Partial<GenerateArticleRequest> | undefined;
      if (
        !body ||
        !body.tenantId ||
        !body.doctorName ||
        !body.qualifications ||
        !body.specialty ||
        !body.city
      ) {
        res.status(400).json({ error: 'Missing required doctor or clinic context.' });
        return;
      }

      const validProfiles = new Set(['IN_NMC', 'US_HIPAA_FTC', 'GLOBAL']);
      const regionComplianceProfile =
        body.regionComplianceProfile && validProfiles.has(body.regionComplianceProfile)
          ? body.regionComplianceProfile
          : 'IN_NMC';

      const result = await generateDoctorArticle({
        tenantId: String(body.tenantId).trim(),
        doctorProfileId: body.doctorProfileId ? String(body.doctorProfileId).trim() : undefined,
        doctorName: String(body.doctorName).trim().slice(0, 160),
        doctorSlug: body.doctorSlug ? String(body.doctorSlug).trim().slice(0, 120) : undefined,
        qualifications: String(body.qualifications).trim().slice(0, 200),
        specialty: String(body.specialty).trim().slice(0, 120),
        city: String(body.city).trim().slice(0, 120),
        country: String(body.country || 'India').trim().slice(0, 120),
        regionComplianceProfile,
        clinicalNotes:
          typeof body.clinicalNotes === 'string' ? body.clinicalNotes.slice(0, 12000) : undefined,
        audioBase64: typeof body.audioBase64 === 'string' ? body.audioBase64 : undefined,
        audioMimeType: typeof body.audioMimeType === 'string' ? body.audioMimeType : undefined,
      }, req);

      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to generate educational article.',
      });
    }
  });

  // Elite Tier Human SEO Assistant Queue: Prepare/optimize draft & submit for Doctor Approval
  app.post('/api/articles/assistant-submit', async (req, res) => {
    try {
      const body = req.body ?? {};
      if (
        !body.tenantId ||
        !body.doctorName ||
        !body.specialty ||
        !body.city ||
        !body.topicTitle
      ) {
        res.status(400).json({ error: 'Missing required fields for SEO Assistant draft.' });
        return;
      }

      const validProfiles = new Set(['IN_NMC', 'US_HIPAA_FTC', 'GLOBAL']);
      const regionComplianceProfile =
        typeof body.regionComplianceProfile === 'string' &&
        validProfiles.has(body.regionComplianceProfile)
          ? (body.regionComplianceProfile as 'IN_NMC' | 'US_HIPAA_FTC' | 'GLOBAL')
          : 'IN_NMC';

      const result = await createAssistantArticleDraft({
        tenantId: String(body.tenantId).trim(),
        doctorProfileId: body.doctorProfileId ? String(body.doctorProfileId).trim() : undefined,
        doctorName: String(body.doctorName).trim().slice(0, 160),
        doctorSlug: body.doctorSlug ? String(body.doctorSlug).trim().slice(0, 120) : undefined,
        qualifications: String(body.qualifications || '').trim().slice(0, 200),
        specialty: String(body.specialty).trim().slice(0, 120),
        city: String(body.city).trim().slice(0, 120),
        country: String(body.country || 'India').trim().slice(0, 120),
        regionComplianceProfile,
        topicTitle: String(body.topicTitle).trim().slice(0, 180),
        targetKeywords: String(body.targetKeywords || '').trim().slice(0, 240),
        assistantNotes: String(body.assistantNotes || '').trim().slice(0, 1000),
      }, req);

      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to prepare SEO Assistant draft.',
      });
    }
  });

  // Public Patient Directory: List all medically approved published health guides
  app.get('/api/directory/articles', async (req, res) => {
    try {
      const articles = await listAllPublishedPublicArticles(req);
      res.json({ articles });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load published directory guides.',
      });
    }
  });

  // List all articles for a clinic tenant (or only published articles for public portfolio)
  app.get('/api/articles/:tenantId', async (req, res) => {
    try {
      const tenantId = String(req.params.tenantId ?? '').trim();
      if (!tenantId) {
        res.status(400).json({ error: 'tenantId is required.' });
        return;
      }
      const publishedOnly = req.query.published === 'true';
      const articles = await listTenantArticles(tenantId, publishedOnly, req);
      res.json({ articles });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load clinic articles.',
      });
    }
  });

  // Update 3-stage editorial lifecycle status (draft -> awaiting_doctor_approval -> published)
  app.patch('/api/articles/:tenantId/:articleId/status', async (req, res) => {
    try {
      const tenantId = String(req.params.tenantId ?? '').trim();
      const articleId = String(req.params.articleId ?? '').trim();
      const rawStatus = req.body?.status;
      const validStatuses = new Set(['draft', 'awaiting_doctor_approval', 'published']);
      const status = validStatuses.has(rawStatus)
        ? (rawStatus as 'draft' | 'awaiting_doctor_approval' | 'published')
        : 'draft';

      const updated = await updateArticlePublishStatus(tenantId, articleId, status, {
        approvedBy:
          typeof req.body?.approvedBy === 'string' ? req.body.approvedBy.trim().slice(0, 160) : undefined,
        seoAssistantNotes:
          typeof req.body?.seoAssistantNotes === 'string' ? req.body.seoAssistantNotes : undefined,
      }, req);
      if (!updated) {
        res.status(404).json({ error: 'Article not found.' });
        return;
      }
      res.json({ article: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to update article status.',
      });
    }
  });

  // Delete an article
  app.delete('/api/articles/:tenantId/:articleId', async (req, res) => {
    try {
      const tenantId = String(req.params.tenantId ?? '').trim();
      const articleId = String(req.params.articleId ?? '').trim();
      await deleteTenantArticle(tenantId, articleId, req);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete article.',
      });
    }
  });

  // Mount Vite middleware in development, or serve dist in production
  if (process.env.NODE_ENV !== 'production') {
    const noopViteClientModule = `
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export class ErrorOverlay extends HTMLElement {}
`.trim();

    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(noopViteClientModule);
    });

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Production build not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Cliniva server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
