"""Report files for the assistant: one document model, three design templates, four formats (PDF, Excel, HTML, CSV),
and ready-made "standard" reports whose every figure is read straight from the database (the model cannot alter them).
All output is inert: HTML has no scripts and no external resources, spreadsheet cells can never be formulas."""
from __future__ import annotations

import csv
import html
import io
import os
import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from . import db
from .ai_safety import strip_invisible
from .i18n import localize

TZ = ZoneInfo("Asia/Tashkent")
FORMATS = {"pdf": "application/pdf", "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
           "html": "text/html; charset=utf-8", "csv": "text/csv; charset=utf-8"}
TEMPLATES = {
    # band: coloured header block; center: centred title with rules; plain: left title, hairline
    "modern": {"accent": (79, 95, 224), "ink": (26, 29, 46), "muted": (108, 114, 134), "soft": (236, 238, 255), "head": "band"},
    "classic": {"accent": (31, 59, 87), "ink": (28, 28, 30), "muted": (105, 100, 92), "soft": (244, 240, 231), "head": "center"},
    "minimal": {"accent": (34, 34, 34), "ink": (20, 20, 20), "muted": (118, 118, 118), "soft": (244, 244, 244), "head": "plain"},
}
KINDS = ("business_overview", "sales", "menu_performance", "stock", "finance", "operations")


@dataclass
class Section:
    heading: str = ""
    text: str = ""
    kpis: list = field(default_factory=list)          # [(label, value)]
    columns: list = field(default_factory=list)
    rows: list = field(default_factory=list)
    chart: dict | None = None                         # {"kind": "bar"|"line", "labels": [...], "values": [...], "label": str}


@dataclass
class Report:
    title: str
    subtitle: str = ""
    sections: list = field(default_factory=list)


def fmt(v) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "✓" if v else "–"
    if isinstance(v, Decimal):
        v = float(v)
    if isinstance(v, int):
        return f"{v:,}".replace(",", " ")
    if isinstance(v, float):
        return (f"{v:,.0f}" if v.is_integer() else f"{v:,.2f}").replace(",", " ")
    return str(v)


def is_num(v) -> bool:
    return isinstance(v, (int, float, Decimal)) and not isinstance(v, bool)


def safe_filename(title: str, ext: str) -> str:
    base = re.sub(r"[^\w\- ]+", "", strip_invisible(title), flags=re.UNICODE).strip().replace(" ", "-")[:60] or "report"
    return f"{base}-{datetime.now(TZ):%Y%m%d-%H%M}.{ext}"


def _stamp() -> str:
    return f"RestoBoard · {datetime.now(TZ):%Y-%m-%d %H:%M}"


