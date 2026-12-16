import { supabase } from '../lib/supabase';

export const MODES_PAIEMENT = [
  { value: 'Espece', label: 'Espèce' },
  { value: 'Cheque', label: 'Chèque' },
  { value: 'Carte Bancaire', label: 'Carte bancaire' }
] as const;

export type ModePaiement = (typeof MODES_PAIEMENT)[number]['value'];

export interface CreditToPay {
  id: number;
  numero_contrat: string;
  assure: string;
  montant_credit: number;
  paiement: number;
  created_at: string;
}

const round = (value: number) => Math.round(value * 1000) / 1000;

export const resteAPayer = (credit: { montant_credit?: number | null; paiement?: number | null }): number =>
  Math.max(0, round((Number(credit.montant_credit) || 0) - (Number(credit.paiement) || 0)));

/** Date AAAA-MM-JJ à l'heure locale. */
export const toLocalISODate = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/**
 * Retrouve la ligne par n° de contrat + date de création. Cette date est stockée dans
 * « echeancev » ; « echeance » contient l'échéance du contrat.
 */
const findCredit = async (credit: CreditToPay) => {
  // echeancev peut avoir été écrite à l'heure UTC : près de minuit, elle diffère de la date affichée
  const dates = credit.created_at
    ? [...new Set([toLocalISODate(new Date(credit.created_at)), new Date(credit.created_at).toISOString().slice(0, 10)])]
    : [];
  if (dates.length) {
    const { data, error } = await supabase
      .from('liste_credits')
      .select('id, montant_credit, paiement')
      .eq('numero_contrat', credit.numero_contrat)
      .in('echeancev', dates);
    if (error) throw new Error(error.message);
    // L'id départage les doublons contrat + date : seule la ligne cliquée est modifiée
    const match = data?.find(row => row.id === credit.id);
    if (match) return match;
  }
  // Anciens crédits sans echeancev
  const { data, error } = await supabase
    .from('liste_credits')
    .select('id, montant_credit, paiement')
    .eq('id', credit.id)
    .eq('numero_contrat', credit.numero_contrat)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
};

/** Enregistre le paiement dans « liste_credits » uniquement (ni « rapport », ni « Cheques »). */
export const markCreditAsPaid = async (
  credit: CreditToPay,
  montant: number,
  datePaiement: string,
  modePaiement: ModePaiement
): Promise<{ solde: number }> => {
  const row = await findCredit(credit);
  if (!row) throw new Error("ce crédit n'existe plus dans liste_credits. Actualisez la page.");

  const reste = resteAPayer(row);
  if (round(Number(row.paiement) || 0) !== round(credit.paiement)) {
    throw new Error('un paiement a été enregistré entre-temps sur ce crédit. Fermez la fenêtre et actualisez la page.');
  }
  if (montant > reste) throw new Error('le montant dépasse le reste à payer.');

  const solde = round(reste - montant);
  const { data, error } = await supabase
    .from('liste_credits')
    .update({
      paiement: round((Number(row.paiement) || 0) + montant),
      solde,
      statut: solde > 0 ? 'Payé partiellement' : 'Payé en total',
      date_paiement_effectif: datePaiement,
      mode_paiement: modePaiement
    })
    .eq('id', row.id)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("la base n'a modifié aucune ligne.");
  return { solde };
};
