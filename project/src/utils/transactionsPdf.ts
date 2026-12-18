import jsPDF from 'jspdf';
import { formatDT, formatDateFr } from './impayesPdf';

export interface TransactionPdfRow {
  id: number;
  type: string;
  branche: string;
  numero_contrat: string;
  assure: string;
  prime: number;
  montant: number;
  montant_credit: number | null;
  mode_paiement: string;
  cree_par: string;
  created_at: string;
  date_operation?: string | null;
  retour_type?: string | null;
  /** Ligne saisie à la main pour le relevé, absente de la table rapport. */
  manuel?: boolean;
  /** Libellé saisi avant l'édition, imprimé sous la ligne. */
  libelle?: string;
}

/** Date comptable de l'opération ; à défaut, date de saisie. */
export const getDateOperation = (t: { date_operation?: string | null; created_at: string }): string =>
  formatDateFr(t.date_operation || t.created_at);

/** Paiement de crédit : seul le montant encaissé compte, sa prime n'est pas affichée. */
export const isCreditPayment = (type: string | null | undefined): boolean =>
  (type || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase() === 'paiement credit';

export const START_BALANCE_TYPE = 'Solde de départ';

export const isStartBalance = (type: string | null | undefined): boolean =>
  (type || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase() === 'solde de depart';

/** Pas de prime affichée : paiement de crédit (prime déjà comptée sur le contrat). */
export const hidesPrime = (type: string | null | undefined): boolean => isCreditPayment(type);

/** Pas de montant affiché : le solde de départ s'inscrit dans la colonne Prime. */
export const hidesMontant = (type: string | null | undefined): boolean => isStartBalance(type);

export const sumTransactions = (
  rows: Pick<TransactionPdfRow, 'type' | 'prime' | 'montant' | 'montant_credit'>[]
) => ({
  count: rows.length,
  // Un paiement de crédit reprend une prime déjà comptée sur le contrat : on l'exclut des primes
  primes: rows.reduce((s, t) => s + (hidesPrime(t.type) ? 0 : t.prime || 0), 0),
  montant: rows.reduce((s, t) => s + (hidesMontant(t.type) ? 0 : t.montant || 0), 0),
  credit: rows.reduce((s, t) => s + (t.montant_credit || 0), 0)
});

const clientLabel = (t: TransactionPdfRow) => (t.assure || '').trim().replace(/\s+/g, ' ') || 'Assuré non renseigné';
const normalize = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

const countClients = (rows: TransactionPdfRow[]) => new Set(rows.map(t => normalize(clientLabel(t)))).size;

const time = (t: { date_operation?: string | null; created_at: string }) =>
  new Date(t.date_operation || t.created_at).getTime() || 0;

/** Du plus ancien au plus récent ; à date égale, le solde de départ d'abord, puis l'ordre de saisie. */
const chronological = (rows: TransactionPdfRow[]) =>
  [...rows].sort((a, b) =>
    time(a) - time(b) ||
    Number(isStartBalance(b.type)) - Number(isStartBalance(a.type)) ||
    (new Date(a.created_at).getTime() || 0) - (new Date(b.created_at).getTime() || 0) ||
    (a.id || 0) - (b.id || 0));

/** Suites de lignes consécutives du même assuré, sans casser l'ordre chronologique. */
const groupConsecutiveClients = (rows: TransactionPdfRow[]) => {
  const groups: { client: string; rows: TransactionPdfRow[] }[] = [];
  rows.forEach(t => {
    const last = groups[groups.length - 1];
    if (last && normalize(last.client) === normalize(clientLabel(t))) last.rows.push(t);
    else groups.push({ client: clientLabel(t), rows: [t] });
  });
  return groups;
};

const SANS_DATE = 'Sans date';

/** Année de la date affichée sur la ligne. */
const getYear = (t: TransactionPdfRow) => getDateOperation(t).match(/\d{4}$/)?.[0] ?? SANS_DATE;

/** Années de la plus ancienne à la plus récente, les lignes sans date à la fin. */
const groupByYear = (rows: TransactionPdfRow[]) =>
  [...new Set(rows.map(getYear))].sort().map(year => {
    const list = chronological(rows.filter(t => getYear(t) === year));
    return { label: year === SANS_DATE ? year : `Année ${year}`, rows: list, clientCount: countClients(list), groups: groupConsecutiveClients(list) };
  });

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`;

type RGB = [number, number, number];
const GREEN_DARK: RGB = [13, 71, 45];
const GREEN: RGB = [16, 124, 65];
const GREEN_LIGHT: RGB = [236, 247, 240];
const GREEN_LINE: RGB = [187, 219, 200];
const RED: RGB = [196, 30, 36];
const INK: RGB = [30, 41, 59];
const MUTED: RGB = [100, 116, 139];
const LINE: RGB = [226, 232, 240];
const SURFACE: RGB = [248, 250, 252];
const WHITE: RGB = [255, 255, 255];
const MANUAL: RGB = [255, 247, 230];
const AMBER: RGB = [180, 83, 9];

const PAGE_W = 297;
const MARGIN = 15;
const CONTENT_W = PAGE_W - MARGIN * 2;
const RIGHT = PAGE_W - MARGIN;
const BOTTOM = 191;

interface Column { label: string; w: number; right?: boolean }

const YEAR_COLUMNS: Column[] = [
  { label: 'Année', w: 47 },
  { label: 'Assurés', w: 40, right: true },
  { label: 'Transactions', w: 45, right: true },
  { label: 'Primes (DT)', w: 45, right: true },
  { label: 'Montants (DT)', w: 45, right: true },
  { label: 'Mis en crédit (DT)', w: 45, right: true }
];

const COLUMNS: Column[] = [
  { label: 'Date', w: 22 },
  { label: 'Type', w: 52 },
  { label: 'Branche', w: 17 },
  { label: 'N° Contrat', w: 38 },
  { label: 'Prime (DT)', w: 28, right: true },
  { label: 'Montant (DT)', w: 28, right: true },
  { label: 'Crédit (DT)', w: 28, right: true },
  { label: 'Mode', w: 28 },
  { label: 'Créé par', w: 26 }
];

export const buildTransactionsPdf = (rows: TransactionPdfRow[], critere: string): jsPDF => {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const years = groupByYear(rows);
  const clientCount = countClients(rows);
  const total = sumTransactions(rows);
  const dateEdition = new Date().toLocaleDateString('fr-FR');
  let y = 0;

  const fill = (c: RGB) => doc.setFillColor(...c);
  const stroke = (c: RGB, w = 0.2) => { doc.setDrawColor(...c); doc.setLineWidth(w); };
  const font = (size: number, color: RGB, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  const fit = (text: string, maxW: number): string => {
    if (doc.getTextWidth(text) <= maxW) return text;
    let cut = text;
    while (cut.length > 1 && doc.getTextWidth(`${cut}...`) > maxW) cut = cut.slice(0, -1);
    return `${cut}...`;
  };
  const cells = (values: string[], baseline: number, style?: (index: number) => void, columns = COLUMNS) => {
    let x = MARGIN;
    columns.forEach((col, i) => {
      style?.(i);
      const text = fit(values[i], col.w - 3);
      // La marge après les montants les sépare du mode de paiement
      if (col.right) doc.text(text, x + col.w - 4, baseline, { align: 'right' });
      else doc.text(text, x + 2, baseline);
      x += col.w;
    });
  };
  const tableHeader = (columns = COLUMNS) => {
    fill(GREEN_DARK);
    doc.rect(MARGIN, y, CONTENT_W, 7, 'F');
    font(7.5, WHITE, true);
    cells(columns.map(c => c.label), y + 4.7, undefined, columns);
    y += 7;
  };
  const newPage = (columns = COLUMNS) => {
    doc.addPage();
    fill(GREEN);
    doc.rect(0, 0, PAGE_W, 3, 'F');
    font(8, MUTED);
    doc.text(fit(`Relevé des transactions - ${critere}`, 200), MARGIN, 10);
    doc.text(`Édité le ${dateEdition}`, RIGHT, 10, { align: 'right' });
    stroke(LINE);
    doc.line(MARGIN, 12.5, RIGHT, 12.5);
    y = 18;
    tableHeader(columns);
  };

  // En-tête
  fill(GREEN_DARK);
  doc.rect(0, 0, PAGE_W, 36, 'F');
  fill(GREEN);
  doc.rect(0, 36, PAGE_W, 1.6, 'F');
  font(8.5, GREEN_LINE, true);
  doc.text('STAR ASSURANCES', MARGIN, 11);
  font(18, WHITE, true);
  doc.text('Relevé des transactions', MARGIN, 20.5);
  font(9, GREEN_LINE);
  doc.text(fit(`Agence Shiri Fares Hamza  |  ${critere}  |  ${plural(total.count, 'transaction')}, ${plural(clientCount, 'assuré')}`, 220), MARGIN, 28);
  doc.text("Date d'édition", RIGHT, 20.5, { align: 'right' });
  font(11, WHITE, true);
  doc.text(dateEdition, RIGHT, 28, { align: 'right' });

  // Indicateurs : solde de départ + primes - montants (paiements effectués) = solde à payer
  const soldeDepart = rows.filter(t => isStartBalance(t.type)).reduce((sum, t) => sum + (t.prime || 0), 0);
  const primesHorsSolde = total.primes - soldeDepart;
  const soldeAPayer = soldeDepart + primesHorsSolde - total.montant;
  y = 45;
  const gap = 4;
  const cardW = (CONTENT_W - gap * 3) / 4;
  ([
    ['Solde de départ', soldeDepart, soldeDepart ? 'DT, reporté en début de relevé' : 'DT, aucun solde de départ saisi', false],
    ['Total des primes', primesHorsSolde, 'DT, hors solde de départ et paiements de crédit', false],
    ['Total des montants', total.montant, 'DT, paiements effectués', false],
    [soldeAPayer < 0 ? 'Trop-perçu' : 'Solde à payer', Math.abs(soldeAPayer), 'DT = solde de départ + primes - montants', true]
  ] as [string, number, string, boolean][]).forEach(([label, value, note, highlight], i) => {
    const x = MARGIN + i * (cardW + gap);
    fill(highlight ? GREEN_DARK : SURFACE);
    stroke(highlight ? GREEN_DARK : LINE);
    doc.roundedRect(x, y, cardW, 21, 1.5, 1.5, 'FD');
    font(7.5, highlight ? GREEN_LINE : MUTED, highlight);
    doc.text(label, x + 3.5, y + 5.5);
    font(13, highlight ? WHITE : value < 0 ? RED : INK, true);
    doc.text(fit(formatDT(value), cardW - 6), x + 3.5, y + 12.8);
    font(6.8, highlight ? GREEN_LINE : MUTED);
    doc.text(fit(note, cardW - 6), x + 3.5, y + 17.5);
  });
  y += 29;

  // Synthèse par année, inutile s'il n'y en a qu'une
  if (years.length > 1) {
    font(11, INK, true);
    doc.text('Synthèse par année', MARGIN, y);
    y += 3.5;
    tableHeader(YEAR_COLUMNS);
    years.forEach(year => {
      if (y + 7 > BOTTOM) newPage(YEAR_COLUMNS);
      const s = sumTransactions(year.rows);
      cells(
        [year.label, String(year.clientCount), String(s.count), formatDT(s.primes), formatDT(s.montant), formatDT(s.credit)],
        y + 4.7,
        col => font(8.5, INK, col === 0),
        YEAR_COLUMNS
      );
      y += 7;
      stroke(LINE);
      doc.line(MARGIN, y, RIGHT, y);
    });
    y += 11;
    if (y + 40 > BOTTOM) newPage();
    else {
      font(11, INK, true);
      doc.text('Détail des transactions', MARGIN, y);
      y += 3.5;
      tableHeader();
    }
  } else {
    tableHeader();
  }

  // Détail : année > assuré > transactions
  years.forEach((year, yearIndex) => {
    const yearBand = (suite = false) => {
      fill(GREEN);
      doc.rect(MARGIN, y, CONTENT_W, 8, 'F');
      font(10, WHITE, true);
      doc.text(`${year.label}${suite ? ' (suite)' : ''}`, MARGIN + 3, y + 5.5);
      font(8, WHITE);
      doc.text(`${plural(year.clientCount, 'assuré')}  |  ${plural(year.rows.length, 'transaction')}`, RIGHT - 2, y + 5.5, { align: 'right' });
      y += 8;
    };
    if (yearIndex > 0) y += 5;
    // Année, assuré et première ligne restent ensemble
    if (y + 22 > BOTTOM) newPage();
    yearBand();

    year.groups.forEach(group => {
      const band = (suite = false) => {
        fill(GREEN_LIGHT);
        doc.rect(MARGIN, y, CONTENT_W, 7, 'F');
        fill(GREEN);
        doc.rect(MARGIN, y, 1.2, 7, 'F');
        font(8.5, GREEN_DARK, true);
        doc.text(fit(`${group.client}${suite ? ' (suite)' : ''}`, 205), MARGIN + 4, y + 4.8);
        font(7.5, MUTED);
        doc.text(plural(group.rows.length, 'transaction'), RIGHT - 2, y + 4.8, { align: 'right' });
        y += 7;
      };
      if (y + 14 > BOTTOM) { newPage(); yearBand(true); }
      band();

      group.rows.forEach(t => {
        const libelle = (t.libelle || '').trim();
        font(7.5, MUTED);
        const libLines: string[] = libelle ? doc.splitTextToSize(`Libellé : ${libelle}`, CONTENT_W - 28) : [];
        const h = 6.5 + (libLines.length ? libLines.length * 3.4 + 0.8 : 0);
        if (y + h > BOTTOM) { newPage(); yearBand(true); band(true); }
        const negative = (t.montant || 0) < 0;
        const montantStyle = !hidesMontant(t.type);
        if (t.manuel) {
          fill(MANUAL);
          doc.rect(MARGIN, y, CONTENT_W, h, 'F');
        }
        cells(
          [
            getDateOperation(t),
            `${t.type || '-'}${t.retour_type ? ` (retour ${t.retour_type})` : ''}${t.manuel ? ' *' : ''}`,
            t.branche || '-',
            t.numero_contrat || '-',
            hidesPrime(t.type) ? '-' : formatDT(t.prime),
            hidesMontant(t.type) ? '-' : formatDT(t.montant),
            t.montant_credit ? formatDT(t.montant_credit) : '-',
            t.mode_paiement || '-',
            t.cree_par || '-'
          ],
          y + 4.4,
          col => font(8, col === 5 && montantStyle ? (negative ? RED : GREEN) : col === 4 && (t.prime || 0) < 0 ? RED : INK, (col === 5 && montantStyle) || (col === 4 && isStartBalance(t.type)))
        );
        if (libLines.length) {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(7.5);
          doc.setTextColor(...MUTED);
          doc.text(libLines, MARGIN + 24, y + 9.3);
        }
        y += h;
        stroke(LINE);
        doc.line(MARGIN, y, RIGHT, y);
      });
    });

    if (y + 8 > BOTTOM) { newPage(); yearBand(true); }
    const s = sumTransactions(year.rows);
    fill(GREEN_LINE);
    doc.rect(MARGIN, y, CONTENT_W, 8, 'F');
    cells(['', '', '', '', formatDT(s.primes), formatDT(s.montant), formatDT(s.credit), '', ''], y + 5.3, () => font(8.5, GREEN_DARK, true));
    doc.text(`Total ${year.label.toLowerCase()}`, MARGIN + 3, y + 5.3);
    y += 8;
  });

  if (y + 13 > BOTTOM) newPage();
  y += 3;
  fill(GREEN_DARK);
  doc.rect(MARGIN, y, CONTENT_W, 9, 'F');
  cells(['', '', '', '', formatDT(total.primes), formatDT(total.montant), formatDT(total.credit), '', ''], y + 5.9, () => font(9, WHITE, true));
  doc.text('Total général', MARGIN + 3, y + 5.9);
  y += 9;

  if (rows.some(t => t.manuel)) {
    if (y + 8 > BOTTOM) newPage();
    fill(MANUAL);
    doc.rect(MARGIN, y + 3, 4, 3.2, 'F');
    font(7.5, AMBER);
    doc.text('* Ligne ajoutée manuellement au relevé (solde de départ ou transaction saisie), non enregistrée dans la table rapport.', MARGIN + 6, y + 5.6);
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    stroke(LINE);
    doc.line(MARGIN, 197, RIGHT, 197);
    font(7.5, MUTED);
    doc.text('STAR ASSURANCES - Agence Shiri Fares Hamza', MARGIN, 202);
    doc.text(`Page ${p} / ${pages}`, RIGHT, 202, { align: 'right' });
  }
  return doc;
};

export const downloadTransactionsPdf = (rows: TransactionPdfRow[], critere: string): string => {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const fileName = `Releve_Transactions_${stamp}.pdf`;
  buildTransactionsPdf(rows, critere).save(fileName);
  return fileName;
};

/** Ouvre le relevé dans un nouvel onglet avec la boîte d'impression. Renvoie false si l'onglet est bloqué. */
export const printTransactionsPdf = (rows: TransactionPdfRow[], critere: string): boolean => {
  const doc = buildTransactionsPdf(rows, critere);
  doc.autoPrint();
  const url = URL.createObjectURL(doc.output('blob'));
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
  return !!window.open(url, '_blank');
};
