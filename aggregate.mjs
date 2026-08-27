// ============================================================
//  VEDI NAPOLI E POI MUORI - aggregatore eventi (versione GRATIS, senza AI)
//  Node 18+ (fetch integrato). Nessuna dipendenza da installare.
//  Uso:  node aggregate.mjs
//  Chiavi: NESSUNA obbligatoria. TICKETMASTER_KEY facoltativa (gratis).
// ============================================================
import { writeFile, readFile } from "node:fs/promises";
import { CONFIG, mapCategory } from "./config.mjs";

const log = (...a) => console.log(...a);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const slug = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
const dayKey = (iso) => (iso || "").slice(0, 10);
const stripTags = (h) => (h || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#8217;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
const firstImg = (h) => { const m = (h || "").match(/<img[^>]+src=["']([^"']+)["']/i); return m ? m[1] : ""; };

function normalize(e) {
  return {
    id: e.id || ("agg-" + slug(e.title).slice(0, 40) + "-" + dayKey(e.date)),
    source: e.source || "Aggregatore",
    title: (e.title || "").trim(),
    date: e.date || "", time: e.time || "",
    venue: e.venue || "", address: e.address || "", city: e.city || "",
    lat: e.lat ?? null, lng: e.lng ?? null,
    cat: e.cat || "Evento", genre: e.genre || "",
    price: e.price ?? "", url: e.url || "",
    images: (e.images || []).filter(Boolean),
    desc: (e.desc || "").trim(), promoter: e.promoter || "", featured: false
  };
}

/* ---------- date italiane/vaghe ---------- */
const MESI = { gennaio:0,febbraio:1,marzo:2,aprile:3,maggio:4,giugno:5,luglio:6,agosto:7,settembre:8,ottobre:9,novembre:10,dicembre:11,
  gen:0,feb:1,mar:2,apr:3,mag:4,giu:5,lug:6,ago:7,set:8,sett:8,ott:9,nov:10,dic:11 };
function parseDateIT(str, fallbackYear) {
  if (!str) return "";
  const s = String(str).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) { const d = new Date(s); if (!isNaN(d)) return d.toISOString(); }
  const iso = Date.parse(s);
  if (!isNaN(iso) && /\d{4}/.test(s) && /(GMT|T\d|\+\d)/.test(s)) return new Date(iso).toISOString();
  const y = fallbackYear || new Date().getFullYear();
  const m = s.toLowerCase().match(/(\d{1,2})\s*(?:[-\u2013e]\s*\d{1,2}\s*)?([a-z\u00e0]+)\.?\s*(\d{4})?/);
  if (m && MESI[m[2]] !== undefined) {
    const d = new Date(Date.UTC(+(m[3] || y), MESI[m[2]], +m[1], 20, 0, 0));
    if (!isNaN(d)) return d.toISOString();
  }
  const ym = s.match(/(\d{4})-(\d{2})/);
  if (ym) return new Date(Date.UTC(+ym[1], +ym[2] - 1, 1)).toISOString();
  return "";
}

/* ============================================================
   SORGENTE 1 - dati strutturati schema.org/Event (JSON-LD)
   Deterministico, gratis. Nessuna AI.
   ============================================================ */
