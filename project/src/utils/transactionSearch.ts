import { supabase } from '../lib/supabase';

const PAGE_SIZE = 1000;

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export type SearchMode = 'contrat' | 'assure';

export const normalizeName = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Ignore espaces, tirets, barres obliques et caractères invisibles. */
export const compact = (value: unknown): string => normalizeName(value).replace(/ /g, '');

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

/** Confond O et 0, I, L et 1, souvent échangés à la saisie. */
export const lookalike = (value: unknown): string => compact(value).replace(/o/g, '0').replace(/[il]/g, '1');

/** Ignore les zéros de remplissage : CI0111N00002464 = CI111N2464. */
export const withoutPadding = (value: unknown): string => compact(value).replace(/([a-z])0+(?=\d)/g, '$1');

/** Numéro exact d'abord ; à défaut seulement, les écritures voisines du même numéro. */
const filterByContract = (rows: Row[], term: string): { rows: Row[]; approche: boolean } => {
  const wanted = compact(term);
  if (!wanted) return { rows: [], approche: false };
  const exact = rows.filter(r => compact(r.numero_contrat).includes(wanted));
  if (exact.length) return { rows: exact, approche: false };
  const close = rows.filter(r =>
    compact(r.numero_contrat) !== '' &&
    (withoutPadding(lookalike(r.numero_contrat)) === withoutPadding(lookalike(term)) || withoutPadding(r.numero_contrat) === withoutPadding(term))
  );
  return { rows: close, approche: close.length > 0 };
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

const filterRows = (rows: Row[], mode: SearchMode, term: string): { rows: Row[]; approche: boolean } => {
  if (mode === 'contrat') return filterByContract(rows, term);
  const exact = rows.filter(r => matchesName(r, term, false));
  return { rows: exact.length ? exact : rows.filter(r => matchesName(r, term, true)), approche: false };
};

const fetchRapport = async (): Promise<Row[]> => {
  const rows: Row[] = [];
  for (;;) {
    const from = rows.length;
    // Tri sur l'id, unique : un tri sur la seule date peut sauter des lignes d'une page à l'autre
    const { data, error } = await supabase.from('rapport').select('*').order('id', { ascending: false }).range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    // Le serveur peut plafonner les pages sous PAGE_SIZE : seule une page vide marque la fin
    if (!data?.length) return rows;
  }
};

export interface SearchOutcome<T> {
  rows: T[];
  /** Critère réellement utilisé : l'autre est essayé si le premier ne donne rien. */
  mode: SearchMode;
  /** Numéro exact introuvable : les lignes portent une écriture voisine. */
  approche: boolean;
  /** Nombre de lignes lues dans « rapport ». */
  parcourues: number;
}

/** Cherche dans la table « rapport » uniquement. */
export const findTransactions = async (mode: SearchMode, term: string): Promise<SearchOutcome<Row>> => {
  const rapport = await fetchRapport();
  const other: SearchMode = mode === 'contrat' ? 'assure' : 'contrat';
  let used = mode;
  let found = filterRows(rapport, mode, term);
  if (!found.rows.length) {
    const fallback = filterRows(rapport, other, term);
    if (fallback.rows.length) { found = fallback; used = other; }
  }
  const rows = [...found.rows].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return { rows, mode: used, approche: found.approche, parcourues: rapport.length };
};
