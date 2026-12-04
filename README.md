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

Minimální požadavek: alespoň 5 entit a 1 vazba M:N.

### Navržené entity:
1. **`Product` (Produkt)**: `id`, `code` (unikátní kód/SKU), `name`, `description`, `purchase_price`, `selling_price`, `min_stock_level`, `is_active`.
2. **`Category` (Kategorie)**: `id`, `name`, `slug`, `parent_id` (volitelně pro hierarchii).
3. **`ProductCategory` (Vazební tabulka M:N)**: `product_id`, `category_id`. Umožňuje zařadit tentýž produkt např. do „pro batolata“ i „dárky do 500 Kč“.
4. **`Warehouse` (Sklad)**: `id`, `code`, `name` (např. HK-HLAVNI, TR-GARAZ), `address`, `is_active`.
5. **`StockItem` / `WarehouseStock` (Zásoba na skladu)**: `id`, `product_id`, `warehouse_id`, `quantity` (fyzický stav), `reserved_quantity` (rezervováno v rozpracovaných objednávkách). Unikátní klíč: `(product_id, warehouse_id)`.
6. **`Customer` (Zákazník)**: `id`, `name`, `email`, `phone`, `created_at`.
7. **`Order` (Objednávka)**: `id`, `order_number`, `customer_id`, `status` (`DRAFT`, `CONFIRMED`, `PAID`, `DISPATCHED`, `CANCELLED`), `warehouse_id` (cílový sklad výdeje), `total_price`, `created_at`.
8. **`OrderItem` (Položka objednávky - vazba M:N mezi Order a Product)**: `id`, `order_id`, `product_id`, `quantity`, `unit_price` (fixní cena v momentě prodeje).
9. **`StockMovement` (Skladový pohyb / Audit log)**: `id`, `product_id`, `warehouse_id`, `type` (`INCOMING_RECEIPT`, `OUTGOING_ORDER`, `TRANSFER_OUT`, `TRANSFER_IN`, `INVENTORY_ADJUSTMENT`), `quantity` (+/- kusy), `balance_after`, `reference_order_id`, `note`, `created_at`.

---

## 5. Zásadní architektonická rozhodnutí a otevřené body (Kde se návrh láme)

| # | Otevřený problém | Varianta A | Varianta B (Doporučená) | Stav rozhodnutí |
|---|------------------|------------|-------------------------|-----------------|
| 1 | **Okamžik odečtení zásob vs. rezervace** | Odečíst ze skladu až při fyzické expedici. *(Riziko: v mezidobí se prodá totéž jinému zákazníkovi).* | **Okamžitá rezervace při vytvoření/potvrzení objednávky**, fyzické odepsání při expedici. Disponibilní množství = `fyzické - rezervované`. Objednávka se odmítne, pokud `žádané > disponibilní`. | **Doporučena B** |
| 2 | **Objednávka z více skladů naráz** | Povolit rozdělení jedné objednávky na více skladů a expedovat odděleně. *(Komplikuje poštovné a proces).* | **Objednávka se váže k jednomu primárnímu skladu (HK)**. Pokud je zboží v garáži, systém vygeneruje požadavek na meziskladový přesun (převodku), nikoli přímý dílčí závoz. | **K rozhodnutí** |
| 3 | **Záporný stav a inventurní manka** | Dovolit záporný stav zásob. *(Porušuje striktní zadání klienta i integritu).* | **Striktní zákaz záporného stavu na úrovni DB/aplikace**. Rozdíly v garáži řešit standardním procesem inventury s evidencí manka/přebytku ve `StockMovement`. | **Doporučena B** |
| 4 | **Varianty produktů (např. barva káči)** | Vlastnost v popisu / JSON atribut u produktu. | **Samostatný produkt pro každou SKU variantu**, s možnou vazbou na rodičovskou skupinu produktů. Zajišťuje nezávislou evidenci zásob na skladech. | **K rozhodnutí** |
| 5 | **Změna objednávky po zaplacení** | Zákaz jakýchkoliv změn (pouze storno a nová objednávka). | **Řízené storno / úprava položek s automatickým vrácením či doblokováním rezervace** s auditní stopou. | **K rozhodnutí** |

---

## 6. Technologický stack (K finálnímu výběru)

- **Backend**: *K rozhodnutí uživatelem* (např. Python FastAPI / Java Spring Boot / C# .NET / Node.js TypeScript).
- **Databáze**: PostgreSQL (běžící v Docker kontejneru).
- **Databázové migrace**: Verzované SQL migrace (Alembic / Flyway).
- **Frontend / UI**: Responzivní webové rozhraní (optimalizované pro mobilní skladníky i desktop administraci).
- **Orchestrace**: `Docker Compose`.

---

## 7. Spuštění a testování (Cílový stav)

```bash
# Spuštění celé aplikace včetně databáze
docker compose up --build

# Spuštění testů
# (Bude doplněno po volbě stacku)
```

- **Povinné testy**:
  - Unit testy: validace výpočtu disponibilních zásob, zákaz expedice při nedostatku, fixace prodejní ceny.
  - Integrační test: transakční zápis objednávky s vytvořením rezervace a zaúčtováním skladového pohybu proti reálné databázi v Dockeru.

---

## 8. Historie změn a protokol rozhodnutí

- **2026-10-23**: Vytvoření úvodního návrhu architektury a specifikace domény Dřevěnka s.r.o. (`README.md`), pravidel spolupráce (`AGENTS.md`) a úvodního responzivního prototypu uživatelského rozhraní (`frontend/index.html`, `frontend/style.css`, `frontend/app.js`).
- **2026-12-04**:
  - **Upraveno:** `AGENTS.md` — doplněna sekce *4. Průběžná dokumentace změn (Kontext pro další agenty)* vyžadující evidenci každé změny pro snadné navázání dalších agentů.
  - **Vytvořeno:** `.gitignore` — ignorování souborů `.env`, lokálních PDF zadání (`PPRO-zadani-*.pdf`), build/cache artefaktů a IDE/OS souborů.
  - **Konfigurace repozitáře:** Inicializován lokální Git repozitář na větvi `main`, nastavena identita a napojení na vzdálený repozitář GitHub (`git@github.com:FEJ212/KPPRO.git`).
  - **Aktuální stav:** Připraveno k prvnímu úvodnímu commitu a nahrání na GitHub. Backend, databáze (PostgreSQL + Docker Compose), migrace a testy jsou zatím ve fázi návrhu (otevřený výběr backend stacku a uzavření rozhodnutí v sekci 5).
  - **Další kroky:** Provést úvodní commit a push na GitHub; následně uzavřít architektonická rozhodnutí (sekce 5) a zvolit technologický stack backendu (sekce 6).
