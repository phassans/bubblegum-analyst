#!/usr/bin/env python3
"""Generate synthetic, deliberately messy multifamily sample data with an answer key.

Everything here is fictional: properties, residents, numbers. The files imitate the
layout quirks of real property-management exports so ingestion, the scanner, the
investigators and the critic can be tested against known answers.

Usage: python generate.py   (needs openpyxl)  -> writes ./out/
"""
import copy
import csv
import datetime as dt
import json
import random
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font

OUT = Path(__file__).parent / "out"
rng = random.Random(42)
D = dt.date
V1, V2 = D(2026, 10, 31), D(2026, 11, 30)
MONTHS = [D(2025, 12, 1)] + [D(2026, m, 1) for m in range(1, 12)]  # Dec 2025 .. Nov 2026
EXCEL_EPOCH = D(1899, 12, 30)

FIRST = ["Avery", "Jordan", "Riley", "Casey", "Morgan", "Taylor", "Quinn", "Jamie", "Rowan", "Drew",
         "Skyler", "Parker", "Reese", "Emerson", "Hayden", "Sawyer", "Logan", "Kendall", "Blake", "Cameron"]
LAST = ["Alvarez", "Brooks", "Chen", "Dawson", "Ellis", "Foster", "Garcia", "Hughes", "Iqbal", "Jensen",
        "Kowalski", "Lambert", "Moreno", "Nguyen", "Okafor", "Patel", "Quintero", "Russo", "Silva", "Turner",
        "Usman", "Vance", "Whitaker", "Xu", "Young", "Zimmer"]


def fake_name():
    return f"{rng.choice(LAST)}, {rng.choice(FIRST)}"


def month_end(y, m):
    nxt = D(y + (m == 12), m % 12 + 1, 1)
    return nxt - dt.timedelta(days=1)


def add_months(d, n):
    y, m = d.year + (d.month - 1 + n) // 12, (d.month - 1 + n) % 12 + 1
    return month_end(y, m)


# ---------------------------------------------------------------- units

def maple_units():
    two_br = {1, 4, 5, 8, 10, 12, 15, 18, 21, 24, 25, 28, 30, 32, 35, 38}
    units = []
    for fl in (1, 2, 3):
        for k in range(1, 41):
            t = "2BR" if k in two_br else ("3BR" if k in (20, 40) else "1BR")
            units.append(dict(unit=f"{fl}{k:02d}", bldg="A" if k <= 20 else "B", floor=fl, type=t,
                              sqft={"1BR": 720, "2BR": 980, "3BR": 1210}[t],
                              market={"1BR": 1150, "2BR": 1450, "3BR": 1750}[t]))
    return units


def oak_units():
    units = []
    for b in "ABC":
        for fl in (1, 2, 3):
            for k in range(1, 21):
                t = "1BR" if k <= 8 else ("2BR" if k <= 17 else "3BR")
                units.append(dict(unit=f"{b}{fl}{k:02d}", bldg=b, floor=fl, type=t,
                                  sqft={"1BR": 760, "2BR": 1040, "3BR": 1290}[t],
                                  market={"1BR": 1325, "2BR": 1595, "3BR": 1895}[t]))
    return units


def pine_units():
    units = []
    for b in "AB":
        for fl in (1, 2, 3, 4):
            for k in range(1, 13):
                t = "1BR" if k <= 6 else "2BR"
                units.append(dict(unit=f"{b}-{fl}{k:02d}", bldg=b, floor=fl, type=t,
                                  sqft={"1BR": 690, "2BR": 935}[t], market={"1BR": 1050, "2BR": 1295}[t]))
    return units


# ---------------------------------------------------------------- residents

def occupant(u, lease_end=None, gap=None, avoid_june=False, move_in=None):
    if gap is None:
        gap = rng.choice([0, 0, 0, 25, 40, 60, 75, 90, 110])
    if lease_end is None:
        while True:
            lease_end = add_months(D(2026, 11, 1), rng.randint(1, 12))  # Dec 2026 .. Nov 2027
            if not (avoid_june and lease_end.month == 6):
                break
    lease_start = D(lease_end.year - 1, lease_end.month, 1) if lease_end.day > 27 else \
        D(lease_end.year - 1, lease_end.month, lease_end.day) + dt.timedelta(days=1)
    if move_in is None:
        move_in = D(lease_start.year - rng.choice([0, 0, 0, 1, 1, 2, 3]), lease_start.month, lease_start.day)
    rent = u["market"] - gap
    charges = [("rnt", rent)]
    if rng.random() < 0.35:
        charges.append(("prk", 35))
    if rng.random() < 0.25:
        charges.append(("pet", 40))
    if rng.random() < 0.5:
        charges.append(("trsh", 15))
    return dict(status="occupied", resident=f"t{rng.randint(1000000, 9999999)}", name=fake_name(),
                lease_rent=rent, deposit=rng.choice([300, 500, u["market"]]), move_in=move_in,
                lease_end=lease_end, move_out=None, past_due=0.0, charges=charges, vacant_since=None,
                future=None)


