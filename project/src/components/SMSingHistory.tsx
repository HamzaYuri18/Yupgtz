import React, { useState, useEffect, useRef } from 'react';
import { MessageSquare, User, Calendar, Clock, FileText, Phone, ChevronLeft, ChevronRight, X, Plus, Trash2, Search, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface SMSRecord {
  id: string;
  date_envoi: string;
  description: string;
  destinataire: string;
  client: string;
  numero_contrat: string | null;
  utilisateur: string;
  created_at: string;
}

interface SMSingHistoryProps {
  username?: string;
}

const emptyManualEntry = { destinataire: '', client: '', numeroContrat: '', description: '' };

const DERNIERS_SMS = 20;

interface SMSFilters {
  destinataire: string;
  /** Jour d'envoi ; seul, il désigne ce jour uniquement. */
  date: string;
  jusquau: string;
}

const NO_FILTERS: SMSFilters = { destinataire: '', date: '', jusquau: '' };

/** Chiffres du numéro, sans l'indicatif tunisien. */
const phoneDigits = (value: string) => {
  const digits = value.replace(/\D/g, '');
  return digits.replace(/^(00)?216(?=\d{8}$)/, '');
};

/** Début du jour local (AAAA-MM-JJ) en instant absolu : date_envoi est un timestamptz. */
const startOfDay = (day: string, offset = 0) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d + offset).toISOString();
};

