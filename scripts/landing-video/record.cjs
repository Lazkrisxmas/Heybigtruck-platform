// LP18: records the client and provider app videos with no demo banner. Usage: node record.cjs <outDir>
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const BASE = "http://localhost:5055";
const OUT = process.argv[2];
const H = { "x-hbt": "1" };
const PROVIDER_USER = 11; // owner of Trinity Towing & Recovery (demo data)
const SPOT = { lat: 32.758, lng: -97.07 };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Hide everything that says "demo" without changing the app.
const CLEAN = `
  const css = document.createElement('style');
  css.textContent = '.demo-strip{display:none!important}.demo-on .topbar{top:0!important}.demo-on .sidenav{top:0!important;height:100vh!important}';
  const scrub = () => {
    document.querySelectorAll('.tiny, .small, div, span, td').forEach((el) => {
      if (el.children.length === 0 && /^\\s*Demo[:(]/.test(el.textContent || '') && el.style.display !== 'none') el.style.display = 'none';
    });
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n; while ((n = w.nextNode())) {
      if (!/demo|, TX/i.test(n.nodeValue)) continue;
      const v = n.nodeValue.replace(/\\s?\\((?:demo|DEMO)[^)]*\\)/g, '').replace(/\\s?·\\s?DEMO, no real charge/g, '').replace(/\\s?·\\s?[A-Z][A-Za-z .]+, TX\\b/g, '').replace(/,\\s?TX\\b/g, '');
      if (v !== n.nodeValue) n.nodeValue = v;
    }
    // Receipt line "Provider: name · City, TX" is split into text nodes: blank the city part.
    const w2 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const blank = [];
    while ((n = w2.nextNode())) if (n.nodeValue === 'TX' && n.previousSibling && n.previousSibling.nodeValue === ', ') {
      let x = n; for (let i = 0; i < 4 && x; i++) { blank.push(x); x = x.previousSibling; }
    }
    blank.forEach((x) => { if (x.nodeType === 3 && x.nodeValue !== '') x.nodeValue = ''; });
  };
  document.addEventListener('DOMContentLoaded', () => { document.head.appendChild(css); scrub(); new MutationObserver(scrub).observe(document.body, { childList: true, subtree: true, characterData: true }); });
`;

async function signedIn(browser, userId, record) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    geolocation: { latitude: SPOT.lat, longitude: SPOT.lng }, permissions: ["geolocation"], ...(record ? { recordVideo: { dir: record, size: { width: 390, height: 844 } } } : {}) });
  await ctx.addInitScript(CLEAN);
  await ctx.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
  const r = await ctx.request.post(BASE + "/api/auth/demo", { data: { userId }, headers: H });
  if (!r.ok()) throw new Error("demo sign-in failed " + r.status());
  return ctx;
}
async function api(ctx, method, url, data) {
  const r = await ctx.request[method](BASE + "/api" + url, { data, headers: H });
  if (!r.ok()) throw new Error(`${method} ${url} -> ${r.status()} ${await r.text()}`);
  return r.json();
}
async function smoothScroll(page, px, ms = 1200) {
  const steps = 30;
  for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, px / steps); await wait(ms / steps); }
}
async function typeSlow(loc, text) { await loc.click(); await loc.pressSequentially(text, { delay: 45 }); }

