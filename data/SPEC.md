# Rezept-Datenformat für das Welt-Kochbuch

Zielgruppe: Hobbykoch in Deutschland, kocht 1×/Woche ein Gericht aus einem Land, will Spezialitäten authentisch kennenlernen.
Einkauf: normaler Supermarkt (REWE/Edeka/Kaufland) + Asia-/Internationaler Laden. Wo etwas schwer zu bekommen ist: realistischen Ersatz im Feld `substitutes` nennen.
Sprache: Deutsch. Mengen metrisch. **Alle Rezepte für 2 Personen** (Desserts: 2–4 Portionen, `servings` entsprechend setzen).

## Pro Land
Genau **3 Hauptgerichte** (`"type": "main"`) – die 3 bekanntesten/relevantesten Gerichte des Landes, die man realistisch zu Hause kochen kann – und **1 Nachtisch** (`"type": "dessert"`). Reihenfolge: das ikonischste Gericht zuerst. Wenn ein Klassiker zu Hause unrealistisch ist (z. B. 12 h Grube), nimm den nächst-ikonischen und erwähne den Klassiker im `intro`.

## JSON-Struktur (eine Datei pro Gruppe)
```json
{
  "countries": [
    {
      "id": "IT",                       // ISO-3166 Alpha-2
      "name": "Italien",
      "flag": "🇮🇹",
      "region": "Europa",               // eine von: Europa, Naher Osten & Nordafrika, Afrika, Südasien & Zentralasien, Ostasien, Südostasien, Nordamerika & Karibik, Südamerika, Ozeanien
      "intro": "2–4 Sätze: Was macht die Küche aus? Typische Zutaten, Esskultur, ein netter Fakt.",
      "recipes": [
        {
          "id": "it-carbonara",         // <land-kleinbuchstaben>-<kurzname>, nur a-z0-9 und -
          "title": "Spaghetti alla Carbonara",
          "local": "",                  // Originalname in Originalschrift/Transkription, falls abweichend, sonst ""
          "type": "main",               // main | dessert
          "desc": "1–2 Sätze, appetitlich, was ist das Gericht.",
          "time": 25,                   // Gesamtzeit in Minuten inkl. Vorbereitung (Marinier-/Ruhezeit mitzählen und in "tip" erwähnen)
          "active": 25,                 // aktive Arbeitszeit in Minuten
          "difficulty": 1,              // 1 = einfach, 2 = mittel, 3 = anspruchsvoll
          "servings": 2,
          "tags": ["Pasta", "schnell"],
          "ingredients": [
            { "key": "spaghetti", "amount": 200, "unit": "g" },
            { "key": "speck", "amount": 100, "unit": "g", "note": "am besten Guanciale" },
            { "key": "ei", "amount": 2, "unit": "Stk", "note": "nur Eigelb + 1 ganzes" },
            { "key": "salz", "amount": null, "unit": "" }
          ],
          "steps": [
            "Kurzer, klarer Schritt im Infinitiv-/Kochbuchstil (\"Zwiebel fein würfeln.\"). 4–10 Schritte. Temperaturen und Zeiten konkret angeben."
          ],
          "tip": "Optional: 1–2 Sätze Profi-Tipp, Serviervorschlag oder Beilage.",
          "substitutes": ["Guanciale → Pancetta oder durchwachsener Speck"]
        }
      ]
    }
  ],
  "newIngredients": {
    "guanciale": ["Guanciale", "fleisch", "frisch"]
  }
}
```

## Zutaten-Schlüssel (WICHTIG)
- Verwende **immer** die Schlüssel aus `data/ingredients.json` (Feld `items`), wenn die Zutat dort existiert. Das ist entscheidend, weil die App darüber erkennt, welche Reste man für andere Rezepte weiterverwenden kann.
- Nimm den passenden **generischen** Schlüssel (z. B. `zwiebel`, `knoblauch`, `koriander-frisch`, `limette`, `haehnchenschenkel`) statt neue Varianten zu erfinden. Mengendetails/Varianten gehören in `note`.
- Nur wenn wirklich nichts passt: neuen Schlüssel anlegen (Kleinbuchstaben, a-z0-9 und Bindestrich, ä→ae ö→oe ü→ue ß→ss, Singular, generisch) und in `newIngredients` deiner Datei definieren: `[Anzeigename, Kategorie, Art]`.
  - Kategorien: gemuese, kraeuter, fleisch, fisch, kuehl, trocken, gewuerze, konserven, asia, backen, brot, tk, getraenke
  - Art: `basis` (hat man meist da: Salz, Öl, Zwiebel…), `vorrat` (lange haltbar: Gewürze, Saucen, Konserven, Trockenware), `frisch` (verderblich)
- Einheiten nur aus: `g`, `ml`, `Stk`, `EL`, `TL`, `Prise`, `Bund`, `Zehe`, `Dose`, `Pck`, `Scheibe`, `Zweig`, `Stange`, `Handvoll`, `Blatt`, `cm`, `""` (bei amount null = „nach Geschmack“).
- Für Mengen zum Einkaufen sinnvolle Einheiten wählen: Fleisch/Gemüse in g oder Stk, Flüssiges in ml, Kräuter in Bund oder Handvoll.
- Optional `"group": "Für die Sauce"` an einer Zutat, wenn das Rezept Komponenten hat (Teig, Sauce, Topping). Alle Zutaten derselben Gruppe direkt hintereinander.

## Tags (nur diese verwenden, 1–4 pro Rezept)
vegetarisch, vegan, schnell (≤ 30 min gesamt), Suppe, Eintopf, Curry, Pasta, Reis, Nudeln, Pfanne, Ofen, Grill, Streetfood, Fisch, Meeresfrüchte, Fleisch, Geflügel, scharf, Snack, Salat, Backen, Vorbereiten, Teig, festlich

## Qualität
- Rezepte müssen **wirklich funktionieren**: realistische Mengen für 2 Personen, korrekte Garzeiten/Temperaturen (Umluft oder Ober-/Unterhitze angeben), sinnvolle Reihenfolge.
- Authentisch, aber an deutsche Küche angepasst (kein Spezialgerät außer gängigem: Pfanne, Topf, Ofen, Pürierstab, ggf. Wok).
- Keine Markennamen.
- Schreibe die Datei als **valides JSON** (keine Kommentare, keine trailing commas). Prüfe am Ende mit `node -e "JSON.parse(require('fs').readFileSync('<datei>','utf8'))"`.
