import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle, X } from 'lucide-react';
import { formatDateFr, formatDT } from '../utils/impayesPdf';
import { markCreditAsPaid, MODES_PAIEMENT, resteAPayer, toLocalISODate, type CreditToPay, type ModePaiement } from '../utils/creditMarkPaid';
import './credits.css';

interface MarkPaidModalProps {
  credit: CreditToPay;
  onClose: () => void;
  onSaved: () => void;
}

const MarkPaidModal: React.FC<MarkPaidModalProps> = ({ credit, onClose, onSaved }) => {
  const reste = resteAPayer(credit);
  const today = toLocalISODate(new Date());
  const [montant, setMontant] = useState(String(reste));
  const [date, setDate] = useState(today);
  const [mode, setMode] = useState<ModePaiement | ''>('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    amountRef.current?.select();
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);

  const amount = Number(montant.trim().replace(',', '.'));
  const validAmount = montant.trim() !== '' && Number.isFinite(amount) && amount <= reste && (amount > 0 || reste === 0) && amount >= 0;
  const nouveauSolde = reste - amount;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!validAmount) {
      setError(amount > reste ? `Le montant dépasse le reste à payer (${formatDT(reste)} DT).` : 'Saisissez un montant supérieur à 0.');
      return;
    }
    if (!date) { setError('Saisissez la date de paiement.'); return; }
    if (date > today) { setError('La date de paiement ne peut pas être dans le futur.'); return; }
    if (!mode) { setError('Choisissez le mode de paiement.'); return; }

    setSaving(true);
    setError('');
    try {
      await markCreditAsPaid(credit, amount, date, mode);
      onSaved();
      onClose();
    } catch (err) {
      setError(`Paiement non enregistré : ${err instanceof Error ? err.message : String(err)}`);
      setSaving(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && !saving) onClose();
    if (e.key !== 'Tab') return;
    const items = dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input');
    if (!items?.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const field = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 transition-shadow focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/25';

  return createPortal(
    <div
      className="cr-fade fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
      onMouseDown={e => { if (e.target === e.currentTarget && !saving) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mark-paid-title"
        onKeyDown={handleKeyDown}
        className="cr-pop flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 bg-emerald-900 px-5 py-4 text-white">
          <div className="min-w-0">
            <h3 id="mark-paid-title" className="text-lg font-bold">Marquer comme payé</h3>
            <p className="truncate text-sm text-emerald-100/80">{credit.assure}</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Fermer" className="rounded-lg p-2 text-emerald-100 transition-colors hover:bg-white/10 disabled:opacity-50">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4 overflow-y-auto p-5">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-slate-50 p-4 text-sm">
            {[
              ['N° contrat', credit.numero_contrat],
              ['Créé le', formatDateFr(credit.created_at)],
              ['Montant du crédit', `${formatDT(credit.montant_credit)} DT`],
              ['Déjà payé', `${formatDT(credit.paiement)} DT`]
            ].map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="break-words font-semibold tabular-nums text-slate-900">{value}</dd>
              </div>
            ))}
          </dl>

          <label className="block text-sm font-medium text-slate-700">
            Montant payé (DT)
            <input ref={amountRef} type="text" inputMode="decimal" value={montant} onChange={e => { setMontant(e.target.value); setError(''); }} className={`${field} mt-1.5 tabular-nums`} />
            <span className={`mt-1 block text-xs font-normal ${validAmount && nouveauSolde > 0 ? 'text-amber-700' : 'text-slate-500'}`}>
              {validAmount
                ? nouveauSolde > 0
                  ? `Il restera ${formatDT(nouveauSolde)} DT : le crédit sera « Payé partiellement ».`
                  : 'Le crédit sera « Payé en total ».'
                : `Reste à payer : ${formatDT(reste)} DT`}
            </span>
          </label>

          <label className="block text-sm font-medium text-slate-700">
            Date de paiement
            <input type="date" value={date} max={today} onChange={e => { setDate(e.target.value); setError(''); }} className={`${field} mt-1.5`} />
          </label>

          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Mode de paiement</legend>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {MODES_PAIEMENT.map(m => (
                <button
                  key={m.value}
                  type="button"
                  aria-pressed={mode === m.value}
                  onClick={() => { setMode(m.value); setError(''); }}
                  className={`rounded-xl border px-2 py-2.5 text-sm font-semibold transition-all active:scale-[0.98] ${
                    mode === m.value ? 'border-emerald-700 bg-emerald-700 text-white shadow' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </fieldset>

          <p className="text-xs text-slate-500">
            Met à jour la liste des crédits seulement. Pour ajouter aussi le paiement au rapport du jour, cliquez plutôt sur la ligne du crédit.
          </p>

          {error && (
            <p role="alert" className="cr-fade flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-sm font-medium text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {error}
            </p>
          )}

          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={saving} className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50">
              Annuler
            </button>
            <button type="submit" disabled={saving} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-emerald-800 active:scale-[0.98] disabled:opacity-60">
              <CheckCircle className="h-4 w-4" />
              {saving ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

export default MarkPaidModal;
