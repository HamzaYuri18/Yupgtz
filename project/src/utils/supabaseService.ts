import { supabase } from '../lib/supabase';
import { getSessionDate, getSession } from './auth';

const monthsFR = [
  'janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'
];

// Types pour les données de crédit
interface CreditData {
  id: number;
  numero_contrat: string;
  prime: number;
  assure: string;
  branche: string;
  montant_credit: number;
  paiement?: number;
  solde?: number;
  statut: string;
  date_paiement_prevue?: string;
  date_paiement_effectif?: string;
  created_at: string;
  mode_paiement?: string;
  numero_cheque?: string;
  banque_cheque?: string;
  date_encaissement_prevue?: string;
  echeance?: string | null;
}

export interface DuplicateCreditGroup {
  key: string;
  numero_contrat: string;
  echeance: string;
  credits: CreditData[];
}

interface ChequeData {
  numeroCheque: string;
  banque: string;
  dateEncaissementPrevue: string;
}

interface ContractData {
  type?: string;
  branch?: string;
  contractNumber?: string;
  premiumAmount: string | number;
  insuredName?: string;
  paymentMode?: string;
  paymentType?: string;
  createdBy?: string;
  paymentDate?: string;
  creditAmount?: string | number;
  xmlData?: {
    maturity?: string;
  };
  echeance?: string;
  telephone?: string;
  numeroAttestation?: string;
}

interface RapportData {
  type: string | null;
  branche: string | null;
  numero_contrat: string;
  prime: number;
  montant: number;
  montant_recu: number;
  date_operation: string;
  assure: string;
  mode_paiement: string | null;
  type_paiement: string | null;
  cree_par: string;
  montant_credit?: number | null;
  date_paiement_prevue?: string | null;
  echeance?: string | null;
  date_depense?: string | null;
  type_depense?: string | null;
  date_recette?: string | null;
  type_recette?: string | null;
  date_ristourne?: string | null;
  date_paiement_ristourne?: string | null;
  client?: string | null;
  date_sinistre?: string | null;
  date_paiement_sinistre?: string | null;
  numero_sinistre?: string | null;
  created_at?: string;
}

// Fonction pour sauvegarder un contrat dans la table rapport
export const saveContractToRapport = async (contractData: ContractData): Promise<boolean> => {
  try {
    console.log('📊 Sauvegarde du contrat dans la table rapport...');

    const primeValue = Number(contractData.premiumAmount);
    if (isNaN(primeValue) || primeValue <= 0) {
      console.error('❌ Montant de prime invalide:', contractData.premiumAmount);
      return false;
    }

    // Gérer le montant crédit
    let montantCreditValue: number | null = null;
    if (contractData.paymentType === 'Crédit') {
      montantCreditValue = contractData.creditAmount ? Number(contractData.creditAmount) : primeValue;
      
      if (montantCreditValue > primeValue) {
        console.warn('⚠️ Crédit supérieur à la prime, ajustement automatique');
        montantCreditValue = primeValue;
      }
    }

    // Mapper les types de contrat
    let rapportType = contractData.type;
    if (contractData.type === 'Avenant changement de véhicule') {
      rapportType = 'Avenant';
    }

    // Préparer les données
    const sessionDate = getSessionDate();
    const insertData: RapportData = {
      type: rapportType || null,
      branche: contractData.branch || null,
      numero_contrat: contractData.contractNumber || '',
      prime: primeValue,
      montant: primeValue,
      montant_recu: primeValue,
      date_operation: sessionDate,
      assure: contractData.insuredName || '',
      mode_paiement: contractData.paymentMode || null,
      type_paiement: contractData.paymentType || null,
      cree_par: contractData.createdBy || '',
      montant_credit: montantCreditValue,
      date_paiement_prevue: contractData.paymentType === 'Crédit' ? contractData.paymentDate : null,
      echeance: contractData.type === 'Terme' && contractData.xmlData?.maturity ?
        convertExcelDateToISO(contractData.xmlData.maturity) : null,
      date_depense: null,
      type_depense: null,
      date_recette: null,
      type_recette: null,
      date_ristourne: null,
      date_paiement_ristourne: null,
      client: null,
      date_sinistre: null,
      date_paiement_sinistre: null,
      numero_sinistre: null
    };

    // Vérifier les doublons dans rapport
    const { data: existing } = await supabase
      .from('rapport')
      .select('id')
      .eq('numero_contrat', insertData.numero_contrat)
      .eq('type', insertData.type)
      .eq('date_operation', insertData.date_operation)
      .maybeSingle();

    if (existing) {
      console.log('⚠️ Contrat déjà existant dans rapport, pas d\'insertion');
      return true;
    }

    const { data, error } = await supabase
      .from('rapport')
      .insert([insertData])
      .select();

    if (error) {
      console.error('❌ Erreur lors de la sauvegarde dans rapport:', error);
      return false;
    }

    console.log('✅ Contrat sauvegardé dans rapport avec succès');

    // Sauvegarder automatiquement dans liste_credits si type paiement Crédit
    if (contractData.paymentType === 'Crédit') {
      await saveCreditContract({
        contractNumber: contractData.contractNumber,
        insuredName: contractData.insuredName,
        premiumAmount: contractData.premiumAmount,
        creditAmount: contractData.creditAmount ? Number(contractData.creditAmount) : primeValue,
        paymentDate: contractData.paymentDate || '',
        branch: contractData.branch,
        createdBy: contractData.createdBy,
        telephone: contractData.telephone
      });
    }

    return true;
  } catch (error) {
    console.error('❌ Erreur générale lors de la sauvegarde dans rapport:', error);
    return false;
  }
};

// FONCTION CRITIQUE : Mise à jour du paiement de crédit avec double vérification
export interface CreditPaymentResult {
  success: boolean;
  error?: string;
}

export const updateCreditPayment = async (
  id: number,
  montantPaiement: number,
  assure: string,
  modePaiement: 'Espece' | 'Cheque' | 'Carte Bancaire',
  numeroContrat?: string,
  chequeData?: ChequeData,
  customDatePaiement?: string
): Promise<CreditPaymentResult> => {
  try {
    // 1. Récupérer le crédit actuel
    const { data: creditActuel, error: fetchError } = await supabase
      .from('liste_credits')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchError || !creditActuel) {
      return { success: false, error: 'Impossible de récupérer les informations du crédit' };
    }

    // 2. Calculer les nouveaux montants
    const paiementActuel = creditActuel.paiement || 0;
    const soldeActuel = creditActuel.solde || creditActuel.montant_credit;

    const nouveauPaiementTotal = paiementActuel + montantPaiement;
    const nouveauSolde = soldeActuel - montantPaiement;

    // 3. Validation des montants
    if (montantPaiement <= 0) {
      return { success: false, error: 'Montant de paiement invalide' };
    }

    if (montantPaiement > soldeActuel) {
      return { success: false, error: `Le montant dépasse le solde restant (${soldeActuel.toLocaleString('fr-FR')} DT)` };
    }

    // 4. Déterminer le nouveau statut
    let nouveauStatut = '';
    if (nouveauSolde <= 0) {
      nouveauStatut = 'Payé en total';
    } else if (nouveauPaiementTotal > 0 && nouveauSolde > 0) {
      nouveauStatut = 'Payé partiellement';
    } else {
      nouveauStatut = 'Non payé';
    }

    // 5. Mettre à jour le crédit dans liste_credits
    const updateData: Partial<CreditData> = {
      paiement: nouveauPaiementTotal,
      solde: nouveauSolde,
      date_paiement_effectif: customDatePaiement || new Date().toISOString().split('T')[0],
      statut: nouveauStatut,
      mode_paiement: modePaiement,
      ...(chequeData && {
        numero_cheque: chequeData.numeroCheque,
        banque_cheque: chequeData.banque,
        date_encaissement_prevue: chequeData.dateEncaissementPrevue
      })
    };

    const { error: updateError } = await supabase
      .from('liste_credits')
      .update(updateData)
      .eq('id', id);

    if (updateError) {
      return { success: false, error: 'Erreur lors de la mise à jour du crédit: ' + updateError.message };
    }

    // 6. Enregistrer le paiement dans la table rapport
    const datePaiement = new Date().toISOString();
    const sessionDate = getSessionDate();

    const rapportData: RapportData = {
      type: 'Paiement Crédit',
      branche: creditActuel.branche || 'Auto',
      numero_contrat: creditActuel.numero_contrat,
      prime: montantPaiement,
      montant: montantPaiement,
      montant_recu: montantPaiement,
      date_operation: sessionDate,
      assure: assure,
      mode_paiement: modePaiement,
      type_paiement: 'Au comptant',
      cree_par: 'Système',
      montant_credit: null,
      date_paiement_prevue: null,
      echeance: null,
      date_depense: null,
      type_depense: null,
      date_recette: null,
      type_recette: null,
      date_ristourne: null,
      date_paiement_ristourne: null,
      client: null,
      date_sinistre: null,
      date_paiement_sinistre: null,
      numero_sinistre: null,
      created_at: datePaiement
    };

    const { error: rapportError } = await supabase
      .from('rapport')
      .insert([rapportData]);

    if (rapportError) {
      // Rollback: restaurer les anciennes valeurs du crédit
      const { error: rollbackError } = await supabase
        .from('liste_credits')
        .update({
          paiement: paiementActuel,
          solde: soldeActuel,
          statut: creditActuel.statut,
          date_paiement_effectif: creditActuel.date_paiement_effectif,
          mode_paiement: creditActuel.mode_paiement,
          numero_cheque: creditActuel.numero_cheque,
          banque_cheque: creditActuel.banque_cheque,
          date_encaissement_prevue: creditActuel.date_encaissement_prevue
        })
        .eq('id', id);

      if (rollbackError) {
        console.error('❌ ERREUR CRITIQUE: Rollback échoué pour le crédit', id, ':', rollbackError);
      }

      return { success: false, error: 'Erreur lors de l\'enregistrement dans le rapport: ' + rapportError.message };
    }

    // 7. Si paiement par chèque, enregistrer dans la table Cheques
    if (modePaiement === 'Cheque' && chequeData && numeroContrat) {
      const { error: chequeError } = await supabase
        .from('Cheques')
        .insert([{
          Numero_Contrat: numeroContrat,
          Assure: assure,
          Numero_Cheque: chequeData.numeroCheque,
          Titulaire_Cheque: assure,
          Montant: montantPaiement.toString(),
          Date_Encaissement_prévue: chequeData.dateEncaissementPrevue,
          Banque: chequeData.banque,
          Statut: 'Non Encaissé',
          created_at: new Date().toISOString()
        }]);

      if (chequeError) {
        // Le chèque n'a pas pu être enregistré — on rollback le rapport et le crédit
        await supabase
          .from('rapport')
          .delete()
          .eq('numero_contrat', creditActuel.numero_contrat)
          .eq('type', 'Paiement Crédit')
          .eq('montant', montantPaiement)
          .order('created_at', { ascending: false })
          .limit(1);

        await supabase
          .from('liste_credits')
          .update({
            paiement: paiementActuel,
            solde: soldeActuel,
            statut: creditActuel.statut,
            date_paiement_effectif: creditActuel.date_paiement_effectif,
            mode_paiement: creditActuel.mode_paiement,
            numero_cheque: creditActuel.numero_cheque,
            banque_cheque: creditActuel.banque_cheque,
            date_encaissement_prevue: creditActuel.date_encaissement_prevue
          })
          .eq('id', id);

        return { success: false, error: 'Erreur lors de l\'enregistrement du chèque: ' + chequeError.message };
      }
    }

    return { success: true };
  } catch (error) {
    console.error('❌ Erreur générale lors de la mise à jour du paiement:', error);
    return { success: false, error: 'Erreur inattendue lors du traitement du paiement' };
  }
};

// Fonction de vérification pour confirmer l'enregistrement
export const verifyPaymentInBothTables = async (
  creditId: number,
  montantPaiement: number
): Promise<{ success: boolean; listeCredits?: CreditData; rapport?: any }> => {
  try {
    console.log('🔍 Vérification du paiement dans les deux tables...');

    // Vérifier dans liste_credits
    const { data: creditData, error: creditError } = await supabase
      .from('liste_credits')
      .select('*')
      .eq('id', creditId)
      .maybeSingle();

    if (creditError) {
      console.error('❌ Erreur vérification liste_credits:', creditError);
      return { success: false };
    }

    // Vérifier dans rapport
    const { data: rapportData, error: rapportError } = await supabase
      .from('rapport')
      .select('*')
      .eq('numero_contrat', creditData.numero_contrat)
      .eq('type', 'Paiement Crédit')
      .eq('montant', montantPaiement)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (rapportError) {
      console.error('❌ Erreur vérification rapport:', rapportError);
      return { success: false };
    }

    console.log('✅ Vérification réussie dans les deux tables');
    return {
      success: true,
      listeCredits: creditData,
      rapport: rapportData
    };
  } catch (error) {
    console.error('❌ Erreur lors de la vérification:', error);
    return { success: false };
  }
};

