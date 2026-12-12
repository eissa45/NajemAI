#!/usr/bin/env python3
"""Najem result files: one automation result (markdown) as a branded PDF, Word, PowerPoint or Excel file.

Local and free: WeasyPrint (BSD) for PDF with real Arabic shaping, python-docx, python-pptx and
openpyxl (MIT) for Office files. Right-to-left for Arabic text, Najem's light identity throughout.

    export.py --input result.json --format pdf|docx|pptx|xlsx --output file [--assets DIR]

result.json: {"title": str, "subtitle": str, "markdown": str, "date": str, "lang": "ar"|"en"}
Prints one JSON line: {"done": true, "bytes": n}.
"""
import argparse
import html
import json
import os
import re
import sys

# Najem light identity (frontend globals.css, light theme).
INK = "1C1424"
MIST = "544C5E"
GOLD = "C8A56A"
GOLD_TEXT = "806026"
VIOLET = "6A2EBB"
LILAC = "F6F3F9"
LINE = "E7E1EF"

ARABIC = re.compile(r"[؀-ۿ]")


def is_rtl(text: str) -> bool:
    letters = re.findall(r"[A-Za-z؀-ۿ]", text)
    return bool(letters) and sum(1 for c in letters if ARABIC.match(c)) * 2 >= len(letters)


# ---------- markdown, the small subset the agents write ----------

def parse(md: str):
    """Blocks: ("h", level, text) ("p", text) ("ul"/"ol", [items]) ("table", [rows]) ("hr",)."""
    blocks, para, lst, table = [], [], None, []

    def flush():
        nonlocal para, lst, table
        if para:
            blocks.append(("p", " ".join(para)))
            para = []
        if lst:
            blocks.append(lst)
            lst = None
        if table:
            rows = [r for r in table if not re.fullmatch(r"\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?", r)]
            blocks.append(("table", [[c.strip() for c in r.strip().strip("|").split("|")] for r in rows]))
            table = []

    for raw in md.replace("\r\n", "\n").split("\n"):
        line = raw.rstrip()
        s = line.strip()
        if not s:
            flush()
            continue
        if s.startswith("|"):
            if para or lst:
                flush()
            table.append(s)
            continue
        elif table:
            flush()
        m = re.match(r"^(#{1,6})\s+(.*)$", s)
        if m:
            flush()
            blocks.append(("h", len(m.group(1)), m.group(2).strip()))
            continue
        if re.fullmatch(r"(-{3,}|\*{3,}|_{3,})", s):
            flush()
            blocks.append(("hr",))
            continue
        m = re.match(r"^([-*•]|\d+[.)])\s+(.*)$", s)
        if m:
            kind = "ol" if m.group(1)[0].isdigit() else "ul"
            if para:
                blocks.append(("p", " ".join(para)))
                para = []
            if lst is None or lst[0] != kind:
                if lst:
                    blocks.append(lst)
                lst = (kind, [])
            lst[1].append(m.group(2))
            continue
        if lst and raw.startswith(("  ", "\t")):
            lst[1][-1] += " " + s
            continue
        if lst:
            blocks.append(lst)
            lst = None
        para.append(s.lstrip("> "))
    flush()
    return blocks


def spans(text: str):
    """Inline text as (piece, bold, italic); links keep their text."""
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text).replace("`", "")
    out = []
    for part in re.split(r"(\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*)", text):
        if not part:
            continue
        if part[:2] in ("**", "__"):
            out.append((part[2:-2], True, False))
        elif part.startswith("*") and part.endswith("*") and len(part) > 2:
            out.append((part[1:-1], False, True))
        else:
            out.append((part, False, False))
    return out


def plain(text: str) -> str:
    return "".join(p for p, _, _ in spans(text))


def sections(blocks, title):
    """Slides: one per heading of level 1-2, with its lines as bullets."""
    out, cur = [], {"title": title, "lines": []}
    for b in blocks:
        if b[0] == "h" and b[1] <= 2:
            if cur["lines"] or cur["title"] != title:
                out.append(cur)
            cur = {"title": plain(b[2]), "lines": []}
        elif b[0] == "h":
            cur["lines"].append(plain(b[2]))
        elif b[0] == "p":
            cur["lines"].append(plain(b[1]))
        elif b[0] in ("ul", "ol"):
            cur["lines"].extend(plain(i) for i in b[1])
        elif b[0] == "table":
            cur["lines"].extend(" — ".join(plain(c) for c in r if c) for r in b[1][1:] or b[1])
    if cur["lines"] or not out:
        out.append(cur)
    return out


# ---------- PDF ----------

