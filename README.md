# FlipFinder 🔎💰

Enter your zip code → find cheap items you can resell, priced against live eBay data, with profit after fees.

**Live:** https://ascendaiagencyusa-art.github.io/flipfinder/

## Two modes
- **📍 Local pickup near me:** live eBay listings for local pickup within 10–100 miles of your zip, under your max price.
- **⏱️ Auctions ending soon:** auctions about to end, with the current bid plus shipping to your zip.

## How it stays accurate
- All data comes from **eBay's official Browse API**: live listings, no scraping, no guessing.
- Each candidate is priced against **current eBay listings of the same item in the same condition**:
  - **Exact match** uses eBay's catalog ID (EPID) when the listing has one; otherwise a cleaned-up title search in the same category.
  - Outliers (IQR), "for parts", "box only", "broken" and similar listings are removed.
  - **Resale estimate = 35th percentile** of comps (conservative: lower than most competing listings).
  - **Profit = resale − eBay fees (13.6% + $0.40) − your cost.**
  - **Confidence:** High = exact catalog match + 8+ comps + tight price spread. Medium = 8+ title-matched comps. Low = verify yourself.
- Every result has **"Check comps"** links so you can verify the numbers in one tap.

**Limits (honest):** eBay doesn't give sold-price data to new developers, so resale uses current *listing* prices, set conservatively. Auction prices can still rise before they end. Always check the item in person.

## Setup (already done)
- App: GitHub Pages (this repo).
- Deal engine: Cloudflare Worker `flipfinder` (`worker/worker.js`) at https://flipfinder.ascendai-agency.workers.dev
- eBay keys are Worker secrets: `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET` (Cloudflare → Workers & Pages → flipfinder → Settings → Variables and Secrets). Never put them in this repo.
- Free limits: eBay 5,000 API calls/day (about 300 searches), Cloudflare 100,000 requests/day.
