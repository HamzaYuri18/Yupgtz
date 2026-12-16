import { compact, lookalike, normalizeName, withoutPadding } from './transactionSearch';

interface Searchable {
  assure?: string | null;
  numero_contrat?: string | null;
}

/**
 * Nombre de fautes (lettre fausse, oubliée, en trop ou inversée avec sa voisine) entre
 * le mot saisi et le début du texte, ou n'importe quelle partie du texte si `anywhere`.
 */
const countTypos = (typed: string, text: string, anywhere = false): number => {
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: text.length + 1 }, (_, j) => (anywhere ? 0 : j));
  for (let i = 1; i <= typed.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= text.length; j += 1) {
      const same = typed[i - 1] === text[j - 1];
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && typed[i - 1] === text[j - 2] && typed[i - 2] === text[j - 1]) {
        current[j] = Math.min(current[j], beforePrevious[j - 2] + 1);
      }
    }
    beforePrevious = previous;
    previous = current;
  }
  return Math.min(...previous);
};

const tolerance = (word: string) => (word.length < 4 ? 0 : word.length < 8 ? 1 : 2);
const digits = (value: string) => value.replace(/\D/g, '');

const matchesExactly = (row: Searchable, term: string): boolean => {
  const glued = compact(term);
  if (compact(row.numero_contrat).includes(glued) || compact(row.assure).includes(glued)) return true;
  const name = normalizeName(row.assure);
  return normalizeName(term).split(' ').every(word => name.includes(word));
};

const matchesContractWithTypos = (row: Searchable, term: string): boolean => {
  const typed = compact(term);
  const contract = compact(row.numero_contrat);
  if (!contract || typed.length < 5) return false;
  if (withoutPadding(lookalike(contract)) === withoutPadding(lookalike(typed))) return true;
  // Seules les lettres diffèrent
  if (digits(typed).length >= 6 && digits(typed) === digits(contract)) return true;
  return countTypos(typed, contract, true) <= 1;
};

const matchesNameWithTypos = (row: Searchable, term: string): boolean => {
  const name = normalizeName(row.assure);
  if (!name) return false;
  const candidates = [...name.split(' '), name.replace(/ /g, '')];
  return normalizeName(term).split(' ').every(word =>
    name.includes(word) || (tolerance(word) > 0 && candidates.some(c => countTypos(word, c) <= tolerance(word)))
  );
};

/**
 * Prépare la recherche par client ou n° de contrat. Les fautes de frappe ne sont tolérées
 * que si aucune ligne de `rows` ne correspond exactement.
 */
export const createFuzzyMatcher = (rows: Searchable[], term: string): { matches: (row: Searchable) => boolean; approche: boolean } => {
  if (!compact(term)) return { matches: () => true, approche: false };
  if (rows.some(row => matchesExactly(row, term))) return { matches: row => matchesExactly(row, term), approche: false };
  // Un n° de contrat contient des chiffres, un nom non
  const withTypos = /\d/.test(term) ? matchesContractWithTypos : matchesNameWithTypos;
  return { matches: row => withTypos(row, term), approche: true };
};
