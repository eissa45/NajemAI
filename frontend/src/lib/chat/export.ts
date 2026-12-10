'use client';

import { createElement, type ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { DocPage, SlideView } from '@/components/chat/DesignViews';
import { scene } from '@/lib/chat/slideScene';
import { fileName, type Block, type Run } from '@/lib/chat/blocks';
import type { Slide } from '@/lib/chat/slides';
import type { DocTheme, SlideTheme } from '@/lib/chat/themes';

/*
 * Files built in the browser from the answer on screen: PowerPoint with pptxgenjs, Word with
 * docx, and PDF through the browser's own print-to-PDF, which shapes Arabic correctly. Nothing
 * is sent to a server. Arial is used in the Office files because every copy of Office has it
 * and it carries Arabic.
 */

const FONT = 'Arial';
const hex = (color: string) => color.replace('#', '').toUpperCase();

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const MARK_CODE = { dot: '25CF', square: '25A0', dash: '2013' } as const;

/** The deck as a PowerPoint file, drawn from the same scenes as the screen. */
export async function downloadPptx(slides: Slide[], theme: SlideTheme, title: string) {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.rtlMode = true;
  pptx.title = title;
  const none = { type: 'none' as const };
  const stroke = (color?: string, lw?: number) => (color ? { color: hex(color), width: lw ?? 1 } : none);
  const fill = (color?: string, alpha?: number) =>
    color ? { color: hex(color), ...(alpha !== undefined ? { transparency: Math.round((1 - alpha) * 100) } : {}) } : { type: 'none' as const };

  // Photographs go into the file itself, read once each.
  const images = new Map<string, string>();
  for (const src of new Set(slides.flatMap((_, i) => scene(theme, slides, i)).flatMap(el => (el.t === 'image' ? [el.src] : [])))) {
    const blob = await (await fetch(src)).blob();
    images.set(src, await new Promise<string>(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    }));
  }

  slides.forEach((s, index) => {
    const slide = pptx.addSlide();
    slide.background = { color: hex(theme.bg) };
    for (const el of scene(theme, slides, index)) {
      if (el.t === 'rect' || el.t === 'ellipse') {
        slide.addShape(el.t === 'rect' ? pptx.ShapeType.rect : pptx.ShapeType.ellipse, {
          x: el.x, y: el.y, w: el.w, h: el.h, fill: fill(el.fill, el.t === 'rect' ? el.alpha : undefined) as never, line: stroke(el.line, el.lw) as never,
        });
      } else if (el.t === 'image') {
        const data = images.get(el.src);
        // x/y/w/h give the picture's own 16:9 shape; sizing crops it to the box.
        if (data) slide.addImage({ data, x: el.x, y: el.y, w: 16, h: 9, sizing: { type: 'cover', w: el.w, h: el.h } });
      } else if (el.t === 'fade') {
        // pptxgenjs has no transparent gradient, so the fade is built from nested layers that all
        // start at the strong edge; layers that touch side by side would show a line at each seam.
        const n = 32;
        const strongFirst = el.from >= el.to;
        const lo = Math.min(el.from, el.to);
        const hi = Math.max(el.from, el.to);
        const span = el.dir === 'x' ? el.w : el.h;
        let rest = 1;
        const layers: { len: number; a: number }[] = [];
        for (let k = n - 1; k >= 0; k--) {
          const target = hi - ((hi - lo) * (k + 0.5)) / n; // opacity wanted k steps from the strong edge
          const a = Math.max(0, 1 - (1 - target) / rest);
          rest *= 1 - a;
          layers.push({ len: (span * (k + 1)) / n, a });
        }
        for (const { len, a } of layers) {
          if (a <= 0.002) continue;
          const start = strongFirst ? 0 : span - len;
          const box = el.dir === 'x'
            ? { x: el.x + start, y: el.y, w: len, h: el.h }
            : { x: el.x, y: el.y + start, w: el.w, h: len };
          slide.addShape(pptx.ShapeType.rect, { ...box, fill: fill(el.color, a) as never, line: none as never });
        }
      } else if (el.t === 'line') {
        slide.addShape(pptx.ShapeType.line, {
          x: Math.min(el.x1, el.x2), y: Math.min(el.y1, el.y2), w: Math.abs(el.x2 - el.x1), h: Math.abs(el.y2 - el.y1),
          flipH: (el.x2 - el.x1) * (el.y2 - el.y1) < 0, line: { color: hex(el.color), width: el.lw },
        });
      } else if (el.t === 'poly') {
        const xs = el.pts.map(p => p[0]);
        const ys = el.pts.map(p => p[1]);
        const x = Math.min(...xs);
        const y = Math.min(...ys);
        const points: { x: number; y: number }[] = el.pts.map(([px, py]) => ({ x: px - x, y: py - y }));
        slide.addShape('custGeom' as never, {
          x, y, w: Math.max(...xs) - x || 0.01, h: Math.max(...ys) - y || 0.01,
          points: el.open ? points : [...points, { close: true } as never],
          fill: (el.open ? { type: 'none' } : fill(el.fill)) as never,
          line: stroke(el.line, el.lw) as never,
        });
      } else if (el.t === 'text') {
        slide.addText(el.text, {
          x: el.x, y: el.y, w: el.w, h: el.h, margin: el.pad ? [0, el.pad * 72, 0, el.pad * 72] : 0,
          fontFace: el.serif ? 'Times New Roman' : FONT, fontSize: el.size, bold: !!el.bold, color: hex(el.color),
          align: el.align ?? 'right', valign: el.valign ?? 'top', lineSpacingMultiple: (el.lh ?? 1.3) / 1.2,
          fill: el.fill ? { color: hex(el.fill) } : undefined, rtlMode: el.align !== 'left', lang: 'ar-AE', fit: 'shrink',
        });
      } else if (el.t === 'list') {
        // Real bullets keep each line a right-to-left paragraph, so «شهادة ISO 27001» stays in order.
        const runs = el.items.map((item, i) => ({
          text: item,
          options: {
            bullet: { characterCode: MARK_CODE[el.marker], indent: Math.round(el.size * 1.1) },
            breakLine: i < el.items.length - 1, paraSpaceAfter: el.gap ?? 8, rtlMode: true,
          },
        }));
        slide.addText(runs, {
          x: el.x, y: el.y, w: el.w, h: el.h, margin: 0, fontFace: FONT, fontSize: el.size, color: hex(el.color),
          align: 'right', valign: 'top', lineSpacingMultiple: (el.lh ?? 1.5) / 1.2, rtlMode: true, lang: 'ar-AE', fit: 'shrink',
        });
      }
    }
    if (s.notes) slide.addNotes(s.notes);
  });

  const blob = (await pptx.write({ outputType: 'blob' })) as Blob;
  save(blob, fileName(title, 'pptx'));
}

