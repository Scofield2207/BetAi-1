-- ============================================================
-- SCHEMA BETAI SIMPLIFIÉ - Gestion des Codes d'Accès
-- ============================================================
-- 1. Copiez ce code
-- 2. Allez dans votre Dashboard Supabase > SQL Editor > New query
-- 3. Collez et exécutez (Run)
-- ============================================================

CREATE TABLE IF NOT EXISTS access_codes (
  id BIGSERIAL PRIMARY KEY,
  code VARCHAR(50) UNIQUE NOT NULL,
  plan VARCHAR(50) NOT NULL DEFAULT 'starter',
  is_active BOOLEAN DEFAULT TRUE,
  is_used BOOLEAN DEFAULT FALSE,
  duration_days INTEGER DEFAULT 60, -- Durée du code en jours (ajouté)
  features JSONB DEFAULT '[]'::jsonb,
  used_by UUID,
  device_id VARCHAR(255), -- L'appareil qui a activé le code
  activated_at TIMESTAMP WITH TIME ZONE,
  expires_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Keep existing installations compatible with code generation.
ALTER TABLE access_codes
  ADD COLUMN IF NOT EXISTS plan VARCHAR(50) NOT NULL DEFAULT 'starter',
  ADD COLUMN IF NOT EXISTS duration_days INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS features JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS used_by UUID;

CREATE TABLE IF NOT EXISTS code_activations (
  id BIGSERIAL PRIMARY KEY,
  code_id BIGINT NOT NULL REFERENCES access_codes(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  code_value VARCHAR(50) NOT NULL,
  plan_activated VARCHAR(50),
  activated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  device_id VARCHAR(255),
  expires_at TIMESTAMP WITH TIME ZONE,
  validated BOOLEAN DEFAULT FALSE,
  rejected BOOLEAN DEFAULT FALSE
);

ALTER TABLE code_activations
  ADD COLUMN IF NOT EXISTS device_id VARCHAR(255),
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS validated BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS rejected BOOLEAN DEFAULT FALSE;

-- Désactiver RLS (Row Level Security) pour faire simple (vu qu'on n'a pas d'utilisateurs authentifiés via Supabase Auth)
ALTER TABLE access_codes DISABLE ROW LEVEL SECURITY;

-- Créer quelques codes de test pour vérifier que ça marche
INSERT INTO access_codes (code, is_active, is_used)
VALUES
  ('X7K9P2M4', true, false),
  ('A1B2C3D4', true, false),
  ('Z9Y8X7W6', true, false)
ON CONFLICT (code) DO NOTHING;