// Fonction pour sauvegarder un crédit
export const saveCreditContract = async (contractData: ContractData): Promise<boolean> => {
  try {
    console.log('💳 Sauvegarde du crédit...');

    const primeValue = Number(contractData.premiumAmount);
    if (isNaN(primeValue) || primeValue <= 0) {
      console.error('❌ Montant de prime invalide:', contractData.premiumAmount);
      return false;
    }

    // Calculer le montant crédit
    let creditAmountValue = contractData.creditAmount ? Number(contractData.creditAmount) : primeValue;
    if (creditAmountValue > primeValue) {
      creditAmountValue = primeValue;
    }

    const cleanedContractNumber = (contractData.contractNumber || '').trim().toUpperCase();
    const echeanceValue = contractData.echeance || contractData.xmlData?.maturity || null;

    // Vérifier si le crédit existe déjà: clé = numéro_contrat + échéance du contrat
    let existingCreditData: any[] | null = null;
    if (echeanceValue) {
      const { data } = await supabase
        .from('liste_credits')
        .select('id')
        .eq('numero_contrat', cleanedContractNumber)
        .eq('echeance', echeanceValue)
        .limit(1);
      existingCreditData = data;
    } else {
      const { data } = await supabase
        .from('liste_credits')
        .select('id')
        .eq('numero_contrat', cleanedContractNumber)
        .is('echeance', null)
        .limit(1);
      existingCreditData = data;
    }

    if (existingCreditData && existingCreditData.length > 0) {
      console.log('⚠️ Crédit déjà dans liste_credits (même contrat + même échéance), ignoré');
      return true;
    }

    // echeancev = created_at converted to date (YYYY-MM-DD), used to match
    // credits between rapport (date_operation) and liste_credits (echeancev)
    const now = new Date();
    const echeancevValue = now.toISOString().split('T')[0];

    const { data, error } = await supabase
      .from('liste_credits')
      .insert([{
        numero_contrat: cleanedContractNumber,
        prime: primeValue,
        assure: contractData.insuredName,
        branche: contractData.branch,
        montant_credit: creditAmountValue,
        date_paiement_prevue: contractData.paymentDate,
        cree_par: contractData.createdBy,
        statut: 'Non payé',
        solde: creditAmountValue,
        paiement: 0,
        telephone: contractData.telephone || null,
        echeance: echeanceValue,
        echeancev: echeancevValue
      }]);

    if (error) {
      console.error('❌ Erreur lors de la sauvegarde du crédit:', error);
      return false;
    }

    console.log('✅ Crédit sauvegardé avec succès');
    return true;
  } catch (error) {
    console.error('❌ Erreur générale lors de la sauvegarde du crédit:', error);
    return false;
  }
};

// Fonction pour rechercher un crédit par numéro de contrat
export const searchCreditByContractNumber = async (contractNumber: string): Promise<CreditData | null> => {
  try {
    const { data, error } = await supabase
      .from('liste_credits')
      .select('*')
      .eq('numero_contrat', contractNumber)
      .maybeSingle();

    if (error) return null;
    return data;
  } catch (error) {
    console.error('Erreur recherche crédit:', error);
    return null;
  }
};

// Fonction pour rechercher des crédits de manière flexible avec created_at (date simple)
// Fonction pour rechercher des crédits de manière flexible avec conversion de timestampz en date
// Fonction pour rechercher des crédits de manière flexible avec tolérance et correction du mois
// Fonction pour rechercher des crédits de manière flexible avec tolérance et correction d// Fonction pour rechercher des crédits de manière flexible - VERSION CORRIGÉE
export const searchCreditFlexible = async (
  contractNumber?: string | null,
  insuredName?: string | null,
  creditDate?: string | null,
  searchMonth?: string | null,
  searchYear?: string | null
): Promise<CreditData[]> => {
  try {
    console.log('🔍 Recherche flexible crédit avec paramètres:', {
      contractNumber,
      insuredName,
      creditDate,
      searchMonth,
      searchYear
    });

    let query = supabase.from('liste_credits').select('*');

    // Recherche par numéro de contrat + date de création
    if (contractNumber && creditDate) {
      console.log('🔍 Recherche par numéro contrat + date création');
      query = query
        .ilike('numero_contrat', `%${contractNumber}%`)
        .gte('created_at', `${creditDate}T00:00:00`)
        .lte('created_at', `${creditDate}T23:59:59`);
    }
    // Recherche par nom assuré + date de création avec tolérance
    else if (insuredName && creditDate) {
      console.log('🔍 Recherche par nom assuré + date création avec tolérance');
      const cleanedName = insuredName.trim();
      
      if (cleanedName.length <= 3) {
        query = query.ilike('assure', `%${cleanedName}%`);
      } else {
        // Recherche avec variations pour tolérance
        const patterns = [
          `%${cleanedName}%`,
          `%${cleanedName.slice(0, -1)}%`,
          `%${cleanedName.slice(1)}%`
        ];
        query = query.or(patterns.map(pattern => `assure.ilike.${pattern}`).join(','));
      }
      
      query = query
        .gte('created_at', `${creditDate}T00:00:00`)
        .lte('created_at', `${creditDate}T23:59:59`);
    }
    // RECHERCHE PAR MOIS ET ANNÉE - VERSION CORRIGÉE
    else if (searchMonth && searchYear) {
      console.log('🔍 Recherche par mois/année - version corrigée:', { searchMonth, searchYear });
      
      // Mapping complet des mois
      const monthMapping: { [key: string]: string } = {
        'janvier': '01', 'janv': '01', 'jan': '01',
        'février': '02', 'fevrier': '02', 'fev': '02', 'fév': '02',
        'mars': '03', 'mar': '03',
        'avril': '04', 'avr': '04',
        'mai': '05', 
        'juin': '06', 'jun': '06',
        'juillet': '07', 'juil': '07', 'jui': '07',
        'août': '08', 'aout': '08', 'aou': '08',
        'septembre': '09', 'sept': '09', 'sep': '09',
        'octobre': '10', 'oct': '10',
        'novembre': '11', 'nov': '11',
        'décembre': '12', 'decembre': '12', 'dec': '12', 'déc': '12'
      };

      const cleanedMonth = searchMonth.trim().toLowerCase();
      let monthNumber = monthMapping[cleanedMonth];

      // Si pas trouvé directement, chercher une correspondance partielle
      if (!monthNumber) {
        for (const [key, value] of Object.entries(monthMapping)) {
          if (cleanedMonth.includes(key) || key.includes(cleanedMonth)) {
            monthNumber = value;
            console.log(`🔄 Mois corrigé: "${searchMonth}" -> "${key}" (${value})`);
            break;
          }
        }
      }

      if (monthNumber) {
        // METHODE 1: Utiliser une plage de dates (plus fiable)
        const startDate = `${searchYear}-${monthNumber}-01`;
        
        // Calculer le dernier jour du mois
        const lastDay = new Date(parseInt(searchYear), parseInt(monthNumber), 0).getDate();
        const endDate = `${searchYear}-${monthNumber}-${lastDay}`;
        
        console.log('📅 Plage de dates pour le filtrage:', { startDate, endDate });
        
        query = query
          .gte('created_at', `${startDate}T00:00:00`)
          .lte('created_at', `${endDate}T23:59:59`);

      } else {
        console.warn('⚠️ Mois non reconnu, recherche sur toute l\'année:', searchMonth);
        // Fallback: rechercher sur toute l'année
        query = query
          .gte('created_at', `${searchYear}-01-01T00:00:00`)
          .lte('created_at', `${searchYear}-12-31T23:59:59`);
      }
    }
    // Recherche par numéro de contrat + mois + année
    else if (contractNumber && searchMonth && searchYear) {
      console.log('🔍 Recherche par numéro contrat + mois/année');
      
      const monthMapping: { [key: string]: string } = {
        'janvier': '01', 'février': '02', 'mars': '03', 'avril': '04',
        'mai': '05', 'juin': '06', 'juillet': '07', 'août': '08',
        'septembre': '09', 'octobre': '10', 'novembre': '11', 'décembre': '12'
      };

      const cleanedMonth = searchMonth.trim().toLowerCase();
      const monthNumber = monthMapping[cleanedMonth];

      if (monthNumber) {
        const startDate = `${searchYear}-${monthNumber}-01`;
        const lastDay = new Date(parseInt(searchYear), parseInt(monthNumber), 0).getDate();
        const endDate = `${searchYear}-${monthNumber}-${lastDay}`;
        
        query = query
          .ilike('numero_contrat', `%${contractNumber}%`)
          .gte('created_at', `${startDate}T00:00:00`)
          .lte('created_at', `${endDate}T23:59:59`);
      }
    }
    // Recherche par nom assuré + mois + année
    else if (insuredName && searchMonth && searchYear) {
      console.log('🔍 Recherche par nom assuré + mois/année');
      
      const monthMapping: { [key: string]: string } = {
        'janvier': '01', 'février': '02', 'mars': '03', 'avril': '04',
        'mai': '05', 'juin': '06', 'juillet': '07', 'août': '08',
        'septembre': '09', 'octobre': '10', 'novembre': '11', 'décembre': '12'
      };

      const cleanedMonth = searchMonth.trim().toLowerCase();
      const monthNumber = monthMapping[cleanedMonth];

      if (monthNumber) {
        const startDate = `${searchYear}-${monthNumber}-01`;
        const lastDay = new Date(parseInt(searchYear), parseInt(monthNumber), 0).getDate();
        const endDate = `${searchYear}-${monthNumber}-${lastDay}`;
        
        const cleanedName = insuredName.trim();
        if (cleanedName.length <= 3) {
          query = query.ilike('assure', `%${cleanedName}%`);
        } else {
          const patterns = [
            `%${cleanedName}%`,
            `%${cleanedName.slice(0, -1)}%`,
            `%${cleanedName.slice(1)}%`
          ];
          query = query.or(patterns.map(pattern => `assure.ilike.${pattern}`).join(','));
        }
        
        query = query
          .gte('created_at', `${startDate}T00:00:00`)
          .lte('created_at', `${endDate}T23:59:59`);
      }
    }
    // Recherche individuelle
    else {
      if (contractNumber) {
        query = query.ilike('numero_contrat', `%${contractNumber}%`);
      }
      if (insuredName) {
        const cleanedName = insuredName.trim();
        if (cleanedName.length <= 3) {
          query = query.ilike('assure', `%${cleanedName}%`);
        } else {
          const patterns = [
            `%${cleanedName}%`,
            `%${cleanedName.slice(0, -1)}%`,
            `%${cleanedName.slice(1)}%`
          ];
          query = query.or(patterns.map(pattern => `assure.ilike.${pattern}`).join(','));
        }
      }
      if (creditDate) {
        query = query
          .gte('created_at', `${creditDate}T00:00:00`)
          .lte('created_at', `${creditDate}T23:59:59`);
      }
    }

    const { data, error } = await query;

    if (error) {
      console.error('❌ Erreur recherche flexible crédit:', error);
      console.error('Détails erreur:', error.details || error.message);
      return [];
    }

    console.log(`✅ ${data?.length || 0} crédits trouvés`);
    
    // Debug avancé pour le filtrage par mois
    if (data && data.length > 0 && searchMonth) {
      const monthsCount: { [key: string]: number } = {};
      data.forEach(credit => {
        const date = new Date(credit.created_at);
        const month = date.getMonth() + 1;
        const monthKey = `${month.toString().padStart(2, '0')}`;
        monthsCount[monthKey] = (monthsCount[monthKey] || 0) + 1;
      });
      
      console.log('📊 Répartition des mois dans les résultats:', monthsCount);
    }
    
    return data || [];
  } catch (error) {
    console.error('❌ Erreur générale recherche flexible crédit:', error);
    return [];
  }
};
// Fonction utilitaire pour la recherche avec tolérance
const buildTolerantSearch = (searchTerm: string): string[] => {
  const cleaned = searchTerm.trim().toLowerCase();
  const patterns: string[] = [];
  
  if (cleaned.length <= 2) {
    // Pour les très courts termes, recherche simple
    patterns.push(`%${cleaned}%`);
  } else if (cleaned.length <= 4) {
    // Termes courts - permettre la fin tronquée
    patterns.push(`%${cleaned}%`);
    patterns.push(`%${cleaned.slice(0, -1)}%`);
  } else {
    // Termes longs - permettre plusieurs variations
    patterns.push(`%${cleaned}%`); // Exact
    patterns.push(`%${cleaned.slice(0, -1)}%`); // Manque 1 caractère fin
    patterns.push(`%${cleaned.slice(1)}%`); // Manque 1 caractère début
    patterns.push(`%${cleaned.slice(0, -2)}%`); // Manque 2 caractères fin
    patterns.push(`%${cleaned.slice(2)}%`); // Manque 2 caractères début
    
    // Pour les noms composés, chercher chaque partie
    if (cleaned.includes(' ')) {
      const parts = cleaned.split(' ');
      parts.forEach(part => {
        if (part.length >= 2) {
          patterns.push(`%${part}%`);
        }
      });
    }
  }
  
  return patterns;
};
// FONCTIONS MANQUANTES POUR ContractForm.tsx

// Fonction pour vérifier si un contrat Affaire existe déjà dans la table Affaire
export const checkAffaireContractExists = async (numeroContrat: string, datePaiement: string): Promise<any | null> => {
  try {
    console.log('🔍 Vérification existence contrat Affaire dans table Affaire...');

    // Chercher les contrats créés aujourd'hui avec ce numéro
    const { data, error } = await supabase
      .from('affaire')
      .select('*')
      .eq('numero_contrat', numeroContrat)
      .gte('created_at', datePaiement)
      .lt('created_at', datePaiement + 'T23:59:59')
      .maybeSingle();

    if (error) {
      console.error('❌ Erreur vérification Affaire:', error);
      return null;
    }

    console.log(data ? '⚠️ Contrat Affaire existe déjà' : '✅ Contrat Affaire peut être créé');
    return data;
  } catch (error) {
    console.error('❌ Erreur générale vérification Affaire:', error);
    return null;
  }
};

// Fonction pour vérifier si un contrat Affaire existe déjà dans la table Rapport
export const checkAffaireInRapport = async (numeroContrat: string, datePaiement: string): Promise<any | null> => {
  try {
    console.log('🔍 Vérification existence contrat Affaire dans table Rapport...');

    const { data, error } = await supabase
      .from('rapport')
      .select('*')
      .eq('numero_contrat', numeroContrat)
      .eq('type', 'Affaire')
      .eq('date_operation', datePaiement)
      .maybeSingle();

    if (error) {
      console.error('❌ Erreur vérification Affaire dans Rapport:', error);
      return null;
    }

    console.log(data ? '⚠️ Contrat Affaire existe dans Rapport' : '✅ Contrat Affaire peut être créé dans Rapport');
    return data;
  } catch (error) {
    console.error('❌ Erreur générale vérification Affaire dans Rapport:', error);
    return null;
  }
};