# ------------------------------------------------------------------------------------------------- PDF
def render_pdf(r: Report, template: str) -> bytes:
    import matplotlib
    from fpdf import FPDF
    from fpdf.fonts import FontFace

    th = TEMPLATES[template]
    fonts = os.path.join(matplotlib.get_data_path(), "fonts", "ttf")       # DejaVu covers Latin, Uzbek and Cyrillic

    class Doc(FPDF):
        def footer(self):
            self.set_y(-12)
            self.set_font("dv", "", 7.5)
            self.set_text_color(*th["muted"])
            self.cell(0, 6, _stamp(), align="L")
            self.set_x(self.l_margin)
            self.cell(0, 6, f"{self.page_no()} / {{nb}}", align="R")

    pdf = Doc(format="A4")
    pdf.add_font("dv", "", os.path.join(fonts, "DejaVuSans.ttf"))
    pdf.add_font("dv", "B", os.path.join(fonts, "DejaVuSans-Bold.ttf"))
    pdf.set_auto_page_break(True, margin=18)
    pdf.set_margins(16, 16, 16)
    pdf.set_title(r.title)
    pdf.add_page()
    line = dict(new_x="LMARGIN", new_y="NEXT")

    if th["head"] == "band":
        pdf.set_fill_color(*th["accent"])
        pdf.rect(0, 0, pdf.w, 36, "F")
        pdf.set_xy(16, 9)
        pdf.set_text_color(255, 255, 255)
        pdf.set_font("dv", "B", 19)
        pdf.multi_cell(pdf.epw, 9, r.title, **line)
        pdf.set_font("dv", "", 9.5)
        pdf.multi_cell(pdf.epw, 5, r.subtitle, **line)
        pdf.set_y(max(pdf.get_y() + 8, 44))
    else:
        centre = th["head"] == "center"
        pdf.set_text_color(*th["accent"])
        pdf.set_font("dv", "B", 20 if centre else 18)
        pdf.multi_cell(0, 10, r.title, align="C" if centre else "L", **line)
        pdf.set_text_color(*th["muted"])
        pdf.set_font("dv", "", 9.5)
        pdf.multi_cell(0, 5, r.subtitle, align="C" if centre else "L", **line)
        pdf.set_draw_color(*th["accent"])
        y = pdf.get_y() + 3
        pdf.set_line_width(0.7 if centre else 0.2)
        pdf.line(pdf.l_margin, y, pdf.w - pdf.r_margin, y)
        if centre:
            pdf.set_line_width(0.2)
            pdf.line(pdf.l_margin, y + 1.4, pdf.w - pdf.r_margin, y + 1.4)
        pdf.set_y(y + 6)

    for s in r.sections:
        if pdf.get_y() > pdf.h - 55:
            pdf.add_page()
        if s.heading:
            pdf.set_font("dv", "B", 13)
            pdf.set_text_color(*th["accent"])
            pdf.multi_cell(0, 7, s.heading, **line)
            pdf.ln(1)
        pdf.set_text_color(*th["ink"])
        if s.text:
            pdf.set_font("dv", "", 9.5)
            pdf.multi_cell(0, 5, s.text, **line)
            pdf.ln(2)
        if s.kpis:
            per = min(4, max(2, len(s.kpis)))
            w = (pdf.epw - 3 * (per - 1)) / per
            for i in range(0, len(s.kpis), per):
                if pdf.get_y() > pdf.h - 45:
                    pdf.add_page()
                y = pdf.get_y()
                for j, (label, value) in enumerate(s.kpis[i:i + per]):
                    x = pdf.l_margin + j * (w + 3)
                    pdf.set_fill_color(*th["soft"])
                    pdf.rect(x, y, w, 19, "F")
                    pdf.set_xy(x + 3, y + 2.5)
                    pdf.set_font("dv", "", 7.5)
                    pdf.set_text_color(*th["muted"])
                    pdf.cell(w - 6, 4, str(label)[:34])
                    pdf.set_xy(x + 3, y + 8.5)
                    v = fmt(value)
                    pdf.set_font("dv", "B", 13 if len(v) <= 12 else 10)
                    pdf.set_text_color(*th["ink"])
                    pdf.cell(w - 6, 7, v[:28])
                pdf.set_xy(pdf.l_margin, y + 22)
            pdf.ln(1)
        if s.chart and s.chart.get("values"):
            _pdf_chart(pdf, s.chart, th)
        if s.columns:
            pdf.set_font("dv", "", 8.5)
            pdf.set_text_color(*th["ink"])
            pdf.set_draw_color(215, 217, 226)
            pdf.set_line_width(0.1)
            pdf.set_fill_color(255, 255, 255)                     # the un-striped rows use the current fill (a chart leaves the accent behind)
            numeric = [any(is_num(row[i]) for row in s.rows if i < len(row)) for i in range(len(s.columns))]
            widths = [max(len(str(c)), *(len(fmt(row[i])) for row in s.rows[:200]), 4) if s.rows else len(str(c)) for i, c in enumerate(s.columns)]
            widths = [min(w, 38) for w in widths]
            head = FontFace(emphasis="BOLD", color=(255, 255, 255), fill_color=th["accent"]) if th["head"] == "band" \
                else FontFace(emphasis="BOLD", color=th["accent"], fill_color=th["soft"])
            with pdf.table(col_widths=tuple(widths), headings_style=head, cell_fill_color=th["soft"], cell_fill_mode="ROWS",
                           line_height=5, padding=1.4, borders_layout="HORIZONTAL_LINES",
                           text_align=tuple("RIGHT" if n else "LEFT" for n in numeric)) as t:
                t.row([str(c) for c in s.columns])
                for row in s.rows:
                    t.row([fmt(v) for v in row])
            pdf.ln(4)
    return bytes(pdf.output())


def _pdf_chart(pdf, chart: dict, th: dict) -> None:
    labels, values = [str(x) for x in chart["labels"]], [float(v) for v in chart["values"]]
    top = max(max(values), 0) or 1
    pdf.set_font("dv", "", 7.5)
    if chart.get("kind") == "line" and len(values) > 1:
        if pdf.get_y() > pdf.h - 75:
            pdf.add_page()
        x0, y0, w, h = pdf.l_margin, pdf.get_y() + 2, pdf.epw, 42
        pdf.set_draw_color(220, 222, 230)
        pdf.set_line_width(0.1)
        for k in range(5):
            pdf.line(x0, y0 + h * k / 4, x0 + w, y0 + h * k / 4)
        pts = [(x0 + w * i / (len(values) - 1), y0 + h - h * max(v, 0) / top) for i, v in enumerate(values)]
        pdf.set_draw_color(*th["accent"])
        pdf.set_line_width(0.6)
        for a, b in zip(pts, pts[1:]):
            pdf.line(*a, *b)
        pdf.set_text_color(*th["muted"])
        pdf.set_xy(x0, y0 - 4)
        pdf.cell(w, 4, f"max {fmt(top)}")
        pdf.set_xy(x0, y0 + h + 1)
        pdf.cell(w / 2, 4, labels[0])
        pdf.cell(w / 2, 4, labels[-1], align="R")
        pdf.set_xy(x0, y0 + h + 8)
        return
    for label, v in zip(labels[:25], values[:25]):                 # horizontal bars: long dish names stay readable
        if pdf.get_y() > pdf.h - 26:
            pdf.add_page()
        y = pdf.get_y()
        pdf.set_text_color(*th["ink"])
        pdf.set_x(pdf.l_margin)
        pdf.cell(48, 5.4, label[:30])
        bw = (pdf.epw - 80) * max(v, 0) / top
        pdf.set_fill_color(*th["accent"])
        pdf.rect(pdf.l_margin + 50, y + 1.2, max(bw, 0.4), 3.2, "F")
        pdf.set_xy(pdf.l_margin + 52 + bw, y)
        pdf.set_text_color(*th["muted"])
        pdf.cell(28, 5.4, fmt(v))
        pdf.set_xy(pdf.l_margin, y + 5.6)
    pdf.ln(3)


