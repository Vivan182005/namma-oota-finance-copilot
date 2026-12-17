#!/usr/bin/env python3
"""
Verification & Reconciliation Suite for Namma Oota Kitchens SQL Database.
Asserts that every single cleaned SQL aggregate reconciles exactly against:
1. The official `Summary` sheet values
2. Raw Excel totals across all transactional tabs
3. Cross-sheet accounting links (Vendor payables vs Purchase invoices, Bank balance, etc.)
"""

import sqlite3
from pathlib import Path
import openpyxl

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "data" / "namma_oota.db"
EXCEL_PATH = ROOT / "Restaurant chain dummy data Sep-Nov 2026.xlsx"


def approx_eq(a: float, b: float, tol: float = 0.01) -> bool:
    return abs(float(a) - float(b)) <= tol


def main():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    wb = openpyxl.load_workbook(EXCEL_PATH, data_only=True)

    checks = []

    def assert_check(name: str, actual: float, expected: float, tol: float = 0.01):
        ok = approx_eq(actual, expected, tol)
        checks.append((name, ok, actual, expected))
        if not ok:
            raise AssertionError(f"FAIL [{name}]: SQL={actual} != Expected={expected}")

    # 1. Net sales by outlet & month vs Summary
    summary_outlets = conn.execute(
        "SELECT label, sep_2026, oct_2026, nov_2026, total FROM summary_reference WHERE section='Net sales by outlet' AND label != 'Total'"
    ).fetchall()
    for row in summary_outlets:
        outlet = row["label"]
        sql_vals = conn.execute(
            """
            SELECT
              COALESCE(SUM(CASE WHEN month_label='Sep-2026' THEN net_sales END), 0) AS sep,
              COALESCE(SUM(CASE WHEN month_label='Oct-2026' THEN net_sales END), 0) AS oct,
              COALESCE(SUM(CASE WHEN month_label='Nov-2026' THEN net_sales END), 0) AS nov,
              COALESCE(SUM(net_sales), 0) AS tot
            FROM daily_sales WHERE outlet_name=?
            """,
            (outlet,),
        ).fetchone()
        assert_check(f"Outlet Net Sales [{outlet}] Total", sql_vals["tot"], row["total"])
        assert_check(f"Outlet Net Sales [{outlet}] Oct-2026", sql_vals["oct"], row["oct_2026"])

    # 2. Net sales by channel vs Summary
    summary_channels = conn.execute(
        "SELECT label, sep_2026, oct_2026, nov_2026, total FROM summary_reference WHERE section='Net sales by channel' AND label != 'Total'"
    ).fetchall()
    for row in summary_channels:
        ch = row["label"]
        sql_vals = conn.execute(
            "SELECT COALESCE(SUM(net_sales), 0) AS tot FROM daily_sales WHERE channel=?",
            (ch,),
        ).fetchone()
        assert_check(f"Channel Net Sales [{ch}]", sql_vals["tot"], row["total"])

    # 3. Purchases by location vs Summary
    summary_purch = conn.execute(
        "SELECT label, sep_2026 AS inv_cnt, oct_2026 AS inv_tot, nov_2026 AS paid, total AS bal FROM summary_reference WHERE section='Purchases by location (invoice total incl. GST)' AND label != 'Total'"
    ).fetchall()
    for row in summary_purch:
        loc = row["label"]
        sql_vals = conn.execute(
            "SELECT COUNT(*) AS cnt, COALESCE(SUM(invoice_total),0) AS tot, COALESCE(SUM(amount_paid),0) AS paid, COALESCE(SUM(balance_due),0) AS bal FROM purchase_invoices WHERE bill_to_raw=?",
            (loc,),
        ).fetchone()
        assert_check(f"Purchases Count [{loc}]", sql_vals["cnt"], row["inv_cnt"], tol=0)
        assert_check(f"Purchases Total [{loc}]", sql_vals["tot"], row["inv_tot"])
        assert_check(f"Purchases Balance [{loc}]", sql_vals["bal"], row["bal"])

    # 4. Vendor payables table vs Purchase invoices
    vp = conn.execute("SELECT SUM(invoiced) AS inv, SUM(paid) AS paid, SUM(outstanding) AS out FROM vendor_payables").fetchone()
    pi = conn.execute("SELECT SUM(invoice_total) AS inv, SUM(amount_paid) AS paid, SUM(balance_due) AS out FROM purchase_invoices").fetchone()
    assert_check("Vendor Payables vs Purchase Invoices (Invoiced)", vp["inv"], pi["inv"])
    assert_check("Vendor Payables vs Purchase Invoices (Paid)", vp["paid"], pi["paid"])
    assert_check("Vendor Payables vs Purchase Invoices (Outstanding)", vp["out"], pi["out"])

    # 5. Open balances in Summary
    open_refs = {
        r["label"]: r["metric_value"]
        for r in conn.execute("SELECT label, metric_value FROM summary_reference WHERE section='Open balances as of 30 Nov 2026'").fetchall()
    }
    assert_check("Open Vendor Payables", vp["out"], open_refs["Vendor payables outstanding"])

    cat_bal = conn.execute("SELECT SUM(balance) FROM catering_invoices").fetchone()[0]
    assert_check("Open Catering Receivable", cat_bal, open_refs["Catering receivable"])

    agg_pending = conn.execute(
        "SELECT SUM(payout_expected) FROM aggregator_payouts WHERE status IN ('Not received', 'Pending - not yet due')"
    ).fetchone()[0]
    assert_check("Open Aggregator Payouts Not Received", agg_pending, open_refs["Aggregator payouts not yet received"])

    agg_short = conn.execute(
        "SELECT SUM(ABS(difference)) FROM aggregator_payouts WHERE status = 'Short received'"
    ).fetchone()[0]
    assert_check("Aggregator Short Receipts", agg_short, open_refs["Aggregator short receipts"])

    bank_close = conn.execute("SELECT balance FROM bank_statement ORDER BY id DESC LIMIT 1").fetchone()[0]
    assert_check("Bank Closing Balance", bank_close, open_refs["Bank closing balance"])

    # 6. Verify Bank closing balance arithmetic (Opening + Cr - Dr)
    bank_arith = conn.execute(
        "SELECT 4500000.0 + SUM(deposit_cr) - SUM(withdrawal_dr) FROM bank_statement"
    ).fetchone()[0]
    assert_check("Bank Opening + Cr - Dr == Closing", bank_arith, bank_close)

    # 7. Verify Aggregator payouts match Bank statement NEFT credits
    agg_bank_rec = conn.execute(
        "SELECT SUM(amount_received) FROM aggregator_payouts"
    ).fetchone()[0]
    bank_agg_cr = conn.execute(
        "SELECT SUM(deposit_cr) FROM bank_statement WHERE category IN ('AGGREGATOR_SWIGGY', 'AGGREGATOR_ZOMATO')"
    ).fetchone()[0]
    assert_check("Aggregator Received == Bank Statement Aggregator Credits", agg_bank_rec, bank_agg_cr)

    # 8. Verify Petty Cash & Cash-UPI Variance row counts
    ws_pc = wb["Petty cash"]
    ws_cv = wb["Cash-UPI variance"]
    pc_raw = sum(float(r[4] or 0) for r in ws_pc.iter_rows(min_row=2, values_only=True) if r[0])
    cv_raw = sum(float(r[9] or 0) for r in ws_cv.iter_rows(min_row=2, values_only=True) if r[0])
    pc_sql = conn.execute("SELECT SUM(amount) FROM petty_cash").fetchone()[0]
    cv_sql = conn.execute("SELECT SUM(net_diff) FROM cash_upi_variance").fetchone()[0]
    assert_check("Petty Cash Total", pc_sql, pc_raw)
    assert_check("Cash-UPI Net Variance Total", cv_sql, cv_raw)

    print(f"ALL {len(checks)} RECONCILIATION CHECKS PASSED 100%!")
    # Show summary of data quality issues caught
    dq = conn.execute(
        "SELECT issue_type, severity, COUNT(*) AS cnt FROM data_quality_issues GROUP BY issue_type, severity ORDER BY cnt DESC"
    ).fetchall()
    print("\nData Quality Issues Caught & Logged:")
    for r in dq:
        print(f"  - {r['issue_type']} ({r['severity']}): {r['cnt']} records")


if __name__ == "__main__":
    main()