async function clientVideo(browser, customerId) {
  const dir = path.join(OUT, "raw-client"); fs.mkdirSync(dir, { recursive: true });
  const ctx = await signedIn(browser, customerId, dir);
  const prov = await signedIn(browser, PROVIDER_USER, null);
  const page = await ctx.newPage();
  const t0 = Date.now(); const marks = [];
  const mark = (label) => marks.push({ at: (Date.now() - t0) / 1000, label });
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" }); await page.waitForLoadState("domcontentloaded"); await wait(1500);
  mark("Truck down? Open HeyBigTruck"); await wait(2500);
  await page.goto(BASE + "/request?service=towing", { waitUntil: "domcontentloaded" }); await page.waitForLoadState("domcontentloaded"); await wait(1500);
  mark("Say what you need"); await wait(800);
  await page.locator("#tt").selectOption({ index: 0 });
  await typeSlow(page.locator("#td"), "2019 Freightliner Cascadia");
  await typeSlow(page.locator("#un"), "T-114");
  await smoothScroll(page, 500);
  await typeSlow(page.locator("#ds"), "Engine quit on the highway shoulder. Need a heavy tow.");
  await smoothScroll(page, 900);
  await wait(500);
  mark("Nearby providers get an alert");
  await page.getByRole("button", { name: /Send to nearby providers/ }).click();
  await page.waitForURL(/\/requests\/\d+/); await page.waitForLoadState("domcontentloaded"); await wait(1500);
  const id = Number(page.url().match(/requests\/(\d+)/)[1]);
  await wait(2500);
  await api(prov, "post", `/provider/offers/${id}/accept`);
  mark("A verified provider accepts"); await page.reload({ waitUntil: "domcontentloaded" }); await page.waitForLoadState("domcontentloaded"); await wait(1500); await wait(2500);
  const quote = await api(prov, "post", `/provider/jobs/${id}/quote`, { amountCents: 65000, note: "Heavy tow to our yard, up to 25 miles" });
  await page.reload({ waitUntil: "domcontentloaded" }); await page.waitForLoadState("domcontentloaded"); await wait(1500);
  mark("See the full price first. No HeyBigTruck fees");
  const price = page.locator(".price").first(); await price.scrollIntoViewIfNeeded(); await wait(3500);
  mark("Pay in the app with Protected Payment");
  await page.getByRole("button", { name: /Approve & pay/ }).scrollIntoViewIfNeeded(); await wait(800);
  await page.getByRole("button", { name: /Approve & pay/ }).click(); await wait(2200);
  await page.goto(BASE + `/requests/${id}/receipt`, { waitUntil: "domcontentloaded" }); await page.waitForLoadState("domcontentloaded"); await wait(1500);
  mark("Receipt with unit number for your fleet"); await wait(3000);
  mark("END");
  const video = page.video(); await ctx.close(); await prov.close();
  fs.renameSync(await video.path(), path.join(OUT, "client-raw.webm"));
  fs.writeFileSync(path.join(OUT, "client-marks.json"), JSON.stringify(marks, null, 1));
  return quote;
}

async function providerVideo(browser, customerId) {
  const dir = path.join(OUT, "raw-provider"); fs.mkdirSync(dir, { recursive: true });
  const cust = await signedIn(browser, customerId, null);
  const ctx = await signedIn(browser, PROVIDER_USER, dir);
  const page = await ctx.newPage();
  const t0 = Date.now(); const marks = [];
  const mark = (label) => marks.push({ at: (Date.now() - t0) / 1000, label });
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" }); await page.waitForLoadState("domcontentloaded"); await wait(1500);
  mark("Jobs come to you. No monthly fee"); await wait(2000);
  const req = await api(cust, "post", "/customer/requests", { mode: "quick", service: "towing", truckType: "Semi / Class 8", truckDetails: "2021 Volvo VNL", unitNumber: "U-27",
    description: "Steer axle damage after a curb strike. Truck can't move.", urgency: "urgent", lat: SPOT.lat, lng: SPOT.lng, address: "Eastbound shoulder near mile marker 28" });
  await page.goto(BASE + "/requests", { waitUntil: "domcontentloaded" }); await page.waitForLoadState("domcontentloaded"); await wait(1500);
  mark("See the job before you accept"); await wait(3000);
  mark("Accept, and the customer's details unlock");
  await page.locator(".card", { hasText: "Steer axle damage" }).getByRole("button", { name: /^Accept$/ }).first().click();
  await page.waitForURL(/\/jobs\/\d+/); await page.waitForLoadState("domcontentloaded"); await wait(1500); await wait(2000);
  const amount = page.getByPlaceholder("e.g. 500");
  await amount.scrollIntoViewIfNeeded();
  mark("Set your own price. See our commission before you send");
  await typeSlow(amount, "650"); await wait(1200);
  await page.locator(".price").first().scrollIntoViewIfNeeded(); await wait(3500);
  await page.getByRole("button", { name: /Send quote/ }).click(); await wait(1500);
  const job = await api(cust, "get", `/customer/requests/${req.id}`);
  await api(cust, "post", `/customer/requests/${req.id}/quotes/${job.quote.id}/pay`, { expectedTotalCents: job.quote.total_cents, method: "card" });
  await page.reload({ waitUntil: "domcontentloaded" }); await page.waitForLoadState("domcontentloaded"); await wait(1500);
  mark("Paid in the app. Every payout shows what you receive");
  await page.locator(".alert.ok").first().scrollIntoViewIfNeeded(); await wait(4000);
  mark("END");
  const video = page.video(); await ctx.close(); await cust.close();
  fs.renameSync(await video.path(), path.join(OUT, "provider-raw.webm"));
  fs.writeFileSync(path.join(OUT, "provider-marks.json"), JSON.stringify(marks, null, 1));
}

(async () => {
  const browser = await chromium.launch();
  await clientVideo(browser, Number(process.argv[3]));
  await providerVideo(browser, Number(process.argv[4]));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
