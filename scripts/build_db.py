#!/usr/bin/env python3
"""
ETL Pipeline for Namma Oota Kitchens Pvt Ltd (Sep-Nov 2026)
Loads all 13 tabs from the raw Excel workbook into a normalized SQLite database
(data/namma_oota.db), while preserving raw values and logging every messy data
anomaly into `data_quality_issues`.
"""

import datetime
import os
import re
import sqlite3
from pathlib import Path
import openpyxl

ROOT = Path(__file__).resolve().parent.parent
EXCEL_PATH = ROOT / "Restaurant chain dummy data Sep-Nov 2026.xlsx"
DB_PATH = ROOT / "data" / "namma_oota.db"
SCHEMA_PATH = ROOT / "scripts" / "schema.sql"

OUTLET_ALIASES = {
    "koramangala": "BLR01",
    "kormangala": "BLR01",
    "blr01": "BLR01",
    "indiranagar": "BLR02",
    "indira nagar": "BLR02",
    "blr02": "BLR02",
    "hsr layout": "BLR03",
    "hsr": "BLR03",
    "blr03": "BLR03",
    "whitefield": "BLR04",
    "blr04": "BLR04",
    "jayanagar": "BLR05",
    "blr05": "BLR05",
    "jp nagar": "BLR06",
    "blr06": "BLR06",
    "malleshwaram": "BLR07",
    "malleswaram": "BLR07",
    "blr07": "BLR07",
    "electronic city": "BLR08",
    "blr08": "BLR08",
    "central kitchen": "CK",
    "central kitchen - bommasandra": "CK",
    "ck": "CK",
}

