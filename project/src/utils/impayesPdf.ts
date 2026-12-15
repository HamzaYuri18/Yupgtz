import jsPDF from 'jspdf';

export interface ImpayeCredit {
  id: number;
  numero_contrat?: string | null;
  assure?: string | null;
  branche?: string | null;
  prime?: number | null;
  montant_credit?: number | null;
  paiement?: number | null;
  solde?: number | null;
  date_credit?: string | null;
  date_paiement_prevue?: string | null;
  date_paiement_effectif?: string | null;
  statut?: string | null;
}

export interface ImpayeTotals {
  count: number;
  prime: number;
  comptant: number;
  credit: number;
  paiement: number;
  solde: number;
}

export interface ImpayeClientGroup extends ImpayeTotals {
  key: string;
  client: string;
  credits: ImpayeCredit[];
}

export interface ImpayeYearGroup extends ImpayeTotals {
  year: string;
  clients: ImpayeClientGroup[];
}

export const ANNEE_INCONNUE = 'Sans date';

/** Les dates « AAAA-MM-JJ » sont lues en heure locale pour éviter tout décalage d'un jour. */
const parseDate = (value?: string | null): Date | null => {
  if (!value) return null;
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  return isNaN(date.getTime()) ? null : date;
};

export const formatDateFr = (value?: string | null): string => {
  const date = parseDate(value);
  return date ? date.toLocaleDateString('fr-FR') : '-';
};

/** Séparateur de milliers = espace simple : les espaces fines d'Intl ne sont pas gérées par les polices PDF. */
export const formatDT = (value: number): string => {
  const [entier, decimales] = (value || 0).toFixed(3).split('.');
  return `${entier.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${decimales}`;
};

export const getCreditYear = (credit: ImpayeCredit): string => {
  const date = parseDate(credit.date_credit);
  return date ? String(date.getFullYear()) : ANNEE_INCONNUE;
};

/** Date du dernier paiement, uniquement si un montant a réellement été versé. */
export const getDatePaiement = (credit: ImpayeCredit): string => {
  if (!((credit.paiement || 0) > 0)) return '-';
  const date = formatDateFr(credit.date_paiement_effectif);
  return date === '-' ? 'Inconnue' : date;
};

/** Part de la prime réglée au comptant à la souscription : prime - montant mis en crédit. */
export const getComptant = (credit: ImpayeCredit): number =>
  Math.max(0, (credit.prime || 0) - (credit.montant_credit || 0));

/** Le comptant est encaissé le jour de l'enregistrement du crédit. */
export const getDateComptant = (credit: ImpayeCredit): string =>
  getComptant(credit) >= 0.0005 ? formatDateFr(credit.date_credit) : '-';

export const isCreditEnRetard = (credit: ImpayeCredit): boolean => {
  const echeance = parseDate(credit.date_paiement_prevue);
  if (!echeance) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return echeance < today;
};

export const sumImpayes = (credits: ImpayeCredit[]): ImpayeTotals => ({
  count: credits.length,
  prime: credits.reduce((s, c) => s + (c.prime || 0), 0),
  comptant: credits.reduce((s, c) => s + getComptant(c), 0),
  credit: credits.reduce((s, c) => s + (c.montant_credit || 0), 0),
  paiement: credits.reduce((s, c) => s + (c.paiement || 0), 0),
  solde: credits.reduce((s, c) => s + (c.solde || 0), 0)
});

const clientLabel = (credit: ImpayeCredit): string =>
  (credit.assure || '').trim().replace(/\s+/g, ' ') || 'Client non renseigné';

/** Même client malgré les écarts de casse, d'accents ou d'espaces. */
export const clientKey = (credit: ImpayeCredit): string =>
  clientLabel(credit).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

const groupBy = (credits: ImpayeCredit[], getKey: (c: ImpayeCredit) => string) => {
  const map = new Map<string, ImpayeCredit[]>();
  credits.forEach(c => {
    const key = getKey(c);
    const list = map.get(key);
    if (list) list.push(c); else map.set(key, [c]);
  });
  return map;
};

/** Regroupe les crédits par année (de la plus ancienne à la plus récente), puis par client. */
export const groupImpayes = (credits: ImpayeCredit[]): ImpayeYearGroup[] =>
  [...groupBy(credits, getCreditYear)]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, yearCredits]) => ({
      year,
      ...sumImpayes(yearCredits),
      clients: [...groupBy(yearCredits, clientKey)]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, list]) => ({
          key,
          client: clientLabel(list[0]),
          ...sumImpayes(list),
          credits: [...list].sort(
            (a, b) => (parseDate(a.date_credit)?.getTime() || 0) - (parseDate(b.date_credit)?.getTime() || 0)
          )
        }))
    }));

