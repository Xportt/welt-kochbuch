# Welt-Kochbuch

Offline-Web-App (PWA): 52 Länder, je 3 typische Hauptgerichte und 1 Nachtisch, für 2 Personen.
Jede Woche ein Land. Die App bietet eine Einkaufsliste, die gleiche Zutaten zusammenrechnet, Vorschläge zur Resteverwertung, einen 52-Wochen-Plan, ein Kochtagebuch und ein Backup.

Es gibt keinen Server, kein Konto und keinen App Store. Die App wird einmal im Browser geöffnet, zum Startbildschirm hinzugefügt und läuft danach komplett offline.
Alle persönlichen Daten (gekochte Gerichte, Notizen, Einkaufsliste) liegen nur im `localStorage` des Handys.

## Aufbau

| Ordner | Inhalt |
|---|---|
| `data/ingredients.json` | Zutaten-Stammliste: Schlüssel → [Name, Kategorie, Art]. Die Art (`basis`/`vorrat`/`frisch`) steuert die Einkaufsliste und die Resteverwertung. |
| `data/regions/*.json` | Rezepte pro Weltregion (Format: `data/SPEC.md`) |
| `data/aliases.json` | Doppelte Zutaten-Schlüssel → kanonischer Schlüssel |
| `src/` | App-Quellcode (HTML/CSS/JS ohne Abhängigkeiten), Service Worker, Manifest, Icons |
| `tools/build.mjs` | Prüft die Daten, berechnet den Wochenplan und schreibt die fertige App nach `docs/` |
| `docs/` | Gebaute App, wird von GitHub Pages ausgeliefert (nicht von Hand bearbeiten) |

## Bauen

```bash
node tools/build.mjs          # prüft und baut nach docs/
node tools/build.mjs --plan   # zeigt zusätzlich den Wochenplan mit gemeinsamen Zutaten
```

Lokal testen: `cd docs && python -m http.server 8000`, dann http://localhost:8000 öffnen.

## Länder oder Rezepte ergänzen

1. Neue Datei in `data/regions/` nach `data/SPEC.md` anlegen oder eine vorhandene erweitern.
2. `node tools/build.mjs` ausführen und die gemeldeten Fehler beheben.
3. Committen und pushen. Die installierte App meldet beim nächsten Start mit Internet „Neue Version verfügbar“.
