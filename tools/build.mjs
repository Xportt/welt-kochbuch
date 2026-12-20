// Baut das Welt-Kochbuch: prüft die Rezeptdaten, berechnet den Wochenplan
// und schreibt die fertige Offline-Web-App nach docs/.
// Aufruf: node tools/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'docs');
const DATA = path.join(ROOT, 'data');

const UNITS = new Set(['g', 'ml', 'Stk', 'EL', 'TL', 'Prise', 'Bund', 'Zehe', 'Dose', 'Pck', 'Scheibe', 'Zweig', 'Stange', 'Handvoll', 'Blatt', 'cm', '']);
const TAGS = new Set(['vegetarisch', 'vegan', 'schnell', 'Suppe', 'Eintopf', 'Curry', 'Pasta', 'Reis', 'Nudeln', 'Pfanne', 'Ofen', 'Grill', 'Streetfood', 'Fisch', 'Meeresfrüchte', 'Fleisch', 'Geflügel', 'scharf', 'Snack', 'Salat', 'Backen', 'Vorbereiten', 'Teig', 'festlich']);
const CATS = new Set(['gemuese', 'kraeuter', 'fleisch', 'fisch', 'kuehl', 'trocken', 'gewuerze', 'konserven', 'asia', 'backen', 'brot', 'tk', 'getraenke']);
const KINDS = new Set(['basis', 'vorrat', 'frisch']);
const REGION_ORDER = ['Europa', 'Naher Osten & Nordafrika', 'Afrika', 'Südasien & Zentralasien', 'Ostasien', 'Südostasien', 'Nordamerika & Karibik', 'Südamerika', 'Ozeanien'];

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

// ---------- Daten laden ----------
const master = JSON.parse(fs.readFileSync(path.join(DATA, 'ingredients.json'), 'utf8'));
const ingredients = { ...master.items };
const categories = master._categories;
const aliases = fs.existsSync(path.join(DATA, 'aliases.json'))
  ? JSON.parse(fs.readFileSync(path.join(DATA, 'aliases.json'), 'utf8'))
  : {};

const countries = [];
const regionFiles = fs.readdirSync(path.join(DATA, 'regions')).filter((f) => f.endsWith('.json')).sort();
for (const file of regionFiles) {
  let json;
  try {
    json = JSON.parse(fs.readFileSync(path.join(DATA, 'regions', file), 'utf8'));
  } catch (e) {
    err(`${file}: kein valides JSON (${e.message})`);
    continue;
  }
  for (const [key, def] of Object.entries(json.newIngredients || {})) {
    if (aliases[key]) continue;
    if (ingredients[key]) {
      if (JSON.stringify(ingredients[key]) !== JSON.stringify(def)) warn(`${file}: neue Zutat "${key}" existiert schon, Definition der Stammliste gilt`);
      continue;
    }
    if (!Array.isArray(def) || def.length !== 3 || !CATS.has(def[1]) || !KINDS.has(def[2])) err(`${file}: Zutat "${key}" ungültig definiert: ${JSON.stringify(def)}`);
    ingredients[key] = def;
  }
  for (const c of json.countries || []) countries.push({ ...c, _file: file });
}

// ---------- Prüfen ----------
const recipeIds = new Set();
const countryIds = new Set();
const usedKeys = new Map();
for (const c of countries) {
  const where = `${c._file} ${c.id}`;
  if (countryIds.has(c.id)) err(`${where}: Land doppelt`);
  countryIds.add(c.id);
  if (!REGION_ORDER.includes(c.region)) err(`${where}: unbekannte Region "${c.region}"`);
  const mains = c.recipes.filter((r) => r.type === 'main').length;
  const desserts = c.recipes.filter((r) => r.type === 'dessert').length;
  if (mains !== 3 || desserts !== 1) err(`${where}: ${mains} Hauptgerichte / ${desserts} Nachtische (erwartet 3/1)`);
  for (const r of c.recipes) {
    const rw = `${where} ${r.id}`;
    if (recipeIds.has(r.id)) err(`${rw}: Rezept-ID doppelt`);
    recipeIds.add(r.id);
    for (const f of ['title', 'desc', 'time', 'difficulty', 'servings', 'ingredients', 'steps']) if (r[f] === undefined || r[f] === '') err(`${rw}: Feld "${f}" fehlt`);
    for (const t of r.tags || []) if (!TAGS.has(t)) warn(`${rw}: unbekannter Tag "${t}" (entfernt)`);
    r.tags = (r.tags || []).filter((t) => TAGS.has(t));
    for (const ing of r.ingredients || []) {
      if (aliases[ing.key]) ing.key = aliases[ing.key];
      if (!ingredients[ing.key]) err(`${rw}: unbekannte Zutat "${ing.key}"`);
      if (!UNITS.has(ing.unit ?? '')) err(`${rw}: unbekannte Einheit "${ing.unit}" bei ${ing.key}`);
      if (ing.amount !== null && typeof ing.amount !== 'number') err(`${rw}: Menge bei ${ing.key} ist keine Zahl`);
      usedKeys.set(ing.key, (usedKeys.get(ing.key) || 0) + 1);
    }
  }
}
for (const k of Object.keys(ingredients)) if (!usedKeys.has(k)) delete ingredients[k];

