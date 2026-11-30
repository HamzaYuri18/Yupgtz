/*
  # Statut des challenges de productivite (gere par Hamza)

  1. Nouvelle table
    - `productivite_challenges`
      - `id` (text, cle primaire) : identifiant stable du challenge
        (ex: 'promo' pour la banniere "Challenge Productivite", ou
        'bonus_2026-06' / 'bonus_2026-07' / 'bonus_2026-08' pour les
        challenges mensuels de bonus)
      - `label` (text) : libelle affiche
      - `statut` (text) : 'En cours' ou 'Termine'
      - `updated_by` (text, nullable)
      - `updated_at` (timestamptz)

  2. Usage
    - Un challenge sans ligne (ou avec statut 'En cours') est considere
      actif : les rappels associes (banniere promo sur l'Accueil,
      notification de productivite) continuent de s'afficher.
    - Une fois passe a 'Termine' par Hamza, ces rappels ne s'affichent
      plus.

  3. Securite
    - RLS active, acces complet (lecture/ecriture) pour authenticated
      et anon, au meme titre que le reste de l'application. Le controle
      "Hamza seulement peut modifier" est applique cote application.
*/

CREATE TABLE IF NOT EXISTS productivite_challenges (
  id text PRIMARY KEY,
  label text NOT NULL,
  statut text NOT NULL DEFAULT 'En cours' CHECK (statut IN ('En cours', 'Terminé')),
  updated_by text,
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE productivite_challenges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated access" ON productivite_challenges;
DROP POLICY IF EXISTS "Allow anonymous all" ON productivite_challenges;
CREATE POLICY "Allow authenticated access" ON productivite_challenges
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Allow anonymous all" ON productivite_challenges
  FOR ALL TO anon USING (true) WITH CHECK (true);