SCHEMA_SQL = """
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS outlets;
DROP TABLE IF EXISTS vendors;
DROP TABLE IF EXISTS bank_accounts;
DROP TABLE IF EXISTS daily_sales;
DROP TABLE IF EXISTS catering_invoices;
DROP TABLE IF EXISTS aggregator_payouts;
DROP TABLE IF EXISTS purchase_invoices;
DROP TABLE IF EXISTS vendor_payables;
DROP TABLE IF EXISTS petty_cash;
DROP TABLE IF EXISTS cash_upi_variance;
DROP TABLE IF EXISTS bank_statement;
DROP TABLE IF EXISTS summary_reference;
DROP TABLE IF EXISTS data_quality_issues;
DROP TABLE IF EXISTS chat_sessions;
DROP TABLE IF EXISTS saved_reports;

CREATE TABLE outlets (
    outlet_code TEXT PRIMARY KEY,
    outlet_name TEXT NOT NULL,
    address TEXT,
    format TEXT,
    seats INTEGER,
    swiggy_id TEXT,
    zomato_id TEXT,
    upi_mid TEXT,
    card_mid TEXT,
    manager TEXT,
    cashiers TEXT,
    pos_system TEXT
);

CREATE TABLE vendors (
    vendor_id TEXT PRIMARY KEY,
    vendor_name TEXT NOT NULL,
    category TEXT,
    status TEXT,
    gstin TEXT,
    area TEXT,
    credit_days INTEGER,
    contact_person TEXT,
    phone TEXT,
    bank_name TEXT,
    account_no TEXT,
    onboarded_on TEXT
);

CREATE TABLE bank_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_name TEXT NOT NULL,
    bank_name TEXT,
    branch TEXT,
    account_no TEXT,
    ifsc TEXT,
    account_type TEXT,
    used_for TEXT,
    opening_balance REAL
);

CREATE TABLE daily_sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_date TEXT NOT NULL,
    day_of_week TEXT,
    month_label TEXT NOT NULL,
    year_month TEXT NOT NULL,
    outlet_code TEXT NOT NULL,
    outlet_name TEXT NOT NULL,
    channel TEXT NOT NULL,
    orders INTEGER NOT NULL,
    gross_sales REAL NOT NULL,
    discounts REAL NOT NULL,
    loyalty_redeemed REAL NOT NULL,
    net_sales REAL NOT NULL,
    gst_5pct REAL NOT NULL,
    total_billed REAL NOT NULL,
    cash_amt REAL NOT NULL,
    upi_amt REAL NOT NULL,
    card_amt REAL NOT NULL,
    collected_by_agg_or_credit REAL NOT NULL,
    agg_commission REAL NOT NULL,
    gst_on_commission REAL NOT NULL,
    penalties REAL NOT NULL,
    source_row INTEGER NOT NULL
);

CREATE INDEX idx_daily_sales_month_channel ON daily_sales(month_label, channel);
CREATE INDEX idx_daily_sales_outlet ON daily_sales(outlet_code, sale_date);

CREATE TABLE catering_invoices (
    invoice_no TEXT PRIMARY KEY,
    invoice_date TEXT NOT NULL,
    event_date TEXT NOT NULL,
    client TEXT NOT NULL,
    outlet_code TEXT,
    billed_by_outlet TEXT NOT NULL,
    pax INTEGER,
    rate_per_plate REAL,
    gross REAL,
    discount REAL,
    net REAL,
    gst_5pct REAL,
    invoice_total REAL NOT NULL,
    credit_days INTEGER,
    due_date TEXT,
    amount_received REAL NOT NULL,
    received_on TEXT,
    balance REAL NOT NULL,
    status TEXT NOT NULL,
    source_row INTEGER NOT NULL
);

CREATE TABLE aggregator_payouts (
    settlement_id TEXT PRIMARY KEY,
    aggregator TEXT NOT NULL,
    restaurant_id TEXT NOT NULL,
    outlet_code TEXT,
    outlet_name TEXT,
    period_from TEXT NOT NULL,
    period_to TEXT NOT NULL,
    period_month TEXT NOT NULL,
    orders INTEGER NOT NULL,
    net_order_value REAL NOT NULL,
    commission REAL NOT NULL,
    gst_on_commission REAL NOT NULL,
    penalties REAL NOT NULL,
    ads_promotions REAL NOT NULL,
    tds_194o REAL NOT NULL,
    payout_expected REAL NOT NULL,
    payout_date TEXT NOT NULL,
    payout_month TEXT NOT NULL,
    amount_received REAL NOT NULL,
    utr TEXT,
    difference REAL NOT NULL,
    status TEXT NOT NULL,
    remarks TEXT,
    source_row INTEGER NOT NULL
);

CREATE INDEX idx_agg_payouts_agg_month ON aggregator_payouts(aggregator, payout_month);
CREATE INDEX idx_agg_payouts_outlet ON aggregator_payouts(outlet_code, aggregator);

CREATE TABLE purchase_invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vendor_invoice_no TEXT NOT NULL,
    invoice_date TEXT NOT NULL,
    raw_invoice_date TEXT NOT NULL,
    invoice_month TEXT NOT NULL,
    vendor_id TEXT NOT NULL,
    vendor_name_on_bill TEXT NOT NULL,
    vendor_name_canonical TEXT NOT NULL,
    vendor_gstin TEXT,
    bill_to_raw TEXT NOT NULL,
    outlet_code TEXT,
    category TEXT NOT NULL,
    description TEXT,
    taxable_value REAL NOT NULL,
    gst_rate REAL NOT NULL,
    cgst REAL NOT NULL,
    sgst REAL NOT NULL,
    igst REAL NOT NULL,
    invoice_total REAL NOT NULL,
    due_date TEXT NOT NULL,
    amount_paid REAL NOT NULL,
    balance_due REAL NOT NULL,
    payment_status TEXT NOT NULL,
    payment_ref TEXT,
    days_overdue_as_of_nov30 INTEGER NOT NULL,
    source_row INTEGER NOT NULL
);

CREATE INDEX idx_purchase_vendor ON purchase_invoices(vendor_id, payment_status);

CREATE TABLE vendor_payables (
    vendor_id TEXT PRIMARY KEY,
    vendor_name TEXT NOT NULL,
    category TEXT,
    credit_days INTEGER,
    num_bills INTEGER NOT NULL,
    invoiced REAL NOT NULL,
    paid REAL NOT NULL,
    outstanding REAL NOT NULL,
    not_yet_due REAL NOT NULL,
    overdue_1_30 REAL NOT NULL,
    overdue_31_60 REAL NOT NULL,
    overdue_61_90 REAL NOT NULL,
    overdue_90_plus REAL NOT NULL,
    total_overdue REAL NOT NULL,
    as_of_date TEXT NOT NULL,
    source_row INTEGER NOT NULL
);

CREATE TABLE petty_cash (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    txn_date TEXT NOT NULL,
    txn_month TEXT NOT NULL,
    raw_outlet TEXT NOT NULL,
    outlet_code TEXT,
    outlet_name TEXT,
    item TEXT NOT NULL,
    paid_to TEXT,
    amount REAL NOT NULL,
    bill_available TEXT NOT NULL,
    paid_by TEXT,
    source_row INTEGER NOT NULL
);

CREATE TABLE cash_upi_variance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    txn_date TEXT NOT NULL,
    txn_month TEXT NOT NULL,
    raw_outlet TEXT NOT NULL,
    outlet_code TEXT,
    outlet_name TEXT,
    cashier TEXT,
    cash_pos REAL NOT NULL,
    upi_pos REAL NOT NULL,
    cash_counted REAL NOT NULL,
    upi_app_report REAL NOT NULL,
    cash_diff REAL NOT NULL,
    upi_diff REAL NOT NULL,
    net_diff REAL NOT NULL,
    remarks TEXT,
    source_row INTEGER NOT NULL
);

CREATE TABLE bank_statement (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    txn_date TEXT NOT NULL,
    txn_month TEXT NOT NULL,
    value_date TEXT NOT NULL,
    narration TEXT NOT NULL,
    ref_no TEXT,
    withdrawal_dr REAL NOT NULL,
    deposit_cr REAL NOT NULL,
    balance REAL NOT NULL,
    category TEXT NOT NULL,
    outlet_code TEXT,
    source_row INTEGER NOT NULL
);

CREATE INDEX idx_bank_date ON bank_statement(txn_date, category);

CREATE TABLE summary_reference (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    section TEXT NOT NULL,
    label TEXT NOT NULL,
    sep_2026 REAL,
    oct_2026 REAL,
    nov_2026 REAL,
    total REAL,
    metric_value REAL,
    source_row INTEGER NOT NULL
);

CREATE TABLE data_quality_issues (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sheet_name TEXT NOT NULL,
    source_row INTEGER NOT NULL,
    issue_type TEXT NOT NULL,
    severity TEXT NOT NULL,
    raw_value TEXT,
    normalized_value TEXT,
    description TEXT NOT NULL
);

CREATE TABLE chat_sessions (
    session_id TEXT PRIMARY KEY,
    channel TEXT NOT NULL,
    messages_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE saved_reports (
    report_id TEXT PRIMARY KEY,
    session_id TEXT,
    question TEXT NOT NULL,
    answer_markdown TEXT NOT NULL,
    sql_queries_json TEXT NOT NULL,
    table_data_json TEXT NOT NULL,
    citations_json TEXT NOT NULL,
    anomalies_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
"""


