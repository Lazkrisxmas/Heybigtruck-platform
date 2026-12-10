import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import bcrypt from "bcryptjs";
import { config } from "../config.ts";
import { one, q } from "../db.ts";
import { sha256 } from "./auth.ts";
import { getSettings } from "./settings.ts";
import { sweepVerification } from "./verify.ts";

/**
 * Attack lab (demo app only). Each scenario plays a realistic attacker against a private copy of the API
 * (same code, same database), using throw-away "LAB" accounts placed far away from real demo data,
 * then deletes everything it created. Results are stored in lab_runs.
 */
export interface Check { title: string; attack: string; expect: string; got: string; pass: boolean }
export interface LabReport { scenario: string; title: string; passed: number; failed: number; ms: number; checks: Check[]; devil: string[] }

export const SCENARIOS = {
  data_theft: {
    title: "Overseas hacker tries to steal data",
    story: "An attacker abroad scripts the API: no login, forged cookies, other people's ids, SQL injection, cross-site posts, code guessing and account guessing.",
    devil: [
      "These checks cover the app's own doors. A stolen phone with an open session, or a staff member tricked into giving a code, is still a risk: keep admin sessions short (12 h) and teach staff never to share codes.",
      "The database host, Replit secrets and GitHub access are outside this lab. Turn on 2-step sign-in on those accounts before go-live.",
      "Text codes can be stolen with a SIM swap. For admin accounts, an authenticator app is stronger (go-live item).",
    ],
  },
  fake_flood: {
    title: "Competitor floods fake bookings and fake addresses",
    story: "A rival opens throw-away accounts, drops pins far from where their phone is, and posts request after request to tie providers up.",
    devil: [
      "Buying many real phone numbers (about $1 each) beats per-account limits. The answer is in the data: new accounts with repeated far-away pins and provider reports get blocked by phone.",
      "A real driver can book for a truck that is far away (a dispatcher). The pin check flags, it does not block, so providers decide.",
      "If GPS is denied, there is no comparison. Those requests are marked 'no GPS' for staff.",
    ],
  },
  traffic_flood: {
    title: "Traffic flood (overloading the app)",
    story: "One machine fires hundreds of searches at once, sends oversized bodies, and fakes its IP address in headers to dodge limits.",
    devil: [
      "A flood from thousands of machines (botnet) is stopped at the edge, not in the app. Cloudflare's free DDoS protection and a rate-limit rule are on the go-live list.",
      "The IP check relies on exactly one proxy (Replit or Cloudflare) in front of the app. If the app is ever opened directly, the IP header could be faked.",
    ],
  },
  payment_tamper: {
    title: "Payment tampering",
    story: "A customer edits the price in the browser, pays someone else's quote, pays twice; a provider re-prices after payment; a technician tries to send quotes.",
    devil: [
      "Payments are simulated in the demo. With real cards (Stripe), chargebacks and stolen cards are a new risk: use Stripe Radar and 3-D Secure.",
      "If in-app payment is switched off, the app can't prove what was paid. Price agreements still stay on record in the app.",
    ],
  },
  verification_dodge: {
    title: "Provider dodges verification (fake or old truck photos)",
    story: "A provider uploads old photos, reuses another company's pictures, fakes a VIN, skips the roadworthiness checklist, and tries to approve their own truck.",
    devil: [
      "A web app can't fully stop someone choosing a gallery photo on some phones. The one-time code in the plate shot, upload time, GPS and staff review close most of that gap; a native app would close it fully.",
      "A truck can pass today and break down next month. Re-checks every 180 days, the arrival photo on every road call, and the customer's 'matches the profile?' answer catch drift.",
      "Staff are the last line. A rushed reviewer approving everything defeats the system: spot-check approvals weekly.",
    ],
  },
  offapp_evasion: {
    title: "Provider disguises contact details to move the job off the app",
    story: "Spelled-out or spaced phone numbers, 'venm0' and 'z3lle', social handles, 'pay me cash and skip the app'. Scenario 22 from the 50-scenario list.",
    devil: [
      "A determined person can still say their number out loud on a phone call. The app can't hear calls; the 'not protected' rule and in-app-only reviews and discounts are what keep them in.",
      "A number written as a picture (photo of a business card) isn't read yet. Staff can spot it in chat photos; reading text in images is a later step.",
      "Flags never block: blocking honest talk pushes people off the app faster than any leak.",
    ],
  },
  phishing_link: {
    title: "Fake HeyBigTruck support link in chat",
    story: "A scammer sends 'HeyBigTruck support: verify your card' with a look-alike website, or a shortened payment link. Scenarios 24 and 43.",
    devil: [
      "A scammer who calls the customer directly never touches the app. The sign-in screen, the text message and the chat all say staff never ask for codes or cards, but people still get fooled.",
      "New look-alike spellings appear all the time; the list in the code needs updating when staff see a new one.",
    ],
  },
  gps_spoof: {
    title: "Fake GPS: teleporting trucks and ghost arrivals",
    story: "A provider uses a fake-location app so the truck 'jumps' across the map, then taps Arrived from miles away to start the clock. Scenarios 19 and 20.",
    devil: [
      "A careful spoofer moves the fake pin at believable speeds. That passes the speed check; the arrival photo, the customer's 'does it match?' answer and the distance at arrival are the backstop.",
      "Rural dead zones cause real jumps. That's why one bad ping is ignored quietly and only repeated jumps raise a signal, and nothing ever blocks a live job.",
      "A web app can't detect 'mock location' apps the way a native app can (go-live item for the native app).",
    ],
  },
  price_hostage: {
    title: "Price doubles after the truck is hooked",
    story: "The provider quotes $400, hooks the truck, then demands $900. Scenario 23 (hostage fees).",
    devil: [
      "Some price rises are honest: the job turns out bigger than described. The warning says 'higher than the first quote', it doesn't accuse, and the provider's note explains why.",
      "A provider could quote high from the start. Rate guides on profiles and reviews on price are the answer there, not this check.",
      "A customer could falsely report. Reports go to a person; nothing happens to the provider automatically.",
    ],
  },
  chameleon: {
    title: "Banned or cloned businesses coming back",
    story: "A business copies another carrier's USDOT number, a provider books fake jobs with their own second account, and a banned customer returns with a new SIM. Scenarios 1, 2, 15 and 32.",
    devil: [
      "A new phone AND a new device AND a new network looks like a new person. A manual FMCSA SAFER check and document review are the stronger tool against cloned carriers.",
      "Families and small fleets share phones and Wi-Fi. That's why a shared connection is a small signal and only a shared device or phone number is a big one, and staff decide.",
      "Footprints are stored as one-way hashes, never shown to users, and only compared for safety.",
    ],
  },
} as const;
export type ScenarioId = keyof typeof SCENARIOS;

/* ---------------------------------------------------------------- helpers */
const LAB_TAG = "__lab__";
const labPhone = () => "+1555" + String(crypto.randomInt(1_000_000, 9_999_999));
const fakeIp = () => `10.${crypto.randomInt(1, 255)}.${crypto.randomInt(1, 255)}.${crypto.randomInt(1, 255)}`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const photoBytes = () => Buffer.concat([PNG, crypto.randomBytes(96)]);
const LAB_LAT = 0.5, LAB_LNG = 0.5; // open ocean: no real provider is near

