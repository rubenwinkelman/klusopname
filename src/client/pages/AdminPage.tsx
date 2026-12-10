import { useEffect, useState } from 'preact/hooks';
import { JOB_TYPES } from '../../shared/steps';
import type { InspectionAdminDTO } from '../../shared/types';

interface AdminPageProps {
  onNavigate: (path: string) => void;
}

const STATUS_LABELS: Record<string, string> = {
  nieuw: 'Nieuw',
  bekeken: 'Bekeken',
  offerte_verstuurd: 'Offerte verstuurd',
};

export function AdminPage({ onNavigate }: AdminPageProps) {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [pin, setPin] = useState('');
  const [loginError, setLoginError] = useState('');

  const [inspections, setInspections] = useState<InspectionAdminDTO[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [address, setAddress] = useState('');
  const [jobType, setJobType] = useState<string>(JOB_TYPES[0]);
  const [creating, setCreating] = useState(false);
  const [createdLink, setCreatedLink] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');

  async function checkSession() {
    const res = await fetch('/api/admin/session');
    const data = (await res.json()) as { authenticated: boolean };
    setAuthenticated(data.authenticated);
    if (data.authenticated) {
      await loadInspections();
    }
  }

  async function loadInspections() {
    const res = await fetch('/api/admin/inspections');
    if (res.status === 401) {
      setAuthenticated(false);
      return;
    }
    const data = (await res.json()) as { inspections: InspectionAdminDTO[] };
    setInspections(data.inspections);
  }

  useEffect(() => {
    void checkSession();
  }, []);

  async function handleLogin(e: Event) {
    e.preventDefault();
    setLoginError('');
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      setLoginError(err.error || 'Inloggen mislukt.');
      return;
    }
    setPin('');
    setAuthenticated(true);
    await loadInspections();
  }

  async function handleLogout() {
    await fetch('/api/admin/logout', { method: 'POST' });
    setAuthenticated(false);
    setInspections([]);
  }

  async function handleCreate(e: Event) {
    e.preventDefault();
    setFormError('');
    setCreatedLink(null);
    setCreating(true);
    try {
      const res = await fetch('/api/admin/inspections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerName, address, jobType }),
      });
      const data = (await res.json()) as { inspection?: InspectionAdminDTO; error?: string };
      if (!res.ok || !data.inspection) {
        setFormError(data.error || 'Kon schouwlink niet aanmaken.');
        return;
      }
      const link = `${window.location.origin}/s/${data.inspection.token}`;
      setCreatedLink(link);
      setCustomerName('');
      setAddress('');
      setInspections((prev) => [data.inspection!, ...prev]);
    } finally {
      setCreating(false);
    }
  }

  async function copyWhatsAppText(item: { id: string; customerName: string; token: string }) {
    const link = `${window.location.origin}/s/${item.token}`;
    const text = `Hoi ${item.customerName}, om alvast een goede indruk te krijgen van de tuin kunt u via deze link in 1 minuut een korte video-schouw doen (geen app nodig): ${link}`;
    await navigator.clipboard.writeText(text);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 2200);
  }

  if (authenticated === null) {
    return (
      <div class="container">
        <div class="card">Laden...</div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div class="container" style="max-width: 400px; margin-top: 48px">
        <div class="card">
          <h1 style="margin:0 0 6px; font-size:21px">Hoveniersportaal</h1>
          <p style="margin:0 0 18px; color: var(--muted); font-size:14px">
            Vul de pincode in om schouwen aan te maken en dossiers te bekijken.
          </p>
          <form onSubmit={handleLogin}>
            <div class="field">
              <label for="pin">Pincode</label>
              <input
                id="pin"
                type="password"
                inputMode="numeric"
                value={pin}
                onInput={(e) => setPin((e.target as HTMLInputElement).value)}
                placeholder="••••"
                required
              />
            </div>
            {loginError && <p style="color: var(--danger); margin:0 0 12px; font-size:14px">{loginError}</p>}
            <button type="submit" class="btn btn-primary" style="width:100%">
              Inloggen
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div class="container">
      <header style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px; gap:12px; flex-wrap:wrap">
        <div>
          <h1 style="margin:0; font-size:22px">Slimme Video-Schouw</h1>
          <p style="margin:2px 0 0; color: var(--muted); font-size:14px">
            Stuur een schouwlink en bekijk binnengekomen tuindossiers
          </p>
        </div>
        <button class="btn btn-secondary" onClick={handleLogout}>
          Uitloggen
        </button>
      </header>

      <div class="card" style="margin-bottom:20px">
        <h2 style="margin:0 0 14px; font-size:17px">Nieuwe schouw-link aanmaken</h2>
        <form onSubmit={handleCreate}>
          <div class="grid-2" style="display:grid; grid-template-columns:1fr 1fr; gap:12px">
            <div class="field">
              <label for="customerName">Klantnaam</label>
              <input
                id="customerName"
                value={customerName}
                onInput={(e) => setCustomerName((e.target as HTMLInputElement).value)}
                placeholder="Bijv. Fam. De Vries"
                required
              />
            </div>
            <div class="field">
              <label for="address">Adres / plaats</label>
              <input
                id="address"
                value={address}
                onInput={(e) => setAddress((e.target as HTMLInputElement).value)}
                placeholder="Bijv. Kerkstraat 12, Amersfoort"
                required
              />
            </div>
          </div>

          <div class="field" style="max-width:340px">
            <label for="jobType">Type klus</label>
            <select
              id="jobType"
              value={jobType}
              onChange={(e) => setJobType((e.target as HTMLSelectElement).value)}
            >
              {JOB_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          {formError && <p style="color: var(--danger); margin:0 0 12px">{formError}</p>}

          <button type="submit" class="btn btn-primary" disabled={creating}>
            {creating ? 'Aanmaken...' : 'Schouwlink aanmaken'}
          </button>
        </form>

        {createdLink && (
          <div style="margin-top:16px; padding:12px; background: var(--brand-soft); border-radius:8px; border:1px solid #b7d7c2">
            <div style="font-weight:700; margin-bottom:6px">Link aangemaakt:</div>
            <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center">
              <code style="background:#fff; padding:6px 10px; border-radius:6px; border:1px solid var(--border); word-break:break-all">
                {createdLink}
              </code>
              <a href={createdLink} target="_blank" rel="noreferrer" class="btn btn-secondary">
                Open schouw
              </a>
            </div>
          </div>
        )}
      </div>

      <div class="card">
        <h2 style="margin:0 0 14px; font-size:17px">Schouwen ({inspections.length})</h2>
        {inspections.length === 0 ? (
          <p style="color: var(--muted); margin:0">Nog geen schouwen aangemaakt.</p>
        ) : (
          <div style="display:flex; flex-direction:column; gap:10px">
            {inspections.map((item) => {
              const doneSteps = item.checkpoints.filter((c) => c.status !== 'pending').length;
              return (
                <div
                  key={item.id}
                  style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; padding:12px; border:1px solid var(--border); border-radius:8px"
                >
                  <div>
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap">
                      <strong>{item.customerName}</strong>
                      <span class={`badge badge-${item.status}`}>
                        {STATUS_LABELS[item.status] || item.status}
                      </span>
                    </div>
                    <div style="font-size:14px; color: var(--muted); margin-top:2px">
                      {item.address} &middot; {item.jobType} &middot; {doneSteps}/{item.checkpoints.length} stappen
                      {item.completedAt ? ' · Afgerond' : ' · Openstaand'}
                    </div>
                  </div>

                  <div style="display:flex; gap:8px; flex-wrap:wrap">
                    <button
                      class="btn btn-secondary"
                      onClick={() => copyWhatsAppText(item)}
                    >
                      {copiedId === item.id ? 'Gekopieerd!' : 'Kopieer WhatsApp-bericht'}
                    </button>
                    <button
                      class="btn btn-primary"
                      onClick={() => onNavigate(`/dossier/${item.id}`)}
                    >
                      Open dossier
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