export async function downloadDocx(blocks: Block[], theme: DocTheme, title: string) {
  const docx = await import('docx');
  const { AlignmentType, BorderStyle, Document, ImageRun, LevelFormat, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } = docx;
  const { banded } = theme;
  const face = theme.serif ? 'Times New Roman' : FONT;

  const text = (value: Run[], size: number, color: string, bold = false) =>
    value.map(r => new TextRun({
      text: r.text, font: face, size, sizeComplexScript: size, color: hex(color),
      bold: bold || r.bold, boldComplexScript: bold || r.bold, rightToLeft: true,
    }));

  let lists = 0;
  const children = blocks.flatMap(b => {
    if (b.kind === 'title') {
      return [new Paragraph({
        bidirectional: true,
        alignment: theme.titleAlign === 'center' ? AlignmentType.CENTER : AlignmentType.START,
        spacing: { before: banded ? 120 : 0, after: 360 },
        shading: banded ? { type: ShadingType.CLEAR, color: 'auto', fill: hex(theme.band) } : undefined,
        border: theme.titleRule === 'double'
          ? { bottom: { style: BorderStyle.DOUBLE, size: 12, color: hex(theme.accent), space: 8 } }
          : theme.titleRule === 'thin'
            ? { bottom: { style: BorderStyle.SINGLE, size: 6, color: hex(theme.muted), space: 8 } }
            : theme.titleRule === 'thick'
              ? { bottom: { style: BorderStyle.SINGLE, size: 24, color: hex(theme.accent), space: 4 } }
              : undefined,
        children: text(b.runs, theme.compact ? 34 : 40, banded ? theme.onBand : theme.title, true),
      })];
    }
    if (b.kind === 'heading' || b.kind === 'subheading') {
      const big = b.kind === 'heading';
      return [new Paragraph({
        bidirectional: true,
        spacing: { before: 280, after: 120 },
        keepNext: true,
        border: big && theme.headingStyle === 'underline'
          ? { bottom: { style: BorderStyle.SINGLE, size: 4, color: hex(theme.accent), space: 2 } }
          : big && theme.headingStyle === 'bar'
            ? { right: { style: BorderStyle.SINGLE, size: 24, color: hex(theme.accent), space: 8 } }
            : undefined,
        shading: big && theme.headingStyle === 'tint' ? { type: ShadingType.CLEAR, color: 'auto', fill: hex(theme.surface) } : undefined,
        children: text(b.runs, big ? 26 : 23, theme.heading, true),
      })];
    }
    if (b.kind === 'paragraph') {
      return [new Paragraph({ bidirectional: true, spacing: { after: 140, line: 360 }, children: text(b.runs, 22, theme.text) })];
    }
    if (b.kind === 'table') {
      const edge = { style: BorderStyle.SINGLE, size: 4, color: hex(theme.muted) };
      const row = (cells: Run[][], head: boolean) => new TableRow({
        tableHeader: head,
        children: cells.map(c => new TableCell({
          shading: head ? { type: ShadingType.CLEAR, color: 'auto', fill: hex(theme.surface) } : undefined,
          margins: { top: 60, bottom: 60, left: 100, right: 100 },
          children: [new Paragraph({ bidirectional: true, children: text(c, 20, head ? theme.heading : theme.text, head) })],
        })),
      });
      return [
        new Table({
          visuallyRightToLeft: true,
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: { top: edge, bottom: edge, left: edge, right: edge, insideHorizontal: edge, insideVertical: edge },
          rows: [...(b.header.length ? [row(b.header, true)] : []), ...b.rows.map(r => row(r, false))],
        }),
        new Paragraph({ spacing: { after: 120 }, children: [] }),
      ];
    }
    if (b.kind !== 'bullets' && b.kind !== 'numbers') return [];
    const instance = ++lists;
    return b.items.map(item => new Paragraph({
      bidirectional: true,
      spacing: { after: 80, line: 340 },
      numbering: { reference: b.kind === 'numbers' ? 'najem-numbers' : 'najem-bullets', level: 0, instance },
      children: text(item, 22, theme.text),
    }));
  });

  const level = (format: (typeof LevelFormat)[keyof typeof LevelFormat], label: string) => ({
    level: 0, format, text: label, alignment: AlignmentType.START,
    style: { paragraph: { indent: { start: 540, hanging: 300 } }, run: { color: hex(theme.accent), font: FONT } },
  });

  // The design's photograph, cropped to a 3:1 banner, above the title.
  const lead = theme.image && blocks.some(b => b.kind === 'title')
    ? [new Paragraph({
        spacing: { after: banded ? 0 : 160 },
        children: [new ImageRun({ type: 'jpg', data: await banner(theme.image), transformation: { width: 620, height: 207 } })],
      })]
    : [];

  const document = new Document({
    title,
    creator: 'Najem AI',
    styles: { default: { document: { run: { font: face, rightToLeft: true } } } },
    numbering: {
      config: [
        { reference: 'najem-bullets', levels: [level(LevelFormat.BULLET, '●')] },
        { reference: 'najem-numbers', levels: [level(LevelFormat.DECIMAL, '%1.')] },
      ],
    },
    sections: [{
      properties: { page: { margin: { top: 1200, bottom: 1200, left: 1300, right: 1300 } } },
      children: [...lead, ...children],
    }],
  });

  save(await Packer.toBlob(document), fileName(title, 'docx'));
}

