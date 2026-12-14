import type { jsPDF as JsPdf } from 'jspdf';
import {
  answerText,
  dayLabel,
  formSubtitle,
  gpsText,
  localDateTime,
  mainReview,
  pdfSafeText,
  ROLE_LABEL,
  wasLate,
  type ExportReport,
} from '@site-streak/shared';
import { saveFile } from '../device/files';
import type { Logo } from './logo';
import { photoBytes } from './loadReports';
import { dateOrder } from '../lib/dates';

// Reports as PDFs with the company logo (docs/PLAN.md item 13): one report, or a whole date
// range in one file with a cover page and a list of what's in it. jsPDF is loaded only when
// someone exports, and kept out of the offline cache (vite.config.ts), like ExcelJS.

type Rgb = [number, number, number];
const INK: Rgb = [36, 50, 74];
const MUTED: Rgb = [90, 100, 120];
const LINE: Rgb = [230, 225, 214];
const YELLOW: Rgb = [255, 201, 60];
const YELLOW_DARK: Rgb = [214, 158, 0];
const CORAL_DARK: Rgb = [194, 65, 12];

const PAGE_W = 210;
const PAGE_H = 297;
const M = 15; // margin
const W = PAGE_W - 2 * M;
const BOTTOM = PAGE_H - 18;

export type PdfCompany = { name: string; logo: Logo | null };
type Progress = (text: string) => void;

/** Line height in mm for a font size in points. */
const lh = (pt: number) => pt * 0.3528 * 1.3;

class Writer {
  y = M;
  constructor(
    readonly doc: JsPdf,
    readonly company: PdfCompany,
  ) {}

  font(size: number, style: 'normal' | 'bold' = 'normal', color: Rgb = INK) {
    this.doc.setFont('helvetica', style);
    this.doc.setFontSize(size);
    this.doc.setTextColor(...color);
  }

  /** Wrapped text at the current line; moves down. */
  para(text: string, size: number, style: 'normal' | 'bold' = 'normal', color: Rgb = INK, x = M, width = W) {
    this.font(size, style, color);
    const lines = this.doc.splitTextToSize(pdfSafeText(text), width) as string[];
    for (const line of lines) {
      this.room(lh(size));
      this.doc.text(line, x, this.y, { baseline: 'top' });
      this.y += lh(size);
    }
  }

  /** A new page if `h` mm doesn't fit. Returns whether it turned the page. */
  room(h: number) {
    if (this.y + h <= BOTTOM) return false;
    this.doc.addPage();
    this.y = M;
    this.runningHead();
    return true;
  }

  /** On pages after a report's first: the company name, small, and a thin line. */
  head = '';
  runningHead() {
    this.font(8, 'bold', MUTED);
    this.doc.text(pdfSafeText(this.head), M, this.y, { baseline: 'top' });
    this.y += 5;
    this.rule();
  }

  rule(color: Rgb = LINE, weight = 0.3) {
    this.doc.setDrawColor(...color);
    this.doc.setLineWidth(weight);
    this.doc.line(M, this.y, PAGE_W - M, this.y);
    this.y += 4;
  }

  /** The logo (or the company name) top left, and a yellow bar under it. */
  letterhead(size: 'small' | 'big' = 'small') {
    const maxH = size === 'big' ? 28 : 14;
    const maxW = size === 'big' ? 90 : 55;
    const { logo, name } = this.company;
    let h = 0;
    if (logo) {
      try {
        const p = this.doc.getImageProperties(logo.bytes);
        const scale = Math.min(maxW / p.width, maxH / p.height);
        const w = p.width * scale;
        h = p.height * scale;
        this.doc.addImage(logo.bytes, logo.format, M, this.y, w, h);
        this.font(size === 'big' ? 14 : 10, 'bold');
        this.doc.text(pdfSafeText(name), PAGE_W - M, this.y + h / 2, { align: 'right', baseline: 'middle' });
      } catch {
        h = 0;
      }
    }
    if (h === 0) {
      this.font(size === 'big' ? 24 : 16, 'bold');
      this.doc.text(pdfSafeText(name), M, this.y, { baseline: 'top' });
      h = lh(size === 'big' ? 24 : 16);
    }
    this.y += h + 3;
    this.doc.setFillColor(...YELLOW);
    this.doc.rect(M, this.y, W, 1.2, 'F');
    this.y += 6;
  }