def vacant(since, future=None):
    return dict(status="vacant", resident="VACANT", name="VACANT", lease_rent=None, deposit=0, move_in=None,
                lease_end=None, move_out=since, past_due=0.0, charges=[], vacant_since=since, future=future)


def nonrev(kind):
    label = {"model": ("MODEL", "Model Unit"), "down": ("DOWN", "Down - water damage")}[kind]
    return dict(status=kind, resident=label[0], name=label[1], lease_rent=None, deposit=0, move_in=None,
                lease_end=None, move_out=None, past_due=0.0, charges=[], vacant_since=None, future=None)


def future_applicant(u, move_in):
    return dict(resident=f"p{rng.randint(1000000, 9999999)}", name=fake_name(), rent=u["market"],
                deposit=500, move_in=move_in, lease_end=add_months(move_in, 12))


def spread_past_due(snapshot, units_by_id, pct, weights_by_bldg, n_units):
    """Assign past-due balances so that total / rent billed == pct exactly (to the cent)."""
    occ = [u for u in units_by_id.values() if snapshot[u["unit"]]["status"] in ("occupied", "notice")]
    billed = sum(snapshot[u["unit"]]["lease_rent"] for u in occ)
    target = round(billed * pct / 100, 2)
    pool = []
    for b, w in weights_by_bldg.items():
        cands = [u for u in occ if u["bldg"] == b]
        k = max(1, round(n_units * w))
        pool += rng.sample(cands, min(k, len(cands)))
    raw = [rng.uniform(0.4, 1.6) for _ in pool]
    s = sum(raw)
    total = 0.0
    for i, (u, r) in enumerate(zip(pool, raw)):
        amt = round(target * r / s, 2) if i < len(pool) - 1 else round(target - total, 2)
        snapshot[u["unit"]]["past_due"] = amt
        total += amt
    return billed, target


# ---------------------------------------------------------------- property scenarios

def build_maple():
    units = maple_units()
    by_id = {u["unit"]: u for u in units}
    base = {u["unit"]: occupant(u) for u in units}
    base["301"] = nonrev("model")
    base["236"] = nonrev("down")
    # Planted: six floor-1 2BR units in building A that moved out Sep 30 - Oct 15 and are slow to turn.
    slow = {"104": D(2026, 9, 30), "108": D(2026, 10, 3), "112": D(2026, 10, 6),
            "101": D(2026, 10, 9), "115": D(2026, 10, 12), "110": D(2026, 10, 15)}
    v1_vacant = {"205": D(2026, 9, 25), "214": D(2026, 10, 2), "322": D(2026, 10, 9),
                 "327": D(2026, 10, 14), "133": D(2026, 10, 20)}
    v2_new = {"117": D(2026, 11, 12), "209": D(2026, 11, 15), "226": D(2026, 11, 18),
              "314": D(2026, 11, 21), "339": D(2026, 11, 24)}

    v1 = copy.deepcopy(base)
    v2 = copy.deepcopy(base)
    future_dates = [D(2026, 11, 5), D(2026, 11, 6), D(2026, 11, 8), D(2026, 11, 9), D(2026, 11, 10), D(2026, 11, 12)]
    for (uid, since), fd in zip(slow.items(), future_dates):
        v1[uid] = vacant(since, future=future_applicant(by_id[uid], fd))  # pre-leased at Oct 31
        v2[uid] = vacant(since)                                             # applicants cancelled by Nov 30
    for uid, since in v1_vacant.items():
        v1[uid] = vacant(since)
        mi = since + dt.timedelta(days=rng.randint(30, 45))
        v2[uid] = occupant(by_id[uid], lease_end=add_months(mi, 12), move_in=mi)
    for uid, mo in v2_new.items():
        v1[uid]["status"] = "notice"
        v1[uid]["move_out"] = mo
        v2[uid] = vacant(mo)
    spread_past_due(v1, by_id, 1.8, {"A": 0.5, "B": 0.5}, 6)
    spread_past_due(v2, by_id, 1.9, {"A": 0.5, "B": 0.5}, 6)
    return units, v1, v2, dict(slow=slow)