// Fonction pour sauvegarder un contrat Affaire
export const saveAffaireContract = async (contractData: ContractData): Promise<boolean> => {
  try {
    console.log('💾 Sauvegarde du contrat Affaire...');

    const primeValue = Number(contractData.premiumAmount);
    if (isNaN(primeValue) || primeValue <= 0) {
      console.error('❌ Montant de prime invalide:', contractData.premiumAmount);
      return false;
    }

    // Gérer le crédit pour Affaire
    let montantCreditValue: number | null = null;
    if (contractData.paymentType === 'Crédit') {
      montantCreditValue = contractData.creditAmount ? Number(contractData.creditAmount) : primeValue;
      if (montantCreditValue > primeValue) {
        montantCreditValue = primeValue;
      }
    }

    const insertData: any = {
      numero_contrat: contractData.contractNumber || '',
      prime: primeValue,
      assure: contractData.insuredName,
      branche: contractData.branch,
      mode_paiement: contractData.paymentMode,
      type_paiement: contractData.paymentType,
      montant_credit: montantCreditValue,
      date_paiement: contractData.paymentType === 'Crédit' ? contractData.paymentDate : null,
      cree_par: contractData.createdBy,
      telephone: contractData.telephone || ''
    };

    // Ajouter NumATT si branche Auto et numéro fourni
    if (contractData.branch === 'Auto' && contractData.numeroAttestation) {
      insertData.numatt = parseInt(contractData.numeroAttestation);
    }

    const { data, error } = await supabase
      .from('affaire')
      .insert([insertData]);

    if (error) {
      console.error('❌ Erreur lors de la sauvegarde Affaire:', error);
      return false;
    }

    console.log('✅ Contrat Affaire sauvegardé avec succès');

    // Vérifier les doublons dans rapport AVANT d'insérer
    const sessionDate = getSessionDate();
    const { data: existingRapport } = await supabase
      .from('rapport')
      .select('id')
      .eq('numero_contrat', contractData.contractNumber || '')
      .eq('type', 'Affaire')
      .eq('date_operation', sessionDate)
      .maybeSingle();

    if (existingRapport) {
      console.log('⚠️ Contrat Affaire existe déjà dans rapport, pas d\'insertion');
    } else {
      const montantRecu = montantCreditValue ? primeValue - montantCreditValue : primeValue;

      const rapportData: any = {
        type: 'Affaire',
        branche: contractData.branch || '',
        numero_contrat: contractData.contractNumber || '',
        prime: primeValue,
        montant: primeValue,
        montant_recu: montantRecu,
        date_operation: sessionDate,
        assure: contractData.insuredName || '',
        mode_paiement: contractData.paymentMode || '',
        type_paiement: contractData.paymentType || 'Au comptant',
        cree_par: contractData.createdBy || 'Système',
        montant_credit: montantCreditValue,
        date_paiement_prevue: contractData.paymentType === 'Crédit' ? (contractData.paymentDate || null) : null
      };

      if (contractData.branch === 'Auto' && contractData.numeroAttestation) {
        rapportData.numatt = parseInt(contractData.numeroAttestation);
      }

      const { error: rapportError } = await supabase
        .from('rapport')
        .insert([rapportData]);

      if (rapportError) {
        console.error('❌ Erreur lors de l\'enregistrement dans rapport:', rapportError);
        return false;
      } else {
        console.log('✅ Contrat Affaire enregistré dans rapport');
      }
    }

    await saveSuivieRealisation(contractData);

    // Sauvegarder automatiquement dans liste_credits si type Crédit
    if (contractData.paymentType === 'Crédit') {
      await saveCreditContract({
        contractNumber: contractData.contractNumber,
        insuredName: contractData.insuredName,
        premiumAmount: contractData.premiumAmount,
        creditAmount: montantCreditValue ?? (contractData.premiumAmount || 0),
        paymentDate: contractData.paymentDate || '',
        branch: contractData.branch,
        createdBy: contractData.createdBy,
        telephone: contractData.telephone
      });
    }

    return true;
  } catch (error) {
    console.error('❌ Erreur générale lors de la sauvegarde Affaire:', error);
    return false;
  }
};

// Fonction pour vérifier si un contrat Terme existe déjà dans la table Terme
export const checkTermeContractExists = async (numeroContrat: string, echeance: string): Promise<any | null> => {
  try {
    console.log('🔍 Vérification existence contrat Terme dans table Terme...');

    const echeanceISO = convertExcelDateToISO(echeance);

    const { data, error } = await supabase
      .from('terme')
      .select('*')
      .eq('numero_contrat', numeroContrat)
      .eq('echeance', echeanceISO)
      .maybeSingle();

    if (error) {
      console.error('❌ Erreur vérification Terme:', error);
      return null;
    }

    console.log(data ? '⚠️ Contrat Terme existe déjà' : '✅ Contrat Terme peut être créé');
    return data;
  } catch (error) {
    console.error('❌ Erreur générale vérification Terme:', error);
    return null;
  }
};

// Fonction pour vérifier si un contrat Terme existe déjà dans la table Rapport
export const checkTermeInRapport = async (numeroContrat: string, echeance: string): Promise<any | null> => {
  try {
    console.log('🔍 Vérification existence contrat Terme dans table Rapport...');

    const echeanceISO = convertExcelDateToISO(echeance);

    const { data, error } = await supabase
      .from('rapport')
      .select('*')
      .eq('numero_contrat', numeroContrat)
      .eq('echeance', echeanceISO)
      .eq('type', 'Terme')
      .maybeSingle();

    if (error) {
      console.error('❌ Erreur vérification Terme dans Rapport:', error);
      return null;
    }

    console.log(data ? '⚠️ Contrat Terme existe dans Rapport' : '✅ Contrat Terme peut être créé dans Rapport');
    return data;
  } catch (error) {
    console.error('❌ Erreur générale vérification Terme dans Rapport:', error);
    return null;
  }
};

// Fonction pour sauvegarder un contrat Terme
export const saveTermeContract = async (
  contractData: ContractData,
  retourType?: 'Technique' | 'Contentieux' | null,
  originalPrimeAmount?: number
): Promise<boolean> => {
  try {
    console.log('📝 Sauvegarde du contrat Terme...');

    const primeValue = Number(contractData.premiumAmount);
    if (isNaN(primeValue) || primeValue <= 0) {
      console.error('❌ Montant de prime invalide:', contractData.premiumAmount);
      return false;
    }

    const echeanceISO = convertExcelDateToISO(contractData.xmlData?.maturity || contractData.echeance);

    const insertData: any = {
      numero_contrat: contractData.contractNumber || '',
      prime: primeValue,
      assure: contractData.insuredName || '',
      branche: contractData.branch || '',
      echeance: echeanceISO,
      date_paiement: new Date().toISOString().split('T')[0],
      cree_par: contractData.createdBy || 'Système'
    };

    // Ajouter NumATT si branche Auto et numéro fourni
    if (contractData.branch === 'Auto' && contractData.numeroAttestation) {
      insertData.numatt = parseInt(contractData.numeroAttestation);
    }

    // Ajouter les informations de retour si applicable
    if (retourType) {
      insertData.Retour = retourType;
      if (originalPrimeAmount) {
        insertData['Prime avant retour'] = originalPrimeAmount;
      }
      console.log(`🔄 Retour ${retourType} détecté - Prime avant retour: ${originalPrimeAmount}, Prime actuelle: ${primeValue}`);
    }

    // Ajouter les colonnes Credit si le type de paiement est Crédit
    if (contractData.paymentType === 'Crédit' && contractData.creditAmount) {
      const creditValue = Number(contractData.creditAmount);
      const netPrimeValue = primeValue - creditValue;

      insertData.Credit = creditValue;
      insertData.Type_Paiement = 'Credit';
      insertData['prime NETTE'] = netPrimeValue;

      console.log('💳 Enregistrement du crédit:');
      console.log(`  - Prime totale: ${primeValue}`);
      console.log(`  - Montant crédit: ${creditValue}`);
      console.log(`  - Prime nette: ${netPrimeValue}`);
    }

    const { data, error } = await supabase
      .from('terme')
      .insert([insertData])
      .select();

    if (error) {
      console.error('❌ Erreur lors de la sauvegarde Terme:', error);
      return false;
    }

    console.log('✅ Contrat Terme sauvegardé avec succès');

    // Vérifier les doublons dans rapport AVANT d'insérer
    const sessionDate = getSessionDate();
    const { data: existingRapport } = await supabase
      .from('rapport')
      .select('id')
      .eq('numero_contrat', contractData.contractNumber || '')
      .eq('type', 'Terme')
      .eq('echeance', echeanceISO)
      .maybeSingle();

    if (existingRapport) {
      console.log('⚠️ Contrat Terme existe déjà dans rapport, pas d\'insertion');
    } else {
      const montantCreditValue = contractData.paymentType === 'Crédit' && contractData.creditAmount
        ? Number(contractData.creditAmount)
        : null;
      const montantRecu = montantCreditValue ? primeValue - montantCreditValue : primeValue;

      const rapportData: any = {
        type: 'Terme',
        branche: contractData.branch || '',
        numero_contrat: contractData.contractNumber || '',
        prime: primeValue,
        montant: primeValue,
        montant_recu: montantRecu,
        date_operation: sessionDate,
        assure: contractData.insuredName || '',
        mode_paiement: contractData.paymentMode || '',
        type_paiement: contractData.paymentType || 'Au comptant',
        cree_par: contractData.createdBy || 'Système',
        montant_credit: montantCreditValue,
        echeance: echeanceISO,
        date_paiement_prevue: contractData.paymentType === 'Crédit' ? (contractData.paymentDate || null) : null
      };

      if (contractData.branch === 'Auto' && contractData.numeroAttestation) {
        rapportData.numatt = parseInt(contractData.numeroAttestation);
      }

      const { error: rapportError } = await supabase
        .from('rapport')
        .insert([rapportData]);

      if (rapportError) {
        console.error('❌ Erreur lors de l\'enregistrement dans rapport:', rapportError);
        return false;
      } else {
        console.log('✅ Contrat Terme enregistré dans rapport');
      }
    }

    if (contractData.xmlData?.maturity) {
      const maturityDate = contractData.xmlData.maturity;
      const dateObj = new Date(maturityDate);
      const monthName = dateObj.toLocaleString('fr-FR', { month: 'long' }).toLowerCase();
      const year = dateObj.getFullYear().toString();

      await updateTermeStatus(contractData.contractNumber || '', monthName, year, 'payé', maturityDate);
    }

    // Sauvegarder automatiquement dans liste_credits si type Crédit
    if (contractData.paymentType === 'Crédit') {
      await saveCreditContract({
        contractNumber: contractData.contractNumber,
        insuredName: contractData.insuredName,
        premiumAmount: contractData.premiumAmount,
        creditAmount: contractData.creditAmount ? Number(contractData.creditAmount) : (contractData.premiumAmount || 0),
        paymentDate: contractData.paymentDate || '',
        branch: contractData.branch,
        createdBy: contractData.createdBy,
        telephone: contractData.telephone
      });
    }

    return true;
  } catch (error) {
    console.error('❌ Erreur générale lors de la sauvegarde Terme:', error);
    return false;
  }
};

export const updateTermeStatus = async (
  contractNumber: string,
  monthName: string,
  year: string,
  status: 'payé' | 'non payé',
  echeance?: string
): Promise<boolean> => {
  try {
    const tableName = `table_terme_${monthName}_${year}`;
    console.log(`📝 Mise à jour du statut dans ${tableName} pour le contrat ${contractNumber}${echeance ? ' / echeance ' + echeance : ''}...`);

    let query = supabase
      .from(tableName)
      .update({ statut: status })
      .ilike('numero_contrat', contractNumber);

    if (echeance) {
      query = query.eq('echeance', echeance);
    }

    const { error } = await query;

    if (error) {
      console.error('❌ Erreur lors de la mise à jour du statut:', error);
      return false;
    }

    console.log(`✅ Statut mis à jour: ${status}`);
    return true;
  } catch (error) {
    console.error('❌ Erreur générale lors de la mise à jour du statut:', error);
    return false;
  }
};

