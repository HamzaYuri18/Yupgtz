import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { AlertCircle, CheckCircle, Clock, Plus, CreditCard as Edit2, Save, X, ChevronDown, ChevronUp, Calendar, Trash2, Filter, RefreshCw, ClipboardList } from 'lucide-react';

interface Tache {
  id: string;
  titre: string;
  description: string;
  date_effectuer: string;
  degre_importance: 'Urgent' | 'Haute' | 'Moyenne' | 'Basse';
  utilisateur_charge: 'Ahlem' | 'Islem' | 'Rouae';
  statut: 'A faire' | 'Accomplie';
  remarques: string;
  reportingtache: string | null;
  session_id: number | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

interface TaskManagementProps {
  currentUser: string;
  sessionId: number | null;
  isSessionClosed: boolean;
  onTaskUpdate?: () => void;
  // Changé à chaque clic sur une tâche depuis le modal de rappel : fait
  // dérouler la rubrique et fait défiler jusqu'à cette tâche précise.
  focusTask?: { id: string; ts: number } | null;
}

export default function TaskManagement({ currentUser, sessionId, isSessionClosed, onTaskUpdate, focusTask }: TaskManagementProps) {
  const [taches, setTaches] = useState<Tache[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingRemarks, setEditingRemarks] = useState<string | null>(null);
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const [showTachesAFaire, setShowTachesAFaire] = useState(false);
  const [showTachesAccomplies, setShowTachesAccomplies] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(true);
  const [dateFilter, setDateFilter] = useState<string>('today');
  const [statusFilter, setStatusFilter] = useState<'all' | 'A faire' | 'Accomplie'>('all');
  const [customDateDebut, setCustomDateDebut] = useState<string>('');
  const [customDateFin, setCustomDateFin] = useState<string>('');
  const [newTache, setNewTache] = useState({
    titre: '',
    description: '',
    date_effectuer: '',
    degre_importance: 'Moyenne' as 'Urgent' | 'Haute' | 'Moyenne' | 'Basse',
    utilisateur_charge: 'Ahlem' as 'Ahlem' | 'Islem' | 'Rouae',
  });
  const [remarquesTemp, setRemarquesTemp] = useState<{ [key: string]: string }>({});
  const [newDateTemp, setNewDateTemp] = useState<{ [key: string]: string }>({});
  const [reportingTemp, setReportingTemp] = useState<{ [key: string]: string }>({});
  const [highlightedTacheId, setHighlightedTacheId] = useState<string | null>(null);
  const tacheRefs = useRef<{ [id: string]: HTMLDivElement | null }>({});

  const isHamza = currentUser === 'Hamza';
  const isIslemRouaeOrAhlem = currentUser === 'Islem' || currentUser === 'Rouae' || currentUser === 'Ahlem';
  const canEditRemarks = isHamza || isIslemRouaeOrAhlem;
  const canMarkAsComplete = isHamza || isIslemRouaeOrAhlem;

  useEffect(() => {
    loadTaches();
  }, []);

  // Clic sur une tâche depuis le modal de rappel : déplier la section, lever
  // les filtres qui pourraient la masquer, puis défiler jusqu'à elle.
  useEffect(() => {
    if (!focusTask) return;
    setIsCollapsed(false);
    setShowTachesAFaire(true);
    setDateFilter('all');
    setStatusFilter('all');
    setHighlightedTacheId(focusTask.id);

    const timer = setTimeout(() => {
      tacheRefs.current[focusTask.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 200);
    const clearHighlight = setTimeout(() => setHighlightedTacheId(null), 2500);

    return () => {
      clearTimeout(timer);
      clearTimeout(clearHighlight);
    };
  }, [focusTask]);

  const loadTaches = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('taches')
        .select('*')
        .order('date_effectuer', { ascending: true });

      if (error) throw error;
      setTaches(data || []);
    } catch (error) {
      console.error('Erreur lors du chargement des tâches:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleAddTache = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isHamza) return;

    try {
      const { error } = await supabase.from('taches').insert([
        {
          ...newTache,
          session_id: sessionId,
          created_by: currentUser,
        },
      ]);

      if (error) throw error;

      setNewTache({
        titre: '',
        description: '',
        date_effectuer: '',
        degre_importance: 'Moyenne',
        utilisateur_charge: 'Ahlem',
      });
      setShowAddForm(false);
      loadTaches();
      if (onTaskUpdate) onTaskUpdate();
    } catch (error) {
      console.error('Erreur lors de l\'ajout de la tâche:', error);
      alert('Erreur lors de l\'ajout de la tâche');
    }
  };

  const handleUpdateStatut = async (tacheId: string, newStatut: 'A faire' | 'Accomplie') => {
    if (!canMarkAsComplete || isSessionClosed) return;

    try {
      const { error } = await supabase
        .from('taches')
        .update({ statut: newStatut, updated_at: new Date().toISOString() })
        .eq('id', tacheId);

      if (error) throw error;
      loadTaches();
      if (onTaskUpdate) onTaskUpdate();
    } catch (error) {
      console.error('Erreur lors de la mise à jour du statut:', error);
      alert('Erreur lors de la mise à jour du statut');
    }
  };

  // Le reporting est obligatoire pour marquer une tâche comme accomplie —
  // c'est ce qui fait disparaître le rappel périodique une fois vraiment fait.
  const handleMarkComplete = async (tache: Tache) => {
    if (!canMarkAsComplete || isSessionClosed) return;

    const reporting = (reportingTemp[tache.id] !== undefined ? reportingTemp[tache.id] : tache.reportingtache || '').trim();
    if (!reporting) {
      alert('Veuillez saisir le reporting de cette tâche.');
      return;
    }

    try {
      const { error } = await supabase
        .from('taches')
        .update({ statut: 'Accomplie', reportingtache: reporting, updated_at: new Date().toISOString() })
        .eq('id', tache.id);

      if (error) throw error;
      loadTaches();
      if (onTaskUpdate) onTaskUpdate();
    } catch (error) {
      console.error('Erreur lors de la mise à jour du statut:', error);
      alert('Erreur lors de la mise à jour du statut');
    }
  };

  const handleSaveRemarques = async (tacheId: string) => {
    if (!canEditRemarks || isSessionClosed) return;

    try {
      const { error } = await supabase
        .from('taches')
        .update({ remarques: remarquesTemp[tacheId] || '', updated_at: new Date().toISOString() })
        .eq('id', tacheId);

      if (error) throw error;
      setEditingRemarks(null);
      loadTaches();
    } catch (error) {
      console.error('Erreur lors de la sauvegarde des remarques:', error);
      alert('Erreur lors de la sauvegarde des remarques');
    }
  };

  const handleUpdateDate = async (tacheId: string) => {
    if (!isHamza || isSessionClosed) return;

    try {
      const { error } = await supabase
        .from('taches')
        .update({ date_effectuer: newDateTemp[tacheId], updated_at: new Date().toISOString() })
        .eq('id', tacheId);

      if (error) throw error;
      setEditingDate(null);
      loadTaches();
      if (onTaskUpdate) onTaskUpdate();
    } catch (error) {
      console.error('Erreur lors de la mise à jour de la date:', error);
      alert('Erreur lors de la mise à jour de la date');
    }
  };

  const handleDeleteTache = async (tacheId: string) => {
    if (!isHamza) return;

    if (!confirm('Êtes-vous sûr de vouloir supprimer cette tâche ?')) return;

    try {
      const { error } = await supabase
        .from('taches')
        .delete()
        .eq('id', tacheId);

      if (error) throw error;

      if (editingRemarks === tacheId) {
        setEditingRemarks(null);
      }

      await loadTaches();
      if (onTaskUpdate) onTaskUpdate();
    } catch (error) {
      console.error('Erreur lors de la suppression de la tâche:', error);
      alert('Erreur lors de la suppression de la tâche');
    }
  };

  const getImportanceColor = (importance: string) => {
    switch (importance) {
      case 'Urgent':
        return 'bg-red-100 text-red-800 border-red-300';
      case 'Haute':
        return 'bg-orange-100 text-orange-800 border-orange-300';
      case 'Moyenne':
        return 'bg-yellow-100 text-yellow-800 border-yellow-300';
      case 'Basse':
        return 'bg-green-100 text-green-800 border-green-300';
      default:
        return 'bg-gray-100 text-gray-800 border-gray-300';
    }
  };

  const getFilteredTaches = (statut?: 'A faire' | 'Accomplie') => {
    let filtered = statut ? taches.filter(t => t.statut === statut) : taches;

    if (statusFilter !== 'all') {
      filtered = filtered.filter(t => t.statut === statusFilter);
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    switch (dateFilter) {
      case 'today':
        filtered = filtered.filter(t => {
          const tacheDate = new Date(t.date_effectuer);
          tacheDate.setHours(0, 0, 0, 0);
          return tacheDate.getTime() === today.getTime();
        });
        break;
      case 'week':
        const weekEnd = new Date(today);
        weekEnd.setDate(weekEnd.getDate() + 7);
        filtered = filtered.filter(t => {
          const tacheDate = new Date(t.date_effectuer);
          return tacheDate >= today && tacheDate <= weekEnd;
        });
        break;
      case 'month':
        const monthEnd = new Date(today);
        monthEnd.setMonth(monthEnd.getMonth() + 1);
        filtered = filtered.filter(t => {
          const tacheDate = new Date(t.date_effectuer);
          return tacheDate >= today && tacheDate <= monthEnd;
        });
        break;
      case 'custom':
        if (customDateDebut && customDateFin) {
          const debut = new Date(customDateDebut);
          const fin = new Date(customDateFin);
          filtered = filtered.filter(t => {
            const tacheDate = new Date(t.date_effectuer);
            return tacheDate >= debut && tacheDate <= fin;
          });
        }
        break;
      case 'all':
      default:
        break;
    }

    return filtered;
  };

  const tachesAFaire = getFilteredTaches('A faire');
  const tachesAccomplies = getFilteredTaches('Accomplie');

  if (loading) {
    return <div className="text-center py-4">Chargement des tâches...</div>;
  }

  const totalAFaireCount = taches.filter((t) => t.statut === 'A faire').length;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl shadow-lg overflow-hidden">
        <div
          onClick={() => setIsCollapsed(!isCollapsed)}
          className="flex items-center justify-between gap-3 px-6 py-4 cursor-pointer bg-gradient-to-r from-emerald-900 to-emerald-700 hover:from-emerald-950 hover:to-emerald-800 transition-colors"
        >
          <div className="flex items-center gap-3 flex-wrap">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <ClipboardList className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-white">Gestion des Tâches</h3>
              <p className="text-xs text-indigo-100 mt-0.5">Tâches introduites par Hamza</p>
            </div>
            <span className="px-3 py-1 bg-white text-indigo-700 rounded-full text-sm font-bold whitespace-nowrap shadow-sm">
              {totalAFaireCount} à faire
            </span>
          </div>
          <div className="flex items-center gap-3">
            {isHamza && (
              <button
                onClick={(e) => { e.stopPropagation(); setIsCollapsed(false); setShowAddForm(!showAddForm); }}
                className="flex items-center gap-2 px-4 py-2 bg-white/15 text-white border border-white/25 rounded-lg hover:bg-white/25 transition-colors"
              >
                <Plus className="w-4 h-4" />
                Ajouter une tâche
              </button>
            )}
            {isCollapsed ? <ChevronDown className="w-5 h-5 text-white" /> : <ChevronUp className="w-5 h-5 text-white" />}
          </div>
        </div>

        {!isCollapsed && (
        <div className="p-6">
        {showAddForm && isHamza && (
          <form onSubmit={handleAddTache} className="mb-4 p-4 rounded-lg border-2 border-blue-200 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Titre</label>
                <input
                  type="text"
                  value={newTache.titre}
                  onChange={(e) => setNewTache({ ...newTache, titre: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-600"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Date à effectuer</label>
                <input
                  type="date"
                  value={newTache.date_effectuer}
                  onChange={(e) => setNewTache({ ...newTache, date_effectuer: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-600"
                  required
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
              <textarea
                value={newTache.description}
                onChange={(e) => setNewTache({ ...newTache, description: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-600"
                rows={2}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Degré d'importance</label>
                <select
                  value={newTache.degre_importance}
                  onChange={(e) => setNewTache({ ...newTache, degre_importance: e.target.value as any })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="Basse">Basse</option>
                  <option value="Moyenne">Moyenne</option>
                  <option value="Haute">Haute</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Utilisateur chargé</label>
                <select
                  value={newTache.utilisateur_charge}
                  onChange={(e) => setNewTache({ ...newTache, utilisateur_charge: e.target.value as any })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="Ahlem">Ahlem</option>
                  <option value="Islem">Islem</option>
                  <option value="Rouae">Rouae</option>
                </select>
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-emerald-700 text-white rounded-lg hover:bg-emerald-800"
              >
                Ajouter
              </button>
            </div>
          </form>
        )}

        <div className="mb-4 p-4 bg-gray-50 rounded-lg space-y-4">
          <div>
            <div className="flex items-center gap-2 mb-3">
              <Filter className="w-5 h-5 text-gray-600" />
              <label className="text-sm font-medium text-gray-700">Filtre de statut:</label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => setStatusFilter('all')}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  statusFilter === 'all'
                    ? 'bg-blue-600 text-white'
                    : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50'
                }`}
              >
                Toutes
              </button>
              <button
                onClick={() => setStatusFilter('A faire')}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  statusFilter === 'A faire'
                    ? 'bg-orange-600 text-white'
                    : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50'
                }`}
              >
                À faire
              </button>
              <button
                onClick={() => setStatusFilter('Accomplie')}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  statusFilter === 'Accomplie'
                    ? 'bg-green-600 text-white'
                    : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50'
                }`}
              >
                Accomplies
              </button>
            </div>
          </div>
          <div>
            <div className="flex items-center gap-2 mb-3">
              <Calendar className="w-5 h-5 text-gray-600" />
              <label className="text-sm font-medium text-gray-700">Filtre de dates:</label>
            </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => setDateFilter('today')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                dateFilter === 'today'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50'
              }`}
            >
              Aujourd'hui
            </button>
            <button
              onClick={() => setDateFilter('week')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                dateFilter === 'week'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50'
              }`}
            >
              7 jours
            </button>
            <button
              onClick={() => setDateFilter('month')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                dateFilter === 'month'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50'
              }`}
            >
              30 jours
            </button>
            <button
              onClick={() => setDateFilter('all')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                dateFilter === 'all'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50'
              }`}
            >
              Toutes
            </button>
            <button
              onClick={() => setDateFilter('custom')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                dateFilter === 'custom'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50'
              }`}
            >
              Personnalisé
            </button>
          </div>
          {dateFilter === 'custom' && (
            <div className="flex gap-3 mt-3">
              <div className="flex-1">
                <label className="block text-xs font-medium text-gray-600 mb-1">Date début</label>
                <input
                  type="date"
                  value={customDateDebut}
                  onChange={(e) => setCustomDateDebut(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
              <div className="flex-1">
                <label className="block text-xs font-medium text-gray-600 mb-1">Date fin</label>
                <input
                  type="date"
                  value={customDateFin}
                  onChange={(e) => setCustomDateFin(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
            </div>
          )}
          </div>
        </div>

        <div
          onClick={() => setShowTachesAFaire(!showTachesAFaire)}
          className="flex items-center justify-between p-4 bg-orange-50 rounded-lg cursor-pointer hover:bg-orange-100 transition-colors mb-3"
        >
          <div className="flex items-center gap-3">
            <Clock className="w-5 h-5 text-orange-600" />
            <span className="font-semibold text-gray-800">Tâches à traiter</span>
            <span className="px-3 py-1 bg-orange-200 text-orange-800 rounded-full text-sm font-bold">
              {tachesAFaire.length}
            </span>
          </div>
          {showTachesAFaire ? <ChevronUp className="w-5 h-5 text-gray-600" /> : <ChevronDown className="w-5 h-5 text-gray-600" />}
        </div>

        {showTachesAFaire && (
          <div className="space-y-2 mb-4">
            {tachesAFaire.map((tache) => (
              <div
                key={tache.id}
                ref={(el) => { tacheRefs.current[tache.id] = el; }}
                className={`bg-white p-4 rounded-lg border-2 transition-all duration-500 ${
                  highlightedTacheId === tache.id ? 'border-blue-500 ring-4 ring-blue-200' : 'border-gray-200'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <h4 className="font-semibold text-gray-800">{tache.titre}</h4>
                      <span className={`px-2 py-1 rounded text-xs font-medium border ${getImportanceColor(tache.degre_importance)}`}>
                        {tache.degre_importance}
                      </span>
                      <span className="px-2 py-1 rounded text-xs font-medium bg-blue-100 text-blue-800 border border-blue-300">
                        {tache.utilisateur_charge}
                      </span>
                    </div>
                    {tache.description && (
                      <p className="text-sm text-gray-600 mb-2">{tache.description}</p>
                    )}
                    <div className="mt-2 mb-2">
                      <label className="block text-xs font-medium text-gray-700 mb-1">Date à effectuer:</label>
                      {editingDate === tache.id && isHamza && !isSessionClosed ? (
                        <div className="flex gap-2 items-center">
                          <input
                            type="date"
                            value={newDateTemp[tache.id] !== undefined ? newDateTemp[tache.id] : tache.date_effectuer}
                            onChange={(e) => setNewDateTemp({ ...newDateTemp, [tache.id]: e.target.value })}
                            className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                          />
                          <button
                            onClick={() => handleUpdateDate(tache.id)}
                            className="p-2 bg-green-600 text-white rounded hover:bg-green-700"
                          >
                            <Save className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setEditingDate(null)}
                            className="p-2 bg-gray-400 text-white rounded hover:bg-gray-500"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-gray-600 bg-gray-50 px-3 py-2 rounded">
                            <Clock className="inline w-4 h-4 mr-1" />
                            {new Date(tache.date_effectuer).toLocaleDateString('fr-FR')}
                          </span>
                          {isHamza && !isSessionClosed && (
                            <button
                              onClick={() => {
                                setEditingDate(tache.id);
                                setNewDateTemp({ ...newDateTemp, [tache.id]: tache.date_effectuer });
                              }}
                              className="flex items-center gap-1 px-3 py-2 text-blue-600 hover:bg-blue-50 rounded text-sm font-medium"
                            >
                              <RefreshCw className="w-4 h-4" />
                              Relance
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="mt-3">
                      <label className="block text-xs font-medium text-gray-700 mb-1">Remarques:</label>
                      {editingRemarks === tache.id && canEditRemarks && !isSessionClosed ? (
                        <div className="flex gap-2">
                          <textarea
                            value={remarquesTemp[tache.id] !== undefined ? remarquesTemp[tache.id] : tache.remarques}
                            onChange={(e) => setRemarquesTemp({ ...remarquesTemp, [tache.id]: e.target.value })}
                            className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm"
                            rows={2}
                          />
                          <div className="flex flex-col gap-1">
                            <button
                              onClick={() => handleSaveRemarques(tache.id)}
                              className="p-2 bg-green-600 text-white rounded hover:bg-green-700"
                            >
                              <Save className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setEditingRemarks(null)}
                              className="p-2 bg-gray-400 text-white rounded hover:bg-gray-500"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start gap-2">
                          <p className="flex-1 text-sm text-gray-600 bg-gray-50 p-2 rounded">
                            {tache.remarques || 'Aucune remarque'}
                          </p>
                          {canEditRemarks && !isSessionClosed && (
                            <button
                              onClick={() => {
                                setEditingRemarks(tache.id);
                                setRemarquesTemp({ ...remarquesTemp, [tache.id]: tache.remarques });
                              }}
                              className="p-2 text-blue-600 hover:bg-blue-50 rounded"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="mt-3">
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        Reporting <span className="text-red-500">*</span>
                        <span className="text-gray-400 font-normal ml-1">(obligatoire pour marquer comme accomplie)</span>
                      </label>
                      <textarea
                        value={reportingTemp[tache.id] !== undefined ? reportingTemp[tache.id] : (tache.reportingtache || '')}
                        onChange={(e) => setReportingTemp({ ...reportingTemp, [tache.id]: e.target.value })}
                        disabled={!canEditRemarks || isSessionClosed}
                        placeholder="Décrivez ce qui a été fait pour cette tâche..."
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-600"
                        rows={2}
                      />
                    </div>
                  </div>
                  <div className="ml-4 flex flex-col gap-2">
                    {canMarkAsComplete && !isSessionClosed && (
                      <button
                        onClick={() => handleMarkComplete(tache)}
                        className="px-4 py-2 rounded-lg font-medium transition-colors bg-green-600 text-white hover:bg-green-700"
                      >
                        <CheckCircle className="inline w-4 h-4 mr-1" />
                        Marquer accomplie
                      </button>
                    )}
                    {!canMarkAsComplete && !isSessionClosed && (
                      <span className="px-4 py-2 rounded-lg font-medium bg-orange-100 text-orange-800">
                        A faire
                      </span>
                    )}
                    {isSessionClosed && (
                      <span className="px-4 py-2 rounded-lg font-medium bg-orange-100 text-orange-800">
                        A faire
                      </span>
                    )}
                    {isHamza && !isSessionClosed && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteTache(tache.id);
                        }}
                        className="px-4 py-2 rounded-lg font-medium transition-colors bg-red-600 text-white hover:bg-red-700"
                      >
                        <Trash2 className="inline w-4 h-4 mr-1" />
                        Supprimer
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {tachesAFaire.length === 0 && (
              <div className="text-center py-8 text-gray-500">
                Aucune tâche à traiter pour la période sélectionnée
              </div>
            )}
          </div>
        )}

        <div
          onClick={() => setShowTachesAccomplies(!showTachesAccomplies)}
          className="flex items-center justify-between p-4 bg-green-50 rounded-lg cursor-pointer hover:bg-green-100 transition-colors"
        >
          <div className="flex items-center gap-3">
            <CheckCircle className="w-5 h-5 text-green-600" />
            <span className="font-semibold text-gray-800">Tâches accomplies</span>
            <span className="px-3 py-1 bg-green-200 text-green-800 rounded-full text-sm font-bold">
              {tachesAccomplies.length}
            </span>
          </div>
          {showTachesAccomplies ? <ChevronUp className="w-5 h-5 text-gray-600" /> : <ChevronDown className="w-5 h-5 text-gray-600" />}
        </div>

        {showTachesAccomplies && (
          <div className="space-y-2 mt-4">
            {tachesAccomplies.map((tache) => (
              <div
                key={tache.id}
                className="bg-white p-4 rounded-lg border-2 border-green-200 bg-green-50"
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <h4 className="font-semibold text-gray-800">{tache.titre}</h4>
                      <span className={`px-2 py-1 rounded text-xs font-medium border ${getImportanceColor(tache.degre_importance)}`}>
                        {tache.degre_importance}
                      </span>
                      <span className="px-2 py-1 rounded text-xs font-medium bg-blue-100 text-blue-800 border border-blue-300">
                        {tache.utilisateur_charge}
                      </span>
                    </div>
                    {tache.description && (
                      <p className="text-sm text-gray-600 mb-2">{tache.description}</p>
                    )}
                    <div className="mt-2 mb-2">
                      <label className="block text-xs font-medium text-gray-700 mb-1">Date à effectuer:</label>
                      {editingDate === tache.id && isHamza && !isSessionClosed ? (
                        <div className="flex gap-2 items-center">
                          <input
                            type="date"
                            value={newDateTemp[tache.id] !== undefined ? newDateTemp[tache.id] : tache.date_effectuer}
                            onChange={(e) => setNewDateTemp({ ...newDateTemp, [tache.id]: e.target.value })}
                            className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                          />
                          <button
                            onClick={() => handleUpdateDate(tache.id)}
                            className="p-2 bg-green-600 text-white rounded hover:bg-green-700"
                          >
                            <Save className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setEditingDate(null)}
                            className="p-2 bg-gray-400 text-white rounded hover:bg-gray-500"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-gray-600 bg-gray-50 px-3 py-2 rounded">
                            <Clock className="inline w-4 h-4 mr-1" />
                            {new Date(tache.date_effectuer).toLocaleDateString('fr-FR')}
                          </span>
                          {isHamza && !isSessionClosed && (
                            <button
                              onClick={() => {
                                setEditingDate(tache.id);
                                setNewDateTemp({ ...newDateTemp, [tache.id]: tache.date_effectuer });
                              }}
                              className="flex items-center gap-1 px-3 py-2 text-blue-600 hover:bg-blue-50 rounded text-sm font-medium"
                            >
                              <RefreshCw className="w-4 h-4" />
                              Relance
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="mt-3">
                      <label className="block text-xs font-medium text-gray-700 mb-1">Remarques:</label>
                      {editingRemarks === tache.id && canEditRemarks && !isSessionClosed ? (
                        <div className="flex gap-2">
                          <textarea
                            value={remarquesTemp[tache.id] !== undefined ? remarquesTemp[tache.id] : tache.remarques}
                            onChange={(e) => setRemarquesTemp({ ...remarquesTemp, [tache.id]: e.target.value })}
                            className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm"
                            rows={2}
                          />
                          <div className="flex flex-col gap-1">
                            <button
                              onClick={() => handleSaveRemarques(tache.id)}
                              className="p-2 bg-green-600 text-white rounded hover:bg-green-700"
                            >
                              <Save className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setEditingRemarks(null)}
                              className="p-2 bg-gray-400 text-white rounded hover:bg-gray-500"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start gap-2">
                          <p className="flex-1 text-sm text-gray-600 bg-white p-2 rounded">
                            {tache.remarques || 'Aucune remarque'}
                          </p>
                          {canEditRemarks && !isSessionClosed && (
                            <button
                              onClick={() => {
                                setEditingRemarks(tache.id);
                                setRemarquesTemp({ ...remarquesTemp, [tache.id]: tache.remarques });
                              }}
                              className="p-2 text-blue-600 hover:bg-blue-50 rounded"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="mt-3">
                      <label className="block text-xs font-medium text-gray-700 mb-1">Reporting :</label>
                      <p className="text-sm text-gray-600 bg-white p-2 rounded">
                        {tache.reportingtache || 'Aucun reporting'}
                      </p>
                    </div>
                  </div>
                  <div className="ml-4 flex flex-col gap-2">
                    {isHamza && !isSessionClosed && (
                      <button
                        onClick={() => handleUpdateStatut(tache.id, 'A faire')}
                        className="px-4 py-2 rounded-lg font-medium transition-colors bg-gray-200 text-gray-700 hover:bg-gray-300"
                      >
                        <AlertCircle className="inline w-4 h-4 mr-1" />
                        Rouvrir
                      </button>
                    )}
                    {!isHamza && !isSessionClosed && (
                      <span className="px-4 py-2 rounded-lg font-medium bg-green-100 text-green-800">
                        <CheckCircle className="inline w-4 h-4 mr-1" />
                        Accomplie
                      </span>
                    )}
                    {isSessionClosed && (
                      <span className="px-4 py-2 rounded-lg font-medium bg-green-100 text-green-800">
                        <CheckCircle className="inline w-4 h-4 mr-1" />
                        Accomplie
                      </span>
                    )}
                    {isHamza && !isSessionClosed && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteTache(tache.id);
                        }}
                        className="px-4 py-2 rounded-lg font-medium transition-colors bg-red-600 text-white hover:bg-red-700"
                      >
                        <Trash2 className="inline w-4 h-4 mr-1" />
                        Supprimer
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {tachesAccomplies.length === 0 && (
              <div className="text-center py-8 text-gray-500">
                Aucune tâche accomplie pour la période sélectionnée
              </div>
            )}
          </div>
        )}
        </div>
        )}
      </div>
    </div>
  );
}