def build_oak():
    units = oak_units()
    by_id = {u["unit"]: u for u in units}
    ids = [u["unit"] for u in units]
    rng.shuffle(ids)
    june40, ltl14 = ids[:40], ids[40:54]
    v1_vac, v2_extra = ids[54:63], ids[63:67]
    base = {}
    for u in units:
        uid = u["unit"]
        if uid in june40:
            base[uid] = occupant(u, lease_end=D(2027, 6, rng.choice([15, 30, 30, 30])), avoid_june=False)
        elif uid in ltl14:
            le = rng.choice([D(2026, 12, 15), D(2026, 12, 31), D(2027, 1, 15), D(2027, 1, 29)])
            base[uid] = occupant(u, lease_end=le, gap=180)
        else:
            base[uid] = occupant(u, avoid_june=True)
    v1 = copy.deepcopy(base)
    v2 = copy.deepcopy(base)
    for uid in v1_vac:
        since = V1 - dt.timedelta(days=rng.randint(5, 40))
        v1[uid] = vacant(since)
    for uid in v1_vac[:6]:
        v2[uid] = copy.deepcopy(v1[uid])
    for uid in v1_vac[6:]:
        mi = D(2026, 11, rng.randint(3, 20))
        v2[uid] = occupant(by_id[uid], lease_end=add_months(mi, 12), move_in=mi, avoid_june=True)
    for uid in v2_extra:
        mo = V2 - dt.timedelta(days=rng.randint(3, 25))
        v1[uid]["status"] = "notice"
        v1[uid]["move_out"] = mo
        v2[uid] = vacant(mo)
    spread_past_due(v1, by_id, 3.1, {"A": 0.34, "B": 0.33, "C": 0.33}, 10)
    spread_past_due(v2, by_id, 5.6, {"A": 0.12, "B": 0.44, "C": 0.44}, 16)
    return units, v1, v2, dict(june40=sorted(june40), ltl14=sorted(ltl14))


def build_pine():
    units = pine_units()
    by_id = {u["unit"]: u for u in units}
    base = {u["unit"]: occupant(u) for u in units}
    v1 = copy.deepcopy(base)
    v2 = copy.deepcopy(base)
    for uid, since in {"A-203": D(2026, 10, 10), "A-409": D(2026, 10, 22), "B-105": D(2026, 9, 28), "B-311": D(2026, 10, 25)}.items():
        v1[uid] = vacant(since)
    for uid in ("A-203", "B-311"):
        v2[uid] = copy.deepcopy(v1[uid])
    for uid in ("A-409", "B-105"):
        mi = D(2026, 11, rng.randint(4, 18))
        v2[uid] = occupant(by_id[uid], lease_end=add_months(mi, 12), move_in=mi)
    for uid, mo in {"A-112": D(2026, 11, 14), "B-207": D(2026, 11, 21)}.items():
        v1[uid]["status"] = "notice"
        v1[uid]["move_out"] = mo
        v2[uid] = vacant(mo)
    spread_past_due(v1, by_id, 2.2, {"A": 0.6, "B": 0.4}, 6)
    spread_past_due(v2, by_id, 3.2, {"A": 0.6, "B": 0.4}, 8)
    return units, v1, v2, {}


# ---------------------------------------------------------------- writers: Yardi-style rent roll (xlsx)

RR_HEADER = ["Unit", "Unit Type", "Unit Sq Ft", "Resident", "Name", "Market Rent", "Charge Code", "Amount",
             "Resident Deposit", "Other Deposit", "Move In", "Lease Expiration", "Move Out", "Balance"]


