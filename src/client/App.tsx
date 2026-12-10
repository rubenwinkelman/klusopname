import { useEffect, useState } from 'preact/hooks';
import { AdminPage } from './pages/AdminPage';
import { DossierPage } from './pages/DossierPage';
import { SchouwPage } from './pages/SchouwPage';

export function App() {
  const [path, setPath] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  function navigate(nextPath: string) {
    if (nextPath !== window.location.pathname) {
      window.history.pushState({}, '', nextPath);
      setPath(nextPath);
    }
  }

  const schouwMatch = path.match(/^\/s\/([a-z0-9]+)$/i);
  if (schouwMatch) {
    return <SchouwPage token={schouwMatch[1]} />;
  }

  const dossierMatch = path.match(/^\/dossier\/([a-z0-9-]+)$/i);
  if (dossierMatch) {
    return <DossierPage id={dossierMatch[1]} onNavigate={navigate} />;
  }

  return <AdminPage onNavigate={navigate} />;
}