type RGB = [number, number, number];
const GREEN_DARK: RGB = [13, 71, 45];
const GREEN: RGB = [16, 124, 65];
const GREEN_LIGHT: RGB = [236, 247, 240];
const GREEN_LINE: RGB = [187, 219, 200];
const RED: RGB = [196, 30, 36];
const RED_LIGHT: RGB = [254, 242, 242];
const INK: RGB = [30, 41, 59];
const MUTED: RGB = [100, 116, 139];
const LINE: RGB = [226, 232, 240];
const ZEBRA: RGB = [248, 250, 252];
const WHITE: RGB = [255, 255, 255];

const PAGE_W = 297;
const MARGIN = 15;
const CONTENT_W = PAGE_W - MARGIN * 2;
const RIGHT = PAGE_W - MARGIN;
const BOTTOM = 191;

interface Column { label: string; w: number; align: 'left' | 'right' }

const COLUMNS: Column[] = [
  { label: 'N° Contrat', w: 31, align: 'left' },
  { label: 'Branche', w: 15, align: 'left' },
  { label: 'Date crédit', w: 20, align: 'left' },
  { label: 'Prime (DT)', w: 26, align: 'right' },
  { label: 'Comptant (DT)', w: 26, align: 'right' },
  { label: 'Date comptant', w: 25, align: 'right' },
  { label: 'Crédit (DT)', w: 26, align: 'right' },
  { label: 'Échéance', w: 20, align: 'right' },
  { label: 'Payé (DT)', w: 26, align: 'right' },
  { label: 'Date paiement', w: 25, align: 'right' },
  { label: 'Solde (DT)', w: 27, align: 'right' }
];

const YEAR_COLUMNS: Column[] = [
  { label: 'Année', w: 27, align: 'left' },
  { label: 'Clients', w: 20, align: 'right' },
  { label: 'Crédits', w: 20, align: 'right' },
  { label: 'Prime totale (DT)', w: 35, align: 'right' },
  { label: 'Comptant (DT)', w: 35, align: 'right' },
  { label: 'Montant crédit (DT)', w: 35, align: 'right' },
  { label: 'Payé sur crédit (DT)', w: 35, align: 'right' },
  { label: 'Recouvré', w: 25, align: 'right' },
  { label: 'Solde (DT)', w: 35, align: 'right' }
];

