CREATE TABLE portfolio_accounts (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    institution TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('cash', 'securities')),
    currency_code TEXT CHECK (currency_code GLOB '[A-Z][A-Z][A-Z]'),
    closed_on TEXT CHECK (closed_on IS NULL OR closed_on IS date(closed_on, '+0 days')),
    CHECK ((kind = 'cash') = (currency_code IS NOT NULL)),
    UNIQUE (id, kind),
    UNIQUE (id, currency_code)
);

CREATE TABLE portfolio_transactions (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN (
        'buy', 'sell', 'dividend', 'deposit', 'withdrawal', 'fee',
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
    -- A cash transfer uses one currency on both sides. The currency is NULL on a securities transfer.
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

CREATE INDEX portfolio_transactions_cash_date_idx ON portfolio_transactions (cash_account_id, effective_date);
CREATE INDEX portfolio_transactions_securities_date_idx ON portfolio_transactions (securities_account_id, effective_date);
CREATE INDEX portfolio_transactions_destination_date_idx ON portfolio_transactions (destination_account_id, effective_date);
CREATE INDEX portfolio_transactions_security_idx ON portfolio_transactions (security_id);

-- Keep security cleanup in the delete statement so a rejected delete preserves all attachments.
CREATE TRIGGER delete_security_editor_images
AFTER DELETE ON securities
BEGIN
    DELETE FROM editor_images WHERE owner_type = 'security' AND owner_id = OLD.id;
END;
