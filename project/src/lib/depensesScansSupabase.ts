import { createClient } from '@supabase/supabase-js';

// Projet Supabase distinct (séparé du projet principal de l'application),
// dédié au stockage des factures/reçus scannés des dépenses (rubrique
// Gestion Financière > Gestion des Dépenses). La clé ci-dessous est une
// clé "publishable" (équivalent de la clé anon), donc sans risque à
// exposer dans le code front ; les droits d'accès sont gérés par les
// policies RLS définies sur ce projet.
const DEPENSES_SCANS_SUPABASE_URL = 'https://suwbsunyazpvgqqinvtk.supabase.co';
const DEPENSES_SCANS_SUPABASE_KEY = 'sb_publishable_JthAa80SJqKsUK3NHEbn6Q_JgS6iYz2';

export const depensesScansSupabase = createClient(DEPENSES_SCANS_SUPABASE_URL, DEPENSES_SCANS_SUPABASE_KEY);

export interface FactureDepense {
  id: number;
  depense_id: number;
  nom_fichier: string | null;
  type_fichier: string | null;
  image_base64: string;
  cree_par: string | null;
  created_at: string;
}