def pdf(doc, out, assets):
    from weasyprint import HTML

    rtl = doc["lang"] == "ar"
    body = []
    for b in parse(doc["markdown"]):
        if b[0] == "h":
            lvl = min(max(b[1], 2), 4)
            body.append(f"<h{lvl}>{inline_html(b[2])}</h{lvl}>")
        elif b[0] == "p":
            body.append(f"<p>{inline_html(b[1])}</p>")
        elif b[0] in ("ul", "ol"):
            body.append(f"<{b[0]}>" + "".join(f"<li>{inline_html(i)}</li>" for i in b[1]) + f"</{b[0]}>")
        elif b[0] == "table":
            rows = b[1]
            head = "".join(f"<th>{inline_html(c)}</th>" for c in rows[0])
            rest = "".join("<tr>" + "".join(f"<td>{inline_html(c)}</td>" for c in r) + "</tr>" for r in rows[1:])
            body.append(f"<table><thead><tr>{head}</tr></thead><tbody>{rest}</tbody></table>")
        elif b[0] == "hr":
            body.append("<hr>")
    fonts = os.path.join(assets, "fonts")
    logo = os.path.join(assets, "najem-lockup.png")
    face = "".join(
        f"@font-face{{font-family:'Najem';src:url('file://{fonts}/IBMPlexSansArabic-{w}.ttf');font-weight:{n}}}"
        for w, n in (("Regular", 400), ("SemiBold", 600), ("Bold", 700)) if os.path.exists(f"{fonts}/IBMPlexSansArabic-{w}.ttf")
    )
    css = f"""{face}
@page {{ size: A4; margin: 22mm 18mm 20mm;
  @bottom-center {{ content: "{'نجم للذكاء الاصطناعي — najemai.ae' if rtl else 'Najem AI — najemai.ae'}   ·   " counter(page) " / " counter(pages);
    font-family: 'Najem', sans-serif; font-size: 8pt; color: #{MIST}; }} }}
html {{ direction: {'rtl' if rtl else 'ltr'}; }}
body {{ font-family: 'Najem', 'Noto Naskh Arabic', 'Noto Sans Arabic', sans-serif; color: #{INK}; font-size: 10.5pt; line-height: 1.75; }}
.head {{ display: flex; justify-content: space-between; align-items: center; border-bottom: 2pt solid #{GOLD}; padding-bottom: 8pt; margin-bottom: 14pt; }}
.head img {{ height: 34pt; }}
.meta {{ color: #{MIST}; font-size: 8.5pt; text-align: {'left' if rtl else 'right'}; }}
.band {{ background: #{LILAC}; border-radius: 8pt; padding: 12pt 14pt; margin-bottom: 16pt; }}
.band h1 {{ margin: 0; font-size: 17pt; line-height: 1.4; color: #{INK}; }}
.band p {{ margin: 4pt 0 0; color: #{MIST}; font-size: 9.5pt; }}
h2 {{ font-size: 13pt; color: #{VIOLET}; margin: 16pt 0 6pt; padding-bottom: 3pt; border-bottom: 0.6pt solid #{LINE}; }}
h3, h4 {{ font-size: 11pt; color: #{INK}; margin: 12pt 0 4pt; }}
p {{ margin: 0 0 7pt; }}
ul, ol {{ margin: 0 0 8pt; padding-{'right' if rtl else 'left'}: 16pt; }}
li {{ margin-bottom: 3pt; }}
li::marker {{ color: #{GOLD_TEXT}; }}
strong {{ font-weight: 700; }}
table {{ width: 100%; border-collapse: collapse; margin: 6pt 0 12pt; font-size: 9.5pt; }}
th {{ background: #{VIOLET}; color: #fff; font-weight: 600; padding: 5pt 7pt; text-align: start; }}
td {{ padding: 5pt 7pt; border-bottom: 0.6pt solid #{LINE}; }}
tr:nth-child(even) td {{ background: #{LILAC}; }}
hr {{ border: 0; border-top: 0.8pt solid #{GOLD}; margin: 12pt 0; }}
"""
    page = f"""<!doctype html><html lang="{doc['lang']}"><head><meta charset="utf-8"><style>{css}</style></head><body>
<div class="head">{f'<img src="file://{logo}">' if os.path.exists(logo) else '<b>Najem AI</b>'}<div class="meta">{html.escape(doc['date'])}</div></div>
<div class="band"><h1>{html.escape(doc['title'])}</h1>{f"<p>{html.escape(doc['subtitle'])}</p>" if doc['subtitle'] else ''}</div>
{''.join(body)}</body></html>"""
    HTML(string=page, base_url=assets).write_pdf(out)


