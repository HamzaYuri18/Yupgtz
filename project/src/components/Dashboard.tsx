import React, { useState, useEffect } from 'react';
import { LogOut, FileText, Upload, BarChart3, Clock, Search, Calendar, CalendarPlus, ClipboardCheck, CreditCard, Receipt, Building2, DollarSign, TrendingUp, Home, Briefcase, Award, Trash2, Shield, MessageSquare, Activity, Menu, Percent, Wallet, type LucideIcon } from 'lucide-react';
import { getSession, clearSession, isAdmin } from '../utils/auth';
import LogoutConfirmation from './LogoutConfirmation';
import { shouldShowLogoutConfirmation } from '../utils/auth';
import HomePage from './HomePage';
import ContractForm from './ContractForm';
import XLSXUploader from './XMLUploader';
import ReportGenerator from './ReportGenerator';
import CreditsList from './CreditsList';
import FinancialManagement from './FinancialManagement';
import TermeSearch from './TermeSearch';
import TransactionReport from './TransactionReport';
import ChequesManagement from './ChequesManagement';
import VersementBancaire from './VersementBancaire';
import Encaissement from './Encaissement';
import EtatCommissions from './EtatCommissions';
import StatisticsChart from './StatisticsChart';
import SalairesLoyer from './SalairesLoyer';
import AttestationSequences from './AttestationSequences';
import ReportingSuppression from './ReportingSuppression';
import GestionAcces from './GestionAcces';
import SMSingHistory from './SMSingHistory';
import Productivite from './Productivite';
import ProductiviteNotification from './ProductiviteNotification';
import MemoireReglementNotification from './MemoireReglementNotification';
import ProlongationExceptionnelle from './ProlongationExceptionnelle';
import VerificationEncaissements from './VerificationEncaissements';
import { getUserPermissions, UserPermissions, DEFAULT_PERMISSIONS } from '../utils/permissionsService';
import { syncMissingCredits } from '../utils/supabaseService';
import PageHeader from './PageHeader';
import '../app-theme.css';

type TabId =
  | 'home' | 'contract' | 'xml' | 'reports' | 'credits' | 'financial'
  | 'terme' | 'transactions' | 'cheques' | 'versement'
  | 'encaissement' | 'commissions' | 'statistics' | 'salaires'
  | 'attestations' | 'reporting' | 'gestion_acces' | 'smsing' | 'productivite'
  | 'prolongation' | 'verification_encaissements';

// Les rubriques absentes de cette liste affichent leur propre bandeau (avec actions ou indicateurs)
const PAGE_HEADERS: Partial<Record<TabId, { icon: LucideIcon; title: string; subtitle: string }>> = {
  home: { icon: Home, title: 'Tableau de bord des termes', subtitle: "Vue d'ensemble des paiements et échéances" },
  contract: { icon: FileText, title: 'Nouveau contrat', subtitle: 'Créer ou enregistrer une opération' },
  xml: { icon: Upload, title: 'Import de fichiers XLSX', subtitle: 'Charger les termes du mois et les fichiers IRDS' },
  verification_encaissements: { icon: ClipboardCheck, title: 'Vérification des encaissements', subtitle: "Comparer les encaissements PI avec les données de l'application" },
  statistics: { icon: TrendingUp, title: 'Statistiques par branche', subtitle: 'Répartition mensuelle de la production' },
  financial: { icon: Wallet, title: 'Gestion financière', subtitle: 'Dépenses, recettes, ristournes et sinistres' },
  terme: { icon: Search, title: 'Recherche terme', subtitle: 'Retrouver un terme ou exporter une période' },
  transactions: { icon: Calendar, title: 'Rapport de transactions', subtitle: 'Analyser les transactions par période, par assuré ou par contrat' },
  reporting: { icon: Trash2, title: 'Reporting des suppressions', subtitle: 'Historique des opérations supprimées' },
  encaissement: { icon: DollarSign, title: 'Encaissement', subtitle: 'Saisie des encaissements par numéro de contrat et échéance' },
  versement: { icon: Building2, title: 'Versement bancaire', subtitle: 'Sessions, charges et ordres de virement' },
  commissions: { icon: Percent, title: 'État des commissions', subtitle: 'Gestion des commissions par quinzaine' },
  salaires: { icon: Briefcase, title: 'Salaires et loyer', subtitle: 'Suivi des paiements par période' },
  attestations: { icon: Award, title: 'Séquences attestation', subtitle: 'Carnets, attestations imprimées et barrées' },
  gestion_acces: { icon: Shield, title: 'Gestion des accès', subtitle: 'Rubriques accessibles pour chaque utilisateur' }
};

interface DashboardProps {
  username: string;
  onLogout: () => void;
}