def to_iso_date(val, sheet_name=None, row_idx=None, issues=None, field_name="date"):
    """Parse Excel datetime or messy string dates into YYYY-MM-DD."""
    if val is None or val == "":
        return None
    if isinstance(val, datetime.datetime):
        return val.strftime("%Y-%m-%d")
    if isinstance(val, datetime.date):
        return val.strftime("%Y-%m-%d")
    raw = str(val).strip()
    for fmt in ("%d-%m-%Y", "%d/%m/%y", "%d/%m/%Y", "%d %b %Y", "%Y-%m-%d"):
        try:
            dt = datetime.datetime.strptime(raw, fmt)
            if issues is not None and sheet_name:
                issues.append((
                    sheet_name,
                    row_idx,
                    "mixed_date_format",
                    "warning",
                    raw,
                    dt.strftime("%Y-%m-%d"),
                    f"Non-standard string date format in {field_name}: '{raw}' parsed as {dt.strftime('%Y-%m-%d')}.",
                ))
            return dt.strftime("%Y-%m-%d")
        except ValueError:
            continue
    raise ValueError(f"Unparseable date '{val}' in {sheet_name} row {row_idx}")


def year_month_label(iso_date: str) -> str:
    dt = datetime.datetime.strptime(iso_date, "%Y-%m-%d")
    return dt.strftime("%b-%Y")


