import { createClient } from '@supabase/supabase-js';

// Configuration depuis les variables d'environnement
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

// Validation des clés
if (!supabaseUrl || !supabaseKey) {
  console.error('❌ Clés Supabase manquantes. Vérifiez vos fichiers .env.local ou .env.production');
}

// Création du client Supabase (fallback vers un mock en dev si les clés manquent)
let supClient;
if (supabaseUrl && supabaseKey) {
  supClient = createClient(supabaseUrl, supabaseKey);
} else {
  // eslint-disable-next-line no-console
  console.warn('Supabase URL or publishable key missing — using local mock client');
  try {
    // Using require so this file can still be bundled by Vite
    supClient = require('../utils/supabaseMock').createClient();
  } catch (e) {
    console.error('Failed to load supabase mock', e);
    supClient = createClient(supabaseUrl || '', supabaseKey || '');
  }
}

export const supabase = supClient;