// Fonction pour récupérer les contrats Affaire
export const getAffaireContracts = async (): Promise<any[]> => {
  try {
    const { data, error } = await supabase
      .from('affaire')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(10000);

    if (error) {
      console.error('Erreur lors de la récupération Affaire:', error);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Erreur générale lors de la récupération Affaire:', error);
    return [];
  }
};

// Fonction pour récupérer les contrats Terme
export const getTermeContracts = async (): Promise<any[]> => {
  try {
    console.log('🔍 Récupération des contrats Terme...');
    
    const { data, error } = await supabase
      .from('terme')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(10000);

    if (error) {
      console.error('❌ Erreur lors de la récupération Terme:', error);
      return [];
    }

    console.log('✅ Contrats Terme récupérés:', data?.length || 0);
    return data || [];
  } catch (error) {
    console.error('❌ Erreur générale lors de la récupération Terme:', error);
    return [];
  }
};

// Fonction pour récupérer les contrats de la table rapport
export const getRapportContracts = async (): Promise<any[]> => {
  try {
    const { data, error } = await supabase
      .from('rapport')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(10000);

    if (error) {
      console.error('❌ Erreur lors de la récupération rapport:', error);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('❌ Erreur générale lors de la récupération rapport:', error);
    return [];
  }
};

// Fonction pour récupérer les crédits
export const getCredits = async (): Promise<CreditData[]> => {
  try {
    const { data, error } = await supabase
      .from('liste_credits')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(10000);

    if (error) {
      console.error('Erreur lors de la récupération crédits:', error);
      return [];
    }

    return data || [];
  } catch (error) {
    console.error('Erreur générale lors de la récupération crédits:', error);
    return [];
  }
};

// Fonction utilitaire pour convertir les dates Excel
const convertExcelDateToISO = (excelDate: string | number | undefined | null): string => {
  // Si la date est undefined ou null, retourner la date actuelle
  if (excelDate === undefined || excelDate === null || excelDate === '') {
    return new Date().toISOString().split('T')[0];
  }

  if (typeof excelDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(excelDate)) {
    return excelDate.split('T')[0];
  }

  if (typeof excelDate === 'number' || /^\d+$/.test(excelDate.toString())) {
    const serialNumber = typeof excelDate === 'number' ? excelDate : parseInt(excelDate.toString());
    const excelEpoch = new Date(1899, 11, 30);
    const date = new Date(excelEpoch.getTime() + serialNumber * 86400000);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  try {
    const date = new Date(excelDate);
    if (!isNaN(date.getTime())) return date.toISOString().split('T')[0];
  } catch (error) {
    console.warn('Conversion date impossible:', excelDate);
  }

  return new Date().toISOString().split('T')[0];
};

// Fonction pour enregistrer un chèque
export const saveCheque = async (chequeData: {
  numeroContrat: string;
  assure: string;
  numeroCheque: string;
  montant: number;
  dateEncaissementPrevue: string;
  banque: string;
  creePar: string;
}): Promise<{ success: boolean; error?: string }> => {
  try {
    console.log('💳 Enregistrement du chèque...');

    const { data, error } = await supabase
      .from('Cheques')
      .insert([{
        Numero_Contrat: chequeData.numeroContrat,
        Assure: chequeData.assure,
        Numero_Cheque: chequeData.numeroCheque,
        Titulaire_Cheque: chequeData.assure,
        Montant: chequeData.montant,
        Date_Encaissement_prévue: chequeData.dateEncaissementPrevue,
        Banque: chequeData.banque,
        Statut: 'Non Encaissé'
      }])
      .select();

    if (error) {
      console.error('❌ Erreur lors de l\'enregistrement du chèque:', error);
      return { success: false, error: error.message };
    }

    console.log('✅ Chèque enregistré avec succès');
    return { success: true };
  } catch (error) {
    console.error('❌ Erreur générale lors de l\'enregistrement du chèque:', error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
};

// Fonction pour vérifier si un avenant changement véhicule existe
export const checkAvenantChangementVehiculeExists = async (
  numeroContrat: string,
  dateSession: string
): Promise<any> => {
  try {
    const { data, error } = await supabase
      .from('Avenant_Changement_véhicule')
      .select('*')
      .eq('numero_contrat', numeroContrat)
      .gte('created_at', dateSession)
      .lt('created_at', dateSession + 'T23:59:59')
      .maybeSingle();

    if (error && error.code !== 'PGRST116') {
      console.error('Erreur lors de la vérification dans Avenant_Changement_véhicule:', error);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Erreur dans checkAvenantChangementVehiculeExists:', error);
    return null;
  }
};

// Fonction pour sauvegarder un avenant changement véhicule
export const saveAvenantChangementVehicule = async (data: any): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('Avenant_Changement_véhicule')
      .insert({
        numero_contrat: data.contractNumber,
        assure: data.insuredName,
        prime: data.premiumAmount,
        branche: data.branch,
        mode_paiement: data.paymentMode,
        cree_par: data.createdBy
      });

    if (error) {
      console.error('Erreur lors de la sauvegarde dans Avenant_Changement_véhicule:', error);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Erreur dans saveAvenantChangementVehicule:', error);
    return false;
  }
};

// Fonction pour vérifier si un encaissement pour autre code existe
export const checkEncaissementAutreCodeExists = async (
  numeroContrat: string,
  echeance: string
): Promise<any> => {
  try {
    const { data, error } = await supabase
      .from('encaissement_autre_code')
      .select('*')
      .eq('numero_contrat', numeroContrat)
      .eq('echeance', echeance)
      .maybeSingle();

    if (error && error.code !== 'PGRST116') {
      console.error('Erreur lors de la vérification dans encaissement_autre_code:', error);
      return null;
    }

    return data;
  } catch (error) {
    console.error('Erreur dans checkEncaissementAutreCodeExists:', error);
    return null;
  }
};

// Fonction pour sauvegarder un encaissement pour autre code
export const saveEncaissementAutreCode = async (data: any): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('encaissement_autre_code')
      .insert({
        numero_contrat: data.contractNumber,
        assure: data.insuredName,
        prime: data.premiumAmount,
        echeance: data.dateEcheance,
        mode_paiement: data.paymentMode,
        cree_par: data.createdBy
      });

    if (error) {
      console.error('Erreur lors de la sauvegarde dans encaissement_autre_code:', error);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Erreur dans saveEncaissementAutreCode:', error);
    return false;
  }
};

// Fonction pour récupérer les données filtrées depuis Supabase pour l'export
export const getFilteredDataForExport = async (
  type: string,
  dateFrom: string,
  dateTo: string
): Promise<any[]> => {
  try {
    console.log('🔍 Récupération des données filtrées pour export...');

    let query = supabase
      .from('rapport')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(10000);

    // Appliquer le filtre de type si spécifié
    if (type && type !== 'all') {
      query = query.eq('type', type);
    }

    // Appliquer le filtre de date de début
    if (dateFrom) {
      query = query.gte('created_at', dateFrom);
    }

    // Appliquer le filtre de date de fin
    if (dateTo) {
      // Ajouter un jour pour inclure la date de fin complète
      const dateToInclusive = new Date(dateTo);
      dateToInclusive.setDate(dateToInclusive.getDate() + 1);
      query = query.lt('created_at', dateToInclusive.toISOString().split('T')[0]);
    }

    const { data, error } = await query;

    if (error) {
      console.error('❌ Erreur lors de la récupération des données filtrées:', error);
      return [];
    }

    console.log('✅ Données filtrées récupérées:', data?.length || 0, 'enregistrements');
    return data || [];
  } catch (error) {
    console.error('❌ Erreur générale lors de la récupération des données filtrées:', error);
    return [];
  }
};

// Fonction pour mettre à jour le statut d'un crédit
export const updateCreditStatus = async (id: number, newStatus: string, datePaiement?: string): Promise<boolean> => {
  try {
    console.log('🔄 Mise à jour statut crédit...');

    const updateData: any = { statut: newStatus };
    if (datePaiement) updateData.date_paiement_effectif = datePaiement;

    const { error } = await supabase
      .from('liste_credits')
      .update(updateData)
      .eq('id', id);

    if (error) {
      console.error('❌ Erreur mise à jour statut:', error);
      return false;
    }

    console.log('✅ Statut mis à jour');
    return true;
  } catch (error) {
    console.error('❌ Erreur générale mise à jour statut:', error);
    return false;
  }
};

// Fonction pour supprimer un crédit directement de liste_credits
export const deleteCredit = async (id: number): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('liste_credits')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Erreur suppression crédit:', error);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Erreur suppression crédit:', error);
    return false;
  }
};

const resetAttestationStatutInCarnet = async (numeroAttestation: string | null | undefined) => {
  if (!numeroAttestation) return;
  const attestationNum = parseInt(numeroAttestation);
  if (isNaN(attestationNum)) return;

  try {
    const { data: carnetTables, error: carnetError } = await supabase
      .rpc('check_attestation_disponible', { attestation_numero: attestationNum });

    if (carnetError || !carnetTables || carnetTables.length === 0) return;

    const carnetTable = carnetTables[0]?.carnet_table;
    if (!carnetTable) return;

    await supabase
      .from(carnetTable)
      .update({ statut: null })
      .eq('numero_attestation', numeroAttestation.toString());
  } catch (err) {
    console.error('Erreur remise attestation à null:', err);
  }
};

const saveSuppressionRecord = async (
  rapportRow: Record<string, unknown>,
  motif: string,
  suppressPar: string,
  numeroAttestation?: string | null
) => {
  const sessionDate = getSessionDate();

  await supabase.from('reporting_suppression').insert({
    rapport_id: rapportRow.id as number,
    type: rapportRow.type as string,
    branche: rapportRow.branche as string ?? null,
    numero_contrat: rapportRow.numero_contrat as string ?? null,
    prime: rapportRow.prime as number ?? 0,
    assure: rapportRow.assure as string ?? null,
    mode_paiement: rapportRow.mode_paiement as string ?? null,
    type_paiement: rapportRow.type_paiement as string ?? null,
    montant_credit: rapportRow.montant_credit as number ?? null,
    montant: rapportRow.montant as number ?? 0,
    echeance: rapportRow.echeance ? String(rapportRow.echeance) : null,
    date_paiement_prevue: rapportRow.date_paiement_prevue ? String(rapportRow.date_paiement_prevue) : null,
    cree_par: rapportRow.cree_par as string ?? null,
    created_at_original: rapportRow.created_at as string ?? null,
    motif_suppression: motif,
    supprime_par: suppressPar,
    supprime_le: new Date().toISOString(),
    numero_attestation: numeroAttestation ?? (rapportRow.numatt as string) ?? null,
    session_date: sessionDate,
  });
};

const libererAttestationPourReutilisation = async (
  numeroAttestation: string,
  numeroContrat: string,
  assure: string,
  motif: string,
  suppressPar: string
) => {
  try {
    const { data: existingAttestation } = await supabase
      .from('attestations_disponibles')
      .select('id, reutilise')
      .eq('numero_attestation', numeroAttestation)
      .maybeSingle();

    if (existingAttestation) {
      const { error: updateError } = await supabase
        .from('attestations_disponibles')
        .update({
          reutilise: false,
          libere_le: new Date().toISOString(),
          libere_par: suppressPar,
          motif_liberation: motif,
          ancien_numero_contrat: numeroContrat,
          ancien_assure: assure,
          reutilise_le: null,
          reutilise_par: null,
          nouveau_numero_contrat: null
        })
        .eq('id', existingAttestation.id);

      if (updateError) {
        console.error('Erreur mise à jour attestation:', updateError.message);
      } else {
        const action = existingAttestation.reutilise ? 'remise' : 'mise à jour';
        console.log(`✓ Attestation ${numeroAttestation} ${action} à disponible pour réutilisation`);
      }
    } else {
      const { error } = await supabase.from('attestations_disponibles').insert({
        numero_attestation: numeroAttestation,
        libere_par: suppressPar,
        motif_liberation: motif,
        ancien_numero_contrat: numeroContrat,
        ancien_assure: assure,
        reutilise: false
      });

      if (error) {
        console.error('Erreur libération attestation:', error.message);
      } else {
        console.log(`✓ Attestation ${numeroAttestation} libérée et disponible pour réutilisation`);
      }
    }
  } catch (err) {
    console.error('Erreur libération attestation:', err);
  }
};

// Fonction pour supprimer un contrat de la table rapport
export const deleteRapportContract = async (
  id: number,
  numeroContrat: string,
  motif: string,
  suppressPar: string
): Promise<boolean> => {
  try {
    const { data: contract, error: fetchError } = await supabase
      .from('rapport')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) { console.error('Erreur fetch rapport:', fetchError.message); return false; }
    if (!contract) { console.error('Rapport introuvable id:', id); return false; }

    await saveSuppressionRecord(contract, motif, suppressPar, contract.numatt ?? null);

    let numeroAttestation: string | null = contract.numatt ?? null;

    if (contract.type === 'Terme') {
      const { data: termeRow } = await supabase
        .from('terme')
        .select('numatt')
        .eq('numero_contrat', contract.numero_contrat)
        .eq('echeance', contract.echeance)
        .maybeSingle();

      if (termeRow?.numatt) numeroAttestation = String(termeRow.numatt);

      await supabase.from('terme').delete()
        .eq('numero_contrat', contract.numero_contrat)
        .eq('echeance', contract.echeance);
    } else if (contract.type === 'Affaire') {
      const { data: affaireRow } = await supabase
        .from('affaire')
        .select('numatt')
        .eq('numero_contrat', contract.numero_contrat)
        .maybeSingle();

      if (affaireRow?.numatt) numeroAttestation = String(affaireRow.numatt);

      await supabase.from('affaire').delete().eq('numero_contrat', contract.numero_contrat);
    } else if (contract.type === 'Avenant') {
      await supabase.from('Avenant_Changement_véhicule').delete().eq('numero_contrat', contract.numero_contrat);
    } else if (contract.type === 'Encaissement pour autre code') {
      await supabase.from('encaissement_autre_code').delete().eq('numero_contrat', contract.numero_contrat);
    }

    if (numeroAttestation) {
      await resetAttestationStatutInCarnet(numeroAttestation);
      await libererAttestationPourReutilisation(
        numeroAttestation,
        contract.numero_contrat,
        contract.assure || 'Inconnu',
        motif,
        suppressPar
      );
    }

    const { error: rapportError } = await supabase.from('rapport').delete().eq('id', id);
    if (rapportError) { console.error('Erreur delete rapport:', rapportError.message); return false; }

    await supabase.from('liste_credits').delete().eq('numero_contrat', contract.numero_contrat);
    await supabase.from('Cheques').delete().eq('Numero_Contrat', contract.numero_contrat);
    await supabase.from('suivie_realisations').delete().eq('numero_contrat', contract.numero_contrat);

    return true;
  } catch (error) {
    console.error('Erreur suppression rapport:', error);
    return false;
  }
};

