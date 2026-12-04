-- =============================================================================
-- V2__seed_synthetic_data.sql
-- Čistě syntetická ukázková data pro Dřevěnka s.r.o. (žádné reálné osobní údaje)
-- =============================================================================

-- 1. Sklady
INSERT INTO warehouses (code, name, address) VALUES
    ('HK', 'Hlavní sklad Hradec Králové', 'Ukázková 12, 500 02 Hradec Králové'),
    ('TR', 'Sezónní sklad Garáž Třebechovice', 'Skladová 4, 503 46 Třebechovice pod Orebem');

-- 2. Kategorie
INSERT INTO categories (name, slug) VALUES
    ('Pro batolata', 'pro-batolata'),
    ('Dárky do 500 Kč', 'darky-do-500'),
    ('Motorické hračky', 'motoricke-hracky'),
    ('Dřevěné stavebnice', 'stavebnice'),
    ('Tradiční řemeslo', 'tradicni-remeslo'),
    ('Dárky nad 1000 Kč', 'darky-nad-1000');

-- 3. Produkty (včetně dvou barevných variant káči jako samostatných SKU dle ADR 4)
INSERT INTO products (code, name, description, purchase_price, selling_price, min_stock_level) VALUES
    ('HRC-001-MOD', 'Dřevěná káča (modrá)', 'Ručně soustružená tradiční káča z bukového dřeva, modré provedení.', 45.00, 120.00, 15),
    ('HRC-001-CER', 'Dřevěná káča (červená)', 'Ručně soustružená tradiční káča z bukového dřeva, červené provedení.', 45.00, 120.00, 15),
    ('HRC-002',     'Tahací kačenka na provázku', 'Klasická dětská hračka s klapajícími křidélky při jízdě.', 95.00, 240.00, 10),
    ('HRC-003',     'Stavebnice Kostky 100 ks (přírodní)', 'Sada hladce broušených kostek různých tvarů v bavlněném pytli.', 190.00, 450.00, 10),
    ('HRC-004',     'Houpací kůň Šemík (masiv)', 'Velký houpací kůň z masivního jasanu s koženým sedlem.', 850.00, 1950.00, 3),
    ('HRC-005',     'Dřevěná vláčkodráha Basic (40 dílů)', 'Koleje, most, mašinka se dvěma magnetickými vagónky.', 210.00, 490.00, 10),
    ('HRC-006',     'Vkládací domeček s tvary', 'Didaktická hračka pro rozvoj jemné motoriky a poznávání geometrie.', 130.00, 320.00, 8);

-- 4. Vazby M:N Produkt <-> Kategorie
INSERT INTO product_categories (product_id, category_id)
SELECT p.id, c.id
FROM (VALUES
    ('HRC-001-MOD', 'pro-batolata'),
    ('HRC-001-MOD', 'darky-do-500'),
    ('HRC-001-MOD', 'tradicni-remeslo'),
    ('HRC-001-CER', 'pro-batolata'),
    ('HRC-001-CER', 'darky-do-500'),
    ('HRC-001-CER', 'tradicni-remeslo'),
    ('HRC-002',     'pro-batolata'),
    ('HRC-002',     'motoricke-hracky'),
    ('HRC-003',     'darky-do-500'),
    ('HRC-003',     'motoricke-hracky'),
    ('HRC-003',     'stavebnice'),
    ('HRC-004',     'tradicni-remeslo'),
    ('HRC-004',     'darky-nad-1000'),
    ('HRC-005',     'darky-do-500'),
    ('HRC-005',     'motoricke-hracky'),
    ('HRC-005',     'stavebnice'),
    ('HRC-006',     'pro-batolata'),
    ('HRC-006',     'motoricke-hracky')
) AS v(product_code, category_slug)
JOIN products p   ON p.code = v.product_code
JOIN categories c ON c.slug = v.category_slug;

-- 5. Syntetičtí zákazníci (fiktivní doména example.cz)
INSERT INTO customers (name, email, phone) VALUES
    ('Jana Ukázková', 'jana.ukazkova@example.cz', '+420 700 000 101'),
    ('Mateřská škola Pastelka (demo)', 'demo.pastelka@example.cz', '+420 700 000 102'),
    ('Tomáš Testovací', 'tomas.testovaci@example.cz', '+420 700 000 103');

