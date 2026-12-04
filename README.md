# Skladový systém pro Dřevěnka s.r.o. (PPRO - Zadání B)

Systém pro evidenci zásob na více skladech, správu objednávek a striktní řízení skladových pohybů pro e-shop s dřevěnými hračkami.

---

## 1. O projektu a klientovi

- **Klient**: Petr Doležal, *Dřevěnka s.r.o.* (výrobce a prodejce dřevěných hraček).
- **Výchozí stav**: Excelovský soubor se 400 položkami sdílený na 3 PC současně. Objednávky z e-shopu přepisovány ručně z e-mailů. Dva fyzické sklady (hlavní sklad Hradec Králové, sezónní sklad garáž Třebechovice).
- **Hlavní problém**: Dvakrát do měsíce dojde k prodeji zboží, které není skladem, což vede k telefonickým omluvám zákazníkům a ztrátě reputace.
- **Cíl systému**: Automatizovat kontrolu dostupnosti zboží, zamezit prodeji nedostupných položek, umožnit přesuny mezi sklady a zajistit 100% auditovatelnost každého pohybu kusu zboží.

---

## 2. Klíčové požadavky a mantinely

### Na čem klient trvá (Tvrdá pravidla)
1. **Zákaz výdeje do mínusu**: Vydat více, než je na skladě, nesmí systém za žádných okolností dovolit.
2. **Neměnnost historických cen**: Cena položky v potvrzené objednávce se nesmí změnit při následné úpravě ceníku produktu.
3. **Plná dohledatelnost pohybů (Audit log)**: Každá změna stavu zásob musí mít zaznamenaný důvod, čas, sklad a referenci (objednávka, převodka, naskladnění, inventura).
4. **Zákaz mazání zákazníků**: Zákaznická historie se uchovává kvůli reklamacím a zárukám.

### Požadavky klienta (Funkční rozsah)
- Produkty zařazené do více kategorií současně (vazba M:N).
- Evidence stavu zásob odděleně pro sklad Hradec Králové a garáž Třebechovice.
- Příjem objednávek s položkami a okamžité odmítnutí objednávky, pokud nejsou zásoby.
- Meziskladové přesuny (převodky mezi garáží a Hradcem).
- Dashboard: minimální zásoby a upozornění na zboží k doobjednání („co hoří“).
- Měsíční přehled obratu seskupený podle kategorií.
- Responzivní rozhraní použitelné ze skladu i na mobilním zařízení.

---

## 3. Návrh architektury

Aplikace striktně dodržuje **třívrstvou architekturu** se závislostmi jedním směrem:

```text
[ Prezentační vrstva ] 
   │  (Web UI / REST API / Controller)
   ▼
[ Aplikační / Byznys vrstva ] 
   │  (Služby, doménová validace, transakční logika skladových operací)
   ▼
[ Datová / Integrační vrstva ] 
   │  (Repozitáře, ORM / DAO entity, migrace schéma)
   ▼
[ Relační databáze (Docker) ]
```

- **Pravidlo vrstev**: V obsluze endpointů/kontrolerů se nesmí volat SQL dotazy ani přímé transakční manipulace. Byznys pravidla (kontrola disponibilního množství, rezervace, zaúčtování pohybu) jsou zapouzdřena v servisní vrstvě v rámci atomických databázových transakcí.
- **Infrastruktura**: Celý běh (databáze + aplikační server + migrace) je definován v `docker-compose.yml` a spouští se jediným příkazem `docker compose up`.

---

## 4. Návrh datového modelu (Entity a vazby)

Minimální požadavek: alespoň 5 entit a 1 vazba M:N. Implementováno je **9 entit** a **2 vazby M:N** (`product_categories`, `order_items`), spravovaných verzovanými SQL migracemi v `db/migrations/`.