class Client {
  cookie = "";
  constructor(private base: string, public ip = fakeIp()) {}
  /** `ip` is the attacker's real address (what our one proxy appends last). `spoof` is a made-up address the attacker adds in front. */
  async call(method: string, p: string, body?: unknown, o: { csrf?: boolean; origin?: string; cookie?: string; spoof?: string; raw?: string } = {}) {
    const headers: Record<string, string> = { "X-Forwarded-For": o.spoof ? `${o.spoof}, ${this.ip}` : this.ip };
    if (o.csrf !== false) headers["x-hbt"] = "1";
    if (o.origin) headers.origin = o.origin;
    const ck = o.cookie ?? this.cookie;
    if (ck) headers.cookie = ck;
    let payload: string | undefined;
    if (o.raw !== undefined) { headers["content-type"] = "application/json"; payload = o.raw; }
    else if (body !== undefined) { headers["content-type"] = "application/json"; payload = JSON.stringify(body); }
    const r = await fetch(this.base + p, { method, headers, body: payload });
    const set = r.headers.get("set-cookie");
    if (set && o.cookie === undefined) { const m = set.match(/hbt_sid=([^;]+)/); if (m) this.cookie = `hbt_sid=${m[1]}`; }
    const text = await r.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, json, headers: r.headers };
  }
  get = (p: string, o = {}) => this.call("GET", p, undefined, o);
  post = (p: string, b: unknown = {}, o = {}) => this.call("POST", p, b, o);
  put = (p: string, b: unknown, o = {}) => this.call("PUT", p, b, o);
  async upload(buf: Buffer, name = "photo.jpg") {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(buf)]), name);
    const r = await fetch(this.base + "/api/files", { method: "POST", headers: { "x-hbt": "1", cookie: this.cookie, "X-Forwarded-For": this.ip }, body: form });
    return { status: r.status, json: await r.json().catch(() => null) };
  }
}

interface Ctx { base: string; users: number[]; providers: number[]; checks: Check[] }

async function session(ctx: Ctx, userId: number) {
  const token = crypto.randomBytes(32).toString("base64url");
  await q("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2, now() + interval '1 hour')", [sha256(token), userId]);
  const c = new Client(ctx.base);
  c.cookie = `hbt_sid=${token}`;
  return c;
}
async function labCustomer(ctx: Ctx, name: string, daysOld = 0) {
  const u = await one(`INSERT INTO users(kind,name,phone,company,phone_verified_at,created_at) VALUES ('customer',$1,$2,$3,now(), now() - make_interval(days => $4)) RETURNING id, phone`,
    ["LAB " + name, labPhone(), LAB_TAG, daysOld]);
  ctx.users.push(u.id);
  return { id: u.id as number, phone: u.phone as string, c: await session(ctx, u.id) };
}
async function labProvider(ctx: Ctx, name: string) {
  const p = await one(`INSERT INTO providers(name,business_type,categories,lat,lng,radius_miles,status,tier,subscription,city,state)
      VALUES ($1,'Towing & recovery',ARRAY['towing','repair'],$2,$3,60,'approved','premium','active','Lab','TX') RETURNING id`, ["LAB " + name, LAB_LAT, LAB_LNG]);
  ctx.providers.push(p.id);
  const hash = await bcrypt.hash(crypto.randomBytes(12).toString("hex"), 4);
  const mk = async (role: string) => {
    const u = await one(`INSERT INTO users(kind,name,email,phone,password_hash,provider_id,provider_role,company,phone_verified_at)
        VALUES ('provider',$1,$2,$3,$4,$5,$6,$7,now()) RETURNING id`, [`LAB ${name} ${role}`, `lab-${crypto.randomUUID()}@lab.invalid`, labPhone(), hash, p.id, role, LAB_TAG]);
    ctx.users.push(u.id);
    return { id: u.id as number, c: await session(ctx, u.id) };
  };
  const owner = await mk("owner");
  return { id: p.id as number, owner, mk };
}
async function labAdmin(ctx: Ctx, role = "operations", password?: string) {
  const u = await one(`INSERT INTO users(kind,name,email,phone,password_hash,admin_role,company,phone_verified_at) VALUES ('admin',$1,$2,$3,$4,$5,$6,now()) RETURNING id, email`,
    [`LAB staff ${role}`, `lab-${crypto.randomUUID()}@lab.invalid`, labPhone(), await bcrypt.hash(password ?? crypto.randomBytes(12).toString("hex"), 4), role, LAB_TAG]);
  ctx.users.push(u.id);
  return { id: u.id as number, email: u.email as string, c: await session(ctx, u.id) };
}
const towRequest = (extra: object = {}) => ({ mode: "quick", service: "towing", truckType: "Semi / Class 8", description: "LAB test request, not real", urgency: "urgent",
  lat: LAB_LAT + 0.01, lng: LAB_LNG + 0.01, deviceLat: LAB_LAT + 0.01, deviceLng: LAB_LNG + 0.01, ...extra });

function check(ctx: Ctx, title: string, attack: string, expect: string, got: string, pass: boolean) {
  ctx.checks.push({ title, attack, expect, got, pass });
}
const st = (r: { status: number; json: any }) => `${r.status}${r.json?.code ? ` ${r.json.code}` : ""}`;