const SMSingHistory: React.FC<SMSingHistoryProps> = ({ username }) => {
  const isHamza = username?.toLowerCase() === 'hamza';

  const [smsHistory, setSmsHistory] = useState<SMSRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [filters, setFilters] = useState<SMSFilters>(NO_FILTERS);
  const [isSearching, setIsSearching] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const lastRequest = useRef(0);

  const searchedDigits = phoneDigits(filters.destinataire);
  const hasFilters = !!(searchedDigits || filters.date || filters.jusquau);
  const invalidRange = !!(filters.date && filters.jusquau && filters.jusquau < filters.date);

  // Ajout manuel et suppression (Hamza uniquement)
  const [showAddModal, setShowAddModal] = useState(false);
  const [manualEntry, setManualEntry] = useState(emptyManualEntry);
  const [addSaving, setAddSaving] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const itemsPerPage = 5;

  useEffect(() => {
    if (invalidRange) return;
    // Attend la fin de la saisie du numéro avant d'interroger la base
    const timer = setTimeout(() => {
      setCurrentPage(1);
      loadSMSHistory();
    }, searchedDigits ? 350 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchedDigits, filters.date, filters.jusquau]);

  const loadSMSHistory = async () => {
    const request = ++lastRequest.current;
    setIsSearching(true);
    try {
      let query = supabase
        .from('smsing')
        .select('*')
        .order('date_envoi', { ascending: false });

      // Les numéros sont enregistrés avec ou sans espaces ni indicatif : tri précis ci-dessous
      if (searchedDigits) query = query.ilike('destinataire', `%${searchedDigits.split('').join('%')}%`);
      if (filters.date) query = query.gte('date_envoi', startOfDay(filters.date));
      const lastDay = filters.jusquau || filters.date;
      if (lastDay) query = query.lt('date_envoi', startOfDay(lastDay, 1));
      if (!hasFilters) query = query.limit(DERNIERS_SMS);

      const { data, error } = await query;
      // Une recherche plus récente est déjà partie
      if (request !== lastRequest.current) return;
      if (error) throw new Error(error.message);

      const rows: SMSRecord[] = data || [];
      setSmsHistory(searchedDigits ? rows.filter(sms => phoneDigits(sms.destinataire || '').includes(searchedDigits)) : rows);
      setLoadError(null);
    } catch (error) {
      if (request !== lastRequest.current) return;
      console.error('Erreur chargement historique SMS:', error);
      setSmsHistory([]);
      setLoadError(`Les SMS n'ont pas pu être chargés : ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      if (request === lastRequest.current) {
        setIsSearching(false);
        setIsLoading(false);
      }
    }
  };

  // ── Ajout manuel d'une entrée (Hamza uniquement) ────────────────────────
  const openAddModal = () => {
    setManualEntry(emptyManualEntry);
    setAddError(null);
    setShowAddModal(true);
  };

  const handleAddManualEntry = async () => {
    if (!manualEntry.destinataire.trim() || !manualEntry.client.trim() || !manualEntry.description.trim()) {
      setAddError('Veuillez renseigner au moins le destinataire, le client et le message.');
      return;
    }
    setAddSaving(true);
    setAddError(null);
    try {
      const { error } = await supabase.from('smsing').insert({
        date_envoi: new Date().toISOString(),
        description: manualEntry.description.trim(),
        destinataire: manualEntry.destinataire.trim().replace(/\s+/g, ''),
        client: manualEntry.client.trim(),
        numero_contrat: manualEntry.numeroContrat.trim() || null,
        utilisateur: username || 'Hamza',
        statut: 'Envoyé',
      });
      if (error) throw error;
      setShowAddModal(false);
      setManualEntry(emptyManualEntry);
      await loadSMSHistory();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Erreur lors de l\'enregistrement.');
    } finally {
      setAddSaving(false);
    }
  };

  // ── Suppression (Hamza uniquement) ──────────────────────────────────────
  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      const { error } = await supabase.from('smsing').delete().eq('id', id);
      if (error) throw error;
      setConfirmDeleteId(null);
      await loadSMSHistory();
    } catch (error) {
      console.error('Erreur suppression SMS:', error);
    } finally {
      setDeletingId(null);
    }
  };

  const totalPages = Math.ceil(smsHistory.length / itemsPerPage);
  // Après une suppression, la dernière page peut disparaître
  const page = Math.min(currentPage, Math.max(1, totalPages));
  const startIndex = (page - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const currentItems = smsHistory.slice(startIndex, endIndex);

  const handlePreviousPage = () => {
    if (page > 1) {
      setCurrentPage(page - 1);
    }
  };

  const handleNextPage = () => {
    if (page < totalPages) {
      setCurrentPage(page + 1);
    }
  };

  const formatDateTime = (dateString: string) => {
    const date = new Date(dateString);
    return {
      date: date.toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
      }),
      time: date.toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      })
    };
  };

  const filterField = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 transition-shadow focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/25';

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-center">
          <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-600">Chargement de l'historique SMS...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-gradient-to-br from-emerald-950 to-emerald-800 text-white p-6 rounded-2xl shadow-lg">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <MessageSquare className="w-8 h-8" />
            <div>
              <h2 className="text-2xl font-bold">Historique SMS</h2>
              <p className="text-emerald-100/80 mt-1">
                {hasFilters
                  ? `${smsHistory.length} SMS trouvé${smsHistory.length > 1 ? 's' : ''}`
                  : `${smsHistory.length} SMS les plus récents`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isHamza && (
              <button
                onClick={openAddModal}
                className="flex items-center gap-2 bg-white bg-opacity-20 hover:bg-opacity-30 rounded-lg px-4 py-3 transition-colors text-sm font-medium"
              >
                <Plus className="w-5 h-5" />
                Ajouter un SMS
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_auto] lg:items-end">
          <label className="block text-sm font-medium text-slate-700">
            Numéro du destinataire
            <span className="relative mt-1 block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="tel"
                value={filters.destinataire}
                onChange={e => setFilters(f => ({ ...f, destinataire: e.target.value }))}
                placeholder="Complet ou partiel, ex. 20123456"
                className={`${filterField} pl-9`}
              />
            </span>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Date d'envoi
            <input
              type="date"
              value={filters.date}
              onChange={e => setFilters(f => ({ ...f, date: e.target.value }))}
              className={`${filterField} mt-1`}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Jusqu'au (facultatif)
            <input
              type="date"
              value={filters.jusquau}
              min={filters.date || undefined}
              onChange={e => setFilters(f => ({ ...f, jusquau: e.target.value }))}
              className={`${filterField} mt-1`}
            />
          </label>
          <button
            type="button"
            onClick={() => setFilters(NO_FILTERS)}
            disabled={!filters.destinataire && !filters.date && !filters.jusquau}
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-4 w-4" />
            Effacer
          </button>
        </div>
        {(invalidRange || loadError) && (
          <p role="alert" className="mt-3 flex items-center gap-2 text-sm font-medium text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {invalidRange ? "La date de fin est avant la date d'envoi." : loadError}
          </p>
        )}
      </div>

      <div className={`space-y-6 transition-opacity duration-200 ${isSearching ? 'opacity-50' : ''}`} aria-busy={isSearching}>
      {smsHistory.length === 0 ? (
        <div className="text-center py-12 bg-white rounded-lg shadow">
          <MessageSquare className="w-16 h-16 text-gray-300 mx-auto mb-4" />
          <p className="text-gray-500 text-lg">{hasFilters ? 'Aucun SMS ne correspond à ces filtres' : 'Aucun SMS trouvé'}</p>
        </div>
      ) : (
        <>
          <div className="space-y-4">
            {currentItems.map((sms) => {
              const { date, time } = formatDateTime(sms.date_envoi);
              return (
                <div
                  key={sms.id}
                  className="bg-white rounded-lg shadow hover:shadow-lg transition-shadow p-6 border border-gray-200"
                >
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center space-x-3">
                      <div className="bg-blue-100 rounded-full p-3">
                        <MessageSquare className="w-6 h-6 text-blue-600" />
                      </div>
                      <div>
                        <h3 className="font-semibold text-gray-900 text-lg">{sms.client}</h3>
                        {sms.numero_contrat && (
                          <p className="text-sm text-gray-600">Contrat: {sms.numero_contrat}</p>
                        )}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="flex items-center justify-end gap-2 mb-1">
                        {isHamza && (
                          <button
                            onClick={() => setConfirmDeleteId(sms.id)}
                            title="Supprimer ce message"
                            className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center space-x-2 text-gray-600">
                        <Calendar className="w-4 h-4" />
                        <span className="text-sm font-medium">{date}</span>
                      </div>
                      <div className="flex items-center space-x-2 text-gray-600 mt-1">
                        <Clock className="w-4 h-4" />
                        <span className="text-sm font-medium">{time}</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                    <div className="flex items-start space-x-3">
                      <Phone className="w-5 h-5 text-green-600 mt-0.5" />
                      <div>
                        <p className="text-xs text-gray-500 font-medium">Destinataire</p>
                        <p className="text-sm font-semibold text-gray-900">{sms.destinataire}</p>
                      </div>
                    </div>

                    <div className="flex items-start space-x-3">
                      <User className="w-5 h-5 text-orange-600 mt-0.5" />
                      <div>
                        <p className="text-xs text-gray-500 font-medium">Envoyé par</p>
                        <p className="text-sm font-semibold text-gray-900">{sms.utilisateur}</p>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-start space-x-3 bg-gray-50 rounded-lg p-4">
                    <FileText className="w-5 h-5 text-gray-600 mt-0.5 flex-shrink-0" />
                    <div className="flex-1">
                      <p className="text-xs text-gray-500 font-medium mb-1">Message</p>
                      <p className="text-sm text-gray-900 whitespace-pre-wrap">{sms.description}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between bg-white rounded-lg shadow p-4">
              <div className="text-sm text-gray-600">
                Page {page} sur {totalPages} ({smsHistory.length} SMS)
              </div>

              <div className="flex items-center space-x-2">
                <button
                  onClick={handlePreviousPage}
                  disabled={page === 1}
                  className={`flex items-center space-x-1 px-4 py-2 rounded-lg font-medium transition-colors ${
                    page === 1
                      ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                      : 'bg-emerald-700 text-white hover:bg-emerald-800'
                  }`}
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Précédent</span>
                </button>

                <button
                  onClick={handleNextPage}
                  disabled={page === totalPages}
                  className={`flex items-center space-x-1 px-4 py-2 rounded-lg font-medium transition-colors ${
                    page === totalPages
                      ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                      : 'bg-emerald-700 text-white hover:bg-emerald-800'
                  }`}
                >
                  <span>Suivant</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
      </div>

      {/* ── Ajouter un SMS manuellement (Hamza uniquement) ── */}
      {showAddModal && isHamza && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={() => setShowAddModal(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="px-6 py-4 bg-gradient-to-r from-blue-600 to-blue-700">
              <div className="flex justify-between items-center">
                <h3 className="text-lg font-bold text-white">Ajouter un SMS à l'historique</h3>
                <button onClick={() => setShowAddModal(false)} className="w-8 h-8 flex items-center justify-center rounded-lg bg-white/20 hover:bg-white/30 text-white transition-colors">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">Numéro destinataire *</label>
                <input
                  type="tel"
                  value={manualEntry.destinataire}
                  onChange={e => setManualEntry({ ...manualEntry, destinataire: e.target.value })}
                  placeholder="Ex: 20123456"
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-600 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">Client *</label>
                <input
                  type="text"
                  value={manualEntry.client}
                  onChange={e => setManualEntry({ ...manualEntry, client: e.target.value })}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-600 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">N° Contrat</label>
                <input
                  type="text"
                  value={manualEntry.numeroContrat}
                  onChange={e => setManualEntry({ ...manualEntry, numeroContrat: e.target.value })}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-600 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">Message *</label>
                <textarea
                  value={manualEntry.description}
                  onChange={e => setManualEntry({ ...manualEntry, description: e.target.value })}
                  rows={4}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl focus:ring-2 focus:ring-emerald-600 focus:border-transparent resize-none"
                />
              </div>
              {addError && (
                <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">{addError}</div>
              )}
              <div className="flex gap-3 pt-1">
                <button
                  onClick={handleAddManualEntry}
                  disabled={addSaving}
                  className="bg-emerald-700 hover:bg-emerald-800 flex-1 flex items-center justify-center gap-2 py-3 text-white font-semibold rounded-xl disabled:opacity-50 transition-all"
                >
                  {addSaving ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <Plus className="w-4 h-4" />}
                  Enregistrer
                </button>
                <button
                  onClick={() => setShowAddModal(false)}
                  disabled={addSaving}
                  className="px-5 py-3 bg-gray-100 text-gray-700 font-semibold rounded-xl hover:bg-gray-200 transition-colors disabled:opacity-50"
                >
                  Annuler
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Confirmation de suppression (Hamza uniquement) ── */}
      {confirmDeleteId && isHamza && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={() => setConfirmDeleteId(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
              <Trash2 className="w-5 h-5 text-red-600" />
              Supprimer ce SMS
            </h3>
            <p className="text-sm text-gray-600">Cette action est irréversible. Confirmer la suppression ?</p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmDeleteId(null)}
                disabled={deletingId === confirmDeleteId}
                className="flex-1 px-4 py-2.5 border border-gray-300 rounded-xl text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors"
              >
                Annuler
              </button>
              <button
                onClick={() => handleDelete(confirmDeleteId)}
                disabled={deletingId === confirmDeleteId}
                className="flex-1 px-4 py-2.5 bg-red-600 text-white rounded-xl hover:bg-red-700 disabled:opacity-50 transition-colors"
              >
                {deletingId === confirmDeleteId ? 'Suppression…' : 'Supprimer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SMSingHistory;
