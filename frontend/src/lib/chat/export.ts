'use client';

import { createElement, type ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { DocPage, SlideView, slideFrame, slideShapes } from '@/components/chat/DesignViews';
import { fileName, runs, type Block, type Run } from '@/lib/chat/blocks';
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

export async function downloadPptx(slides: Slide[], theme: SlideTheme, title: string) {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.rtlMode = true;
  pptx.title = title;

  slides.forEach((s, index) => {
    const cover = index === 0;
    const slide = pptx.addSlide();
    slide.background = { color: hex(theme.bg) };
    for (const shape of slideShapes(theme, cover)) {
      slide.addShape(shape.round ? pptx.ShapeType.ellipse : pptx.ShapeType.rect, {
        x: shape.x, y: shape.y, w: shape.w, h: shape.h, fill: { color: hex(shape.color) }, line: { type: 'none' },
      });
    }
    const frame = slideFrame(theme, cover);
    const [tx, ty, tw, th] = frame.title;
    const [bx, by, bw, bh] = frame.body;
    slide.addText(s.title.replace(/\*\*/g, ''), {
      x: 13.333 - tx - tw, y: ty, w: tw, h: th, fontFace: FONT, fontSize: frame.size, bold: true, color: hex(frame.titleColor),
      align: 'right', valign: cover ? 'bottom' : 'middle', rtlMode: true, lang: 'ar-AE', fit: 'shrink',
    });
    const points = cover ? s.points.slice(0, 3) : s.points;
    if (points.length) {
      const paragraphs = points.flatMap((point, i) => {
        const parts = runs(point);
        return parts.map((r, j) => ({
          text: r.text,
          options: {
            bold: r.bold,
            breakLine: j === parts.length - 1 && i < points.length - 1,
            ...(j === 0 && !cover ? { bullet: { code: '25CF' }, paraSpaceAfter: 10 } : j === 0 ? { paraSpaceAfter: 6 } : {}),
          },
        }));
      });
      slide.addText(paragraphs, {
        x: 13.333 - bx - bw, y: by, w: bw, h: bh, fontFace: FONT, fontSize: cover ? 20 : 23, color: hex(frame.bodyColor),
        align: 'right', valign: 'top', rtlMode: true, lang: 'ar-AE', fit: 'shrink',
      });
    }
    if (!cover) {
      slide.addText(`${index + 1} / ${slides.length}`, { x: 0.3, y: 6.95, w: 1.4, h: 0.4, fontFace: FONT, fontSize: 11, color: hex(theme.muted), align: 'left' });
    }
    if (s.notes) slide.addNotes(s.notes);
  });

  const blob = (await pptx.write({ outputType: 'blob' })) as Blob;
  save(blob, fileName(title, 'pptx'));
}

export async function downloadDocx(blocks: Block[], theme: DocTheme, title: string) {
  const docx = await import('docx');
  const { AlignmentType, BorderStyle, Document, LevelFormat, Packer, Paragraph, ShadingType, TextRun } = docx;
  const banded = theme.id === 'modern' || theme.id === 'oasis';

  const text = (value: Run[], size: number, color: string, bold = false) =>
    value.map(r => new TextRun({
      text: r.text, font: FONT, size, sizeComplexScript: size, color: hex(color),
      bold: bold || r.bold, boldComplexScript: bold || r.bold, rightToLeft: true,
    }));

  let lists = 0;
  const children = blocks.flatMap(b => {
    if (b.kind === 'title') {
      return [new Paragraph({
        bidirectional: true,
        alignment: theme.id === 'formal' ? AlignmentType.CENTER : AlignmentType.START,
        spacing: { before: banded ? 120 : 0, after: 360 },
        shading: banded ? { type: ShadingType.CLEAR, color: 'auto', fill: hex(theme.band) } : undefined,
        border: theme.id === 'formal'
          ? { bottom: { style: BorderStyle.DOUBLE, size: 12, color: hex(theme.accent), space: 8 } }
          : theme.id === 'minimal'
            ? { bottom: { style: BorderStyle.SINGLE, size: 6, color: hex(theme.muted), space: 8 } }
            : theme.id === 'oasis'
              ? { bottom: { style: BorderStyle.SINGLE, size: 24, color: hex(theme.accent), space: 4 } }
              : undefined,
        children: text(b.runs, theme.id === 'minimal' ? 34 : 40, banded ? theme.onBand : theme.title, true),
      })];
    }
    if (b.kind === 'heading' || b.kind === 'subheading') {
      const big = b.kind === 'heading';
      return [new Paragraph({
        bidirectional: true,
        spacing: { before: 280, after: 120 },
        keepNext: true,
        border: theme.id === 'oasis' && big
          ? { bottom: { style: BorderStyle.SINGLE, size: 4, color: hex(theme.accent), space: 2 } }
          : theme.id === 'modern' && big
            ? { right: { style: BorderStyle.SINGLE, size: 24, color: hex(theme.accent), space: 8 } }
            : undefined,
        children: text(b.runs, big ? 26 : 23, theme.heading, true),
      })];
    }
    if (b.kind === 'paragraph') {
      return [new Paragraph({ bidirectional: true, spacing: { after: 140, line: 360 }, children: text(b.runs, 22, theme.text) })];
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

  const document = new Document({
    title,
    creator: 'Najem AI',
    styles: { default: { document: { run: { font: FONT, rightToLeft: true } } } },
    numbering: {
      config: [
        { reference: 'najem-bullets', levels: [level(LevelFormat.BULLET, '●')] },
        { reference: 'najem-numbers', levels: [level(LevelFormat.DECIMAL, '%1.')] },
      ],
    },
    sections: [{
      properties: { page: { margin: { top: 1200, bottom: 1200, left: 1300, right: 1300 } } },
      children,
    }],
  });

  save(await Packer.toBlob(document), fileName(title, 'docx'));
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
    createElement('section', { key: i, className: 'slide' }, createElement(SlideView, { theme, slide, index: i, total: slides.length, cover: i === 0 })),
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
