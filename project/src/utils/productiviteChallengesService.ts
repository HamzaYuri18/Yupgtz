import { supabase } from '../lib/supabase';

export type ChallengeStatut = 'En cours' | 'Terminé';

export interface ProductiviteChallenge {
  id: string;
  label: string;
  statut: ChallengeStatut;
  updated_by: string | null;
  updated_at: string | null;
}

export const getProductiviteChallenges = async (): Promise<ProductiviteChallenge[]> => {
  const { data, error } = await supabase.from('productivite_challenges').select('*');
  if (error) {
    console.error('Erreur lors de la récupération des challenges de productivité:', error);
    return [];
  }
  return data || [];
};

export const setProductiviteChallengeStatut = async (
  id: string,
  label: string,
  statut: ChallengeStatut,
  username: string
): Promise<boolean> => {
  const { error } = await supabase.from('productivite_challenges').upsert(
    { id, label, statut, updated_by: username, updated_at: new Date().toISOString() },
    { onConflict: 'id' }
  );
  if (error) {
    console.error('Erreur lors de la mise à jour du statut du challenge:', error);
    return false;
  }
  return true;
};