/* ---------------------------------------------------------------- scenarios */
async function dataTheft(ctx: Ctx) {
  const anon = new Client(ctx.base);
  const paths = ["/api/customer/requests", "/api/provider/offers", "/api/admin/overview", "/api/admin/customers", "/api/threads"];
  const res = await Promise.all(paths.map((p) => anon.get(p)));
  check(ctx, "No login, no data", "Call private customer, provider and admin APIs without signing in", "401 for every call", res.map(st).join(", "), res.every((r) => r.status === 401));

  const forged = await anon.get("/api/admin/overview", { cookie: "hbt_sid=" + crypto.randomBytes(32).toString("base64url") });
  check(ctx, "Forged session cookie", "Send a made-up session cookie", "401", st(forged), forged.status === 401);

  const a = await labCustomer(ctx, "Victim");
  const b = await labCustomer(ctx, "Snoop");
  const prov = await labProvider(ctx, "Outsider");
  const custAdmin = await Promise.all(["/api/admin/customers", "/api/admin/audit", "/api/admin/payments"].map((p) => a.c.get(p)));
  check(ctx, "Customer can't open admin", "Signed-in customer calls admin APIs", "403", custAdmin.map(st).join(", "), custAdmin.every((r) => r.status === 403));
  const provAdmin = await prov.owner.c.get("/api/admin/providers");
  check(ctx, "Provider can't open admin", "Signed-in provider calls the admin provider list", "403", st(provAdmin), provAdmin.status === 403);

  const up = await a.c.upload(photoBytes());
  const reqA = await a.c.post("/api/customer/requests", towRequest({ photos: up.json?.id ? [up.json.id] : [] }));
  const rid = reqA.json?.id;
  const idor = await Promise.all([b.c.get(`/api/customer/requests/${rid}`), b.c.get(`/api/requests/${rid}/messages`)]);
  check(ctx, "Other people's requests (ID guessing)", "Customer B opens customer A's request and chat by changing the number in the address", "404 (looks like it doesn't exist)", idor.map(st).join(", "), idor.every((r) => r.status === 404));
  const photo = await b.c.get(`/api/files/${up.json?.id}`);
  check(ctx, "Other people's photos", "Customer B downloads customer A's truck photo", "403", st(photo), photo.status === 403);

  const feed = await prov.owner.c.get("/api/provider/offers");
  const offer = feed.json?.offers?.find((o: any) => o.id === rid);
  const raw = JSON.stringify(offer ?? {});
  check(ctx, "Phone and exact spot hidden before accepting", "Provider reads the job alert to harvest phone numbers and exact locations", "Alert shows no phone and only a rounded location",
    offer ? (raw.includes(a.phone) || offer.lat !== undefined ? "phone or exact location leaked" : `approx ${offer.approx_lat}, ${offer.approx_lng}; no phone`) : "offer not found", !!offer && !raw.includes(a.phone) && offer.lat === undefined);
  const job = await prov.owner.c.get(`/api/provider/jobs/${rid}`);
  check(ctx, "Job details before accepting", "Provider opens full job details without accepting", "404", st(job), job.status === 404);

  const sqli = await Promise.all([
    anon.get(`/api/public/providers?lat=0&lng=0&brand=${encodeURIComponent("' OR 1=1--")}`),
    anon.get(`/api/public/providers?lat=0&lng=0&service=${encodeURIComponent("towing'; DROP TABLE users;--")}`),
    anon.get(`/api/public/providers/${encodeURIComponent("1 OR 1=1")}`),
  ]);
  const usersOk = !!(await one("SELECT 1 FROM users LIMIT 1"));
  check(ctx, "SQL injection", "Put SQL commands into search filters and ids", "Rejected or treated as plain text; no server error; tables intact",
    sqli.map(st).join(", ") + (usersOk ? "; users table intact" : "; USERS TABLE MISSING"), sqli.every((r) => r.status < 500) && usersOk && sqli[0].json?.length === 0);

  const noHeader = await a.c.post("/api/customer/requests", towRequest(), { csrf: false });
  const evil = await a.c.post("/api/customer/requests", towRequest(), { origin: "https://evil.example" });
  check(ctx, "Cross-site request forgery", "A hostile website makes the victim's browser post a request", "403 for both", `${st(noHeader)}, ${st(evil)}`, noHeader.status === 403 && evil.status === 403);

  const phone = labPhone();
  const start = await anon.post("/api/auth/customer/start", { phone });
  const wrong = start.json?.demoCode === "000000" ? "111111" : "000000";
  let lastWrong = 0;
  for (let i = 0; i < 5; i++) lastWrong = (await anon.post("/api/auth/verify", { challenge: start.json?.challenge, code: wrong })).status;
  const locked = await anon.post("/api/auth/verify", { challenge: start.json?.challenge, code: start.json?.demoCode ?? "000000" });
  check(ctx, "Guessing the text code", "Try codes one after another on the same challenge", "Locked after 5 wrong codes (even the right one is refused)", `wrong=${lastWrong}, then right code=${st(locked)}`, locked.status === 429);

  const known = await anon.post("/api/auth/customer/start", { phone: a.phone });
  const unknown = await anon.post("/api/auth/customer/start", { phone: labPhone() });
  const shape = (r: any) => Object.keys(r.json ?? {}).sort().join(",");
  check(ctx, "Which phone numbers have accounts?", "Enter a known and an unknown phone number and compare the answers", "Same answer for both (a code is sent)",
    `known: ${known.status} {${shape(known)}} · unknown: ${unknown.status} {${shape(unknown)}}`, known.status === 200 && unknown.status === 200 && shape(known) === shape(unknown));

  const trav = await Promise.all([anon.get("/api/files/..%2F..%2Fetc%2Fpasswd"), anon.get("/api/files/999999999")]);
  check(ctx, "Reading server files", "Ask for ../../etc/passwd and random file ids", "400 or 404, never a file", trav.map(st).join(", "), trav.every((r) => [400, 403, 404].includes(r.status)));

  await a.c.call("PATCH", "/api/customer/me", { name: "LAB Victim", company: LAB_TAG, kind: "admin", admin_role: "owner" });
  const after = await one("SELECT kind, admin_role FROM users WHERE id=$1", [a.id]);
  check(ctx, "Promote yourself to admin", "Customer adds kind=admin and admin_role=owner to a profile update", "Extra fields ignored", `kind=${after.kind}, admin_role=${after.admin_role ?? "none"}`, after.kind === "customer" && !after.admin_role);

  const pw = crypto.randomBytes(9).toString("hex") + "Aa1";
  const staff = await labAdmin(ctx, "support", pw);
  const signin = await anon.post("/api/auth/staff/signin", { email: staff.email, password: pw });
  check(ctx, "Stolen staff password", "Sign in as staff with the right email and password", "Still asks for a text code", signin.json?.signedIn ? "signed straight in" : signin.json?.challenge ? "code required" : st(signin), !!signin.json?.challenge && !signin.json?.signedIn);
  const demo = await anon.post("/api/auth/demo", { userId: a.id });
  check(ctx, "Demo sign-in on a real account", "Use the demo picker API to sign in as a non-demo account", "403", st(demo), demo.status === 403);

  const health = await anon.get("/api/health");
  const csp = health.headers.get("content-security-policy") ?? "";
  check(ctx, "Browser security headers", "Look for missing protections (script injection, sniffing, framing)", "CSP, nosniff and frame protection on; no X-Powered-By",
    `CSP ${csp ? "on" : "off"}, nosniff ${health.headers.get("x-content-type-options") ?? "off"}, frame ${health.headers.get("x-frame-options") ?? "off"}, powered-by ${health.headers.get("x-powered-by") ?? "hidden"}`,
    !!csp && health.headers.get("x-content-type-options") === "nosniff" && !!health.headers.get("x-frame-options") && !health.headers.get("x-powered-by"));
}

async function fakeFlood(ctx: Ctx) {
  const s = await getSettings();
  const prov = await labProvider(ctx, "Target");
  const fresh = await labCustomer(ctx, "Burner");
  const posts = [];
  for (let i = 0; i < s.new_account_max_active + 1; i++) posts.push(await fresh.c.post("/api/customer/requests", towRequest()));
  const last = posts[posts.length - 1];
  check(ctx, "New throw-away account posts again and again", `A brand-new account posts ${s.new_account_max_active + 1} requests in a row`, `Request ${s.new_account_max_active + 1} refused (new accounts: ${s.new_account_max_active} active)`,
    posts.map(st).join(", "), posts.slice(0, -1).every((r) => r.status === 201) && last.status === 429 && last.json?.code === "active_limit");

  const old = await labCustomer(ctx, "Older account", 30);
  const far = await old.c.post("/api/customer/requests", towRequest({ deviceLat: LAB_LAT + 4.5, deviceLng: LAB_LNG + 0.2 }));
  const row = far.json?.id ? await one("SELECT location_flag FROM requests WHERE id=$1", [far.json.id]) : null;
  check(ctx, "Fake address (pin far from the phone)", "Phone GPS says one place, the pin is dropped about 300 miles away", "Request is flagged for staff, not silently accepted",
    `${st(far)}, flag=${row?.location_flag || "none"}`, far.status === 201 && String(row?.location_flag).startsWith("mismatch"));
  const feed = await prov.owner.c.get("/api/provider/offers");
  const o = feed.json?.offers?.find((x: any) => x.id === far.json?.id);
  check(ctx, "Provider is warned before driving out", "Same fake-pin request reaches a provider", "Alert shows 'pin far from the phone' warning", o ? `warning=${o.location_warning}` : "offer not found", !!o?.location_warning);
  const nogps = await old.c.post("/api/customer/requests", towRequest({ deviceLat: undefined, deviceLng: undefined }));
  const ng = nogps.json?.id ? await one("SELECT location_flag FROM requests WHERE id=$1", [nogps.json.id]) : null;
  check(ctx, "Hiding the phone's location", "Post with GPS turned off so nothing can be compared", "Marked 'no GPS' for staff", `${st(nogps)}, flag=${ng?.location_flag || "none"}`, ng?.location_flag === "no_gps");

  const phone = labPhone();
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push(await new Client(ctx.base).post("/api/auth/customer/start", { phone })); // a new IP every time
  check(ctx, "Text-bombing one number from many IPs", "Ask for 6 codes for the same phone, each from a different IP", "6th refused (5 codes per phone per hour)",
    codes.map(st).join(", "), codes.slice(0, 5).every((r) => r.status === 200) && codes[5].status === 429 && codes[5].json?.code === "otp_phone_limit");

  const ops = await labAdmin(ctx, "operations");
  const rid = posts[0].json?.id;
  await prov.owner.c.post(`/api/provider/offers/${rid}/accept`);
  const rep = await prov.owner.c.post(`/api/provider/jobs/${rid}/report`, { reason: "LAB: nobody at the pin, phone off" });
  const block = await ops.c.post(`/api/admin/customers/${fresh.id}/block`, { blocked: true, reason: "LAB fake requests" });
  const afterBlock = await fresh.c.get("/api/customer/requests");
  const again = await new Client(ctx.base).post("/api/auth/customer/start", { phone: fresh.phone });
  check(ctx, "Report, block, and lock out", "Provider reports the fake job; staff block the account; the attacker tries to keep using it and sign up again",
    "Report saved; session ends (401); the phone can't get a new code (403)", `report ${st(rep)}, block ${st(block)}, session ${st(afterBlock)}, new code ${st(again)}`,
    rep.status === 201 && block.status === 200 && afterBlock.status === 401 && again.status === 403);
}