### Databázové entity (finální schéma):
1. **`warehouses` (Sklad)**: `id`, `code` (unikátní, např. `HK`, `TR`), `name`, `address`, `is_active`, `created_at`.
2. **`categories` (Kategorie)**: `id`, `name`, `slug` (unikátní), `parent_id` (volitelně pro hierarchii), `created_at`.
3. **`products` (Produkt / SKU varianta)**: `id`, `code` (unikátní SKU pro každou variantu včetně barvy), `name`, `description`, `purchase_price` (`>= 0`), `selling_price` (`>= 0`), `min_stock_level` (`>= 0`), `is_active`, `created_at`, `updated_at`.
4. **`product_categories` (Vazební tabulka M:N)**: `(product_id, category_id)`. Umožňuje zařadit tentýž produkt např. do „Pro batolata“ i „Dárky do 500 Kč“.
5. **`warehouse_stocks` (Zásoba na skladu)**: `id`, `product_id`, `warehouse_id`, `quantity` (`>= 0`, okamžitý stav bez oddělené rezervace), `updated_at`. Unikátní klíč: `(product_id, warehouse_id)`.
6. **`customers` (Zákazník)**: `id`, `name`, `email` (unikátní), `phone`, `created_at`. Zákaz mazání zajištěn aplikačně i omezením `ON DELETE RESTRICT`.
7. **`orders` (Objednávka)**: `id`, `order_number` (unikátní), `customer_id` (`ON DELETE RESTRICT`), `status` (`CONFIRMED`, `PAID`, `DISPATCHED`, `CANCELLED`), `total_price` (`>= 0`), `created_at`, `updated_at`.
8. **`order_items` (Položka objednávky – vazba M:N + sklad výdeje)**: `id`, `order_id`, `product_id`, `warehouse_id` (umožňuje expedici jedné objednávky z více skladů naráz), `quantity` (`> 0`), `unit_price` (`>= 0`, neměnná historická cena v momentě objednání). Unikátní klíč: `(order_id, product_id, warehouse_id)`.
9. **`stock_movements` (Skladový pohyb / Audit log)**: `id`, `product_id`, `warehouse_id`, `type` (`INCOMING_RECEIPT`, `OUTGOING_ORDER`, `ORDER_CANCEL_RETURN`, `TRANSFER_OUT`, `TRANSFER_IN`, `INVENTORY_SURPLUS`, `INVENTORY_SHORTAGE`), `direction` (`IN` / `OUT`), `quantity` (`> 0`), `balance_after` (`>= 0`), `reference_order_id`, `transfer_group_id` (UUID pro spárování převodky), `note`, `created_at`.

---

## 5. Zásadní architektonická rozhodnutí (ADR)

| # | Architektonické téma | Zvolené řešení | Dopad do implementace | Stav |
|---|---|---|---|---|
| 1 | **Okamžik odečtení zásob** | **Okamžité odečtení při vytvoření objednávky** (bez samostatné rezervační tabulky/sloupce). | `warehouse_stocks` drží pouze `quantity >= 0`. Při vytvoření objednávky se kusy ihned v transakci odečtou a zapíše se `OUTGOING_ORDER`; stav expedice vyjadřuje `orders.status`. | **Rozhodnuto** |
| 2 | **Objednávka z více skladů naráz** | **Povoleno odesílání z více skladů v rámci jedné objednávky.** | Sloupec `warehouse_id` je umístěn na úrovni položky (`order_items`), nikoli na hlavičce `orders`. Každá položka zná zdrojový sklad pro výdej i případné storno. | **Rozhodnuto** |
| 3 | **Záporné hodnoty v databázi** | **Striktní zákaz záporných hodnot v celé databázi.** | Všechny stavy, ceny a množství mají DB `CHECK (>= 0)` / `CHECK (> 0)`. `stock_movements` používá `direction ('IN'\|'OUT')` + kladné `quantity`. Souběh se řeší přes `SELECT ... FOR UPDATE`. | **Rozhodnuto** |
| 4 | **Varianty produktů (např. barvy)** | **Každá varianta je samostatný záznam (SKU) v `products`.** | Nezávislá skladová evidence pro každou barvu/variantu (např. `HRC-001-MOD`, `HRC-001-CER`). | **Rozhodnuto** |
| 5 | **Změna objednávky po vytvoření** | **Zákaz dodatečných úprav položek — pouze storno nebo nová objednávka.** | Položky i `unit_price` jsou po vzniku neměnné. Storno (`CANCELLED`) v jedné transakci vrátí kusy na příslušné sklady a zapíše pohyb `ORDER_CANCEL_RETURN`. | **Rozhodnuto** |

---

## 6. Technologický stack

