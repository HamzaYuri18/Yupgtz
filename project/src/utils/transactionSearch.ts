import { supabase } from '../lib/supabase';

const PAGE_SIZE = 1000;

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export type SearchMode = 'contrat' | 'assure';

const normalizeName = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Ignore espaces, tirets, barres obliques et caractères invisibles. */
const compact = (value: unknown): string => normalizeName(value).replace(/ /g, '');

const distance = (a: string, b: string): number => {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j];
      row[j] = a[i - 1] === b[j - 1] ? diagonal : Math.min(row[j - 1], current, diagonal) + 1;
      diagonal = current;
    }
  }
  return row[b.length];
};

const matchesContract = (row: Row, term: string): boolean => {
  const wanted = compact(term);
  return wanted !== '' && compact(row.numero_contrat).includes(wanted);
};

/** Tous les mots saisis doivent être présents, quel que soit leur ordre. */
const matchesName = (row: Row, term: string, approximate: boolean): boolean => {
  const words = normalizeName(term).split(' ').filter(Boolean);
  if (!words.length) return false;
  return [row.assure, row.client].some(name => {
    const normalized = normalizeName(name);
    if (!normalized) return false;
    if (normalized.replace(/ /g, '').includes(words.join(''))) return true;
    const parts = normalized.split(' ');
    return words.every(word => {
      if (normalized.includes(word)) return true;
      const tolerance = !approximate || word.length < 4 ? 0 : word.length < 7 ? 1 : 2;
      return tolerance > 0 && parts.some(part => distance(part, word) <= tolerance);
    });
  });
};

const filterRows = (rows: Row[], mode: SearchMode, term: string): Row[] => {
  if (mode === 'contrat') return rows.filter(r => matchesContract(r, term));
  const exact = rows.filter(r => matchesName(r, term, false));
  return exact.length ? exact : rows.filter(r => matchesName(r, term, true));
};

const fetchAll = async (table: string): Promise<Row[]> => {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    // Tri sur l'id, unique : un tri sur la seule date peut sauter des lignes d'une page à l'autre
    const { data, error } = await supabase.from(table).select('*').order('id', { ascending: false }).range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
};

// Tables d'origine, consultées pour les contrats absents de « rapport »
const SOURCES = [
  { table: 'affaire', type: 'Affaire', label: 'Affaires' },
  { table: 'terme', type: 'Terme', label: 'Termes' },
  { table: 'Avenant_Changement_véhicule', type: 'Avenant', label: 'Avenants' },
  { table: 'encaissement_autre_code', type: 'Encaissement pour autre code', label: 'Encaissements autre code' },
  { table: 'liste_credits', type: 'Crédit', label: 'Liste des crédits' }
];

const toTransaction = (row: Row, source: (typeof SOURCES)[number], id: number): Row => {
  const prime = Number(row.prime) || 0;
  const credit = Number(row.montant_credit ?? row.Credit) || 0;
  const date = row.created_at || row.date_paiement || null;
  return {
    id,
    type: source.type,
    branche: row.branche || '',
    numero_contrat: row.numero_contrat || '',
    prime,
    montant: prime - credit,
    montant_credit: credit || null,
    assure: row.assure || '',
    mode_paiement: row.mode_paiement || '',
    type_paiement: row.type_paiement || (credit ? 'Crédit' : 'Au comptant'),
    date_paiement_prevue: row.date_paiement_prevue || (source.type === 'Affaire' && credit ? row.date_paiement : null) || null,
    cree_par: row.cree_par || '',
    created_at: date,
    date_operation: date ? String(date).slice(0, 10) : null,
    echeance: row.echeance || undefined,
    retour_type: row.Retour || null,
    prime_avant_retour: row['Prime avant retour'] || null,
    numero_attestation: row['Numero Attestation'] || (row.numatt ? String(row.numatt) : null),
    origine: source.label
  };
};

export interface SearchOutcome<T> {
  rows: T[];
  /** Critère réellement utilisé : l'autre est essayé si le premier ne donne rien. */
  mode: SearchMode;
  /** Tables d'origine qui n'ont pas pu être lues. */
  indisponibles: string[];
}

export const findTransactions = async (mode: SearchMode, term: string): Promise<SearchOutcome<Row>> => {
  const [rapport, ...sources] = await Promise.all([
    fetchAll('rapport'),
    ...SOURCES.map(s =>
      fetchAll(s.table).catch(err => {
        console.warn(`Recherche de transactions : lecture de ${s.table} impossible`, err);
        return null;
      })
    )
  ]);

  // Une ligne n'est ajoutée que si son contrat est totalement absent de « rapport » : aucun doublon
  const known = new Set(rapport.map(r => compact(r.numero_contrat)));
  const extra: Row[] = [];
  sources.forEach((rows, i) => {
    const added = (rows || []).filter(r => compact(r.numero_contrat) && !known.has(compact(r.numero_contrat)));
    added.forEach(r => extra.push(toTransaction(r, SOURCES[i], -(extra.length + 1))));
    added.forEach(r => known.add(compact(r.numero_contrat)));
  });

  const all = [...rapport, ...extra];
  const other: SearchMode = mode === 'contrat' ? 'assure' : 'contrat';
  let used = mode;
  let rows = filterRows(all, mode, term);
  if (!rows.length) {
    const fallback = filterRows(all, other, term);
    if (fallback.length) { rows = fallback; used = other; }
  }
  rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return { rows, mode: used, indisponibles: SOURCES.filter((_, i) => sources[i] === null).map(s => s.label) };
};
