import { Hono } from 'hono';
import type { InspectionStatus } from '../../shared/types';
import {
  clearAdminSessionCookie,
  getConfiguredAdminPin,
  isAdminAuthenticated,
  requireAdmin,
  setAdminSessionCookie,
  timingSafeEqualStrings,
} from '../auth';
import {
  type CheckpointRow,
  type InspectionRow,
  createInspectionWithCheckpoints,
  getInspectionById,
  mapInspectionAdmin,
} from '../db';
import type { WorkerEnv } from '../types';

export const adminRoutes = new Hono<{ Bindings: WorkerEnv }>();

adminRoutes.get('/session', async (c) => {
  const authenticated = await isAdminAuthenticated(c);
  return c.json({ authenticated });
});

adminRoutes.post('/login', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { pin?: string } | null;
  const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';
  if (!pin) {
    return c.json({ error: 'Vul een pincode in.' }, 400);
  }

  const expected = getConfiguredAdminPin(c.env);
  const valid = await timingSafeEqualStrings(pin, expected);
  if (!valid) {
    return c.json({ error: 'Onjuiste pincode.' }, 401);
  }

  await setAdminSessionCookie(c);
  return c.json({ ok: true });
});

adminRoutes.post('/logout', (c) => {
  clearAdminSessionCookie(c);
  return c.json({ ok: true });
});

adminRoutes.use('/inspections/*', requireAdmin);
adminRoutes.use('/inspections', requireAdmin);

adminRoutes.get('/inspections', async (c) => {
  const { results: inspections } = await c.env.DB.prepare(
    'SELECT * FROM inspections ORDER BY created_at DESC LIMIT 100'
  ).all<InspectionRow>();

  const { results: checkpoints } = await c.env.DB.prepare(
    'SELECT * FROM checkpoints ORDER BY step_order ASC'
  ).all<CheckpointRow>();

  const byInspection = new Map<string, CheckpointRow[]>();
  for (const cp of checkpoints ?? []) {
    const list = byInspection.get(cp.inspection_id) ?? [];
    list.push(cp);
    byInspection.set(cp.inspection_id, list);
  }

  const items = (inspections ?? []).map((row) =>
    mapInspectionAdmin(row, byInspection.get(row.id) ?? [])
  );

  return c.json({ inspections: items });
});

adminRoutes.post('/inspections', async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    customerName?: string;
    address?: string;
    jobType?: string;
  } | null;

  const customerName = body?.customerName?.trim() || '';
  const address = body?.address?.trim() || '';
  const jobType = body?.jobType?.trim() || 'Tuinrenovatie';

  if (!customerName || !address) {
    return c.json({ error: 'Klantnaam en adres/plaats zijn verplicht.' }, 400);
  }

  const created = await createInspectionWithCheckpoints(c.env.DB, {
    customerName,
    address,
    jobType,
  });

  const full = await getInspectionById(c.env.DB, created.id);
  if (!full) {
    return c.json({ error: 'Aanmaken mislukt.' }, 500);
  }

  return c.json({
    inspection: mapInspectionAdmin(full.inspection, full.checkpoints),
  }, 201);
});

adminRoutes.get('/inspections/:id', async (c) => {
  const id = c.req.param('id');
  const data = await getInspectionById(c.env.DB, id);
  if (!data) {
    return c.json({ error: 'Dossier niet gevonden.' }, 404);
  }

  return c.json({
    inspection: mapInspectionAdmin(data.inspection, data.checkpoints),
  });
});

adminRoutes.patch('/inspections/:id', async (c) => {
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as {
    status?: InspectionStatus;
  } | null;

  const allowed: InspectionStatus[] = ['nieuw', 'bekeken', 'offerte_verstuurd'];
  if (!body?.status || !allowed.includes(body.status)) {
    return c.json({ error: 'Ongeldige status.' }, 400);
  }

  const res = await c.env.DB.prepare('UPDATE inspections SET status = ? WHERE id = ?')
    .bind(body.status, id)
    .run();

  if (!res.meta.changes) {
    return c.json({ error: 'Dossier niet gevonden.' }, 404);
  }

  return c.json({ ok: true, status: body.status });
});

adminRoutes.delete('/inspections/:id', async (c) => {
  const id = c.req.param('id');
  const data = await getInspectionById(c.env.DB, id);
  if (!data) {
    return c.json({ error: 'Dossier niet gevonden.' }, 404);
  }

  const keysToDelete: string[] = [];
  if (data.inspection.video_key) keysToDelete.push(data.inspection.video_key);
  for (const cp of data.checkpoints) {
    if (cp.photo_key) keysToDelete.push(cp.photo_key);
  }

  if (keysToDelete.length > 0) {
    c.executionCtx.waitUntil(c.env.MEDIA_BUCKET.delete(keysToDelete));
  }

  await c.env.DB.prepare('DELETE FROM inspections WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});