// Fonction pour supprimer un contrat Affaire (supprime aussi du rapport et tables liées)
export const deleteAffaireContract = async (id: number, motif: string, suppressPar: string): Promise<boolean> => {
  try {
    const { data: contract, error: fetchError } = await supabase
      .from('affaire')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) { console.error('Erreur fetch affaire:', fetchError.message); return false; }
    if (!contract) { console.error('Affaire introuvable id:', id); return false; }

    const numeroAttestation: string | null = contract.numatt ? String(contract.numatt) : null;

    const { data: rapportRows } = await supabase
      .from('rapport')
      .select('*')
      .eq('numero_contrat', contract.numero_contrat)
      .eq('type', 'Affaire')
      .limit(1);

    if (rapportRows && rapportRows.length > 0) {
      await saveSuppressionRecord(rapportRows[0], motif, suppressPar, numeroAttestation);
    }

    const { error: affaireError } = await supabase.from('affaire').delete().eq('id', id);
    if (affaireError) { console.error('Erreur delete affaire:', affaireError.message); return false; }

    await supabase.from('rapport').delete().eq('numero_contrat', contract.numero_contrat).eq('type', 'Affaire');

    if (numeroAttestation) {
      await resetAttestationStatutInCarnet(numeroAttestation);
      await libererAttestationPourReutilisation(
        numeroAttestation,
        contract.numero_contrat,
        contract.assure || 'Inconnu',
        motif,
        suppressPar
      );
    }

    await supabase.from('liste_credits').delete().eq('numero_contrat', contract.numero_contrat);
    await supabase.from('Cheques').delete().eq('Numero_Contrat', contract.numero_contrat);
    await supabase.from('suivie_realisations').delete().eq('numero_contrat', contract.numero_contrat);

    return true;
  } catch (error) {
    console.error('Erreur suppression Affaire:', error);
    return false;
  }
};

// Fonction pour supprimer un contrat Terme (supprime aussi du rapport et tables liées)
export const deleteTermeContract = async (id: number, motif: string, suppressPar: string): Promise<boolean> => {
  try {
    const { data: contract, error: fetchError } = await supabase
      .from('terme')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) { console.error('Erreur fetch terme:', fetchError.message); return false; }
    if (!contract) { console.error('Terme introuvable id:', id); return false; }

    const numeroAttestation: string | null = contract.numatt ? String(contract.numatt) : null;

    const { data: rapportRows } = await supabase
      .from('rapport')
      .select('*')
      .eq('numero_contrat', contract.numero_contrat)
      .eq('type', 'Terme')
      .eq('echeance', contract.echeance)
      .limit(1);

    if (rapportRows && rapportRows.length > 0) {
      await saveSuppressionRecord(rapportRows[0], motif, suppressPar, numeroAttestation);
    }

    const { error: termeError } = await supabase.from('terme').delete().eq('id', id);
    if (termeError) { console.error('Erreur delete terme:', termeError.message); return false; }

    await supabase.from('rapport').delete()
      .eq('numero_contrat', contract.numero_contrat)
      .eq('type', 'Terme')
      .eq('echeance', contract.echeance);

    if (numeroAttestation) {
      await resetAttestationStatutInCarnet(numeroAttestation);
      await libererAttestationPourReutilisation(
        numeroAttestation,
        contract.numero_contrat,
        contract.assure || 'Inconnu',
        motif,
        suppressPar
      );
    }

    await supabase.from('liste_credits').delete().eq('numero_contrat', contract.numero_contrat);
    await supabase.from('Cheques').delete().eq('Numero_Contrat', contract.numero_contrat);
    await supabase.from('suivie_realisations').delete().eq('numero_contrat', contract.numero_contrat);

    return true;
  } catch (error) {
    console.error('Erreur suppression Terme:', error);
    return false;
  }
};
// Fonction pour récupérer les mois disponibles
export const getAvailableMonths = async (): Promise<string[]> => {
  try {
    console.log('🔍 Récupération des mois disponibles...');
    
    // Méthode 1: Utiliser une RPC si elle existe
    try {
      const { data, error } = await supabase.rpc('get_table_names');
      
      if (!error && data) {
        const monthlyTables = (data || [])
          .filter((tableName: string) => tableName.startsWith('table_terme_'))
          .map((tableName: string) => {
            const parts = tableName.replace('table_terme_', '').split('_');
            if (parts.length === 2 && parts[0] && parts[1] && /^\d{4}$/.test(parts[1])) {
              const month = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
              const year = parts[1];
              return `${month} ${year}`;
            }
            return null;
          })
          .filter((month: string | null) => month !== null);

        console.log('📅 Mois disponibles (RPC):', monthlyTables);
        return monthlyTables;
      }
    } catch (rpcError) {
      console.log('RPC non disponible, utilisation méthode alternative');
    }

    // Méthode 2: Récupérer depuis les tables existantes dans la base
    // Cette méthode nécessite que vous ayez des tables nommées "table_terme_mois_année"
    
    // Liste des mois en français pour le mapping
    const monthsFR = [
      'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
      'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'
    ];

    // Générer une liste de mois pour les 12 derniers mois
    const currentDate = new Date();
    const availableMonths: string[] = [];

    for (let i = 0; i < 12; i++) {
      const date = new Date(currentDate.getFullYear(), currentDate.getMonth() - i, 1);
      const monthName = monthsFR[date.getMonth()];
      const year = date.getFullYear();
      availableMonths.push(`${monthName.charAt(0).toUpperCase() + monthName.slice(1)} ${year}`);
    }

    console.log('📅 Mois disponibles (générés):', availableMonths);
    return availableMonths;

  } catch (error) {
    console.error('❌ Erreur générale récupération mois:', error);
    
    // Retourner une liste par défaut en cas d'erreur
    const currentDate = new Date();
    const monthsFR = [
      'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
      'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'
    ];
    
    const currentMonth = monthsFR[currentDate.getMonth()];
    const currentYear = currentDate.getFullYear();
    
    return [`${currentMonth} ${currentYear}`];
  }
};

// Fonction pour créer une table mensuelle
export const createMonthlyTable = async (month: string): Promise<void> => {
  try {
    const cleanMonth = month.toLowerCase().replace(/[^a-zA-Z0-9\s]/g, '').replace(/\s+/g, '_').trim();
    const tableName = `table_terme_${cleanMonth}`;

    console.log(`🔧 Vérification/Création table ${tableName}...`);

    // Essayons d'abord de vérifier si la table existe
    const { error: checkError } = await supabase
      .from(tableName)
      .select('id')
      .limit(1);

    if (!checkError) {
      console.log(`✅ Table ${tableName} existe déjà`);
      return;
    }

    // Si la table n'existe pas, la créer via la fonction RPC
    console.log(`📝 Création de la table ${tableName} via RPC...`);
    const { error: rpcError } = await supabase.rpc('create_terme_table', {
      table_suffix: cleanMonth
    });

    if (rpcError) {
      console.error(`❌ Erreur lors de la création de la table ${tableName}:`, rpcError);
      throw rpcError;
    }

    console.log(`✅ Table ${tableName} créée avec succès`);

  } catch (error) {
    console.error('❌ Erreur création table:', error);
    throw error;
  }
};

// Fonction pour insérer des contrats dans une table mensuelle
export const insertContractsToTable = async (month: string, contracts: any[]): Promise<boolean> => {
  try {
    const cleanMonth = month.toLowerCase().replace(/[^a-zA-Z0-9\s]/g, '').replace(/\s+/g, '_').trim();
    const tableName = `table_terme_${cleanMonth}`;

    console.log(`📝 Insertion ${contracts.length} contrats dans ${tableName}...`);
    console.log(`🔍 Premier contrat à insérer:`, contracts[0]);

    // Vérifier si la table existe
    const { error: checkError } = await supabase
      .from(tableName)
      .select('*')
      .limit(1);

    if (checkError) {
      console.error(`❌ Table ${tableName} n'existe pas ou erreur d'accès:`, checkError);
      return false;
    }

    const contractsData = contracts.map(contract => {
      // La date est déjà au format ISO du parser XLSX
      const echeanceDate = contract.maturity;

      const data = {
        numero_contrat: contract.contractNumber || '',
        prime: Number(contract.premium) || 0,
        echeance: echeanceDate,
        assure: contract.insured || '',
        num_tel: contract.numTel || null,
        num_tel_2: contract.numTel2 || null
      };

      console.log(`📊 Contrat mappé:`, data);
      return data;
    });

    console.log(`📦 Données à insérer (${contractsData.length} contrats):`, contractsData.slice(0, 2));

    const { error } = await supabase
      .from(tableName)
      .insert(contractsData);

    if (error) {
      console.error('❌ Erreur insertion contrats:', error);
      console.error('❌ Détails erreur:', error.message, error.details, error.hint);
      return false;
    }

    console.log(`✅ ${contractsData.length} contrats insérés dans ${tableName}`);
    return true;
  } catch (error) {
    console.error('❌ Erreur générale insertion contrats:', error);
    return false;
  }
};

// Fonction pour nettoyer/sécuriser un nom de table IRDS à partir du nom saisi par l'utilisateur
export const sanitizeIrdsTableName = (label: string): string => {
  let name = label.trim().replace(/[^a-zA-Z0-9_]/g, '_');
  if (!/^[a-zA-Z_]/.test(name)) {
    name = 'irds_' + name;
  }
  return name.slice(0, 63);
};

// Fonction pour créer une table IRDS dynamique (Souscripteur, Police, Date d'échéance, Montant TTC)
export const createIrdsTable = async (tableName: string): Promise<void> => {
  const { error: checkError } = await supabase
    .from(tableName)
    .select('id')
    .limit(1);

  if (!checkError) {
    console.log(`✅ Table IRDS ${tableName} existe déjà`);
    return;
  }

  const { error: rpcError } = await supabase.rpc('create_irds_table', {
    table_name: tableName
  });

  if (rpcError) {
    console.error(`❌ Erreur lors de la création de la table IRDS ${tableName}:`, rpcError);
    throw rpcError;
  }

  console.log(`✅ Table IRDS ${tableName} créée avec succès`);
};

// Fonction pour insérer les lignes IRDS dans la table dynamique
export const insertIrdsRows = async (
  tableName: string,
  rows: { souscripteur: string; police: string; dateEcheance: string; montantTTC: number }[]
): Promise<boolean> => {
  const rowsData = rows.map(row => ({
    souscripteur: row.souscripteur,
    police: row.police,
    date_echeance: row.dateEcheance || null,
    montant_ttc: Number(row.montantTTC) || 0
  }));

  const { error } = await supabase
    .from(tableName)
    .insert(rowsData);

  if (error) {
    console.error('❌ Erreur insertion lignes IRDS:', error);
    return false;
  }

  console.log(`✅ ${rowsData.length} lignes IRDS insérées dans ${tableName}`);
  return true;
};

// Fonction pour enregistrer un import IRDS dans le registre irds_imports
export const registerIrdsImport = async (nomFichier: string, tableName: string, nbLignes: number): Promise<void> => {
  const { error } = await supabase
    .from('irds_imports')
    .upsert([{ nom_fichier: nomFichier, table_name: tableName, nb_lignes: nbLignes }], {
      onConflict: 'nom_fichier'
    });

  if (error) {
    console.error('❌ Erreur enregistrement import IRDS:', error);
  }
};

// Fonction pour récupérer la liste des fichiers IRDS déjà importés
export const getIrdsImports = async (): Promise<{ nom_fichier: string; table_name: string; nb_lignes: number; created_at: string }[]> => {
  const { data, error } = await supabase
    .from('irds_imports')
    .select('nom_fichier, table_name, nb_lignes, created_at')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('❌ Erreur récupération imports IRDS:', error);
    return [];
  }

  return data || [];
};

// Fonction pour rechercher un contrat dans une table mensuelle
export const searchContractInTable = async (month: string, contractNumber: string): Promise<any | null> => {
  try {
    const monthParts = month.toLowerCase().split(' ');
    if (monthParts.length < 2) {
      console.error('Format de mois invalide:', month);
      return null;
    }

    const monthName = monthParts[0];
    const year = monthParts[1];
    const tableName = `table_terme_${monthName}_${year}`;

    const cleanedContractNumber = contractNumber.trim().replace(/\s+/g, ' ');
    console.log(`🔍 Recherche dans ${tableName}... Numero: "${cleanedContractNumber}"`);

    const { data: allData, error: allError } = await supabase
      .from(tableName)
      .select('*');

    if (allError) {
      console.error('Erreur recherche contrat:', allError);
      return null;
    }

    if (!allData || allData.length === 0) {
      console.log('⚠️ Aucun contrat trouvé dans la table');
      return null;
    }

    const foundContract = allData.find(contract => {
      if (!contract.numero_contrat) return false;
      const dbNumber = contract.numero_contrat.trim().replace(/\s+/g, ' ');
      const searchNumber = cleanedContractNumber;
      return dbNumber.toLowerCase() === searchNumber.toLowerCase();
    });

    if (foundContract) {
      console.log('✅ Contrat trouvé');
      return foundContract;
    }

    console.log('⚠️ Contrat non trouvé dans la table');
    return null;
  } catch (error) {
    console.error('Erreur générale recherche contrat:', error);
    return null;
  }
};


// ... (code précédent)

const EXCLUDED_REMARQUES = ['rt', 'payé par note de credit', 'vendu'];

const isExcludedRemarque = (remarque: string | null | undefined): boolean => {
  if (!remarque) return false;
  return EXCLUDED_REMARQUES.includes(remarque.trim().toLowerCase());
};

