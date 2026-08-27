// ============================================================
//  VEDI NAPOLI E POI MUORI — configurazione aggregatore (versione GRATIS)
//  Nessuna AI, nessuna chiave a pagamento.
//  Fonti: dati strutturati schema.org (JSON-LD) + RSS + iCal + Ticketmaster (free).
// ============================================================

export const CONFIG = {
  region: "Campania",
  countryCode: "IT",

  comuni: [
    "Napoli", "Pozzuoli", "Bacoli", "Portici", "Ercolano", "Torre del Greco",
    "Caserta", "Aversa", "Salerno", "Cava de' Tirreni", "Avellino", "Benevento",
    "Sorrento", "Castellammare di Stabia", "Nola", "Giugliano in Campania"
  ],

  // ---- SORGENTE 1: dati strutturati schema.org/Event (JSON-LD) ----
  // Legge le pagine e ne estrae gli oggetti "Event" incorporati. Deterministico, gratis.
  // Metti pagine di calendario/eventi. Il programma stampa quanti eventi trova per URL:
  // tieni quelle che rendono, togli quelle a zero.
  jsonld: {
    enabled: true,
    urls: [
      "https://sagr.it/campania",
      "https://www.eventiesagre.it/Eventi_Regione/Campania.html",
      "https://www.napolike.it/eventi-napoli",
      "https://www.itinerarinelgusto.it/sagre-e-feste/campania"
      // aggiungi pagine eventi di comuni, teatri, ProLoco...
    ]
  },

  // ---- SORGENTE 2: RSS / Atom ----
  // Quasi tutti i siti WordPress espongono un feed su /feed/ . Gratis.
  rss: {
    enabled: true,
    feeds: [
      "https://www.napolike.it/feed",
      // "https://www.prolocoXYZ.it/feed/",
      // "https://www.comune.esempio.na.it/feed/",
    ]
  },

  // ---- SORGENTE 3: iCal / ICS (teatri, comuni) ----
  ical: {
    enabled: true,
    feeds: [
      // "https://www.esempio-teatro.it/eventi.ics",
    ]
  },

  // ---- SORGENTE 4: Ticketmaster Discovery (mainstream, con foto) ----
  // Chiave GRATIS in env TICKETMASTER_KEY (facoltativa). Senza, viene saltata.
  ticketmaster: {
    enabled: true,
    geoPoint: "sr2yk", radiusKm: 70
  },

  // ---- OPZIONALE: Google Events via SerpApi ----
  // Ha un tier gratuito ma e' un servizio a pagamento oltre quello: DISATTIVO di default.
  // Se un giorno vuoi piu' copertura, metti enabled:true e la chiave in env SERPAPI_KEY.
  serpapi: { enabled: false, hl: "it", gl: "it", maxSearches: 20 },

  // Geolocalizzazione gratuita via OpenStreetMap Nominatim (1 req/sec).
  geocode: { enabled: true, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 vedinapoli/1.0 (contatto: tuo@email.it)" },

  output: "events.json"
};

export function mapCategory(raw = "") {
  const s = raw.toLowerCase();
  if (/sagra|degustazion|gastronom|food|street food|cena/.test(s)) return "Sagra";
  if (/festa|patronale|notte bianca|paese|processione/.test(s)) return "Festa";
  if (/mercatin|fiera/.test(s)) return "Mercatino";
  if (/concert|live|music|dj/.test(s)) return "Musica";
  if (/teatro|spettacolo|commedia/.test(s)) return "Teatro";
  if (/mostra|museo|arte/.test(s)) return "Mostre";
  if (/sport|maratona|partita|calcio/.test(s)) return "Sport";
  if (/festival/.test(s)) return "Festival";
  return "Evento";
}
