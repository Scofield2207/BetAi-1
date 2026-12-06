import React, { useState, useEffect, useRef } from 'react';
import { maskDeviceId } from '../utils/sensitiveData';

const configuredApiBase = import.meta.env.VITE_API_URL;
const API_BASES = [...new Set([
  import.meta.env.PROD ? 'https://betai-api-prod.onrender.com' : null,
  configuredApiBase,
  import.meta.env.DEV ? 'http://localhost:5000' : null
].filter(Boolean))];
import './AdminPage.css';

const adminFetch = async (path, token, options = {}) => {
  let lastError;

  for (const base of API_BASES) {
    let response;
    try {
      const headers = new Headers(options.headers || {});
      headers.set('Authorization', `Bearer ${token}`);

      response = await fetch(`${base}${path}`, { ...options, headers });
    } catch (error) {
      lastError = error;
      continue;
    }

    const json = await response.json().catch(() => null);
    if (response.ok && json?.success) return json;
    lastError = new Error(json?.message || `Erreur API (${response.status})`);
    if (response.status < 500 && response.status !== 404) throw lastError;
  }

  throw lastError || new Error('API administrateur inaccessible.');
};

const requestAdminToken = async (password) => {
  let lastError;

  for (const base of API_BASES) {
    let response;
    try {
      response = await fetch(`${base}/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });
    } catch (error) {
      lastError = error;
      continue;
    }

    const json = await response.json().catch(() => null);
    if (response.ok && json?.success && json.token) return json.token;
    lastError = new Error(json?.message || `Erreur API (${response.status})`);
    if (response.status < 500 && response.status !== 404) throw lastError;
  }

  throw lastError || new Error('API administrateur inaccessible.');
};

function AdminPage({ onGoHome }) {
  const [adminToken, setAdminToken] = useState(() => sessionStorage.getItem('adminToken') || '');
  const isAuthenticated = Boolean(adminToken);
  const [passwordInput, setPasswordInput] = useState('');
  const [codes, setCodes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const initializedToken = useRef('');

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const token = await requestAdminToken(passwordInput);
      sessionStorage.setItem('adminToken', token);
      setAdminToken(token);
      setPasswordInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connexion administrateur impossible.');
    } finally {
      setLoading(false);
    }
  };

  const fetchCodes = async () => {
    setLoading(true);
    setError('');
    try {
      const json = await adminFetch('/admin/ensure-default-codes', adminToken, { method: 'POST' });
      setCodes((json.data || []).map((code) => ({
        ...code,
        device_id: maskDeviceId(code.device_id)
      })));
      if (json.created > 0) setSuccess(`${json.created} codes prêts à être utilisés.`);
    } catch (err) {
      console.error('Fetch error:', err);
      setError(err instanceof Error ? err.message : 'Impossible de charger les codes.');
      if (err?.message?.includes('session expired')) {
        sessionStorage.removeItem('adminToken');
        setAdminToken('');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (adminToken && initializedToken.current !== adminToken) {
      initializedToken.current = adminToken;
      fetchCodes();
    }
  }, [adminToken]);

  const toggleCodeStatus = async (id, currentStatus) => {
    setError('');
    try {
      await adminFetch('/admin/update-code', adminToken, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, set: { is_active: !currentStatus } })
      });
      await fetchCodes();
    } catch (err) {
      console.error('Toggle error', err);
      setError('Erreur lors de la mise à jour du code.');
    }
  };

  const deleteCode = async (id) => {
    if (!confirm('Supprimer ce code ? Cette action est irréversible.')) return;
    setError('');
    try {
      await adminFetch('/admin/delete-code', adminToken, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id })
      });
      await fetchCodes();
    } catch (err) {
      console.error('Delete error', err);
      setError('Erreur lors de la suppression du code.');
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="admin-login-wrapper">
        <div className="admin-login-box">
          <h2>Administration Secrète</h2>
          <form onSubmit={handleLogin}>
            <input 
              type="password" 
              placeholder="Mot de passe" 
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
            />
            <button type="submit" className="btn-primary" disabled={loading}>
              {loading ? 'Connexion...' : 'Entrer'}
            </button>
          </form>
          {error && <p className="admin-error">{error}</p>}
          <button className="btn-ghost" onClick={onGoHome} style={{marginTop: '1rem'}}>
            Retour au site
          </button>
        </div>
      </div>
    );
  }

  const activeCodes = codes.filter(c => c.is_active && !c.is_used).length;
  const usedCodes = codes.filter(c => c.is_used).length;

  return (
    <div className="admin-dashboard">
      <header className="admin-header">
        <h1>Dashboard Administrateur</h1>
        <button className="btn-ghost" onClick={() => {
          sessionStorage.removeItem('adminToken');
          setAdminToken('');
          onGoHome();
        }}>Quitter l'Admin</button>
      </header>

      <div className="admin-stats">
        <div className="stat-card">
          <h3>Total des codes</h3>
          <p>{codes.length}</p>
        </div>
        <div className="stat-card">
          <h3>Codes Vierge (Prêts)</h3>
          <p>{activeCodes}</p>
        </div>
        <div className="stat-card">
          <h3>Codes Utilisés</h3>
          <p>{usedCodes}</p>
        </div>
      </div>

      <div className="admin-actions">
        {loading && <span>Chargement des codes...</span>}
        {success && <span className="admin-success">{success}</span>}
        {error && <span className="admin-error">{error}</span>}
      </div>

      <div className="admin-table-container">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Statut</th>
              <th>Appareil (ID)</th>
              <th>Expiration</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {codes.map(c => (
              <tr key={c.id} className={!c.is_active ? 'row-inactive' : ''}>
                <td><strong>{c.code}</strong></td>
                <td>
                  {c.is_used ? (
                    <span className="badge badge-used">Utilisé</span>
                  ) : c.is_active ? (
                    <span className="badge badge-ready">Prêt</span>
                  ) : (
                    <span className="badge badge-disabled">Désactivé</span>
                  )}
                </td>
                <td>{c.device_id ? c.device_id.substring(0, 15) + '...' : '-'}</td>
                <td>
                  {c.expires_at ? new Date(c.expires_at).toLocaleDateString() : '-'}
                </td>
                <td>
                  <button 
                    className={`btn-toggle ${c.is_active ? 'btn-danger' : 'btn-success'}`}
                    onClick={() => toggleCodeStatus(c.id, c.is_active)}
                  >
                    {c.is_active ? 'Désactiver' : 'Réactiver'}
                  </button>
                  <button className="btn-ghost" style={{marginLeft: '0.5rem'}} onClick={() => deleteCode(c.id)}>Supprimer</button>
                </td>
              </tr>
            ))}
            {codes.length === 0 && !loading && (
              <tr>
                <td colSpan="5" style={{textAlign: 'center', padding: '2rem'}}>Aucun code trouvé.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default AdminPage;