  /** Label over value, in columns. */
  facts(items: [string, string][], columns = 2) {
    const colW = W / columns;
    for (let i = 0; i < items.length; i += columns) {
      const row = items.slice(i, i + columns);
      this.font(10, 'bold');
      const heights = row.map(([, v]) => (this.doc.splitTextToSize(pdfSafeText(v || '–'), colW - 4) as string[]).length);
      const h = lh(7.5) + Math.max(...heights) * lh(10) + 2.5;
      this.room(h);
      row.forEach(([label, value], c) => {
        const x = M + c * colW;
        this.font(7.5, 'bold', MUTED);
        this.doc.text(pdfSafeText(label.toUpperCase()), x, this.y, { baseline: 'top' });
        this.font(10, 'bold');
        this.doc.text(this.doc.splitTextToSize(pdfSafeText(value || '–'), colW - 4) as string[], x, this.y + lh(7.5), { baseline: 'top' });
      });
      this.y += h;
    }
  }

  section(title: string) {
    this.room(14);
    this.y += 2;
    this.font(11, 'bold');
    this.doc.text(pdfSafeText(title), M, this.y, { baseline: 'top' });
    this.y += lh(11) + 1;
    this.rule();
  }

  /** Three stars, filled up to `n`. */
  stars(n: number) {
    this.room(8);
    for (let i = 0; i < 3; i++) {
      const cx = M + 3.5 + i * 8;
      const cy = this.y + 3.2;
      const points: [number, number][] = [];
      for (let k = 0; k < 10; k++) {
        const r = k % 2 === 0 ? 3.4 : 1.45;
        const a = -Math.PI / 2 + (k * Math.PI) / 5;
        points.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
      const rel = points.slice(1).map((p, k) => [p[0] - points[k]![0], p[1] - points[k]![1]]);
      this.doc.setDrawColor(...YELLOW_DARK);
      this.doc.setLineWidth(0.3);
      this.doc.setFillColor(...(i < n ? YELLOW : ([255, 255, 255] as Rgb)));
      this.doc.lines(rel, points[0]![0], points[0]![1], [1, 1], 'FD', true);
    }
    this.font(10, 'bold');
    this.doc.text(`${n} of 3 stars`, M + 27, this.y + 3.2, { baseline: 'middle' });
    this.y += 9;
  }
}

/** Photos three across, each with its time and place under it. */
async function photoGrid(w: Writer, report: ExportReport, ids: string[]) {
  const gap = 4;
  const cell = (W - 2 * gap) / 3;
  const boxH = cell * 0.75;
  const captionH = lh(7) * 2 + 1;
  for (let i = 0; i < ids.length; i += 3) {
    w.room(boxH + captionH + 3);
    const rowY = w.y;
    for (let c = 0; c < 3 && i + c < ids.length; c++) {
      const photo = report.photos.find((p) => p.id === ids[i + c]);
      const x = M + c * (cell + gap);
      w.doc.setFillColor(...LINE);
      w.doc.roundedRect(x, rowY, cell, boxH, 1.5, 1.5, 'F');
      const bytes = photo ? await photoBytes(photo) : null;
      if (bytes) {
        try {
          const p = w.doc.getImageProperties(bytes);
          const scale = Math.min(cell / p.width, boxH / p.height);
          const pw = p.width * scale;
          const ph = p.height * scale;
          w.doc.addImage(bytes, 'JPEG', x + (cell - pw) / 2, rowY + (boxH - ph) / 2, pw, ph, undefined, 'FAST');
        } catch {
          w.font(8, 'bold', MUTED);
          w.doc.text('Photo can’t be shown', x + cell / 2, rowY + boxH / 2, { align: 'center', baseline: 'middle' });
        }
      } else {
        w.font(8, 'bold', MUTED);
        w.doc.text('Photo not uploaded yet', x + cell / 2, rowY + boxH / 2, { align: 'center', baseline: 'middle' });
      }
      if (photo) {
        w.font(7, 'normal', MUTED);
        const lines = [localDateTime(photo.capturedAt, report.timezone), gpsText(photo.gps) || 'No GPS'];
        w.doc.text(lines.map(pdfSafeText), x, rowY + boxH + 1.5, { baseline: 'top' });
      }
    }
    w.y = rowY + boxH + captionH + 3;
  }
}

async function writeReport(w: Writer, r: ExportReport, progress: Progress) {
  const title = r.form?.name ?? r.title;
  w.head = `${w.company.name} · ${title} · ${dayLabel(r.day, dateOrder())}${r.zone ? ` · ${r.zone}` : ''}`;
  w.letterhead();
  w.para(title, 18, 'bold');
  const sub = formSubtitle(r.form);
  if (sub) w.para(sub, 10, 'normal', MUTED);
  w.y += 4;

  const t = (ms: number) => localDateTime(ms, r.timezone);
  const late = wasLate(r);
  w.facts([
    ['Project', r.project],
    ['Zone', r.zone ?? 'Whole project'],
    ['Report for', dayLabel(r.day, dateOrder())],
    ['By', `${r.author.name}${r.author.role ? `, ${ROLE_LABEL[r.author.role]}` : ''}`],
    ['Due', r.dueAt === null ? 'Any time that day' : t(r.dueAt)],
    ['Sent', `${t(r.capturedAt)}${late ? ' (late)' : ''}`],
    ['Received', t(r.syncedAt)],
    ['GPS', gpsText(r.gps) || 'Not recorded'],
  ]);

  w.section('Answers');
  if (!r.form) w.para('Marked as done.', 10);
  for (const f of r.form?.fields ?? []) {
    w.room(lh(8) + lh(11) + 3);
    w.para(f.label, 8, 'bold', MUTED);
    if (f.type === 'photo') {
      const ids = Array.isArray(r.answers[f.id]) ? (r.answers[f.id] as string[]) : [];
      if (ids.length === 0) w.para('No photos', 10, 'normal', MUTED);
      else {
        progress(`Adding photos for ${r.author.name}, ${dayLabel(r.day, dateOrder())}`);
        w.y += 1;
        await photoGrid(w, r, ids);
      }
    } else {
      w.para(answerText(f, r.answers[f.id]), 11);
    }
    w.y += 2.5;
  }

  w.section('Review');
  const review = mainReview(r.reviews);
  if (!review) w.para('Not reviewed.', 10, 'normal', MUTED);
  else {
    w.stars(review.stars);
    w.para(`${review.by}, ${t(review.at)}`, 9, 'normal', MUTED);
    if (review.comment) w.para(`“${review.comment}”`, 11);
    const others = r.reviews.filter((x) => x !== review);
    for (const o of others) {
      w.y += 2;
      w.para(`Also checked by ${o.by}${o.crossSite ? ' (cross-site)' : ''}: ${o.stars} of 3 stars${o.comment ? `, “${o.comment}”` : ''}`, 9, 'normal', MUTED);
    }
  }
}

/** Page numbers and the "made with" line on every page. */
function footers(doc: JsPdf, company: string) {
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(pdfSafeText(`${company} · made with Site Streak`), M, PAGE_H - 10);
    doc.text(`Page ${i} of ${n}`, PAGE_W - M, PAGE_H - 10, { align: 'right' });
  }
}

