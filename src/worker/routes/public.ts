import { Hono } from 'hono';
import { getStepsForJobType } from '../../shared/steps';
import type { FrameCheckResponse } from '../../shared/types';
import { evaluateInspectionFrame } from '../ai';
import { getInspectionByToken, mapInspectionPublic } from '../db';
import type { WorkerEnv } from '../types';

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 35 * 1024 * 1024;
const MAX_FRAME_DATAURL_CHARS = 700_000;

export const publicRoutes = new Hono<{ Bindings: WorkerEnv }>();

publicRoutes.get('/schouw/:token', async (c) => {
  const token = c.req.param('token');
  const data = await getInspectionByToken(c.env.DB, token);
  if (!data) {
    return c.json({ error: 'Schouwlink niet gevonden of verlopen.' }, 404);
  }

  return c.json({
    inspection: mapInspectionPublic(data.inspection, data.checkpoints),
    steps: getStepsForJobType(data.inspection.job_type),
  });
});

publicRoutes.post('/schouw/:token/check-frame', async (c) => {
  const token = c.req.param('token');
  const data = await getInspectionByToken(c.env.DB, token);
  if (!data) {
    return c.json({ error: 'Schouwlink niet gevonden.' }, 404);
  }

  const body = (await c.req.json().catch(() => null)) as {
    stepKey?: string;
    imageDataUrl?: string;
  } | null;

  if (!body?.stepKey || !body?.imageDataUrl) {
    return c.json({ error: 'Ontbrekende stap of afbeelding.' }, 400);
  }

  if (
    !body.imageDataUrl.startsWith('data:image/') ||
    body.imageDataUrl.length > MAX_FRAME_DATAURL_CHARS
  ) {
    return c.json({ error: 'Ongeldig of te groot beeldformaat voor frame-check.' }, 400);
  }

  const steps = getStepsForJobType(data.inspection.job_type);
  const step = steps.find((s) => s.key === body.stepKey);
  if (!step) {
    return c.json({ error: 'Onbekende schouw-stap.' }, 400);
  }

  const maxChecks = Number(c.env.MAX_AI_CHECKS_PER_INSPECTION || '25') || 25;
  const used = data.inspection.ai_checks_used;
  if (used >= maxChecks) {
    const resp: FrameCheckResponse = {
      passed: false,
      feedback: 'Automatische limiet bereikt. Gebruik de knop "Zelf vastleggen".',
      observation: `${step.title}: handmatig vastleggen aanbevolen.`,
      aiChecksUsed: used,
      aiChecksRemaining: 0,
      fallbackSuggested: true,
    };
    return c.json(resp);
  }

  await c.env.DB.prepare('UPDATE inspections SET ai_checks_used = ai_checks_used + 1 WHERE id = ?')
    .bind(data.inspection.id)
    .run();

  const newUsed = used + 1;
  const remaining = Math.max(0, maxChecks - newUsed);

  try {
    const result = await evaluateInspectionFrame(c.env, body.imageDataUrl, step);
    const resp: FrameCheckResponse = {
      passed: result.passed,
      feedback: result.feedback,
      observation: result.observation,
      aiChecksUsed: newUsed,
      aiChecksRemaining: remaining,
      fallbackSuggested: !result.passed && remaining <= 3,
    };
    return c.json(resp);
  } catch (err) {
    console.error('AI frame check fout:', err);
    const resp: FrameCheckResponse = {
      passed: false,
      feedback: 'Controle tijdelijk niet bereikbaar. Gebruik "Zelf vastleggen".',
      observation: `${step.title}: handmatig vastgelegd.`,
      aiChecksUsed: newUsed,
      aiChecksRemaining: remaining,
      fallbackSuggested: true,
    };
    return c.json(resp);
  }
});

