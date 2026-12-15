import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle, ChevronDown, Download, FileSpreadsheet, Hash, Printer, Search, User, X } from 'lucide-react';
import AnimatedNumber from './AnimatedNumber';
import { formatDateFr, formatDT } from '../utils/impayesPdf';
import {
  downloadTransactionsPdf,
  getDateOperation,
  printTransactionsPdf,
  sumTransactions,
  type TransactionPdfRow
} from '../utils/transactionsPdf';
import type { ContractTrace, SearchMode, SearchOutcome } from '../utils/transactionSearch';
import './credits.css';

export type SearchType = SearchMode;

export interface SearchTransaction extends TransactionPdfRow {
  type_paiement: string;
  date_paiement_prevue: string | null;
  echeance?: string;
  prime_avant_retour?: number | null;
  numero_sinistre?: string | null;
  numero_attestation?: string | null;
  /** Table d'origine lorsque le contrat est absent du rapport. */
  origine?: string;
}

interface TransactionSearchModalProps<T extends SearchTransaction> {
  /** Seul Hamza choisit les transactions ; les autres éditent le résultat complet. */
  canSelect: boolean;
  typeColors: Record<string, string>;
  onSearch: (type: SearchType, term: string) => Promise<SearchOutcome<T>>;
  onExportExcel: (rows: T[]) => void;
  onClose: () => void;
}

