import React, { useEffect, useRef, useState } from 'react';
import { Landmark, PenLine, X } from 'lucide-react';
import { hidesPrime, START_BALANCE_TYPE, type TransactionPdfRow } from '../utils/transactionsPdf';

export type Nature = 'solde' | 'transaction';

interface ManualTransactionFormProps {
  /** Valeurs proposées : assuré et contrat de la recherche, date du solde, utilisateur connecté. */
  defaults: { assure: string; numero_contrat: string; date: string; cree_par: string };
  typeOptions: string[];
  onAdd: (row: TransactionPdfRow) => void;
  onClose: () => void;
}

/** Types proposés pour une transaction manuelle ; « Autre » permet d'en saisir un. */
const BASE_TYPES = ['Terme', 'Affaire', 'Avenant', 'Paiement Crédit', 'Encaissement pour autre code', 'Ristourne', 'Sinistre', 'Dépense', 'Recette', 'Recette Exceptionnelle'];
const OTHER = '__autre__';

const BRANCHES = ['Auto', 'Vie', 'Santé', 'IRDS', 'Financier'];
const MODES = ['Espece', 'Cheque', 'Carte Bancaire', 'Banque', 'Virement'];

/** Accepte « 1 250,500 » comme « 1250.500 » ; null si la saisie n'est pas un nombre. */
const parseAmount = (value: string): number | null => {
  const clean = value.replace(/\s/g, '').replace(',', '.');
  if (clean === '') return null;
  return /^-?\d*\.?\d+$/.test(clean) ? Number(clean) : null;
};

let nextId = -1;