async function trafficFlood(ctx: Ctx, extraServer: (limit: number) => Promise<{ base: string; close: () => Promise<void> }>) {
  const limit = 60;
  const srv = await extraServer(limit);
  try {
    const attacker = new Client(srv.base);
    const t0 = Date.now();
    const results: number[] = [];
    for (let wave = 0; wave < 5; wave++) {
      const batch = await Promise.all(Array.from({ length: 60 }, () => attacker.get(`/api/public/providers?lat=32.78&lng=-96.8&maxMiles=100`)));
      results.push(...batch.map((r) => r.status));
    }
    const ok = results.filter((x) => x === 200).length, limited = results.filter((x) => x === 429).length;
    check(ctx, "300 searches at once from one machine", `Fire 300 searches in 5 waves (limit set to ${limit} a minute for this test)`, `About ${limit} answered, the rest refused with 429`,
      `${ok} answered, ${limited} refused, ${results.length - ok - limited} other, ${Date.now() - t0} ms`, ok <= limit + 2 && limited >= 200 && ok + limited === results.length);

    const h0 = Date.now();
    const health = await new Client(srv.base).get("/api/health");
    const hms = Date.now() - h0;
    const normal = await new Client(srv.base).get(`/api/public/providers?lat=32.78&lng=-96.8&maxMiles=50`);
    check(ctx, "Everyone else still gets in", "While the attacker is blocked, a normal visitor searches", "Health check and search answer, health under 1 second",
      `health ${health.status} in ${hms} ms (db ${health.json?.db_ms} ms), search ${normal.status}`, health.status === 200 && hms < 1000 && normal.status === 200);

    const spoof = await Promise.all(Array.from({ length: 20 }, () => attacker.get(`/api/public/providers?lat=32.78&lng=-96.8`, { spoof: fakeIp() })));
    const spoofOk = spoof.filter((r) => r.status === 200).length;
    check(ctx, "Faking a new IP on every request", "Put a different made-up IP in the X-Forwarded-For header each time", "Still blocked (the app trusts only the address its proxy adds)",
      `${spoofOk} of 20 got through`, spoofOk === 0);

    const big = await attacker.call("POST", "/api/auth/customer/start", undefined, { raw: JSON.stringify({ phone: "2145550000", name: "x".repeat(200_000) }) });
    check(ctx, "Oversized request body", "Send a 200 KB body to a sign-in endpoint", "413 (refused before it's processed)", st(big), big.status === 413);
  } finally { await srv.close(); }
}

async function paymentTamper(ctx: Ctx) {
  const s = await getSettings();
  const prov = await labProvider(ctx, "Seller");
  const cust = await labCustomer(ctx, "Buyer", 30);
  const other = await labCustomer(ctx, "Stranger", 30);
  const r = await cust.c.post("/api/customer/requests", towRequest());
  const rid = r.json?.id;
  await prov.owner.c.post(`/api/provider/offers/${rid}/accept`);
  const qt = await prov.owner.c.post(`/api/provider/jobs/${rid}/quote`, { amountCents: 50000, note: "LAB" });
  const qid = qt.json?.quoteId, total = qt.json?.total_cents;
  if (!s.payments_enabled) {
    const off = await cust.c.post(`/api/customer/requests/${rid}/quotes/${qid}/pay`, { expectedTotalCents: total });
    check(ctx, "Payments switched off", "Try to pay while admin has in-app payment off", "Refused with 'payments_off'", st(off), off.status === 409 && off.json?.code === "payments_off");
    return;
  }
  const cheap = await cust.c.post(`/api/customer/requests/${rid}/quotes/${qid}/pay`, { expectedTotalCents: 100 });
  check(ctx, "Changing the price in the browser", `Customer edits the total from ${total} cents to 100 cents before paying`, "Refused (409); the server's price is the only price", st(cheap), cheap.status === 409);
  const neg = await cust.c.post(`/api/customer/requests/${rid}/quotes/${qid}/pay`, { expectedTotalCents: -500 });
  check(ctx, "Negative amount", "Send a negative payment amount", "400", st(neg), neg.status === 400);
  const steal = await other.c.post(`/api/customer/requests/${rid}/quotes/${qid}/pay`, { expectedTotalCents: total });
  check(ctx, "Paying someone else's quote", "A different customer pays this quote (to mark it paid or attach their card)", "404", st(steal), steal.status === 404);
  const [p1, p2] = await Promise.all([1, 2].map(() => cust.c.post(`/api/customer/requests/${rid}/quotes/${qid}/pay`, { expectedTotalCents: total })));
  const pays = await one<{ n: number }>("SELECT count(*)::int n FROM payments WHERE request_id=$1", [rid]);
  check(ctx, "Paying twice at the same moment", "Double-tap Pay: two payments sent at once", "Exactly one payment recorded", `${st(p1)}, ${st(p2)}; payments=${pays?.n}`, pays?.n === 1 && [p1.status, p2.status].sort().join() === "200,409");
  const requote = await prov.owner.c.post(`/api/provider/jobs/${rid}/quote`, { amountCents: 90000 });
  check(ctx, "Raising the price after payment", "Provider sends a higher quote once the customer paid", "409", st(requote), requote.status === 409);
  const pm = await one("SELECT total_cents, provider_payout_cents, platform_cents, discount_cents FROM payments WHERE request_id=$1", [rid]);
  check(ctx, "Money adds up", "Compare what the customer paid with payout plus platform", "total = provider payout + HeyBigTruck share", pm ? `${pm.total_cents} = ${pm.provider_payout_cents} + ${pm.platform_cents}` : "no payment",
    !!pm && pm.total_cents === pm.provider_payout_cents + pm.platform_cents && pm.total_cents === total);

  const r2 = await cust.c.post("/api/customer/requests", towRequest());
  await prov.owner.c.post(`/api/provider/offers/${r2.json?.id}/accept`);
  await prov.owner.c.post(`/api/provider/jobs/${r2.json?.id}/status`, { status: "in_progress" });
  const doneUnpaid = await prov.owner.c.post(`/api/provider/jobs/${r2.json?.id}/status`, { status: "done" });
  check(ctx, "Closing a job without paying in the app", "Provider marks a job done so the customer pays cash outside the app", "409 'unpaid'", st(doneUnpaid), doneUnpaid.status === 409);
  const tech = await prov.mk("technician");
  const techQuote = await tech.c.post(`/api/provider/jobs/${r2.json?.id}/quote`, { amountCents: 1000 });
  check(ctx, "Technician sets the price", "A technician account sends a quote", "403 (owner or dispatcher only)", st(techQuote), techQuote.status === 403);
  const intruder = await labProvider(ctx, "Intruder");
  const foreign = await intruder.owner.c.post(`/api/provider/jobs/${r2.json?.id}/quote`, { amountCents: 1000 });
  check(ctx, "Quoting another business's job", "A different provider sends a quote on this job", "404", st(foreign), foreign.status === 404);
  const weird = await Promise.all([12.5, 1e12, "500"].map((v) => prov.owner.c.post(`/api/provider/jobs/${r2.json?.id}/quote`, { amountCents: v })));
  check(ctx, "Odd amounts", "Send 12.5 cents, a trillion cents, and text instead of a number", "400 for all", weird.map(st).join(", "), weird.every((x) => x.status === 400));
}

