/* FlipFinder — app logic */
(() => {
  "use strict";
  const CFG = Object.assign({ API_URL: "" }, window.FLIPFINDER_CONFIG || {});
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; };
  const store = {
    get(k, f) { try { const v = localStorage.getItem(k); return v === null ? f : JSON.parse(v); } catch { return f; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* blocked */ } }
  };
  const money = (n) => (n == null || isNaN(n) ? "—" : (n < 0 ? "-$" : "$") + Math.abs(n).toFixed(2));
  const state = Object.assign({ mode: "local", zip: "", radius: "25", q: "", max: 50 }, store.get("ff_prefs", {}));
  let busy = false;

  const PRESETS = ["lego", "nintendo switch", "pokemon cards", "dewalt", "milwaukee", "airpods", "ps5", "xbox", "iphone", "kitchenaid", "yeti", "vintage levis", "jordans", "dyson", "gopro"];
  const MAXES = [1, 5, 10, 25, 50, 100, 250];

  function toast(m) { const t = $("toast"); t.textContent = m; t.style.opacity = "1"; clearTimeout(toast._t); toast._t = setTimeout(() => (t.style.opacity = "0"), 2200); }
  function showErr(m) { $("err").textContent = m; $("err").classList.remove("hidden"); }
  function hideErr() { $("err").classList.add("hidden"); }
  function save() { store.set("ff_prefs", state); }

  function renderControls() {
    const on = "bg-zinc-800 text-white", off = "text-zinc-400 hover:text-white";
    $("tabLocal").className = `rounded-xl px-3 py-2.5 text-sm font-bold ${state.mode === "local" ? on : off}`;
    $("tabEnding").className = `rounded-xl px-3 py-2.5 text-sm font-bold ${state.mode === "ending" ? on : off}`;
    $("radiusWrap").classList.toggle("opacity-40", state.mode !== "local");
    $("radius").disabled = state.mode !== "local";
    const mp = $("maxPills"); mp.innerHTML = "";
    MAXES.forEach((m) => {
      const b = el("button", `rounded-full border px-3 py-1.5 text-xs font-bold ${Number(state.max) === m ? "border-amber-400 bg-amber-400/15 text-amber-300" : "border-zinc-700 text-zinc-300 hover:border-zinc-500"}`, m === 1 ? "Under $1" : `Under $${m}`);
      b.addEventListener("click", () => { state.max = m; save(); renderControls(); });
      mp.appendChild(b);
    });
  }
  function renderChips() {
    const c = $("chips");
    PRESETS.forEach((p) => {
      const b = el("button", "shrink-0 rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:border-amber-400 hover:text-white", p);
      b.addEventListener("click", () => { $("q").value = p; run(); });
      c.appendChild(b);
    });
  }

  function timeLeft(iso) {
    const ms = new Date(iso) - Date.now(); if (!(ms > 0)) return "ending";
    const h = Math.floor(ms / 3.6e6), m = Math.floor((ms % 3.6e6) / 6e4);
    return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h left` : h ? `${h}h ${m}m left` : `${m}m left`;
  }
  const CONF = {
    high: ["High confidence", "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"],
    medium: ["Medium confidence", "bg-amber-500/15 text-amber-300 border-amber-500/40"],
    low: ["Low confidence · verify", "bg-orange-500/15 text-orange-300 border-orange-500/40"],
    none: ["Not enough comps", "bg-zinc-800 text-zinc-400 border-zinc-700"]
  };

  function card(d) {
    const c = el("article", "fade-in rounded-2xl border border-zinc-800 bg-zinc-900 p-3");
    const top = el("div", "flex gap-3");
    const img = el("img", "h-20 w-20 shrink-0 rounded-xl bg-zinc-800 object-cover");
    img.alt = ""; img.loading = "lazy"; if (d.image) img.src = d.image;
    top.appendChild(img);
    const info = el("div", "min-w-0 flex-1");
    info.appendChild(el("div", "text-sm font-bold leading-snug text-white line-clamp-2", d.title));
    const meta = [d.condition, d.distance != null ? `${Math.round(d.distance)} mi away` : d.location, d.ends ? timeLeft(d.ends) : null, d.bids != null ? `${d.bids} bids` : null].filter(Boolean).join(" · ");
    info.appendChild(el("div", "mt-0.5 text-[11px] text-zinc-400", meta));
    const [cl, cc] = CONF[d.confidence] || CONF.none;
    info.appendChild(el("span", `mt-1.5 inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${cc}`, cl + (d.comps.count ? ` · ${d.comps.count} comps${d.comps.exact ? " (exact match)" : ""}` : "")));
    top.appendChild(info);
    c.appendChild(top);

    const g = el("div", "mt-3 grid grid-cols-3 gap-2 text-center");
    const box = (label, val, cls) => { const b = el("div", "rounded-xl bg-zinc-950 py-2"); b.appendChild(el("div", `text-base font-black ${cls || "text-white"}`, val)); b.appendChild(el("div", "text-[10px] text-zinc-400", label)); return b; };
    g.appendChild(box(state.mode === "ending" ? "Bid + ship" : "Buy price", money(d.cost)));
    g.appendChild(box("Resale (est.)", d.resale != null ? money(d.resale) : "—"));
    const p = d.profit;
    g.appendChild(box(p != null ? `Profit · ${d.roi}% ROI` : "Profit", p != null ? money(p) : "—", p == null ? "text-zinc-500" : p > 0 ? "text-emerald-300" : "text-red-300"));
    c.appendChild(g);

    const row = el("div", "mt-3 flex gap-2");
    const view = el("a", "flex-1 rounded-xl bg-amber-400 px-3 py-2.5 text-center text-sm font-extrabold text-zinc-950 hover:bg-amber-300", state.mode === "ending" ? "Bid on eBay" : "View & contact seller");
    view.href = d.url; view.target = "_blank"; view.rel = "noopener";
    row.appendChild(view);
    if (d.comps.sample && d.comps.sample.length) {
      const tog = el("button", "rounded-xl border border-zinc-700 px-3 py-2.5 text-sm font-bold text-zinc-200 hover:bg-zinc-800", "Check comps");
      const list = el("div", "hidden mt-3 space-y-1.5 rounded-xl bg-zinc-950 p-3");
      list.appendChild(el("div", "text-[11px] text-zinc-400", `Comparable eBay listings: ${money(d.comps.low)} to ${money(d.comps.high)} · median ${money(d.comps.median)} · fees ≈ ${money(d.fees)}`));
      d.comps.sample.forEach((s) => {
        const a = el("a", "block truncate text-xs text-amber-300 underline", `${money(s.price)} · ${s.title}`);
        a.href = s.url; a.target = "_blank"; a.rel = "noopener"; list.appendChild(a);
      });
      tog.addEventListener("click", () => list.classList.toggle("hidden"));
      row.appendChild(tog);
      c.appendChild(row); c.appendChild(list);
    } else c.appendChild(row);
    return c;
  }

  function render(data) {
    const res = $("results"); res.innerHTML = "";
    const deals = data.deals || [];
    const good = deals.filter((d) => d.profit != null && d.profit > 0 && d.confidence !== "low");
    const s = $("summary"); s.innerHTML = "";
    const box = el("div", "rounded-2xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm");
    box.appendChild(el("div", "font-extrabold text-white", good.length ? `🔥 ${good.length} profitable flip${good.length === 1 ? "" : "s"} found` : "No clear flips right now"));
    box.appendChild(el("div", "text-xs text-zinc-400 mt-0.5", `Checked the ${data.scanned} ${data.mode === "ending" ? "soonest-ending" : "newest"} of ${data.totalFound} live listings for "${data.q}"${data.mode === "local" ? ` within ${data.radius} mi of ${data.zip}` : ""}, under ${money(data.max)}. Updated ${new Date(data.at).toLocaleTimeString()}.`));
    if (!good.length) box.appendChild(el("div", "text-xs text-zinc-400 mt-1", "Try a higher max price, a bigger radius, or a different item. Good deals get bought fast, so check back often."));
    s.appendChild(box); s.classList.remove("hidden");
    if (!deals.length) return;
    deals.forEach((d) => res.appendChild(card(d)));
    s.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function run() {
    if (busy) return;
    hideErr();
    state.zip = $("zip").value.trim(); state.q = $("q").value.trim(); state.radius = $("radius").value; save();
    if (!/^\d{5}$/.test(state.zip)) { showErr("Enter a 5-digit US zip code."); $("zip").focus(); return; }
    if (state.q.length < 2) { showErr("Type what to look for, or tap one of the suggestions."); $("q").focus(); return; }
    if (!CFG.API_URL) { showErr("The deal engine isn't connected yet. Check back shortly."); return; }
    busy = true; $("go").disabled = true; $("loading").classList.remove("hidden"); $("results").innerHTML = ""; $("summary").classList.add("hidden");
    try {
      const u = new URL(CFG.API_URL.replace(/\/$/, "") + "/deals");
      u.search = new URLSearchParams({ zip: state.zip, q: state.q, mode: state.mode, radius: state.radius, max: String(state.max) });
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 45000);
      const r = await fetch(u, { signal: ctrl.signal }); clearTimeout(t);
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        const map = { bad_zip: "That zip code doesn't look right.", bad_query: "Type at least 2 letters.", slow_down: "Too many searches. Wait a minute.", keys_missing: "The deal engine is being set up. Try again soon.", ebay_auth: "The eBay connection needs attention. Try again soon." };
        throw new Error(map[data.error] || "eBay didn't answer. Try again in a moment.");
      }
      render(data);
    } catch (e) {
      showErr(e.name === "AbortError" ? "That took too long. Try again." : (e.message || "Something went wrong. Try again."));
    } finally {
      busy = false; $("go").disabled = false; $("loading").classList.add("hidden");
    }
  }

  function init() {
    $("zip").value = state.zip || ""; $("q").value = state.q || ""; $("radius").value = state.radius || "25";
    renderControls(); renderChips();
    $("tabLocal").addEventListener("click", () => { state.mode = "local"; save(); renderControls(); });
    $("tabEnding").addEventListener("click", () => { state.mode = "ending"; save(); renderControls(); });
    $("go").addEventListener("click", run);
    $("q").addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
    $("zip").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 5); });
    if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  init();
})();
