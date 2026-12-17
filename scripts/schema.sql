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