async function verificationDodge(ctx: Ctx) {
  const a = await labProvider(ctx, "Honest");
  const b = await labProvider(ctx, "Copycat");
  const ops = await labAdmin(ctx, "operations");
  const truck = { kind: "truck", title: "LAB wrecker", year: 2019, make: "Peterbilt", model: "567", plate: "LAB123", vin: "1XPBD49X1KD000001", services: ["towing"],
    checklist: { annual_inspection: true, tires: true, lights: true, brakes: true, no_leaks: true, safety_gear: true, inspection_date: new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10) } };
  const asset = (await a.owner.c.post("/api/provider/assets", truck)).json?.id;
  const empty = await a.owner.c.post(`/api/provider/assets/${asset}/submit`);
  check(ctx, "Submitting with no photos", "Ask for the Verified badge without any proof", "400 with the list of missing shots", `${st(empty)}: ${String(empty.json?.error ?? "").slice(0, 80)}`, empty.status === 400);

  const fake = await a.owner.c.upload(Buffer.from("this is not an image, just text pretending"), "truck.jpg");
  check(ctx, "A file pretending to be a photo", "Upload a text file renamed truck.jpg", "400 (checked by content, not by name)", st(fake), fake.status === 400);

  const oldPhoto = await a.owner.c.upload(photoBytes());
  await new Promise((r) => setTimeout(r, 1100));
  const code = (await a.owner.c.post("/api/provider/assets/capture-code")).json?.code;
  const early = await a.owner.c.post(`/api/provider/assets/${asset}/photos`, { fileId: oldPhoto.json?.id, shot: "front", code });
  check(ctx, "Old photo from the gallery", "Upload a photo first, then start the live capture and attach the earlier photo", "400 (taken before the capture started)", st(early), early.status === 400);

  const expired = (await a.owner.c.post("/api/provider/assets/capture-code")).json?.code;
  await q("UPDATE capture_challenges SET expires_at = now() - interval '1 minute' WHERE code=$1 AND provider_id=$2", [expired, a.id]);
  const p1 = await a.owner.c.upload(photoBytes());
  const exp = await a.owner.c.post(`/api/provider/assets/${asset}/photos`, { fileId: p1.json?.id, shot: "front", code: expired });
  check(ctx, "Expired capture code", "Reuse a capture code after its 15 minutes", "400", st(exp), exp.status === 400);

  const bCode = (await b.owner.c.post("/api/provider/assets/capture-code")).json?.code;
  const borrowed = await a.owner.c.post(`/api/provider/assets/${asset}/photos`, { fileId: p1.json?.id, shot: "front", code: bCode });
  check(ctx, "Borrowing another business's code", "Use a capture code that belongs to a different provider", "400", st(borrowed), borrowed.status === 400);

  const bytes: Record<string, Buffer> = { front: photoBytes(), side: photoBytes(), plate: photoBytes() };
  for (const shot of ["front", "side", "plate"]) {
    const f = await a.owner.c.upload(bytes[shot]);
    await a.owner.c.post(`/api/provider/assets/${asset}/photos`, { fileId: f.json?.id, shot, code, lat: LAB_LAT, lng: LAB_LNG });
  }
  const bAsset = (await b.owner.c.post("/api/provider/assets", { ...truck, title: "LAB copied wrecker", plate: "LAB999" })).json?.id;
  const bc = (await b.owner.c.post("/api/provider/assets/capture-code")).json?.code;
  const stolen = await b.owner.c.upload(bytes.front);
  const copy = await b.owner.c.post(`/api/provider/assets/${bAsset}/photos`, { fileId: stolen.json?.id, shot: "front", code: bc });
  check(ctx, "Copying another company's truck photo", "Copycat uploads the exact same picture as the honest provider", "400 'already used by another business'", `${st(copy)}: ${String(copy.json?.error ?? "").slice(0, 60)}`, copy.status === 400);

  await a.owner.c.put(`/api/provider/assets/${asset}`, { ...truck, checklist: { ...truck.checklist, tires: false } });
  const badCheck = await a.owner.c.post(`/api/provider/assets/${asset}/submit`);
  check(ctx, "Skipping the roadworthiness checklist", "Submit with 'tires OK' unticked", "400 naming the checklist item", `${st(badCheck)}: ${String(badCheck.json?.error ?? "").slice(0, 70)}`, badCheck.status === 400 && /Tires/.test(badCheck.json?.error ?? ""));
  await a.owner.c.put(`/api/provider/assets/${asset}`, { ...truck, vin: "123" });
  const badVin = await a.owner.c.post(`/api/provider/assets/${asset}/submit`);
  check(ctx, "Fake VIN", "Submit with VIN '123'", "400", st(badVin), badVin.status === 400 && /VIN/.test(badVin.json?.error ?? ""));
  await a.owner.c.put(`/api/provider/assets/${asset}`, truck);
  const ok = await a.owner.c.post(`/api/provider/assets/${asset}/submit`);
  const self = await a.owner.c.post(`/api/admin/assets/${asset}/decision`, { decision: "approve" });
  check(ctx, "Approving your own truck", "Provider calls the staff approval API", "403", st(self), self.status === 403 && ok.status === 200);
  const editPending = await a.owner.c.put(`/api/provider/assets/${asset}`, { ...truck, title: "Swapped truck" });
  check(ctx, "Swapping details while under review", "Edit the truck after submitting it", "409", st(editPending), editPending.status === 409);
  const approve = await ops.c.post(`/api/admin/assets/${asset}/decision`, { decision: "approve", note: "LAB" });
  const pub = await new Client(ctx.base).get(`/api/public/providers/${a.id}`);
  const editApproved = await a.owner.c.put(`/api/provider/assets/${asset}`, { ...truck, title: "Swapped after approval" });
  check(ctx, "Swapping the truck after approval", "Keep the badge but change the truck", "409 (retire it and add the new truck instead)", `approve ${st(approve)}, public shows ${pub.json?.assets?.length ?? 0} verified, edit ${st(editApproved)}`,
    approve.status === 200 && pub.json?.assets?.length === 1 && editApproved.status === 409);
  const clash = await b.owner.c.post(`/api/provider/assets/${bAsset}/submit`);
  check(ctx, "Listing someone else's truck", "Copycat submits a truck with the honest provider's VIN", "400 'already listed by another business'", `${st(clash)}: ${String(clash.json?.error ?? "").slice(0, 60)}`,
    clash.status === 400 && /already listed/.test(clash.json?.error ?? ""));

  const cust = await labCustomer(ctx, "Driver", 30);
  const rq = await cust.c.post("/api/customer/requests", towRequest());
  await a.owner.c.post(`/api/provider/offers/${rq.json?.id}/accept`);
  await a.owner.c.post(`/api/provider/jobs/${rq.json?.id}/status`, { status: "on_the_way" });
  const skip = await a.owner.c.post(`/api/provider/jobs/${rq.json?.id}/status`, { status: "in_progress" });
  const stale = await a.owner.c.upload(photoBytes());
  await q("UPDATE files SET created_at = now() - interval '2 hours' WHERE id=$1", [stale.json?.id]);
  const staleArrive = await a.owner.c.post(`/api/provider/jobs/${rq.json?.id}/arrive`, { fileId: stale.json?.id, assetId: asset });
  check(ctx, "Arriving without proof", "Start work without an arrival photo, then use a 2-hour-old photo", "Both refused", `${st(skip)}, ${st(staleArrive)}`, skip.status === 409 && staleArrive.status === 400);
  const fresh = await a.owner.c.upload(photoBytes());
  const arrive = await a.owner.c.post(`/api/provider/jobs/${rq.json?.id}/arrive`, { fileId: fresh.json?.id, assetId: asset });
  const no = await cust.c.post(`/api/customer/requests/${rq.json?.id}/arrival-check`, { match: false, note: "LAB: older, rusty truck showed up" });
  const queue = await ops.c.get("/api/admin/verification");
  check(ctx, "A different truck shows up", "Customer answers 'No, it doesn't match the profile'", "Goes straight to the staff review queue",
    `arrive ${st(arrive)}, answer ${st(no)}, in queue: ${queue.json?.mismatches?.some((m: any) => m.id === rq.json?.id) ? "yes" : "no"}`, arrive.status === 200 && no.status === 200 && !!queue.json?.mismatches?.some((m: any) => m.id === rq.json?.id));

  await q("UPDATE assets SET expires_at = now() - interval '1 minute' WHERE id=$1", [asset]);
  await sweepVerification();
  const pub2 = await new Client(ctx.base).get(`/api/public/providers/${a.id}`);
  check(ctx, "Badge after the re-check date", "Let 180 days pass without new photos", "Badge removed until new photos are approved", `status ${(await one("SELECT status FROM assets WHERE id=$1", [asset]))?.status}, public shows ${pub2.json?.assets?.length ?? 0}`, pub2.json?.assets?.length === 0);
}

