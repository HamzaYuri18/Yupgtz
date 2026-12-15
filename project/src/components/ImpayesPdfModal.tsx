import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Check, ChevronDown, Download, FileText, X } from 'lucide-react';
import AnimatedNumber from './AnimatedNumber';
import {
  ANNEE_INCONNUE,
  clientKey,
  downloadImpayesPdf,
  formatDateFr,
  formatDT,
  getComptant,
  getCreditYear,
  getDateComptant,
  getDatePaiement,
  groupImpayes,
  isCreditEnRetard,
  sumImpayes,
  type ImpayeCredit
} from '../utils/impayesPdf';
import './credits.css';

interface ImpayesPdfModalProps {
  credits: ImpayeCredit[];
  onClose: () => void;
}

type Phase = 'apercu' | 'generation' | 'termine' | 'erreur';

const ImpayesPdfModal: React.FC<ImpayesPdfModalProps> = ({ credits, onClose }) => {
  const [phase, setPhase] = useState<Phase>('apercu');
  const [excludedYears, setExcludedYears] = useState<Set<string>>(new Set());
  const [openClients, setOpenClients] = useState<Set<string>>(new Set());
  const [fileName, setFileName] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const busy = phase === 'generation';

  const allYears = useMemo(() => groupImpayes(credits), [credits]);
  const included = useMemo(
    () => credits.filter(c => !excludedYears.has(getCreditYear(c))),
    [credits, excludedYears]
  );
  const groups = allYears.filter(g => !excludedYears.has(g.year));
  const total = sumImpayes(included);
  const nbClients = new Set(included.map(clientKey)).size;
  const taux = total.credit > 0 ? (total.paiement / total.credit) * 100 : 0;

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);

  // Le bouton actif disparaît à chaque étape : on garde le focus dans la fenêtre
  useEffect(() => {
    dialogRef.current?.focus();
  }, [phase]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && !busy) onClose();
    if (e.key !== 'Tab') return;
    const items = [...(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') || [])];
    if (items.length === 0) {
      e.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const toggle = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, key: string) =>
    setter(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });

  const handleDownload = async () => {
    setPhase('generation');
    // Laisse l'animation s'afficher avant le calcul du PDF, qui bloque le navigateur
    await new Promise(resolve => setTimeout(resolve, 900));
    try {
      setFileName(downloadImpayesPdf(included));
      setPhase('termine');
    } catch (error) {
      console.error('Erreur lors de la génération du PDF des impayés:', error);
      setPhase('erreur');
    }
  };

  const kpis = [
    { label: 'Clients', value: nbClients, decimals: 0, color: 'text-slate-900' },
    { label: 'Prime totale (DT)', value: total.prime, decimals: 3, color: 'text-slate-900' },
    { label: 'Payé au comptant (DT)', value: total.comptant, decimals: 3, color: 'text-emerald-700' },
    { label: 'Total crédits (DT)', value: total.credit, decimals: 3, color: 'text-slate-900' },
    { label: 'Payé sur crédit (DT)', value: total.paiement, decimals: 3, color: 'text-emerald-700' },
    { label: 'Solde impayé (DT)', value: total.solde, decimals: 3, color: 'text-red-700' }
  ];

  return createPortal(
    <div
      className="cr-fade fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
      onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="impayes-title"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className="cr-pop flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl outline-none"
      >
        <div className="flex items-center gap-4 bg-emerald-900 px-5 py-4 text-white sm:px-6">
          <FileText className="h-7 w-7 shrink-0 text-emerald-300" />
          <div className="min-w-0 flex-1">
            <h2 id="impayes-title" className="text-lg font-bold">État des impayés</h2>
            {phase === 'apercu' && (
              <p className="text-sm text-emerald-100/80">Vérifiez le contenu avant de télécharger le PDF</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Fermer"
            className="rounded-lg p-2 text-emerald-100 transition-colors hover:bg-white/10 disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {phase === 'apercu' ? (
          <>
            <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                {kpis.map((kpi, i) => (
                  <div key={kpi.label} className="cr-rise" style={{ animationDelay: `${80 + i * 60}ms` }}>
                    <dt className="text-xs text-slate-500">{kpi.label}</dt>
                    <dd className={`mt-0.5 text-xl font-bold ${kpi.color}`}>
                      <AnimatedNumber value={kpi.value} decimals={kpi.decimals} />
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="mt-4 flex items-center gap-3">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="cr-grow h-full rounded-full bg-emerald-600 transition-[width] duration-500"
                    style={{ width: `${Math.min(taux, 100)}%` }}
                  />
                </div>
                <span className="text-xs font-medium tabular-nums text-slate-600">{taux.toFixed(1).replace('.', ',')} % du crédit recouvré</span>
              </div>

              {allYears.length > 1 && (
                <div className="mt-5 flex flex-wrap items-center gap-2">
                  <span className="mr-1 text-sm text-slate-600">Années à inclure</span>
                  {allYears.map(g => {
                    const active = !excludedYears.has(g.year);
                    return (
                      <button
                        key={g.year}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggle(setExcludedYears, g.year)}
                        className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium transition-colors ${
                          active
                            ? 'border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800'
                            : 'border-slate-300 bg-white text-slate-500 hover:border-slate-400'
                        }`}
                      >
                        {active && <Check className="h-3.5 w-3.5" />}
                        {g.year}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="mt-5 space-y-5">
                {groups.length === 0 && (
                  <p className="py-8 text-center text-sm text-slate-500">
                    Sélectionnez au moins une année pour générer le document.
                  </p>
                )}
                {groups.map((group, gi) => (
                  <section key={group.year} className="cr-rise" style={{ animationDelay: `${Math.min(gi, 5) * 70 + 180}ms` }}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b-2 border-emerald-700 pb-1.5">
                      <h3 className="font-bold text-emerald-900">
                        {group.year === ANNEE_INCONNUE ? group.year : `Année ${group.year}`}
                        <span className="ml-2 text-xs font-normal text-slate-500">
                          {group.clients.length} client{group.clients.length > 1 ? 's' : ''}, {group.count} crédit{group.count > 1 ? 's' : ''}
                        </span>
                      </h3>
                      <span className="text-sm font-bold tabular-nums text-red-700">{formatDT(group.solde)} DT</span>
                    </div>
                    <ul className="divide-y divide-slate-100">
                      {group.clients.map(client => {
                        const key = `${group.year}|${client.key}`;
                        const open = openClients.has(key);
                        return (
                          <li key={key}>
                            <button
                              type="button"
                              aria-expanded={open}
                              onClick={() => toggle(setOpenClients, key)}
                              className="flex w-full items-center gap-2 py-2.5 pl-1 text-left text-sm transition-colors hover:bg-slate-50"
                            >
                              <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-300 ${open ? '' : '-rotate-90'}`} />
                              <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{client.client}</span>
                              <span className="hidden text-xs text-slate-500 sm:inline">
                                {client.count} crédit{client.count > 1 ? 's' : ''}
                              </span>
                              <span className="w-28 text-right font-semibold tabular-nums text-slate-900">{formatDT(client.solde)}</span>
                            </button>
                            <div className="cr-collapse" data-open={open}>
                              <div>
                                <div className="overflow-x-auto pb-3 pl-7">
                                  <table className="w-full min-w-[820px] text-xs">
                                    <thead>
                                      <tr className="text-left text-slate-500">
                                        <th className="py-1 font-medium">N° contrat</th>
                                        <th className="py-1 text-right font-medium">Prime totale</th>
                                        <th className="py-1 text-right font-medium">Comptant</th>
                                        <th className="py-1 text-right font-medium">Date comptant</th>
                                        <th className="py-1 text-right font-medium">Crédit</th>
                                        <th className="py-1 text-right font-medium">Échéance</th>
                                        <th className="py-1 text-right font-medium">Payé</th>
                                        <th className="py-1 text-right font-medium">Date paiement</th>
                                        <th className="py-1 text-right font-medium">Solde</th>
                                      </tr>
                                    </thead>
                                    <tbody className="tabular-nums text-slate-700">
                                      {client.credits.map(c => {
                                        const paid = (c.paiement || 0) > 0;
                                        const dateComptant = getDateComptant(c);
                                        const comptantClass = dateComptant === '-' ? 'text-slate-400' : 'font-medium text-emerald-700';
                                        return (
                                          <tr key={c.id} className="border-t border-slate-100">
                                            <td className="py-1.5">{c.numero_contrat || '-'}</td>
                                            <td className="py-1.5 text-right font-medium text-slate-900">{formatDT(c.prime || 0)}</td>
                                            <td className={`py-1.5 text-right ${comptantClass}`}>{formatDT(getComptant(c))}</td>
                                            <td className={`py-1.5 text-right ${comptantClass}`}>{dateComptant}</td>
                                            <td className="py-1.5 text-right">{formatDT(c.montant_credit || 0)}</td>
                                            <td className={`py-1.5 text-right ${isCreditEnRetard(c) ? 'font-medium text-red-700' : ''}`}>
                                              {formatDateFr(c.date_paiement_prevue)}
                                            </td>
                                            <td className={`py-1.5 text-right ${paid ? 'font-medium text-emerald-700' : ''}`}>{formatDT(c.paiement || 0)}</td>
                                            <td className={`py-1.5 text-right ${paid ? 'font-medium text-emerald-700' : 'text-slate-400'}`}>{getDatePaiement(c)}</td>
                                            <td className="py-1.5 text-right font-semibold text-red-700">{formatDT(c.solde || 0)}</td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-6">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleDownload}
                disabled={included.length === 0}
                className="flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition-all hover:bg-emerald-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                Télécharger le PDF ({included.length})
              </button>
            </div>
          </>
        ) : (
          <div className="flex min-h-[340px] flex-col items-center justify-center px-6 py-12 text-center" role="status">
            {phase === 'generation' && (
              <div className="cr-fade flex flex-col items-center">
                <div className="relative h-20 w-16 overflow-hidden rounded-lg border-2 border-emerald-700 bg-white p-2.5">
                  <div className="space-y-2">
                    {[100, 70, 90, 60, 80].map((w, i) => (
                      <div key={i} className="h-1 rounded bg-slate-200" style={{ width: `${w}%` }} />
                    ))}
                  </div>
                  <div className="cr-scan absolute inset-x-0 top-1 h-3 border-b-2 border-emerald-500 bg-emerald-400/20" />
                </div>
                <p className="mt-6 font-semibold text-slate-900">Préparation du document</p>
                <p className="mt-1 text-sm text-slate-500">
                  {included.length} crédit{included.length > 1 ? 's' : ''}, {nbClients} client{nbClients > 1 ? 's' : ''}
                </p>
                <div className="mt-5 h-1.5 w-56 overflow-hidden rounded-full bg-slate-100">
                  <div className="cr-sweep h-full w-2/5 rounded-full bg-emerald-600" />
                </div>
              </div>
            )}
            {phase === 'termine' && (
              <div className="cr-pop flex flex-col items-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-700">
                  <svg className="h-8 w-8 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
                    <path className="cr-check" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <p className="mt-5 text-lg font-bold text-slate-900">PDF téléchargé</p>
                <p className="mt-1 break-all text-sm text-slate-500">{fileName}</p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={() => setPhase('apercu')} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100">
                    Revenir à l'aperçu
                  </button>
                  <button type="button" onClick={onClose} className="rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800">
                    Terminer
                  </button>
                </div>
              </div>
            )}
            {phase === 'erreur' && (
              <div className="cr-pop flex flex-col items-center">
                <AlertCircle className="h-14 w-14 text-red-600" />
                <p className="mt-4 text-lg font-bold text-slate-900">Le PDF n'a pas pu être généré</p>
                <p className="mt-1 text-sm text-slate-500">Vos crédits ne sont pas modifiés. Réessayez depuis l'aperçu.</p>
                <button type="button" onClick={() => setPhase('apercu')} className="mt-6 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-700">
                  Revenir à l'aperçu
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export default ImpayesPdfModal;
