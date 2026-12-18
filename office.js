// Offline Office files for the AI: Excel spreadsheets, Word documents and PowerPoint slides.
const path = require('path');
const fsp = require('fs').promises;

const cellVal = (v) => (typeof v === 'string' && /^=/.test(v) ? { formula: v.slice(1) } : v);
async function createSpreadsheet({ sheets }, file) {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook(); wb.creator = 'Local LLM Studio';
  for (const [i, sh] of (sheets || []).entries()) {
    const ws = wb.addWorksheet(String(sh.name || `Sheet${i + 1}`).slice(0, 31));
    const rows = sh.rows || [];
    rows.forEach((r) => ws.addRow((Array.isArray(r) ? r : Object.values(r)).map(cellVal)));
    if (sh.header !== false && rows.length) { ws.getRow(1).font = { bold: true }; ws.views = [{ state: 'frozen', ySplit: 1 }]; }
    ws.columns.forEach((c) => { let w = 8; c.eachCell({ includeEmpty: false }, (cell) => { w = Math.max(w, Math.min(60, String(cell.value && cell.value.formula ? cell.value.formula : cell.value ?? '').length + 2)); }); c.width = w; });
  }
  if (!wb.worksheets.length) wb.addWorksheet('Sheet1');
  await wb.xlsx.writeFile(file);
  return `Spreadsheet saved to ${file} (${wb.worksheets.map((w) => `${w.name}: ${w.rowCount} rows`).join(', ')})`;
}
async function readSpreadsheet(file, maxRows = 200) {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  if (/\.csv$/i.test(file)) await wb.csv.readFile(file); else await wb.xlsx.readFile(file);
  const out = [];
  wb.eachSheet((ws) => {
    out.push(`## Sheet "${ws.name}" (${ws.rowCount} rows)`);
    ws.eachRow((row, n) => { if (n <= maxRows) out.push(row.values.slice(1).map((v) => (v && typeof v === 'object' ? (v.result ?? v.text ?? v.formula ?? JSON.stringify(v)) : v ?? '')).join('\t')); });
    if (ws.rowCount > maxRows) out.push(`… ${ws.rowCount - maxRows} more rows`);
  });
  return out.join('\n');
}
// content is simple markdown: # headings, - bullets, 1. numbers, | tables |, **bold**, blank lines between paragraphs
async function createDocument({ title, content }, file) {
  const d = require('docx');
  const runs = (t) => String(t).split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((p) => (/^\*\*.*\*\*$/.test(p) ? new d.TextRun({ text: p.slice(2, -2), bold: true }) : new d.TextRun(p)));
  const kids = [];
  if (title) kids.push(new d.Paragraph({ heading: d.HeadingLevel.TITLE, children: [new d.TextRun(String(title))] }));
  const lines = String(content || '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*\|/.test(l)) {
      const tbl = []; while (i < lines.length && /^\s*\|/.test(lines[i])) { if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) tbl.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())); i++; } i--;
      kids.push(new d.Table({ width: { size: 100, type: d.WidthType.PERCENTAGE }, rows: tbl.map((r, ri) => new d.TableRow({ children: r.map((c) => new d.TableCell({ children: [new d.Paragraph({ children: ri === 0 ? [new d.TextRun({ text: c, bold: true })] : runs(c) })] })) })) }));
      continue;
    }
    const h = l.match(/^(#{1,4})\s+(.*)/);
    if (h) kids.push(new d.Paragraph({ heading: [d.HeadingLevel.HEADING_1, d.HeadingLevel.HEADING_2, d.HeadingLevel.HEADING_3, d.HeadingLevel.HEADING_4][h[1].length - 1], children: runs(h[2]) }));
    else if (/^\s*[-*]\s+/.test(l)) kids.push(new d.Paragraph({ bullet: { level: 0 }, children: runs(l.replace(/^\s*[-*]\s+/, '')) }));
    else if (/^\s*\d+[.)]\s+/.test(l)) kids.push(new d.Paragraph({ children: runs(l.trim()) }));
    else if (l.trim()) kids.push(new d.Paragraph({ children: runs(l) }));
  }
  const doc = new d.Document({ creator: 'Local LLM Studio', title: String(title || ''), sections: [{ children: kids }] });
  await fsp.writeFile(file, await d.Packer.toBuffer(doc));
  return `Document saved to ${file} (${kids.length} paragraphs/tables)`;
}
async function createPresentation({ title, slides, theme }, file) {
  const PptxGenJS = require('pptxgenjs');
  const p = new PptxGenJS(); p.layout = 'LAYOUT_WIDE'; p.title = String(title || '');
  const dark = theme !== 'light'; const bg = dark ? '1B1F2A' : 'FFFFFF', fg = dark ? 'FFFFFF' : '1B1F2A', ac = '7C5CFF';
  if (title) { const s = p.addSlide(); s.background = { color: bg }; s.addText(String(title), { x: 0.6, y: 2.6, w: 12, h: 1.4, fontSize: 40, bold: true, color: fg }); s.addShape(p.ShapeType.rect, { x: 0.6, y: 4.1, w: 2.5, h: 0.08, fill: { color: ac } }); }
  for (const sl of slides || []) {
    const s = p.addSlide(); s.background = { color: bg };
    s.addText(String(sl.title || ''), { x: 0.6, y: 0.4, w: 12, h: 0.9, fontSize: 30, bold: true, color: fg });
    const bullets = (sl.bullets || []).map((b) => ({ text: String(b), options: { bullet: true, breakLine: true } }));
    const hasImg = sl.image && require('fs').existsSync(sl.image);
    if (bullets.length) s.addText(bullets, { x: 0.6, y: 1.5, w: hasImg ? 6.4 : 12, h: 5.2, fontSize: 20, color: fg, valign: 'top', paraSpaceAfter: 8 });
    if (hasImg) s.addImage({ path: sl.image, x: 7.3, y: 1.5, w: 5.4, h: 5.2, sizing: { type: 'contain', w: 5.4, h: 5.2 } });
    if (sl.notes) s.addNotes(String(sl.notes));
  }
  await p.writeFile({ fileName: file });
  return `Presentation saved to ${file} (${(slides || []).length + (title ? 1 : 0)} slides)`;
}
module.exports = { createSpreadsheet, readSpreadsheet, createDocument, createPresentation };