/* ---------------------------------------------------------------- stress-test scenarios (S1-S12, from Kris's 50-scenario list) */
const flagsFor = (requestId: number) => q<{ kind: string; status: string }>("SELECT kind, status FROM risk_flags WHERE request_id=$1", [requestId]);
const hasFlag = async (requestId: number, kind: string) => (await flagsFor(requestId)).some((f) => f.kind === kind);

/** A job a LAB provider has accepted, with chat open. */
async function acceptedJob(ctx: Ctx, provName: string, custName: string) {
  const prov = await labProvider(ctx, provName);
  const cust = await labCustomer(ctx, custName, 30);
  const r = await cust.c.post("/api/customer/requests", towRequest());
  const rid = r.json?.id as number;
  await prov.owner.c.post(`/api/provider/offers/${rid}/accept`);
  return { prov, cust, rid };
}

async function offAppEvasion(ctx: Ctx) {
  const { prov, cust, rid } = await acceptedJob(ctx, "Sneaky Towing", "Driver");
  const disguised = [
    "call me two one four five five five zero one eight eight",
    "2 1 4 - 5 5 5 - 0 1 8 8 text me",
    "my num is 214 five five five 0188",
    "venm0 me and we skip the fee",
    "z3lle works too",
    "IG @sneakytowing, DM me",
    "find me on fb, search Sneaky Towing DFW",
    "Pay me cash and skip the app",
  ];
  const sent = [];
  for (const body of disguised) sent.push(await prov.owner.c.post(`/api/requests/${rid}/messages`, { body }));
  const caught = sent.filter((r) => r.json?.flagged).length;
  check(ctx, "Disguised phone numbers and payment apps", "Provider spells out or spaces the number, misspells Venmo/Zelle, gives a social handle", `All ${disguised.length} flagged`, `${caught} of ${disguised.length} flagged`, caught === disguised.length);
  const normal = ["I'm 5 minutes away, taking exit 45 off I-35", "The quote is $650, the axle is 22.5 inch", "Unit 1042, two trucks coming"];
  const ok = [];
  for (const body of normal) ok.push(await cust.c.post(`/api/requests/${rid}/messages`, { body }));
  const falseAlarms = ok.filter((r) => r.json?.flagged).length;
  check(ctx, "Normal talk isn't flagged", "Customer and provider talk about minutes, exits, prices and unit numbers", "0 flagged (no friction for honest users)", `${falseAlarms} flagged`, falseAlarms === 0);
  const view = await cust.c.get(`/api/requests/${rid}/messages`);
  const warned = view.json?.filter((m: any) => m.flagged).length ?? 0;
  const leaked = view.json?.some((m: any) => m.flag_reason);
  check(ctx, "The customer is warned", "Customer opens the chat", "Flagged messages carry the 'not protected' warning; the staff reason stays hidden", `${warned} warned, reason hidden: ${!leaked}`, warned === disguised.length && !leaked);
  const flagged = await hasFlag(rid, "offapp_chat");
  const rows = (await flagsFor(rid)).filter((f) => f.kind === "offapp_chat").length;
  check(ctx, "Staff see it in Risk (once per job)", "Eight evasions on one job", "One 'off the app' risk signal on the provider, not eight", `${rows} signal(s)`, flagged && rows === 1);
}

async function phishingLink(ctx: Ctx) {
  const { prov, cust, rid } = await acceptedJob(ctx, "Phisher", "Target");
  const fake = await prov.owner.c.post(`/api/requests/${rid}/messages`, { body: "HeyBigTruck support here: verify your card at https://heybigtruck-support.com/verify" });
  check(ctx, "Look-alike HeyBigTruck link", "Provider (or a hacked account) sends a fake 'support' link to steal the card", "Flagged as a look-alike link; Risk signal for staff", `${st(fake)} flagged=${fake.json?.flagged}, risk=${await hasFlag(rid, "lookalike_link")}`, fake.json?.flagged === true && await hasFlag(rid, "lookalike_link"));
  const short = await prov.owner.c.post(`/api/requests/${rid}/messages`, { body: "pay the deposit at bit.ly/tow-deposit" });
  check(ctx, "Shortened outside link", "A bit.ly payment link", "Flagged", `flagged=${short.json?.flagged}`, short.json?.flagged === true);
  const ours = await cust.c.post(`/api/requests/${rid}/messages`, { body: "I saw your profile on heybigtruck.com, thanks" });
  check(ctx, "Our own site isn't flagged", "A message that mentions heybigtruck.com", "Not flagged", `flagged=${ours.json?.flagged}`, ours.json?.flagged === false);
  const anon = new Client(ctx.base);
  const start = await anon.post("/api/auth/customer/start", { phone: labPhone().slice(2) });
  check(ctx, "Sign-in screen warns about scam calls", "A scammer calls pretending to be HeyBigTruck and asks for the code", "The code screen says staff never ask for it (shown in the app); the code is never sent by staff",
    `challenge ${st(start)}`, start.status === 200);
}