-- 6. Ukázkové objednávky (včetně multi-warehouse objednávky ORD-2026-102)
INSERT INTO orders (order_number, customer_id, status, total_price, created_at) VALUES
    ('ORD-2026-098', (SELECT id FROM customers WHERE email = 'tomas.testovaci@example.cz'), 'DISPATCHED', 480.00,  '2026-10-22 14:20:00+02'),
    ('ORD-2026-101', (SELECT id FROM customers WHERE email = 'jana.ukazkova@example.cz'),   'CONFIRMED',  2190.00, '2026-10-23 09:15:00+02'),
    ('ORD-2026-102', (SELECT id FROM customers WHERE email = 'demo.pastelka@example.cz'),   'PAID',       2450.00, '2026-10-23 11:30:00+02');

-- 7. Položky objednávek (s pevnou historickou cenou a skladem výdeje)
INSERT INTO order_items (order_id, product_id, warehouse_id, quantity, unit_price)
SELECT o.id, p.id, w.id, v.quantity, v.unit_price
FROM (VALUES
    ('ORD-2026-098', 'HRC-002',     'HK', 2,  240.00),
    ('ORD-2026-101', 'HRC-001-MOD', 'HK', 2,  120.00),
    ('ORD-2026-101', 'HRC-004',     'HK', 1, 1950.00),
    -- Multi-warehouse objednávka: část z HK, část z garáže TR
    ('ORD-2026-102', 'HRC-005',     'HK', 3,  490.00),
    ('ORD-2026-102', 'HRC-005',     'TR', 2,  490.00)
) AS v(order_number, product_code, warehouse_code, quantity, unit_price)
JOIN orders o     ON o.order_number = v.order_number
JOIN products p   ON p.code = v.product_code
JOIN warehouses w ON w.code = v.warehouse_code;

-- 8. Aktuální stavy zásob na skladech (konzistentní se všemi pohyby níže)
INSERT INTO warehouse_stocks (product_id, warehouse_id, quantity)
SELECT p.id, w.id, v.quantity
FROM (VALUES
    ('HRC-001-MOD', 'HK',  6), -- pod minimem 15 (hoří)
    ('HRC-001-MOD', 'TR', 35),
    ('HRC-001-CER', 'HK', 20),
    ('HRC-001-CER', 'TR', 10),
    ('HRC-002',     'HK', 14),
    ('HRC-002',     'TR',  0),
    ('HRC-003',     'HK',  4), -- pod minimem 10 (hoří)
    ('HRC-003',     'TR', 16),
    ('HRC-004',     'HK',  1), -- pod minimem 3 (hoří)
    ('HRC-004',     'TR',  4),
    ('HRC-005',     'HK', 15),
    ('HRC-005',     'TR', 23),
    ('HRC-006',     'HK', 11),
    ('HRC-006',     'TR',  6)
) AS v(product_code, warehouse_code, quantity)
JOIN products p   ON p.code = v.product_code
JOIN warehouses w ON w.code = v.warehouse_code;

-- 9. Audit log skladových pohybů (každý koncový balance_after odpovídá warehouse_stocks)
INSERT INTO stock_movements (product_id, warehouse_id, type, direction, quantity, balance_after, reference_order_id, transfer_group_id, note, created_at)
SELECT
    p.id,
    w.id,
    v.type,
    v.direction,
    v.quantity,
    v.balance_after,
    o.id,
    v.transfer_group_id::UUID,
    v.note,
    v.created_at::TIMESTAMPTZ