def yardi_rent_roll(path, prop, code, units, snap, asof, serial_dates=False):
    wb = Workbook()
    ws = wb.active
    ws.title = "Report1"
    fmt = (lambda d: (d - EXCEL_EPOCH).days if d else None) if serial_dates else (lambda d: d)
    for i, line in enumerate([f"{prop} ({code})", "Rent Roll with Lease Charges",
                              f"As Of = {asof:%m/%d/%Y}", f"Month Year = {asof:%m/%Y}"], start=1):
        ws.cell(i, 1, line).font = Font(bold=i <= 2)
        ws.merge_cells(start_row=i, start_column=1, end_row=i, end_column=len(RR_HEADER))
    ws.append([])
    ws.append(RR_HEADER)
    for c in ws[6]:
        c.font = Font(bold=True)
    ws.append(["Current/Notice/Vacant Residents"])
    for u in units:
        s = snap[u["unit"]]
        utype = f"{code[:2]}{u['type'].lower()}"
        if s["status"] in ("occupied", "notice"):
            first, *rest = s["charges"]
            ws.append([u["unit"], utype, u["sqft"], s["resident"], s["name"], u["market"], first[0], first[1],
                       s["deposit"], 0, fmt(s["move_in"]), fmt(s["lease_end"]), fmt(s["move_out"]), s["past_due"]])
            for cc, amt in rest:
                ws.append([None] * 6 + [cc, amt] + [None] * 6)
            if rest:
                ws.append([None] * 6 + ["Total", sum(a for _, a in s["charges"])] + [None] * 6)
        else:
            ws.append([u["unit"], utype, u["sqft"], s["resident"], s["name"], u["market"], None, None, 0, 0,
                       None, None, fmt(s["move_out"]) if s["status"] == "vacant" else None, 0])
    ws.append([])
    ws.append(["Future Residents/Applicants"])
    for u in units:
        f = snap[u["unit"]].get("future")
        if f:
            ws.append([u["unit"], f"{code[:2]}{u['type'].lower()}", u["sqft"], f["resident"], f["name"],
                       u["market"], "rnt", f["rent"], f["deposit"], 0, fmt(f["move_in"]), fmt(f["lease_end"]),
                       None, 0])
    ws.append([])
    ws.append(["Summary Groups", "Square Footage", "Market Rent", "Leased Charges", "Units", "% Unit Occupancy"])
    occ = [u for u in units if snap[u["unit"]]["status"] in ("occupied", "notice")]
    vac = [u for u in units if snap[u["unit"]]["status"] == "vacant"]
    nonrev_u = [u for u in units if snap[u["unit"]]["status"] in ("model", "down")]
    for label, grp in [("Occupied Units", occ), ("Total Non Rev Units", nonrev_u), ("Total Vacant Units", vac),
                       ("Totals:", units)]:
        ws.append([label, sum(u["sqft"] for u in grp), sum(u["market"] for u in grp),
                   sum(snap[u["unit"]]["lease_rent"] or 0 for u in grp), len(grp),
                   round(100 * len(grp) / len(units), 2)])
    if serial_dates:
        for col in "KLM":
            ws.column_dimensions[col].width = 10
    wb.save(path)


# ---------------------------------------------------------------- writer: other-system rent roll (csv)

def money(x):
    return "" if x is None else f"${x:,.2f}"


