import React, { useState, useEffect } from 'react';
import { redactCodesForAdmin } from '../utils/sensitiveData';

const configuredApiBase = import.meta.env.VITE_API_URL;
const API_BASES = [...new Set([
  configuredApiBase,
  import.meta.env.PROD ? 'https://monapi.onrender.com' : null,
  import.meta.env.PROD ? 'https://betai-backend.onrender.com' : null,
  'http://localhost:5000'
].filter(Boolean))];
import './AdminPage.css';

const ADMIN_PASSWORD = 'SUPERADMIN2026';

const adminFetch = async (path, options = {}) => {
  let lastError;

  for (const base of API_BASES) {
    try {
      const headers = new Headers(options.headers || {});
      headers.set('x-admin-key', 'admin_key');
      headers.set('x-admin-password', ADMIN_PASSWORD);

      const response = await fetch(`${base}${path}`, { ...options, headers });
      const json = await response.json().catch(() => null);

      if (response.ok && json?.success) return json;
      lastError = new Error(json?.message || `Erreur API (${response.status})`);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error('API administrateur inaccessible.');
};

function AdminPage({ onGoHome }) {
  const [isAuthenticated, setIsAuthenticated] = useState(() => sessionStorage.getItem('adminAuth') === 'true');
  const [passwordInput, setPasswordInput] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  
  useEffect(() => {
    if (isAuthenticated) {
      fetchCodes();
    }
  }, [isAuthenticated]);
  
  const [codes, setCodes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleLogin = (e) => {
    e.preventDefault();
    const normalizedPassword = passwordInput.trim().toUpperCase();

    if (normalizedPassword === ADMIN_PASSWORD) {
      sessionStorage.setItem('adminAuth', 'true');
      setAdminPassword(normalizedPassword);
      setIsAuthenticated(true);
    } else {
      setError('Mot de passe incorrect.');
    }
  };

  const fetchCodes = async () => {
    setLoading(true);
    setError('');
    try {
      const json = await adminFetch('/admin/list-codes');
      setCodes(redactCodesForAdmin(json.data || []));
    } catch (err) {
      console.error('Fetch error:', err);
      setError('Impossible de charger les codes.');
    }
    setLoading(false);
  };

  const generateCodeString = () => {
    // On exclut les lettres/chiffres ambigus (O, 0, I, 1)
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let result = '';
    for (let i = 0; i < 8; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
  };

  const handleGenerate400Codes = async () => {
    setLoading(true);
    setError('');
    setSuccess('');
    const newCodes = [];
    for (let i = 0; i < 400; i++) {
      newCodes.push({
        code: generateCodeString(),
        is_active: true,
        is_used: false,
        plan: 'starter',
        duration_days: 90,
        created_at: new Date().toISOString()
      });
    }

    try {
      const json = await adminFetch('/admin/create-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codes: newCodes })
      });
      setSuccess('400 nouveaux codes générés avec succès !');
      fetchCodes();
    } catch (err) {
      console.error('Insert error:', err);
      setError(err instanceof Error ? err.message : 'Erreur lors de la génération des codes.');
    }
    setLoading(false);
  };

  const handleGenerateSpecificCodes = async (count, durationDays, planName) => {
    const newCodes = [];
    for (let i = 0; i < count; i++) {
      newCodes.push({ 
        code: generateCodeString(), 
        is_active: true, 
        is_used: false,
        duration_days: durationDays,
        plan: planName,
        created_at: new Date().toISOString()
      });
    }

    try {
      await adminFetch('/admin/create-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codes: newCodes })
      });
      setSuccess(`${count} codes générés (${planName})`);
      fetchCodes();
    } catch (err) {
      console.error('Insert error:', err);
      setError(err instanceof Error ? err.message : 'Erreur lors de la génération des codes.');
    }
  };

  const toggleCodeStatus = async (id, currentStatus) => {
    setError('');
    try {
      await adminFetch('/admin/update-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, set: { is_active: !currentStatus } })
      });
      fetchCodes();
    } catch (err) {
      console.error('Toggle error', err);
      setError('Erreur lors de la mise à jour du code.');
    }
  };

  const deleteCode = async (id) => {
    if (!confirm('Supprimer ce code ? Cette action est irréversible.')) return;
    setError('');
    try {
      await adminFetch('/admin/delete-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id })
      });
      fetchCodes();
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
              onChange={(e) => setPasswordInput(e.target.value.toUpperCase())}
              required
            />
            <button type="submit" className="btn-primary">Entrer</button>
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
          sessionStorage.removeItem('adminAuth');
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
        <button
          className="btn-primary"
          onClick={handleGenerate400Codes}
          disabled={loading}
        >
          {loading ? 'Génération...' : '+ Générer 400 codes (3 mois)'}
        </button>
        <button
          className="btn-secondary"
          onClick={async () => {
            setLoading(true); setError(''); setSuccess('');
            try { await handleGenerateSpecificCodes(100, 30, 'one_month_trial'); } catch (e) { console.error(e); setError('Erreur génération 1 mois'); }
            setLoading(false);
          }}
          disabled={loading}
          style={{ marginLeft: '0.5rem' }}
        >
          {loading ? 'Génération...' : '+ Générer 100 codes (1 mois)'}
        </button>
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