- **Backend**: Node.js (22 LTS) + TypeScript + Express + `zod` (třívrstvá architektura: `controllers` → `services` → `repositories`).
- **Přístup k databázi**: `pg` (`node-postgres`) s explicitními transakcemi a pesimistickým zamykáním (`SELECT ... FOR UPDATE`).
- **Databáze**: PostgreSQL 16 (`postgres:16-alpine` v Docker kontejneru).
- **Databázové migrace**: Verzované čisté SQL migrace přes **Flyway** (`flyway/flyway:10-alpine`) v `db/migrations/`.
- **Frontend / UI**: Responzivní webové rozhraní v `frontend/` (HTML/CSS/JS, optimalizované pro mobilní skladníky i desktop administraci).
- **Testování**: `Vitest` + `Supertest` (unit testy doménové logiky + integrační testy proti PostgreSQL v Dockeru).
- **Orchestrace**: `Docker Compose`.

---

## 7. Spuštění a testování

```bash
# 1. Příprava lokální konfigurace (jednorázově)
cp .env.example .env

# 2. Spuštění databáze, automatických Flyway migrací a backendu (včetně frontendu na portu 3000)
docker compose up --build -d

# 3. Ověření dostupnosti API a napojení na PostgreSQL
curl http://localhost:3000/api/health

# 4. Spuštění testů přímo v Docker kontejneru (bez nutnosti lokálního Node.js)
docker compose exec backend npm test
```

- **Povinné testy**:
  - Unit testy: validace dostupnosti zásob, zákaz výdeje do mínusu, fixace historické prodejní ceny, výpočet storno návratu.
  - Integrační test: transakční zápis multi-warehouse objednávky s okamžitým odpisem zásob a zaúčtováním skladového pohybu proti reálné databázi PostgreSQL v Dockeru.

---

## 8. Historie změn a protokol rozhodnutí

- **2026-10-23**: Vytvoření úvodního návrhu architektury a specifikace domény Dřevěnka s.r.o. (`README.md`), pravidel spolupráce (`AGENTS.md`) a úvodního responzivního prototypu uživatelského rozhraní (`frontend/index.html`, `frontend/style.css`, `frontend/app.js`).
- **2026-12-04 (úvodní setup & GitHub)**:
  - **Upraveno:** `AGENTS.md` — doplněna sekce *4. Průběžná dokumentace změn (Kontext pro další agenty)*.
  - **Vytvořeno:** `.gitignore` — ignorování `.env`, lokálních PDF zadání (`PPRO-zadani-*.pdf`), build/cache a IDE souborů.
  - **Git:** Proveden úvodní commit `0382bb4` a push na GitHub (`git@github.com:FEJ212/KPPRO.git`).
- **2026-12-04 (uzavření ADR, Docker Compose a SQL migrace)**:
  - **Upraveno:** `README.md` — uzavřena všechna architektonická rozhodnutí (ADR 1–5), aktualizován datový model (přesun `warehouse_id` na `order_items`, odstranění `reserved_quantity`, kladná množství + `direction` ve `stock_movements`) a vybrán stack (Node.js + TypeScript + `pg` + PostgreSQL 16 + Flyway).
  - **Vytvořeno:** `docker-compose.yml`, `.env.example` (+ lokální `.env` mimo Git), `db/migrations/V1__init_schema.sql` a `db/migrations/V2__seed_synthetic_data.sql`.
  - **Git & ověření:** Flyway migrace v1 i v2 úspěšně ověřeny proti PostgreSQL 16 v Dockeru; změny zapsány v commitu `23d7229`.
- **2026-12-04 (Fáze A — Kostra třívrstvého TypeScript backendu)**:
  - **Vytvořeno:** Kompletní kostra v `backend/` (`Dockerfile`, `.dockerignore`, `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/config/env.ts`, `src/domain/errors.ts`, `src/db/pool.ts`, `src/db/transaction.ts`, `src/repositories/health.repository.ts`, `src/services/health.service.ts`, `src/controllers/health.controller.ts`, `src/routes/index.ts`, `src/middleware/errorHandler.ts`, `src/app.ts`, `src/index.ts`) a úvodní unit testy (`backend/tests/unit/health.service.test.ts`, `backend/tests/unit/app.test.ts`).
  - **Upraveno:** `docker-compose.yml` (aktivována služba `backend` se servírováním `frontend/` na portu `3000` a závislostí na `db` healthy + `migrator` completed) a `README.md` (sekce 7 a 8).
  - **Aktuální stav:** Kostra třívrstvého backendu byla sestavena a ověřena v Dockeru (`GET /api/health` 200 OK, 5/5 unit testů); zapsáno v commitu `8f54d65` a pushnuto na GitHub.