def classify_bank_txn(narration: str, outlets_by_mid: dict, outlets_by_name: dict):
    nar = (narration or "").strip()
    u = nar.upper()
    outlet_code = None

    if u == "OPENING BALANCE":
        return "OPENING_BALANCE", None
    if u.startswith("BULK SALARY"):
        return "SALARY", None
    if u.startswith("GST CHALLAN"):
        return "GST_PAYMENT", None
    if u.startswith("CHGS-ACCOUNT"):
        return "BANK_CHARGES", None
    if u.startswith("SI-RENT-"):
        part = u.replace("SI-RENT-", "").split(" ")[0].lower()
        for k, code in outlets_by_name.items():
            if k.lower().startswith(part):
                outlet_code = code
                break
        if part == "ck":
            outlet_code = "CK"
        return "RENT", outlet_code
    if u.startswith("BILLPAY-BESCOM-"):
        m = re.search(r"(BLR0\d|CK)", u)
        return "POWER_BILL", m.group(1) if m else None
    if u.startswith("MERCHANT SETTL"):
        m = re.search(r"SETTL\s+(\d+)", u)
        if m:
            outlet_code = outlets_by_mid.get(m.group(1))
        return "CARD_SETTLEMENT", outlet_code
    if u.startswith("UPI SETTLEMENT"):
        m = re.search(r"MID\s+(PTM\d+)", u)
        if m:
            outlet_code = outlets_by_mid.get(m.group(1))
        return "UPI_SETTLEMENT", outlet_code
    if u.startswith("CASH DEP"):
        m = re.search(r"(BLR0\d)", u)
        return "CASH_DEPOSIT", m.group(1) if m else None
    if u.startswith("NEFT CR-SWIGGY"):
        return "AGGREGATOR_SWIGGY", None
    if u.startswith("NEFT CR-ZOMATO"):
        return "AGGREGATOR_ZOMATO", None
    if u.startswith("NEFT CR-"):
        return "CATERING_RECEIPT", None
    if u.startswith(("NEFT DR-", "IMPS DR-", "RTGS DR-")):
        return "VENDOR_PAYMENT", None
    return "OTHER", None