const Dashboard: React.FC<DashboardProps> = ({ username, onLogout }) => {
  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [sessionInfo, setSessionInfo] = useState<any>(null);
  const [showLogoutConfirmation, setShowLogoutConfirmation] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [permissions, setPermissions] = useState<UserPermissions>({ ...DEFAULT_PERMISSIONS });

  const isHamza = username.toLowerCase() === 'hamza';
  const isUserAdmin = isAdmin(username);

  useEffect(() => {
    const session = getSession();
    if (session) {
      setSessionInfo(session);
    }

    // Synchroniser les crédits manquants au montage du dashboard
    console.log('📋 Dashboard monté — lancement syncMissingCredits');
    try {
      syncMissingCredits().catch((e) => console.error('syncMissingCredits rejet:', e));
    } catch (e) {
      console.error('syncMissingCredits appel échoué:', e);
    }

    const handleBeforeUnload = () => {
      clearSession();
      onLogout();
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [onLogout]);

  useEffect(() => {
    if (!isHamza) {
      getUserPermissions(username).then(setPermissions);
    }
  }, [username, isHamza]);

  const handleLogout = () => {
    if (shouldShowLogoutConfirmation(username)) {
      setShowLogoutConfirmation(true);
    } else {
      clearSession();
      onLogout();
    }
  };

  const handleConfirmLogout = () => {
    setShowLogoutConfirmation(false);
    clearSession();
    onLogout();
  };

  const handleCancelLogout = () => {
    setShowLogoutConfirmation(false);
  };

  const formatDate = (timestamp: number) => {
    return new Date(timestamp).toLocaleString('fr-FR');
  };

  const canAccess = (tab: keyof UserPermissions): boolean => {
    if (isHamza) return true;
    return permissions[tab] ?? true;
  };

  const navGroups: { title: string; items: { tab: TabId; label: string; icon: LucideIcon; visible: boolean }[] }[] = [
    {
      title: 'Opérations',
      items: [
        { tab: 'home', label: 'Accueil', icon: Home, visible: true },
        { tab: 'contract', label: 'Nouveau contrat', icon: FileText, visible: canAccess('contract') },
        { tab: 'encaissement', label: 'Encaissement', icon: DollarSign, visible: canAccess('encaissement') },
        { tab: 'credits', label: 'Liste des crédits', icon: CreditCard, visible: canAccess('credits') },
        { tab: 'terme', label: 'Terme', icon: Search, visible: canAccess('terme') },
        { tab: 'prolongation', label: 'Prolongation', icon: CalendarPlus, visible: true }
      ]
    },
    {
      title: 'Suivi',
      items: [
        { tab: 'transactions', label: 'Rapport transactions', icon: Calendar, visible: canAccess('transactions') },
        { tab: 'reports', label: 'Rapports', icon: BarChart3, visible: canAccess('reports') },
        { tab: 'statistics', label: 'Statistiques', icon: TrendingUp, visible: canAccess('statistics') },
        { tab: 'productivite', label: 'Productivité', icon: Activity, visible: canAccess('productivite') },
        { tab: 'reporting', label: 'Suppressions', icon: Trash2, visible: canAccess('reporting') }
      ]
    },
    {
      title: 'Finances',
      items: [
        { tab: 'financial', label: 'Gestion financière', icon: Wallet, visible: canAccess('financial') },
        { tab: 'cheques', label: 'Chèques', icon: Receipt, visible: canAccess('cheques') },
        { tab: 'versement', label: 'Versement bancaire', icon: Building2, visible: canAccess('versement') },
        { tab: 'commissions', label: 'État des commissions', icon: Percent, visible: canAccess('commissions') },
        { tab: 'salaires', label: 'Salaires et loyer', icon: Briefcase, visible: canAccess('salaires') }
      ]
    },
    {
      title: 'Administration',
      items: [
        { tab: 'xml', label: 'Import XLSX', icon: Upload, visible: isUserAdmin },
        { tab: 'verification_encaissements', label: 'Vérif. encaissements', icon: ClipboardCheck, visible: isUserAdmin },
        { tab: 'attestations', label: 'Séquences attestation', icon: Award, visible: canAccess('attestations') },
        { tab: 'smsing', label: 'SMS', icon: MessageSquare, visible: canAccess('smsing') },
        { tab: 'gestion_acces', label: 'Gestion des accès', icon: Shield, visible: isHamza }
      ]
    }
  ];

  const pageHeader = PAGE_HEADERS[activeTab];

  const goTo = (tab: TabId) => {
    setActiveTab(tab);
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="app-shell min-h-screen bg-slate-50">
      {/* Barre supérieure */}
      <div className="flex h-14 items-center justify-between gap-3 bg-emerald-950 px-3 text-white sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <button
            onClick={() => setMenuOpen(true)}
            aria-label="Ouvrir le menu"
            aria-expanded={menuOpen}
            className="rounded-lg p-2 hover:bg-white/10 lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold sm:text-base">SHIRI FARES HAMZA</p>
            <p className="text-xs text-emerald-100/70">Gestion d'agence</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-4">
          {sessionInfo && (
            <p className="hidden items-center gap-1.5 text-xs text-emerald-100/70 md:flex">
              <Clock className="h-3.5 w-3.5" />
              Connecté depuis {formatDate(sessionInfo.loginTime)}
            </p>
          )}
          <p className="text-right text-sm font-semibold leading-tight">
            {username}
            {isUserAdmin && <span className="block text-xs font-medium text-emerald-300">Admin</span>}
          </p>
          <button
            onClick={handleLogout}
            title="Déconnexion"
            className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-emerald-50 hover:bg-white/10"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Déconnexion</span>
          </button>
        </div>
      </div>

      <div className="flex">
        {/* Navigation : colonne sur grand écran, tiroir sur mobile */}
        {menuOpen && (
          <div className="fixed inset-0 z-[112] bg-slate-950/60 lg:hidden" onClick={() => setMenuOpen(false)} />
        )}
        <nav
          aria-label="Rubriques"
          className={`app-nav fixed inset-y-0 left-0 z-[115] w-60 shrink-0 overflow-y-auto bg-emerald-950 px-3 pb-20 pt-3 transition-[transform,visibility] duration-300 lg:visible lg:sticky lg:top-0 lg:z-20 lg:h-screen lg:translate-x-0 ${
            menuOpen ? 'visible translate-x-0' : 'invisible -translate-x-full'
          }`}
        >
          {navGroups.map(group => {
            const items = group.items.filter(item => item.visible);
            if (items.length === 0) return null;
            return (
              <div key={group.title} className="mb-4">
                <p className="px-3 pb-1 text-xs font-medium text-emerald-100/50">{group.title}</p>
                {items.map(({ tab, label, icon: Icon }) => (
                  <button
                    key={tab}
                    onClick={() => goTo(tab)}
                    aria-current={activeTab === tab ? 'page' : undefined}
                    className={`relative flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm ${
                      activeTab === tab
                        ? 'bg-white/10 font-semibold text-white'
                        : 'font-medium text-emerald-100/75 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${activeTab === tab ? 'text-emerald-300' : ''}`} />
                    {label}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>

        {/* Contenu */}
        <main className="min-w-0 flex-1 px-2 py-4 sm:px-5 lg:px-8 lg:py-6">
          <div className="mx-auto max-w-[1440px]">
            {pageHeader && <PageHeader key={activeTab} {...pageHeader} />}
            <div className="app-page">
              {activeTab === 'home' && <HomePage username={username} />}
              {activeTab === 'contract' && canAccess('contract') && <ContractForm username={username} />}
              {activeTab === 'xml' && isUserAdmin && <XLSXUploader />}
              {activeTab === 'verification_encaissements' && isUserAdmin && <VerificationEncaissements />}
              {activeTab === 'reports' && canAccess('reports') && <ReportGenerator />}
              {activeTab === 'statistics' && canAccess('statistics') && <StatisticsChart username={username} />}
              {activeTab === 'credits' && canAccess('credits') && <CreditsList />}
              {activeTab === 'financial' && canAccess('financial') && <FinancialManagement username={username} />}
              {activeTab === 'terme' && canAccess('terme') && <TermeSearch />}
              {activeTab === 'transactions' && canAccess('transactions') && <TransactionReport />}
              {activeTab === 'reporting' && canAccess('reporting') && <ReportingSuppression />}
              {activeTab === 'encaissement' && canAccess('encaissement') && <Encaissement username={username} />}
              {activeTab === 'cheques' && (isHamza || canAccess('cheques')) && <ChequesManagement />}
              {activeTab === 'versement' && (isHamza || canAccess('versement')) && <VersementBancaire username={username} />}
              {activeTab === 'commissions' && (isHamza || canAccess('commissions')) && <EtatCommissions />}
              {activeTab === 'salaires' && (isHamza || canAccess('salaires')) && <SalairesLoyer />}
              {activeTab === 'attestations' && (isHamza || canAccess('attestations')) && <AttestationSequences username={username} />}
              {activeTab === 'smsing' && (isHamza || canAccess('smsing')) && <SMSingHistory username={username} />}
              {activeTab === 'productivite' && (isHamza || canAccess('productivite')) && <Productivite />}
              {activeTab === 'gestion_acces' && isHamza && <GestionAcces currentUser={username} />}
              {activeTab === 'prolongation' && <ProlongationExceptionnelle />}
            </div>
          </div>
        </main>
      </div>

      {showLogoutConfirmation && (
        <LogoutConfirmation
          username={username}
          onConfirm={handleConfirmLogout}
          onCancel={handleCancelLogout}
        />
      )}

      <ProductiviteNotification username={username} onNavigateToProductivite={() => setActiveTab('productivite')} />
      <MemoireReglementNotification />
    </div>
  );
};

export default Dashboard;
