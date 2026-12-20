/* Welt-Kochbuch – Offline-Web-App ohne Abhängigkeiten.
 * Daten: window.KB (aus data.js, von tools/build.mjs erzeugt)
 * Zustand: localStorage (nur auf diesem Gerät)
 */
(() => {
  'use strict';

  const KB = window.KB;
  const STORE_KEY = 'weltkochbuch.v1';
  const CAT_ORDER = ['gemuese', 'kraeuter', 'fleisch', 'fisch', 'kuehl', 'brot', 'trocken', 'konserven', 'asia', 'gewuerze', 'backen', 'tk', 'getraenke'];
  const REGIONS = ['Europa', 'Naher Osten & Nordafrika', 'Afrika', 'Südasien & Zentralasien', 'Ostasien', 'Südostasien', 'Nordamerika & Karibik', 'Südamerika', 'Ozeanien'];
  const FILTER_TAGS = ['vegetarisch', 'schnell', 'scharf', 'Fisch', 'Suppe', 'Eintopf', 'Curry', 'Ofen', 'Streetfood'];
  const DIFF = ['', 'einfach', 'mittel', 'anspruchsvoll'];

  // ---------- Index ----------
  const recipes = new Map();      // id -> { r, c }
  const countries = new Map();    // id -> country
  const keyUse = new Map();       // Zutat -> Set(rezeptIds)
  for (const c of KB.countries) {
    countries.set(c.id, c);
    for (const r of c.recipes) {
      recipes.set(r.id, { r, c });
      for (const i of r.ingredients) {
        if (!keyUse.has(i.key)) keyUse.set(i.key, new Set());
        keyUse.get(i.key).add(r.id);
      }
    }
  }
  const ing = (key) => KB.ingredients[key] || [key, 'trocken', 'vorrat'];
  const kind = (key) => ing(key)[2];
  const freshOf = (r) => new Set(r.ingredients.map((i) => i.key).filter((k) => kind(k) === 'frisch'));
  const specialOf = (r) => new Set(r.ingredients.map((i) => i.key).filter((k) => kind(k) === 'vorrat'));

  // ---------- Zustand ----------
  const defaults = () => ({ cooked: {}, shop: { recipes: {}, checked: {}, extra: [] }, pick: null, skipped: [], servings: {}, hideInstall: false });
  let S;
  try { S = Object.assign(defaults(), JSON.parse(localStorage.getItem(STORE_KEY) || '{}')); } catch { S = defaults(); }
  S.shop = Object.assign(defaults().shop, S.shop);
  const save = () => { localStorage.setItem(STORE_KEY, JSON.stringify(S)); updateBadge(); };
  // Häkchen beim Kochen (nur für diese Sitzung)
  const session = { ings: {}, steps: {}, query: '', tags: new Set(), scroll: {} };

  // ---------- Hilfsfunktionen ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const today = () => toISO(new Date());
  function toISO(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
  function parseISO(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
  const fmtDateLong = (s) => parseISO(s).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
  const fmtTime = (m) => {
    if (m >= 1440) { const d = Math.round(m / 720) / 2; return `${String(d).replace('.', ',')} ${d === 1 ? 'Tag' : 'Tage'}`; }
    if (m >= 60) return `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}`;
    return `${m} min`;
  };
  const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');

  const FRACS = [[0, ''], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾'], [1, '']];
  function fmtNum(x) {
    if (x >= 10) return String(Math.round(x));
    const whole = Math.floor(x);
    const frac = x - whole;
    let best = FRACS[0];
    for (const f of FRACS) if (Math.abs(f[0] - frac) < Math.abs(best[0] - frac)) best = f;
    const w = best[0] === 1 ? whole + 1 : whole;
    if (!best[1]) return String(w || (x > 0 ? '¼' : '0'));
    return (w ? w : '') + best[1];
  }
  function fmtAmount(amount, unit) {
    if (amount === null || amount === undefined) return unit ? unit : '';
    if (unit === 'g' || unit === 'ml') {
      if (amount >= 1000) return `${(Math.round(amount / 100) / 10).toLocaleString('de-DE')} ${unit === 'g' ? 'kg' : 'l'}`;
      const r = amount >= 100 ? Math.round(amount / 10) * 10 : amount >= 30 ? Math.round(amount / 5) * 5 : Math.max(1, Math.round(amount));
      return `${r} ${unit}`;
    }
    return `${fmtNum(amount)}${unit ? ' ' + unit : ''}`;
  }

  function toast(msg, ms = 2200) {
    const t = $('#toast');
    t.innerHTML = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), ms);
  }

  // Fortschritt
  const isCooked = (rid) => !!S.cooked[rid];
  const countryDone = (c) => c.recipes.some((r) => r.type === 'main' && isCooked(r.id));
  function dots(c) {
    return `<span class="dots">${c.recipes.map((r) => `<i class="${isCooked(r.id) ? 'on' : ''} ${r.type === 'dessert' ? 'dessert' : ''}"></i>`).join('')}</span>`;
  }
  const diffDots = (d) => '●'.repeat(d) + '○'.repeat(3 - d);

  // Resteverwertung: Rezepte, die möglichst viele der gegebenen frischen Zutaten nutzen
  function reuseSuggestions(keys, exclude = new Set(), limit = 5) {
    const scores = new Map();
    for (const k of keys) {
      for (const rid of keyUse.get(k) || []) {
        if (exclude.has(rid)) continue;
        if (!scores.has(rid)) scores.set(rid, []);
        scores.get(rid).push(k);
      }
    }
    return [...scores.entries()]
      .map(([rid, shared]) => ({ rid, shared, cooked: isCooked(rid) }))
      .sort((a, b) => b.shared.length - a.shared.length || a.cooked - b.cooked || recipes.get(a.rid).r.time - recipes.get(b.rid).r.time)
      .slice(0, limit);
  }
  function suggestionList(list) {
    if (!list.length) return '<p class="muted small">Keine passenden Rezepte gefunden.</p>';
    return `<div class="list">${list.map(({ rid, shared }) => {
      const { r, c } = recipes.get(rid);
      return `<a class="item ${isCooked(rid) ? 'done' : ''}" href="#/rezept/${rid}">
        <span class="flag">${c.flag}</span>
        <span class="grow"><div class="title">${esc(r.title)}</div>
        <div class="chips" style="margin-top:.25rem">${shared.map((k) => `<span class="chip ok">${esc(ing(k)[0])}</span>`).join('')}</div></span>
        <span class="chev">›</span></a>`;
    }).join('')}</div>`;
  }

  // ---------- Plan ----------
  // Reihenfolge: berechneter Plan, übersprungene Länder ans Ende
  function planOrder() {
    const skipped = S.skipped.filter((id) => countries.has(id));
    return [...KB.plan.filter((id) => !skipped.includes(id)), ...skipped];
  }
  // Das aktuelle Land: selbst gewählt, sonst das erste noch nicht bereiste im Plan
  function currentCountry() {
    if (S.pick && countries.has(S.pick) && !countryDone(countries.get(S.pick))) return countries.get(S.pick);
    const id = planOrder().find((cid) => !countryDone(countries.get(cid)));
    return id ? countries.get(id) : null;
  }
  function daysSinceLastCook() {
    const dates = Object.values(S.cooked).map((v) => v.date).sort();
    return dates.length ? Math.round((parseISO(today()) - parseISO(dates[dates.length - 1])) / 864e5) : null;
  }
  function sharedFresh(aId, bId) {
    const fa = new Set(), fb = new Set();
    for (const r of countries.get(aId).recipes) if (r.type === 'main') freshOf(r).forEach((k) => fa.add(k));
    for (const r of countries.get(bId).recipes) if (r.type === 'main') freshOf(r).forEach((k) => fb.add(k));
    return [...fa].filter((k) => fb.has(k));
  }

  // ---------- Einkaufsliste ----------
  function shopLines() {
    const lines = new Map(); // key -> { key, parts: Map(unit -> amount|null), from: Set }
    for (const [rid, servings] of Object.entries(S.shop.recipes)) {
      const e = recipes.get(rid);
      if (!e) continue;
      const f = servings / e.r.servings;
      for (const i of e.r.ingredients) {
        if (!lines.has(i.key)) lines.set(i.key, { key: i.key, parts: new Map(), from: new Set() });
        const L = lines.get(i.key);
        L.from.add(rid);
        const unit = i.unit || '';
        if (i.amount === null) { if (!L.parts.has(unit)) L.parts.set(unit, null); }
        else L.parts.set(unit, (L.parts.get(unit) || 0) + i.amount * f);
      }
    }
    return [...lines.values()];
  }
  function lineText(L) {
    const parts = [...L.parts.entries()].filter(([, a]) => a !== null).map(([u, a]) => fmtAmount(a, u));
    return parts.length ? parts.join(' + ') : 'nach Bedarf';
  }
  function shopCount() {
    const lines = shopLines().filter((L) => kind(L.key) !== 'basis' && !S.shop.checked[L.key]);
    return lines.length + S.shop.extra.filter((x) => !x.checked).length;
  }
  function updateBadge() {
    const b = $('#shopBadge');
    if (!b) return;
    const n = shopCount();
    b.hidden = !n;
    b.textContent = n;
  }
  function toggleShop(rid, servings) {
    if (S.shop.recipes[rid]) {
      delete S.shop.recipes[rid];
      toast('Von der Einkaufsliste entfernt');
    } else {
      S.shop.recipes[rid] = servings;
      toast('🛒 Auf der Einkaufsliste');
    }
    save();
  }

  // ---------- Views ----------
  const view = $('#view');
  function setTitle(t, back) {
    $('#title').textContent = t;
    $('#back').hidden = !back;
    document.title = t === 'Welt-Kochbuch' ? t : `${t} · Welt-Kochbuch`;
  }

  function viewHome() {
    setTitle('Welt-Kochbuch', false);
    const total = KB.countries.length;
    const nCountries = KB.countries.filter(countryDone).length;
    const nRecipes = [...recipes.keys()].filter(isCooked).length;
    let h = '';

    if (!isStandalone() && !S.hideInstall) {
      h += `<div class="card install"><div class="row between"><b>📲 Als App installieren</b><button class="btn subtle sm" data-act="hide-install">Ausblenden</button></div>
        <p class="small">${installHint()}</p>${deferredPrompt ? '<button class="btn block" data-act="install">Jetzt installieren</button>' : ''}</div>`;
    }

    const cur = currentCountry();
    if (cur) {
      const c = cur;
      const since = daysSinceLastCook();
      const station = nCountries + 1;
      h += `<div class="card hero">
        <div class="row between"><span class="eyebrow">${nCountries ? `Station ${station} von ${total}` : 'Deine erste Station'}</span>${S.pick === c.id ? '<span class="chip glass">selbst gewählt</span>' : ''}</div>
        <a href="#/land/${c.id}" class="row hero-head"><span class="flag big">${c.flag}</span><span class="grow"><div class="hero-title">${esc(c.name)}</div><div class="hero-sub">${esc(c.region)}</div></span><span class="chev">›</span></a>
        <p class="hero-sub">Such dir eins der Gerichte aus. Sobald du ein Hauptgericht abhakst, geht die Reise weiter.</p>
        <div class="list">${c.recipes.map((r) => recipeItem(r, c, true)).join('')}</div>
        <div class="btns"><a class="btn glass sm" href="#/laender">Anderes Land wählen</a><button class="btn glass sm" data-act="skip" data-id="${c.id}">Überspringen</button></div>
        ${since !== null && since >= 7 ? `<p class="hero-sub small">⏰ Dein letztes Gericht ist ${since} Tage her. Zeit für ${esc(c.name)}!</p>` : ''}
      </div>`;
    } else {
      h += `<div class="card hero"><div class="hero-title">🎉 Weltreise geschafft!</div>
        <p class="hero-sub">Du hast aus allen ${total} Ländern gekocht. Jetzt kannst du frei wählen: Probier die übrigen Gerichte oder die Nachtische, oder lass dir ein Zufallsgericht vorschlagen.</p>
        <div class="btns"><a class="btn" href="#/zufall">🎲 Zufallsgericht</a><a class="btn glass" href="#/laender">Länder</a></div></div>`;
    }

    h += `<div class="card"><div class="row between"><b>Fortschritt</b><span class="muted small">${nRecipes} von ${recipes.size} Rezepten</span></div>
      <div style="margin:.7rem 0 .4rem" class="progress"><div style="width:${(nCountries / total) * 100}%"></div></div>
      <div class="small">${nCountries} von ${total} Ländern bereist${nCountries ? ' 🎉' : ''}</div></div>`;

    // Reste verwerten
    const recent = Object.entries(S.cooked).filter(([, v]) => (Date.now() - parseISO(v.date)) / 864e5 <= 7).map(([rid]) => rid);
    const src = new Set([...recent, ...Object.keys(S.shop.recipes)].filter((rid) => recipes.has(rid)));
    if (src.size) {
      const keys = new Set();
      src.forEach((rid) => freshOf(recipes.get(rid).r).forEach((k) => keys.add(k)));
      const sugg = reuseSuggestions(keys, src, 4).filter((s) => s.shared.length >= 2);
      if (sugg.length) {
        h += `<h2>♻️ Reste verwerten</h2><p class="small muted">Passend zu dem, was du gerade gekocht hast oder einkaufen willst:</p>${suggestionList(sugg)}`;
      }
    }

    const log = Object.entries(S.cooked).sort((a, b) => b[1].date.localeCompare(a[1].date));
    if (log.length) {
      h += `<h2>Zuletzt gekocht</h2><div class="list">${log.slice(0, 3).map(([rid, v]) => {
        const e = recipes.get(rid); if (!e) return '';
        return `<a class="item done" href="#/rezept/${rid}"><span class="flag">${e.c.flag}</span><span class="grow"><div class="title">${esc(e.r.title)}</div><div class="sub">${fmtDateLong(v.date)}${v.rating ? ' · ' + '★'.repeat(v.rating) : ''}</div></span><span class="chev">›</span></a>`;
      }).join('')}</div>${log.length > 3 ? '<p><a class="small" style="color:var(--accent)" href="#/tagebuch">Ganzes Kochtagebuch ›</a></p>' : ''}`;
    }

    h += `<hr><div class="btns"><a class="btn subtle" href="#/zufall">🎲 Zufallsgericht</a><a class="btn subtle" href="#/mehr">⚙️ Backup & Hilfe</a></div>`;
    view.innerHTML = h;
  }

  function recipeItem(r, c, compact) {
    const cooked = S.cooked[r.id];
    return `<a class="item ${cooked ? 'done' : ''}" href="#/rezept/${r.id}">
      ${compact ? `<span style="font-size:1.3rem">${r.type === 'dessert' ? '🍰' : '🍲'}</span>` : `<span class="flag">${c.flag}</span>`}
      <span class="grow"><div class="title">${esc(r.title)}${cooked ? ' ✅' : ''}</div>
      <div class="sub">${r.type === 'dessert' ? 'Nachtisch · ' : ''}${fmtTime(r.time)} · ${DIFF[r.difficulty]}${compact ? '' : ' · ' + esc(c.name)}</div></span>
      <span class="chev">›</span></a>`;
  }

  function viewCountries() {
    setTitle('Länder', false);
    const q = session.query;
    let h = `<div class="search"><input type="search" id="q" placeholder="Land, Gericht oder Zutat suchen …" value="${esc(q)}" autocomplete="off">
      <div class="chips" style="margin-top:.5rem">${FILTER_TAGS.map((t) => `<button class="chip ${session.tags.has(t) ? 'sel' : 'out'}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div></div><div id="results"></div>`;
    view.innerHTML = h;
    const input = $('#q');
    input.addEventListener('input', () => { session.query = input.value; renderResults(); });
    renderResults();
  }
  function renderResults() {
    const out = $('#results');
    const q = norm(session.query.trim());
    const tags = [...session.tags];
    if (!q && !tags.length) {
      let h = '';
      for (const reg of REGIONS) {
        const cs = KB.countries.filter((c) => c.region === reg);
        if (!cs.length) continue;
        h += `<h2>${esc(reg)}</h2><div class="grid">${cs.map((c) => `<a class="ctile" href="#/land/${c.id}">
          <span class="flag">${c.flag}</span><span class="name">${esc(c.name)}</span>${dots(c)}</a>`).join('')}</div>`;
      }
      out.innerHTML = h;
      return;
    }
    const matchC = q ? KB.countries.filter((c) => norm(c.name).includes(q)) : [];
    const matchR = [];
    for (const { r, c } of recipes.values()) {
      if (tags.some((t) => !r.tags.includes(t))) continue;
      if (q) {
        const hay = norm([r.title, r.local, c.name, r.desc, ...r.ingredients.map((i) => ing(i.key)[0])].join(' '));
        if (!q.split(/\s+/).every((w) => hay.includes(w))) continue;
      }
      matchR.push({ r, c });
    }
    let h = '';
    if (matchC.length) h += `<h2>Länder</h2><div class="grid">${matchC.map((c) => `<a class="ctile" href="#/land/${c.id}"><span class="flag">${c.flag}</span><span class="name">${esc(c.name)}</span>${dots(c)}</a>`).join('')}</div>`;
    h += `<h2>Rezepte <span class="muted small">(${matchR.length})</span></h2>`;
    h += matchR.length ? `<div class="list">${matchR.slice(0, 80).map(({ r, c }) => recipeItem(r, c, false)).join('')}</div>` : '<div class="empty">Nichts gefunden.</div>';
    out.innerHTML = h;
  }

  function viewCountry(id) {
    const c = countries.get(id);
    if (!c) return notFound();
    setTitle(c.name, true);
    const cur = currentCountry();
    const done = countryDone(c);
    let h = `<div class="row" style="margin-top:.8rem"><span class="flag big">${c.flag}</span><span class="grow"><div class="page-title">${esc(c.name)}</div><div class="muted small">${esc(c.region)}</div></span>${dots(c)}</div>
      ${done ? '<div class="note-box ok">✅ Bereist! Du hast hier schon ein Hauptgericht gekocht.</div>'
        : cur && cur.id === c.id ? '<div class="note-box ok">📍 Das ist gerade dein aktuelles Land.</div>'
        : `<button class="btn block" data-act="pick" data-id="${c.id}" style="margin:.6rem 0">📍 Als nächstes Land wählen</button>`}
      <p>${esc(c.intro)}</p>
      <h2>Hauptgerichte</h2><div class="list">${c.recipes.filter((r) => r.type === 'main').map((r) => recipeItem(r, c, true)).join('')}</div>
      <h2>Nachtisch</h2><div class="list">${c.recipes.filter((r) => r.type === 'dessert').map((r) => recipeItem(r, c, true)).join('')}</div>`;
    view.innerHTML = h;
  }

  function viewRecipe(id) {
    const e = recipes.get(id);
    if (!e) return notFound();
    const { r, c } = e;
    setTitle(r.title, true);
    queueMicrotask(updCookTop);
    const servings = S.shop.recipes[id] || S.servings[id] || r.servings;
    const f = servings / r.servings;
    const checkedI = session.ings[id] || (session.ings[id] = new Set());
    const checkedS = session.steps[id] || (session.steps[id] = new Set());
    const cooked = S.cooked[id];
    const onList = !!S.shop.recipes[id];

    let ingHtml = '';
    let lastGroup = null;
    r.ingredients.forEach((i, idx) => {
      if (i.group && i.group !== lastGroup) ingHtml += `<li class="grp">${esc(i.group)}</li>`;
      lastGroup = i.group || null;
      const others = (keyUse.get(i.key)?.size || 1) - 1;
      const k = kind(i.key);
      const also = (k === 'frisch' || k === 'vorrat') && others > 0 ? `<span class="also">♻️ ${others}</span>` : '';
      ingHtml += `<li data-ing="${idx}" class="${checkedI.has(idx) ? 'checked' : ''}">
        <span class="amt">${i.amount === null ? '' : esc(fmtAmount(i.amount * f, i.unit))}</span>
        <span class="grow">${esc(ing(i.key)[0])}${i.note ? ` <span class="note">(${esc(i.note)})</span>` : ''}${i.amount === null ? ' <span class="note">nach Geschmack</span>' : ''}</span>${also}</li>`;
    });

    const fresh = freshOf(r);
    const special = [...specialOf(r)].filter((k) => (keyUse.get(k)?.size || 0) > 1);
    const sugg = reuseSuggestions(fresh, new Set([id]), 5);

    let h = `<div style="margin-top:.8rem"><a class="muted small" href="#/land/${c.id}">${c.flag} ${esc(c.name)} · ${r.type === 'dessert' ? 'Nachtisch' : 'Hauptgericht'}</a></div>
      <div style="font-size:1.45rem;font-weight:700;line-height:1.2;margin-top:.2rem">${esc(r.title)}</div>
      ${r.local ? `<div class="local">${esc(r.local)}</div>` : ''}
      <p>${esc(r.desc)}</p>
      <div class="meta"><span>⏱ ${fmtTime(r.time)}</span>${r.active && r.active !== r.time ? `<span>🔪 ${fmtTime(r.active)} aktiv</span>` : ''}<span title="Schwierigkeit">${diffDots(r.difficulty)} ${DIFF[r.difficulty]}</span></div>
      <div class="chips">${r.tags.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div>
      ${cooked ? `<div class="note-box ok">✅ Gekocht am ${fmtDateLong(cooked.date)}${cooked.rating ? ' · ' + '★'.repeat(cooked.rating) : ''}</div>` : ''}

      <div class="row between" style="margin-top:1.2rem"><h2 style="margin:0">Zutaten</h2>
        <div class="stepper"><button data-act="serv" data-d="-1" aria-label="Weniger Portionen">−</button><span>${servings} ${servings === 1 ? 'Portion' : 'Portionen'}</span><button data-act="serv" data-d="1" aria-label="Mehr Portionen">+</button></div></div>
      <ul class="ings card" style="padding:.3rem .8rem">${ingHtml}</ul>
      <p class="small muted">Antippen zum Abhaken · ♻️ = kommt auch in anderen Rezepten vor</p>
      <div class="btns no-print">
        <button class="btn ${onList ? 'ghost' : ''}" data-act="shop">${onList ? '✓ Auf der Einkaufsliste' : '🛒 Auf die Einkaufsliste'}</button>
        <button class="btn subtle" data-act="wake" id="wakeBtn">${wakeLock ? '🔆 Bildschirm bleibt an' : '🔅 Bildschirm anlassen'}</button>
      </div>

      <h2>Zubereitung</h2>
      <ol class="steps">${r.steps.map((s, idx) => `<li data-step="${idx}" class="${checkedS.has(idx) ? 'done' : ''}">${esc(s)}</li>`).join('')}</ol>
      ${r.tip ? `<div class="note-box">💡 ${esc(r.tip)}</div>` : ''}
      ${r.substitutes?.length ? `<h3>Ersatz & Bezugsquellen</h3><ul class="small">${r.substitutes.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}

      <h2>♻️ Reste weiterverwenden</h2>
      <p class="small muted">Diese Rezepte nutzen dieselben frischen Zutaten:</p>
      ${suggestionList(sugg)}
      ${special.length ? `<h3>Spezialzutaten, die sich lohnen</h3><p class="small muted">Einmal gekauft, auch hier verwendbar:</p>
        <div class="list">${special.map((k) => `<a class="item" href="#/zutat/${encodeURIComponent(k)}"><span class="grow"><div class="title">${esc(ing(k)[0])}</div><div class="sub">in ${keyUse.get(k).size - 1} weiteren Rezepten</div></span><span class="chev">›</span></a>`).join('')}</div>` : ''}

      <h2>${cooked ? 'Deine Notizen' : 'Fertig?'}</h2>
      <div class="card">
        ${cooked ? `<div class="row between"><span>Bewertung</span><div class="stars">${[1, 2, 3, 4, 5].map((n) => `<button data-act="rate" data-n="${n}" class="${cooked.rating >= n ? 'on' : ''}" aria-label="${n} Sterne">★</button>`).join('')}</div></div>
          <textarea id="note" placeholder="Was würdest du nächstes Mal anders machen?">${esc(cooked.note || '')}</textarea>
          <div class="btns"><button class="btn subtle sm" data-act="uncook">Als nicht gekocht markieren</button></div>`
          : `<button class="btn ok block" data-act="cook">✅ Als gekocht markieren</button>`}
      </div>`;
    view.innerHTML = h;

    view.querySelectorAll('[data-ing]').forEach((li) => li.addEventListener('click', () => {
      const n = +li.dataset.ing;
      checkedI.has(n) ? checkedI.delete(n) : checkedI.add(n);
      li.classList.toggle('checked');
    }));
    view.querySelectorAll('[data-step]').forEach((li) => li.addEventListener('click', () => {
      const n = +li.dataset.step;
      checkedS.has(n) ? checkedS.delete(n) : checkedS.add(n);
      li.classList.toggle('done');
    }));
    const note = $('#note');
    if (note) note.addEventListener('input', () => { S.cooked[id].note = note.value; save(); });
  }

  function viewIngredient(key) {
    const [name, cat, k] = ing(key);
    setTitle(name, true);
    const list = [...(keyUse.get(key) || [])].map((rid) => recipes.get(rid));
    view.innerHTML = `<div style="margin-top:.8rem;font-size:1.4rem;font-weight:700">${esc(name)}</div>
      <p class="muted small">${esc(KB.categories[cat] || '')} · ${k === 'frisch' ? 'frisch – bald verbrauchen' : k === 'vorrat' ? 'lange haltbar' : 'Grundzutat'}</p>
      <h2>Kommt vor in ${list.length} Rezepten</h2><div class="list">${list.map(({ r, c }) => recipeItem(r, c, false)).join('')}</div>`;
  }

  function viewShop() {
    setTitle('Einkaufsliste', false);
    const rids = Object.keys(S.shop.recipes).filter((rid) => recipes.has(rid));
    if (!rids.length && !S.shop.extra.length) {
      view.innerHTML = `<div class="empty"><div class="big">🛒</div><p>Deine Einkaufsliste ist leer.</p><p class="small">Öffne ein Rezept und tippe auf „Auf die Einkaufsliste“. Gleiche Zutaten aus mehreren Rezepten werden automatisch zusammengerechnet.</p><a class="btn" href="#/laender">Rezepte ansehen</a></div>
        ${extraForm()}`;
      bindExtraForm();
      return;
    }
    const lines = shopLines();
    const main = lines.filter((L) => kind(L.key) !== 'basis');
    const basis = lines.filter((L) => kind(L.key) === 'basis');
    const byCat = new Map();
    for (const L of main) {
      const cat = ing(L.key)[1];
      if (!byCat.has(cat)) byCat.set(cat, []);
      byCat.get(cat).push(L);
    }
    const lineLi = (L) => `<li class="item ${S.shop.checked[L.key] ? 'checked' : ''}" data-key="${esc(L.key)}" style="cursor:pointer">
      <span class="box">${S.shop.checked[L.key] ? '✓' : ''}</span>
      <span class="grow"><div><b>${esc(ing(L.key)[0])}</b> <span class="muted">${esc(lineText(L))}</span></div>
      ${rids.length > 1 ? `<div class="src">${[...L.from].map((rid) => esc(recipes.get(rid).r.title)).join(' · ')}</div>` : ''}</span></li>`;

    let h = `<h2>Für diese Rezepte</h2><div class="list">${rids.map((rid) => {
      const { r, c } = recipes.get(rid);
      return `<div class="item"><span class="flag">${c.flag}</span><a class="grow" href="#/rezept/${rid}"><div class="title">${esc(r.title)}</div><div class="sub">${S.shop.recipes[rid]} Portionen</div></a>
        <button class="btn subtle sm" data-act="unshop" data-rid="${rid}" aria-label="Entfernen">✕</button></div>`;
    }).join('')}</div>`;

    // Was kann ich mit diesem Einkauf noch kochen?
    const keys = new Set(main.filter((L) => kind(L.key) === 'frisch').map((L) => L.key));
    const sugg = reuseSuggestions(keys, new Set(rids), 3).filter((s) => s.shared.length >= 2);
    if (sugg.length) h += `<div class="note-box ok" style="margin-top:1rem">♻️ <b>Tipp:</b> Mit diesem Einkauf passt auch noch:</div>${suggestionList(sugg)}`;

    h += `<div class="btns"><button class="btn subtle" data-act="share">📤 Teilen / Kopieren</button><button class="btn subtle" data-act="clear-shop">🗑 Liste leeren</button></div>`;
    for (const cat of CAT_ORDER) {
      const ls = byCat.get(cat);
      if (!ls) continue;
      ls.sort((a, b) => ing(a.key)[0].localeCompare(ing(b.key)[0], 'de'));
      h += `<div class="shop-cat"><h3>${esc(KB.categories[cat])}</h3><ul class="list shop" style="list-style:none;padding:0;margin:0">${ls.map(lineLi).join('')}</ul></div>`;
    }
    if (S.shop.extra.length) {
      h += `<div class="shop-cat"><h3>Eigene Artikel</h3><ul class="list shop" style="list-style:none;padding:0;margin:0">${S.shop.extra.map((x, i) => `<li class="item ${x.checked ? 'checked' : ''}" data-extra="${i}" style="cursor:pointer"><span class="box">${x.checked ? '✓' : ''}</span><span class="grow">${esc(x.text)}</span><button class="btn subtle sm" data-act="del-extra" data-i="${i}">✕</button></li>`).join('')}</ul></div>`;
    }
    if (basis.length) {
      h += `<details class="basis"><summary>Grundzutaten, die du vermutlich zu Hause hast (${basis.length})</summary><ul class="list shop" style="list-style:none;padding:0;margin:0">${basis.map(lineLi).join('')}</ul></details>`;
    }
    h += extraForm();
    view.innerHTML = h;

    view.querySelectorAll('li[data-key]').forEach((li) => li.addEventListener('click', () => {
      const k = li.dataset.key;
      if (S.shop.checked[k]) delete S.shop.checked[k]; else S.shop.checked[k] = true;
      save();
      li.classList.toggle('checked');
      $('.box', li).textContent = S.shop.checked[k] ? '✓' : '';
    }));
    view.querySelectorAll('li[data-extra]').forEach((li) => li.addEventListener('click', (ev) => {
      if (ev.target.closest('button')) return;
      const x = S.shop.extra[+li.dataset.extra];
      x.checked = !x.checked;
      save();
      li.classList.toggle('checked');
      $('.box', li).textContent = x.checked ? '✓' : '';
    }));
    bindExtraForm();
  }
  const extraForm = () => `<form id="extraForm" class="row" style="margin-top:1rem"><input type="text" id="extraText" placeholder="Eigenen Artikel hinzufügen …"><button class="btn" type="submit">+</button></form>`;
  function bindExtraForm() {
    $('#extraForm').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const t = $('#extraText').value.trim();
      if (!t) return;
      S.shop.extra.push({ text: t, checked: false });
      save();
      viewShop();
    });
  }
  function shopAsText() {
    const lines = shopLines().filter((L) => kind(L.key) !== 'basis' && !S.shop.checked[L.key]);
    const byCat = new Map();
    for (const L of lines) { const cat = ing(L.key)[1]; if (!byCat.has(cat)) byCat.set(cat, []); byCat.get(cat).push(L); }
    let t = '🛒 Einkaufsliste\n';
    t += Object.keys(S.shop.recipes).map((rid) => recipes.get(rid)?.r.title).filter(Boolean).map((x) => `(${x})`).join(' ') + '\n';
    for (const cat of CAT_ORDER) {
      if (!byCat.has(cat)) continue;
      t += `\n${KB.categories[cat]}:\n` + byCat.get(cat).map((L) => `☐ ${ing(L.key)[0]} – ${lineText(L)}`).join('\n') + '\n';
    }
    const ex = S.shop.extra.filter((x) => !x.checked);
    if (ex.length) t += '\nSonstiges:\n' + ex.map((x) => `☐ ${x.text}`).join('\n') + '\n';
    return t;
  }

  function viewPlan() {
    setTitle('Deine Weltreise', false);
    const cur = currentCountry();
    const order = planOrder();
    const nDone = KB.countries.filter(countryDone).length;
    let h = `<div class="card"><div class="row between"><b>${nDone} von ${order.length} Ländern bereist</b></div>
      <div class="progress" style="margin:.6rem 0"><div style="width:${(nDone / order.length) * 100}%"></div></div>
      <p class="small muted">Sobald du ein Hauptgericht eines Landes abhakst, ist das nächste Land dran. Die Reihenfolge ist so gewählt, dass frische Reste (z. B. Koriander, Limetten, Joghurt) im nächsten Land wieder gebraucht werden und sich die Weltregionen abwechseln. Du kannst jederzeit ein anderes Land wählen oder eins überspringen.</p></div><div class="list">`;
    order.forEach((cid, i) => {
      const c = countries.get(cid);
      const done = countryDone(c);
      const skipped = S.skipped.includes(cid);
      h += `<a class="item week ${cur && cur.id === cid ? 'now' : ''} ${done ? 'done' : ''}" href="#/land/${cid}" id="st-${cid}">
        <span class="wk"><b>${i + 1}</b></span><span class="flag">${c.flag}</span>
        <span class="grow"><div class="title">${esc(c.name)}${done ? ' ✅' : cur && cur.id === cid ? ' <span class="chip ok">jetzt</span>' : ''}${skipped && !done ? ' <span class="chip out">übersprungen</span>' : ''}</div><div class="sub">${esc(c.recipes.filter((r) => r.type === 'main').map((r) => r.title).join(' · '))}</div></span></a>`;
      const next = order[i + 1];
      if (next) {
        const sh = sharedFresh(cid, next);
        if (sh.length) h += `<div class="carry">↓ weiterverwenden: ${sh.slice(0, 5).map((k) => esc(ing(k)[0])).join(', ')}</div>`;
      }
    });
    h += '</div>';
    view.innerHTML = h;
    if (cur && !session.scroll[location.hash]) setTimeout(() => $('#st-' + cur.id)?.scrollIntoView({ block: 'center' }), 50);
  }

  function viewLog() {
    setTitle('Kochtagebuch', true);
    const log = Object.entries(S.cooked).filter(([rid]) => recipes.has(rid)).sort((a, b) => b[1].date.localeCompare(a[1].date));
    view.innerHTML = log.length ? `<div class="list" style="margin-top:.8rem">${log.map(([rid, v]) => {
      const { r, c } = recipes.get(rid);
      return `<a class="item done" href="#/rezept/${rid}"><span class="flag">${c.flag}</span><span class="grow"><div class="title">${esc(r.title)}</div><div class="sub">${fmtDateLong(v.date)}${v.rating ? ' · ' + '★'.repeat(v.rating) : ''}${v.note ? ' · ' + esc(v.note.slice(0, 60)) : ''}</div></span><span class="chev">›</span></a>`;
    }).join('')}</div>` : '<div class="empty">Noch nichts gekocht.</div>';
  }

  function viewRandom() {
    const pool = [...recipes.values()].filter(({ r }) => r.type === 'main' && !isCooked(r.id));
    const pick = (pool.length ? pool : [...recipes.values()])[Math.floor(Math.random() * (pool.length || recipes.size))];
    location.replace('#/rezept/' + pick.r.id);
  }

  function viewMore() {
    setTitle('Backup & Hilfe', true);
    const n = Object.keys(S.cooked).length;
    view.innerHTML = `
      <h2>📲 Als App nutzen</h2><div class="card small">${installHint()}<p>Danach funktioniert alles <b>offline</b>. Deine Daten (gekochte Gerichte, Notizen, Einkaufsliste) bleiben nur auf diesem Gerät.</p></div>
      <h2>💾 Backup</h2><div class="card"><p class="small">Sichere deinen Fortschritt (${n} gekochte Gerichte, Notizen, Plan, Einkaufsliste) als Datei, z. B. vor einem Handywechsel.</p>
        <div class="btns"><button class="btn" data-act="export">Backup speichern</button><label class="btn ghost" style="cursor:pointer">Backup laden<input type="file" id="importFile" accept="application/json,.json" hidden></label></div></div>
      <h2>ℹ️ Über</h2><div class="card small"><p>${KB.countries.length} Länder · ${recipes.size} Rezepte · ${Object.keys(KB.ingredients).length} Zutaten</p><p class="muted">Datenstand ${esc(KB.built)}</p></div>
      <h2>Zurücksetzen</h2><div class="btns"><button class="btn subtle" data-act="reset">Alle meine Daten löschen</button></div>`;
    $('#importFile').addEventListener('change', async (ev) => {
      const file = ev.target.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!data || typeof data !== 'object' || !data.cooked) throw new Error('format');
        if (!confirm('Backup laden? Dein aktueller Stand auf diesem Gerät wird ersetzt.')) return;
        S = Object.assign(defaults(), data);
        S.shop = Object.assign(defaults().shop, S.shop);
        save();
        toast('Backup geladen ✓');
        viewMore();
      } catch { toast('Diese Datei ist kein gültiges Backup.'); }
    });
  }

  function notFound() { setTitle('Nicht gefunden', true); view.innerHTML = '<div class="empty">Diese Seite gibt es nicht.</div>'; }

  // ---------- Aktionen ----------
  view.addEventListener('click', async (ev) => {
    const tagBtn = ev.target.closest('[data-tag]');
    if (tagBtn) {
      const t = tagBtn.dataset.tag;
      session.tags.has(t) ? session.tags.delete(t) : session.tags.add(t);
      tagBtn.classList.toggle('sel'); tagBtn.classList.toggle('out');
      renderResults();
      return;
    }
    const el = ev.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    const rid = route().arg;
    switch (act) {
      case 'serv': {
        const e = recipes.get(rid);
        const cur = S.shop.recipes[rid] || S.servings[rid] || e.r.servings;
        const next = Math.max(1, Math.min(20, cur + +el.dataset.d));
        S.servings[rid] = next;
        if (S.shop.recipes[rid]) S.shop.recipes[rid] = next;
        save(); keepScroll(() => viewRecipe(rid));
        break;
      }
      case 'shop': {
        const e = recipes.get(rid);
        toggleShop(rid, S.servings[rid] || e.r.servings);
        keepScroll(() => viewRecipe(rid));
        break;
      }
      case 'unshop': delete S.shop.recipes[el.dataset.rid]; save(); viewShop(); break;
      case 'clear-shop':
        if (confirm('Einkaufsliste komplett leeren?')) { S.shop = defaults().shop; save(); viewShop(); }
        break;
      case 'del-extra': S.shop.extra.splice(+el.dataset.i, 1); save(); viewShop(); break;
      case 'share': {
        const text = shopAsText();
        try {
          if (navigator.share) await navigator.share({ title: 'Einkaufsliste', text });
          else { await navigator.clipboard.writeText(text); toast('In die Zwischenablage kopiert'); }
        } catch (e) { if (e.name !== 'AbortError') { try { await navigator.clipboard.writeText(text); toast('In die Zwischenablage kopiert'); } catch { toast('Teilen nicht möglich'); } } }
        break;
      }
      case 'cook': markCooked(rid); break;
      case 'uncook': unmarkCooked(rid); break;
      case 'rate': S.cooked[rid].rating = +el.dataset.n; save(); keepScroll(() => viewRecipe(rid)); break;
      case 'wake': await toggleWake(); break;
      case 'pick':
        S.pick = el.dataset.id;
        S.skipped = S.skipped.filter((x) => x !== S.pick);
        save(); toast(`📍 ${esc(countries.get(S.pick).name)} ist jetzt dein aktuelles Land`); location.hash = '#/';
        break;
      case 'skip': {
        const id = el.dataset.id;
        S.skipped = [...S.skipped.filter((x) => x !== id), id];
        if (S.pick === id) S.pick = null;
        save(); render();
        toast(`${esc(countries.get(id).name)} kommt später nochmal`);
        break;
      }
      case 'hide-install': S.hideInstall = true; save(); render(); break;
      case 'install':
        if (deferredPrompt) { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; render(); }
        break;
      case 'export': {
        const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
        const name = `kochbuch-backup-${today()}.json`;
        const file = new File([blob], name, { type: 'application/json' });
        try {
          if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Kochbuch-Backup' }); break; }
        } catch (e) { if (e.name === 'AbortError') break; }
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        break;
      }
      case 'reset':
        if (confirm('Wirklich alle gekochten Gerichte, Notizen, den Plan und die Einkaufsliste löschen?')) { S = defaults(); save(); toast('Alles gelöscht'); location.hash = '#/'; }
        break;
    }
  });
  function markCooked(rid) {
    const { r, c } = recipes.get(rid);
    const wasDone = countryDone(c);
    S.cooked[rid] = { date: today(), rating: 0, note: '' };
    // Rezept ist gekocht: von der Einkaufsliste nehmen
    if (S.shop.recipes[rid]) delete S.shop.recipes[rid];
    if (S.pick === c.id) S.pick = null;
    S.skipped = S.skipped.filter((x) => x !== c.id);
    save();
    keepScroll(() => viewRecipe(rid));
    if (r.type === 'main' && !wasDone) showNextSheet(rid);
    else toast('✅ Gekocht!');
  }
  // Fenster nach dem ersten Hauptgericht eines Landes: weiter zum nächsten Land
  function showNextSheet(rid) {
    const { r, c } = recipes.get(rid);
    const next = currentCountry();
    const nDone = KB.countries.filter(countryDone).length;
    let h = `<div class="sheet-flag">${c.flag}</div><div class="sheet-title">${esc(c.name)} bereist!</div>
      <p class="muted">${nDone} von ${KB.countries.length} Ländern geschafft. Wie war ${esc(r.title)}?</p>
      <div class="stars center">${[1, 2, 3, 4, 5].map((n) => `<button data-rate-sheet="${n}" aria-label="${n} Sterne">★</button>`).join('')}</div>`;
    if (next) {
      const keys = freshOf(r);
      const shared = new Set();
      for (const nr of next.recipes) for (const i of nr.ingredients) if (keys.has(i.key)) shared.add(i.key);
      h += `<hr><div class="eyebrow">Als Nächstes</div>
        <div class="row" style="justify-content:center;margin:.3rem 0"><span class="flag big">${next.flag}</span><span class="sheet-title">${esc(next.name)}</span></div>
        <p class="small muted">${esc(next.recipes.filter((x) => x.type === 'main').map((x) => x.title).join(' · '))}</p>
        ${shared.size ? `<div class="note-box ok small">♻️ Deine Reste passen: ${[...shared].map((k) => esc(ing(k)[0])).join(', ')}</div>` : ''}
        <a class="btn block" href="#/land/${next.id}" data-close>Weiter nach ${esc(next.name)} →</a>`;
    } else {
      h += `<hr><p><b>🎉 Das war das letzte Land: Du hast einmal um die Welt gekocht!</b></p>`;
    }
    h += `<button class="btn subtle block" data-close style="margin-top:.5rem">Später</button>`;
    openSheet(h, (sheet) => {
      sheet.querySelectorAll('[data-rate-sheet]').forEach((b) => b.addEventListener('click', () => {
        const n = +b.dataset.rateSheet;
        if (S.cooked[rid]) { S.cooked[rid].rating = n; save(); }
        sheet.querySelectorAll('[data-rate-sheet]').forEach((x) => x.classList.toggle('on', +x.dataset.rateSheet <= n));
        if (route().name === 'rezept') keepScroll(() => viewRecipe(rid));
      }));
    });
  }
  function openSheet(html, bind) {
    const wrap = $('#sheet');
    $('.sheet', wrap).innerHTML = html;
    wrap.hidden = false;
    requestAnimationFrame(() => wrap.classList.add('open'));
    bind?.($('.sheet', wrap));
  }
  function closeSheet() {
    const wrap = $('#sheet');
    wrap.classList.remove('open');
    setTimeout(() => { wrap.hidden = true; }, 250);
  }
  $('#sheet').addEventListener('click', (ev) => {
    if (ev.target.id === 'sheet' || ev.target.closest('[data-close]')) closeSheet();
  });
  function unmarkCooked(rid) {
    if (!confirm('Nicht mehr als gekocht markieren? Bewertung und Notiz werden dabei gelöscht.')) return;
    delete S.cooked[rid];
    save();
    keepScroll(() => viewRecipe(rid));
  }
  // Häkchen oben rechts in der Kopfzeile (nur in der Rezeptansicht sichtbar)
  const cookTop = $('#cookTop');
  cookTop.addEventListener('click', () => {
    const rid = route().arg;
    if (!recipes.has(rid)) return;
    isCooked(rid) ? unmarkCooked(rid) : markCooked(rid);
  });
  function updCookTop() {
    const { name, arg } = route();
    const show = name === 'rezept' && recipes.has(arg);
    cookTop.hidden = !show;
    if (!show) return;
    const on = isCooked(arg);
    cookTop.classList.toggle('on', on);
    cookTop.setAttribute('aria-label', on ? 'Gekocht – antippen zum Zurücknehmen' : 'Als gekocht markieren');
    cookTop.title = cookTop.getAttribute('aria-label');
  }
  function keepScroll(fn) { const y = scrollY; fn(); scrollTo(0, y); }

  // Bildschirm beim Kochen anlassen
  let wakeLock = null;
  let wantWake = false;
  async function toggleWake() {
    if (!('wakeLock' in navigator)) { toast('Dein Browser unterstützt das leider nicht.'); return; }
    try {
      if (wakeLock) { wantWake = false; await wakeLock.release(); wakeLock = null; }
      else {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; updWake(); });
        if (!wantWake) toast('🔆 Bildschirm bleibt an, solange das Rezept offen ist');
        wantWake = true;
      }
    } catch { toast('Konnte den Bildschirm nicht wachhalten.'); }
    updWake();
  }
  function updWake() { const b = $('#wakeBtn'); if (b) b.textContent = wakeLock ? '🔆 Bildschirm bleibt an' : '🔅 Bildschirm anlassen'; }

  // ---------- Installation ----------
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; if (route().name === 'home') render(); });
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  function installHint() {
    const ua = navigator.userAgent;
    if (/iPhone|iPad|iPod/.test(ua)) return 'Tippe in Safari unten auf <b>Teilen</b> (□↑) und dann auf <b>„Zum Home-Bildschirm“</b>.';
    if (/Android/.test(ua)) return 'Tippe im Browser-Menü (⋮) auf <b>„App installieren“</b> bzw. <b>„Zum Startbildschirm hinzufügen“</b>.';
    return 'Öffne diese Seite auf dem Handy und füge sie über das Browser-Menü zum Startbildschirm hinzu (Android: ⋮ → „App installieren“, iPhone: Teilen → „Zum Home-Bildschirm“).';
  }

  // ---------- Routing ----------
  function route() {
    const parts = location.hash.replace(/^#\/?/, '').split('/');
    return { name: parts[0] || 'home', arg: parts[1] ? decodeURIComponent(parts[1]) : null };
  }
  const TAB_OF = { home: 'home', laender: 'laender', land: 'laender', rezept: 'laender', zutat: 'laender', plan: 'plan', einkauf: 'einkauf', tagebuch: 'home', mehr: 'home', zufall: 'laender' };
  const PARENT = { land: '#/laender', rezept: '#/laender', zutat: '#/laender', tagebuch: '#/', mehr: '#/' };
  let lastHash = location.hash;
  function render() {
    const { name, arg } = route();
    switch (name) {
      case 'home': viewHome(); break;
      case 'laender': viewCountries(); break;
      case 'land': viewCountry(arg); break;
      case 'rezept': viewRecipe(arg); break;
      case 'zutat': viewIngredient(arg); break;
      case 'plan': viewPlan(); break;
      case 'einkauf': viewShop(); break;
      case 'tagebuch': viewLog(); break;
      case 'zufall': viewRandom(); break;
      case 'mehr': viewMore(); break;
      default: notFound();
    }
    updCookTop();
    document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === TAB_OF[name]));
    updateBadge();
  }
  window.addEventListener('hashchange', () => {
    session.scroll[lastHash] = scrollY;
    lastHash = location.hash;
    if (route().name !== 'rezept') { wantWake = false; if (wakeLock) { wakeLock.release(); wakeLock = null; } }
    render();
    const y = session.scroll[location.hash];
    const restorable = ['laender', 'land', 'plan', 'home', 'tagebuch'].includes(route().name);
    scrollTo(0, restorable && y ? y : 0);
  });
  $('#back').addEventListener('click', () => {
    if (history.length > 1) history.back();
    else location.hash = PARENT[route().name] || '#/';
  });
  document.addEventListener('visibilitychange', async () => {
    // Das System gibt die Sperre beim Verlassen frei: beim Zurückkehren wieder anfordern
    if (document.visibilityState === 'visible' && wantWake && !wakeLock && route().name === 'rezept') await toggleWake();
  });

  render();

  // ---------- Service Worker (Offline) ----------
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw?.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            toast('Neue Version verfügbar – <u>tippen zum Aktualisieren</u>', 10000);
            $('#toast').style.pointerEvents = 'auto';
            $('#toast').onclick = () => nw.postMessage('skipWaiting');
          }
        });
      });
    });
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
  }
})();