/** Ligne de totaux alignée sur COLUMNS. */
const totalsRow = (t: ImpayeTotals): string[] => [
  '', '', '', formatDT(t.prime), formatDT(t.comptant), '', formatDT(t.credit), '', formatDT(t.paiement), '', formatDT(t.solde)
];

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`;
const taux = (t: ImpayeTotals) => `${(t.credit > 0 ? (t.paiement / t.credit) * 100 : 0).toFixed(1).replace('.', ',')} %`;

export const buildImpayesPdf = (credits: ImpayeCredit[]): jsPDF => {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const years = groupImpayes(credits);
  const total = sumImpayes(credits);
  const nbClients = new Set(credits.map(clientKey)).size;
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
  const cells = (
    columns: Column[],
    values: string[],
    baseline: number,
    style?: (index: number) => void
  ) => {
    let x = MARGIN;
    columns.forEach((col, i) => {
      style?.(i);
      const text = fit(values[i], col.w - 3);
      if (col.align === 'right') doc.text(text, x + col.w - 2, baseline, { align: 'right' });
      else doc.text(text, x + 2, baseline);
      x += col.w;
    });
  };

  const newPage = () => {
    doc.addPage();
    fill(GREEN);
    doc.rect(0, 0, PAGE_W, 3, 'F');
    font(8, MUTED);
    doc.text('État récapitulatif des impayés', MARGIN, 10);
    doc.text(`Édité le ${dateEdition}`, RIGHT, 10, { align: 'right' });
    stroke(LINE);
    doc.line(MARGIN, 12.5, RIGHT, 12.5);
    y = 18;
  };
  const tableHeader = (columns: Column[]) => {
    fill(GREEN_DARK);
    doc.rect(MARGIN, y, CONTENT_W, 7, 'F');
    font(7.5, WHITE, true);
    cells(columns, columns.map(c => c.label), y + 4.7);
    y += 7;
  };

  // En-tête
  fill(GREEN_DARK);
  doc.rect(0, 0, PAGE_W, 36, 'F');
  fill(GREEN);
  doc.rect(0, 36, PAGE_W, 1.6, 'F');
  font(8.5, GREEN_LINE, true);
  doc.text('STAR ASSURANCES', MARGIN, 11);
  font(18, WHITE, true);
  doc.text('État récapitulatif des impayés', MARGIN, 20.5);
  font(9, GREEN_LINE);
  doc.text('Agence Shiri Fares Hamza - Service Recouvrement', MARGIN, 28);
  doc.text("Date d'édition", RIGHT, 20.5, { align: 'right' });
  font(11, WHITE, true);
  doc.text(dateEdition, RIGHT, 28, { align: 'right' });

  // Indicateurs
  y = 45;
  const gap = 4;
  const cardW = (CONTENT_W - gap * 5) / 6;
  const cards: { label: string; value: string; note: string; alert?: boolean }[] = [
    { label: 'Clients concernés', value: String(nbClients), note: plural(total.count, 'crédit') },
    { label: 'Prime totale', value: formatDT(total.prime), note: 'DT' },
    { label: 'Payé au comptant', value: formatDT(total.comptant), note: 'DT' },
    { label: 'Total crédits', value: formatDT(total.credit), note: 'DT' },
    { label: 'Payé sur crédit', value: formatDT(total.paiement), note: `DT - ${taux(total)} recouvré` },
    { label: 'Solde impayé', value: formatDT(total.solde), note: 'DT', alert: true }
  ];
  cards.forEach((card, i) => {
    const x = MARGIN + i * (cardW + gap);
    fill(card.alert ? RED_LIGHT : ZEBRA);
    stroke(card.alert ? RED : LINE, card.alert ? 0.4 : 0.2);
    doc.roundedRect(x, y, cardW, 21, 1.5, 1.5, 'FD');
    font(7.5, card.alert ? RED : MUTED);
    doc.text(card.label, x + 3.5, y + 5.5);
    font(12, card.alert ? RED : INK, true);
    doc.text(fit(card.value, cardW - 6), x + 3.5, y + 12.5);
    font(7, card.alert ? RED : MUTED);
    doc.text(card.note, x + 3.5, y + 17.5);
  });
  y += 30;

  // Synthèse par année
  font(11, INK, true);
  doc.text('Synthèse par année', MARGIN, y);
  y += 3.5;
  tableHeader(YEAR_COLUMNS);
  years.forEach((g, i) => {
    if (y + 7 > BOTTOM) { newPage(); tableHeader(YEAR_COLUMNS); }
    if (i % 2) { fill(ZEBRA); doc.rect(MARGIN, y, CONTENT_W, 7, 'F'); }
    cells(
      YEAR_COLUMNS,
      [g.year, String(g.clients.length), String(g.count), formatDT(g.prime), formatDT(g.comptant), formatDT(g.credit), formatDT(g.paiement), taux(g), formatDT(g.solde)],
      y + 4.7,
      col => font(8.5, col === 8 ? RED : INK, col === 0 || col === 8)
    );
    y += 7;
    stroke(LINE);
    doc.line(MARGIN, y, RIGHT, y);
  });
  y += 11;

  // Détail : année > client > crédits
  years.forEach(group => {
    const yearBand = (suite = false) => {
      fill(GREEN);
      doc.rect(MARGIN, y, CONTENT_W, 9, 'F');
      font(11.5, WHITE, true);
      doc.text(`${group.year === ANNEE_INCONNUE ? group.year : `Année ${group.year}`}${suite ? ' (suite)' : ''}`, MARGIN + 3, y + 6.1);
      if (!suite) {
        font(8.5, WHITE);
        doc.text(
          `${plural(group.clients.length, 'client')}  |  ${plural(group.count, 'crédit')}  |  Solde : ${formatDT(group.solde)} DT`,
          RIGHT - 3, y + 6, { align: 'right' }
        );
      }
      y += 9;
      tableHeader(COLUMNS);
    };

    if (y + 38 > BOTTOM) newPage();
    yearBand();

    group.clients.forEach(client => {
      const clientBand = (suite = false) => {
        fill(GREEN_LIGHT);
        doc.rect(MARGIN, y, CONTENT_W, 7, 'F');
        fill(GREEN);
        doc.rect(MARGIN, y, 1.2, 7, 'F');
        font(8.5, GREEN_DARK, true);
        doc.text(fit(`${client.client}${suite ? ' (suite)' : ''}`, 210), MARGIN + 4, y + 4.8);
        font(7.5, MUTED);
        doc.text(plural(client.count, 'crédit'), RIGHT - 2, y + 4.8, { align: 'right' });
        y += 7;
      };

      if (y + 14 > BOTTOM) { newPage(); yearBand(true); }
      clientBand();

      client.credits.forEach(credit => {
        if (y + 6.5 > BOTTOM) { newPage(); yearBand(true); clientBand(true); }
        const retard = isCreditEnRetard(credit);
        const paye = (credit.paiement || 0) > 0;
        const comptant = getDateComptant(credit) !== '-';
        cells(
          COLUMNS,
          [
            credit.numero_contrat || '-',
            credit.branche || '-',
            formatDateFr(credit.date_credit),
            formatDT(credit.prime || 0),
            formatDT(getComptant(credit)),
            getDateComptant(credit),
            formatDT(credit.montant_credit || 0),
            formatDateFr(credit.date_paiement_prevue),
            formatDT(credit.paiement || 0),
            getDatePaiement(credit),
            formatDT(credit.solde || 0)
          ],
          y + 4.4,
          col => {
            const versement = col === 4 || col === 5 ? comptant : col === 8 || col === 9 ? paye : null;
            if (col === 10) font(8, RED, true);
            else if (col === 7 && retard) font(8, RED);
            else if (versement !== null) font(8, versement ? GREEN : MUTED, versement);
            else font(8, INK);
          }
        );
        y += 6.5;
        stroke(LINE);
        doc.line(MARGIN, y, RIGHT, y);
      });

      if (client.count > 1) {
        if (y + 7 > BOTTOM) { newPage(); yearBand(true); clientBand(true); }
        cells(
          COLUMNS,
          totalsRow(client),
          y + 4.6,
          col => font(8, col === 10 ? RED : INK, true)
        );
        font(8, INK, true);
        doc.text('Sous-total client', MARGIN + 2, y + 4.6);
        y += 7;
      }
    });

    if (y + 8 > BOTTOM) newPage();
    fill(GREEN_LIGHT);
    stroke(GREEN, 0.4);
    doc.rect(MARGIN, y, CONTENT_W, 8, 'F');
    doc.line(MARGIN, y, RIGHT, y);
    cells(
      COLUMNS,
      totalsRow(group),
      y + 5.3,
      col => font(8.5, col === 10 ? RED : GREEN_DARK, true)
    );
    font(8.5, GREEN_DARK, true);
    doc.text(`Total ${group.year}`, MARGIN + 2, y + 5.3);
    y += 16;
  });

  // Total général et règlement restent solidaires sur la même page
  if (y + 68 > BOTTOM) newPage();
  fill(GREEN_DARK);
  doc.roundedRect(MARGIN, y, CONTENT_W, 17, 1.5, 1.5, 'F');
  font(8.5, GREEN_LINE);
  doc.text(`${plural(total.count, 'crédit')}  |  ${plural(nbClients, 'client')}  |  Prime totale : ${formatDT(total.prime)} DT  |  Comptant : ${formatDT(total.comptant)} DT  |  Payé sur crédit : ${formatDT(total.paiement)} DT`, MARGIN + 5, y + 12.3);
  font(11, WHITE, true);
  doc.text('Total général du solde impayé', MARGIN + 5, y + 7);
  font(16, WHITE, true);
  doc.text(`${formatDT(total.solde)} DT`, RIGHT - 5, y + 10.8, { align: 'right' });
  y += 23;

  fill(ZEBRA);
  stroke(GREEN_LINE, 0.3);
  doc.roundedRect(MARGIN, y, CONTENT_W, 45, 1.5, 1.5, 'FD');
  font(10, GREEN_DARK, true);
  doc.text('Cher client,', MARGIN + 5, y + 7);
  font(9, INK);
  doc.text('Nous vous prions de régulariser ces impayés par versement bancaire direct sur notre compte :', MARGIN + 5, y + 13);
  const details: [string, string][] = [
    ['Numéro', '04140222008106615139'],
    ['Titulaire', 'SHIRI FARES HAMZA STAR ASSURANCE'],
    ['Banque', 'ATTIJARI']
  ];
  details.forEach(([label, value], i) => {
    font(8.5, MUTED);
    doc.text(label, MARGIN + 5, y + 20 + i * 5);
    font(i === 0 ? 10 : 9, i === 0 ? RED : INK, true);
    doc.text(value, MARGIN + 25, y + 20 + i * 5);
  });
  font(8.5, INK);
  doc.text("Veuillez présenter l'avis de versement à l'agence ou par email : ShiriFares.Hamza@staragence.com.tn", MARGIN + 5, y + 36);
  font(8.5, GREEN_DARK, true);
  doc.text('Service Recouvrement', MARGIN + 5, y + 41.5);

  // Pied de page numéroté
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    stroke(LINE);
    doc.line(MARGIN, 197, RIGHT, 197);
    font(7.5, MUTED);
    doc.text('STAR ASSURANCES - Agence Shiri Fares Hamza - Service Recouvrement', MARGIN, 202);
    doc.text(`Page ${p} / ${pages}`, RIGHT, 202, { align: 'right' });
  }

  return doc;
};

export const downloadImpayesPdf = (credits: ImpayeCredit[]): string => {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const fileName = `Etat_Impayes_${stamp}.pdf`;
  buildImpayesPdf(credits).save(fileName);
  return fileName;
};