// Safety-net: fetches all paid Terme entries from rapport (case-insensitive) for a given month
// Returns a Set of "CONTRACT|ECHEANCE" keys that are actually paid
const getPaidTermeKeysFromRapport = async (monthName: string, year: string): Promise<Set<string>> => {
  try {
    const monthNum = monthsFR.indexOf(monthName.toLowerCase()) + 1;
    if (monthNum === 0) return new Set();
    const monthStr = String(monthNum).padStart(2, '0');
    const startDate = `${year}-${monthStr}-01`;
    // Dernier jour réel du mois (28-31 selon le mois/l'année) plutôt qu'un
    // "31" fixe, qui rendait la date invalide pour les mois plus courts
    // (ex: "2026-09-31") et faisait échouer toute la requête.
    const lastDay = new Date(Number(year), monthNum, 0).getDate();
    const endDate = `${year}-${monthStr}-${String(lastDay).padStart(2, '0')}`;

    const { data, error } = await supabase
      .from('rapport')
      .select('numero_contrat, echeance')
      .eq('type', 'Terme')
      .not('echeance', 'is', null)
      .gte('echeance', startDate)
      .lte('echeance', endDate);

    if (error) {
      console.error('❌ Erreur récupération termes payés depuis rapport:', error);
      return new Set();
    }

    const paidKeys = new Set<string>();
    for (const row of data || []) {
      const key = `${row.numero_contrat?.trim()?.toUpperCase()}|${row.echeance}`;
      paidKeys.add(key);
    }
    console.log(`🛡️ Safety-net: ${paidKeys.size} termes payés trouvés dans rapport pour ${monthName} ${year}`);
    return paidKeys;
  } catch (error) {
    console.error('❌ Erreur getPaidTermeKeysFromRapport:', error);
    return new Set();
  }
};

const filterOutPaidFromRapport = (termes: any[], paidKeys: Set<string>): any[] => {
  return termes.filter(t => {
    const key = `${t.numero_contrat?.trim()?.toUpperCase()}|${t.echeance}`;
    return !paidKeys.has(key);
  });
};

export const getUnpaidTermesByMonth = async (monthName: string, year: string): Promise<any[]> => {
  try {
    const tableName = `table_terme_${monthName}_${year}`;
    console.log(`🔍 Récupération des termes NON PAYÉS depuis ${tableName}...`);

    const { data, error } = await supabase
      .from(tableName)
      .select('*')
      .eq('statut', 'non payé');

    if (error) {
      console.error(`❌ Erreur lors de la récupération des termes non payés:`, error);
      return [];
    }

    const filtered = (data || []).filter(t => !isExcludedRemarque(t.remarque));
    const uniqueUnpaid = removeDuplicates(filtered);

    // Safety-net: cross-check with rapport to remove any termes that are actually paid
    const paidKeys = await getPaidTermeKeysFromRapport(monthName, year);
    const safetyFiltered = filterOutPaidFromRapport(uniqueUnpaid, paidKeys);
    if (safetyFiltered.length < uniqueUnpaid.length) {
      console.log(`🛡️ Safety-net a retiré ${uniqueUnpaid.length - safetyFiltered.length} terme(s) faussement non payé(s)`);
    }

    console.log(`✅ Termes non payés uniques: ${safetyFiltered.length} (${data?.length || 0} avant filtrage/déduplication)`);
    return safetyFiltered;
  } catch (error) {
    console.error('❌ Erreur générale:', error);
    return [];
  }
};

export const getOverdueUnpaidTermes = async (monthName: string, year: string): Promise<any[]> => {
  try {
    const tableName = `table_terme_${monthName}_${year}`;
    const today = new Date().toISOString().split('T')[0];
    console.log(`🔍 Récupération des termes ÉCHUS et non payés depuis ${tableName}...`);

    const { data, error } = await supabase
      .from(tableName)
      .select('*')
      .eq('statut', 'non payé')
      .lt('echeance', today);

    if (error) {
      console.error(`❌ Erreur lors de la récupération des termes échus:`, error);
      return [];
    }

    const filtered = (data || []).filter(t => !isExcludedRemarque(t.remarque));
    const uniqueOverdue = removeDuplicates(filtered);

    // Safety-net: cross-check with rapport to remove any termes that are actually paid
    const paidKeys = await getPaidTermeKeysFromRapport(monthName, year);
    const safetyFiltered = filterOutPaidFromRapport(uniqueOverdue, paidKeys);
    if (safetyFiltered.length < uniqueOverdue.length) {
      console.log(`🛡️ Safety-net a retiré ${uniqueOverdue.length - safetyFiltered.length} terme(s) faussement échus/non payé(s)`);
    }

    console.log(`✅ Termes échus uniques: ${safetyFiltered.length} (${data?.length || 0} avant filtrage/déduplication)`);
    return safetyFiltered;
  } catch (error) {
    console.error('❌ Erreur générale:', error);
    return [];
  }
};

export const getPaidTermesByMonth = async (monthName: string, year: string): Promise<any[]> => {
  try {
    const tableName = `table_terme_${monthName}_${year}`;
    console.log(`🔍 Récupération des termes PAYÉS depuis ${tableName}...`);

    const { data, error } = await supabase
      .from(tableName)
      .select('*')
      .eq('statut', 'payé');

    if (error) {
      console.error(`❌ Erreur lors de la récupération des termes payés:`, error);
      return [];
    }

    // Éliminer les doublons basés sur numero_contrat + echeance
    const uniquePaid = removeDuplicates(data || []);
    console.log(`✅ Termes payés uniques: ${uniquePaid.length} (${data?.length || 0} avant déduplication)`);
    
    return uniquePaid;
  } catch (error) {
    console.error('❌ Erreur générale:', error);
    return [];
  }
};

export const getTotalTermesByMonth = async (monthName: string, year: string): Promise<number> => {
  try {
    const tableName = `table_terme_${monthName}_${year}`;
    const { count, error } = await supabase
      .from(tableName)
      .select('*', { count: 'exact', head: true });

    if (error) {
      console.error(`❌ Erreur lors du comptage total des termes:`, error);
      return 0;
    }
    return count || 0;
  } catch (error) {
    console.error('❌ Erreur générale getTotalTermesByMonth:', error);
    return 0;
  }
};

export const getUpcomingTermes = async (monthName: string, year: string, daysAhead: number = 7): Promise<any[]> => {
  try {
    const tableName = `table_terme_${monthName}_${year}`;
    const today = new Date();
    const futureDate = new Date();
    futureDate.setDate(today.getDate() + daysAhead);

    const todayStr = today.toISOString().split('T')[0];
    const futureDateStr = futureDate.toISOString().split('T')[0];

    console.log(`🔍 Récupération des termes à VENIR depuis ${tableName}...`);

    // Récupérer TOUS les contrats non payés de la table du mois
    const { data: allUnpaid, error: allError } = await supabase
      .from(tableName)
      .select('*')
      .eq('statut', 'non payé');

    if (allError) {
      console.error(`❌ Erreur lors de la récupération des termes à venir:`, allError);
      return [];
    }

    if (!allUnpaid) return [];

    // Éliminer d'abord les doublons
    const uniqueUnpaid = removeDuplicates(allUnpaid);
    
    // Safety-net: cross-check with rapport to remove any termes that are actually paid
    const paidKeys = await getPaidTermeKeysFromRapport(monthName, year);
    const safetyFiltered = filterOutPaidFromRapport(uniqueUnpaid, paidKeys);
    if (safetyFiltered.length < uniqueUnpaid.length) {
      console.log(`🛡️ Safety-net a retiré ${uniqueUnpaid.length - safetyFiltered.length} terme(s) faussement non payé(s)`);
    }
    
    // Filtrer manuellement pour garder ceux dont l'échéance est dans la période future
    const upcomingTermes = safetyFiltered.filter(terme => {
      const echeanceDate = new Date(terme.echeance);
      const todayObj = new Date(todayStr);
      const futureDateObj = new Date(futureDateStr);
      
      return echeanceDate >= todayObj && echeanceDate <= futureDateObj;
    });

    console.log(`✅ Termes à venir uniques: ${upcomingTermes.length} (${allUnpaid.length} avant déduplication)`);
    return upcomingTermes;
  } catch (error) {
    console.error('❌ Erreur générale:', error);
    return [];
  }
};

// Fonction utilitaire pour éliminer les doublons basés sur numero_contrat + echeance
const removeDuplicates = (termes: any[]): any[] => {
  if (!termes || termes.length === 0) return [];
  
  const seen = new Set<string>();
  const unique: any[] = [];
  
  for (const terme of termes) {
    const key = `${terme.numero_contrat?.trim()?.toLowerCase()}_${terme.echeance}`;
    
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(terme);
    } else {
      console.log(`🔄 Doublon ignoré: ${terme.numero_contrat} - ${terme.echeance}`);
    }
  }
  
  return unique;
};

// ... (code suivant reste inchangé)

export const getCreditsDueToday = async (sessionDate: string): Promise<any[]> => {
  try {
    console.log(`🔍 Récupération des crédits à payer pour la date ${sessionDate}...`);

    const { data, error } = await supabase
      .from('liste_credits')
      .select('*')
      .eq('date_paiement_prevue', sessionDate)
      .neq('statut', 'Payé en total')
      .order('numero_contrat', { ascending: true });

    if (error) {
      console.error(`❌ Erreur lors de la récupération des crédits à payer:`, error);
      return [];
    }

    // liste_credits ne devrait contenir qu'une ligne par contrat (voir la
    // migration de nettoyage des doublons), mais des doublons peuvent
    // réapparaître selon la façon dont les crédits y sont (re)synchronisés.
    // On ne garde ici qu'une ligne par contrat (la plus pertinente : payée/
    // avec paiement partiel en priorité, sinon la plus ancienne) pour éviter
    // d'afficher deux fois le même crédit dans le modal de clôture.
    type CreditRow = { numero_contrat?: string; statut?: string; paiement?: number; id: number };
    const parPriorite = (c: CreditRow): number => {
      if (c.statut === 'Payé' || c.statut === 'Payé en total' || c.statut === 'Payé partiellement') return 0;
      if ((c.paiement || 0) > 0) return 1;
      return 2;
    };
    const meilleurParContrat = new Map<string, CreditRow>();
    for (const credit of data || []) {
      const cle = String(credit.numero_contrat || '').trim().toUpperCase();
      const existant = meilleurParContrat.get(cle);
      if (!existant) {
        meilleurParContrat.set(cle, credit);
        continue;
      }
      const priorite = parPriorite(credit);
      const prioriteExistant = parPriorite(existant);
      if (priorite < prioriteExistant || (priorite === prioriteExistant && credit.id < existant.id)) {
        meilleurParContrat.set(cle, credit);
      }
    }
    const resultat = Array.from(meilleurParContrat.values());

    console.log(`✅ Crédits à payer récupérés: ${data?.length || 0} (${resultat.length} après dédoublonnage par contrat)`);
    return resultat;
  } catch (error) {
    console.error('❌ Erreur générale:', error);
    return [];
  }
};

export const syncTermeStatusesWithMainTable = async (monthName?: string, year?: string): Promise<{
  success: boolean;
  message: string;
  details: {
    totalTables: number;
    totalContracts: number;
    updated: number;
    errors: number;
    paidCount: number;
    unpaidCount: number;
  };
}> => {
  try {
    console.log('🔄 Démarrage de la synchronisation des statuts...');

    const { data: paidContracts, error: termeError } = await supabase
      .from('terme')
      .select('numero_contrat, echeance');

    if (termeError) {
      console.error('❌ Erreur lors de la récupération de la table terme:', termeError);
      return {
        success: false,
        message: 'Erreur lors de la récupération des contrats payés',
        details: { totalTables: 0, totalContracts: 0, updated: 0, errors: 1, paidCount: 0, unpaidCount: 0 }
      };
    }

    const paidContractKeys = new Set<string>();
    paidContracts?.forEach(c => {
      const key = `${c.numero_contrat?.trim()?.toUpperCase()}|${c.echeance}`;
      paidContractKeys.add(key);
    });
    console.log(`📋 ${paidContractKeys.size} combinaisons contrat+echeance trouvées dans la table principale`);

    let availableTables: string[] = [];
    if (monthName && year) {
      availableTables = [`${monthName}_${year}`];
    } else {
      const months = await getAvailableMonths();
      availableTables = months.map(month => {
        const parts = month.toLowerCase().split(' ');
        return `${parts[0]}_${parts[1]}`;
      });
    }

    let totalContracts = 0;
    let updated = 0;
    let errors = 0;
    let paidCount = 0;
    let unpaidCount = 0;

    for (const tableSuffix of availableTables) {
      const tableName = `table_terme_${tableSuffix}`;
      console.log(`📊 Traitement de ${tableName}...`);

      try {
        const { data: contracts, error: selectError } = await supabase
          .from(tableName)
          .select('id, numero_contrat, echeance, statut');

        if (selectError) {
          console.error(`❌ Erreur lors de la lecture de ${tableName}:`, selectError);
          errors++;
          continue;
        }

        if (!contracts || contracts.length === 0) {
          console.log(`ℹ️ Aucun contrat dans ${tableName}`);
          continue;
        }

        totalContracts += contracts.length;
        console.log(`📋 ${contracts.length} contrats trouvés dans ${tableName}`);

        for (const contract of contracts) {
          const key = `${contract.numero_contrat?.trim()?.toUpperCase()}|${contract.echeance}`;
          const shouldBePaid = paidContractKeys.has(key);
          const newStatus = shouldBePaid ? 'payé' : 'non payé';

          if (shouldBePaid) {
            paidCount++;
          } else {
            unpaidCount++;
          }

          if (contract.statut !== newStatus) {
            console.log(`🔄 Mise à jour: ${contract.numero_contrat} (${contract.echeance}) de "${contract.statut}" vers "${newStatus}"`);

            const { error: updateError } = await supabase
              .from(tableName)
              .update({ statut: newStatus })
              .eq('id', contract.id);

            if (updateError) {
              console.error(`❌ Erreur mise à jour ${contract.numero_contrat}:`, updateError);
              errors++;
            } else {
              console.log(`✅ ${contract.numero_contrat}: ${contract.statut} → ${newStatus}`);
              updated++;
            }
          } else {
            console.log(`ℹ️ ${contract.numero_contrat} (${contract.echeance}): statut déjà correct (${contract.statut})`);
          }
        }

        console.log(`✅ ${tableName} traité avec succès`);
      } catch (tableError) {
        console.error(`❌ Erreur sur ${tableName}:`, tableError);
        errors++;
      }
    }

    const message = `Synchronisation terminée: ${updated} contrats mis à jour sur ${totalContracts} vérifiés (${paidCount} payés, ${unpaidCount} non payés)`;
    console.log(`✅ ${message}`);

    return {
      success: true,
      message,
      details: {
        totalTables: availableTables.length,
        totalContracts,
        updated,
        errors,
        paidCount,
        unpaidCount
      }
    };
  } catch (error) {
    console.error('❌ Erreur générale lors de la synchronisation:', error);
    return {
      success: false,
      message: 'Erreur lors de la synchronisation',
      details: { totalTables: 0, totalContracts: 0, updated: 0, errors: 1, paidCount: 0, unpaidCount: 0 }
    };
  }
};

