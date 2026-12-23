"""Educational report export: PDF, CSV, Excel and JSON."""
import csv
import io
import json
from xml.sax.saxutils import escape

import numpy as np
from openpyxl import Workbook
from reportlab.graphics.shapes import Drawing, Line, PolyLine, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

DISCLAIMER = ("Educational and experimental use only. AIOTA Smart Health Lab is not a medical device; "
              "nothing in this report is a diagnosis or a clinical measurement.")


def _safe_cell(value):
    """Stop spreadsheet programs from treating user text as a formula."""
    return "'" + value if isinstance(value, str) and value[:1] in ("=", "+", "-", "@") else value


def _mode_label(mode: str) -> str:
    return "SIMULATED DATA - not measured from a person or sensor" if mode == "simulation" else "Hardware acquisition"


def _minmax(x: np.ndarray, points: int = 600) -> tuple[np.ndarray, np.ndarray]:
    if x.size <= points:
        return np.arange(x.size), x
    step = x.size // (points // 2)
    trimmed = x[: step * (x.size // step)].reshape(-1, step)
    idx = np.sort(np.stack([trimmed.argmin(1), trimmed.argmax(1)], 1), 1) + np.arange(trimmed.shape[0])[:, None] * step
    idx = idx.ravel()
    return idx, x[idx]


def _plot(x: np.ndarray, fs: float, unit: str, seconds: float = 8) -> Drawing:
    x = x[: int(fs * seconds)]
    w, h, left, bottom = 500, 130, 45, 22
    d = Drawing(w, h)
    lo, hi = float(x.min()), float(x.max())
    span = (hi - lo) or 1
    for k in range(5):
        y = bottom + k * (h - bottom - 8) / 4
        d.add(Line(left, y, w, y, strokeColor=colors.HexColor("#dddddd"), strokeWidth=0.4))
        d.add(String(2, y - 3, f"{lo + span * k / 4:.3g}", fontSize=7))
    idx, values = _minmax(x)
    pts = []
    for i, v in zip(idx, values):
        pts += [left + (w - left) * i / max(1, x.size - 1), bottom + (v - lo) / span * (h - bottom - 8)]
    if len(pts) >= 4:
        d.add(PolyLine(pts, strokeColor=colors.HexColor("#0e7490"), strokeWidth=0.8))
    d.add(String(left, 8, "0 s", fontSize=7))
    d.add(String(w - 30, 8, f"{x.size / fs:.1f} s", fontSize=7))
    d.add(String(w / 2, 8, f"Time (s)   |   Amplitude ({unit})", fontSize=7))
    return d


def pdf(ctx: dict, waves: dict) -> bytes:
    styles = getSampleStyleSheet()
    out = io.BytesIO()
    doc = SimpleDocTemplate(out, pagesize=A4, title="AIOTA experiment report", leftMargin=40, rightMargin=40)
    text = lambda s, style="BodyText": Paragraph(escape(str(s) or "-").replace("\n", "<br/>"), styles[style])
    story = [text("AIOTA SMART HEALTH LAB", "Title"), text("Explore. Measure. Analyze. Innovate."),
             Spacer(1, 6), text(_mode_label(ctx["mode"]), "Heading2")]
    rows = [[text(k), text(v)] for k, v in ctx["fields"]]
    table = Table(rows, colWidths=[140, 370])
    table.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cccccc")),
                               ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    story += [table, Spacer(1, 10)]
    for channel, (x, fs, unit) in waves.items():
        story += [text(f"{channel} waveform ({fs:g} samples/s, first {min(8, x.size / fs):.1f} s)"
                       + (" - SIMULATED" if ctx["mode"] == "simulation" else ""), "Heading3"), _plot(x, fs, unit)]
    for title, body in ctx["sections"]:
        story += [text(title, "Heading3"), text(body)]
    story += [Spacer(1, 16), text(DISCLAIMER, "Italic")]
    doc.build(story)
    return out.getvalue()


def as_csv(ctx: dict, waves: dict) -> bytes:
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["# " + _mode_label(ctx["mode"])])
    w.writerow(["# " + DISCLAIMER])
    w.writerow(["channel", "time_s", "value", "unit", "mode"])
    for channel, (x, fs, unit) in waves.items():
        w.writerows([channel, f"{i / fs:.4f}", f"{v:.5g}", unit, ctx["mode"]] for i, v in enumerate(x))
    return out.getvalue().encode("utf-8")


def xlsx(ctx: dict, waves: dict) -> bytes:
    wb = Workbook(write_only=True)
    info = wb.create_sheet("Report")
    info.append(["AIOTA SMART HEALTH LAB"])
    info.append([_mode_label(ctx["mode"])])
    for k, v in ctx["fields"] + ctx["sections"]:
        info.append([k, _safe_cell(v)])
    info.append([DISCLAIMER])
    for channel, (x, fs, unit) in waves.items():
        ws = wb.create_sheet(channel[:30])
        ws.append(["time_s", f"value_{unit}", "mode"])
        for i, v in enumerate(x[:1_000_000]):
            ws.append([round(i / fs, 4), float(v), ctx["mode"]])
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def as_json(ctx: dict, waves: dict) -> bytes:
    return json.dumps({"mode": ctx["mode"], "mode_label": _mode_label(ctx["mode"]), "disclaimer": DISCLAIMER,
                       "fields": dict(ctx["fields"]), "sections": dict(ctx["sections"]),
                       "waveforms": {c: {"sample_rate": fs, "unit": unit, "samples": np.round(x, 5).tolist()}
                                     for c, (x, fs, unit) in waves.items()}}).encode("utf-8")


FORMATS = {
    "pdf": (pdf, "application/pdf"),
    "csv": (as_csv, "text/csv"),
    "xlsx": (xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    "json": (as_json, "application/json"),
}