function collectEvents(node, out) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { node.forEach(n => collectEvents(n, out)); return; }
  if (node["@graph"]) collectEvents(node["@graph"], out);
  const t = node["@type"];
  const types = Array.isArray(t) ? t : [t];
  if (types.some(x => /event/i.test(x || ""))) out.push(node);
  if (node.itemListElement) collectEvents(node.itemListElement, out);
  if (node.item) collectEvents(node.item, out);
}
function jsonldFromHtml(html) {
  const out = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    let raw = m[1].trim().replace(/<!--([\s\S]*?)-->/g, "");
    try { collectEvents(JSON.parse(raw), out); } catch { /* json malformato: salta */ }
  }
  return out;
}
function mapJsonLdEvent(ev) {
  const loc = Array.isArray(ev.location) ? ev.location[0] : ev.location;
  const addr = loc && loc.address;
  const addrStr = typeof addr === "string" ? addr
    : addr ? [addr.streetAddress, addr.addressLocality, addr.postalCode].filter(Boolean).join(", ") : "";
  const offer = Array.isArray(ev.offers) ? ev.offers[0] : ev.offers;
  let img = ev.image;
  if (Array.isArray(img)) img = img[0];
  if (img && typeof img === "object") img = img.url;
  const geo = loc && loc.geo;
  return normalize({
    source: "Dati strutturati",
    title: ev.name,
    date: parseDateIT(ev.startDate),
    venue: (loc && loc.name) || "",
    address: addrStr,
    city: (addr && addr.addressLocality) || "",
    lat: geo ? +geo.latitude : null, lng: geo ? +geo.longitude : null,
    cat: mapCategory(((Array.isArray(ev["@type"]) ? ev["@type"].join(" ") : ev["@type"]) || "") + " " + (ev.name || "")),
    price: offer && (offer.price || offer.lowPrice) || "",
    url: ev.url || (offer && offer.url) || "",
    images: img ? [img] : [],
    desc: stripTags(ev.description || "")
  });
}
async function fromJsonLd() {
  if (!CONFIG.jsonld.enabled) return [];
  const out = [];
  for (const url of CONFIG.jsonld.urls) {
    try {
      const r = await fetch(url, { headers: { "user-agent": CONFIG.geocode.userAgent } });
      if (!r.ok) { log("  ! fetch", url, r.status); continue; }
      const found = jsonldFromHtml(await r.text()).map(mapJsonLdEvent).filter(e => e.title && e.date);
      out.push(...found);
      log(`  . ${found.length} eventi (JSON-LD) da ${url}`);
      await sleep(600);
    } catch (err) { log("  ! JSON-LD errore", url, err.message); }
  }
  log(`. JSON-LD: ${out.length} eventi`);
  return out;
}

/* ============================================================
   SORGENTE 2 - RSS / Atom
   ============================================================ */