def main():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    SCHEMA_PATH.write_text(SCHEMA_SQL.strip() + "\n", encoding="utf-8")

    wb = openpyxl.load_workbook(EXCEL_PATH, data_only=True)
    if DB_PATH.exists():
        DB_PATH.unlink()

    conn = sqlite3.connect(DB_PATH)
    conn.executescript(SCHEMA_SQL)
    cur = conn.cursor()

    issues = []

    # 1. Outlets
    ws = wb["Outlets"]
    outlet_name_by_code = {}
    outlets_by_mid = {}
    outlets_by_agg_id = {}
    outlets_by_name = {}
    for r_idx, r in enumerate(ws.iter_rows(min_row=2, values_only=True), 2):
        if not r[0]:
            continue
        code, name = str(r[0]).strip(), str(r[1]).strip()
        swiggy_id = str(r[5]).strip() if r[5] else None
        zomato_id = str(r[6]).strip() if r[6] else None
        upi_mid = str(r[7]).strip() if r[7] else None
        card_mid = str(r[8]).strip() if r[8] else None
        cur.execute(
            "INSERT INTO outlets VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                code, name, r[2], r[3], int(r[4]) if r[4] is not None else None,
                swiggy_id, zomato_id, upi_mid, card_mid, r[9], r[10], r[11]
            ),
        )
        outlet_name_by_code[code] = name
        outlets_by_name[name] = code
        if upi_mid:
            outlets_by_mid[upi_mid] = code
        if card_mid:
            outlets_by_mid[card_mid] = code
        if swiggy_id:
            outlets_by_agg_id[swiggy_id] = (code, name)
        if zomato_id:
            outlets_by_agg_id[zomato_id] = (code, name)

    # 2. Vendors
    ws = wb["Vendors"]
    vendor_canonical = {}
    for r_idx, r in enumerate(ws.iter_rows(min_row=2, values_only=True), 2):
        if not r[0]:
            continue
        vid, vname = str(r[0]).strip(), str(r[1]).strip()
        onboarded = to_iso_date(r[11], "Vendors", r_idx, issues, "Onboarded on")
        cur.execute(
            "INSERT INTO vendors VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (vid, vname, r[2], r[3], r[4], r[5], int(r[6] or 0), r[7], r[8], r[9], r[10], onboarded),
        )
        vendor_canonical[vid] = vname
        if r[4] is None:
            issues.append(("Vendors", r_idx, "missing_gstin", "info", vid, vname, f"Vendor {vid} ({vname}) has blank GSTIN in master."))

    # 3. Bank accounts
    ws = wb["Bank accounts"]
    for r in ws.iter_rows(min_row=2, values_only=True):
        if not r[0]:
            continue
        cur.execute(
            "INSERT INTO bank_accounts (account_name, bank_name, branch, account_no, ifsc, account_type, used_for, opening_balance) VALUES (?,?,?,?,?,?,?,?)",
            (r[0], r[1], r[2], r[3], r[4], r[5], r[6], float(r[7]) if r[7] is not None else None),
        )

    # 4. Daily sales
    ws = wb["Daily sales"]
    for r_idx, r in enumerate(ws.iter_rows(min_row=2, values_only=True), 2):
        if not r[0]:
            continue
        iso = to_iso_date(r[0], "Daily sales", r_idx, issues, "Date")
        cur.execute(
            "INSERT INTO daily_sales (sale_date, day_of_week, month_label, year_month, outlet_code, outlet_name, channel, orders, gross_sales, discounts, loyalty_redeemed, net_sales, gst_5pct, total_billed, cash_amt, upi_amt, card_amt, collected_by_agg_or_credit, agg_commission, gst_on_commission, penalties, source_row) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                iso, r[1], r[2], iso[:7], r[3], r[4], r[5],
                int(r[6] or 0), float(r[7] or 0), float(r[8] or 0), float(r[9] or 0),
                float(r[10] or 0), float(r[11] or 0), float(r[12] or 0),
                float(r[13] or 0), float(r[14] or 0), float(r[15] or 0),
                float(r[16] or 0), float(r[17] or 0), float(r[18] or 0), float(r[19] or 0),
                r_idx,
            ),
        )

    # 5. Catering invoices
    ws = wb["Catering invoices"]
    for r_idx, r in enumerate(ws.iter_rows(min_row=2, values_only=True), 2):
        if not r[0]:
            continue
        inv_date = to_iso_date(r[1], "Catering invoices", r_idx, issues, "Invoice date")
        evt_date = to_iso_date(r[2], "Catering invoices", r_idx, issues, "Event date")
        due_date = to_iso_date(r[13], "Catering invoices", r_idx, issues, "Due date")
        rec_on = to_iso_date(r[15], "Catering invoices", r_idx, issues, "Received on")
        outlet_raw = str(r[4]).strip()
        code = OUTLET_ALIASES.get(outlet_raw.lower())
        cur.execute(
            "INSERT INTO catering_invoices VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                r[0], inv_date, evt_date, r[3], code, outlet_raw,
                int(r[5] or 0), float(r[6] or 0), float(r[7] or 0), float(r[8] or 0),
                float(r[9] or 0), float(r[10] or 0), float(r[11] or 0), int(r[12] or 0),
                due_date, float(r[14] or 0), rec_on, float(r[16] or 0), r[17], r_idx,
            ),
        )

    # 6. Aggregator payouts
    ws = wb["Aggregator payouts"]
    for r_idx, r in enumerate(ws.iter_rows(min_row=2, values_only=True), 2):
        if not r[0]:
            continue
        p_from = to_iso_date(r[3])
        p_to = to_iso_date(r[4])
        p_date = to_iso_date(r[13])
        rest_id = str(r[2]).strip()
        code, oname = outlets_by_agg_id.get(rest_id, (None, None))
        exp = float(r[12] or 0)
        rec = float(r[14] or 0)
        diff = float(r[16]) if r[16] is not None else round(rec - exp, 2)
        status = str(r[17]).strip()
        remarks = r[18]
        cur.execute(
            "INSERT INTO aggregator_payouts VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                r[0], r[1], rest_id, code, oname,
                p_from, p_to, year_month_label(p_to),
                int(r[5] or 0), float(r[6] or 0), float(r[7] or 0), float(r[8] or 0),
                float(r[9] or 0), float(r[10] or 0), float(r[11] or 0), exp,
                p_date, year_month_label(p_date),
                rec, r[15], diff, status, remarks, r_idx,
            ),
        )
        if status in ("Short received", "Not received"):
            issues.append((
                "Aggregator payouts",
                r_idx,
                f"payout_{status.lower().replace(' ', '_')}",
                "high",
                f"{r[0]} ({r[1]} - {oname})",
                f"expected={exp:.2f}, received={rec:.2f}, gap={exp - rec:.2f}",
                f"{r[1]} settlement {r[0]} for {oname} ({p_from}..{p_to}, payout date {p_date}) is '{status}': expected ₹{exp:,.2f}, received ₹{rec:,.2f}. Remarks: {remarks or 'None'}.",
            ))

    # 7. Purchase invoices
    ws = wb["Purchase invoices"]
    as_of_nov30 = datetime.date(2026, 11, 30)
    for r_idx, r in enumerate(ws.iter_rows(min_row=2, values_only=True), 2):
        if not r[0]:
            continue
        raw_date = r[1].strftime("%Y-%m-%d") if isinstance(r[1], (datetime.datetime, datetime.date)) else str(r[1]).strip()
        inv_date = to_iso_date(r[1], "Purchase invoices", r_idx, issues, "Invoice date")
        due_date = to_iso_date(r[14], "Purchase invoices", r_idx, issues, "Due date")
        vid = str(r[2]).strip()
        bill_vname = str(r[3]).strip()
        canon_vname = vendor_canonical.get(vid, bill_vname)
        if bill_vname != canon_vname:
            issues.append((
                "Purchase invoices",
                r_idx,
                "vendor_name_mismatch",
                "warning",
                bill_vname,
                canon_vname,
                f"Bill {r[0]} spells vendor {vid} as '{bill_vname}' instead of master name '{canon_vname}'.",
            ))
        bill_to = str(r[5]).strip()
        code = OUTLET_ALIASES.get(bill_to.lower())
        bal = float(r[16] or 0)
        due_dt = datetime.datetime.strptime(due_date, "%Y-%m-%d").date()
        days_od = max(0, (as_of_nov30 - due_dt).days) if bal > 0 else 0
        if r[17] == "Paid" and not r[18]:
            issues.append((
                "Purchase invoices",
                r_idx,
                "missing_payment_ref",
                "info",
                str(r[0]),
                "Paid without Payment ref",
                f"Invoice {r[0]} ({canon_vname}) marked Paid (₹{float(r[15]):,.2f}) but Payment ref is blank.",
            ))
        cur.execute(
            "INSERT INTO purchase_invoices (vendor_invoice_no, invoice_date, raw_invoice_date, invoice_month, vendor_id, vendor_name_on_bill, vendor_name_canonical, vendor_gstin, bill_to_raw, outlet_code, category, description, taxable_value, gst_rate, cgst, sgst, igst, invoice_total, due_date, amount_paid, balance_due, payment_status, payment_ref, days_overdue_as_of_nov30, source_row) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                str(r[0]), inv_date, raw_date, year_month_label(inv_date),
                vid, bill_vname, canon_vname, r[4], bill_to, code,
                r[6], r[7], float(r[8] or 0), float(r[9] or 0),
                float(r[10] or 0), float(r[11] or 0), float(r[12] or 0),
                float(r[13] or 0), due_date, float(r[15] or 0), bal,
                r[17], r[18], days_od, r_idx,
            ),
        )

    # 8. Vendor payables
    ws = wb["Vendor payables"]
    as_of_vp = to_iso_date(ws.cell(1, 2).value) or "2026-11-30"
    for r_idx, r in enumerate(ws.iter_rows(min_row=4, values_only=True), 4):
        if not r[0] or str(r[0]).strip().lower() == "total":
            continue
        od1, od2, od3, od4 = float(r[9] or 0), float(r[10] or 0), float(r[11] or 0), float(r[12] or 0)
        tot_od = round(od1 + od2 + od3 + od4, 2)
        cur.execute(
            "INSERT INTO vendor_payables VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                r[0], r[1], r[2], int(r[3] or 0), int(r[4] or 0),
                float(r[5] or 0), float(r[6] or 0), float(r[7] or 0), float(r[8] or 0),
                od1, od2, od3, od4, tot_od, as_of_vp, r_idx,
            ),
        )

    # 9. Petty cash
    ws = wb["Petty cash"]
    for r_idx, r in enumerate(ws.iter_rows(min_row=2, values_only=True), 2):
        if not r[0]:
            continue
        dt = to_iso_date(r[0])
        raw_out = str(r[1]).strip()
        code = OUTLET_ALIASES.get(raw_out.lower())
        canon_name = outlet_name_by_code.get(code, raw_out)
        if raw_out != canon_name:
            issues.append((
                "Petty cash",
                r_idx,
                "outlet_code_instead_of_name",
                "warning",
                raw_out,
                canon_name,
                f"Petty cash row {r_idx} uses outlet code '{raw_out}' instead of '{canon_name}'.",
            ))
        if str(r[5]).strip().lower() == "no":
            issues.append((
                "Petty cash",
                r_idx,
                "missing_petty_cash_bill",
                "info",
                f"{r[2]} (₹{float(r[4]):,.0f})",
                canon_name,
                f"Petty cash expense '{r[2]}' at {canon_name} for ₹{float(r[4]):,.0f} has Bill available = 'No'.",
            ))
        cur.execute(
            "INSERT INTO petty_cash (txn_date, txn_month, raw_outlet, outlet_code, outlet_name, item, paid_to, amount, bill_available, paid_by, source_row) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (dt, year_month_label(dt), raw_out, code, canon_name, r[2], r[3], float(r[4] or 0), r[5], r[6], r_idx),
        )

    # 10. Cash-UPI variance
    ws = wb["Cash-UPI variance"]
    for r_idx, r in enumerate(ws.iter_rows(min_row=2, values_only=True), 2):
        if not r[0]:
            continue
        dt = to_iso_date(r[0])
        raw_out = str(r[1]).strip()
        code = OUTLET_ALIASES.get(raw_out.lower())
        canon_name = outlet_name_by_code.get(code, raw_out)
        if raw_out != canon_name:
            issues.append((
                "Cash-UPI variance",
                r_idx,
                "outlet_name_typo",
                "warning",
                raw_out,
                canon_name,
                f"Cash-UPI variance row {r_idx} misspells outlet '{raw_out}' (normalized to '{canon_name}').",
            ))
        cur.execute(
            "INSERT INTO cash_upi_variance (txn_date, txn_month, raw_outlet, outlet_code, outlet_name, cashier, cash_pos, upi_pos, cash_counted, upi_app_report, cash_diff, upi_diff, net_diff, remarks, source_row) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                dt, year_month_label(dt), raw_out, code, canon_name, r[2],
                float(r[3] or 0), float(r[4] or 0), float(r[5] or 0), float(r[6] or 0),
                float(r[7] or 0), float(r[8] or 0), float(r[9] or 0), r[10], r_idx,
            ),
        )

    # 11. Bank statement
    ws = wb["Bank statement"]
    for r_idx, r in enumerate(ws.iter_rows(min_row=2, values_only=True), 2):
        if not r[0]:
            continue
        txn_dt = to_iso_date(r[0])
        val_dt = to_iso_date(r[1])
        nar = str(r[2] or "").strip()
        cat, code = classify_bank_txn(nar, outlets_by_mid, outlets_by_name)
        cur.execute(
            "INSERT INTO bank_statement (txn_date, txn_month, value_date, narration, ref_no, withdrawal_dr, deposit_cr, balance, category, outlet_code, source_row) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (
                txn_dt, year_month_label(txn_dt), val_dt, nar, r[3],
                float(r[4] or 0), float(r[5] or 0), float(r[6] or 0),
                cat, code, r_idx,
            ),
        )

    # 12. Summary reference
    ws = wb["Summary"]
    section = ""
    for r_idx, r in enumerate(ws.iter_rows(min_row=1, values_only=True), 1):
        label = r[0]
        if not label:
            continue
        slabel = str(label).strip()
        if slabel in (
            "Net sales by outlet",
            "Net sales by channel",
            "Purchases by location (invoice total incl. GST)",
            "Open balances as of 30 Nov 2026",
        ):
            section = slabel
            continue
        if slabel in ("Outlet", "Channel", "Bill to", "Item") or slabel.startswith("Namma Oota"):
            continue
        if section in ("Net sales by outlet", "Net sales by channel", "Purchases by location (invoice total incl. GST)"):
            cur.execute(
                "INSERT INTO summary_reference (section, label, sep_2026, oct_2026, nov_2026, total, metric_value, source_row) VALUES (?,?,?,?,?,?,?,?)",
                (
                    section, slabel,
                    float(r[1]) if r[1] is not None else None,
                    float(r[2]) if r[2] is not None else None,
                    float(r[3]) if r[3] is not None else None,
                    float(r[4]) if r[4] is not None else None,
                    None, r_idx,
                ),
            )
        elif section == "Open balances as of 30 Nov 2026":
            cur.execute(
                "INSERT INTO summary_reference (section, label, sep_2026, oct_2026, nov_2026, total, metric_value, source_row) VALUES (?,?,?,?,?,?,?,?)",
                (section, slabel, None, None, None, None, float(r[1]) if r[1] is not None else None, r_idx),
            )

    # 13. Insert data quality issues
    cur.executemany(
        "INSERT INTO data_quality_issues (sheet_name, source_row, issue_type, severity, raw_value, normalized_value, description) VALUES (?,?,?,?,?,?,?)",
        issues,
    )

    conn.commit()
    conn.close()

    print(f"Built {DB_PATH} successfully.")
    print(f"Logged {len(issues)} data quality observations across sheets.")


if __name__ == "__main__":
    main()