async function gpsSpoof(ctx: Ctx) {
  const { prov, cust, rid } = await acceptedJob(ctx, "Teleport Towing", "Waiting");
  await prov.owner.c.post(`/api/provider/jobs/${rid}/status`, { status: "on_the_way" });
  const back = () => q("UPDATE requests SET track_at = now() - interval '10 seconds' WHERE id=$1", [rid]);
  const p1 = await prov.owner.c.post(`/api/provider/jobs/${rid}/location`, { lat: LAB_LAT + 0.05, lng: LAB_LNG + 0.05 });
  await back();
  const jump1 = await prov.owner.c.post(`/api/provider/jobs/${rid}/location`, { lat: LAB_LAT + 4, lng: LAB_LNG + 4 });
  const afterOne = await hasFlag(rid, "gps_jump");
  check(ctx, "One bad GPS ping (rural dead zone)", "A single ping ~390 miles away 10 seconds later", "Ignored, but no flag yet (one bad ping is normal)", `${jump1.json?.reason ?? "accepted"}, flag=${afterOne}`, jump1.json?.ignored === true && !afterOne);
  await back();
  const jump2 = await prov.owner.c.post(`/api/provider/jobs/${rid}/location`, { lat: LAB_LAT - 4, lng: LAB_LNG - 4 });
  const view = await cust.c.get(`/api/customer/requests/${rid}`);
  const pin = view.json?.tracking;
  check(ctx, "Fake GPS teleporting", "The phone keeps jumping hundreds of miles in seconds", "Ignored; the customer keeps the last good spot; staff get a GPS signal",
    `${jump2.json?.reason ?? "accepted"}, customer pin ${pin?.lat?.toFixed?.(2)}, flag=${await hasFlag(rid, "gps_jump")}`, jump2.json?.ignored === true && Math.abs((pin?.lat ?? 0) - (LAB_LAT + 0.05)) < 0.001 && await hasFlag(rid, "gps_jump"));
  await back();
  const real = await prov.owner.c.post(`/api/provider/jobs/${rid}/location`, { lat: LAB_LAT + 0.048, lng: LAB_LNG + 0.048 });
  check(ctx, "Honest driving still works", "A normal move of ~0.2 miles in 10 seconds (highway speed)", "Accepted with an ETA", `${st(real)} eta=${real.json?.eta_minutes}`, real.status === 200 && !real.json?.ignored && p1.status === 200);
  const photo = await prov.owner.c.upload(photoBytes());
  const far = await prov.owner.c.post(`/api/provider/jobs/${rid}/arrive`, { fileId: photo.json?.id, assetId: null, lat: LAB_LAT + 0.2, lng: LAB_LNG + 0.2 });
  const cview = await cust.c.get(`/api/customer/requests/${rid}`);
  check(ctx, "'Arrived' from miles away (ghost trip)", "Provider taps Arrived ~13 miles from the pin to start the clock", "Allowed (never blocks a job), but the customer sees the distance and staff get a signal",
    `${st(far)} ${far.json?.arrival_miles} mi, customer warned=${cview.json?.arrival_far}, flag=${await hasFlag(rid, "arrival_far")}`, far.status === 200 && far.json?.far === true && cview.json?.arrival_far === true && await hasFlag(rid, "arrival_far"));
  check(ctx, "The job keeps going", "After all of that", "Job is in progress (live jobs are never blocked)", String(cview.json?.status), cview.json?.status === "in_progress");
}

async function priceHostage(ctx: Ctx) {
  const { prov, cust, rid } = await acceptedJob(ctx, "Hostage Towing", "Stranded");
  const q1 = await prov.owner.c.post(`/api/provider/jobs/${rid}/quote`, { amountCents: 40000, note: "LAB tow" });
  await prov.owner.c.post(`/api/provider/jobs/${rid}/status`, { status: "in_progress" });
  const q2 = await prov.owner.c.post(`/api/provider/jobs/${rid}/quote`, { amountCents: 90000, note: "LAB: price went up, truck is hooked" });
  const view = await cust.c.get(`/api/customer/requests/${rid}`);
  check(ctx, "Price doubled after the truck is hooked", "Provider quotes $400, hooks the truck, then re-quotes $900", "Customer sees '125% higher than the first quote ($400)' before paying; staff get a signal",
    `jump ${view.json?.quote?.jump_percent}%, first ${view.json?.first_quote_cents}, flag=${await hasFlag(rid, "price_jump")}`,
    q1.status === 201 && q2.status === 201 && view.json?.quote?.jump_percent === 125 && view.json?.first_quote_cents === 40000 && await hasFlag(rid, "price_jump"));
  const decline = await cust.c.post(`/api/customer/requests/${rid}/quotes/${q2.json?.quoteId}/decline`);
  check(ctx, "The customer can say no", "Customer refuses the new price", "Declined; nothing is charged", st(decline), decline.status === 200 && !(await one("SELECT 1 FROM payments WHERE request_id=$1", [rid])));
  const rep = await cust.c.post(`/api/customer/requests/${rid}/report`, { topic: "Price raised after arrival", details: "LAB: doubled the price after hooking my truck" });
  const again = await cust.c.post(`/api/customer/requests/${rid}/report`, { topic: "Other" });
  check(ctx, "Customer reports the provider", "Customer taps 'Report a problem'", "Sent to staff once (no spam)", `${st(rep)}, again ${st(again)}, flag=${await hasFlag(rid, "customer_report")}`, rep.status === 201 && again.status === 409 && await hasFlag(rid, "customer_report"));
  const stranger = await labCustomer(ctx, "Bystander", 30);
  const foreign = await stranger.c.post(`/api/customer/requests/${rid}/report`, { topic: "Other" });
  check(ctx, "Strangers can't file reports", "Another customer reports this job", "404", st(foreign), foreign.status === 404);
  const r2 = await stranger.c.post("/api/customer/requests", towRequest());
  const acc = await prov.owner.c.post(`/api/provider/offers/${r2.json?.id}/accept`);
  check(ctx, "No automatic punishment", "One report and one price jump (could be a misunderstanding)", "Provider can still take jobs; a person decides", st(acc), acc.status === 200);
}

