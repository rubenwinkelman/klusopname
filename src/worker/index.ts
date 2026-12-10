import { Hono } from 'hono';
import { isAdminAuthenticated } from './auth';
import { adminRoutes } from './routes/admin';
import { publicRoutes } from './routes/public';
import type { WorkerEnv } from './types';

const app = new Hono<{ Bindings: WorkerEnv }>();

app.get('/api/health', (c) => {
  return c.json({ ok: true, service: 'slimme-video-schouw' });
});

app.route('/api', publicRoutes);
app.route('/api/admin', adminRoutes);

app.get('/media/*', async (c) => {
  const key = c.req.path.replace(/^\/media\//, '');
  if (!key || key.includes('..')) {
    return c.json({ error: 'Ongeldig mediapad.' }, 400);
  }

  // Toegangscontrole: hovenier-sessie OF geldige klant-token behorend bij het dossier
  const isAdmin = await isAdminAuthenticated(c);
  if (!isAdmin) {
    const token = c.req.query('token');
    const parts = key.split('/');
    const inspectionId = parts[0] === 'inspections' ? parts[1] : null;
    if (!token || !inspectionId) {
      return c.json({ error: 'Geen toegang.' }, 401);
    }
    const match = await c.env.DB.prepare(
      'SELECT id FROM inspections WHERE id = ? AND token = ?'
    )
      .bind(inspectionId, token)
      .first<{ id: string }>();
    if (!match) {
      return c.json({ error: 'Geen toegang.' }, 401);
    }
  }

  const rangeHeader = c.req.header('range');
  const object = await c.env.MEDIA_BUCKET.get(
    key,
    rangeHeader ? { range: c.req.raw.headers } : undefined
  );

  if (!object) {
    return c.json({ error: 'Bestand niet gevonden.' }, 404);
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('accept-ranges', 'bytes');
  headers.set('cache-control', 'private, max-age=3600');

  if (rangeHeader && object.range && 'offset' in object.range) {
    const offset = object.range.offset ?? 0;
    const length = object.range.length ?? object.size - offset;
    const end = offset + length - 1;
    headers.set('content-range', `bytes ${offset}-${end}/${object.size}`);
    headers.set('content-length', String(length));
    return new Response(object.body, { status: 206, headers });
  }

  headers.set('content-length', String(object.size));
  return new Response(object.body, { status: 200, headers });
});

app.all('*', async (c) => {
  return c.env.ASSETS.fetch(c.req.raw);
});

export default app;