- **2026-12-04 (Fáze B1 — Katalog, zákazníci a transakční skladové operace)**:
  - **Vytvořeno (`backend/src/`):**
    - Doménové typy: `domain/types.ts`.
    - Datová vrstva (`repositories/`): `warehouse.repository.ts`, `category.repository.ts`, `product.repository.ts`, `customer.repository.ts` (záměrně bez `delete()`), `stock.repository.ts` (vč. `SELECT ... FOR UPDATE`), `movement.repository.ts`.
    - Aplikační vrstva (`services/`): `warehouse.service.ts`, `category.service.ts`, `product.service.ts`, `customer.service.ts`, `stock.service.ts` (příjem, deadlock-safe meziskladová převodka s párovým `transfer_group_id`, inventurní přebytek/manko se zákazem záporného stavu).
    - Prezentační vrstva (`controllers/`): `warehouse.controller.ts`, `category.controller.ts`, `product.controller.ts`, `customer.controller.ts`, `stock.controller.ts` (Zod validace, bez SQL).
    - Unit testy: `backend/tests/unit/stock.service.test.ts`.
  - **Upraveno:** `backend/src/routes/index.ts`, `backend/src/app.ts`, `README.md`.
  - **Aktuální stav:** Fáze B1 byla ověřena v Dockeru (11/11 unit testů, živé endpointy `/api/warehouses` a `/api/products`) a zapsána v commitu `56007c8` na GitHub.
- **2026-12-04 (Fáze B2 — Multi-warehouse objednávky, storno, reporty a integrační testy)**:
  - **Vytvořeno (`backend/`):**
    - Datová vrstva: `src/repositories/order.repository.ts`, `src/repositories/report.repository.ts`.
    - Aplikační vrstva: `src/services/order.service.ts` (multi-warehouse objednávky s okamžitým odpisem, deadlock-safe zamykáním, fixací historické ceny, přechody stavů `CONFIRMED` → `PAID` → `DISPATCHED` a atomickým stornem s vrácením zásob), `src/services/report.service.ts`.
    - Prezentační vrstva: `src/controllers/order.controller.ts`, `src/controllers/report.controller.ts`.
    - Testy: `tests/unit/order.service.test.ts` (5 unit testů) a `tests/integration/orders.integration.test.ts` (6 integračních testů proti reálnému PostgreSQL v Dockeru).
  - **Upraveno:** `backend/src/domain/types.ts`, `backend/src/routes/index.ts`, `backend/src/app.ts`, `backend/package.json`, `README.md`.
  - **Aktuální stav:** Fáze B2 byla ověřena v Dockeru (22/22 testů včetně 6 integračních proti PostgreSQL) a zapsána v commitu `6f20c07` na GitHub.
- **2026-12-04 (Fáze C — Přepojení responzivního frontendu na živé REST API)**:
  - **Upraveno:**
    - `frontend/index.html` — odstraněna textace k rezervacím, přidán výběr skladu pro každou položku objednávky (multi-warehouse), inline založení zákazníka (bez možnosti mazání), modál pro příjem/inventuru, úprava existujícího produktu (ceník/kategorie/limit), volič měsíce v reportu obratu a tlačítko obnovy dat ze serveru.
    - `frontend/app.js` — nahrazena lokální `localStorage` simulace za plnou komunikaci s živým REST API (`/api/health`, `/api/warehouses`, `/api/categories`, `/api/products`, `/api/customers`, `/api/orders`, `/api/stock/*`, `/api/movements`, `/api/reports/*`).
    - `frontend/style.css` — doplněny responzivní styly pro multi-warehouse řádky položek, inline formulář zákazníka, akční skupiny a souhrnnou lištu reportů.
    - `README.md` — záznam Fáze C v sekci 8.
  - **Aktuální stav:** Celý end-to-end systém (PostgreSQL 16 + Flyway migrace + třívrstvý Node.js/TypeScript backend + responzivní frontend) je funkční na `http://localhost:3000` přes `docker compose up --build`; změny Fáze C čekají na kontrolu uživatelem a finální commit.
  - **Další kroky:** Proklikat aplikaci na `http://localhost:3000`, provést commit & push Fáze C a následně případně doplnit finální akademickou dokumentaci (Protokol o zacyklení / Přiznání práce s AI).
