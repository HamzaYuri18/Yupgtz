import React, { useState, useEffect } from 'react';
import { CreditCard, Filter, Calendar, CheckCircle, XCircle, Clock, AlertTriangle, User, Download, MessageSquare, BarChart3, Trash2, X, FileText, FileSpreadsheet, RefreshCw, Copy, Search } from 'lucide-react';
import { getCredits, updateCreditStatus, deleteCredit, syncMissingCredits, getDuplicateCredits, deleteDuplicateCredits, type DuplicateCreditGroup } from '../utils/supabaseService';
import { getSession } from '../utils/auth';
import * as XLSX from 'xlsx';
import SMSModal from './SMSModal';
import CreditDetailsModal from './CreditDetailsModal';
import CreditEvolutionModal from './CreditEvolutionModal';
import CreditPaymentModal from './CreditPaymentModal';
import MarkPaidModal from './MarkPaidModal';
import ReportingRecouvrementModal from './ReportingRecouvrementModal';
import ImpayesPdfModal from './ImpayesPdfModal';
import AnimatedNumber from './AnimatedNumber';
import { formatDT, type ImpayeCredit } from '../utils/impayesPdf';
import { createFuzzyMatcher } from '../utils/fuzzySearch';
import './credits.css';

const CreditsList: React.FC = () => {
  const [credits, setCredits] = useState<any[]>([]);
  const [filteredCredits, setFilteredCredits] = useState<any[]>([]);
  const [filters, setFilters] = useState({
    statut: 'all',
    branche: 'all',
    createdBy: 'all',
    dateFrom: '',
    dateTo: '',
    mois: new Date().toISOString().slice(0, 7),
    nomClient: ''
  });
  // Résultats proches de la saisie, ou crédits trouvés seulement hors du mois affiché
  const [searchInfo, setSearchInfo] = useState<{ approche: boolean; horsMois: number }>({ approche: false, horsMois: 0 });
  const [isLoading, setIsLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'mois' | 'tous'>('mois');
  const [activeFilter, setActiveFilter] = useState<'none' | 'echeances' | 'retard' | 'calendrier'>('none');
  const [calendarDate, setCalendarDate] = useState<string>('');
  const [isExporting, setIsExporting] = useState(false);
  const [hoveredCredit, setHoveredCredit] = useState<any | null>(null);
  const [tooltipPosition, setTooltipPosition] = useState({ x: 0, y: 0, below: false });
  const [selectedCreditForSMS, setSelectedCreditForSMS] = useState<any | null>(null);
  const [selectedCreditForPayment, setSelectedCreditForPayment] = useState<any | null>(null);
  const [creditToMarkPaid, setCreditToMarkPaid] = useState<(typeof credits)[number] | null>(null);

  const [isStatsModalOpen, setIsStatsModalOpen] = useState(false);
  const [statsModalData, setStatsModalData] = useState<{
    title: string;
    credits: any[];
    type: 'payes' | 'nonPayes' | 'echeances' | 'retard';
  } | null>(null);
  const [isEvolutionModalOpen, setIsEvolutionModalOpen] = useState(false);

  const [currentUser, setCurrentUser] = useState<string | null>(null);
  const isHamza = currentUser === 'Hamza';
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [paidRangeFrom, setPaidRangeFrom] = useState('');
  const [paidRangeTo, setPaidRangeTo] = useState('');
  const [showPaidDetails, setShowPaidDetails] = useState(false);
  const [selectedCreditIds, setSelectedCreditIds] = useState<Set<number>>(new Set());
  const [impayesCredits, setImpayesCredits] = useState<ImpayeCredit[] | null>(null);
  const [showDuplicatesModal, setShowDuplicatesModal] = useState(false);
  const [duplicateGroups, setDuplicateGroups] = useState<DuplicateCreditGroup[]>([]);
  const [loadingDuplicates, setLoadingDuplicates] = useState(false);
  const [deletingDuplicates, setDeletingDuplicates] = useState(false);
  const [duplicateMsg, setDuplicateMsg] = useState<string | null>(null);
  const [keepChoice, setKeepChoice] = useState<Record<string, number>>({});
  const [showReportingRecouvrementModal, setShowReportingRecouvrementModal] = useState(false);

  useEffect(() => {
    const session = getSession();
    if (session && session.username) {
      setCurrentUser(session.username);
    }
    loadCredits();
    // Synchroniser automatiquement les crédits manquants une seule fois par jour (à minuit)
    const today = new Date().toISOString().split('T')[0];
    const lastSyncDate = localStorage.getItem('lastCreditsSyncDate');
    if (lastSyncDate !== today) {
      handleSync(true).then(() => {
        localStorage.setItem('lastCreditsSyncDate', today);
      });
    }
  }, []);

  const handleSync = async (silent = false) => {
    setSyncing(true);
    try {
      const count = await syncMissingCredits();
      if (count > 0) {
        setSyncMsg(`✅ ${count} crédit(s) manquant(s) ajouté(s) à la liste`);
        await loadCredits();
      } else if (!silent) {
        setSyncMsg('✅ Tous les crédits sont déjà synchronisés');
      }
    } catch (e) {
      if (!silent) setSyncMsg('❌ Erreur lors de la synchronisation');
    } finally {
      setSyncing(false);
      if (!silent) setTimeout(() => setSyncMsg(null), 4000);
    }
  };

  useEffect(() => {
    applyFilters();
  }, [filters, credits, viewMode, activeFilter, calendarDate]);

  const loadCredits = async () => {
    try {
      setIsLoading(true);
      const data = await getCredits();
      const formattedData = data.map(credit => ({
        id: credit.id,
        numero_contrat: credit.numero_contrat,
        assure: credit.assure,
        branche: credit.branche,
        prime: credit.prime || 0,
        montant_credit: credit.montant_credit || 0,
        paiement: credit.paiement || 0,
        solde: credit.solde || 0,
        date_paiement_prevue: credit.date_paiement_prevue,
        date_paiement_effectif: credit.date_paiement_effectif,
        statut: credit.statut || 'Non payé',
        cree_par: credit.cree_par || 'Utilisateur',
        date_credit: credit.created_at,
        created_at: credit.created_at,
        updated_at: credit.updated_at,
        telephone: (credit as any).telephone || '',
        echeance: (credit as any).echeance || ''
      }));
      setCredits(formattedData);
    } catch (error) {
      console.error('Erreur lors du chargement des crédits:', error);
    } finally {
      setIsLoading(false);
    }
  };

  // Fonction pour obtenir l'icône de statut
  const getStatusIcon = (statut: string) => {
    switch (statut) {
      case 'Payé':
      case 'Payé en total':
        return <CheckCircle className="w-4 h-4 text-green-600" />;
      case 'Payé partiellement':
        return <CheckCircle className="w-4 h-4 text-yellow-700" />;
      case 'En retard':
        return <XCircle className="w-4 h-4 text-red-600" />;
      default:
        return <Clock className="w-4 h-4 text-red-600" />;
    }
  };

  // Fonction pour obtenir la couleur du statut
  const getStatusColor = (statut: string) => {
    switch (statut) {
      case 'Payé':
      case 'Payé en total':
        return 'bg-green-100 text-green-800';
      case 'Payé partiellement':
        return 'bg-yellow-200 text-yellow-900';
      case 'En retard':
        return 'bg-red-100 text-red-800';
      default:
        return 'bg-red-100 text-red-800';
    }
  };

  // Fonction pour exporter en Excel
  const exportToExcel = () => {
    if (filteredCredits.length === 0) {
      alert('Aucune donnée à exporter.');
      return;
    }

    try {
      setIsExporting(true);
      
      // Préparer les données pour l'export
      const exportData = filteredCredits.map(credit => ({
        'Numéro Contrat': credit.numero_contrat || '',
        'Assuré': credit.assure || '',
        'Branche': credit.branche || '',
        'Prime (DT)': credit.prime || 0,
        'Montant Crédit (DT)': credit.montant_credit || 0,
        'Paiement (DT)': credit.paiement || 0,
        'Solde (DT)': credit.solde || 0,
        'Date Crédit': credit.date_credit ? new Date(credit.date_credit).toLocaleDateString('fr-FR') : '-',
        'Date Paiement Prévue': credit.date_paiement_prevue ? new Date(credit.date_paiement_prevue).toLocaleDateString('fr-FR') : '-',
        'Statut': credit.statut || '',
        'Date Paiement Effectif': credit.date_paiement_effectif ? new Date(credit.date_paiement_effectif).toLocaleDateString('fr-FR') : '-',
        'Créé par': credit.cree_par || ''
      }));

      // Créer un nouveau workbook
      const workbook = XLSX.utils.book_new();
      
      // Créer une worksheet à partir des données
      const worksheet = XLSX.utils.json_to_sheet(exportData);
      
      // Ajuster la largeur des colonnes
      const colWidths = [
        { wch: 15 }, // Numéro Contrat
        { wch: 20 }, // Assuré
        { wch: 10 }, // Branche
        { wch: 12 }, // Prime
        { wch: 15 }, // Montant Crédit
        { wch: 12 }, // Paiement
        { wch: 12 }, // Solde
        { wch: 12 }, // Date Crédit
        { wch: 18 }, // Date Paiement Prévue
        { wch: 15 }, // Statut
        { wch: 18 }, // Date Paiement Effectif
        { wch: 15 }  // Créé par
      ];
      worksheet['!cols'] = colWidths;

      // Ajouter la worksheet au workbook
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Credits');

      // Générer le nom du fichier
      const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      let fileName = '';
      
      if (activeFilter === 'echeances') {
        fileName = `Credits_Echeances_7_Jours_${date}.xlsx`;
      } else if (activeFilter === 'retard') {
        fileName = `Credits_En_Retard_${date}.xlsx`;
      } else if (viewMode === 'mois') {
        const monthName = getMonthName(filters.mois).replace(' ', '_');
        fileName = `Credits_${monthName}_${date}.xlsx`;
      } else {
        fileName = `Tous_Les_Credits_${date}.xlsx`;
      }

      // Exporter le fichier
      XLSX.writeFile(workbook, fileName);
      
      console.log(`Export réussi: ${fileName}, ${exportData.length} enregistrements`);
      
    } catch (error) {
      console.error('Erreur lors de l\'exportation:', error);
      alert('Erreur lors de l\'exportation. Voir la console pour plus de détails.');
    } finally {
      setIsExporting(false);
    }
  };

  // Version alternative plus simple de l'exportation
  const exportToExcelSimple = () => {
    if (filteredCredits.length === 0) {
      alert('Aucune donnée à exporter.');
      return;
    }

    try {
      setIsExporting(true);
      
      // Données simplifiées pour le test
      const exportData = filteredCredits.map(credit => ({
        'Contrat': credit.numero_contrat,
        'Assuré': credit.assure,
        'Branche': credit.branche,
        'Montant': credit.montant_credit,
        'Statut': credit.statut
      }));

      const ws = XLSX.utils.json_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Credits');
      XLSX.writeFile(wb, 'test_export_credits.xlsx');
      
      console.log('Export simple réussi');
      
    } catch (error) {
      console.error('Erreur export simple:', error);
      alert('Erreur export: ' + error);
    } finally {
      setIsExporting(false);
    }
  };

  const getCreditsByMonth = (month: string) => {
    const [year, monthNum] = month.split('-').map(Number);
    return credits.filter(credit => {
      if (!credit.date_credit) return false;
      const creditDate = new Date(credit.date_credit);
      return creditDate.getFullYear() === year && creditDate.getMonth() + 1 === monthNum;
    });
  };

  const getCreditsDueIn7Days = () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const nextWeek = new Date(today);
    nextWeek.setDate(today.getDate() + 7);

    return credits.filter(credit => {
      if (!credit.date_paiement_prevue || credit.statut === 'Payé' || credit.statut === 'Payé en total') return false;

      const dueDate = new Date(credit.date_paiement_prevue);
      dueDate.setHours(0, 0, 0, 0);
      return dueDate >= today && dueDate <= nextWeek;
    });
  };

  const getOverdueCredits = () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return credits.filter(credit => {
      if (!credit.date_paiement_prevue || credit.statut === 'Payé' || credit.statut === 'Payé en total') return false;

      const dueDate = new Date(credit.date_paiement_prevue);
      dueDate.setHours(0, 0, 0, 0);
      return dueDate < today;
    });
  };

  const applyFilters = () => {
    const search = createFuzzyMatcher(credits, filters.nomClient);
    const passesFilters = (credit: (typeof credits)[number]) => {
      const creditDate = credit.date_credit ? new Date(credit.date_credit) : new Date();
      const fromDate = filters.dateFrom ? new Date(filters.dateFrom) : new Date('1900-01-01');
      const toDate = filters.dateTo ? new Date(filters.dateTo) : new Date('2100-12-31');

      fromDate.setHours(0, 0, 0, 0);
      toDate.setHours(23, 59, 59, 999);
      creditDate.setHours(0, 0, 0, 0);

      return (
        (filters.statut === 'all' || credit.statut === filters.statut) &&
        (filters.branche === 'all' || credit.branche === filters.branche) &&
        (filters.createdBy === 'all' || credit.cree_par === filters.createdBy) &&
        creditDate >= fromDate && creditDate <= toDate &&
        search.matches(credit)
      );
    };
    let filtered = viewMode === 'mois'
      ? getCreditsByMonth(filters.mois)
      : credits;

    if (activeFilter === 'echeances') {
      filtered = getCreditsDueIn7Days();
    } else if (activeFilter === 'retard') {
      filtered = getOverdueCredits();
    } else if (activeFilter === 'calendrier' && calendarDate) {
      filtered = credits.filter(c => {
        if (!c.date_paiement_prevue) return false;
        if (c.statut === 'Payé' || c.statut === 'Payé en total') return false;
        return c.date_paiement_prevue.slice(0, 10) === calendarDate;
      });
    } else {
      filtered = filtered.filter(passesFilters);
    }

    setFilteredCredits(filtered);
    const searching = activeFilter === 'none' && filters.nomClient.trim() !== '';
    setSearchInfo({
      approche: searching && search.approche && filtered.length > 0,
      horsMois: searching && viewMode === 'mois' && filtered.length === 0 ? credits.filter(passesFilters).length : 0
    });
  };

  const handleFilterChange = (e: React.ChangeEvent<HTMLSelectElement | HTMLInputElement>) => {
    const { name, value } = e.target;
    setFilters(prev => ({
      ...prev,
      [name]: value
    }));
    setActiveFilter('none');
  };

  const handleStatusUpdate = async (id: number, newStatus: string) => {
    if (!isHamza) {
      alert('Seul Hamza peut modifier le statut des crédits.');
      return;
    }

    try {
      const success = await updateCreditStatus(id, newStatus);
      if (success) {
        await loadCredits();
      }
    } catch (error) {
      console.error('Erreur lors de la mise à jour:', error);
    }
  };

  const handleDeleteCredit = async (id: number, assure: string) => {
    if (!isHamza) {
      alert('Seul Hamza peut supprimer des crédits.');
      return;
    }

    if (!confirm(`Supprimer définitivement le crédit de "${assure}" ? Cette action est irréversible.`)) {
      return;
    }

    try {
      const success = await deleteCredit(id);
      if (success) {
        await loadCredits();
      } else {
        alert('Erreur lors de la suppression du crédit.');
      }
    } catch (error) {
      console.error('Erreur lors de la suppression:', error);
    }
  };

  const handleBulkDeleteCredits = async () => {
    if (!isHamza) {
      alert('Seul Hamza peut supprimer des crédits.');
      return;
    }
    if (selectedCreditIds.size === 0) return;

    if (!confirm(`Supprimer ${selectedCreditIds.size} crédit(s) sélectionné(s) ? Cette action est irréversible.`)) {
      return;
    }

    try {
      const idsToDelete = Array.from(selectedCreditIds);
      const results = await Promise.all(idsToDelete.map(id => deleteCredit(id)));
      const failedCount = results.filter(r => !r).length;
      if (failedCount > 0) {
        alert(`${idsToDelete.length - failedCount} crédit(s) supprimé(s). ${failedCount} échec(s).`);
      }
      setSelectedCreditIds(new Set());
      await loadCredits();
    } catch (error) {
      console.error('Erreur lors de la suppression groupée:', error);
      alert('Erreur lors de la suppression groupée.');
    }
  };

  const handleShowDuplicates = async () => {
    setShowDuplicatesModal(true);
    setLoadingDuplicates(true);
    setDuplicateMsg(null);
    try {
      const monthFilter = viewMode === 'mois' ? filters.mois : undefined;
      const groups = await getDuplicateCredits(monthFilter);
      setDuplicateGroups(groups);
      // Initialiser le choix par défaut: privilégier "Payé", sinon le plus ancien
      const initialChoice: Record<string, number> = {};
      for (const group of groups) {
        const sorted = [...group.credits].sort((a, b) => {
          if (a.statut === 'Payé' && b.statut !== 'Payé') return -1;
          if (b.statut === 'Payé' && a.statut !== 'Payé') return 1;
          return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        });
        initialChoice[group.key] = sorted[0].id;
      }
      setKeepChoice(initialChoice);
      if (groups.length === 0) {
        setDuplicateMsg('Aucun doublon trouvé. Tous les crédits ont un couple contrat + échéance unique.');
      }
    } catch (error) {
      console.error('Erreur lors de la récupération des doublons:', error);
      setDuplicateMsg('Erreur lors de la récupération des doublons.');
    } finally {
      setLoadingDuplicates(false);
    }
  };

  const handleDeleteDuplicate = async (id: number, assure: string) => {
    if (!confirm(`Supprimer ce doublon de "${assure}" ? Cette action est irréversible.`)) return;
    setDeletingDuplicates(true);
    try {
      const result = await deleteDuplicateCredits([id]);
      if (result.success) {
        const groups = await getDuplicateCredits(viewMode === 'mois' ? filters.mois : undefined);
        setDuplicateGroups(groups);
        await loadCredits();
        if (groups.length === 0) {
          setDuplicateMsg('Aucun doublon restant. Tous les crédits ont un couple contrat + échéance unique.');
        }
      } else {
        alert(result.error || 'Erreur lors de la suppression.');
      }
    } catch (error) {
      console.error('Erreur suppression doublon:', error);
    } finally {
      setDeletingDuplicates(false);
    }
  };

  const handleDeleteAllDuplicates = async () => {
    const idsToDelete: number[] = [];
    for (const group of duplicateGroups) {
      const keepId = keepChoice[group.key];
      group.credits.forEach(c => { if (c.id !== keepId) idsToDelete.push(c.id); });
    }
    if (idsToDelete.length === 0) {
      setDuplicateMsg('Aucun doublon à supprimer.');
      return;
    }
    if (!confirm(`Supprimer ${idsToDelete.length} doublon(s) ? Pour chaque groupe, le crédit sélectionné sera conservé. Cette action est irréversible.`)) return;
    setDeletingDuplicates(true);
    try {
      const result = await deleteDuplicateCredits(idsToDelete);
      if (result.success) {
        const groups = await getDuplicateCredits(viewMode === 'mois' ? filters.mois : undefined);
        setDuplicateGroups(groups);
        await loadCredits();
        setDuplicateMsg(`${result.deleted} doublon(s) supprimé(s) avec succès.`);
        if (groups.length === 0) {
          setDuplicateMsg('Tous les doublons ont été supprimés. Tous les crédits ont maintenant un couple contrat + échéance unique.');
        }
      } else {
        alert(result.error || 'Erreur lors de la suppression.');
      }
    } catch (error) {
      console.error('Erreur suppression groupée:', error);
    } finally {
      setDeletingDuplicates(false);
    }
  };

  const handleCalendarDateChange = (date: string) => {
    setCalendarDate(date);
    if (date) {
      setActiveFilter('calendrier');
      setViewMode('tous');
      setTimeout(() => {
        document.getElementById('credits-table')?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    } else {
      setActiveFilter('none');
    }
  };

  const showDueIn7Days = () => {
    setActiveFilter('echeances');
    setViewMode('tous');
    setFilters(prev => ({ 
      ...prev, 
      statut: 'all',
      branche: 'all',
      createdBy: 'all',
      dateFrom: '',
      dateTo: ''
    }));
    setTimeout(() => {
      document.getElementById('credits-table')?.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  };

  const showOverdueCredits = () => {
    setActiveFilter('retard');
    setViewMode('tous');
    setFilters(prev => ({ 
      ...prev, 
      statut: 'all',
      branche: 'all',
      createdBy: 'all',
      dateFrom: '',
      dateTo: ''
    }));
    setTimeout(() => {
      document.getElementById('credits-table')?.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  };

  const openStatsModal = (type: 'payes' | 'nonPayes' | 'echeances' | 'retard') => {
    let title = '';
    let creditsToShow: any[] = [];

    switch (type) {
      case 'payes':
        title = 'Crédits Payés - Détails';
        creditsToShow = filteredCredits.filter(c =>
          c.statut === 'Payé' || c.statut === 'Payé en total'
        );
        break;
      case 'nonPayes':
        title = 'Crédits Non Payés - Détails';
        creditsToShow = filteredCredits.filter(c =>
          c.statut === 'Non payé'
        );
        break;
      case 'echeances':
        title = 'Échéances 7 Jours - Détails';
        creditsToShow = getCreditsDueIn7Days();
        break;
      case 'retard':
        title = 'Crédits en Retard - Détails';
        creditsToShow = getOverdueCredits();
        break;
    }

    setStatsModalData({
      title,
      credits: creditsToShow,
      type
    });
    setIsStatsModalOpen(true);
  };

  const clearFilters = () => {
    setActiveFilter('none');
    setCalendarDate('');
    setFilters({
      statut: 'all',
      branche: 'all',
      createdBy: 'all',
      dateFrom: '',
      dateTo: '',
      mois: new Date().toISOString().slice(0, 7),
      nomClient: ''
    });
  };

  const calculateDetailedStats = () => {
    const creditsForStats = viewMode === 'mois'
      ? getCreditsByMonth(filters.mois)
      : credits;

    const creditsDueIn7Days = getCreditsDueIn7Days();
    const overdueCredits = getOverdueCredits();

    const totalCredits = creditsForStats.length;
    const totalMontant = creditsForStats.reduce((sum, credit) => sum + (credit.montant_credit || 0), 0);

    const payes = creditsForStats.filter(c =>
      c.statut === 'Payé' || c.statut === 'Payé partiellement' || c.statut === 'Payé en total'
    );
    const nonPayes = creditsForStats.filter(c => c.statut === 'Non payé');
    const enRetard = creditsForStats.filter(c => c.statut === 'En retard');

    const montantPaye = creditsForStats.reduce((sum, credit) => sum + (credit.paiement || 0), 0);
    const montantNonPaye = creditsForStats
      .filter(c => c.statut !== 'Payé en total')
      .reduce((sum, credit) => sum + (credit.solde || 0), 0);

    const montantEnRetard = enRetard.reduce((sum, credit) => sum + (credit.solde || 0), 0);

    const tauxRecouvrement = totalMontant > 0 ? (montantPaye / totalMontant) * 100 : 0;

    return {
      totalCredits,
      totalMontant,
      payes: payes.length,
      nonPayes: nonPayes.length,
      enRetard: enRetard.length,
      montantPaye,
      montantNonPaye,
      montantEnRetard,
      tauxRecouvrement,
      creditsDueIn7Days: creditsDueIn7Days.length,
      montantDueIn7Days: creditsDueIn7Days.reduce((sum, credit) => sum + (credit.montant_credit || 0), 0),
      overdueCredits: overdueCredits.length,
      montantOverdue: overdueCredits.reduce((sum, credit) => sum + (credit.montant_credit || 0), 0)
    };
  };

  const handleViewModeChange = (mode: 'mois' | 'tous') => {
    setViewMode(mode);
    setActiveFilter('none');
    setCalendarDate('');
    if (mode === 'tous') {
      setFilters(prev => ({
        ...prev,
        mois: new Date().toISOString().slice(0, 7)
      }));
    }
  };

  const stats = calculateDetailedStats();

  const paidInRange = (paidRangeFrom || paidRangeTo)
    ? credits.filter(c => {
        const isPaid = c.statut === 'Payé' || c.statut === 'Payé en total' || c.statut === 'Payé partiellement';
        if (!isPaid || !c.date_paiement_effectif) return false;
        const d = new Date(c.date_paiement_effectif);
        d.setHours(0, 0, 0, 0);
        if (paidRangeFrom) { const f = new Date(paidRangeFrom); f.setHours(0, 0, 0, 0); if (d < f) return false; }
        if (paidRangeTo)   { const t = new Date(paidRangeTo);   t.setHours(23, 59, 59, 999); if (d > t) return false; }
        return true;
      })
    : [];

  const uniqueUsers = [...new Set(credits.map(c => c.cree_par).filter(Boolean))];
  const uniqueMonths = [...new Set(credits
    .map(c => c.date_credit ? c.date_credit.slice(0, 7) : null)
    .filter(Boolean)
  )].sort().reverse();

  // Obtenir le nom du mois en français
  const getMonthName = (monthString: string) => {
    const [year, month] = monthString.split('-').map(Number);
    const date = new Date(year, month - 1);
    return date.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  };

  const toggleSelectCredit = (id: number) => {
    setSelectedCreditIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    const unpaidIds = filteredCredits
      .filter(c => c.statut !== 'Payé' && c.statut !== 'Payé en total')
      .map(c => c.id);
    const allSelected = unpaidIds.every(id => selectedCreditIds.has(id));
    if (allSelected) {
      setSelectedCreditIds(prev => {
        const next = new Set(prev);
        unpaidIds.forEach(id => next.delete(id));
        return next;
      });
    } else {
      setSelectedCreditIds(prev => {
        const next = new Set(prev);
        unpaidIds.forEach(id => next.add(id));
        return next;
      });
    }
  };

  // Toujours la sélection complète, même si un filtre masque certaines lignes
  const selectedImpayes = credits.filter(
    c => selectedCreditIds.has(c.id) && c.statut !== 'Payé' && c.statut !== 'Payé en total'
  );

  const fieldClass = 'rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 transition-shadow focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/25';
  const labelClass = 'flex flex-col gap-1 text-xs font-medium text-slate-600';
  const thClass = 'sticky top-0 z-10 border-b border-slate-200 bg-slate-50 px-2 py-3 text-xs font-semibold text-slate-600';

  if (isLoading) {
    return (
      <div className="w-full space-y-4" role="status">
        <span className="sr-only">Chargement des crédits...</span>
        <div className="h-44 animate-pulse rounded-2xl bg-slate-200" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-slate-200/70" style={{ animationDelay: `${i * 90}ms` }} />
          ))}
        </div>
        <div className="space-y-2 rounded-2xl bg-white p-4">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="h-9 animate-pulse rounded-lg bg-slate-100" style={{ animationDelay: `${i * 70}ms` }} />
          ))}
        </div>
      </div>
    );
  }

  const statCards = [
    {
      label: viewMode === 'mois' ? 'Crédits du mois' : 'Total crédits',
      montant: stats.totalMontant,
      nombre: stats.totalCredits,
      icon: CreditCard,
      tone: 'bg-slate-100 text-slate-700',
      active: false,
      onClick: undefined
    },
    {
      label: 'Montant payé',
      montant: stats.montantPaye,
      nombre: stats.payes,
      icon: CheckCircle,
      tone: 'bg-emerald-50 text-emerald-700',
      active: false,
      onClick: () => openStatsModal('payes')
    },
    {
      label: 'Montant non payé',
      montant: stats.montantNonPaye,
      nombre: stats.nonPayes,
      icon: Clock,
      tone: 'bg-orange-50 text-orange-700',
      active: false,
      onClick: () => openStatsModal('nonPayes')
    },
    {
      label: 'Échéances 7 jours',
      montant: stats.montantDueIn7Days,
      nombre: stats.creditsDueIn7Days,
      icon: AlertTriangle,
      tone: 'bg-amber-50 text-amber-700',
      active: activeFilter === 'echeances',
      onClick: () => { showDueIn7Days(); openStatsModal('echeances'); }
    },
    {
      label: 'Crédits en retard',
      montant: stats.montantOverdue,
      nombre: stats.overdueCredits,
      icon: XCircle,
      tone: 'bg-red-50 text-red-700',
      active: activeFilter === 'retard',
      onClick: () => { showOverdueCredits(); openStatsModal('retard'); }
    }
  ];

  const toolButton = 'flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 transition-all hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <div className="w-full">
      <div className="space-y-5">
        {/* Bandeau : titre, vue et taux de recouvrement */}
        <div className="cr-rise overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-950 to-emerald-800 p-5 text-white shadow-lg lg:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight lg:text-3xl">
                {activeFilter === 'echeances'
                  ? 'Échéances dans 7 jours'
                  : activeFilter === 'retard'
                  ? 'Crédits en retard'
                  : activeFilter === 'calendrier' && calendarDate
                  ? `Échéances du ${new Date(calendarDate + 'T00:00:00').toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })}`
                  : viewMode === 'mois'
                  ? `Crédits de ${getMonthName(filters.mois)}`
                  : 'Tous les crédits'}
              </h2>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-emerald-100/80">
                <span>{filteredCredits.length} crédit{filteredCredits.length > 1 ? 's' : ''} affiché{filteredCredits.length > 1 ? 's' : ''}</span>
                <span className="flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5" />
                  {currentUser || 'Non connecté'}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeFilter !== 'none' && (
                <button
                  onClick={clearFilters}
                  className="cr-fade flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-emerald-50 transition-colors hover:bg-white/10"
                >
                  <X className="h-4 w-4" />
                  Effacer le filtre
                </button>
              )}
              <div className="flex rounded-xl bg-black/25 p-1">
                {([['mois', 'Vue mensuelle'], ['tous', 'Tous les crédits']] as const).map(([mode, label]) => (
                  <button
                    key={mode}
                    onClick={() => handleViewModeChange(mode)}
                    aria-pressed={viewMode === mode && activeFilter === 'none'}
                    className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition-all duration-300 ${
                      viewMode === mode && activeFilter === 'none'
                        ? 'bg-white text-emerald-900 shadow'
                        : 'text-emerald-50 hover:bg-white/10'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div>
              <p className="text-sm text-emerald-100/80">
                {viewMode === 'mois' ? 'Taux de recouvrement du mois' : 'Taux de recouvrement global'}
              </p>
              <p className="text-4xl font-bold">
                <AnimatedNumber value={stats.tauxRecouvrement} decimals={1} /> %
              </p>
            </div>
            <p className="text-sm tabular-nums text-emerald-100/80">
              {formatDT(stats.montantPaye)} DT encaissés sur {formatDT(stats.totalMontant)} DT
            </p>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-black/30">
            <div
              className="cr-grow h-full rounded-full bg-emerald-300 transition-[width] duration-700"
              style={{ width: `${Math.min(stats.tauxRecouvrement, 100)}%` }}
            />
          </div>
        </div>

        {/* Indicateurs */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
          {statCards.map((card, i) => {
            const Icon = card.icon;
            const content = (
              <>
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm text-slate-600">{card.label}</span>
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${card.tone}`}>
                    <Icon className="h-4 w-4" />
                  </span>
                </span>
                <span className="mt-2 block text-lg font-bold text-slate-900 xl:text-xl">
                  <AnimatedNumber value={card.montant} decimals={3} />
                  <span className="ml-1 text-xs font-medium text-slate-500">DT</span>
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  {card.nombre} crédit{card.nombre > 1 ? 's' : ''}
                </span>
              </>
            );
            return (
              <div key={card.label} className="cr-rise" style={{ animationDelay: `${80 + i * 60}ms` }}>
                {card.onClick ? (
                  <button
                    type="button"
                    onClick={card.onClick}
                    className={`cr-lift h-full w-full rounded-2xl border bg-white p-4 text-left ${
                      card.active ? 'border-emerald-700 ring-1 ring-emerald-700' : 'border-slate-200'
                    }`}
                  >
                    {content}
                  </button>
                ) : (
                  <div className="h-full rounded-2xl border border-slate-200 bg-white p-4">{content}</div>
                )}
              </div>
            );
          })}
        </div>

        {/* Barre d'actions */}
        <div className="cr-rise flex flex-wrap items-center gap-2" style={{ animationDelay: '320ms' }}>
          <button onClick={() => setIsEvolutionModalOpen(true)} className={toolButton} title="Analyse des 15 derniers jours">
            <BarChart3 className="h-4 w-4 text-emerald-700" />
            Évolution P/C
          </button>
          <button
            onClick={() => setShowReportingRecouvrementModal(true)}
            title="Consulter le reporting de recouvrement des crédits"
            className={toolButton}
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
            Reporting recouvrement
          </button>
          <button
            onClick={() => handleSync(false)}
            disabled={syncing}
            title="Synchroniser les crédits manquants depuis le rapport"
            className={toolButton}
          >
            <RefreshCw className={`h-4 w-4 text-emerald-700 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Synchronisation...' : 'Synchroniser'}
          </button>
          {isHamza && (
            <button
              onClick={handleShowDuplicates}
              disabled={loadingDuplicates}
              title="Afficher les crédits doublons (même contrat + même echeanceV)"
              className={toolButton}
            >
              <Copy className="h-4 w-4 text-emerald-700" />
              {loadingDuplicates ? 'Recherche...' : 'Doublons'}
            </button>
          )}
          {syncMsg && (
            <span role="status" className="cr-fade rounded-lg bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-800">
              {syncMsg}
            </span>
          )}
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            <button onClick={exportToExcelSimple} disabled={filteredCredits.length === 0 || isExporting} className={toolButton}>
              <Download className="h-4 w-4 text-slate-500" />
              Export simple (test)
            </button>
            <button
              onClick={exportToExcel}
              disabled={filteredCredits.length === 0 || isExporting}
              className="flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-emerald-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {isExporting ? 'Export...' : 'Export Excel complet'}
            </button>
          </div>
        </div>

        {/* Bannière d'information pour les permissions */}
        {!isHamza && (
          <p className="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
            <Clock className="h-4 w-4 shrink-0" />
            <span><strong>Mode consultation :</strong> seul Hamza peut modifier ou supprimer des crédits.</span>
          </p>
        )}

        {/* Section: Crédits Payés par Période */}
        <div className="cr-rise rounded-2xl border border-slate-200 bg-white p-4" style={{ animationDelay: '350ms' }}>
          <div className="flex items-center gap-2 mb-4">
            <CheckCircle className="h-4 w-4 text-emerald-700" />
            <h3 className="font-semibold text-slate-800">Crédits payés par période</h3>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-slate-600 whitespace-nowrap">Du</span>
            <input
              type="date"
              value={paidRangeFrom}
              onChange={e => { setPaidRangeFrom(e.target.value); setShowPaidDetails(false); }}
              className={fieldClass}
            />
            <span className="text-sm text-slate-600 whitespace-nowrap">au</span>
            <input
              type="date"
              value={paidRangeTo}
              onChange={e => { setPaidRangeTo(e.target.value); setShowPaidDetails(false); }}
              className={fieldClass}
            />
            {(paidRangeFrom || paidRangeTo) && (
              <button
                onClick={() => { setPaidRangeFrom(''); setPaidRangeTo(''); setShowPaidDetails(false); }}
                className="text-xs text-red-500 hover:text-red-700 font-medium underline"
              >
                Effacer
              </button>
            )}
          </div>

          {(paidRangeFrom || paidRangeTo) && (
            <>
              <div className="cr-fade mt-4 grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
                <div className="bg-white rounded-xl p-3 shadow-sm border border-green-100 text-center">
                  <p className="text-3xl font-bold text-green-700">{paidInRange.length}</p>
                  <p className="text-xs text-gray-500 font-medium mt-1">Crédits payés</p>
                </div>
                <div className="bg-white rounded-xl p-3 shadow-sm border border-green-100 text-center">
                  <p className="text-xl font-bold text-green-700 tabular-nums">
                    {paidInRange.reduce((a, c) => a + (c.paiement || 0), 0).toLocaleString('fr-FR')} DT
                  </p>
                  <p className="text-xs text-gray-500 font-medium mt-1">Montant encaissé</p>
                </div>
                <div className="bg-white rounded-xl p-3 shadow-sm border border-blue-100 text-center">
                  <p className="text-xl font-bold text-blue-700 tabular-nums">
                    {paidInRange.reduce((a, c) => a + (c.montant_credit || 0), 0).toLocaleString('fr-FR')} DT
                  </p>
                  <p className="text-xs text-gray-500 font-medium mt-1">Total crédits</p>
                </div>
              </div>

              {paidInRange.length === 0 ? (
                <p className="text-sm text-gray-500 italic">Aucun crédit payé dans cette période.</p>
              ) : (
                <>
                  <button
                    onClick={() => setShowPaidDetails(v => !v)}
                    className="flex items-center gap-1.5 text-sm font-semibold text-green-700 hover:text-green-900 transition-colors mb-3"
                  >
                    {showPaidDetails ? '▲ Masquer' : '▼ Voir'} les détails ({paidInRange.length} crédit{paidInRange.length > 1 ? 's' : ''})
                  </button>

                  {showPaidDetails && (
                    <div className="overflow-x-auto rounded-lg border border-green-200">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-green-100 border-b border-green-200">
                            <th className="px-3 py-2 text-left font-semibold text-green-800">N° Contrat</th>
                            <th className="px-3 py-2 text-left font-semibold text-green-800">Assuré</th>
                            <th className="px-3 py-2 text-left font-semibold text-green-800">Branche</th>
                            <th className="px-3 py-2 text-right font-semibold text-green-800">Crédit (DT)</th>
                            <th className="px-3 py-2 text-right font-semibold text-green-800">Payé (DT)</th>
                            <th className="px-3 py-2 text-right font-semibold text-green-800">Solde (DT)</th>
                            <th className="px-3 py-2 text-left font-semibold text-green-800">Date Paiement</th>
                            <th className="px-3 py-2 text-left font-semibold text-green-800">Statut</th>
                            <th className="px-3 py-2 text-left font-semibold text-green-800">Créé par</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-green-50 bg-white">
                          {paidInRange.map(c => (
                            <tr key={c.id} className="hover:bg-green-50 transition-colors">
                              <td className="px-3 py-2 font-medium text-gray-900">{c.numero_contrat}</td>
                              <td className="px-3 py-2 text-gray-700">{c.assure}</td>
                              <td className="px-3 py-2">
                                <span className="px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-700">{c.branche}</span>
                              </td>
                              <td className="px-3 py-2 text-right font-semibold text-blue-700 tabular-nums">
                                {(c.montant_credit || 0).toLocaleString('fr-FR')}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold text-green-700 tabular-nums">
                                {(c.paiement || 0).toLocaleString('fr-FR')}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-gray-500">
                                {(c.solde || 0).toLocaleString('fr-FR')}
                              </td>
                              <td className="px-3 py-2 text-gray-700 whitespace-nowrap">
                                {c.date_paiement_effectif
                                  ? new Date(c.date_paiement_effectif).toLocaleDateString('fr-FR')
                                  : '-'}
                              </td>
                              <td className="px-3 py-2">
                                <span className={`px-1.5 py-0.5 rounded-full font-semibold ${getStatusColor(c.statut)}`}>
                                  {c.statut}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-gray-600">{c.cree_par}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="bg-green-50 border-t border-green-200 font-semibold text-green-900">
                            <td colSpan={3} className="px-3 py-2">Total</td>
                            <td className="px-3 py-2 text-right tabular-nums text-blue-800">
                              {paidInRange.reduce((a, c) => a + (c.montant_credit || 0), 0).toLocaleString('fr-FR')}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-green-800">
                              {paidInRange.reduce((a, c) => a + (c.paiement || 0), 0).toLocaleString('fr-FR')}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-gray-600">
                              {paidInRange.reduce((a, c) => a + (c.solde || 0), 0).toLocaleString('fr-FR')}
                            </td>
                            <td colSpan={3} />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {/* Filtres */}
        <div className="cr-rise rounded-2xl border border-slate-200 bg-white p-4" style={{ animationDelay: '380ms' }}>
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="flex items-center gap-2 font-semibold text-slate-800">
              <Filter className="h-4 w-4 text-emerald-700" />
              Filtres
            </h3>
            <label className="ml-auto flex flex-wrap items-center gap-2 text-sm text-slate-600">
              <Calendar className="h-4 w-4 text-slate-400" />
              Date prévue de paiement
              <input
                type="date"
                value={calendarDate}
                onChange={(e) => handleCalendarDateChange(e.target.value)}
                className={fieldClass}
              />
            </label>
            {calendarDate && (
              <button
                onClick={() => handleCalendarDateChange('')}
                className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100"
              >
                <X className="h-3.5 w-3.5" />
                Effacer
              </button>
            )}
          </div>

          {/* Masqués quand un filtre spécial est actif */}
          {activeFilter === 'none' && (
            <div className="cr-fade mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className={labelClass}>
                Client ou n° contrat
                <span className="relative block">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    name="nomClient"
                    value={filters.nomClient}
                    onChange={handleFilterChange}
                    placeholder="Rechercher..."
                    className={`${fieldClass} w-full pl-9`}
                  />
                </span>
                {searchInfo.approche && (
                  <span role="status" className="cr-fade mt-1 block text-xs font-medium text-amber-700">
                    Aucun résultat exact : voici les plus proches, à vérifier.
                  </span>
                )}
              </label>
              {viewMode === 'mois' && (
                <label className={labelClass}>
                  Mois
                  <input type="month" name="mois" value={filters.mois} onChange={handleFilterChange} className={fieldClass} />
                </label>
              )}
              <label className={labelClass}>
                Statut
                <select name="statut" value={filters.statut} onChange={handleFilterChange} className={fieldClass}>
                  <option value="all">Tous les statuts</option>
                  <option value="Non payé">Non payé</option>
                  <option value="Payé">Payé</option>
                  <option value="Payé partiellement">Payé partiellement</option>
                  <option value="Payé en total">Payé en total</option>
                  <option value="En retard">En retard</option>
                </select>
              </label>
              <label className={labelClass}>
                Branche
                <select name="branche" value={filters.branche} onChange={handleFilterChange} className={fieldClass}>
                  <option value="all">Toutes les branches</option>
                  <option value="Auto">Auto</option>
                  <option value="Vie">Vie</option>
                  <option value="Santé">Santé</option>
                  <option value="IRDS">IRDS</option>
                </select>
              </label>
              <label className={labelClass}>
                Créé par
                <select name="createdBy" value={filters.createdBy} onChange={handleFilterChange} className={fieldClass}>
                  <option value="all">Tous les utilisateurs</option>
                  {uniqueUsers.map(user => (
                    <option key={user} value={user}>{user}</option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                Crédit créé du
                <input type="date" name="dateFrom" value={filters.dateFrom} onChange={handleFilterChange} className={fieldClass} />
              </label>
              <label className={labelClass}>
                au
                <input type="date" name="dateTo" value={filters.dateTo} onChange={handleFilterChange} className={fieldClass} />
              </label>
            </div>
          )}
        </div>

        {/* Actions sur la sélection */}
        {selectedImpayes.length > 0 && (
          <div className="cr-pop sticky top-2 z-30 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-slate-900 px-4 py-3 text-white shadow-xl">
            <p className="text-sm">
              <strong className="tabular-nums">{selectedImpayes.length}</strong> impayé{selectedImpayes.length > 1 ? 's' : ''} sélectionné{selectedImpayes.length > 1 ? 's' : ''}
              <span className="ml-3 font-semibold tabular-nums text-red-300">
                {formatDT(selectedImpayes.reduce((s, c) => s + (c.solde || 0), 0))} DT
              </span>
            </p>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <button
                onClick={() => setSelectedCreditIds(new Set())}
                className="rounded-xl px-3 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-white/10"
              >
                Désélectionner
              </button>
              {isHamza && (
                <button
                  onClick={handleBulkDeleteCredits}
                  className="flex items-center gap-2 rounded-xl border border-red-400/50 px-3.5 py-2 text-sm font-semibold text-red-200 transition-colors hover:bg-red-500/20"
                >
                  <Trash2 className="h-4 w-4" />
                  Supprimer ({selectedCreditIds.size})
                </button>
              )}
              <button
                onClick={() => setImpayesCredits(selectedImpayes)}
                className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-emerald-500 active:scale-[0.98]"
              >
                <FileText className="h-4 w-4" />
                État impayés PDF ({selectedImpayes.length})
              </button>
            </div>
          </div>
        )}

        {/* Liste des crédits */}
        <div id="credits-table" className="cr-rise max-h-[75vh] w-full scroll-mt-20 overflow-auto rounded-2xl border border-slate-200 bg-white" style={{ animationDelay: '440ms' }}>
          <table className="text-sm" style={{ tableLayout: 'fixed', minWidth: isHamza ? '1474px' : '1380px', width: '100%' }}>
            <colgroup>
              <col style={{ width: '44px' }} />
              <col style={{ width: '125px' }} />
              <col style={{ width: '180px' }} />
              <col style={{ width: '75px' }} />
              <col style={{ width: '90px' }} />
              <col style={{ width: '90px' }} />
              <col style={{ width: '90px' }} />
              <col style={{ width: '115px' }} />
              <col style={{ width: '90px' }} />
              <col style={{ width: '155px' }} />
              <col style={{ width: '145px' }} />
              <col style={{ width: '95px' }} />
              <col style={{ width: '85px' }} />
              {isHamza && <col style={{ width: '95px' }} />}
            </colgroup>
            <thead>
              <tr>
                <th className={`${thClass} text-center`}>
                  <input
                    type="checkbox"
                    title="Tout sélectionner (impayés)"
                    aria-label="Tout sélectionner (impayés)"
                    onChange={toggleSelectAll}
                    checked={
                      filteredCredits.filter(c => c.statut !== 'Payé' && c.statut !== 'Payé en total').length > 0 &&
                      filteredCredits.filter(c => c.statut !== 'Payé' && c.statut !== 'Payé en total').every(c => selectedCreditIds.has(c.id))
                    }
                    className="h-4 w-4 cursor-pointer accent-emerald-700"
                  />
                </th>
                <th className={`${thClass} text-left`}>N° contrat</th>
                <th className={`${thClass} text-left`}>Assuré</th>
                <th className={`${thClass} text-left`}>Branche</th>
                <th className={`${thClass} text-right`}>Prime</th>
                <th className={`${thClass} text-right`}>Crédit</th>
                <th className={`${thClass} text-right`}>Payé</th>
                <th className={`${thClass} text-right`}>Solde</th>
                <th className={`${thClass} text-left`}>Créé le</th>
                <th className={`${thClass} text-left`}>Paiement prévu</th>
                <th className={`${thClass} text-left`}>Statut</th>
                <th className={`${thClass} text-left`}>Payé le</th>
                <th className={`${thClass} text-left`}>Créé par</th>
                {isHamza && <th className={`${thClass} right-0 z-20 text-left`}>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {filteredCredits.map((credit, index) => {
                const isPaid = credit.statut === 'Payé' || credit.statut === 'Payé en total';
                const isSelected = selectedCreditIds.has(credit.id);
                const todayMidnight = (() => { const d = new Date(); d.setHours(0,0,0,0); return d; })();
                const isOverdue = !isPaid && !!credit.date_paiement_prevue && (() => {
                  const due = new Date(credit.date_paiement_prevue);
                  due.setHours(0, 0, 0, 0);
                  return due < todayMidnight;
                })();
                const isDueSoon = !isPaid && !isOverdue && !!credit.date_paiement_prevue && (() => {
                  const due = new Date(credit.date_paiement_prevue);
                  due.setHours(0, 0, 0, 0);
                  const in5 = new Date(todayMidnight);
                  in5.setDate(todayMidnight.getDate() + 5);
                  return due >= todayMidnight && due <= in5;
                })();
                // Détails affichés au survol du n° de contrat ou de l'assuré uniquement
                const detailsOnHover = {
                  onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
                    setHoveredCredit(credit);
                    const rect = e.currentTarget.getBoundingClientRect();
                    // Au-dessus de la ligne si la place le permet, sinon du côté le plus dégagé
                    const below = rect.top < 440 && window.innerHeight - rect.bottom > rect.top;
                    const x = Math.min(Math.max(rect.left + rect.width / 2, 208), window.innerWidth - 208);
                    setTooltipPosition({ x, y: below ? rect.bottom + 10 : rect.top - 10, below });
                  },
                  onMouseLeave: () => setHoveredCredit(null)
                };
                return (
                <tr
                  key={credit.id}
                  className={`group border-b border-slate-100 transition-colors duration-200 ${index < 20 ? 'cr-rise' : ''} ${
                    isSelected ? 'bg-emerald-50 hover:bg-emerald-100' : 'hover:bg-slate-50'
                  } ${!isPaid ? 'cursor-pointer' : 'cursor-default'}`}
                  style={index < 20 ? { animationDelay: `${index * 25}ms` } : undefined}
                  onClick={() => { if (!isPaid) setSelectedCreditForPayment(credit); }}
                >
                  <td className="px-2 py-3 text-center" onClick={e => e.stopPropagation()}>
                    {!isPaid && (
                      <input
                        type="checkbox"
                        aria-label={`Sélectionner le crédit ${credit.numero_contrat}`}
                        checked={isSelected}
                        onChange={() => toggleSelectCredit(credit.id)}
                        className="h-4 w-4 cursor-pointer accent-emerald-700"
                      />
                    )}
                  </td>
                  <td className="truncate px-2 py-3 font-medium tabular-nums text-slate-900" {...detailsOnHover}>
                    {credit.numero_contrat}
                  </td>
                  <td className="truncate px-2 py-3 font-medium text-slate-800" {...detailsOnHover}>
                    {credit.assure}
                  </td>
                  <td className="truncate px-2 py-3 text-slate-600">{credit.branche}</td>
                  <td className="overflow-hidden whitespace-nowrap px-2 py-3 text-right tabular-nums text-slate-600">
                    {(credit.prime || 0).toLocaleString('fr-FR')}
                  </td>
                  <td className="overflow-hidden whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums text-slate-900">
                    {(credit.montant_credit || 0).toLocaleString('fr-FR')}
                  </td>
                  <td className={`overflow-hidden whitespace-nowrap px-2 py-3 text-right tabular-nums ${credit.paiement > 0 ? 'font-medium text-emerald-700' : 'text-slate-400'}`}>
                    {(credit.paiement || 0).toLocaleString('fr-FR')}
                  </td>
                  <td className="overflow-hidden whitespace-nowrap px-2 py-3 text-right tabular-nums">
                    {credit.solde ? (
                      <div className="flex items-center justify-end gap-1.5">
                        <span className={`font-bold ${credit.solde > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                          {credit.solde.toLocaleString('fr-FR')}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setSelectedCreditForSMS(credit); }}
                          className="shrink-0 rounded-md p-1 text-slate-400 transition-colors hover:bg-sky-100 hover:text-sky-700"
                          title="Envoyer un SMS de rappel"
                          aria-label="Envoyer un SMS de rappel"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-slate-400">0</span>
                    )}
                  </td>
                  <td className="overflow-hidden whitespace-nowrap px-2 py-3 text-xs text-slate-600">
                    {credit.date_credit ? new Date(credit.date_credit).toLocaleDateString('fr-FR') : '-'}
                  </td>
                  <td className="overflow-hidden px-2 py-3 text-xs">
                    {credit.date_paiement_prevue ? (
                      <div className={`flex items-center gap-2 whitespace-nowrap ${
                        isOverdue ? 'font-semibold text-red-700' :
                        isDueSoon ? 'font-semibold text-amber-700' :
                        'text-slate-600'
                      }`}>
                        {new Date(credit.date_paiement_prevue).toLocaleDateString('fr-FR')}
                        {(isOverdue || isDueSoon) && (
                          <span className="flex items-center gap-1.5">
                            <span className="cr-dot" />
                            {isOverdue ? 'Retard' : 'Proche'}
                          </span>
                        )}
                      </div>
                    ) : <span className="text-slate-400">-</span>}
                  </td>
                  <td className="overflow-hidden px-2 py-3">
                    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full py-0.5 pl-1 pr-2 text-xs font-medium ${getStatusColor(credit.statut)}`}>
                      {getStatusIcon(credit.statut)}
                      {credit.statut}
                    </span>
                  </td>
                  <td className="overflow-hidden whitespace-nowrap px-2 py-3 text-xs text-slate-600">
                    {credit.date_paiement_effectif ? new Date(credit.date_paiement_effectif).toLocaleDateString('fr-FR') : '-'}
                  </td>
                  <td className="truncate px-2 py-3 text-xs text-slate-600" title={credit.cree_par}>
                    {credit.cree_par}
                  </td>
                  {isHamza && (
                    <td
                      className={`sticky right-0 border-l border-slate-100 px-2 py-3 transition-colors duration-200 ${
                        isSelected ? 'bg-emerald-50 group-hover:bg-emerald-100' : 'bg-white group-hover:bg-slate-50'
                      }`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-0.5">
                        {!isPaid && (
                          <button
                            onClick={() => setCreditToMarkPaid(credit)}
                            className="rounded-md p-1 text-emerald-600 transition-colors hover:bg-emerald-100 hover:text-emerald-800"
                            title="Marquer comme payé"
                            aria-label="Marquer comme payé"
                          >
                            <CheckCircle className="h-4 w-4" />
                          </button>
                        )}
                        {credit.statut === 'Non payé' && (
                          <button
                            onClick={() => handleStatusUpdate(credit.id, 'En retard')}
                            className="rounded-md p-1 text-orange-500 transition-colors hover:bg-orange-100 hover:text-orange-700"
                            title="Marquer en retard"
                            aria-label="Marquer en retard"
                          >
                            <XCircle className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDeleteCredit(credit.id, credit.assure); }}
                          className="rounded-md p-1 text-red-500 transition-colors hover:bg-red-100 hover:text-red-700"
                          title="Supprimer ce crédit"
                          aria-label="Supprimer ce crédit"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
                );
              })}
            </tbody>
          </table>

          {filteredCredits.length === 0 && (
            <div className="cr-fade flex flex-col items-center px-4 py-14 text-center text-slate-500">
              <Search className="mb-3 h-8 w-8 text-slate-300" />
              {activeFilter === 'echeances'
                ? 'Aucun crédit avec échéance dans les 7 prochains jours'
                : activeFilter === 'retard'
                ? 'Aucun crédit en retard'
                : activeFilter === 'calendrier'
                ? 'Aucun crédit non payé à cette date'
                : 'Aucun crédit trouvé avec les filtres sélectionnés'}
              {searchInfo.horsMois > 0 && (
                <button type="button" onClick={() => handleViewModeChange('tous')} className="mt-2 text-sm font-semibold text-emerald-700 hover:underline">
                  Chercher dans tous les mois ({searchInfo.horsMois} crédit{searchInfo.horsMois > 1 ? 's' : ''})
                </button>
              )}
            </div>
          )}
        </div>

        {hoveredCredit && (
          <div
            className="cr-fade fixed z-50 w-96 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            style={{
              left: `${tooltipPosition.x}px`,
              top: `${tooltipPosition.y}px`,
              transform: tooltipPosition.below ? 'translateX(-50%)' : 'translate(-50%, -100%)',
              pointerEvents: 'none'
            }}
          >
            <div className="space-y-3">
              <div className="border-b border-gray-200 pb-2">
                <h3 className="text-lg font-bold text-slate-900">Détails du crédit</h3>
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-gray-500 font-medium">Numéro Contrat</p>
                  <p className="font-semibold text-gray-900">{hoveredCredit.numero_contrat}</p>
                </div>
                <div>
                  <p className="text-gray-500 font-medium">Branche</p>
                  <p className="font-semibold text-gray-900">{hoveredCredit.branche}</p>
                </div>

                <div className="col-span-2">
                  <p className="text-gray-500 font-medium">Assuré</p>
                  <p className="font-semibold text-gray-900">{hoveredCredit.assure}</p>
                </div>

                {hoveredCredit.telephone && (
                  <div className="col-span-2">
                    <p className="text-gray-500 font-medium">Téléphone</p>
                    <p className="font-semibold text-blue-600">{hoveredCredit.telephone}</p>
                  </div>
                )}

                <div>
                  <p className="text-gray-500 font-medium">Prime</p>
                  <p className="font-semibold text-blue-600">{(hoveredCredit.prime || 0).toLocaleString('fr-FR')} DT</p>
                </div>
                <div>
                  <p className="text-gray-500 font-medium">Montant Crédit</p>
                  <p className="font-semibold text-blue-600">{(hoveredCredit.montant_credit || 0).toLocaleString('fr-FR')} DT</p>
                </div>

                <div>
                  <p className="text-gray-500 font-medium">Paiement</p>
                  <p className="font-semibold text-green-600">{(hoveredCredit.paiement || 0).toLocaleString('fr-FR')} DT</p>
                </div>
                <div>
                  <p className="text-gray-500 font-medium">Solde</p>
                  <p className={`font-semibold ${(hoveredCredit.solde || 0) > 0 ? 'text-red-600' : 'text-green-600'}`}>
                    {(hoveredCredit.solde || 0).toLocaleString('fr-FR')} DT
                  </p>
                </div>

                <div>
                  <p className="text-gray-500 font-medium">Date Crédit</p>
                  <p className="font-semibold text-gray-900">
                    {hoveredCredit.date_credit ? new Date(hoveredCredit.date_credit).toLocaleDateString('fr-FR') : '-'}
                  </p>
                </div>
                <div>
                  <p className="text-gray-500 font-medium">Date Prévue</p>
                  <p className="font-semibold text-gray-900">
                    {hoveredCredit.date_paiement_prevue ? new Date(hoveredCredit.date_paiement_prevue).toLocaleDateString('fr-FR') : '-'}
                  </p>
                </div>

                <div>
                  <p className="text-gray-500 font-medium">Statut</p>
                  <span className={`inline-block px-2 py-1 text-xs font-semibold rounded-full ${getStatusColor(hoveredCredit.statut)}`}>
                    {hoveredCredit.statut}
                  </span>
                </div>
                <div>
                  <p className="text-gray-500 font-medium">Date Effectif</p>
                  <p className="font-semibold text-gray-900">
                    {hoveredCredit.date_paiement_effectif ? new Date(hoveredCredit.date_paiement_effectif).toLocaleDateString('fr-FR') : '-'}
                  </p>
                </div>

                <div className="col-span-2">
                  <p className="text-gray-500 font-medium">Créé par</p>
                  <p className="font-semibold text-gray-900">{hoveredCredit.cree_par}</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Credit Payment Modal */}
        <CreditPaymentModal
          isOpen={!!selectedCreditForPayment}
          credit={selectedCreditForPayment}
          isHamza={isHamza}
          onClose={() => setSelectedCreditForPayment(null)}
          onPaymentSuccess={loadCredits}
        />

        {isHamza && creditToMarkPaid && (
          <MarkPaidModal
            credit={creditToMarkPaid}
            onClose={() => setCreditToMarkPaid(null)}
            onSaved={loadCredits}
          />
        )}

        {/* SMS Modal */}
        <SMSModal
          isOpen={!!selectedCreditForSMS}
          onClose={() => setSelectedCreditForSMS(null)}
          credit={selectedCreditForSMS || {
            numero_contrat: '',
            assure: '',
            solde: 0,
            telephone: ''
          }}
        />

        {/* Stats Detail Modal */}
        {statsModalData && (
          <CreditDetailsModal
            isOpen={isStatsModalOpen}
            onClose={() => {
              setIsStatsModalOpen(false);
              setStatsModalData(null);
            }}
            title={statsModalData.title}
            credits={statsModalData.credits}
            type={statsModalData.type}
          />
        )}

        {/* Evolution P/C Modal */}
        <CreditEvolutionModal
          isOpen={isEvolutionModalOpen}
          onClose={() => setIsEvolutionModalOpen(false)}
        />

        {showReportingRecouvrementModal && (
          <ReportingRecouvrementModal onClose={() => setShowReportingRecouvrementModal(false)} />
        )}

        {impayesCredits && (
          <ImpayesPdfModal credits={impayesCredits} onClose={() => setImpayesCredits(null)} />
        )}

        {/* Doublons Modal - Hamza only */}
        {showDuplicatesModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[85vh] flex flex-col">
              <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-red-100 rounded-full flex items-center justify-center">
                    <svg className="w-5 h-5 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19.428 12.604a8.716 8.716 0 0 0-1.07-1.234 9.634 9.634 0 0 0-3.5-2.3l-.213-.08a8.76 8.76 0 0 0-6.488.433 8.76 8.76 0 0 0-3.5 2.3 8.716 8.716 0 0 0-1.07 1.234M19 19l-7-7m0 0l-7 7m7-7v12" />
                    </svg>
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-gray-900">Crédits Doublons</h2>
                    <p className="text-xs text-gray-500">
                      Règle: même numéro de contrat + même echeanceV (date_operation)
                      {viewMode === 'mois' && filters.mois
                        ? ` — Filtré: ${new Date(filters.mois + '-01T00:00:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}`
                        : ' — Toutes les périodes'}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => { setShowDuplicatesModal(false); setDuplicateMsg(null); }}
                  className="text-gray-400 hover:text-gray-600 transition-colors"
                >
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-6 py-4">
                {loadingDuplicates ? (
                  <div className="flex flex-col items-center justify-center py-16">
                    <svg className="w-8 h-8 text-gray-400 animate-spin" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                    <p className="mt-3 text-sm text-gray-500">Recherche des doublons...</p>
                  </div>
                ) : duplicateGroups.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16">
                    <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center">
                      <svg className="w-8 h-8 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    <p className="mt-4 text-sm text-gray-600 text-center max-w-sm">
                      {duplicateMsg || (viewMode === 'mois' && filters.mois
                        ? `Aucun doublon trouvé pour ${new Date(filters.mois + '-01T00:00:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}. Tous les crédits ont un couple contrat + echeanceV unique.`
                        : 'Aucun doublon trouvé. Tous les crédits ont un couple contrat + echeanceV unique.')}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="mb-4 flex items-center justify-between bg-amber-50 border border-amber-200 rounded-lg px-4 py-2.5">
                      <span className="text-sm text-amber-800">
                        <strong>{duplicateGroups.length}</strong> groupe(s) de doublons détecté(s)
                      </span>
                      <button
                        onClick={handleDeleteAllDuplicates}
                        disabled={deletingDuplicates}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 transition-colors disabled:opacity-60"
                      >
                        {deletingDuplicates ? (
                          <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                          </svg>
                        ) : null}
                        Supprimer tous les doublons
                      </button>
                    </div>
                    {duplicateMsg && (
                      <div className="mb-4 bg-green-50 border border-green-200 rounded-lg px-4 py-2.5 text-sm text-green-800">
                        {duplicateMsg}
                      </div>
                    )}
                    {duplicateGroups.map((group, gi) => (
                      <div key={group.key} className="mb-4 border border-gray-200 rounded-lg overflow-hidden">
                        <div className="bg-gray-50 px-4 py-2.5 border-b border-gray-200">
                          <span className="text-sm font-semibold text-gray-700">
                            Groupe {gi + 1}: Contrat <span className="text-blue-600">{group.numero_contrat}</span>
                            {group.echeance && (
                              <span className="text-gray-500"> — Échéance: <span className="text-gray-700">{group.echeance}</span></span>
                            )}
                            <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">
                              {group.credits.length} doublons
                            </span>
                          </span>
                        </div>
                        <div className="divide-y divide-gray-100">
                          {group.credits.map((credit) => {
                            const isKept = keepChoice[group.key] === credit.id;
                            return (
                              <div key={credit.id} className={`flex items-center justify-between px-4 py-3 ${isKept ? 'bg-green-50' : 'bg-white'}`}>
                                <div className="flex items-center gap-3">
                                  <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                      type="radio"
                                      name={`keep-${group.key}`}
                                      checked={isKept}
                                      onChange={() => setKeepChoice(prev => ({ ...prev, [group.key]: credit.id }))}
                                      className="w-4 h-4 text-green-600 border-gray-300 focus:ring-green-500"
                                    />
                                    {isKept ? (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700">Conserver</span>
                                    ) : (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-700">À supprimer</span>
                                    )}
                                  </label>
                                  <div className="text-sm">
                                    <div className="font-medium text-gray-900">{credit.assure || 'N/A'}</div>
                                    <div className="text-xs text-gray-500">
                                      {credit.branche || '—'} · Montant: {credit.montant_credit || 0} · Statut: {credit.statut || '—'}
                                    </div>
                                    <div className="text-xs text-gray-400">
                                      ID: {credit.id} · Créé le: {credit.created_at ? new Date(credit.created_at).toLocaleDateString('fr-FR') : '—'}
                                    </div>
                                  </div>
                                </div>
                                {!isKept && (
                                  <button
                                    onClick={() => handleDeleteDuplicate(credit.id, credit.assure || '')}
                                    disabled={deletingDuplicates}
                                    className="flex items-center gap-1 px-2.5 py-1.5 bg-red-50 text-red-600 border border-red-200 rounded-lg text-xs font-medium hover:bg-red-100 transition-colors disabled:opacity-60"
                                  >
                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M1 7h22M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3" />
                                    </svg>
                                    Supprimer
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CreditsList;