countries.sort((a, b) => REGION_ORDER.indexOf(a.region) - REGION_ORDER.indexOf(b.region) || a.name.localeCompare(b.name, 'de'));

// ---------- Wochenplan ----------
// Reihenfolge so wählen, dass aufeinanderfolgende Wochen frische Zutaten teilen
// (Reste werden verbraucht) und die Weltregion trotzdem abwechselt.
function freshKeys(c) {
  const s = new Set();
  for (const r of c.recipes) {
    if (r.type !== 'main') continue;
    for (const i of r.ingredients) if (ingredients[i.key]?.[2] === 'frisch') s.add(i.key);
  }
  return s;
}
const fresh = new Map(countries.map((c) => [c.id, freshKeys(c)]));
const byId = new Map(countries.map((c) => [c.id, c]));
function overlap(a, b) {
  let n = 0;
  for (const k of fresh.get(a)) if (fresh.get(b).has(k)) n++;
  return n;
}
const plan = [];
if (countries.length) {
  const remaining = new Set(countries.map((c) => c.id));
  let cur = remaining.has('IT') ? 'IT' : countries[0].id;
  while (cur) {
    plan.push(cur);
    remaining.delete(cur);
    const recent = plan.slice(-3).map((id) => byId.get(id).region);
    let best = null;
    let bestScore = -Infinity;
    for (const id of remaining) {
      const reg = byId.get(id).region;
      let score = overlap(cur, id);
      if (reg === recent[recent.length - 1]) score -= 100;
      else if (recent.includes(reg)) score -= 3;
      // Regionen gleichmäßig über das Jahr verteilen
      const regLeft = [...remaining].filter((x) => byId.get(x).region === reg).length;
      score += regLeft * 0.35;
      if (score > bestScore || (score === bestScore && id < best)) {
        bestScore = score;
        best = id;
      }
    }
    cur = best;
  }
}

// ---------- Ausgabe ----------
for (const c of countries) delete c._file;
const data = { built: new Date().toISOString().slice(0, 10), categories, ingredients, countries, plan };
const dataJs = `window.KB=${JSON.stringify(data)};\n`;

fs.mkdirSync(OUT, { recursive: true });
for (const e of fs.readdirSync(OUT)) fs.rmSync(path.join(OUT, e), { recursive: true, force: true });
fs.cpSync(SRC, OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'data.js'), dataJs);

// Cache-Version des Service Workers aus dem Inhalt aller Dateien ableiten
const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else files.push(path.relative(OUT, p).replaceAll('\\', '/'));
  }
})(OUT);
const hash = crypto.createHash('sha256');
for (const f of files.sort()) hash.update(f).update(fs.readFileSync(path.join(OUT, f)));
const version = hash.digest('hex').slice(0, 10);
const precache = files.filter((f) => f !== 'sw.js').map((f) => './' + f);
precache.unshift('./');
const swPath = path.join(OUT, 'sw.js');
fs.writeFileSync(swPath, fs.readFileSync(swPath, 'utf8')
  .replace('__VERSION__', version)
  .replace('__FILES__', JSON.stringify(precache)));
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

// ---------- Bericht ----------
const nRecipes = countries.reduce((s, c) => s + c.recipes.length, 0);
console.log(`Länder: ${countries.length}, Rezepte: ${nRecipes}, Zutaten: ${Object.keys(ingredients).length}, Version: ${version}`);
if (warnings.length) console.log(`\nWarnungen (${warnings.length}):\n  ` + warnings.join('\n  '));
if (errors.length) {
  console.log(`\nFEHLER (${errors.length}):\n  ` + errors.join('\n  '));
  process.exitCode = 1;
}
if (process.argv.includes('--plan')) {
  plan.forEach((id, i) => {
    const next = plan[i + 1];
    const shared = next ? [...fresh.get(id)].filter((k) => fresh.get(next).has(k)).map((k) => ingredients[k][0]) : [];
    console.log(`${String(i + 1).padStart(2)}. ${byId.get(id).name.padEnd(24)} → ${shared.join(', ')}`);
  });
}