/** Saisie d'une ligne ajoutée au relevé PDF uniquement : rien n'est écrit dans la base. */
const ManualTransactionForm: React.FC<ManualTransactionFormProps> = ({ defaults, typeOptions, onAdd, onClose }) => {
  const [nature, setNature] = useState<Nature>('solde');
  const [form, setForm] = useState({
    date: defaults.date,
    type: 'Terme',
    autreType: '',
    libelle: '',
    branche: '',
    numero_contrat: defaults.numero_contrat,
    assure: defaults.assure,
    prime: '',
    montant: '',
    montant_credit: '',
    mode_paiement: '',
    cree_par: defaults.cree_par
  });
  const [error, setError] = useState('');
  const firstField = useRef<HTMLInputElement>(null);

  useEffect(() => { firstField.current?.focus(); }, []);

  const set = (field: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm(f => ({ ...f, [field]: e.target.value }));

  const solde = nature === 'solde';
  const types = [...new Set([...BASE_TYPES, ...typeOptions])];
  const typeChoisi = form.type === OTHER ? form.autreType.trim() : form.type;
  // Solde de départ : un seul montant, inscrit dans la colonne Prime. Paiement de crédit : pas de prime.
  const sansPrime = solde || hidesPrime(typeChoisi);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const montant = parseAmount(form.montant);
    const prime = sansPrime ? 0 : parseAmount(form.prime);
    const credit = parseAmount(form.montant_credit);
    if (!form.date) return setError('Indiquez la date.');
    if (!solde && !typeChoisi) return setError('Indiquez le type de transaction.');
    if (montant === null) return setError(solde ? 'Indiquez le montant du solde de départ.' : 'Indiquez le montant.');
    if (!sansPrime && form.prime.trim() !== '' && prime === null) return setError('La prime doit être un nombre.');
    if (form.montant_credit.trim() !== '' && credit === null) return setError('Le montant mis en crédit doit être un nombre.');
    onAdd({
      id: nextId--,
      manuel: true,
      type: solde ? START_BALANCE_TYPE : typeChoisi,
      libelle: form.libelle.trim() || undefined,
      branche: form.branche,
      numero_contrat: form.numero_contrat.trim(),
      assure: form.assure.trim(),
      prime: solde ? montant : prime || 0,
      montant: solde ? 0 : montant,
      montant_credit: credit || null,
      mode_paiement: form.mode_paiement,
      cree_par: form.cree_par.trim(),
      date_operation: form.date,
      created_at: `${form.date}T00:00:00`
    });
  };

  const label = 'mb-1 block text-xs font-semibold text-slate-600';
  const input = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20';

  return (
    <div
      className="cr-fade absolute inset-0 z-20 flex items-center justify-center bg-slate-950/50 p-3 sm:p-6"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <form
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="manual-title"
        className="cr-pop flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 bg-gradient-to-br from-emerald-950 to-emerald-800 px-5 py-4 text-white">
          <div>
            <h4 id="manual-title" className="text-base font-bold">Ajouter une ligne au PDF</h4>
            <p className="text-sm text-emerald-100/80">Incluse dans le relevé téléchargé ou imprimé, sans être enregistrée dans la base.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-lg p-2 text-emerald-100 transition-colors hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4">
          <div className="mb-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
            {([['solde', 'Solde de départ', Landmark], ['transaction', 'Transaction manuelle', PenLine]] as const).map(([value, text, Icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={nature === value}
                onClick={() => { setNature(value); setError(''); }}
                className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-all duration-300 ${
                  nature === value ? 'bg-white text-emerald-900 shadow' : 'text-slate-600 hover:bg-white/60'
                }`}
              >
                <Icon className="h-4 w-4" />
                {text}
              </button>
            ))}
          </div>

          <div key={nature} className="cr-fade grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="mt-date" className={label}>Date *</label>
              <input ref={firstField} id="mt-date" type="date" value={form.date} onChange={set('date')} className={input} />
            </div>
            {solde ? (
              <div className="hidden sm:block" aria-hidden="true" />
            ) : (
              <div>
                <label htmlFor="mt-type" className={label}>Type *</label>
                <select id="mt-type" value={form.type} onChange={set('type')} className={input}>
                  {types.map(t => <option key={t} value={t}>{t}</option>)}
                  <option value={OTHER}>Autre…</option>
                </select>
              </div>
            )}
            {!solde && form.type === OTHER && (
              <div className="cr-fade sm:col-span-2">
                <label htmlFor="mt-autre" className={label}>Préciser le type *</label>
                <input id="mt-autre" value={form.autreType} onChange={set('autreType')} placeholder="Ex. : Encaissement manuel" className={input} />
              </div>
            )}
            <div>
              <label htmlFor="mt-assure" className={label}>Assuré</label>
              <input id="mt-assure" value={form.assure} onChange={set('assure')} className={input} />
            </div>
            <div>
              <label htmlFor="mt-contrat" className={label}>N° contrat</label>
              <input id="mt-contrat" value={form.numero_contrat} onChange={set('numero_contrat')} className={input} />
            </div>
            <div>
              <label htmlFor="mt-branche" className={label}>Branche</label>
              <select id="mt-branche" value={form.branche} onChange={set('branche')} className={input}>
                <option value="">-</option>
                {BRANCHES.map(b => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="mt-montant" className={label}>{solde ? 'Solde de départ (DT) *' : 'Montant (DT) *'}</label>
              <input id="mt-montant" type="text" inputMode="decimal" placeholder="0,000" value={form.montant} onChange={set('montant')} className={input} />
            </div>
            {sansPrime ? (
              <div className="flex items-end pb-2 text-xs text-slate-500">
                {solde
                  ? 'Inscrit dans la colonne Prime du PDF ; la colonne Montant reste vide.'
                  : 'Montant inscrit dans la colonne Montant du PDF ; la colonne Prime reste vide.'}
              </div>
            ) : (
              <div>
                <label htmlFor="mt-prime" className={label}>Prime (DT)</label>
                <input id="mt-prime" type="text" inputMode="decimal" placeholder="0,000" value={form.prime} onChange={set('prime')} className={input} />
              </div>
            )}
            <div>
              <label htmlFor="mt-credit" className={label}>Montant mis en crédit (DT)</label>
              <input id="mt-credit" type="text" inputMode="decimal" placeholder="0,000" value={form.montant_credit} onChange={set('montant_credit')} className={input} />
            </div>
            <div>
              <label htmlFor="mt-mode" className={label}>Mode de paiement</label>
              <select id="mt-mode" value={form.mode_paiement} onChange={set('mode_paiement')} className={input}>
                <option value="">-</option>
                {MODES.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="mt-auteur" className={label}>Créé par</label>
              <input id="mt-auteur" value={form.cree_par} onChange={set('cree_par')} className={input} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="mt-libelle" className={label}>Libellé</label>
              <input id="mt-libelle" value={form.libelle} onChange={set('libelle')} placeholder="Texte imprimé sous la ligne dans le PDF" className={input} />
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            {solde
              ? 'Le solde de départ est placé à sa date, avant les transactions du même jour. Un montant négatif est accepté.'
              : 'La ligne prend sa place dans l’ordre chronologique du relevé.'}
          </p>
        </div>

        {error && (
          <p role="alert" className="cr-fade border-t border-red-100 bg-red-50 px-5 py-2.5 text-sm font-medium text-red-700">{error}</p>
        )}
        <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
            Annuler
          </button>
          <button type="submit" className="rounded-xl bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800">
            Ajouter au PDF
          </button>
        </div>
      </form>
    </div>
  );
};

export default ManualTransactionForm;
