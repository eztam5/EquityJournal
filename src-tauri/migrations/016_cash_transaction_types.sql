CREATE TABLE portfolio_transactions_new (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN (
        'buy', 'sell', 'dividend', 'deposit', 'withdrawal', 'fee', 'interest', 'tax',
        'cash_transfer', 'securities_transfer', 'opening_cash', 'opening_position'
    )),
    effective_date TEXT NOT NULL CHECK (effective_date IS date(effective_date, '+0 days')),
    cash_account_id TEXT,
    securities_account_id TEXT,
    destination_account_id TEXT,
    security_id TEXT REFERENCES securities (id) ON DELETE RESTRICT,
    cash_currency TEXT CHECK (cash_currency GLOB '[A-Z][A-Z][A-Z]'),
    -- Decimal strings avoid conversion through SQLite REAL or JavaScript Number.
    cash_amount TEXT,
    quantity TEXT,
    fee_amount TEXT,
    withholding_amount TEXT,
    broker_reference TEXT,
    note TEXT,
    securities_account_kind TEXT GENERATED ALWAYS AS ('securities') VIRTUAL,
    destination_account_kind TEXT GENERATED ALWAYS AS (
        CASE kind WHEN 'cash_transfer' THEN 'cash' WHEN 'securities_transfer' THEN 'securities' END
    ) VIRTUAL,
    FOREIGN KEY (cash_account_id, cash_currency) REFERENCES portfolio_accounts (id, currency_code) ON DELETE RESTRICT,
    FOREIGN KEY (securities_account_id, securities_account_kind) REFERENCES portfolio_accounts (id, kind) ON DELETE RESTRICT,
    FOREIGN KEY (destination_account_id, destination_account_kind) REFERENCES portfolio_accounts (id, kind) ON DELETE RESTRICT,
    FOREIGN KEY (destination_account_id, cash_currency) REFERENCES portfolio_accounts (id, currency_code) ON DELETE RESTRICT,
    CHECK ((kind NOT IN ('opening_position', 'securities_transfer')) = (cash_account_id IS NOT NULL)),
    CHECK ((cash_account_id IS NOT NULL) = (cash_currency IS NOT NULL)),
    CHECK ((cash_account_id IS NOT NULL) = (cash_amount IS NOT NULL)),
    CHECK ((kind IN ('buy', 'sell', 'opening_position', 'securities_transfer')) = (quantity IS NOT NULL)),
    CHECK (kind = 'dividend' OR ((quantity IS NOT NULL) = (securities_account_id IS NOT NULL))),
    CHECK (((quantity IS NOT NULL) OR kind = 'dividend') = (security_id IS NOT NULL)),
    CHECK ((destination_account_kind IS NOT NULL) = (destination_account_id IS NOT NULL)),
    CHECK (destination_account_id IS NULL OR (destination_account_id IS NOT cash_account_id AND destination_account_id IS NOT securities_account_id)),
    CHECK (fee_amount IS NULL OR kind IN ('buy', 'sell')),
    CHECK (withholding_amount IS NULL OR kind = 'dividend')
);

INSERT INTO portfolio_transactions_new (
    id, kind, effective_date, cash_account_id, securities_account_id, destination_account_id,
    security_id, cash_currency, cash_amount, quantity, fee_amount, withholding_amount, broker_reference, note
)
SELECT
    id, kind, effective_date, cash_account_id, securities_account_id, destination_account_id,
    security_id, cash_currency, cash_amount, quantity, fee_amount, withholding_amount, broker_reference, note
FROM portfolio_transactions;

DROP TABLE portfolio_transactions;
ALTER TABLE portfolio_transactions_new RENAME TO portfolio_transactions;

CREATE INDEX portfolio_transactions_cash_date_idx ON portfolio_transactions (cash_account_id, effective_date);
CREATE INDEX portfolio_transactions_securities_date_idx ON portfolio_transactions (securities_account_id, effective_date);
CREATE INDEX portfolio_transactions_destination_date_idx ON portfolio_transactions (destination_account_id, effective_date);
CREATE INDEX portfolio_transactions_security_idx ON portfolio_transactions (security_id);
