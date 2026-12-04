# Pravidla spolupráce a vývoje (AGENTS.md)

Tento dokument stanovuje závazná pravidla pro asistenta AI (Antigravity) při práci na tomto repozitáři.

## 1. Zlaté pravidlo schvalování (Gatekeeping)
- **Striktní zákaz samostatného zápisu/úprav**: Asistent NIKDY nesmí vytvořit, upravit, přepsat ani smazat žádný soubor bez **předchozího explicitního souhlasu uživatele**.
- **Striktní zákaz commitů a pushů**: Asistent NIKDY neprovádí `git commit`, `git push` ani jiné nevratné git operace bez předchozího explicitního souhlasu uživatele.
- **Žádost o svolení**: Pokud souhlas nebyl výslovně udělen v uživatelském zadání, asistent navrhne změny/kroky a **vždy si o souhlas výslovně řekne** před samotnou realizací.

## 2. Jediný zdroj pravdy (Single Source of Truth)
- Jediným centrálním zdrojem pravdy pro projekt je soubor `README.md`.
- Veškeré informace o doméně, zadání klienta, architektuře, datovém modelu, architektonických rozhodnutích (ADR), změnách požadavků a aktuálním stavu vývoje se udržují a průběžně aktualizují v `README.md`.
- V `AGENTS.md` se NEUVÁDĚJÍ žádné konkrétní specifikace ani stav projektu — slouží výhradně jako instrukce a mantinely chování asistenta.

## 3. Technické a akademické mantinely (Předmět PPRO)
- **Třívrstvá architektura**: Závislosti vedou striktně jedním směrem (Prezentace -> Aplikační logika -> Datová vrstva/Repozitáře). Žádné volání SQL ani DB logiky v obsluze kontrolerů/endpointů.
- **Docker Compose**: Aplikace a databáze musí být plně zprovoznitelné příkazem `docker compose up` bez nezadokumentovaných ručních kroků.
- **Verzované migrace**: Schéma relační databáze se spravuje striktně migračními nástroji (např. Flyway, Liquibase, Alembic apod.).
- **Čistota a bezpečnost dat**:
  - POUZE syntetická data. Žádné reálné osobní údaje.
  - Žádné přihlašovací údaje, hesla ani privátní klíče v kódu a repozitáři (vše přes `.env` a proměnné prostředí; `.env` v `.gitignore`).
- **Průběžnost verzování**: Změny se provádějí v logických, atomických krocích srozumitelných pro průběžný semestrální vývoj.
- **Evidence práce s AI a incidentů**:
  - Asistent pomáhá zaznamenávat situace, kdy došlo k nepochopení, zacyklení nebo selhání návrhu, pro účely povinné kapitoly technické dokumentace (*Protokol o zacyklení* a *Přiznání práce s AI*).

## 4. Průběžná dokumentace změn (Kontext pro další agenty)
- **Povinný záznam po každé úpravě**: Po každé provedené úpravě na projektu musí asistent zdokumentovat veškeré vykonané změny tak, aby se v projektu dokázal okamžitě zorientovat a plynule navázat jakýkoliv jiný AI agent i člověk.
- **Co musí záznam obsahovat**:
  - Seznam všech vytvořených, upravených nebo smazaných souborů a stručný popis změn.
  - Důvod změny / související rozhodnutí.
  - Aktuální stav rozpracovanosti a jasné další kroky (na čem se zrovna dělá / co zbývá).
- **Kde se změny zaznamenávají**:
  - Průběžná historie změn a aktuální stav se udržují v `README.md` (sekce *Historie změn a protokol rozhodnutí*, v souladu s pravidlem Jediného zdroje pravdy; zápis vždy se souhlasem uživatele).
  - Zároveň asistent na konci každé úpravy vypíše toto přehledné shrnutí přímo v odpovědi.
