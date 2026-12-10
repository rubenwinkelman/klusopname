import type {
  CheckpointDTO,
  CheckpointStatus,
  InspectionAdminDTO,
  InspectionPublicDTO,
  InspectionStatus,
} from '../shared/types';
import { getStepsForJobType } from '../shared/steps';

export interface InspectionRow {
  id: string;
  token: string;
  customer_name: string;
  address: string;
  job_type: string;
  status: string;
  ai_checks_used: number;
  video_key: string | null;
  video_mime: string | null;
  summary: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface CheckpointRow {
  id: string;
  inspection_id: string;
  step_key: string;
  step_order: number;
  title: string;
  status: string;
  photo_key: string | null;
  ai_note: string | null;
  manual_override: number;
  updated_at: string;
}

function buildMediaUrl(key: string | null, token?: string): string | null {
  if (!key) return null;
  const base = `/media/${key}`;
  return token ? `${base}?token=${encodeURIComponent(token)}` : base;
}

export function mapCheckpointRow(row: CheckpointRow, token?: string): CheckpointDTO {
  return {
    id: row.id,
    stepKey: row.step_key,
    stepOrder: row.step_order,
    title: row.title,
    status: row.status as CheckpointStatus,
    photoUrl: buildMediaUrl(row.photo_key, token),
    aiNote: row.ai_note,
    manualOverride: Boolean(row.manual_override),
    updatedAt: row.updated_at,
  };
}

export function mapInspectionPublic(
  row: InspectionRow,
  checkpoints: CheckpointRow[]
): InspectionPublicDTO {
  return {
    id: row.id,
    token: row.token,
    customerName: row.customer_name,
    address: row.address,
    jobType: row.job_type,
    status: row.status as InspectionStatus,
    completedAt: row.completed_at,
    hasVideo: Boolean(row.video_key),
    checkpoints: checkpoints.map((cp) => mapCheckpointRow(cp, row.token)),
  };
}

export function mapInspectionAdmin(
  row: InspectionRow,
  checkpoints: CheckpointRow[]
): InspectionAdminDTO {
  return {
    ...mapInspectionPublic(row, checkpoints),
    aiChecksUsed: row.ai_checks_used,
    summary: row.summary,
    videoUrl: buildMediaUrl(row.video_key),
    videoMime: row.video_mime,
    createdAt: row.created_at,
    checkpoints: checkpoints.map((cp) => mapCheckpointRow(cp)),
  };
}

export async function getInspectionByToken(
  db: D1Database,
  token: string
): Promise<{ inspection: InspectionRow; checkpoints: CheckpointRow[] } | null> {
  const inspection = await db
    .prepare('SELECT * FROM inspections WHERE token = ?')
    .bind(token)
    .first<InspectionRow>();

  if (!inspection) return null;

  const { results } = await db
    .prepare('SELECT * FROM checkpoints WHERE inspection_id = ? ORDER BY step_order ASC')
    .bind(inspection.id)
    .all<CheckpointRow>();

  return { inspection, checkpoints: results ?? [] };
}

export async function getInspectionById(
  db: D1Database,
  id: string
): Promise<{ inspection: InspectionRow; checkpoints: CheckpointRow[] } | null> {
  const inspection = await db
    .prepare('SELECT * FROM inspections WHERE id = ?')
    .bind(id)
    .first<InspectionRow>();

  if (!inspection) return null;

  const { results } = await db
    .prepare('SELECT * FROM checkpoints WHERE inspection_id = ? ORDER BY step_order ASC')
    .bind(inspection.id)
    .all<CheckpointRow>();

  return { inspection, checkpoints: results ?? [] };
}

export function generateSecureToken(length = 12): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let token = '';
  for (let i = 0; i < length; i++) {
    token += alphabet[bytes[i] % alphabet.length];
  }
  return token;
}

export async function createInspectionWithCheckpoints(
  db: D1Database,
  input: { customerName: string; address: string; jobType: string }
): Promise<{ id: string; token: string }> {
  const id = crypto.randomUUID();
  const token = generateSecureToken(12);
  const now = new Date().toISOString();
  const steps = getStepsForJobType(input.jobType);

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO inspections (id, token, customer_name, address, job_type, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'nieuw', ?)`
      )
      .bind(id, token, input.customerName.trim(), input.address.trim(), input.jobType.trim(), now),
  ];

  for (const step of steps) {
    statements.push(
      db
        .prepare(
          `INSERT INTO checkpoints (id, inspection_id, step_key, step_order, title, status, updated_at)
           VALUES (?, ?, ?, ?, ?, 'pending', ?)`
        )
        .bind(crypto.randomUUID(), id, step.key, step.order, step.title, now)
    );
  }

  await db.batch(statements);
  return { id, token };
}