# ------------------------------------------------------------------------------------------------ Excel
def _cell_value(v):
    """Numbers stay numbers; text that a spreadsheet would read as a formula is neutralised."""
    if isinstance(v, Decimal):
        return float(v)
    if v is None or is_num(v):
        return v
    s = strip_invisible(str(v))
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s


def render_xlsx(r: Report, template: str) -> bytes:
    from openpyxl import Workbook
    from openpyxl.chart import BarChart, LineChart, Reference
    from openpyxl.styles import Alignment, Font, PatternFill

    th = TEMPLATES[template]
    hx = lambda c: "%02X%02X%02X" % c                                                   # noqa: E731
    band = th["head"] == "band"
    head_font = Font(bold=True, color="FFFFFF" if band else hx(th["accent"]))
    head_fill = PatternFill("solid", fgColor=hx(th["accent"] if band else th["soft"]))
    title_font = Font(bold=True, size=16, color=hx(th["accent"]))

    def put(ws, row, col, value, font=None, fill=None, wrap=False):
        c = ws.cell(row=row, column=col, value=_cell_value(value))
        if isinstance(c.value, str):
            c.data_type = "s"
        if is_num(c.value):
            c.number_format = "#,##0" if float(c.value).is_integer() else "#,##0.00"
        if font:
            c.font = font
        if fill:
            c.fill = fill
        if wrap:
            c.alignment = Alignment(wrap_text=True, vertical="top")
        return c

    wb = Workbook()
    ws = wb.active
    ws.title = "Summary"
    ws.column_dimensions["A"].width, ws.column_dimensions["B"].width = 44, 24
    put(ws, 1, 1, r.title, title_font)
    put(ws, 2, 1, r.subtitle, Font(color=hx(th["muted"])))
    n = 4
    used = {"Summary"}
    for i, s in enumerate(r.sections, 1):
        if s.heading and (s.text or s.kpis):
            put(ws, n, 1, s.heading, Font(bold=True, size=12, color=hx(th["accent"])))
            n += 1
        if s.text:
            put(ws, n, 1, s.text, wrap=True)
            ws.merge_cells(start_row=n, start_column=1, end_row=n, end_column=2)
            ws.row_dimensions[n].height = 15 * max(1, len(s.text) // 70 + s.text.count("\n") + 1)
            n += 1
        for label, value in s.kpis:
            put(ws, n, 1, label, fill=PatternFill("solid", fgColor=hx(th["soft"])))
            put(ws, n, 2, value, Font(bold=True))
            n += 1
        n += 1
        if not (s.columns or (s.chart and s.chart.get("values"))):
            continue
        name = re.sub(r"[\[\]:*?/\\']", " ", s.heading or f"Table {i}").strip()[:28] or f"Table {i}"
        while name in used:
            name = f"{name[:25]} {i}"
        used.add(name)
        sh = wb.create_sheet(name)
        cols = s.columns or ["", (s.chart or {}).get("label") or "Value"]
        rows = s.rows if s.columns else [list(p) for p in zip(s.chart["labels"], s.chart["values"])]
        for c, h in enumerate(cols, 1):
            put(sh, 1, c, h, head_font, head_fill)
        for y, row in enumerate(rows, 2):
            for c, v in enumerate(row, 1):
                put(sh, y, c, v)
        for c, h in enumerate(cols, 1):
            width = max([len(str(h))] + [len(fmt(row[c - 1])) for row in rows[:200] if c - 1 < len(row)])
            sh.column_dimensions[sh.cell(1, c).column_letter].width = min(max(width + 3, 10), 50)
        sh.freeze_panes = "A2"
        if s.chart and s.chart.get("values"):
            base = len(rows) + 4
            for y, (lb, v) in enumerate(zip(s.chart["labels"], s.chart["values"]), base):
                put(sh, y, 1, lb)
                put(sh, y, 2, v)
            ch = LineChart() if s.chart.get("kind") == "line" else BarChart()
            ch.title = s.chart.get("label") or s.heading
            ch.legend = None
            end = base + len(s.chart["values"]) - 1
            ch.add_data(Reference(sh, min_col=2, min_row=base, max_row=end), titles_from_data=False)
            ch.set_categories(Reference(sh, min_col=1, min_row=base, max_row=end))
            ch.width, ch.height = 22, 9
            sh.add_chart(ch, f"{sh.cell(1, len(cols) + 2).column_letter}2")
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


# ------------------------------------------------------------------------------------------------- HTML
def render_html(r: Report, template: str) -> bytes:
    th = TEMPLATES[template]
    rgb = lambda c: "rgb(%d,%d,%d)" % c                                                 # noqa: E731
    e = lambda v: html.escape(strip_invisible(str(v)), quote=True)                      # noqa: E731
    head = {"band": f"header{{background:{rgb(th['accent'])};color:#fff;padding:28px 32px;border-radius:18px}}header p{{opacity:.85}}",
            "center": f"header{{text-align:center;color:{rgb(th['accent'])};border-bottom:4px double {rgb(th['accent'])};padding:8px 0 16px}}body{{font-family:Georgia,'Times New Roman',serif}}",
            "plain": f"header{{border-bottom:1px solid {rgb(th['accent'])};padding:0 0 14px}}"}[th["head"]]
    css = (f"body{{margin:0 auto;max-width:900px;padding:32px 20px;font:14px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;color:{rgb(th['ink'])};background:#fff}}"
           f"h1{{margin:0;font-size:28px}}header p{{margin:6px 0 0}}h2{{margin:32px 0 12px;font-size:18px;color:{rgb(th['accent'])}}}"
           f".k{{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}}.k div{{background:{rgb(th['soft'])};border-radius:12px;padding:14px}}"
           f".k span{{display:block;font-size:12px;color:{rgb(th['muted'])}}}.k b{{font-size:21px}}"
           f".w{{overflow-x:auto}}table{{width:100%;border-collapse:collapse;font-size:13px}}th,td{{padding:8px 10px;text-align:left;border-bottom:1px solid #e3e5ec}}"
           f"th{{background:{rgb(th['soft'])};color:{rgb(th['accent'])}}}td.n,th.n{{text-align:right;font-variant-numeric:tabular-nums}}"
           f".bar{{display:grid;grid-template-columns:200px 1fr 120px;gap:10px;align-items:center;margin:4px 0;font-size:13px}}.bar i{{display:block;height:11px;border-radius:6px;background:{rgb(th['accent'])}}}.bar em{{font-style:normal;text-align:right}}"
           f"footer{{margin-top:40px;font-size:12px;color:{rgb(th['muted'])}}}@media print{{body{{padding:0}}header{{-webkit-print-color-adjust:exact;print-color-adjust:exact}}}}") + head
    parts = [f"<!doctype html><html><head><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">"
             f"<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>{e(r.title)}</title><style>{css}</style></head><body>"
             f"<header><h1>{e(r.title)}</h1><p>{e(r.subtitle)}</p></header>"]
    for s in r.sections:
        parts.append("<section>")
        if s.heading:
            parts.append(f"<h2>{e(s.heading)}</h2>")
        if s.text:
            parts.append("".join(f"<p>{e(p)}</p>" for p in s.text.split("\n") if p.strip()))
        if s.kpis:
            parts.append("<div class=\"k\">" + "".join(f"<div><span>{e(a)}</span><b>{e(fmt(b))}</b></div>" for a, b in s.kpis) + "</div>")
        if s.chart and s.chart.get("values"):
            vals = [float(v) for v in s.chart["values"]]
            top = max(max(vals), 0) or 1
            parts.append("".join(f"<div class=\"bar\"><span>{e(lb)}</span><span><i style=\"width:{max(v, 0) / top * 100:.1f}%\"></i></span><em>{e(fmt(v))}</em></div>"
                                 for lb, v in zip(s.chart["labels"], vals)))
        if s.columns:
            numeric = [any(is_num(row[i]) for row in s.rows if i < len(row)) for i in range(len(s.columns))]
            td = lambda tag, i, v: f"<{tag}{' class=n' if numeric[i] else ''}>{e(v)}</{tag}>"        # noqa: E731
            parts.append("<div class=\"w\"><table><thead><tr>" + "".join(td("th", i, c) for i, c in enumerate(s.columns)) + "</tr></thead><tbody>"
                         + "".join("<tr>" + "".join(td("td", i, fmt(v)) for i, v in enumerate(row[:len(s.columns)])) + "</tr>" for row in s.rows)
                         + "</tbody></table></div>")
        parts.append("</section>")
    parts.append(f"<footer>{e(_stamp())}</footer></body></html>")
    return "".join(parts).encode("utf-8")


# -------------------------------------------------------------------------------------------------- CSV
def render_csv(r: Report, template: str) -> bytes:
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow([_cell_value(r.title)])
    w.writerow([_cell_value(r.subtitle)])
    for s in r.sections:
        w.writerow([])
        if s.heading:
            w.writerow([_cell_value(s.heading)])
        if s.text:
            w.writerow([_cell_value(s.text)])
        for a, b in s.kpis:
            w.writerow([_cell_value(a), _cell_value(b)])
        if s.columns:
            w.writerow([_cell_value(c) for c in s.columns])
            w.writerows([[_cell_value(v) for v in row] for row in s.rows])
        elif s.chart and s.chart.get("values"):
            w.writerows([[_cell_value(a), _cell_value(b)] for a, b in zip(s.chart["labels"], s.chart["values"])])
    return out.getvalue().encode("utf-8-sig")


RENDER = {"pdf": render_pdf, "xlsx": render_xlsx, "html": render_html, "csv": render_csv}


def render(report: Report, fmt_name: str, template: str) -> bytes:
    return RENDER[fmt_name](report, template)


# --------------------------------------------------------------------------------- standard reports
_L = {
    # key: (en, ru, uz)
    "business_overview": ("Business overview", "Обзор бизнеса", "Biznes sharhi"), "sales": ("Sales report", "Отчёт по продажам", "Savdo hisoboti"),
    "menu_performance": ("Menu performance", "Эффективность меню", "Menyu samaradorligi"), "stock": ("Stock report", "Отчёт по складу", "Ombor hisoboti"),
    "finance": ("Profit and loss", "Прибыли и убытки", "Foyda va zarar"), "operations": ("Operations report", "Операционный отчёт", "Operatsion hisobot"),
    "period": ("Period", "Период", "Davr"), "key": ("Key figures", "Ключевые показатели", "Asosiy ko'rsatkichlar"),
    "revenue": ("Revenue (UZS)", "Выручка (сум)", "Tushum (so'm)"), "orders": ("Orders", "Заказы", "Buyurtmalar"), "ticket": ("Average ticket (UZS)", "Средний чек (сум)", "O'rtacha chek (so'm)"),
    "daily": ("Revenue by day", "Выручка по дням", "Kunlik tushum"), "day": ("Day", "День", "Kun"), "channels": ("By channel", "По каналам", "Kanallar bo'yicha"),
    "channel": ("Channel", "Канал", "Kanal"), "top": ("Top dishes", "Лучшие блюда", "Eng ko'p sotilgan taomlar"), "dish": ("Dish", "Блюдо", "Taom"), "sold": ("Sold", "Продано", "Sotildi"),
    "cost": ("Food cost (UZS)", "Себестоимость (сум)", "Tannarx (so'm)"), "profit": ("Profit (UZS)", "Прибыль (сум)", "Foyda (so'm)"), "fcp": ("Food cost %", "Фудкост %", "Tannarx %"),
    "low": ("Low stock", "Мало на складе", "Kamayib qolgan"), "ingredient": ("Ingredient", "Ингредиент", "Masalliq"), "unit": ("Unit", "Ед.", "Birlik"), "available": ("Available", "Доступно", "Mavjud"),
    "level": ("Low level", "Минимум", "Minimal daraja"), "expiring": ("Expiring within 7 days", "Истекает за 7 дней", "7 kunda muddati tugaydi"), "expires": ("Expires", "Срок", "Muddati"),
    "onhand": ("On hand", "В наличии", "Qoldiq"), "reorder": ("Suggested reorder", "Что заказать", "Buyurtma tavsiyasi"), "qty": ("Quantity", "Количество", "Miqdor"),
    "waste": ("Waste", "Списания", "Isrof"), "value": ("Value (UZS)", "Стоимость (сум)", "Qiymat (so'm)"),
    "gross": ("Gross profit (UZS)", "Валовая прибыль (сум)", "Yalpi foyda (so'm)"), "net": ("Net profit (UZS)", "Чистая прибыль (сум)", "Sof foyda (so'm)"), "margin": ("Net margin %", "Чистая маржа %", "Sof marja %"),
    "line": ("Line", "Статья", "Modda"), "amount": ("Amount (UZS)", "Сумма (сум)", "Summa (so'm)"), "previous": ("Previous period (UZS)", "Прошлый период (сум)", "Oldingi davr (so'm)"),
    "discounts": ("Discounts", "Скидки", "Chegirmalar"), "fees": ("Delivery fees", "Плата за доставку", "Yetkazish haqi"), "cogs": ("Cost of goods sold", "Себестоимость продаж", "Sotilgan mahsulot tannarxi"),
    "expenses": ("Operating expenses", "Операционные расходы", "Operatsion xarajatlar"), "bycat": ("Expenses by category", "Расходы по категориям", "Toifalar bo'yicha xarajatlar"),
    "category": ("Category", "Категория", "Toifa"), "status": ("Orders by status", "Заказы по статусам", "Holat bo'yicha buyurtmalar"), "state": ("Status", "Статус", "Holat"),
    "couriers": ("Courier deliveries", "Доставки курьеров", "Kuryer yetkazmalari"), "courier": ("Courier", "Курьер", "Kuryer"), "delivered": ("Delivered", "Доставлено", "Yetkazildi"),
    "complaints": ("Complaints", "Жалобы", "Shikoyatlar"), "count": ("Count", "Количество", "Soni"), "about": ("About the business", "О бизнесе", "Biznes haqida"),
    "name": ("Name", "Название", "Nomi"), "address": ("Address", "Адрес", "Manzil"), "phone": ("Phone", "Телефон", "Telefon"), "dishes": ("Active dishes", "Активные блюда", "Faol taomlar"),
    "tables": ("Tables", "Столы", "Stollar"), "staff": ("Active staff", "Сотрудники", "Faol xodimlar"), "lowcount": ("Ingredients running low", "Ингредиентов мало", "Kam qolgan masalliqlar"),
    "note_sales": ("Served and paid orders only.", "Только выполненные и оплаченные заказы.", "Faqat bajarilgan va to'langan buyurtmalar."),
}
_CODES = {
    # database codes shown in reports: (en, ru, uz)
    "dine_in": ("Dine-in", "В зале", "Zalda"), "pickup": ("Pickup", "Самовывоз", "Olib ketish"), "delivery": ("Delivery", "Доставка", "Yetkazib berish"),
    "pending": ("New", "Новый", "Yangi"), "accepted": ("Accepted", "Принят", "Qabul qilingan"), "preparing": ("Preparing", "Готовится", "Tayyorlanmoqda"), "ready": ("Ready", "Готов", "Tayyor"),
    "out_for_delivery": ("On the way", "В пути", "Yo'lda"), "served": ("Completed", "Выполнен", "Bajarilgan"), "cancelled": ("Cancelled", "Отменён", "Bekor qilingan"),
    "rent": ("Rent", "Аренда", "Ijara"), "salaries": ("Salaries", "Зарплаты", "Ish haqi"), "utilities": ("Utilities", "Коммунальные услуги", "Kommunal xizmatlar"), "supplies": ("Supplies", "Расходные материалы", "Sarf materiallari"),
    "marketing": ("Marketing", "Маркетинг", "Marketing"), "maintenance": ("Maintenance", "Обслуживание", "Ta'mirlash"), "taxes": ("Taxes", "Налоги", "Soliqlar"), "other": ("Other", "Прочее", "Boshqa"),
    "not_delivered": ("Not delivered", "Не доставлено", "Yetib kelmagan"), "wrong_order": ("Wrong order", "Перепутан заказ", "Boshqa taom"), "missing_items": ("Missing items", "Не хватает позиций", "Yetishmayotgan mahsulot"),
    "late": ("Late", "Опоздание", "Kechikish"), "quality": ("Food quality", "Качество еды", "Taom sifati"), "courier": ("Courier behaviour", "Поведение курьера", "Kuryer munosabati"),
    "open": ("Open", "Открыта", "Ochiq"), "in_progress": ("In progress", "В работе", "Jarayonda"), "resolved": ("Resolved", "Решена", "Hal qilingan"), "rejected": ("Rejected", "Отклонена", "Rad etilgan"),
    "g": ("g", "г", "g"), "ml": ("ml", "мл", "ml"), "piece": ("pcs", "шт", "dona"),
}
_DAY = "(o.served_at AT TIME ZONE 'Asia/Tashkent')::date"
_PAID = f"o.status = 'served' AND o.paid AND {_DAY} BETWEEN %s AND %s"


def _sales_rows(conn, a: date, b: date):
    days = conn.execute("SELECT day, orders, revenue FROM daily_sales WHERE day BETWEEN %s AND %s ORDER BY day", (a, b)).fetchall()
    chans = conn.execute(f"SELECT o.channel, COUNT(*)::int AS n, SUM((SELECT SUM(qty*unit_price) FROM order_items WHERE order_id=o.order_id) - o.discount + o.delivery_fee) AS rev "
                         f"FROM orders o WHERE {_PAID} GROUP BY o.channel ORDER BY rev DESC", (a, b)).fetchall()
    return days, chans


def _top(conn, a: date, b: date, lang: str, limit: int = 15):
    rows = conn.execute(f"SELECT m.menu_id, m.name, SUM(oi.qty)::int AS sold, SUM(oi.qty*oi.unit_price) AS rev, SUM(oi.qty*COALESCE(oi.unit_cost, dc.cost)) AS cost "
                        f"FROM orders o JOIN order_items oi USING (order_id) JOIN menu_items m USING (menu_id) JOIN dish_cost dc ON dc.menu_id = m.menu_id "
                        f"WHERE {_PAID} GROUP BY m.menu_id, m.name ORDER BY rev DESC LIMIT %s", (a, b, limit)).fetchall()
    return localize(conn, rows, "menu_item", lang=lang, id_key="menu_id")


def standard_report(kind: str, a: date, b: date, lang: str = "en") -> Report:
    from . import ai_tools
    from .services import costing, finance
    i = {"en": 0, "ru": 1, "uz": 2}.get(lang, 0)
    T = lambda k: _L[k][i]                                                              # noqa: E731
    C = lambda code: _CODES[code][i] if code in _CODES else code                         # noqa: E731
    money = lambda v: int(round(float(v or 0)))                                         # noqa: E731
    days = (b - a).days + 1
    r = Report(title=T(kind), subtitle=f"{T('period')}: {a:%Y-%m-%d} – {b:%Y-%m-%d}")
    add = r.sections.append
    with db.tx() as conn:
        cafe = conn.execute("SELECT name, address, phone FROM cafe_settings WHERE id = 1").fetchone() or {}
        r.title = f"{T(kind)} · {cafe['name']}" if cafe.get("name") else T(kind)
        if kind in ("sales", "business_overview"):
            ds, chans = _sales_rows(conn, a, b)
            orders = sum(d["orders"] for d in ds)
            revenue = money(sum(d["revenue"] for d in ds))
            if kind == "business_overview":
                c = conn.execute("SELECT (SELECT COUNT(*) FROM menu_items WHERE active) AS dishes, (SELECT COUNT(*) FROM dining_tables) AS tables, "
                                 "(SELECT COUNT(*) FROM users WHERE role <> 'customer' AND status = 'active') AS staff, "
                                 "(SELECT COUNT(*) FROM stock_balance WHERE is_low) AS low").fetchone()
                add(Section(T("about"), columns=[T("name"), T("address"), T("phone")], rows=[[cafe.get("name"), cafe.get("address"), cafe.get("phone")]],
                            kpis=[(T("dishes"), c["dishes"]), (T("tables"), c["tables"]), (T("staff"), c["staff"]), (T("lowcount"), c["low"])]))
            add(Section(T("key"), T("note_sales"), kpis=[(T("revenue"), revenue), (T("orders"), orders), (T("ticket"), round(revenue / orders) if orders else 0)]))
            if ds:
                add(Section(T("daily"), chart={"kind": "line", "labels": [str(d["day"]) for d in ds], "values": [money(d["revenue"]) for d in ds], "label": T("revenue")},
                            columns=[T("day"), T("orders"), T("revenue")] if kind == "sales" else [],
                            rows=[[str(d["day"]), d["orders"], money(d["revenue"])] for d in ds] if kind == "sales" else []))
            add(Section(T("channels"), columns=[T("channel"), T("orders"), T("revenue")], rows=[[C(c["channel"]), c["n"], money(c["rev"])] for c in chans]))
            top = _top(conn, a, b, lang, 15 if kind == "sales" else 5)
            add(Section(T("top"), columns=[T("dish"), T("sold"), T("revenue")], rows=[[t["name"], t["sold"], money(t["rev"])] for t in top]))
        if kind == "menu_performance":
            top = _top(conn, a, b, lang, 100)
            rev, cost = sum(float(t["rev"]) for t in top), sum(float(t["cost"] or 0) for t in top)
            add(Section(T("key"), T("note_sales"), kpis=[(T("revenue"), money(rev)), (T("cost"), money(cost)), (T("profit"), money(rev - cost)), (T("fcp"), round(cost / rev * 100, 1) if rev else 0)]))
            best = sorted(top, key=lambda t: float(t["rev"]) - float(t["cost"] or 0), reverse=True)
            add(Section(T("profit"), chart={"kind": "bar", "labels": [t["name"] for t in best[:10]], "values": [money(float(t["rev"]) - float(t["cost"] or 0)) for t in best[:10]], "label": T("profit")}))
            add(Section(T("top"), columns=[T("dish"), T("sold"), T("revenue"), T("cost"), T("profit"), T("fcp")],
                        rows=[[t["name"], t["sold"], money(t["rev"]), money(t["cost"]), money(float(t["rev"]) - float(t["cost"] or 0)),
                               round(float(t["cost"] or 0) / float(t["rev"]) * 100, 1) if t["rev"] else 0] for t in best]))
        if kind == "finance":
            p = finance.profit_and_loss(conn, a, b)
            add(Section(T("key"), kpis=[(T("revenue"), money(p["revenue"])), (T("gross"), money(p["gross_profit"])), (T("net"), money(p["net_profit"])),
                                        (T("margin"), float(p["net_margin_pct"]) if p["net_margin_pct"] is not None else "–")]))
            lines = (("revenue", "revenue"), ("discounts", "discounts"), ("fees", "delivery_fees"), ("cogs", "cogs"), ("gross", "gross_profit"), ("waste", "waste"), ("expenses", "expenses_total"), ("net", "net_profit"))
            add(Section(T("finance"), columns=[T("line"), T("amount"), T("previous")], rows=[[T(lb), money(p[k]), money(p["prev"][k])] for lb, k in lines]))
            ex = sorted(((k, money(v)) for k, v in p["expenses"].items() if v), key=lambda x: -x[1])
            if ex:
                add(Section(T("bycat"), chart={"kind": "bar", "labels": [C(k) for k, _ in ex], "values": [v for _, v in ex], "label": T("amount")},
                            columns=[T("category"), T("amount")], rows=[[C(k), v] for k, v in ex]))
        if kind == "operations":
            st = conn.execute("SELECT status, COUNT(*)::int AS n FROM orders WHERE (created_at AT TIME ZONE 'Asia/Tashkent')::date BETWEEN %s AND %s GROUP BY status ORDER BY n DESC", (a, b)).fetchall()
            _, chans = _sales_rows(conn, a, b)
            co = conn.execute(f"SELECT u.name, COUNT(*)::int AS n FROM orders o JOIN users u ON u.user_id = o.courier_id WHERE {_PAID} GROUP BY u.user_id, u.name ORDER BY n DESC LIMIT 30", (a, b)).fetchall()
            cm = conn.execute("SELECT category, status, COUNT(*)::int AS n FROM complaints WHERE (created_at AT TIME ZONE 'Asia/Tashkent')::date BETWEEN %s AND %s GROUP BY category, status ORDER BY n DESC", (a, b)).fetchall()
            add(Section(T("status"), columns=[T("state"), T("orders")], rows=[[C(x["status"]), x["n"]] for x in st]))
            add(Section(T("channels"), columns=[T("channel"), T("orders"), T("revenue")], rows=[[C(c["channel"]), c["n"], money(c["rev"])] for c in chans]))
            add(Section(T("couriers"), columns=[T("courier"), T("delivered")], rows=[[c["name"], c["n"]] for c in co]))
            add(Section(T("complaints"), columns=[T("category"), T("state"), T("count")], rows=[[C(c["category"]), C(c["status"]), c["n"]] for c in cm]))
        if kind == "stock":
            waste = costing.waste_report(conn, min(days, 365))
    if kind == "stock":
        low, exp, sug = ai_tools.get_low_stock(), ai_tools.get_expiring_batches(7), ai_tools.suggest_reorder()
        with db.tx() as conn:                                               # ingredient names in the report language
            tr = {x["name"]: x["value"] for x in conn.execute("SELECT i.name, t.value FROM ingredients i JOIN translations t ON t.entity = 'ingredient' "
                                                              "AND t.entity_id = i.ingredient_id AND t.field = 'name' AND t.lang = %s", (lang,)).fetchall()}
        N = lambda n: tr.get(n, n)                                          # noqa: E731
        add(Section(T("low"), columns=[T("ingredient"), T("unit"), T("available"), T("level")], rows=[[N(x["name"]), C(x["unit"]), float(x["available"]), float(x["low_level"])] for x in low]))
        add(Section(T("expiring"), columns=[T("ingredient"), T("unit"), T("onhand"), T("expires")], rows=[[N(x["ingredient"]), C(x["unit"]), float(x["on_hand"]), str(x["expires_on"])] for x in exp]))
        add(Section(T("reorder"), columns=[T("ingredient"), T("unit"), T("qty")], rows=[[N(x["name"]), C(x["unit"]), x["suggested_qty"]] for x in sug]))
        add(Section(T("waste"), kpis=[(T("value"), money(waste["total_value"]))], columns=[T("ingredient"), T("unit"), T("qty"), T("value")],
                    rows=[[N(w["name"]), C(w["unit"]), float(w["qty"]), money(w["value"])] for w in waste["items"][:40]]))
    for sec in r.sections:                                  # an empty table reads as broken: show a dash row instead
        if sec.columns and not sec.rows:
            sec.rows = [["—"] + [""] * (len(sec.columns) - 1)]
    return r


def default_range(date_from: str | None, date_to: str | None) -> tuple[date, date]:
    today = datetime.now(TZ).date()
    try:
        b = date.fromisoformat(date_to) if date_to else today
        a = date.fromisoformat(date_from) if date_from else b - timedelta(days=29)
    except (TypeError, ValueError):
        raise ValueError("dates must be YYYY-MM-DD")
    if a > b:
        a, b = b, a
    return max(a, b - timedelta(days=366)), b
