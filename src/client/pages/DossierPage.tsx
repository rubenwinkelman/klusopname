import { useEffect, useState } from 'preact/hooks';
import type { InspectionAdminDTO, InspectionStatus } from '../../shared/types';

interface DossierPageProps {
  id: string;
  onNavigate: (path: string) => void;
}

export function DossierPage({ id, onNavigate }: DossierPageProps) {
  const [inspection, setInspection] = useState<InspectionAdminDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [savingStatus, setSavingStatus] = useState(false);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/admin/inspections/${encodeURIComponent(id)}`)
      .then(async (res) => {
        if (res.status === 401) {
          onNavigate('/');
          return null;
        }
        if (!res.ok) throw new Error('Dossier niet gevonden');
        return (await res.json()) as { inspection: InspectionAdminDTO };
      })
      .then((data) => {
        if (data) setInspection(data.inspection);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Fout bij laden'))
      .finally(() => setLoading(false));
  }, [id]);

  async function updateStatus(status: InspectionStatus) {
    if (!inspection) return;
    setSavingStatus(true);
    try {
      const res = await fetch(`/api/admin/inspections/${encodeURIComponent(inspection.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        setInspection({ ...inspection, status });
      }
    } finally {
      setSavingStatus(false);
    }
  }

  async function deleteDossier() {
    if (!inspection) return;
    if (!window.confirm(`Dossier van ${inspection.customerName} definitief verwijderen?`)) {
      return;
    }
    const res = await fetch(`/api/admin/inspections/${encodeURIComponent(inspection.id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      onNavigate('/');
    }
  }

  if (loading) {
    return (
      <div class="container">
        <div class="card">Dossier laden...</div>
      </div>
    );
  }

  if (error || !inspection) {
    return (
      <div class="container">
        <div class="card">
          <p>{error || 'Dossier niet gevonden.'}</p>
          <button class="btn btn-secondary" onClick={() => onNavigate('/')}>
            Terug naar overzicht
          </button>
        </div>
      </div>
    );
  }

  return (
    <div class="container">
      <div style="margin-bottom:14px">
        <button class="btn btn-secondary" onClick={() => onNavigate('/')}>
          &larr; Terug naar overzicht
        </button>
      </div>

      <div class="card" style="margin-bottom:18px">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:14px; flex-wrap:wrap">
          <div>
            <h1 style="margin:0 0 4px; font-size:22px">{inspection.customerName}</h1>
            <p style="margin:0; color: var(--muted)">
              {inspection.address} &middot; {inspection.jobType}
            </p>
            <p style="margin:6px 0 0; font-size:13px; color: var(--muted)">
              Aangemaakt: {new Date(inspection.createdAt).toLocaleString('nl-NL')}
              {inspection.completedAt
                ? ` · Afgerond: ${new Date(inspection.completedAt).toLocaleString('nl-NL')}`
                : ' · Nog niet afgerond'}
              {` · AI-checks: ${inspection.aiChecksUsed}`}
            </p>
          </div>

          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap">
            <select
              value={inspection.status}
              disabled={savingStatus}
              onChange={(e) =>
                updateStatus((e.target as HTMLSelectElement).value as InspectionStatus)
              }
              style="padding:9px 12px; border-radius:8px; border:1px solid var(--border); background:#fff"
            >
              <option value="nieuw">Nieuw</option>
              <option value="bekeken">Bekeken</option>
              <option value="offerte_verstuurd">Offerte verstuurd</option>
            </select>

            <button class="btn btn-danger" onClick={deleteDossier}>
              Verwijderen
            </button>
          </div>
        </div>
      </div>

      {inspection.summary && (
        <div class="card" style="margin-bottom:18px">
          <h2 style="margin:0 0 10px; font-size:17px">Feitelijke observaties</h2>
          <pre style="margin:0; font-family:inherit; white-space:pre-wrap; line-height:1.6">
            {inspection.summary}
          </pre>
        </div>
      )}

      {inspection.videoUrl && (
        <div class="card" style="margin-bottom:18px">
          <h2 style="margin:0 0 10px; font-size:17px">Overzichtsvideo</h2>
          <video
            controls
            playsInline
            src={inspection.videoUrl}
            style="width:100%; max-height:420px; border-radius:8px; background:#000"
          />
        </div>
      )}

      <div class="card">
        <h2 style="margin:0 0 14px; font-size:17px">Beelden per schouwpunt</h2>
        <div class="grid-2" style="display:grid; grid-template-columns:1fr 1fr; gap:14px">
          {inspection.checkpoints.map((cp) => (
            <div
              key={cp.id}
              style="border:1px solid var(--border); border-radius:8px; overflow:hidden; background:#fafbf9"
            >
              {cp.photoUrl ? (
                <img
                  src={cp.photoUrl}
                  alt={cp.title}
                  onClick={() => setLightboxUrl(cp.photoUrl)}
                  style="width:100%; height:220px; object-fit:cover; display:block; cursor:zoom-in"
                />
              ) : (
                <div style="height:140px; display:flex; align-items:center; justify-content:center; color: var(--muted); background:#eef0ec; font-size:14px">
                  {cp.status === 'skipped' ? 'Overgeslagen door klant' : 'Nog geen foto'}
                </div>
              )}
              <div style="padding:12px">
                <div style="font-weight:700; margin-bottom:4px">
                  {cp.stepOrder}. {cp.title}
                </div>
                <div style="font-size:14px; color: var(--muted)">
                  {cp.aiNote || 'Geen notitie beschikbaar.'}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          style="position:fixed; inset:0; background:rgba(0,0,0,0.88); z-index:50; display:flex; align-items:center; justify-content:center; padding:16px; cursor:zoom-out"
        >
          <img
            src={lightboxUrl}
            alt="Vergrote foto"
            style="max-width:100%; max-height:100%; border-radius:8px"
          />
        </div>
      )}
    </div>
  );
}
