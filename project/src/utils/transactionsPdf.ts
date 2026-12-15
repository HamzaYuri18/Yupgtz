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
}

/** Date comptable de l'opération ; à défaut, date de saisie. */
export const getDateOperation = (t: { date_operation?: string | null; created_at: string }): string =>
  formatDateFr(t.date_operation || t.created_at);

export const sumTransactions = (
  rows: Pick<TransactionPdfRow, 'type' | 'prime' | 'montant' | 'montant_credit'>[]
) => ({
  count: rows.length,
  // Un paiement de crédit reprend une prime déjà comptée sur le contrat : on l'exclut des primes
  primes: rows.reduce((s, t) => s + (t.type === 'Paiement Crédit' ? 0 : t.prime || 0), 0),
  montant: rows.reduce((s, t) => s + (t.montant || 0), 0),
  credit: rows.reduce((s, t) => s + (t.montant_credit || 0), 0)
});

const clientLabel = (t: TransactionPdfRow) => (t.assure || '').trim().replace(/\s+/g, ' ') || 'Assuré non renseigné';
const normalize = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

const groupByClient = (rows: TransactionPdfRow[]) => {
  const map = new Map<string, TransactionPdfRow[]>();
  rows.forEach(t => {
    const key = normalize(clientLabel(t));
    const list = map.get(key);
    if (list) list.push(t); else map.set(key, [t]);
  });
  const time = (t: TransactionPdfRow) => new Date(t.date_operation || t.created_at).getTime() || 0;
  return [...map]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, list]) => ({ client: clientLabel(list[0]), rows: [...list].sort((a, b) => time(a) - time(b)) }));
};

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

const PAGE_W = 297;
const MARGIN = 15;
const CONTENT_W = PAGE_W - MARGIN * 2;
const RIGHT = PAGE_W - MARGIN;
const BOTTOM = 191;

const COLUMNS: { label: string; w: number; right?: boolean }[] = [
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
  const groups = groupByClient(rows);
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
  const cells = (values: string[], baseline: number, style?: (index: number) => void) => {
    let x = MARGIN;
    COLUMNS.forEach((col, i) => {
      style?.(i);
      const text = fit(values[i], col.w - 3);
      // La marge après les montants les sépare du mode de paiement
      if (col.right) doc.text(text, x + col.w - 4, baseline, { align: 'right' });
      else doc.text(text, x + 2, baseline);
      x += col.w;
    });
  };
  const tableHeader = () => {
    fill(GREEN_DARK);
    doc.rect(MARGIN, y, CONTENT_W, 7, 'F');
    font(7.5, WHITE, true);
    cells(COLUMNS.map(c => c.label), y + 4.7);
    y += 7;
  };
  const newPage = () => {
    doc.addPage();
    fill(GREEN);
    doc.rect(0, 0, PAGE_W, 3, 'F');
    font(8, MUTED);
    doc.text(fit(`Relevé des transactions - ${critere}`, 200), MARGIN, 10);
    doc.text(`Édité le ${dateEdition}`, RIGHT, 10, { align: 'right' });
    stroke(LINE);
    doc.line(MARGIN, 12.5, RIGHT, 12.5);
    y = 18;
    tableHeader();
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
  doc.text(fit(`Agence Shiri Fares Hamza  |  ${critere}`, 200), MARGIN, 28);
  doc.text("Date d'édition", RIGHT, 20.5, { align: 'right' });
  font(11, WHITE, true);
  doc.text(dateEdition, RIGHT, 28, { align: 'right' });

  // Indicateurs
  y = 45;
  const gap = 4;
  const cardW = (CONTENT_W - gap * 3) / 4;
  [
    ['Transactions', String(total.count), `${groups.length} assuré${groups.length > 1 ? 's' : ''}`],
    ['Total des primes', formatDT(total.primes), 'DT, hors paiements de crédit'],
    ['Total des montants', formatDT(total.montant), 'DT'],
    ['Total mis en crédit', formatDT(total.credit), 'DT']
  ].forEach(([label, value, note], i) => {
    const x = MARGIN + i * (cardW + gap);
    fill(SURFACE);
    stroke(LINE);
    doc.roundedRect(x, y, cardW, 21, 1.5, 1.5, 'FD');
    font(7.5, MUTED);
    doc.text(label, x + 3.5, y + 5.5);
    font(13, INK, true);
    doc.text(fit(value, cardW - 6), x + 3.5, y + 12.8);
    font(7, MUTED);
    doc.text(note, x + 3.5, y + 17.5);
  });
  y += 29;
  tableHeader();

  groups.forEach(group => {
    const band = (suite = false) => {
      fill(GREEN_LIGHT);
      doc.rect(MARGIN, y, CONTENT_W, 7, 'F');
      fill(GREEN);
      doc.rect(MARGIN, y, 1.2, 7, 'F');
      font(8.5, GREEN_DARK, true);
      doc.text(fit(`${group.client}${suite ? ' (suite)' : ''}`, 205), MARGIN + 4, y + 4.8);
      font(7.5, MUTED);
      doc.text(`${group.rows.length} transaction${group.rows.length > 1 ? 's' : ''}`, RIGHT - 2, y + 4.8, { align: 'right' });
      y += 7;
    };
    if (y + 14 > BOTTOM) newPage();
    band();

    group.rows.forEach(t => {
      if (y + 6.5 > BOTTOM) { newPage(); band(true); }
      const negative = (t.montant || 0) < 0;
      cells(
        [
          getDateOperation(t),
          `${t.type || '-'}${t.retour_type ? ` (retour ${t.retour_type})` : ''}`,
          t.branche || '-',
          t.numero_contrat || '-',
          formatDT(t.prime),
          formatDT(t.montant),
          t.montant_credit ? formatDT(t.montant_credit) : '-',
          t.mode_paiement || '-',
          t.cree_par || '-'
        ],
        y + 4.4,
        col => font(8, col === 5 ? (negative ? RED : GREEN) : INK, col === 5)
      );
      y += 6.5;
      stroke(LINE);
      doc.line(MARGIN, y, RIGHT, y);
    });

    if (group.rows.length > 1) {
      if (y + 7 > BOTTOM) { newPage(); band(true); }
      const s = sumTransactions(group.rows);
      cells(['', '', '', '', formatDT(s.primes), formatDT(s.montant), formatDT(s.credit), '', ''], y + 4.6, () => font(8, INK, true));
      doc.text('Sous-total assuré', MARGIN + 2, y + 4.6);
      y += 7;
    }
  });

  if (y + 13 > BOTTOM) newPage();
  y += 3;
  fill(GREEN_DARK);
  doc.rect(MARGIN, y, CONTENT_W, 9, 'F');
  cells(['', '', '', '', formatDT(total.primes), formatDT(total.montant), formatDT(total.credit), '', ''], y + 5.9, () => font(9, WHITE, true));
  doc.text('Total général', MARGIN + 3, y + 5.9);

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