async function newDoc(title: string, company: string) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: pdfSafeText(title), author: pdfSafeText(company), creator: 'Site Streak' });
  return doc;
}

/** One report, on its own. */
export async function saveReportPdf(report: ExportReport, company: PdfCompany, fileName: string, progress: Progress) {
  const doc = await newDoc(report.form?.name ?? report.title, company.name);
  await writeReport(new Writer(doc, company), report, progress);
  footers(doc, company.name);
  saveFile(doc.output('blob'), `${fileName}.pdf`);
}

/** Many reports in one file: a cover with what's in it, then each report from a new page. */
export async function saveReportsPdf(reports: ExportReport[], company: PdfCompany, cover: { title: string; lines: string[] }, fileName: string, progress: Progress) {
  const doc = await newDoc(cover.title, company.name);
  const w = new Writer(doc, company);
  w.letterhead('big');
  w.y += 6;
  w.para(cover.title, 24, 'bold');
  for (const line of cover.lines) w.para(line, 11, 'normal', MUTED);
  w.y += 6;

  // What's in it.
  w.head = `${company.name} · ${cover.title}`;
  w.section(`${reports.length} report${reports.length === 1 ? '' : 's'}`);
  const cols: [string, number][] = [['Day', 26], ['Form', 52], ['Zone', 34], ['By', 46], ['Stars', 22]];
  const row = (cells: string[], style: 'normal' | 'bold', color: Rgb) => {
    w.room(lh(9));
    w.font(9, style, color);
    let x = M;
    cells.forEach((c, i) => {
      const width = cols[i]![1];
      const text = pdfSafeText(c);
      const fitted = (doc.splitTextToSize(text, width - 2) as string[])[0] ?? '';
      doc.text(fitted, x, w.y, { baseline: 'top' });
      x += width;
    });
    w.y += lh(9);
  };
  row(cols.map(([h]) => h), 'bold', MUTED);
  for (const r of reports) {
    const review = mainReview(r.reviews);
    row([r.day, r.form?.name ?? r.title, r.zone ?? 'Whole project', r.author.name, review ? `${review.stars} of 3` : '–'], 'normal', wasLate(r) ? CORAL_DARK : INK);
  }
  if (reports.some(wasLate)) {
    w.y += 2;
    w.para('Reports in orange were sent after they were due.', 8, 'normal', CORAL_DARK);
  }

  for (let i = 0; i < reports.length; i++) {
    progress(`Writing report ${i + 1} of ${reports.length}`);
    doc.addPage();
    w.y = M;
    await writeReport(w, reports[i]!, progress);
  }
  footers(doc, company.name);
  saveFile(doc.output('blob'), `${fileName}.pdf`);
}
