/*
  # Table des scans de factures/recus de depenses

  ATTENTION : cette migration doit etre executee dans le SQL Editor du
  PROJET SUPABASE EXTERNE dedie au stockage des scans
  (https://suwbsunyazpvgqqinvtk.supabase.co), PAS dans le projet
  principal de l'application. depense_id fait reference a l'id de la
  table `depenses` du projet principal, mais comme il s'agit de deux
  projets Supabase distincts, aucune contrainte de cle etrangere n'est
  possible entre eux : la coherence est maintenue uniquement cote
  application.

  1. Nouvelle table
    - `factures_depenses`
      - `id` (bigserial, cle primaire)
      - `depense_id` (bigint) : id de la depense (table `depenses` du
        projet principal)
      - `nom_fichier` (text, nullable)
      - `type_fichier` (text, nullable) : type MIME du fichier scanne
      - `image_base64` (text) : fichier scanne encode en base64 (data URL)
      - `cree_par` (text, nullable)
      - `created_at` (timestamptz)

  2. Securite
    - RLS active, acces complet (lecture/ecriture) pour anon, puisque
      l'application utilise uniquement la cle publishable (anon) pour
      ce projet.
*/

CREATE TABLE IF NOT EXISTS factures_depenses (
  id bigserial PRIMARY KEY,
  depense_id bigint NOT NULL,
  nom_fichier text,
  type_fichier text,
  image_base64 text NOT NULL,
  cree_par text,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE factures_depenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow anonymous all" ON factures_depenses;
CREATE POLICY "Allow anonymous all" ON factures_depenses
  FOR ALL TO anon USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_factures_depenses_depense_id ON factures_depenses(depense_id);
