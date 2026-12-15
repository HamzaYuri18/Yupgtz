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

/** Confond O et 0, I, L et 1, souvent échangés à la saisie. */
const lookalike = (value: unknown): string => compact(value).replace(/o/g, '0').replace(/[il]/g, '1');

/** Ignore les zéros de remplissage : CI0111N00002464 = CI111N2464. */
const withoutPadding = (value: unknown): string => compact(value).replace(/([a-z])0+(?=\d)/g, '$1');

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

const fetchAll = async (table: string): Promise<Row[]> => {
  const rows: Row[] = [];
  for (let from = 0; ; from = rows.length) {
    // Tri sur l'id, unique : un tri sur la seule date peut sauter des lignes d'une page à l'autre
    const { data, error } = await supabase.from(table).select('*').order('id', { ascending: false }).range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    // Le serveur peut plafonner les pages sous PAGE_SIZE : seule une page vide marque la fin
    if (!data?.length) return rows;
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

/** Présence d'un contrat dans l'application, hors transactions encaissées. */
export interface ContractTrace {
  origine: string;
  numero_contrat: string;
  assure: string;
  montant: number | null;
  date: string | null;
  libelleDate: string;
  detail: string;
}

const MOIS: string[][] = [
  ['janvier'], ['fevrier', 'fvrier'], ['mars'], ['avril'], ['mai'], ['juin'],
  ['juillet'], ['aout', 'aot'], ['septembre'], ['octobre'], ['novembre'], ['decembre', 'dcembre']
];

interface TraceSource {
  table: string;
  contrat: string;
  nom: string;
  origine: string;
  toTrace: (row: Row) => Pick<ContractTrace, 'montant' | 'date' | 'libelleDate' | 'detail'>;
}

const TRACE_SOURCES: TraceSource[] = [
  {
    table: 'reporting_suppression', contrat: 'numero_contrat', nom: 'assure', origine: 'Transaction supprimée',
    toTrace: r => ({
      montant: r.prime, date: r.supprime_le, libelleDate: 'Supprimée le',
      detail: [r.type, r.supprime_par && `par ${r.supprime_par}`, r.motif_suppression && `motif : ${r.motif_suppression}`].filter(Boolean).join(', ')
    })
  },
  {
    table: 'AvenantPDF', contrat: 'numContrat', nom: 'souscripteur', origine: 'Avenant PDF',
    toTrace: r => ({ montant: r.primeEmise, date: r.Date, libelleDate: 'Date', detail: r['Statut de paiement'] || 'Statut de paiement non renseigné' })
  },
  {
    table: 'prolongation', contrat: 'numero_contrat', nom: 'assure', origine: 'Prolongation',
    toTrace: r => ({ montant: r.prime, date: r.date_echeance, libelleDate: 'Échéance', detail: r.statut || '' })
  },
  {
    table: 'ristournes', contrat: 'numero_contrat', nom: 'client', origine: 'Ristourne',
    toTrace: r => ({ montant: r.montant_ristourne, date: r.date_ristourne, libelleDate: 'Date', detail: r.type_paiement || '' })
  },
  {
    table: 'Cheques', contrat: 'Numero_Contrat', nom: 'Assure', origine: 'Chèque',
    toTrace: r => ({
      montant: r.Montant, date: r['Date_Encaissement_prévue'], libelleDate: 'Encaissement prévu',
      detail: [r.Numero_Cheque && `n° ${r.Numero_Cheque}`, r.Statut].filter(Boolean).join(', ')
    })
  },
  {
    table: 'recettes_exceptionnelles', contrat: 'Numero_Contrat', nom: 'Assure', origine: 'Recette exceptionnelle',
    toTrace: r => ({ montant: r.montant, date: r.date_recette, libelleDate: 'Date', detail: r.type_recette || '' })
  }
];

/** Échéances importées chaque mois : des 24 mois passés aux 3 prochains. */
const monthlySources = (): TraceSource[] => {
  const now = new Date();
  return Array.from({ length: 28 }, (_, i) => new Date(now.getFullYear(), now.getMonth() + 3 - i, 1)).flatMap(d =>
    MOIS[d.getMonth()].map(mois => ({
      table: `table_terme_${mois}_${d.getFullYear()}`, contrat: 'numero_contrat', nom: 'assure',
      origine: `Terme importé (${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()})`,
      toTrace: (r: Row) => ({ montant: r.prime, date: r.echeance, libelleDate: 'Échéance', detail: 'Aucun encaissement enregistré' })
    }))
  );
};

/** Une table par fichier IRDS importé, listées dans « irds_imports ». */
const irdsSources = async (): Promise<TraceSource[]> => {
  const { data, error } = await supabase.from('irds_imports').select('nom_fichier, table_name');
  if (error) return [];
  return (data || []).map(f => ({
    table: f.table_name, contrat: 'police', nom: 'souscripteur', origine: `Import IRDS (${f.nom_fichier})`,
    toTrace: (r: Row) => ({ montant: r.montant_ttc, date: r.date_echeance, libelleDate: 'Échéance', detail: 'Aucun encaissement enregistré' })
  }));
};

const TABLE_ABSENTE = ['42P01', 'PGRST205'];

const findTraces = async (mode: SearchMode, term: string): Promise<{ traces: ContractTrace[]; indisponibles: string[] }> => {
  // Le serveur présélectionne sur la partie la plus distinctive, le filtre précis se fait ici
  const groups = term.match(/\d+/g)?.map(g => g.replace(/^0+/, '')) ?? [];
  const words = term.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const needle = [...(mode === 'contrat' ? groups : words)].sort((a, b) => b.length - a.length)[0] ?? '';
  if (needle.length < 3) return { traces: [], indisponibles: [] };

  const indisponibles = new Set<string>();
  const lists = await Promise.all([...TRACE_SOURCES, ...monthlySources(), ...(await irdsSources())].map(async source => {
    const { data, error } = await supabase.from(source.table).select('*')
      .ilike(mode === 'contrat' ? source.contrat : source.nom, `%${needle}%`).limit(PAGE_SIZE);
    if (error) {
      if (!TABLE_ABSENTE.includes(error.code)) indisponibles.add(source.origine);
      return [];
    }
    const rows = (data || []).map((r: Row) => ({
      numero_contrat: String(r[source.contrat] ?? ''), assure: String(r[source.nom] ?? ''), origine: source.origine, ...source.toTrace(r)
    }));
    return filterRows(rows, mode, term).rows as ContractTrace[];
  }));
  return { traces: lists.flat(), indisponibles: [...indisponibles] };
};

export interface SearchOutcome<T> {
  rows: T[];
  /** Critère réellement utilisé : l'autre est essayé si le premier ne donne rien. */
  mode: SearchMode;
  /** Numéro exact introuvable : les lignes portent une écriture voisine. */
  approche: boolean;
  /** Sans aucune transaction : autres endroits où le contrat figure. */
  traces: ContractTrace[];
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
  let found = filterRows(all, mode, term);
  if (!found.rows.length) {
    const fallback = filterRows(all, other, term);
    if (fallback.rows.length) { found = fallback; used = other; }
  }
  const { rows, approche } = found;
  rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const indisponibles = SOURCES.filter((_, i) => sources[i] === null).map(s => s.label);

  let traces: ContractTrace[] = [];
  if (!rows.length) {
    // Un critère mal choisi ne doit pas masquer le contrat : un numéro contient des chiffres, un nom non
    used = /\d/.test(term) ? 'contrat' : 'assure';
    const extraSearch = await findTraces(used, term);
    traces = extraSearch.traces;
    indisponibles.push(...extraSearch.indisponibles);
  }
  return { rows, mode: used, approche, traces, indisponibles };
};
