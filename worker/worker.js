/* FlipFinder — deal engine (Cloudflare Worker, free tier).
   Uses eBay's official Browse API (live listings). Keys are Worker secrets:
   EBAY_CLIENT_ID, EBAY_CLIENT_SECRET. */
const ALLOWED_ORIGINS = ["https://ascendaiagencyusa-art.github.io", "http://localhost:8766"];
const API = "https://api.ebay.com";
const FEE_RATE = 0.136;      // eBay final value fee estimate (most categories)
const FEE_FIXED = 0.40;      // per-order fee
const MAX_CANDIDATES = 15;   // items priced per search (keeps us inside eBay's free 5,000 calls/day)
const MIN_COMPS = 5;
const LIMIT_PER_MIN = 15;
const BAD = /\b(for parts|parts only|not working|broken|as[- ]is|read desc|read description|box only|empty box|case only|manual only|no console|replacement|cracked|untested|damaged|repair)\b/i;
const STOP = new Set(["new","used","brand","nib","nwt","nwot","sealed","free","shipping","ship","fast","rare","authentic","genuine","oem","original","great","good","excellent","condition","works","working","tested","the","and","with","for","a","an","of","in","on","to","w","l@@k","look","wow","htf","vtg","euc","guc","pickup","local","only","sale","deal","cheap","bundle","lot"]);
const hits = new Map();
let tok = { value: null, exp: 0 };