def inline_html(text: str) -> str:
    out = []
    for piece, bold, italic in spans(text):
        t = html.escape(piece)
        out.append(f"<strong>{t}</strong>" if bold else f"<em>{t}</em>" if italic else t)
    return "".join(out)


# ---------- Word ----------

def docx(doc, out, assets):
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor, Cm

    rtl = doc["lang"] == "ar"
    d = Document()
    sec = d.sections[0]
    sec.left_margin = sec.right_margin = Cm(2)
    if rtl:
        bidi = OxmlElement("w:bidi")
        sec._sectPr.append(bidi)
    base = d.styles["Normal"]
    base.font.name = "Arial"
    base.font.size = Pt(11)
    base.font.color.rgb = RGBColor.from_string(INK)
    base.element.rPr.rFonts.set(qn("w:cs"), "Arial")

    def direct(p, text=""):
        if rtl or is_rtl(text):
            p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
            ppr = p._p.get_or_add_pPr()
            ppr.append(OxmlElement("w:bidi"))

    def runs(p, text, size=None, color=None, bold=None):
        for piece, b, i in spans(text):
            r = p.add_run(piece)
            r.bold = bold if bold is not None else b
            r.italic = i
            if size:
                r.font.size = Pt(size)
            if color:
                r.font.color.rgb = RGBColor.from_string(color)
            rpr = r._r.get_or_add_rPr()
            if is_rtl(piece) or rtl:
                rpr.append(OxmlElement("w:rtl"))
            fonts = rpr.find(qn("w:rFonts")) or OxmlElement("w:rFonts")
            fonts.set(qn("w:cs"), "Arial")
            fonts.set(qn("w:ascii"), "Arial")
            fonts.set(qn("w:hAnsi"), "Arial")
            rpr.append(fonts)
            if b or bold:
                rpr.append(OxmlElement("w:bCs"))
            if size:
                sz = OxmlElement("w:szCs")
                sz.set(qn("w:val"), str(int(size * 2)))
                rpr.append(sz)

    def rule(p, color=GOLD, size=12):
        ppr = p._p.get_or_add_pPr()
        border = OxmlElement("w:pBdr")
        bottom = OxmlElement("w:bottom")
        for k, v in (("w:val", "single"), ("w:sz", str(size)), ("w:space", "4"), ("w:color", color)):
            bottom.set(qn(k), v)
        border.append(bottom)
        ppr.append(border)

    logo = os.path.join(assets, "najem-lockup.png")
    head = sec.header.paragraphs[0]
    if os.path.exists(logo):
        head.add_run().add_picture(logo, height=Cm(1.3))
    head.alignment = WD_ALIGN_PARAGRAPH.LEFT if rtl else WD_ALIGN_PARAGRAPH.RIGHT
    rule(head)
    foot = sec.footer.paragraphs[0]
    runs(foot, ("نجم للذكاء الاصطناعي — najemai.ae" if rtl else "Najem AI — najemai.ae"), size=8, color=MIST)
    foot.alignment = WD_ALIGN_PARAGRAPH.CENTER

    t = d.add_paragraph()
    direct(t, doc["title"])
    runs(t, doc["title"], size=20, color=INK, bold=True)
    if doc["subtitle"] or doc["date"]:
        s = d.add_paragraph()
        direct(s, doc["subtitle"])
        runs(s, " — ".join(x for x in (doc["subtitle"], doc["date"]) if x), size=10, color=MIST)
        rule(s, LINE, 6)

    for b in parse(doc["markdown"]):
        if b[0] == "h":
            p = d.add_paragraph()
            direct(p, b[2])
            p.paragraph_format.space_before = Pt(12)
            runs(p, b[2], size={1: 16, 2: 14}.get(b[1], 12), color=VIOLET if b[1] <= 2 else INK, bold=True)
        elif b[0] == "p":
            p = d.add_paragraph()
            direct(p, b[1])
            runs(p, b[1])
        elif b[0] in ("ul", "ol"):
            for n, item in enumerate(b[1], 1):
                p = d.add_paragraph(style="List Number" if b[0] == "ol" else "List Bullet")
                direct(p, item)
                runs(p, item)
        elif b[0] == "table":
            rows = b[1]
            cols = max(len(r) for r in rows)
            tb = d.add_table(rows=len(rows), cols=cols)
            tb.style = "Table Grid"
            if rtl:
                tpr = tb._tbl.tblPr
                tpr.append(OxmlElement("w:bidiVisual"))
            for ri, r in enumerate(rows):
                for ci in range(cols):
                    cell = tb.cell(ri, ci)
                    p = cell.paragraphs[0]
                    direct(p, r[ci] if ci < len(r) else "")
                    runs(p, r[ci] if ci < len(r) else "", size=10, color="FFFFFF" if ri == 0 else INK, bold=True if ri == 0 else None)
                    if ri == 0:
                        shd = OxmlElement("w:shd")
                        shd.set(qn("w:val"), "clear")
                        shd.set(qn("w:fill"), VIOLET)
                        cell._tc.get_or_add_tcPr().append(shd)
            d.add_paragraph()
        elif b[0] == "hr":
            rule(d.add_paragraph())
    d.save(out)