/** A photograph cut to a 3:1 banner, as JPEG bytes for a Word file. */
async function banner(src: string): Promise<ArrayBuffer> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 1800;
  canvas.height = 600;
  const scale = Math.max(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  canvas.getContext('2d')!.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('banner'))), 'image/jpeg', 0.85));
  return blob.arrayBuffer();
}

/** The page's own fonts, so the printed file looks like the screen. */
function fontFaces(): string {
  const rules: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) if (rule instanceof CSSFontFaceRule) rules.push(rule.cssText);
    } catch {
      /* a stylesheet from another origin: its fonts are not needed */
    }
  }
  return rules.join('\n');
}

/**
 * Opens the browser's print dialog on a frame holding only the file, where "Save as PDF"
 * writes it. Text stays text, so the PDF is sharp and searchable.
 */
async function printFrame(content: ReactElement, pageCss: string, title: string) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;inset-inline-start:-10000px;top:0;width:1200px;height:900px;border:0;';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"></head><body><div id="root"></div></body></html>');
  doc.close();
  doc.title = title;
  const style = doc.createElement('style');
  style.textContent = `${fontFaces()}
    *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    html,body{margin:0;padding:0;background:#fff}
    body{font-family:${getComputedStyle(document.body).fontFamily};}
    ${pageCss}`;
  doc.head.appendChild(style);

  const root = createRoot(doc.getElementById('root')!);
  flushSync(() => root.render(content));
  await doc.fonts.ready;
  // Wait for the photographs of the designs, or the printed page can come out without them.
  await Promise.all([...doc.querySelectorAll('image, [data-img]')].map(img => new Promise(resolve => {
    const pic = new Image();
    pic.onload = pic.onerror = resolve;
    pic.src = img.getAttribute('href') ?? img.getAttribute('data-img') ?? '';
  })));
  await new Promise(resolve => setTimeout(resolve, 150));

  const done = () => {
    root.unmount();
    frame.remove();
  };
  frame.contentWindow!.addEventListener('afterprint', () => setTimeout(done, 500), { once: true });
  const previous = document.title;
  document.title = title;
  frame.contentWindow!.focus();
  frame.contentWindow!.print();
  document.title = previous;
  setTimeout(() => frame.isConnected && done(), 120_000);
}

export function printSlides(slides: Slide[], theme: SlideTheme, title: string) {
  const pages = slides.map((slide, i) =>
    createElement('section', { key: i, className: 'slide' }, createElement(SlideView, { theme, slides, index: i })),
  );
  return printFrame(
    createElement('main', null, pages),
    `@page{size:13.333in 7.5in;margin:0}
     .slide{width:13.333in;height:7.5in;overflow:hidden;break-after:page;page-break-after:always}
     .slide:last-child{break-after:auto;page-break-after:auto}`,
    title,
  );
}

export function printDocument(blocks: Block[], theme: DocTheme, title: string) {
  return printFrame(
    createElement(DocPage, { theme, blocks, print: true }),
    `@page{size:A4;margin:16mm 18mm}
     body{background:${theme.paper}}
     h1,h2{break-after:avoid;page-break-after:avoid}
     li,p{orphans:3;widows:3}`,
    title,
  );
}
