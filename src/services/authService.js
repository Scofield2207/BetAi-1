import { sanitizeSession } from '../utils/sensitiveData';

const DEVICE_ID_KEY = 'betai_device_id';
const USER_ID_KEY = 'betai_user_id';
const SESSION_KEY = 'betai_auth_session';
const API_BASES = [...new Set([
  import.meta.env.PROD ? 'https://betai-api-prod.onrender.com' : null,
  import.meta.env.VITE_API_URL,
  import.meta.env.DEV ? 'http://localhost:5000' : null
].filter(Boolean))];

const generateUuid = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

// Get or create the unique device ID for this browser
export const getDeviceId = () => {
  let deviceId = localStorage.getItem(DEVICE_ID_KEY);
  if (!deviceId) {
    deviceId = `device_${generateUuid()}`;
    localStorage.setItem(DEVICE_ID_KEY, deviceId);
  }
  return deviceId;
};

const getUserId = () => {
  let userId = localStorage.getItem(USER_ID_KEY);
  if (!userId) {
    userId = generateUuid();
    localStorage.setItem(USER_ID_KEY, userId);
  }
  return userId;
};

const activateCode = async (payload) => {
  let lastError;

  for (const base of API_BASES) {
    let response;
    try {
      response = await fetch(`${base}/activate-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch (error) {
      lastError = error;
      continue;
    }

    const json = await response.json().catch(() => null);
    if (response.ok && json?.success) return json;
    lastError = new Error(json?.message || 'Code activation failed.');
    const missingRoute = response.status === 404 && (!json?.message || json.message === 'Not Found');
    if (response.status < 500 && !missingRoute) throw lastError;
  }

  throw lastError || new Error('Backend API unavailable.');
};

export const authService = {
  /**
   * Tente de se connecter avec un code.
   * @param {string} code Le code de connexion
   * @returns {Object} { success: boolean, error?: string, session?: Object }
   */
  login: async (code) => {
    if (!code || typeof code !== 'string') {
      return { success: false, error: "Code invalide." };
    }

    const cleanCode = code.trim().toUpperCase();
    const deviceId = getDeviceId();

    try {
      const result = await activateCode({
        code: cleanCode,
        deviceId,
        userId: getUserId()
      });
      const expiresAt = result.expiresAt ? new Date(result.expiresAt).getTime() : null;

      const session = {
        deviceId,
        expiresAt: expiresAt,
        loginTime: Date.now()
      };

      localStorage.setItem(SESSION_KEY, JSON.stringify(session));

      return { success: true, session: sanitizeSession(session) };
    } catch (err) {
      console.error('Access code login failed:', err);
      return { success: false, error: err.message || 'Erreur de connexion au serveur.' };
    }
  },

  /**
   * Vérifie si la session actuelle est valide.
   * @returns {Object|null} La session si valide, sinon null
   */
  getSession: () => {
    try {
      const sessionStr = localStorage.getItem(SESSION_KEY);
      if (!sessionStr) return null;

      const session = JSON.parse(sessionStr);
      
      if (session.isAdmin || session.role === 'admin' || !session.expiresAt || Date.now() > session.expiresAt) {
        authService.logout();
        return null;
      }

      if (session.deviceId !== getDeviceId()) {
        authService.logout();
        return null;
      }

      return sanitizeSession(session);
    } catch {
      authService.logout();
      return null;
    }
  },

  /**
   * Déconnecte l'utilisateur de l'appareil courant.
   */
  logout: () => {
    localStorage.removeItem(SESSION_KEY);
  },

  /**
   * Calcule le nombre de jours restants
   */
  getDaysRemaining: () => {
    const session = authService.getSession();
    if (!session) return 0;
    const diff = session.expiresAt - Date.now();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  }
};

export default authService;