# ---------- PowerPoint ----------

def pptx(doc, out, assets):
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.enum.text import PP_ALIGN
    from pptx.util import Emu, Pt

    rtl = doc["lang"] == "ar"
    prs = Presentation()
    prs.slide_width, prs.slide_height = Emu(12192000), Emu(6858000)
    W, H = prs.slide_width, prs.slide_height
    blank = prs.slide_layouts[6]
    logo = os.path.join(assets, "najem-lockup.png")

    def fill(shape, color):
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor.from_string(color)
        shape.line.fill.background()

    def text(slide, x, y, w, h, lines, size, color, bold=False, bullets=False):
        box = slide.shapes.add_textbox(x, y, w, h)
        tf = box.text_frame
        tf.word_wrap = True
        for n, line in enumerate(lines):
            p = tf.paragraphs[0] if n == 0 else tf.add_paragraph()
            p.alignment = PP_ALIGN.RIGHT if (rtl or is_rtl(line)) else PP_ALIGN.LEFT
            if rtl or is_rtl(line):
                p._pPr.set("rtl", "1") if p._pPr is not None else p._p.get_or_add_pPr().set("rtl", "1")
            p.space_after = Pt(8 if bullets else 2)
            for piece, b, i in spans(("• " if bullets else "") + line):
                r = p.add_run()
                r.text = piece
                r.font.size = Pt(size)
                r.font.bold = bold or b
                r.font.name = "Arial"
                r.font.color.rgb = RGBColor.from_string(color)
        return box

    def chrome(slide, n):
        bg = slide.background.fill
        bg.solid()
        bg.fore_color.rgb = RGBColor.from_string("FFFFFF")
        bar = slide.shapes.add_shape(1, 0, H - Emu(380000), W, Emu(380000))
        fill(bar, LILAC)
        gold = slide.shapes.add_shape(1, 0, H - Emu(400000), W, Emu(20000))
        fill(gold, GOLD)
        text(slide, Emu(500000), H - Emu(360000), W - Emu(1000000), Emu(300000),
             [f"{'نجم للذكاء الاصطناعي' if rtl else 'Najem AI'}  ·  {n}"], 10, MIST)

    # Title slide.
    s = prs.slides.add_slide(blank)
    s.background.fill.solid()
    s.background.fill.fore_color.rgb = RGBColor.from_string(LILAC)
    if os.path.exists(logo):
        pic = s.shapes.add_picture(logo, 0, Emu(1100000), height=Emu(1300000))
        pic.left = (W - pic.width) // 2
    line = s.shapes.add_shape(1, (W - Emu(1800000)) // 2, Emu(2850000), Emu(1800000), Emu(30000))
    fill(line, GOLD)
    text(s, Emu(900000), Emu(3050000), W - Emu(1800000), Emu(1300000), [doc["title"]], 34, INK, bold=True)
    s.shapes[-1].text_frame.paragraphs[0].alignment = PP_ALIGN.CENTER
    text(s, Emu(900000), Emu(4450000), W - Emu(1800000), Emu(600000), [" — ".join(x for x in (doc["subtitle"], doc["date"]) if x)], 16, MIST)
    s.shapes[-1].text_frame.paragraphs[0].alignment = PP_ALIGN.CENTER

    n = 1
    for sec in sections(parse(doc["markdown"]), doc["title"]):
        lines = [l for l in sec["lines"] if l.strip()] or [""]
        # Long sections continue on a second slide rather than shrinking the text.
        for start in range(0, len(lines), 7):
            n += 1
            s = prs.slides.add_slide(blank)
            chrome(s, n)
            accent = s.shapes.add_shape(1, W - Emu(560000) if rtl else Emu(500000), Emu(560000), Emu(60000), Emu(620000))
            fill(accent, VIOLET)
            text(s, Emu(700000), Emu(480000), W - Emu(1400000), Emu(800000), [sec["title"] + (" (تابع)" if start and rtl else " (cont.)" if start else "")], 28, INK, bold=True)
            text(s, Emu(700000), Emu(1500000), W - Emu(1400000), H - Emu(2200000), lines[start:start + 7], 18, INK, bullets=True)
    prs.save(out)


# ---------- Excel ----------

def xlsx(doc, out, assets):
    from openpyxl import Workbook
    from openpyxl.drawing.image import Image
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

    rtl = doc["lang"] == "ar"
    blocks = parse(doc["markdown"])
    tables = [b[1] for b in blocks if b[0] == "table"]
    wb = Workbook()
    head_font = Font(name="Arial", bold=True, color="FFFFFF", size=11)
    head_fill = PatternFill("solid", fgColor=VIOLET)
    band = PatternFill("solid", fgColor=LILAC)
    thin = Border(bottom=Side(style="thin", color=LINE))
    align = Alignment(horizontal="right" if rtl else "left", vertical="top", wrap_text=True, readingOrder=2 if rtl else 1)

    def sheet(ws, title):
        ws.sheet_view.rightToLeft = rtl
        logo = os.path.join(assets, "najem-lockup.png")
        if os.path.exists(logo):
            img = Image(logo)
            img.height, img.width = 48, int(48 * img.width / img.height)
            ws.add_image(img, "A1")
        ws.row_dimensions[1].height = 40
        ws["A3"] = title
        ws["A3"].font = Font(name="Arial", bold=True, size=15, color=INK)
        ws["A4"] = " — ".join(x for x in (doc["subtitle"], doc["date"]) if x)
        ws["A4"].font = Font(name="Arial", size=10, color=MIST)
        for c in ("A3", "A4"):
            ws[c].alignment = align

    def write(ws, rows, first=6):
        cols = max(len(r) for r in rows)
        for ri, r in enumerate(rows):
            for ci in range(cols):
                value = plain(r[ci]) if ci < len(r) else ""
                num = re.fullmatch(r"-?[\d,]+(\.\d+)?", value.replace("٬", ","))
                cell = ws.cell(row=first + ri, column=ci + 1, value=float(value.replace(",", "")) if num and ri else value)
                cell.alignment = align
                cell.font = head_font if ri == 0 else Font(name="Arial", size=11, color=INK)
                if ri == 0:
                    cell.fill = head_fill
                elif ri % 2 == 0:
                    cell.fill = band
                cell.border = thin
        for ci in range(cols):
            width = max(len(plain(r[ci])) if ci < len(r) else 0 for r in rows)
            ws.column_dimensions[chr(65 + ci) if ci < 26 else "Z"].width = max(12, min(60, width + 4))
        ws.freeze_panes = ws.cell(row=first + 1, column=1)

    if tables:
        for n, rows in enumerate(tables):
            ws = wb.active if n == 0 else wb.create_sheet()
            ws.title = (f"جدول {n + 1}" if rtl else f"Table {n + 1}")[:31]
            sheet(ws, doc["title"])
            write(ws, rows)
    # Everything that is not a table: one row per line, under its section.
    rows = [["القسم" if rtl else "Section", "البند" if rtl else "Line"]]
    for sec in sections([b for b in blocks if b[0] != "table"], doc["title"]):
        for line in sec["lines"]:
            if line.strip():
                rows.append([sec["title"], line])
    if len(rows) > 1 or not tables:
        ws = wb.create_sheet() if tables else wb.active
        ws.title = "الملخص" if rtl else "Summary"
        sheet(ws, doc["title"])
        write(ws, rows if len(rows) > 1 else rows + [["", ""]])
        ws.column_dimensions["B"].width = 80
    wb.save(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--format", required=True, choices=["pdf", "docx", "pptx", "xlsx"])
    ap.add_argument("--output", required=True)
    ap.add_argument("--assets", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets"))
    a = ap.parse_args()
    with open(a.input, encoding="utf-8") as f:
        raw = json.load(f)
    doc = {
        "title": str(raw.get("title") or "Najem"),
        "subtitle": str(raw.get("subtitle") or ""),
        "markdown": str(raw.get("markdown") or ""),
        "date": str(raw.get("date") or ""),
    }
    doc["lang"] = raw.get("lang") or ("ar" if is_rtl(doc["title"] + " " + doc["markdown"][:2000]) else "en")
    {"pdf": pdf, "docx": docx, "pptx": pptx, "xlsx": xlsx}[a.format](doc, a.output, a.assets)
    print(json.dumps({"done": True, "bytes": os.path.getsize(a.output)}))


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # the caller sees a short reason, never a traceback
        print(json.dumps({"done": False, "error": type(e).__name__}), file=sys.stderr)
        sys.exit(1)