const TransactionSearchModal = <T extends SearchTransaction>({
  canSelect, typeColors, onSearch, onExportExcel, onClose
}: TransactionSearchModalProps<T>) => {
  const [searchType, setSearchType] = useState<SearchType>('assure');
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<T[] | null>(null);
  const [traces, setTraces] = useState<ContractTrace[]>([]);
  const [critere, setCritere] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [openRows, setOpenRows] = useState<Set<number>>(new Set());
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    inputRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);

  const rows = results || [];
  const chosen = canSelect ? rows.filter(t => selected.has(t.id)) : rows;
  const totals = sumTransactions(chosen);
  const allSelected = rows.length > 0 && chosen.length === rows.length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = term.trim();
    if (!value) {
      setNotice({ ok: false, text: searchType === 'contrat' ? 'Saisissez un numéro de contrat.' : "Saisissez le nom d'un assuré." });
      return;
    }
    setSearching(true);
    setNotice(null);
    try {
      const { rows: data, mode, approche, traces: found, indisponibles } = await onSearch(searchType, value);
      if (indisponibles.length) {
        setNotice({ ok: false, text: `Résultat peut-être incomplet, lecture impossible : ${indisponibles.join(', ')}.` });
      } else if (approche) {
        setNotice({ ok: false, text: 'Numéro exact introuvable. Voici les contrats dont le numéro est presque identique, à vérifier.' });
      }
      setTraces(found);
      setSearchType(mode);
      setResults(data);
      setSelected(new Set(data.map(t => t.id)));
      setOpenRows(new Set());
      setCritere(`${mode === 'contrat' ? 'Contrat' : 'Assuré'} : ${value}`);
    } catch (err) {
      setNotice({ ok: false, text: `La recherche a échoué : ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setSearching(false);
    }
  };

  const toggle = (setter: React.Dispatch<React.SetStateAction<Set<number>>>, id: number) =>
    setter(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  const runPdf = (action: 'download' | 'print') => {
    try {
      if (action === 'download') {
        setNotice({ ok: true, text: `${downloadTransactionsPdf(chosen, critere)} téléchargé.` });
      } else if (printTransactionsPdf(chosen, critere)) {
        setNotice({ ok: true, text: "Le relevé est ouvert dans un nouvel onglet, prêt à imprimer." });
      } else {
        setNotice({ ok: false, text: "L'onglet d'impression a été bloqué. Autorisez les fenêtres pop-up pour ce site, puis réessayez." });
      }
    } catch (err) {
      console.error('Erreur PDF transactions:', err);
      setNotice({ ok: false, text: "Le PDF n'a pas pu être généré. Réessayez." });
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    if (e.key !== 'Tab') return;
    // Le focus clavier reste dans la fenêtre
    const items = dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input');
    if (!items?.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const details = (t: T): [string, string][] => [
    ['Date de saisie', t.created_at ? new Date(t.created_at).toLocaleString('fr-FR') : '-'],
    ['Type de paiement', t.type_paiement || '-'],
    ['Montant mis en crédit', t.montant_credit ? `${formatDT(t.montant_credit)} DT` : '-'],
    ['Paiement prévu le', formatDateFr(t.date_paiement_prevue)],
    ['Échéance du contrat', formatDateFr(t.echeance)],
    ['N° attestation', t.numero_attestation || '-'],
    ...(t.retour_type ? [['Retour', t.retour_type], ['Prime avant retour', t.prime_avant_retour ? `${formatDT(t.prime_avant_retour)} DT` : '-']] as [string, string][] : []),
    ...(t.numero_sinistre ? [['N° sinistre', t.numero_sinistre]] as [string, string][] : []),
    t.origine ? ['Origine', `${t.origine} (absent du rapport)`] : ['Référence', `#${t.id}`]
  ];

  const secondary = 'flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-all hover:bg-slate-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50';

  return createPortal(
    <div
      className="cr-fade fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="search-title"
        onKeyDown={handleKeyDown}
        className="cr-pop flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <div className="bg-emerald-900 px-5 py-4 text-white sm:px-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 id="search-title" className="text-lg font-bold">Rechercher une transaction</h3>
              <p className="text-sm text-emerald-100/80">
                {canSelect ? 'Choisissez les lignes à télécharger ou à imprimer' : 'Toutes les opérations d’un assuré ou d’un contrat'}
              </p>
            </div>
            <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-lg p-2 text-emerald-100 transition-colors hover:bg-white/10">
              <X className="h-5 w-5" />
            </button>
          </div>
          <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-2 sm:flex-row">
            <div className="flex shrink-0 rounded-xl bg-black/25 p-1">
              {([['assure', 'Nom assuré', User], ['contrat', 'N° contrat', Hash]] as const).map(([type, label, Icon]) => (
                <button
                  key={type}
                  type="button"
                  aria-pressed={searchType === type}
                  onClick={() => { setSearchType(type); inputRef.current?.focus(); }}
                  className={`flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-semibold transition-all duration-300 ${
                    searchType === type ? 'bg-white text-emerald-900 shadow' : 'text-emerald-50 hover:bg-white/10'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              ))}
            </div>
            <input
              ref={inputRef}
              type="text"
              value={term}
              onChange={e => setTerm(e.target.value)}
              aria-label={searchType === 'contrat' ? 'Numéro de contrat' : "Nom de l'assuré"}
              placeholder={searchType === 'contrat' ? 'Numéro de contrat, complet ou partiel' : "Nom de l'assuré"}
              className="min-w-0 flex-1 rounded-xl border-0 bg-white px-4 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-300"
            />
            <button
              type="submit"
              disabled={searching}
              className="flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-emerald-950 transition-all hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-60"
            >
              <Search className="h-4 w-4" />
              {searching ? 'Recherche...' : 'Rechercher'}
            </button>
          </form>
        </div>

        {notice && (
          <p
            role="status"
            className={`cr-fade flex items-center gap-2 px-5 py-2.5 text-sm font-medium sm:px-6 ${notice.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}
          >
            {notice.ok ? <CheckCircle className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
            {notice.text}
          </p>
        )}

        <div className="min-h-[240px] flex-1 overflow-auto">
          {searching ? (
            <div className="space-y-2 p-5 sm:p-6" role="status">
              <span className="sr-only">Recherche en cours</span>
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100" style={{ animationDelay: `${i * 80}ms` }} />
              ))}
            </div>
          ) : rows.length === 0 && traces.length > 0 ? (
            <div className="cr-fade p-5 sm:p-6">
              <h4 className="font-semibold text-slate-900">Aucun encaissement, mais le contrat existe dans l’application</h4>
              <p className="mt-1 text-sm text-slate-600">{critere}. Ces lignes ne sont pas des transactions : elles ne figurent pas dans le PDF.</p>
              <ul className="mt-4 divide-y divide-slate-200 rounded-xl border border-slate-200">
                {traces.map((t, i) => (
                  <li key={i} className="cr-rise flex flex-wrap items-start justify-between gap-x-6 gap-y-1 px-4 py-3" style={{ animationDelay: `${Math.min(i, 15) * 25}ms` }}>
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{t.origine}</p>
                      <p className="text-sm text-slate-700">{t.numero_contrat}{t.assure && `, ${t.assure}`}</p>
                      {t.detail && <p className="text-sm text-slate-500">{t.detail}</p>}
                    </div>
                    <div className="text-sm sm:text-right">
                      {t.montant != null && <p className="font-semibold tabular-nums text-slate-900">{formatDT(Number(t.montant))} DT</p>}
                      <p className="text-slate-500">{t.libelleDate} : {formatDateFr(t.date)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : rows.length === 0 ? (
            <div className="cr-fade flex flex-col items-center px-6 py-16 text-center text-slate-500">
              <Search className="mb-3 h-9 w-9 text-slate-300" />
              {results
                ? (
                  <>
                    <p>Aucune transaction trouvée pour <strong className="text-slate-700">{critere}</strong>.</p>
                    <p className="mt-1 text-sm">Ni les encaissements, ni les termes importés, avenants, prolongations, ristournes, chèques et suppressions ne contiennent cette recherche.</p>
                  </>
                )
                : <p>Saisissez un nom d’assuré ou un numéro de contrat pour afficher ses transactions.</p>}
            </div>
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-4 px-5 py-4 sm:grid-cols-4 sm:px-6">
                {[
                  { label: canSelect ? `Sélectionnées sur ${rows.length}` : 'Transactions', value: totals.count, decimals: 0 },
                  { label: 'Primes, hors paiements crédit (DT)', value: totals.primes, decimals: 3 },
                  { label: 'Montants (DT)', value: totals.montant, decimals: 3 },
                  { label: 'Mis en crédit (DT)', value: totals.credit, decimals: 3 }
                ].map((k, i) => (
                  <div key={k.label} className="cr-rise" style={{ animationDelay: `${i * 60}ms` }}>
                    <dt className="text-xs text-slate-500">{k.label}</dt>
                    <dd className="mt-0.5 text-lg font-bold text-slate-900"><AnimatedNumber value={k.value} decimals={k.decimals} /></dd>
                  </div>
                ))}
              </dl>
              <table className="w-full min-w-[900px] text-sm">
                <thead>
                  <tr className="text-xs text-slate-600 [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:border-y [&>th]:border-slate-200 [&>th]:bg-slate-50 [&>th]:px-3 [&>th]:py-2.5 [&>th]:font-semibold">
                    {canSelect && (
                      <th className="w-11 text-center">
                        <input
                          type="checkbox"
                          aria-label="Tout sélectionner"
                          checked={allSelected}
                          onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map(t => t.id)))}
                          className="h-4 w-4 cursor-pointer accent-emerald-700"
                        />
                      </th>
                    )}
                    <th className="text-left">Date</th>
                    <th className="text-left">Type</th>
                    <th className="text-left">N° contrat</th>
                    <th className="text-left">Assuré</th>
                    <th className="text-left">Branche</th>
                    <th className="text-right">Prime (DT)</th>
                    <th className="text-right">Montant (DT)</th>
                    <th className="text-left">Mode</th>
                    <th className="text-left">Créé par</th>
                    <th className="w-12"><span className="sr-only">Détails</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((t, i) => {
                    const open = openRows.has(t.id);
                    return (
                      <React.Fragment key={t.id}>
                        <tr
                          onClick={() => toggle(setOpenRows, t.id)}
                          className={`cursor-pointer border-b border-slate-100 transition-colors ${i < 15 ? 'cr-rise' : ''} ${
                            canSelect && selected.has(t.id) ? 'bg-emerald-50/70 hover:bg-emerald-100/70' : 'hover:bg-slate-50'
                          }`}
                          style={i < 15 ? { animationDelay: `${i * 25}ms` } : undefined}
                        >
                          {canSelect && (
                            <td className="px-3 py-2.5 text-center" onClick={e => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                aria-label={`Sélectionner la transaction ${t.id}`}
                                checked={selected.has(t.id)}
                                onChange={() => toggle(setSelected, t.id)}
                                className="h-4 w-4 cursor-pointer accent-emerald-700"
                              />
                            </td>
                          )}
                          <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-slate-600">{getDateOperation(t)}</td>
                          <td className="px-3 py-2.5">
                            <span className={`whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium ${typeColors[t.type] || 'border-gray-200 bg-gray-100 text-gray-700'}`}>
                              {t.type}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 font-medium tabular-nums text-slate-900">{t.numero_contrat || '-'}</td>
                          <td className="max-w-[200px] truncate px-3 py-2.5 text-slate-700" title={t.assure}>{t.assure || '-'}</td>
                          <td className="px-3 py-2.5 text-slate-600">{t.branche || '-'}</td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right font-medium tabular-nums text-slate-900">{formatDT(t.prime)}</td>
                          <td className={`whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums ${(t.montant || 0) < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{formatDT(t.montant)}</td>
                          <td className="px-3 py-2.5 text-slate-600">{t.mode_paiement || '-'}</td>
                          <td className="px-3 py-2.5 text-slate-600">{t.cree_par || '-'}</td>
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              aria-expanded={open}
                              aria-label={open ? 'Masquer les détails' : 'Afficher les détails'}
                              onClick={e => { e.stopPropagation(); toggle(setOpenRows, t.id); }}
                              className="rounded-md p-1 text-slate-500 hover:bg-slate-200"
                            >
                              <ChevronDown className={`h-4 w-4 transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
                            </button>
                          </td>
                        </tr>
                        {open && (
                          <tr className="border-b border-slate-200 bg-slate-50">
                            <td colSpan={canSelect ? 11 : 10} className="px-6 py-4">
                              <dl className="cr-rise grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-4">
                                {details(t).map(([label, value]) => (
                                  <div key={label}>
                                    <dt className="text-xs text-slate-500">{label}</dt>
                                    <dd className="font-medium text-slate-800">{value}</dd>
                                  </div>
                                ))}
                              </dl>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}
        </div>

        {rows.length > 0 && !searching && (
          <div className="flex flex-col gap-2 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-6">
            {canSelect && chosen.length === 0 && (
              <p className="text-sm text-slate-500 sm:mr-auto">Cochez au moins une transaction.</p>
            )}
            <button type="button" onClick={() => onExportExcel(chosen)} disabled={chosen.length === 0} className={secondary}>
              <FileSpreadsheet className="h-4 w-4" />
              Excel
            </button>
            <button type="button" onClick={() => runPdf('print')} disabled={chosen.length === 0} className={secondary}>
              <Printer className="h-4 w-4" />
              Imprimer
            </button>
            <button
              type="button"
              onClick={() => runPdf('download')}
              disabled={chosen.length === 0}
              className="flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition-all hover:bg-emerald-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              Télécharger le PDF ({chosen.length})
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export default TransactionSearchModal;