publicRoutes.post('/schouw/:token/checkpoint', async (c) => {
  const token = c.req.param('token');
  const data = await getInspectionByToken(c.env.DB, token);
  if (!data) {
    return c.json({ error: 'Schouwlink niet gevonden.' }, 404);
  }

  const form = await c.req.formData().catch(() => null);
  if (!form) {
    return c.json({ error: 'Ongeldige formulierdata.' }, 400);
  }

  const stepKey = String(form.get('stepKey') || '');
  const status = String(form.get('status') || 'completed');
  const aiNoteRaw = form.get('aiNote');
  const aiNote = typeof aiNoteRaw === 'string' && aiNoteRaw.trim() ? aiNoteRaw.trim().slice(0, 240) : null;
  const manualOverride = form.get('manualOverride') === '1' ? 1 : 0;

  const checkpoint = data.checkpoints.find((cp) => cp.step_key === stepKey);
  if (!checkpoint) {
    return c.json({ error: 'Stap niet gevonden.' }, 404);
  }

  const now = new Date().toISOString();

  if (status === 'skipped') {
    await c.env.DB.prepare(
      `UPDATE checkpoints
       SET status = 'skipped', ai_note = ?, manual_override = 1, updated_at = ?
       WHERE id = ?`
    )
      .bind(aiNote || 'Overgeslagen door klant.', now, checkpoint.id)
      .run();

    return c.json({ ok: true, status: 'skipped' });
  }

  const photo = form.get('photo');
  if (!(photo instanceof File) || photo.size === 0) {
    return c.json({ error: 'Foto ontbreekt.' }, 400);
  }
  if (photo.size > MAX_PHOTO_BYTES) {
    return c.json({ error: 'Foto is groter dan 10 MB.' }, 413);
  }

  const contentType = photo.type && photo.type.startsWith('image/') ? photo.type : 'image/jpeg';
  const ext = contentType.includes('webp') ? 'webp' : 'jpg';
  const photoKey = `inspections/${data.inspection.id}/${stepKey}-${crypto.randomUUID()}.${ext}`;

  await c.env.MEDIA_BUCKET.put(photoKey, photo.stream(), {
    httpMetadata: { contentType },
  });

  // Verwijder eventueel eerdere foto bij heropname
  if (checkpoint.photo_key && checkpoint.photo_key !== photoKey) {
    c.executionCtx.waitUntil(c.env.MEDIA_BUCKET.delete(checkpoint.photo_key));
  }

  await c.env.DB.prepare(
    `UPDATE checkpoints
     SET status = 'completed', photo_key = ?, ai_note = ?, manual_override = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(photoKey, aiNote, manualOverride, now, checkpoint.id)
    .run();

  return c.json({
    ok: true,
    status: 'completed',
    photoUrl: `/media/${photoKey}?token=${encodeURIComponent(token)}`,
  });
});

publicRoutes.post('/schouw/:token/video', async (c) => {
  const token = c.req.param('token');
  const data = await getInspectionByToken(c.env.DB, token);
  if (!data) {
    return c.json({ error: 'Schouwlink niet gevonden.' }, 404);
  }

  const form = await c.req.formData().catch(() => null);
  if (!form) {
    return c.json({ error: 'Ongeldige video-upload.' }, 400);
  }

  const video = form.get('video');
  if (!(video instanceof File) || video.size === 0) {
    return c.json({ error: 'Videobestand ontbreekt.' }, 400);
  }
  if (video.size > MAX_VIDEO_BYTES) {
    return c.json({ error: 'Videoclip is te groot (max 35 MB).' }, 413);
  }

  const mime = video.type && video.type.startsWith('video/') ? video.type : 'video/mp4';
  const ext = mime.includes('webm') ? 'webm' : 'mp4';
  const videoKey = `inspections/${data.inspection.id}/overzicht-${crypto.randomUUID()}.${ext}`;

  await c.env.MEDIA_BUCKET.put(videoKey, video.stream(), {
    httpMetadata: { contentType: mime },
  });

  if (data.inspection.video_key && data.inspection.video_key !== videoKey) {
    c.executionCtx.waitUntil(c.env.MEDIA_BUCKET.delete(data.inspection.video_key));
  }

  await c.env.DB.prepare('UPDATE inspections SET video_key = ?, video_mime = ? WHERE id = ?')
    .bind(videoKey, mime, data.inspection.id)
    .run();

  return c.json({ ok: true, videoKey });
});

publicRoutes.post('/schouw/:token/complete', async (c) => {
  const token = c.req.param('token');
  const data = await getInspectionByToken(c.env.DB, token);
  if (!data) {
    return c.json({ error: 'Schouwlink niet gevonden.' }, 404);
  }

  const now = data.inspection.completed_at || new Date().toISOString();
  const lines = data.checkpoints.map((cp) => {
    if (cp.status === 'skipped') {
      return `• ${cp.title}: overgeslagen`;
    }
    if (cp.status === 'completed') {
      const note = cp.ai_note ? cp.ai_note : 'vastgelegd (zonder AI-notitie)';
      return `• ${cp.title}: ${note}`;
    }
    return `• ${cp.title}: niet vastgelegd`;
  });

  const summary = lines.join('\n');

  await c.env.DB.prepare('UPDATE inspections SET completed_at = ?, summary = ? WHERE id = ?')
    .bind(now, summary, data.inspection.id)
    .run();

  return c.json({ ok: true, completedAt: now, summary });
});