export const verifyTermeStatusWithEcheance = async (monthName?: string, year?: string): Promise<{
  success: boolean;
  message: string;
  details: {
    totalContracts: number;
    paidCount: number;
    unpaidCount: number;
    updated: number;
    errors: number;
  };
}> => {
  try {
    console.log('🔄 Démarrage de la vérification avec echeance...');

    const { data: paidContracts, error: termeError } = await supabase
      .from('terme')
      .select('numero_contrat, echeance');

    if (termeError) {
      console.error('❌ Erreur lors de la récupération de la table terme:', termeError);
      return {
        success: false,
        message: 'Erreur lors de la récupération des contrats payés',
        details: { totalContracts: 0, paidCount: 0, unpaidCount: 0, updated: 0, errors: 1 }
      };
    }

    const paidContractSet = new Set<string>();
    paidContracts?.forEach(c => {
      const key = `${c.numero_contrat?.trim()?.toUpperCase()}|${c.echeance}`;
      paidContractSet.add(key);
    });
    console.log(`📋 ${paidContractSet.size} combinaisons contrat+echeance trouvées dans la table principale`);

    let availableTables: string[] = [];
    if (monthName && year) {
      availableTables = [`${monthName}_${year}`];
    } else {
      const months = await getAvailableMonths();
      availableTables = months.map(month => {
        const parts = month.toLowerCase().split(' ');
        return `${parts[0]}_${parts[1]}`;
      });
    }

    let totalContracts = 0;
    let updated = 0;
    let errors = 0;
    let paidCount = 0;
    let unpaidCount = 0;

    for (const tableSuffix of availableTables) {
      const tableName = `table_terme_${tableSuffix}`;
      console.log(`📊 Traitement de ${tableName}...`);

      try {
        const { data: contracts, error: selectError } = await supabase
          .from(tableName)
          .select('id, numero_contrat, echeance, statut');

        if (selectError) {
          console.error(`❌ Erreur lors de la lecture de ${tableName}:`, selectError);
          errors++;
          continue;
        }

        if (!contracts || contracts.length === 0) {
          console.log(`ℹ️ Aucun contrat dans ${tableName}`);
          continue;
        }

        totalContracts += contracts.length;
        console.log(`📋 ${contracts.length} contrats trouvés dans ${tableName}`);

        for (const contract of contracts) {
          const key = `${contract.numero_contrat?.trim()?.toUpperCase()}|${contract.echeance}`;
          const shouldBePaid = paidContractSet.has(key);
          const newStatus = shouldBePaid ? 'payé' : 'non payé';

          if (shouldBePaid) {
            paidCount++;
          } else {
            unpaidCount++;
          }

          if (contract.statut !== newStatus) {
            console.log(`🔄 Mise à jour: ${contract.numero_contrat} (${contract.echeance}) de "${contract.statut}" vers "${newStatus}"`);

            const { error: updateError } = await supabase
              .from(tableName)
              .update({ statut: newStatus })
              .eq('id', contract.id);

            if (updateError) {
              console.error(`❌ Erreur mise à jour ${contract.numero_contrat}:`, updateError);
              errors++;
            } else {
              console.log(`✅ ${contract.numero_contrat}: ${contract.statut} → ${newStatus}`);
              updated++;
            }
          } else {
            console.log(`ℹ️ ${contract.numero_contrat} (${contract.echeance}): statut déjà correct (${contract.statut})`);
          }
        }

        console.log(`✅ ${tableName} traité avec succès`);
      } catch (tableError) {
        console.error(`❌ Erreur sur ${tableName}:`, tableError);
        errors++;
      }
    }

    const message = `Vérification terminée: ${updated} contrats mis à jour sur ${totalContracts} vérifiés (${paidCount} payés, ${unpaidCount} non payés)`;
    console.log(`✅ ${message}`);

    return {
      success: true,
      message,
      details: {
        totalContracts,
        paidCount,
        unpaidCount,
        updated,
        errors
      }
    };
  } catch (error) {
    console.error('❌ Erreur générale lors de la vérification:', error);
    return {
      success: false,
      message: 'Erreur lors de la vérification',
      details: { totalContracts: 0, paidCount: 0, unpaidCount: 0, updated: 0, errors: 1 }
    };
  }
};

// Prefixes de contrats suivis pour la productivité
const SUIVI_PREFIXES = ['606', '604', 'CI0805', 'CI0210'];
const SUIVI_USERS = ['ahlem', 'rouae'];
const SUIVI_START_DATE = '2026-06-18';

export const saveSuivieRealisation = async (contractData: ContractData): Promise<void> => {
  try {
    const user = (contractData.createdBy || '').toLowerCase();
    if (!SUIVI_USERS.includes(user)) return;

    const contractNumber = (contractData.contractNumber || '').trim().toUpperCase();
    const matchedPrefix = SUIVI_PREFIXES.find(p => contractNumber.startsWith(p));
    if (!matchedPrefix) return;

    const today = new Date().toISOString().split('T')[0];
    if (today < SUIVI_START_DATE) return;

    const primeNette = Number(contractData.premiumAmount);
    if (isNaN(primeNette) || primeNette <= 0) return;

    let typeContrat = '';
    if (matchedPrefix === '606') typeContrat = 'Santé Internationale';
    else if (matchedPrefix === '604') typeContrat = 'Santé Nationale';
    else if (matchedPrefix === 'CI0805') typeContrat = 'Habitation';
    else if (matchedPrefix === 'CI0210') typeContrat = 'Transport Marchandise';

    const { error } = await supabase
      .from('suivie_realisations')
      .insert([{
        numero_contrat: contractData.contractNumber || '',
        type_contrat: typeContrat,
        branche: contractData.branch || '',
        assure: contractData.insuredName || '',
        prime_ttc: primeNette,
        prime_nette: primeNette,
        utilisateur: contractData.createdBy || '',
        date_realisation: today
      }]);

    if (error) {
      console.error('❌ Erreur saveSuivieRealisation:', error);
    }
  } catch (err) {
    console.error('❌ Erreur saveSuivieRealisation:', err);
  }
};

let isSyncingCredits = false;

// Synchronise les contrats Crédit présents dans rapport mais absents de liste_credits
export const syncMissingCredits = async (): Promise<number> => {
  if (isSyncingCredits) {
    console.log('🔄 syncMissingCredits: déjà en cours de synchronisation, ignoré.');
    return 0;
  }
  isSyncingCredits = true;

  try {
    console.log('🔄 syncMissingCredits: démarrage...');

    // Chercher avec les deux graphies possibles (accent ou non)
    const { data: rapportCredits, error: rapportError } = await supabase
      .from('rapport')
      .select('numero_contrat, prime, assure, branche, montant_credit, date_paiement_prevue, cree_par, type_paiement, created_at, echeance, date_operation')
      .or('type_paiement.eq.Crédit,type_paiement.eq.Credit,type_paiement.ilike.cr%dit')
      // Limite volontaire : lire tout l'historique ici recréerait d'anciens crédits en masse au démarrage
      .limit(1000);

    if (rapportError) {
      console.error('❌ syncMissingCredits: erreur lecture rapport:', rapportError);
      return 0;
    }

    console.log(`🔄 syncMissingCredits: ${rapportCredits?.length ?? 0} ligne(s) Crédit dans rapport`);

    if (!rapportCredits?.length) return 0;

    // Dédupliquer par numero_contrat + date_operation (correspond à echeanceV dans liste_credits)
    const uniqueCredits = new Map<string, any>();
    for (const row of rapportCredits) {
      if (row.numero_contrat) {
        const cleanedNum = row.numero_contrat.trim().toUpperCase();
        const echeance = row.echeance || '';
        const createdAt = row.created_at || '';
        const dateOperation = row.date_operation || (createdAt ? createdAt.split('T')[0] : '');
        const key = `${cleanedNum}_${dateOperation}`;
        if (cleanedNum && !uniqueCredits.has(key)) {
          uniqueCredits.set(key, { ...row, cleanedNum, echeance, createdAt, dateOperation });
        }
      }
    }

    const { data: existingCredits, error: creditsError } = await supabase
      .from('liste_credits')
      .select('numero_contrat, echeance, echeancev, created_at');

    if (creditsError) {
      console.error('❌ syncMissingCredits: erreur lecture liste_credits:', creditsError);
      return 0;
    }

    // echeancev = created_at converted to date (YYYY-MM-DD). When echeancev is NULL
    // (legacy rows), fall back to created_at::date so the comparison still works.
    const existingKeys = new Set((existingCredits || []).map((c: any) => {
      const num = (c.numero_contrat || '').trim().toUpperCase();
      let echeanceV = c.echeancev || '';
      if (!echeanceV && c.created_at) {
        echeanceV = c.created_at.split('T')[0];
      }
      return `${num}_${echeanceV}`;
    }));
    console.log(`🔄 syncMissingCredits: ${existingKeys.size} transaction(s) de crédit déjà dans liste_credits`);

    const toInsert: any[] = [];
    for (const [key, item] of uniqueCredits) {
      if (!existingKeys.has(key)) {
        const montantCredit = item.montant_credit || item.prime;
        // Utiliser date_paiement_prevue si disponible, sinon la date de création
        const datePrevue = item.date_paiement_prevue
          || (item.createdAt ? item.createdAt.split('T')[0] : null);
        console.log(`➕ À insérer: ${item.cleanedNum} (montant: ${montantCredit}, created_at: ${item.createdAt})`);
        toInsert.push({
          numero_contrat: item.cleanedNum,
          prime: item.prime,
          assure: item.assure,
          branche: item.branche,
          montant_credit: montantCredit,
          date_paiement_prevue: datePrevue,
          cree_par: item.cree_par || 'Système',
          statut: 'Non payé',
          solde: montantCredit,
          paiement: 0,
          created_at: item.createdAt || undefined,
          echeance: item.echeance || null,
          echeancev: item.dateOperation || null
        });
      }
    }

    let fixed = 0;

    // Corriger les dates erronées pour les crédits déjà présents dans liste_credits
    // (cas où date_paiement_prevue = null → Supabase a mis la date du jour par défaut)
    const today = new Date().toISOString().split('T')[0];
    for (const [key, item] of uniqueCredits) {
      const correctDate = item.date_paiement_prevue
        || (item.createdAt ? item.createdAt.split('T')[0] : null);
      if (!correctDate || correctDate === today) continue;

      // Chercher si un crédit pour ce contrat avec cette date de création existe
      const { data: existingData } = await supabase
        .from('liste_credits')
        .select('id, date_paiement_prevue')
        .eq('numero_contrat', item.cleanedNum)
        .eq('created_at', item.createdAt)
        .limit(1);

      const existing = existingData && existingData.length > 0 ? existingData[0] : null;

      if (existing && existing.date_paiement_prevue === today) {
        // La date est aujourd'hui (valeur par défaut erronée) → corriger
        const { error: updateErr } = await supabase
          .from('liste_credits')
          .update({ date_paiement_prevue: correctDate })
          .eq('id', existing.id);

        if (!updateErr) {
          console.log(`🔧 Date corrigée pour ${item.cleanedNum}: ${today} → ${correctDate}`);
          fixed++;
        }
      }
    }

    if (!toInsert.length && fixed === 0) {
      console.log('✅ syncMissingCredits: aucun crédit manquant ni date à corriger');
      return 0;
    }

    let inserted = 0;
    if (toInsert.length) {
      const { error: insertError } = await supabase.from('liste_credits').insert(toInsert);
      if (insertError) {
        console.error('❌ Erreur sync crédits manquants:', insertError);
      } else {
        inserted = toInsert.length;
      }
    }

    const total = inserted + fixed;
    console.log(`✅ syncMissingCredits: ${inserted} inséré(s), ${fixed} date(s) corrigée(s)`);
    return total;
  } catch (error) {
    console.error('❌ Erreur syncMissingCredits:', error);
    return 0;
  } finally {
    isSyncingCredits = false;
  }
};

