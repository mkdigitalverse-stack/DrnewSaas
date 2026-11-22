import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  getTenantReceptionistState,
  resolveTenantHandoff,
  runReceptionistTurn,
  type ReceptionistChatRequest,
} from './server/receptionist.ts';
import {
  deleteTenantArticle,
  generateDoctorArticle,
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
      });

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
      const state = await getTenantReceptionistState(tenantId);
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
      const updated = await resolveTenantHandoff(tenantId, handoffId);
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
        qualifications: String(body.qualifications).trim().slice(0, 200),
        specialty: String(body.specialty).trim().slice(0, 120),
        city: String(body.city).trim().slice(0, 120),
        country: String(body.country || 'India').trim().slice(0, 120),
        regionComplianceProfile,
        clinicalNotes:
          typeof body.clinicalNotes === 'string' ? body.clinicalNotes.slice(0, 12000) : undefined,
        audioBase64: typeof body.audioBase64 === 'string' ? body.audioBase64 : undefined,
        audioMimeType: typeof body.audioMimeType === 'string' ? body.audioMimeType : undefined,
      });

      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to generate educational article.',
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
      const articles = await listTenantArticles(tenantId, publishedOnly);
      res.json({ articles });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load clinic articles.',
      });
    }
  });

  // Toggle draft/published status of a doctor article
  app.patch('/api/articles/:tenantId/:articleId/status', async (req, res) => {
    try {
      const tenantId = String(req.params.tenantId ?? '').trim();
      const articleId = String(req.params.articleId ?? '').trim();
      const status = req.body?.status === 'published' ? 'published' : 'draft';
      const updated = await updateArticlePublishStatus(tenantId, articleId, status);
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
      await deleteTenantArticle(tenantId, articleId);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to delete article.',
      });
    }
  });

  // Mount Vite middleware in development, or serve dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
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