FROM (VALUES
    -- HRC-001-MOD: naskladnění TR -> převodka do HK -> doplnění HK -> výdej ORD-2026-101
    ('HRC-001-MOD', 'TR', 'INCOMING_RECEIPT', 'IN',  40, 40, NULL,           NULL,                                   'Počáteční příjem z truhlářství (dodací list #442)', '2026-10-20 08:30:00+02'),
    ('HRC-001-MOD', 'TR', 'TRANSFER_OUT',     'OUT',  5, 35, NULL,           '11111111-1111-4111-8111-111111111111', 'Převodka do hlavního skladu HK',                     '2026-10-21 10:00:00+02'),
    ('HRC-001-MOD', 'HK', 'TRANSFER_IN',      'IN',   5,  5, NULL,           '11111111-1111-4111-8111-111111111111', 'Příjem převodkou ze skladu TR',                      '2026-10-21 11:15:00+02'),
    ('HRC-001-MOD', 'HK', 'INCOMING_RECEIPT', 'IN',   3,  8, NULL,           NULL,                                   'Doplňkový příjem na sklad HK',                       '2026-10-21 13:00:00+02'),
    ('HRC-001-MOD', 'HK', 'OUTGOING_ORDER',   'OUT',  2,  6, 'ORD-2026-101', NULL,                                   'Okamžitý výdej pro objednávku ORD-2026-101',         '2026-10-23 09:15:00+02'),

    -- HRC-001-CER
    ('HRC-001-CER', 'HK', 'INCOMING_RECEIPT', 'IN',  20, 20, NULL,           NULL,                                   'Počáteční naskladnění červené varianty',             '2026-10-20 09:00:00+02'),
    ('HRC-001-CER', 'TR', 'INCOMING_RECEIPT', 'IN',  10, 10, NULL,           NULL,                                   'Počáteční naskladnění červené varianty (garáž)',     '2026-10-20 09:05:00+02'),

    -- HRC-002
    ('HRC-002',     'HK', 'INCOMING_RECEIPT', 'IN',  16, 16, NULL,           NULL,                                   'Počáteční naskladnění',                              '2026-10-20 09:15:00+02'),
    ('HRC-002',     'HK', 'OUTGOING_ORDER',   'OUT',  2, 14, 'ORD-2026-098', NULL,                                   'Okamžitý výdej pro objednávku ORD-2026-098',         '2026-10-22 14:20:00+02'),

    -- HRC-003
    ('HRC-003',     'HK', 'INCOMING_RECEIPT', 'IN',   4,  4, NULL,           NULL,                                   'Počáteční naskladnění',                              '2026-10-20 09:20:00+02'),
    ('HRC-003',     'TR', 'INCOMING_RECEIPT', 'IN',  16, 16, NULL,           NULL,                                   'Počáteční naskladnění (garáž)',                      '2026-10-20 09:25:00+02'),

    -- HRC-004
    ('HRC-004',     'HK', 'INCOMING_RECEIPT', 'IN',   2,  2, NULL,           NULL,                                   'Počáteční naskladnění',                              '2026-10-20 09:30:00+02'),
    ('HRC-004',     'TR', 'INCOMING_RECEIPT', 'IN',   4,  4, NULL,           NULL,                                   'Počáteční naskladnění (garáž)',                      '2026-10-20 09:35:00+02'),
    ('HRC-004',     'HK', 'OUTGOING_ORDER',   'OUT',  1,  1, 'ORD-2026-101', NULL,                                   'Okamžitý výdej pro objednávku ORD-2026-101',         '2026-10-23 09:15:00+02'),

    -- HRC-005 (včetně multi-warehouse výdeje ORD-2026-102)
    ('HRC-005',     'HK', 'INCOMING_RECEIPT', 'IN',  18, 18, NULL,           NULL,                                   'Počáteční naskladnění',                              '2026-10-20 09:40:00+02'),
    ('HRC-005',     'TR', 'INCOMING_RECEIPT', 'IN',  25, 25, NULL,           NULL,                                   'Počáteční naskladnění (garáž)',                      '2026-10-20 09:45:00+02'),
    ('HRC-005',     'HK', 'OUTGOING_ORDER',   'OUT',  3, 15, 'ORD-2026-102', NULL,                                   'Část multi-warehouse objednávky ORD-2026-102 (HK)',  '2026-10-23 11:30:00+02'),
    ('HRC-005',     'TR', 'OUTGOING_ORDER',   'OUT',  2, 23, 'ORD-2026-102', NULL,                                   'Část multi-warehouse objednávky ORD-2026-102 (TR)',  '2026-10-23 11:30:00+02'),

    -- HRC-006
    ('HRC-006',     'HK', 'INCOMING_RECEIPT', 'IN',  11, 11, NULL,           NULL,                                   'Počáteční naskladnění',                              '2026-10-20 09:50:00+02'),
    ('HRC-006',     'TR', 'INCOMING_RECEIPT', 'IN',   6,  6, NULL,           NULL,                                   'Počáteční naskladnění (garáž)',                      '2026-10-20 09:55:00+02')
) AS v(product_code, warehouse_code, type, direction, quantity, balance_after, order_number, transfer_group_id, note, created_at)
JOIN products p     ON p.code = v.product_code
JOIN warehouses w   ON w.code = v.warehouse_code
LEFT JOIN orders o  ON o.order_number = v.order_number;