function cdata(s) { return (s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1"); }
function tagOf(block, name) {
  const m = block.match(new RegExp("<" + name + "[^>]*>([\\s\\S]*?)<\\/" + name + ">", "i"));
  return m ? cdata(m[1]).trim() : "";
}
function parseFeed(xml) {
  const items = [];
  let chunks = xml.split(/<item[\s>]/i).slice(1);
  const isAtom = chunks.length === 0;
  if (isAtom) chunks = xml.split(/<entry[\s>]/i).slice(1);
  for (const c of chunks) {
    let link = tagOf(c, "link");
    if (!link) { const m = c.match(/<link[^>]+href=["']([^"']+)["']/i); if (m) link = m[1]; }
    items.push({
      title: stripTags(tagOf(c, "title")),
      link,
      date: tagOf(c, "pubDate") || tagOf(c, "published") || tagOf(c, "updated"),
      desc: tagOf(c, "description") || tagOf(c, "content:encoded") || tagOf(c, "summary") || tagOf(c, "content")
    });
  }
  return items;
}
async function fromRss() {
  if (!CONFIG.rss.enabled || !CONFIG.rss.feeds.length) { log(". RSS: saltato (nessun feed)"); return []; }
  const out = [];
  for (const feed of CONFIG.rss.feeds) {
    try {
      const r = await fetch(feed, { headers: { "user-agent": CONFIG.geocode.userAgent } });
      if (!r.ok) { log("  ! RSS", feed, r.status); continue; }
      const items = parseFeed(await r.text());
      let kept = 0;
      for (const it of items) {
        // data dell'evento dal titolo/descrizione; se non c'e', scarta (evita articoli generici)
        const evDate = parseDateIT(it.title + " " + stripTags(it.desc));
        if (!evDate) continue;
        out.push(normalize({
          source: "RSS", title: it.title, date: evDate, url: it.link,
          cat: mapCategory(it.title + " " + it.desc),
          images: firstImg(it.desc) ? [firstImg(it.desc)] : [],
          desc: stripTags(it.desc).slice(0, 400)
        }));
        kept++;
      }
      log(`  . ${kept} eventi (RSS) da ${feed}`);
      await sleep(500);
    } catch (err) { log("  ! RSS errore", feed, err.message); }
  }
  log(`. RSS: ${out.length} eventi`);
  return out;
}

/* ============================================================
   SORGENTE 3 - iCal / ICS
   ============================================================ */
function parseICS(ics) {
  const events = [];
  const blocks = ics.split("BEGIN:VEVENT").slice(1);
  for (const b of blocks) {
    const g = (k) => (b.match(new RegExp(k + "[^:]*:(.+)")) || [])[1]?.trim();
    const dt = g("DTSTART");
    let date = "";
    if (dt) { const m = dt.match(/(\d{4})(\d{2})(\d{2})/); if (m) date = new Date(Date.UTC(+m[1], +m[2]-1, +m[3], 20)).toISOString(); }
    events.push({ title: g("SUMMARY"), date, venue: g("LOCATION") || "", url: g("URL") || "", desc: g("DESCRIPTION") || "" });
  }
  return events;
}
async function fromICal() {
  if (!CONFIG.ical.enabled || !CONFIG.ical.feeds.length) { log(". iCal: saltato (nessun feed)"); return []; }
  const out = [];
  for (const feed of CONFIG.ical.feeds) {
    try {
      const r = await fetch(feed); const txt = await r.text();
      for (const e of parseICS(txt)) if (e.title) out.push(normalize({ source: "iCal", cat: mapCategory(e.title), ...e }));
    } catch (err) { log("  ! iCal errore", feed, err.message); }
  }
  log(`. iCal: ${out.length} eventi`);
  return out;
}

/* ============================================================
   SORGENTE 4 - Ticketmaster Discovery (chiave gratis, facoltativa)
   ============================================================ */
async function fromTicketmaster() {
  const key = process.env.TICKETMASTER_KEY;
  if (!CONFIG.ticketmaster.enabled || !key) { log(". Ticketmaster: saltato (nessuna TICKETMASTER_KEY)"); return []; }
  const p = new URLSearchParams({
    apikey: key, countryCode: CONFIG.countryCode, size: "80", sort: "date,asc", locale: "*",
    geoPoint: CONFIG.ticketmaster.geoPoint, radius: String(CONFIG.ticketmaster.radiusKm), unit: "km",
    startDateTime: new Date().toISOString().split(".")[0] + "Z"
  });
  try {
    const r = await fetch("https://app.ticketmaster.com/discovery/v2/events.json?" + p);
    const j = await r.json();
    const out = (j._embedded?.events || []).map(ev => {
      const v = ev._embedded?.venues?.[0];
      const imgs = [...new Set((ev.images || []).filter(i => i.width >= 640).sort((a,b)=>b.width-a.width).map(i=>i.url))].slice(0,4);
      const cls = ev.classifications?.[0] || {};
      const pr = ev.priceRanges?.[0];
      return normalize({
        id: ev.id, source: "Ticketmaster", title: ev.name,
        date: ev.dates?.start?.dateTime || ev.dates?.start?.localDate || "",
        time: ev.dates?.start?.localTime || "",
        venue: v?.name || "", city: v?.city?.name || "",
        address: v ? [v.address?.line1, v.city?.name].filter(Boolean).join(", ") : "",
        lat: v?.location ? +v.location.latitude : null, lng: v?.location ? +v.location.longitude : null,
        cat: cls.segment?.name || "Evento",
        genre: [cls.genre?.name, cls.subGenre?.name].filter(x=>x&&x!=="Undefined").join(" . "),
        price: pr ? String(Math.round(pr.min)) : "",
        url: ev.url || "", images: imgs,
        desc: [ev.info, ev.pleaseNote].filter(Boolean).join("\n\n"),
        promoter: ev.promoter?.name || ""
      });
    });
    log(`. Ticketmaster: ${out.length} eventi`);
    return out;
  } catch (err) { log("  ! Ticketmaster errore", err.message); return []; }
}

/* ============================================================
   OPZIONALE - Google Events via SerpApi (disattivo di default)
   ============================================================ */
async function fromSerpApi() {
  const key = process.env.SERPAPI_KEY;
  if (!CONFIG.serpapi.enabled || !key) { return []; }
  const out = []; let budget = CONFIG.serpapi.maxSearches;
  const queries = ["sagra", "cena spettacolo", "festa patronale", "festival gastronomico"];
  outer: for (const q of queries) for (const comune of CONFIG.comuni) {
    if (budget-- <= 0) break outer;
    const u = new URL("https://serpapi.com/search.json");
    u.searchParams.set("engine", "google_events");
    u.searchParams.set("q", `${q} ${comune} ${CONFIG.region}`);
    u.searchParams.set("hl", CONFIG.serpapi.hl); u.searchParams.set("gl", CONFIG.serpapi.gl);
    u.searchParams.set("api_key", key);
    try {
      const j = await (await fetch(u)).json();
      for (const ev of (j.events_results || [])) out.push(normalize({
        source: "Google Events", title: ev.title,
        date: parseDateIT(ev.date?.start_date || ev.date?.when),
        venue: ev.venue?.name || "", address: Array.isArray(ev.address) ? ev.address.join(", ") : "",
        city: comune, cat: mapCategory(q + " " + ev.title), price: ev.price || "",
        url: ev.ticket_info?.[0]?.link || ev.link || "", images: ev.thumbnail ? [ev.thumbnail] : [],
        desc: ev.description || ""
      }));
    } catch {}
    await sleep(400);
  }
  log(`. SerpApi (opzionale): ${out.length} eventi`);
  return out;
}

/* ============================================================
   Geolocalizzazione (Nominatim / OpenStreetMap) - 1 req/sec, gratis
   ============================================================ */
async function geocode(events) {
  if (!CONFIG.geocode.enabled) return;
  let cache = {};
  try { cache = JSON.parse(await readFile("geocache.json", "utf8")); } catch {}
  for (const e of events) {
    if (e.lat && e.lng) continue;
    const q = [e.venue, e.city, CONFIG.region, "Italia"].filter(Boolean).join(", ");
    if (!q.replace(/[, ]/g, "")) continue;
    if (cache[q]) { Object.assign(e, cache[q]); continue; }
    try {
      const u = new URL("https://nominatim.openstreetmap.org/search");
      u.searchParams.set("q", q); u.searchParams.set("format", "json"); u.searchParams.set("limit", "1");
      const j = await (await fetch(u, { headers: { "user-agent": CONFIG.geocode.userAgent } })).json();
      if (j[0]) { const loc = { lat: +j[0].lat, lng: +j[0].lon }; Object.assign(e, loc); cache[q] = loc; }
    } catch {}
    await sleep(1100);
  }
  try { await writeFile("geocache.json", JSON.stringify(cache)); } catch {}
}

/* ============================================================
   Dedup + orchestrazione
   ============================================================ */
function dedupe(events) {
  const seen = new Map();
  const score = (x) => (x.images?.length?2:0) + (x.desc?1:0) + (x.url?1:0) + (x.lat?1:0);
  for (const e of events) {
    if (!e.title || !e.date) continue;
    const k = slug(e.title).slice(0, 40) + "|" + dayKey(e.date) + "|" + slug(e.city).slice(0, 20);
    if (!seen.has(k) || score(e) > score(seen.get(k))) seen.set(k, e);
  }
  return [...seen.values()];
}

async function main() {
  log("=== Aggregatore Vedi Napoli e poi muori (versione gratis) ===");
  const batches = await Promise.all([fromJsonLd(), fromRss(), fromICal(), fromTicketmaster(), fromSerpApi()]);
  let events = batches.flat();
  log(`Totale grezzo: ${events.length}`);
  events = dedupe(events);
  log(`Dopo dedup: ${events.length}`);
  await geocode(events);
  const today = new Date(); today.setHours(0,0,0,0);
  events = events.filter(e => !e.date || new Date(e.date) >= today)
                 .sort((a,b) => new Date(a.date||8e15) - new Date(b.date||8e15));
  const payload = { generatedAt: new Date().toISOString(), count: events.length, events };
  await writeFile(CONFIG.output, JSON.stringify(payload, null, 2));
  log(`OK: scritto ${CONFIG.output} con ${events.length} eventi`);
}
main().catch(e => { console.error(e); process.exit(1); });