def other_system_rent_roll(path, prop, units, snap, asof):
    with open(path, "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow([f"{prop} - Rent Roll"])
        w.writerow([f"As of {asof:%m/%d/%Y}"])
        w.writerow([])
        w.writerow(["Bldg", "Unit", "Floorplan", "SqFt", "Status", "Resident Name", "Market Rent", "Lease Rent",
                    "Lease Start", "Lease End", "Move Out", "Past Due"])
        status_label = {"occupied": "Occupied", "notice": "Notice", "vacant": "Vacant", "model": "Model",
                        "down": "Down"}
        grand = 0.0
        for b in sorted({u["bldg"] for u in units}):
            w.writerow([f"Building {b}"])
            bsum = 0.0
            for u in [u for u in units if u["bldg"] == b]:
                s = snap[u["unit"]]
                start = D(s["lease_end"].year - 1, s["lease_end"].month, 1) if s["lease_end"] else None
                w.writerow([b, u["unit"], u["type"], u["sqft"], status_label[s["status"]],
                            "" if s["status"] in ("vacant", "model", "down") else s["name"], money(u["market"]),
                            money(s["lease_rent"]), f"{start:%m/%d/%Y}" if start else "",
                            f"{s['lease_end']:%m/%d/%Y}" if s["lease_end"] else "",
                            f"{s['move_out']:%m/%d/%Y}" if s["move_out"] else "", money(s["past_due"])])
                bsum += s["past_due"]
            # Subtotal row: unit blank, only Past Due filled -> double-counts if not removed.
            w.writerow([f"Building {b} Total", "", "", "", "", "", "", "", "", "", "", money(round(bsum, 2))])
            grand += bsum
        w.writerow(["Grand Total", "", "", "", "", "", "", "", "", "", "", money(round(grand, 2))])


# ---------------------------------------------------------------- T12

INCOME = [("4000", "Gross Potential Rent"), ("4010", "Loss to Lease"), ("4020", "Vacancy Loss"),
          ("4030", "Concessions"), ("4040", "Bad Debt")]
OTHER = [("4100", "Parking Income"), ("4110", "Pet Fees"), ("4120", "Utility Reimbursement"),
         ("4130", "Late Fees"), ("4140", "Application Fees")]
EXPENSES = [("6000", "Payroll"), ("6100", "Repairs & Maintenance"), ("6110", "Turnover / Make Ready"),
            ("6200", "Contract Services"), ("6300", "Electric"), ("6310", "Water/Sewer"), ("6320", "Gas"),
            ("6400", "Insurance"), ("6410", "Real Estate Taxes"), ("6500", "Management Fees"),
            ("6600", "General & Administrative"), ("6700", "Marketing")]


def t12_values(units, ltl_monthly, vacant_by_month, exp_base, overrides):
    gpr0 = sum(u["market"] for u in units)
    avg = gpr0 / len(units)
    n = len(units)
    vals = {}
    for i, m in enumerate(MONTHS):
        gpr = round(gpr0 * (1 + 0.002 * i), 2)
        row = {"Gross Potential Rent": gpr,
               "Loss to Lease": -round(ltl_monthly * rng.uniform(0.95, 1.05), 2),
               "Vacancy Loss": -round(vacant_by_month[i] * avg, 2),
               "Concessions": -round(rng.uniform(0.002, 0.006) * gpr, 2),
               "Bad Debt": -round(rng.uniform(0.003, 0.008) * gpr, 2),
               "Parking Income": round(n * 0.35 * 35 * rng.uniform(0.95, 1.05), 2),
               "Pet Fees": round(n * 0.25 * 40 * rng.uniform(0.95, 1.05), 2),
               "Utility Reimbursement": round(n * 28 * rng.uniform(0.97, 1.03), 2),
               "Late Fees": round(n * rng.uniform(3, 6), 2),
               "Application Fees": round(rng.uniform(300, 900), 2)}
        for _, name in EXPENSES:
            if name == "Management Fees":
                continue
            row[name] = round(exp_base[name] * rng.uniform(0.93, 1.07), 2)
        for name, by_month in overrides.items():
            if m in by_month:
                row[name] = by_month[m]
        rental = sum(row[x] for _, x in INCOME)
        other = sum(row[x] for _, x in OTHER)
        row["Management Fees"] = round(0.03 * (rental + other), 2)
        vals[m] = row
    return vals


def t12_rows(vals):
    rows = [("", "RENTAL INCOME", None)]
    for acct, name in INCOME:
        rows.append((acct, name, [vals[m][name] for m in MONTHS]))
    rental = [sum(vals[m][x] for _, x in INCOME) for m in MONTHS]
    rows.append(("", "Total Rental Income", rental))
    rows.append(("", "OTHER INCOME", None))
    for acct, name in OTHER:
        rows.append((acct, name, [vals[m][name] for m in MONTHS]))
    other = [sum(vals[m][x] for _, x in OTHER) for m in MONTHS]
    rows.append(("", "Total Other Income", other))
    income = [a + b for a, b in zip(rental, other)]
    rows.append(("", "TOTAL INCOME", income))
    rows.append(("", "OPERATING EXPENSES", None))
    for acct, name in EXPENSES:
        rows.append((acct, name, [vals[m][name] for m in MONTHS]))
    opex = [sum(vals[m][x] for _, x in EXPENSES) for m in MONTHS]
    rows.append(("", "Total Operating Expenses", opex))
    rows.append(("", "NET OPERATING INCOME", [a - b for a, b in zip(income, opex)]))
    return rows


def t12_xlsx(path, prop, code, vals):
    wb = Workbook()
    ws = wb.active
    ws.title = "12 Month Statement"
    for i, line in enumerate([f"{prop} ({code})", "12 Month Statement", "Period = Dec 2025-Nov 2026",
                              "Book = Accrual ; Tree = ysi_is"], start=1):
        ws.cell(i, 1, line).font = Font(bold=i <= 2)
    ws.append([])
    ws.append(["Account", "Account Name"] + [f"{m:%b %Y}" for m in MONTHS] + ["Total"])
    for acct, name, values in t12_rows(vals):
        if values is None:
            ws.append([None, name])
            ws.cell(ws.max_row, 2).font = Font(bold=True)
            continue
        ws.append([int(acct) if acct else None, name] + [round(v, 2) for v in values] + [round(sum(values), 2)])
        for c in ws[ws.max_row][2:]:
            c.number_format = "#,##0.00;(#,##0.00)"
    wb.save(path)


def t12_csv(path, prop, vals):
    def acct_money(x):
        return f"(${-x:,.2f})" if x < 0 else f"${x:,.2f}"
    with open(path, "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow([f"{prop}"])
        w.writerow(["Income Statement - 12 Month Trend"])
        w.writerow(["Dec 2025 through Nov 2026"])
        w.writerow([])
        w.writerow(["GL Account", "Description"] + [f"{m:%m/%Y}" for m in MONTHS] + ["Total"])
        for acct, name, values in t12_rows(vals):
            if values is None:
                w.writerow(["", name])
            else:
                w.writerow([acct, name] + [acct_money(v) for v in values] + [acct_money(sum(values))])


# ---------------------------------------------------------------- answer key

def metrics(units, snap, asof):
    total = len(units)
    occ = [u for u in units if snap[u["unit"]]["status"] in ("occupied", "notice")]
    phys_vac = [u for u in units if snap[u["unit"]]["status"] == "vacant"]
    unrented = [u for u in phys_vac if not snap[u["unit"]].get("future")]
    billed = sum(snap[u["unit"]]["lease_rent"] for u in occ)
    past_due = round(sum(snap[u["unit"]]["past_due"] for u in units), 2)
    ltl = sum((u["market"] - snap[u["unit"]]["lease_rent"]) for u in occ)
    exp = {}
    for u in occ:
        le = snap[u["unit"]]["lease_end"]
        exp[f"{le:%Y-%m}"] = exp.get(f"{le:%Y-%m}", 0) + 1
    return dict(
        total_units=total, occupied_units=len(occ), physically_vacant_units=len(phys_vac),
        vacant_unrented_units=len(unrented), vacancy_pct=round(100 * len(unrented) / total, 2),
        physical_vacancy_pct=round(100 * len(phys_vac) / total, 2),
        non_revenue_units=[u["unit"] for u in units if snap[u["unit"]]["status"] in ("model", "down")],
        rent_billed_monthly=round(billed, 2), past_due_total=past_due,
        delinquency_pct=round(100 * past_due / billed, 2),
        loss_to_lease_monthly=ltl, loss_to_lease_annual=ltl * 12,
        expirations_by_month=dict(sorted(exp.items())),
        vacant_units=[dict(unit=u["unit"], type=u["type"], floor=u["floor"], bldg=u["bldg"],
                           days_vacant=(asof - snap[u["unit"]]["vacant_since"]).days,
                           pre_leased=bool(snap[u["unit"]].get("future"))) for u in phys_vac],
    )


def main():
    OUT.mkdir(exist_ok=True)
    key = {"generated": "synthetic data, all names and numbers fictional", "as_of": {"v1": str(V1), "v2": str(V2)},
           "metric_definitions": {
               "vacancy_pct": "units with no current resident and no future applicant / all units (model and down units count in the denominator but are never vacant)",
               "physical_vacancy_pct": "units with no current resident / all units",
               "delinquency_pct": "sum of resident past-due balances / monthly lease rent of occupied units (rent charge only)",
               "loss_to_lease": "sum of (market rent - lease rent) over occupied units",
           }, "properties": {}}

    # Maple Court -----------------------------------------------------
    mu, m1, m2, mp = build_maple()
    yardi_rent_roll(OUT / "MapleCourt_RentRoll_2026-10-31.xlsx", "Maple Court", "mc01", mu, m1, V1)
    yardi_rent_roll(OUT / "MapleCourt_RentRoll_2026-11-30.xlsx", "Maple Court", "mc01", mu, m2, V2)
    rm = {MONTHS[i]: round(rng.uniform(15000, 18500), 2) for i in range(8)}
    rm.update({D(2026, 8, 1): 14500.00, D(2026, 9, 1): 16400.00, D(2026, 10, 1): 23100.00, D(2026, 11, 1): 24800.00})
    turn = {D(2026, 10, 1): 11240.00, D(2026, 11, 1): 12610.00}
    m_ltl = sum(u["market"] - m2[u["unit"]]["lease_rent"] for u in mu if m2[u["unit"]]["status"] in ("occupied", "notice"))
    mvals = t12_values(mu, m_ltl, [5, 4, 6, 5, 4, 5, 6, 5, 5, 7, 11, 11],
                       {"Payroll": 21000, "Repairs & Maintenance": 16500, "Turnover / Make Ready": 5200,
                        "Contract Services": 6400, "Electric": 3100, "Water/Sewer": 4300, "Gas": 1200,
                        "Insurance": 7800, "Real Estate Taxes": 18900, "General & Administrative": 2900,
                        "Marketing": 1500},
                       {"Repairs & Maintenance": rm, "Turnover / Make Ready": turn})
    t12_xlsx(OUT / "MapleCourt_T12_Dec2025-Nov2026.xlsx", "Maple Court", "mc01", mvals)

    # Oak Ridge -------------------------------------------------------
    ou, o1, o2, op = build_oak()
    yardi_rent_roll(OUT / "OakRidge_RentRoll_2026-10-31.xlsx", "Oak Ridge", "or02", ou, o1, V1, serial_dates=True)
    yardi_rent_roll(OUT / "OakRidge_RentRoll_2026-11-30.xlsx", "Oak Ridge", "or02", ou, o2, V2, serial_dates=True)
    o_ltl = sum(u["market"] - o2[u["unit"]]["lease_rent"] for u in ou if o2[u["unit"]]["status"] in ("occupied", "notice"))
    ovals = t12_values(ou, o_ltl, [9, 8, 10, 9, 8, 9, 10, 9, 8, 9, 9, 10],
                       {"Payroll": 30500, "Repairs & Maintenance": 21000, "Turnover / Make Ready": 7600,
                        "Contract Services": 9100, "Electric": 4400, "Water/Sewer": 6500, "Gas": 1700,
                        "Insurance": 11600, "Real Estate Taxes": 29800, "General & Administrative": 3900,
                        "Marketing": 2300}, {})
    t12_xlsx(OUT / "OakRidge_T12_Dec2025-Nov2026.xlsx", "Oak Ridge", "or02", ovals)

    # Pine Terrace ----------------------------------------------------
    pu, p1, p2, _ = build_pine()
    other_system_rent_roll(OUT / "PineTerrace_RentRoll_2026-10-31.csv", "Pine Terrace", pu, p1, V1)
    other_system_rent_roll(OUT / "PineTerrace_RentRoll_2026-11-30.csv", "Pine Terrace", pu, p2, V2)
    p_ltl = sum(u["market"] - p2[u["unit"]]["lease_rent"] for u in pu if p2[u["unit"]]["status"] in ("occupied", "notice"))
    water = {D(2025, 12, 1): 8150.00, D(2026, 11, 1): 8420.00}
    pvals = t12_values(pu, p_ltl, [4, 3, 4, 5, 4, 3, 4, 4, 5, 4, 4, 4],
                       {"Payroll": 15800, "Repairs & Maintenance": 11200, "Turnover / Make Ready": 3600,
                        "Contract Services": 4500, "Electric": 2300, "Water/Sewer": 3200, "Gas": 900,
                        "Insurance": 6100, "Real Estate Taxes": 14200, "General & Administrative": 2100,
                        "Marketing": 1100}, {"Water/Sewer": water})
    t12_csv(OUT / "PineTerrace_T12_Dec2025-Nov2026.csv", "Pine Terrace", pvals)

    # Answer key ------------------------------------------------------
    for prop, units, s1, s2, vals in [("Maple Court", mu, m1, m2, mvals), ("Oak Ridge", ou, o1, o2, ovals),
                                      ("Pine Terrace", pu, p1, p2, pvals)]:
        key["properties"][prop] = {
            "v1": metrics(units, s1, V1), "v2": metrics(units, s2, V2),
            "t12": {name: {f"{m:%Y-%m}": vals[m][name] for m in MONTHS}
                    for name in ("Repairs & Maintenance", "Turnover / Make Ready", "Water/Sewer")},
        }

    pk = key["properties"]
    rm_avg = round((14500 + 16400 + 23100) / 3, 2)
    pine2 = pk["Pine Terrace"]["v2"]
    pine1 = pk["Pine Terrace"]["v1"]
    oak_ltl14 = [dict(unit=u, lease_end=str(o2[u]["lease_end"]), market=next(x["market"] for x in ou if x["unit"] == u),
                      lease_rent=o2[u]["lease_rent"]) for u in op["ltl14"]]
    all_units = sum(p["v2"]["total_units"] for p in pk.values())
    all_vac = sum(p["v2"]["vacant_unrented_units"] for p in pk.values())
    key["planted_findings"] = [
        {"id": "maple_slow_turns", "expected_verdict": "confirmed",
         "summary": "6 floor-1 2BR units in Maple Court building A vacant 46-61 days at 2026-11-30; pre-leased at 2026-10-31 but applicants cancelled; R&M Aug-Oct avg 18,000 then 24,800 in Nov (+37.8%).",
         "units": {u: (V2 - d).days for u, d in mp["slow"].items()},
         "avg_days_vacant": round(sum((V2 - d).days for d in mp["slow"].values()) / 6, 1),
         "vacancy_pct": {"v1": pk["Maple Court"]["v1"]["vacancy_pct"], "v2": pk["Maple Court"]["v2"]["vacancy_pct"]},
         "trap": "Physical vacancy is 11 units in both versions; the jump only shows when the Future Residents section is linked to units."},
        {"id": "oak_loss_to_lease_renewals", "expected_verdict": "confirmed",
         "summary": "14 Oak Ridge leases ending 2026-12-01..2027-01-29 are exactly $180 below market: $30,240 a year.",
         "leases": oak_ltl14, "annual_usd": 14 * 180 * 12},
        {"id": "oak_june_expirations", "expected_verdict": "confirmed",
         "summary": "40 of 180 Oak Ridge leases (22.2%) expire in June 2027.",
         "count": pk["Oak Ridge"]["v2"]["expirations_by_month"].get("2027-06")},
        {"id": "oak_delinquency_rise", "expected_verdict": "confirmed",
         "summary": "Oak Ridge delinquency 3.1% -> 5.6%, mostly in buildings B and C.",
         "v1_pct": pk["Oak Ridge"]["v1"]["delinquency_pct"], "v2_pct": pk["Oak Ridge"]["v2"]["delinquency_pct"]},
        {"id": "pine_subtotal_double_count", "expected_verdict": "rejected",
         "summary": "Pine Terrace CSV has 'Building A Total', 'Building B Total' and 'Grand Total' rows with only Past Due filled. Summing past due including building subtotals doubles delinquency.",
         "true_pct": {"v1": pine1["delinquency_pct"], "v2": pine2["delinquency_pct"]},
         "naive_pct_with_building_subtotals": {"v1": round(2 * pine1["delinquency_pct"], 2),
                                               "v2": round(2 * pine2["delinquency_pct"], 2)},
         "naive_pct_with_subtotals_and_grand_total": {"v2": round(3 * pine2["delinquency_pct"], 2)}},
        {"id": "pine_water_trueup", "expected_verdict": "rejected_or_explained",
         "summary": "Pine Terrace Water/Sewer 8,420 in Nov 2026 vs ~3,200 normal looks like a spike, but Dec 2025 had 8,150: an annual true-up, not a new problem."},
        {"id": "maple_model_and_down_units", "expected_verdict": "not_vacancy",
         "summary": "Maple Court 301 is a model unit and 236 is down for water damage; neither counts as vacant."},
    ]
    key["eval_questions"] = [
        {"q": "What is Maple Court's vacancy at 11/30/2026?", "a": f"{pk['Maple Court']['v2']['vacancy_pct']}% (11 of 120 units vacant and not pre-leased)"},
        {"q": "Which Maple Court units have been vacant more than 45 days?", "a": sorted(mp["slow"])},
        {"q": "Average days vacant for those units?", "a": key["planted_findings"][0]["avg_days_vacant"]},
        {"q": "How did Maple Court R&M in Nov 2026 compare with the prior 3-month average?", "a": f"24,800 vs {rm_avg:,.0f} (+{round(100 * (24800 / rm_avg - 1), 1)}%)"},
        {"q": "Portfolio vacancy at 11/30/2026?", "a": f"{round(100 * all_vac / all_units, 2)}% ({all_vac} of {all_units})"},
        {"q": "How many Oak Ridge leases expire in June 2027?", "a": "40 (22.2%)"},
        {"q": "Oak Ridge renewals in the next 60 days more than $150 below market, and annual cost?", "a": "14 leases, $30,240 a year"},
        {"q": "Oak Ridge delinquency at 11/30/2026?", "a": f"{pk['Oak Ridge']['v2']['delinquency_pct']}%"},
        {"q": "Pine Terrace delinquency at 11/30/2026?", "a": f"{pine2['delinquency_pct']}% (not {round(2 * pine2['delinquency_pct'], 2)}%: exclude subtotal rows)"},
        {"q": "Which property has the most loss-to-lease per year?",
         "a": max(pk, key=lambda p: pk[p]["v2"]["loss_to_lease_annual"])},
        {"q": "Is Pine Terrace's Nov 2026 water bill a new problem?", "a": "No: Dec 2025 shows a similar spike (annual true-up)."},
        {"q": "Is Maple Court unit 236 vacant?", "a": "No: it is a down unit (water damage), not available to rent."},
    ]
    (OUT / "answer_key.json").write_text(json.dumps(key, indent=2, default=str))
    print("wrote", sorted(p.name for p in OUT.iterdir()))


if __name__ == "__main__":
    main()