// Synchronise les statuts des crédits dans liste_credits avec les paiements enregistrés dans rapport
export const syncCreditPaymentStatuses = async (): Promise<number> => {
  try {
    // 1. Récupérer tous les paiements de crédit dans rapport
    const { data: paiementRecords, error: rapportError } = await supabase
      .from('rapport')
      .select('id, numero_contrat, montant, mode_paiement, type, created_at, date_operation')
      .eq('type', 'Paiement Crédit');

    if (rapportError) {
      console.error('❌ syncCreditPaymentStatuses: erreur lecture rapport:', rapportError);
      return 0;
    }

    if (!paiementRecords || paiementRecords.length === 0) return 0;

    // Grouper les paiements par numéro de contrat
    const paiementsParContrat = new Map<string, { total: number; modePaiement: string | null; datePaiement: string | null }>();
    for (const row of paiementRecords) {
      if (!row.numero_contrat) continue;
      const num = row.numero_contrat.trim().toUpperCase();
      const montant = Math.abs(Number(row.montant) || 0);
      const existing = paiementsParContrat.get(num);
      if (existing) {
        existing.total += montant;
      } else {
        paiementsParContrat.set(num, {
          total: montant,
          modePaiement: row.mode_paiement || null,
          datePaiement: row.date_operation || row.created_at || null
        });
      }
    }

    // 2. Récupérer tous les crédits dans liste_credits
    const { data: credits, error: creditsError } = await supabase
      .from('liste_credits')
      .select('*');

    if (creditsError) {
      console.error('❌ syncCreditPaymentStatuses: erreur lecture liste_credits:', creditsError);
      return 0;
    }

    if (!credits || credits.length === 0) return 0;

    // 3. Récupérer tous les chèques existants pour éviter les doublons
    const { data: existingCheques } = await supabase
      .from('Cheques')
      .select('"Numero_Contrat"');

    const chequesExistants = new Set(
      (existingCheques || []).map((c: any) => (c.Numero_Contrat || '').trim().toUpperCase())
    );

    let updated = 0;
    for (const credit of credits) {
      const num = (credit.numero_contrat || '').trim().toUpperCase();
      const paiementInfo = paiementsParContrat.get(num);
      if (!paiementInfo || paiementInfo.total <= 0) continue;

      const montantCredit = Number(credit.montant_credit) || 0;
      const nouveauSolde = Math.max(0, montantCredit - paiementInfo.total);
      const nouveauPaiement = Math.min(paiementInfo.total, montantCredit);

      let nouveauStatut = 'Non payé';
      if (nouveauSolde <= 0) {
        nouveauStatut = 'Payé en total';
      } else if (nouveauPaiement > 0) {
        nouveauStatut = 'Payé partiellement';
      }

      // Mettre à jour si le statut ou le mode_paiement est différent
      const needUpdate = credit.statut !== nouveauStatut ||
        (!credit.mode_paiement && paiementInfo.modePaiement);

      if (needUpdate) {
        const updateData: Record<string, any> = {
          paiement: nouveauPaiement,
          solde: nouveauSolde,
          statut: nouveauStatut,
          date_paiement_effectif: nouveauPaiement > 0 ? (credit.date_paiement_effectif || paiementInfo.datePaiement?.split('T')[0] || new Date().toISOString().split('T')[0]) : null
        };

        // Sync mode_paiement from rapport if not already set
        if (!credit.mode_paiement && paiementInfo.modePaiement) {
          updateData.mode_paiement = paiementInfo.modePaiement;
        }

        const { error: updateError } = await supabase
          .from('liste_credits')
          .update(updateData)
          .eq('id', credit.id);

        if (!updateError) {
          updated++;
        }
      }

      // 4. Si paiement par chèque et pas encore enregistré dans Cheques, le créer
      if (paiementInfo.modePaiement === 'Cheque' && !chequesExistants.has(num)) {
        const { error: chequeError } = await supabase
          .from('Cheques')
          .insert([{
            Numero_Contrat: credit.numero_contrat,
            Assure: credit.assure,
            Numero_Cheque: credit.numero_cheque || null,
            Titulaire_Cheque: credit.assure,
            Montant: String(paiementInfo.total),
            Date_Encaissement_prévue: credit.date_encaissement_prevue || null,
            Banque: credit.banque_cheque || null,
            Statut: 'Non Encaissé',
            created_at: new Date().toISOString()
          }]);

        if (chequeError) {
          console.error('⚠️ Erreur création chèque pour', num, ':', chequeError);
        } else {
          console.log('✅ Chèque créé pour', num);
          chequesExistants.add(num);
        }
      }
    }

    console.log(`✅ syncCreditPaymentStatuses: ${updated} crédit(s) mis à jour`);
    return updated;
  } catch (error) {
    console.error('❌ Erreur syncCreditPaymentStatuses:', error);
    return 0;
  }
};

export const getDuplicateCredits = async (monthFilter?: string): Promise<DuplicateCreditGroup[]> => {
  try {
    let query = supabase
      .from('liste_credits')
      .select('*')
      .order('created_at', { ascending: true });

    if (monthFilter) {
      const startDate = `${monthFilter}-01`;
      const [year, monthNum] = monthFilter.split('-').map(Number);
      const endDay = new Date(year, monthNum, 0).getDate();
      const endDate = `${monthFilter}-${String(endDay).padStart(2, '0')}`;
      query = query.gte('echeancev', startDate).lte('echeancev', endDate);
    }

    const { data, error } = await query;

    if (error) {
      console.error('Erreur lors de la récupération des crédits pour doublons:', error);
      return [];
    }

    if (!data || data.length === 0) return [];

    // Grouper par clé: numero_contrat + echeanceV (correspond à date_operation dans rapport)
    const groups = new Map<string, CreditData[]>();
    for (const credit of data as CreditData[]) {
      const num = (credit.numero_contrat || '').trim().toUpperCase();
      const echeanceV = (credit as any).echeancev || '';
      const key = `${num}|${echeanceV}`;
      if (!groups.has(key)) {
        groups.set(key, []);
      }
      groups.get(key)!.push(credit);
    }

    // Ne retourner que les groupes avec doublons (plus d'un crédit)
    const duplicates: DuplicateCreditGroup[] = [];
    for (const [key, credits] of groups) {
      if (credits.length > 1) {
        const [num, ech] = key.split('|');
        duplicates.push({
          key,
          numero_contrat: num,
          echeance: ech,
          credits
        });
      }
    }

    return duplicates;
  } catch (error) {
    console.error('Erreur générale getDuplicateCredits:', error);
    return [];
  }
};

export const deleteDuplicateCredits = async (idsToDelete: number[]): Promise<{ success: boolean; deleted: number; error?: string }> => {
  try {
    if (!idsToDelete || idsToDelete.length === 0) {
      return { success: true, deleted: 0 };
    }

    const { error } = await supabase
      .from('liste_credits')
      .delete()
      .in('id', idsToDelete);

    if (error) {
      console.error('Erreur lors de la suppression des doublons:', error);
      return { success: false, deleted: 0, error: error.message };
    }

    console.log(`✅ ${idsToDelete.length} doublon(s) supprimé(s)`);
    return { success: true, deleted: idsToDelete.length };
  } catch (error: any) {
    console.error('Erreur générale deleteDuplicateCredits:', error);
    return { success: false, deleted: 0, error: error.message };
  }
};

export default {
  saveContractToRapport,
  saveAffaireContract,
  saveCreditContract,
  saveTermeContract,
  updateCreditPayment,
  verifyPaymentInBothTables,
  searchCreditByContractNumber,
  searchCreditFlexible,
  checkAffaireContractExists,
  checkAffaireInRapport,
  checkTermeContractExists,
  checkTermeInRapport,
  checkAvenantChangementVehiculeExists,
  saveAvenantChangementVehicule,
  checkEncaissementAutreCodeExists,
  saveEncaissementAutreCode,
  getFilteredDataForExport,
  updateCreditStatus,
  deleteRapportContract,
  deleteAffaireContract,
  deleteTermeContract,
  getRapportContracts,
  getAffaireContracts,
  getCredits,
  getTermeContracts,
  saveCheque,
  // Nouvelles fonctions ajoutées
  getAvailableMonths,
  createMonthlyTable,
  insertContractsToTable,
  searchContractInTable,
  updateTermeStatus,
  getUnpaidTermesByMonth,
  getOverdueUnpaidTermes,
  getPaidTermesByMonth,
  getUpcomingTermes,
  getTotalTermesByMonth,
  syncTermeStatusesWithMainTable,
  verifyTermeStatusWithEcheance,
  syncMissingCredits,
  syncCreditPaymentStatuses,
  getDuplicateCredits,
  deleteDuplicateCredits
};

export interface RemarqueMonthStats {
  month: string;
  vendu: number;
  rt: number;
  payeParNoteCredit: number;
  total: number;
}

export const getRemarqueStatsByMonth = async (months: string[]): Promise<RemarqueMonthStats[]> => {
  const results: RemarqueMonthStats[] = [];

  const monthsFR: Record<string, string> = {
    'janvier': 'janvier', 'février': 'fevrier', 'fevrier': 'fevrier',
    'mars': 'mars', 'avril': 'avril', 'mai': 'mai', 'juin': 'juin',
    'juillet': 'juillet', 'août': 'aout', 'aout': 'aout',
    'septembre': 'septembre', 'octobre': 'octobre',
    'novembre': 'novembre', 'décembre': 'decembre', 'decembre': 'decembre'
  };

  for (const month of months) {
    const parts = month.toLowerCase().split(' ');
    if (parts.length < 2) continue;

    const rawMonth = parts[0];
    const year = parts[1];
    const normalizedMonth = monthsFR[rawMonth] || rawMonth;
    const tableName = `table_terme_${normalizedMonth}_${year}`;

    try {
      const { data, error } = await supabase
        .from(tableName)
        .select('remarque')
        .not('remarque', 'is', null);

      if (error || !data) {
        results.push({ month, vendu: 0, rt: 0, payeParNoteCredit: 0, total: 0 });
        continue;
      }

      let vendu = 0, rt = 0, payeParNoteCredit = 0;
      for (const row of data) {
        const r = (row.remarque || '').toLowerCase().trim();
        if (r === 'vendu') vendu++;
        else if (r === 'rt') rt++;
        else if (r === 'payé par note de credit' || r === 'paye par note de credit') payeParNoteCredit++;
      }

      results.push({ month, vendu, rt, payeParNoteCredit, total: vendu + rt + payeParNoteCredit });
    } catch {
      results.push({ month, vendu: 0, rt: 0, payeParNoteCredit: 0, total: 0 });
    }
  }

  return results;
};

export const getRemarqueContractsByMonth = async (month: string, remarqueType: string): Promise<any[]> => {
  const monthsFR: Record<string, string> = {
    'janvier': 'janvier', 'février': 'fevrier', 'fevrier': 'fevrier',
    'mars': 'mars', 'avril': 'avril', 'mai': 'mai', 'juin': 'juin',
    'juillet': 'juillet', 'août': 'aout', 'aout': 'aout',
    'septembre': 'septembre', 'octobre': 'octobre',
    'novembre': 'novembre', 'décembre': 'decembre', 'decembre': 'decembre'
  };

  const parts = month.toLowerCase().split(' ');
  if (parts.length < 2) return [];

  const rawMonth = parts[0];
  const year = parts[1];
  const normalizedMonth = monthsFR[rawMonth] || rawMonth;
  const tableName = `table_terme_${normalizedMonth}_${year}`;

  try {
    const { data, error } = await supabase
      .from(tableName)
      .select('numero_contrat, assure, echeance, prime, num_tel, num_tel_2, statut, remarque')
      .ilike('remarque', remarqueType);

    if (error || !data) return [];
    return data;
  } catch {
    return [];
  }
};

export const saveTermeSuspenduPaye = async (data: {
  sessionDate: string;
  numPolice: string;
  codeSte: string;
  numAv: string;
  souscripteur: string;
  dateEcheance: string;
  joursDepasses: number;
  primeTotale: number;
}): Promise<boolean> => {
  try {
    const { error } = await supabase
      .from('terme_suspendu_paye')
      .insert([{
        session_date: data.sessionDate,
        num_police: data.numPolice,
        code_ste: data.codeSte,
        num_av: data.numAv,
        souscripteur: data.souscripteur,
        date_echeance: data.dateEcheance,
        jours_depasses: data.joursDepasses,
        prime_totale: data.primeTotale
      }]);

    if (error) {
      console.error('Erreur lors de la sauvegarde dans terme_suspendu_paye:', error);
      return false;
    }

    console.log('✅ Terme suspendu enregistré avec succès');
    return true;
  } catch (error) {
    console.error('Erreur dans saveTermeSuspenduPaye:', error);
    return false;
  }
};

export const getTermeSuspenduPaye = async (
  sessionDateFrom: string,
  sessionDateTo: string,
  echeanceDateFrom?: string,
  echeanceDateTo?: string
): Promise<any[]> => {
  try {
    let query = supabase
      .from('terme_suspendu_paye')
      .select('*')
      .order('session_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (sessionDateFrom) {
      query = query.gte('session_date', sessionDateFrom);
    }

    if (sessionDateTo) {
      query = query.lte('session_date', sessionDateTo);
    }

    if (echeanceDateFrom) {
      query = query.gte('date_echeance', echeanceDateFrom);
    }

    if (echeanceDateTo) {
      query = query.lte('date_echeance', echeanceDateTo);
    }

    const { data, error } = await query;

    if (error) {
      console.error('Erreur lors de la récupération des termes suspendus:', error);
      throw error;
    }

    return data || [];
  } catch (error) {
    console.error('Erreur dans getTermeSuspenduPaye:', error);
    throw error;
  }
};

export const updateAttestationServie = async (
  attestationNumero: number,
  numeroContrat: string,
  assure: string,
  montant: number
): Promise<boolean> => {
  try {
    const { data, error } = await supabase.rpc('update_attestation_servie', {
      attestation_numero: attestationNumero,
      numero_contrat: numeroContrat,
      assure: assure,
      montant: montant,
      date_impression: new Date().toISOString()
    });

    if (error) {
      console.error('Erreur lors de la mise à jour de l\'attestation:', error);
      return false;
    }

    return data === true;
  } catch (error) {
    console.error('Erreur dans updateAttestationServie:', error);
    return false;
  }
};