function cors(o) { return { "Access-Control-Allow-Origin": o, "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" }; }
function json(status, obj, o) { return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...(o ? cors(o) : {}) } }); }
function limited(ip) {
  const now = Date.now(); const a = (hits.get(ip) || []).filter((t) => now - t < 60000); a.push(now); hits.set(ip, a);
  if (hits.size > 5000) hits.clear(); return a.length > LIMIT_PER_MIN;
}
async function token(env) {
  if (tok.value && Date.now() < tok.exp) return tok.value;
  const r = await fetch(`${API}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Authorization": "Basic " + btoa(`${env.EBAY_CLIENT_ID}:${env.EBAY_CLIENT_SECRET}`) },
    body: "grant_type=client_credentials&scope=" + encodeURIComponent("https://api.ebay.com/oauth/api_scope")
  });
  const d = await r.json();
  if (!r.ok || !d.access_token) throw new Error("ebay_auth:" + (d.error_description || d.error || r.status));
  tok = { value: d.access_token, exp: Date.now() + (d.expires_in - 120) * 1000 };
  return tok.value;
}
async function search(env, params, zip) {
  const url = `${API}/buy/browse/v1/item_summary/search?` + new URLSearchParams(params).toString();
  const cache = caches.default, key = new Request(url + "&_z=" + (zip || ""));
  const hit = await cache.match(key);
  if (hit) return hit.json();
  const headers = { "Authorization": "Bearer " + (await token(env)), "X-EBAY-C-MARKETPLACE-ID": "EBAY_US" };
  if (zip) headers["X-EBAY-C-ENDUSERCTX"] = "contextualLocation=" + encodeURIComponent(`country=US,zip=${zip}`);
  const r = await fetch(url, { headers });
  const d = await r.json();
  if (!r.ok) throw new Error("ebay_search:" + r.status + ":" + ((d.errors && d.errors[0] && d.errors[0].message) || ""));
  await cache.put(key, new Response(JSON.stringify(d), { headers: { "Cache-Control": "max-age=1800" } }));
  return d;
}
const num = (x) => (x && x.value != null ? Number(x.value) : null);
function condGroup(id) {
  id = Number(id) || 0;
  if (id >= 1000 && id < 2000) return { g: "new", ids: "1000|1500" };
  if (id >= 2000 && id < 3000) return { g: "refurb", ids: "2000|2010|2020|2030|2500" };
  if (id >= 3000 && id < 7000) return { g: "used", ids: "3000|4000|5000|6000" };
  return { g: id >= 7000 ? "parts" : "unknown", ids: "" };
}
function keywords(title) {
  return String(title).toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w)).slice(0, 6).join(" ");
}
function pct(sorted, p) { const i = (sorted.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); }
async function mapLimit(arr, n, fn) {
  const out = new Array(arr.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, arr.length) }, async () => { while (i < arr.length) { const k = i++; try { out[k] = await fn(arr[k]); } catch (e) { out[k] = null; } } }));
  return out;
}
async function comps(env, item) {
  const cg = condGroup(item.conditionId);
  const filter = ["buyingOptions:{FIXED_PRICE}", "priceCurrency:USD", "deliveryCountry:US"];
  if (cg.ids) filter.push(`conditionIds:{${cg.ids}}`);
  let params, exact = false;
  if (item.epid) { params = { epid: item.epid, filter: filter.join(","), limit: "50" }; exact = true; }
  else {
    const q = keywords(item.title);
    if (q.split(" ").length < 2) return null;
    params = { q, filter: filter.join(","), limit: "50" };
    const cat = item.categories && item.categories[0] && item.categories[0].categoryId;
    if (cat) params.category_ids = cat;
  }
  const d = await search(env, params);
  const list = (d.itemSummaries || []).filter((x) => x.itemId !== item.itemId && !BAD.test(x.title) && num(x.price) > 0);
  let prices = list.map((x) => num(x.price)).sort((a, b) => a - b);
  if (prices.length >= 4) { // drop outliers (IQR)
    const q1 = pct(prices, 0.25), q3 = pct(prices, 0.75), iqr = q3 - q1;
    prices = prices.filter((p) => p >= q1 - 1.5 * iqr && p <= q3 + 1.5 * iqr);
  }
  if (prices.length < MIN_COMPS) return { count: prices.length, exact };
  const median = pct(prices, 0.5), conservative = pct(prices, 0.35);
  const spread = (pct(prices, 0.75) - pct(prices, 0.25)) / median;
  const sample = list.filter((x) => num(x.price) >= pct(prices, 0.2) && num(x.price) <= pct(prices, 0.8)).slice(0, 3)
    .map((x) => ({ title: x.title, price: num(x.price), url: x.itemWebUrl }));
  return { count: prices.length, exact, median, conservative, spread, low: prices[0], high: prices[prices.length - 1], sample };
}
function round(n) { return Math.round(n * 100) / 100; }

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const ok = ALLOWED_ORIGINS.includes(origin);
    if (request.method === "OPTIONS") return ok ? new Response(null, { status: 204, headers: cors(origin) }) : new Response(null, { status: 403 });
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") return json(200, { ok: true, service: "flipfinder", keys: !!(env.EBAY_CLIENT_ID && env.EBAY_CLIENT_SECRET) }, ok ? origin : null);
    if (url.pathname !== "/deals") return json(404, { error: "not_found" }, ok ? origin : null);
    if (!ok) return json(403, { error: "origin_not_allowed" });
    if (!env.EBAY_CLIENT_ID || !env.EBAY_CLIENT_SECRET) return json(503, { error: "keys_missing" }, origin);
    if (limited(request.headers.get("CF-Connecting-IP") || "x")) return json(429, { error: "slow_down" }, origin);

    const zip = (url.searchParams.get("zip") || "").trim();
    const q = (url.searchParams.get("q") || "").trim().slice(0, 60);
    const mode = url.searchParams.get("mode") === "ending" ? "ending" : "local";
    const radius = Math.min(100, Math.max(5, parseInt(url.searchParams.get("radius"), 10) || 25));
    const max = Math.min(1000, Math.max(0.01, parseFloat(url.searchParams.get("max")) || 50));
    if (!/^\d{5}$/.test(zip)) return json(400, { error: "bad_zip" }, origin);
    if (q.length < 2) return json(400, { error: "bad_query" }, origin);

    try {
      let params;
      if (mode === "local") {
        params = { q, sort: "newlyListed", limit: "50",
          filter: [`pickupCountry:US`, `pickupPostalCode:${zip}`, `pickupRadius:${radius}`, `pickupRadiusUnit:mi`, `deliveryOptions:{SELLER_ARRANGED_LOCAL_PICKUP}`, `price:[..${max}]`, `priceCurrency:USD`].join(",") };
      } else {
        params = { q, sort: "endingSoonest", limit: "50",
          filter: [`buyingOptions:{AUCTION}`, `price:[..${max}]`, `priceCurrency:USD`, `deliveryCountry:US`].join(",") };
      }
      const d = await search(env, params, zip);
      const all = d.itemSummaries || [];
      const cands = all.filter((x) => !BAD.test(x.title) && condGroup(x.conditionId).g !== "parts").slice(0, MAX_CANDIDATES);
      const priced = await mapLimit(cands, 5, async (x) => {
        const c = await comps(env, x);
        const buy = mode === "ending" ? (num(x.currentBidPrice) ?? num(x.price)) : num(x.price);
        const ship = x.shippingOptions && x.shippingOptions[0] ? num(x.shippingOptions[0].shippingCost) : null;
        const cost = round((buy || 0) + (mode === "ending" ? (ship || 0) : 0));
        const out = {
          id: x.itemId, title: x.title, url: x.itemWebUrl, image: x.image && x.image.imageUrl,
          condition: x.condition || "", buy, shipToYou: mode === "ending" ? ship : null, cost,
          bids: x.bidCount ?? null, ends: x.itemEndDate || null,
          distance: x.distanceFromPickupLocation ? Number(x.distanceFromPickupLocation.value) : null,
          location: x.itemLocation ? [x.itemLocation.city, x.itemLocation.stateOrProvince, x.itemLocation.postalCode].filter(Boolean).join(", ") : "",
          seller: x.seller ? { name: x.seller.username, pct: x.seller.feedbackPercentage, score: x.seller.feedbackScore } : null,
          comps: c ? { count: c.count, exact: c.exact, median: c.median != null ? round(c.median) : null, low: c.low, high: c.high, sample: c.sample || [] } : { count: 0 }
        };
        if (c && c.median != null && cost > 0) {
          const resale = c.conservative;
          const profit = resale * (1 - FEE_RATE) - FEE_FIXED - cost;
          out.resale = round(resale);
          out.fees = round(resale * FEE_RATE + FEE_FIXED);
          out.profit = round(profit);
          out.roi = Math.round((profit / cost) * 100);
          out.confidence = c.exact && c.count >= 8 && c.spread < 0.6 ? "high" : (c.count >= 8 && c.spread < 0.5 ? "medium" : "low");
        } else {
          out.confidence = "none";
        }
        return out;
      });
      const deals = priced.filter(Boolean).sort((a, b) => (b.profit ?? -1e9) - (a.profit ?? -1e9));
      return json(200, { mode, zip, q, radius, max, totalFound: d.total || all.length, scanned: cands.length, deals, fee: { rate: FEE_RATE, fixed: FEE_FIXED }, at: new Date().toISOString() }, origin);
    } catch (e) {
      const m = String(e.message || e);
      return json(502, { error: m.startsWith("ebay_auth") ? "ebay_auth" : "ebay_error", detail: m.slice(0, 200) }, origin);
    }
  }
};