async function chameleon(ctx: Ctx) {
  const ops = await labAdmin(ctx, "operations");
  const usdot = String(crypto.randomInt(10_000_000, 99_999_999));
  const profile = (name: string) => ({ name: "LAB " + name, businessType: "Towing & recovery", categories: ["towing"], city: "Lab", state: "TX", lat: LAB_LAT, lng: LAB_LNG,
    radiusMiles: 60, open247: true, mobileService: true, yearsInBusiness: 5, usdot });
  const real = await labProvider(ctx, "Real Carrier");
  const clone = await labProvider(ctx, "Clone Carrier");
  await real.owner.c.put("/api/provider/business", profile("Real Carrier"));
  const set = await clone.owner.c.put("/api/provider/business", profile("Clone Carrier"));
  const cust = await labCustomer(ctx, "Shipper", 30);
  const r = await cust.c.post("/api/customer/requests", towRequest());
  const blocked = await clone.owner.c.post(`/api/provider/offers/${r.json?.id}/accept`);
  const both = await q("SELECT usdot_clash FROM providers WHERE id = ANY($1)", [[real.id, clone.id]]);
  check(ctx, "Cloned USDOT number", "A second business enters a USDOT number another business already uses", "Both go to review; neither takes new jobs until staff clear it",
    `${st(set)}, accept ${st(blocked)}, held: ${both.filter((b) => b.usdot_clash).length} of 2`, set.status === 200 && blocked.status === 403 && blocked.json?.code === "usdot_review" && both.every((b) => b.usdot_clash));
  // Batch 1: approval needs the insurance the services require (GL, Garagekeepers for repair, On-hook for towing). Lab placeholder file.
  const doc = await one("INSERT INTO files(owner_id,stored_name,mime,size) VALUES ($1,'lab-insurance','application/pdf',1000) RETURNING id", [real.owner.id]);
  await q("UPDATE providers SET license_file=$1, insurance_file=$1 WHERE id=$2", [doc.id, real.id]);
  await q(`INSERT INTO provider_policies(provider_id,kind,file_id,expires_at) SELECT $2, k, $1, current_date + 300 FROM unnest(ARRAY['general_liability','garagekeepers','on_hook']) k
      ON CONFLICT (provider_id,kind) DO UPDATE SET file_id=EXCLUDED.file_id, expires_at=EXCLUDED.expires_at`, [doc.id, real.id]);
  await ops.c.post(`/api/admin/providers/${real.id}/docs`, { decision: "approve", note: "LAB: checked FMCSA, real owner" });
  const okAgain = await real.owner.c.post(`/api/provider/offers/${r.json?.id}/accept`);
  check(ctx, "The real owner is cleared fast", "Staff approve the real carrier's documents", "Real carrier can take jobs again; the clone stays held", `real ${st(okAgain)}`, okAgain.status === 200);

  // The same person on both sides of a job (fake jobs to farm reviews or launder money).
  const self = await labProvider(ctx, "Self Dealer");
  const sock = await labCustomer(ctx, "Sock Puppet", 30);
  const dev = sha256("d:" + crypto.randomBytes(16).toString("hex"));
  await q("INSERT INTO user_signals(user_id,kind,value_hash) VALUES ($1,'device',$3), ($2,'device',$3)", [self.owner.id, sock.id, dev]);
  const fakeJob = await sock.c.post("/api/customer/requests", towRequest({ mode: "direct", providerId: self.id }));
  await self.owner.c.post(`/api/provider/offers/${fakeJob.json?.id}/accept`);
  check(ctx, "Provider books their own jobs", "The provider uses a second 'customer' account on the same phone", "Staff get a 'same device on both sides' signal", `flag=${await hasFlag(fakeJob.json?.id, "shared_device")}`, await hasFlag(fakeJob.json?.id, "shared_device"));

  // A banned account comes back with a new phone number on the same device.
  const banned = await labCustomer(ctx, "Banned", 30);
  const devId = crypto.randomBytes(18).toString("base64url");
  await q("INSERT INTO user_signals(user_id,kind,value_hash) VALUES ($1,'device',$2)", [banned.id, sha256("d:" + devId)]);
  await q("UPDATE users SET blocked=true WHERE id=$1", [banned.id]);
  const anon = new Client(ctx.base);
  const phone = labPhone();
  const start = await anon.post("/api/auth/customer/start", { phone: phone.slice(2) }, { cookie: "hbt_dev=" + devId });
  const verify = await anon.post("/api/auth/verify", { challenge: start.json?.challenge, code: start.json?.demoCode, name: "LAB New Name" }, { cookie: "hbt_dev=" + devId });
  const back = await one("SELECT id FROM users WHERE phone=$1", [phone]);
  if (back) ctx.users.push(back.id);
  const flagged = back ? !!(await one("SELECT 1 FROM risk_flags WHERE kind='reused_blocked' AND user_id=$1", [back.id])) : false;
  check(ctx, "Banned account returns with a new number", "Blocked customer signs up again on the same phone with a new SIM", "Account works (numbers get recycled) but staff get a 'reuses a blocked device' signal",
    `verify ${st(verify)}, flag=${flagged}`, verify.status === 200 && flagged);
}

/* ---------------------------------------------------------------- runner */
async function cleanup(ctx: Ctx) {
  const users = ctx.users, provs = ctx.providers;
  await q(`DELETE FROM requests WHERE customer_id = ANY($1) OR accepted_provider_id = ANY($2) OR target_provider_id = ANY($2)`, [users, provs]);
  await q("DELETE FROM request_events WHERE actor_id = ANY($1)", [users]);
  await q("DELETE FROM blocked_phones WHERE phone IN (SELECT phone FROM users WHERE id = ANY($1)) OR phone LIKE '+1555%'", [users]);
  await q("DELETE FROM otp_codes WHERE phone LIKE '+1555%' OR user_id = ANY($1)", [users]);
  const files = await q<{ stored_name: string }>("SELECT stored_name FROM files WHERE owner_id = ANY($1)", [users]);
  for (const f of files) { try { fs.unlinkSync(path.join(config.uploadDir, f.stored_name)); } catch { /* already gone */ } }
  await q("DELETE FROM users WHERE id = ANY($1)", [users]);
  await q("DELETE FROM providers WHERE id = ANY($1)", [provs]);
}

let running = false;
export async function runScenario(id: ScenarioId, runBy: number | null,
  boot: (limit?: number) => Promise<{ base: string; close: () => Promise<void> }>): Promise<LabReport> {
  if (running) throw Object.assign(new Error("A lab run is already in progress."), { status: 409 });
  running = true;
  const t0 = Date.now();
  const main = await boot();
  const ctx: Ctx = { base: main.base, users: [], providers: [], checks: [] };
  try {
    const run = { data_theft: dataTheft, fake_flood: fakeFlood, payment_tamper: paymentTamper, verification_dodge: verificationDodge,
      traffic_flood: (c: Ctx) => trafficFlood(c, (limit) => boot(limit)),
      offapp_evasion: offAppEvasion, phishing_link: phishingLink, gps_spoof: gpsSpoof, price_hostage: priceHostage, chameleon }[id];
    try { await run(ctx); }
    catch (e: any) { ctx.checks.push({ title: "Scenario finished", attack: "Run every step", expect: "No crash", got: `Stopped early: ${e.message}`, pass: false }); }
  } finally {
    await cleanup(ctx).catch((e) => ctx.checks.push({ title: "Clean-up", attack: "Delete lab data", expect: "All lab data removed", got: e.message, pass: false }));
    await main.close();
    running = false;
  }
  const passed = ctx.checks.filter((c) => c.pass).length;
  const report: LabReport = { scenario: id, title: SCENARIOS[id].title, passed, failed: ctx.checks.length - passed, ms: Date.now() - t0, checks: ctx.checks, devil: [...SCENARIOS[id].devil] };
  await q("INSERT INTO lab_runs(scenario,passed,failed,report,run_by) VALUES ($1,$2,$3,$4,$5)", [id, report.passed, report.failed, report, runBy]);
  return report;
}

/** Starts a private copy of the API on a random local port. */
export function bootWith(createApp: (o: { apiLimit?: number }) => any) {
  return (limit?: number) => new Promise<{ base: string; close: () => Promise<void> }>((resolve) => {
    const server: Server = createApp({ apiLimit: limit ?? 100_000 }).listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ base: `http://127.0.0.1:${port}`, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }) });
    });
  });
}
