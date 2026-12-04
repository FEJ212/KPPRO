-- =============================================================================
-- V1__init_schema.sql
-- Inicializační schéma databáze pro skladový systém Dřevěnka s.r.o. (PPRO)
--
-- Architektonické principy (ADR 1-5):
--   1. Okamžitý odpis zásob při vytvoření objednávky (bez sloupce reserved_quantity).
--   2. Podpora expedice jedné objednávky z více skladů (warehouse_id na order_items).
--   3. Striktní zákaz záporných hodnot v celé databázi (CHECK >= 0 / > 0).
--   4. Každá barevná/jiná varianta produktu je samostatný řádek s unikátním SKU.
--   5. Po objednání pouze storno nebo nová objednávka; zákaz mazání zákazníků.
-- =============================================================================

-- 1. Sklady (např. hlavní sklad HK, sezónní sklad garáž Třebechovice)
CREATE TABLE warehouses (
    id          BIGSERIAL PRIMARY KEY,
    code        VARCHAR(32)  NOT NULL UNIQUE,
    name        VARCHAR(120) NOT NULL,
    address     TEXT,
    is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 2. Kategorie produktů (volitelná hierarchie přes parent_id)
CREATE TABLE categories (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(120) NOT NULL,
    slug        VARCHAR(120) NOT NULL UNIQUE,
    parent_id   BIGINT       REFERENCES categories(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 3. Produkty (každá varianta / barva = samostatný záznam a SKU)
CREATE TABLE products (
    id               BIGSERIAL PRIMARY KEY,
    code             VARCHAR(64)    NOT NULL UNIQUE,
    name             VARCHAR(200)   NOT NULL,
    description      TEXT,
    purchase_price   NUMERIC(12, 2) NOT NULL CHECK (purchase_price >= 0),
    selling_price    NUMERIC(12, 2) NOT NULL CHECK (selling_price >= 0),
    min_stock_level  INTEGER        NOT NULL DEFAULT 0 CHECK (min_stock_level >= 0),
    is_active        BOOLEAN        NOT NULL DEFAULT TRUE,
    created_at       TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

-- 4. Vazební tabulka Produkt <-> Kategorie (M:N)
CREATE TABLE product_categories (
    product_id   BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    category_id  BIGINT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    PRIMARY KEY (product_id, category_id)
);

-- 5. Zásoby na skladech (okamžitý stav, přísný zákaz záporných hodnot)
CREATE TABLE warehouse_stocks (
    id            BIGSERIAL PRIMARY KEY,
    product_id    BIGINT      NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    warehouse_id  BIGINT      NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
    quantity      INTEGER     NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (product_id, warehouse_id)
);

-- 6. Zákazníci (zákaz mazání kvůli historii reklamací a záruk)
CREATE TABLE customers (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(200) NOT NULL,
    email       VARCHAR(255) NOT NULL UNIQUE,
    phone       VARCHAR(40),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 7. Objednávky (bez warehouse_id na hlavičce — multi-warehouse řešeno v order_items)
CREATE TABLE orders (
    id            BIGSERIAL PRIMARY KEY,
    order_number  VARCHAR(40)    NOT NULL UNIQUE,
    customer_id   BIGINT         NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    status        VARCHAR(20)    NOT NULL DEFAULT 'CONFIRMED'
                  CHECK (status IN ('CONFIRMED', 'PAID', 'DISPATCHED', 'CANCELLED')),
    total_price   NUMERIC(12, 2) NOT NULL CHECK (total_price >= 0),
    created_at    TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

-- 8. Položky objednávky (M:N vazba + sklad výdeje + zafixovaná historická cena)
CREATE TABLE order_items (
    id            BIGSERIAL PRIMARY KEY,
    order_id      BIGINT         NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    product_id    BIGINT         NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    warehouse_id  BIGINT         NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
    quantity      INTEGER        NOT NULL CHECK (quantity > 0),
    unit_price    NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
    UNIQUE (order_id, product_id, warehouse_id)
);

-- 9. Skladové pohyby / Audit log (nulový výskyt záporných čísel: direction + kladné quantity)
CREATE TABLE stock_movements (
    id                  BIGSERIAL PRIMARY KEY,
    product_id          BIGINT      NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    warehouse_id        BIGINT      NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
    type                VARCHAR(30) NOT NULL CHECK (type IN (
                            'INCOMING_RECEIPT',
                            'OUTGOING_ORDER',
                            'ORDER_CANCEL_RETURN',
                            'TRANSFER_OUT',
                            'TRANSFER_IN',
                            'INVENTORY_SURPLUS',
                            'INVENTORY_SHORTAGE'
                        )),
    direction           VARCHAR(3)  NOT NULL CHECK (direction IN ('IN', 'OUT')),
    quantity            INTEGER     NOT NULL CHECK (quantity > 0),
    balance_after       INTEGER     NOT NULL CHECK (balance_after >= 0),
    reference_order_id  BIGINT      REFERENCES orders(id) ON DELETE RESTRICT,
    transfer_group_id   UUID,
    note                TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (
        (type IN ('INCOMING_RECEIPT', 'ORDER_CANCEL_RETURN', 'TRANSFER_IN', 'INVENTORY_SURPLUS') AND direction = 'IN')
        OR
        (type IN ('OUTGOING_ORDER', 'TRANSFER_OUT', 'INVENTORY_SHORTAGE') AND direction = 'OUT')
    )
);

-- Indexy pro rychlé vyhledávání, reporty a auditní historii
CREATE INDEX idx_product_categories_category_id ON product_categories(category_id);
CREATE INDEX idx_warehouse_stocks_warehouse_id  ON warehouse_stocks(warehouse_id);
CREATE INDEX idx_orders_customer_id             ON orders(customer_id);
CREATE INDEX idx_orders_status                  ON orders(status);
CREATE INDEX idx_orders_created_at              ON orders(created_at DESC);
CREATE INDEX idx_order_items_order_id           ON order_items(order_id);
CREATE INDEX idx_order_items_product_id         ON order_items(product_id);
CREATE INDEX idx_stock_movements_prod_wh_time   ON stock_movements(product_id, warehouse_id, created_at DESC);
CREATE INDEX idx_stock_movements_order_id       ON stock_movements(reference_order_id);
CREATE INDEX idx_stock_movements_transfer_group ON stock_movements(transfer_group_id);
