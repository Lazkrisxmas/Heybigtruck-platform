/**
 * DEMO DATA ONLY. Made-up businesses and people in Dallas–Fort Worth, Texas.
 * Wipes all data tables (plans are kept) and reloads. Never run against the live database.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { config } from "./config.ts";
import { pool, tx } from "./db.ts";
import { migrate } from "./migrate.ts";
import { computeBreakdown } from "./lib/pricing.ts";
import { truckPng } from "./lib/demo-png.ts";
import crypto from "node:crypto";

export const DEMO_PASSWORD = "DemoTruck2026!";

// Small deterministic random so the demo looks the same after every reset.
let s = 42;
const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
const between = (a: number, b: number) => a + rnd() * (b - a);

const CITIES = [
  ["Dallas", 32.7767, -96.797], ["Fort Worth", 32.7555, -97.3308], ["Arlington", 32.7357, -97.1081], ["Irving", 32.814, -96.9489],
  ["Garland", 32.9126, -96.6389], ["Grand Prairie", 32.7459, -96.9978], ["Mesquite", 32.7668, -96.5992], ["Denton", 33.2148, -97.1331],
  ["Lancaster", 32.5921, -96.7561], ["Haslet", 32.9746, -97.3478], ["Wilmer", 32.5893, -96.6853], ["Mansfield", 32.5632, -97.1417],
] as const;

const PROVIDERS: [string, string, string[]][] = [
  ["Lone Star Diesel Repair", "Repair shop", ["repair"]],
  ["I-20 Mobile Truck Service", "Mobile mechanic", ["repair", "tires"]],
  ["Trinity Towing & Recovery", "Towing & recovery", ["towing"]],
  ["Big D Truck Tires", "Tire shop", ["tires"]],
  ["Metroplex Heavy Parts", "Parts supplier", ["parts"]],
  ["North Texas Trailer & Truck Rental", "Rental yard", ["rental"]],
  ["Redline Fleet Financing", "Lender / financing", ["financing"]],
  ["Alliance Corridor Diesel", "Repair shop", ["repair", "parts"]],
  ["Night Owl Road Service", "Mobile mechanic", ["repair", "towing", "tires"]],
  ["Cowtown Wrecker Service", "Towing & recovery", ["towing"]],
  ["Prairie Brake & Axle", "Repair shop", ["repair"]],
  ["DFW Reefer Repair", "Repair shop", ["repair"]],
  ["Hwy 287 Tire & Lube", "Tire shop", ["tires", "repair"]],
  ["Texan Truck Parts Depot", "Parts supplier", ["parts"]],
  ["Interstate Truck Center", "Dealer", ["parts", "repair", "financing"]],
  ["Bluebonnet Equipment Rental", "Rental yard", ["rental"]],
  ["Mesquite Mobile Diesel", "Mobile mechanic", ["repair"]],
  ["Red River Heavy Tow", "Towing & recovery", ["towing"]],
  ["Grand Prairie Truck & Trailer", "Repair shop", ["repair", "tires"]],
  ["Cross Timbers Capital", "Lender / financing", ["financing"]],
  ["Lancaster Logistics Park Service", "Repair shop", ["repair"]],
  ["Arlington Tire Pros", "Tire shop", ["tires"]],
  ["Denton County Diesel", "Repair shop", ["repair"]],
  ["Haslet Truck Stop Service Bay", "Repair shop", ["repair", "tires"]],
  ["Irving Rapid Road Rescue", "Mobile mechanic", ["repair", "towing"]],
  ["Wilmer Hub Parts & Service", "Parts supplier", ["parts", "repair"]],
  ["Garland Glass & Body (Trucks)", "Repair shop", ["repair"]],
  ["Mansfield Medium Duty", "Repair shop", ["repair"]],
  ["Texas Fleet Lease & Rent", "Rental yard", ["rental", "financing"]],
  ["Tarrant County Tire Service", "Tire shop", ["tires"]],
  ["Ironhorse Mobile Welding", "Mobile mechanic", ["repair"]],
  ["Elm Fork Tow & Transport", "Towing & recovery", ["towing"]],
  ["Pegasus Truck Sales", "Dealer", ["financing", "parts"]],
  ["Bison Brake Supply", "Parts supplier", ["parts"]],
  ["Route 35 Truck Doctor", "Mobile mechanic", ["repair", "tires"]],
  ["Western Plains Truck Rental", "Rental yard", ["rental"]],
  ["Frontier Equipment Finance", "Lender / financing", ["financing"]],
  ["Midway Diesel & DPF", "Repair shop", ["repair"]],
  ["Starlight 24/7 Tire Rescue", "Tire shop", ["tires", "towing"]],
  ["Copperhead Hydraulics", "Repair shop", ["repair", "parts"]],
];

const FIRST = ["Marcus", "Dana", "Luis", "Keisha", "Tom", "Rosa", "Andre", "Beth", "Carlos", "Jen", "Ray", "Tasha", "Wes", "Nina", "Hank", "Priya", "Joe", "Mia", "Dale", "Ivy"];
const LAST = ["Holt", "Reyes", "Garza", "Brooks", "Nguyen", "Coleman", "Price", "Turner", "Wade", "Ortiz", "Bishop", "Lowe", "Hayes", "Flores", "Kerr"];
const CUSTOMERS: [string, string][] = [
  ["Ray Coleman", "Coleman Freight LLC (owner-operator)"], ["Tasha Brooks", "Brooks Hauling"], ["Hank Wade", "Wade Dump & Gravel"],
  ["Priya Nair", "Nair Cold Chain (6 reefers)"], ["Joe Ortiz", "Ortiz Box Truck Delivery"], ["Mia Turner", "Turner Flatbed Co."],
  ["Dale Hayes", "Hayes Tanker Lines"], ["Nina Flores", "Flores Family Trucking"], ["Wes Bishop", "Bishop Owner-Operator"],
  ["Carlos Garza", "Garza Expedited"], ["Beth Lowe", "Lowe Livestock Hauling"], ["Andre Price", "Price Last-Mile (12 box trucks)"],
  ["Keisha Kerr", "Kerr Intermodal"], ["Tom Nguyen", "Nguyen Produce Transport"], ["Ivy Holt", "Holt Charter Bus"],
];
const PROBLEMS: Record<string, string[]> = {
  repair: ["Check engine light and losing power on I-35.", "Air leak on the brakes, compressor keeps running.", "DPF regen won't finish, derate on.", "Coolant leak, temp climbing.", "Won't start, batteries good.", "Reefer unit not holding temp."],
  towing: ["Broke down on the shoulder of I-20, need a heavy tow.", "Jackknifed in a lot, need recovery.", "Need a tow to the nearest shop, loaded 40k lbs."],
  tires: ["Blowout on steer tire.", "Two drive tires flat, need roadside service.", "Need 8 new trailer tires this week."],
  parts: ["Need an alternator for a Cascadia.", "Looking for a turbo for a DD15.", "Brake chambers and slack adjusters x4."],
  rental: ["Need a day cab for 2 weeks while mine is in the shop.", "Need a 53' reefer trailer for a month."],
  financing: ["Looking to finance a used 2021 Peterbilt 579.", "Need working capital for 3 more trucks."],
};
const TRUCKS = ["Semi / Class 8", "Box truck", "Dump truck", "Reefer", "Flatbed", "Tanker", "Pickup / Class 3-5", "Bus / Coach"];
const BRANDS = ["Freightliner", "Peterbilt", "Kenworth", "Volvo", "International", "Mack", "Western Star", "Cummins", "Detroit"];
const REVIEW_TEXT = ["Showed up fast and fixed it right.", "Fair price, great communication.", "Got me back on the road in two hours.", "Took longer than promised but good work.", "Very professional. Will call again.", "Knew exactly what was wrong.", "A bit pricey but worth it at 2 AM."];

export async function seed() {
  if (config.appEnv === "live") throw new Error("Refusing to load demo data into the live app.");
  s = 42;
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  // Placeholder license/insurance PDFs so admin can open demo documents.
  fs.mkdirSync(config.uploadDir, { recursive: true });
  for (const f of ["demo-license", "demo-insurance"]) {
    fs.writeFileSync(path.join(config.uploadDir, f), `%PDF-1.1\n% HeyBigTruck demo ${f}\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`);
  }
  await tx(async (c) => {
    await c.query(`TRUNCATE risk_flags, user_signals, lab_runs, favorites, asset_photos, capture_challenges, assets, payments, quotes, discounts, markup_rules, audit_log, blocked_phones, reports, reviews, messages, request_events, request_offers, requests, files, sessions, trusted_devices, otp_codes, users, providers RESTART IDENTITY CASCADE`);

    // Admin team (one per role)
    const admins: [string, string, string][] = [["Kris (Owner)", "owner", "owner@heybigtruck.example"], ["Olivia Ops", "operations", "ops@heybigtruck.example"],
      ["Sam Support", "support", "support@heybigtruck.example"], ["Fiona Finance", "finance", "finance@heybigtruck.example"]];
    let n = 0;
    for (const [name, role, email] of admins) {
      await c.query(`INSERT INTO users(kind,name,email,phone,password_hash,admin_role,is_demo,phone_verified_at) VALUES ('admin',$1,$2,$3,$4,$5,true,now())`,
        [name, email, `+1214555${String(9000 + n++).padStart(4, "0")}`, hash, role]);
    }

    // Providers: mix of tiers; a few pending approval and one suspended
    const provIds: number[] = [];
    for (let i = 0; i < PROVIDERS.length; i++) {
      const [name, type, cats] = PROVIDERS[i];
      const [city, lat, lng] = CITIES[i % CITIES.length];
      const tier = i % 5 === 0 ? "premium" : i % 3 === 0 ? "basic" : "pro";
      const status = i >= 36 ? "pending" : i === 35 ? "suspended" : "approved";
      const maxCats = tier === "basic" ? 1 : tier === "pro" ? 3 : 99;
      const verified = i % 4 !== 3;
      const p = await c.query(`INSERT INTO providers(name,business_type,categories,about,city,state,lat,lng,radius_miles,open_24_7,hours,mobile_service,brands,
          years_in_business,rate_guide,status,tier,trial_ends_at,subscription,license_file,insurance_file)
        VALUES ($1,$2,$3,$4,$5,'TX',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,NULL,NULL) RETURNING id`,
        [name, type, cats.slice(0, maxCats), `${name} serves trucks across ${city} and the DFW metroplex. Family owned, fleet friendly.`,
         city, lat + between(-0.03, 0.03), lng + between(-0.03, 0.03), tier === "basic" ? 25 : tier === "pro" ? 60 : 120,
         i % 3 === 1, i % 3 === 1 ? "Open 24/7" : "Mon–Sat 7 AM – 7 PM", type === "Mobile mechanic" || type === "Towing & recovery" || i % 4 === 0,
         [pick(BRANDS), pick(BRANDS), pick(BRANDS)].filter((v, k, a) => a.indexOf(v) === k), 2 + Math.floor(rnd() * 30),
         type === "Lender / financing" ? "Rates from 7.9% APR, terms 24–72 months" : type === "Rental yard" ? "Day cab from $250/day, reefer trailer from $95/day" : "Shop rate $145/hr · Road call $195",
         status, tier, i % 4 === 0 ? new Date(Date.now() + 20 * 864e5) : null, i % 4 === 0 ? "trial" : "active"]);
      const pid = p.rows[0].id;
      provIds.push(pid);
      const first = pick(FIRST), last = pick(LAST);
      const owner = await c.query(`INSERT INTO users(kind,name,email,phone,password_hash,provider_id,provider_role,company,is_demo,phone_verified_at)
          VALUES ('provider',$1,$2,$3,$4,$5,'owner',$6,$7,now()) RETURNING id`,
        [`${first} ${last}`, `owner${i + 1}@provider.example`, `+1817555${String(1000 + i).padStart(4, "0")}`, hash, pid, name, i < 12 || i >= 35]);
      if (verified && status !== "pending") {
        const lf = await c.query(`INSERT INTO files(owner_id,stored_name,mime,size) VALUES ($1,'demo-license','application/pdf',1000) RETURNING id`, [owner.rows[0].id]);
        const inf = await c.query(`INSERT INTO files(owner_id,stored_name,mime,size) VALUES ($1,'demo-insurance','application/pdf',1000) RETURNING id`, [owner.rows[0].id]);
        await c.query("UPDATE providers SET license_file=$1, insurance_file=$2 WHERE id=$3", [lf.rows[0].id, inf.rows[0].id, pid]);
      }
      if (i < 4) {
        await c.query(`INSERT INTO users(kind,name,email,phone,password_hash,provider_id,provider_role,company,is_demo,phone_verified_at)
            VALUES ('provider',$1,$2,$3,$4,$5,'dispatcher',$6,true,now()),('provider',$7,$8,$9,$4,$5,'technician',$6,true,now())`,
          [`${pick(FIRST)} ${pick(LAST)} (Dispatcher)`, `dispatch${i + 1}@provider.example`, `+1817555${String(2000 + i).padStart(4, "0")}`, hash, pid, name,
           `${pick(FIRST)} ${pick(LAST)} (Technician)`, `tech${i + 1}@provider.example`, `+1817555${String(3000 + i).padStart(4, "0")}`]);
      }
    }

    // Customers
    const custIds: number[] = [];
    for (let i = 0; i < CUSTOMERS.length; i++) {
      const r = await c.query(`INSERT INTO users(kind,name,phone,company,is_demo,phone_verified_at) VALUES ('customer',$1,$2,$3,true,now()) RETURNING id`,
        [CUSTOMERS[i][0], `+1469555${String(1000 + i).padStart(4, "0")}`, CUSTOMERS[i][1]]);
      custIds.push(r.rows[0].id);
    }

    // Requests in every status
    const approved = (await c.query("SELECT id, categories, lat, lng FROM providers WHERE status='approved'")).rows;

    // Demo pricing placeholders (Kris sets real numbers in admin): platform markup 8% + $15 flat service fee; financing has no markup.
    const ownerAdmin = (await c.query("SELECT id FROM users WHERE admin_role='owner' LIMIT 1")).rows[0].id;
    await c.query("INSERT INTO markup_rules(scope,percent,fee_cents,note,created_by) VALUES ('global',8,1500,'Demo placeholder',$1)", [ownerAdmin]);
    await c.query("INSERT INTO markup_rules(scope,service,percent,fee_cents,note,created_by) VALUES ('service','financing',0,0,'Demo: no markup on financing',$1)", [ownerAdmin]);
    // Provider-funded discounts (slow-month promos) and the per-provider tick box for customer-side discounts.
    for (const [k, p] of approved.entries()) {
      if (k % 3 === 0) await c.query("UPDATE providers SET accepts_customer_discounts=true WHERE id=$1", [p.id]);
      if (k % 7 === 2) await c.query(`INSERT INTO discounts(scope,provider_id,kind,percent,label,note,ends_at,created_by)
          VALUES ('provider',$1,'percent',10,'10% off this month','Demo: slow-month promo agreed by phone',now() + interval '30 days',$2)`, [p.id, ownerAdmin]);
      if (k % 11 === 5) await c.query(`INSERT INTO discounts(scope,provider_id,kind,amount_cents,services,note,created_by)
          VALUES ('provider',$1,'amount',2500,$2,'Demo: $25 off, first service only',$3)`, [p.id, [p.categories[0]], ownerAdmin]);
    }
    await c.query(`INSERT INTO discounts(scope,customer_id,kind,percent,label,note,created_by)
        VALUES ('customer',$1,'percent',5,'Fleet rate 5% off','Demo: fleet account rate',$2)`, [custIds[0], ownerAdmin]);
    const statuses = ["done", "done", "done", "done", "done", "in_progress", "on_the_way", "accepted", "open", "open", "cancelled", "expired"];
    for (let i = 0; i < 60; i++) {
      const cust = custIds[i % custIds.length];
      const service = pick(Object.keys(PROBLEMS));
      const [, clat, clng] = pick(CITIES);
      const lat = clat + between(-0.08, 0.08), lng = clng + between(-0.08, 0.08);
      let status = statuses[i % statuses.length];
      const urgency = ["towing", "tires", "repair"].includes(service) && rnd() < 0.6 ? "urgent" : "planned";
      const ageMin = status === "open" ? Math.floor(rnd() * (urgency === "urgent" ? 6 : 600)) : 60 * (2 + Math.floor(rnd() * 24 * 40));
      const created = new Date(Date.now() - ageMin * 60_000);
      const expires = new Date(created.getTime() + (urgency === "urgent" ? 10 : 24 * 60) * 60_000);
      if (status === "open" && expires < new Date()) status = "expired";
      const matches = approved.filter((p) => p.categories.includes(service));
      const winner = matches.length ? pick(matches) : null;
      const accepted = ["accepted", "on_the_way", "in_progress", "done"].includes(status) && winner ? winner.id : null;
      if (!accepted && ["accepted", "on_the_way", "in_progress", "done"].includes(status)) status = "expired";
      const acceptedAt = accepted ? new Date(created.getTime() + (2 + rnd() * (urgency === "urgent" ? 8 : 120)) * 60_000) : null;
      const r = await c.query(`INSERT INTO requests(customer_id,mode,service,truck_type,truck_details,description,urgency,lat,lng,address,status,accepted_provider_id,accepted_at,expires_at,completed_at,created_at)
          VALUES ($1,'quick',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [cust, service, pick(TRUCKS), `${2014 + Math.floor(rnd() * 11)} ${pick(BRANDS)}`, pick(PROBLEMS[service]), urgency, lat, lng,
         `Near ${pick(CITIES)[0]}, TX`, status, accepted, acceptedAt, expires, status === "done" ? new Date(acceptedAt!.getTime() + 3 * 3600e3) : null, created]);
      const rid = r.rows[0].id;
      await c.query("INSERT INTO request_events(request_id,status,note,created_at) VALUES ($1,'open','Sent to nearby providers',$2)", [rid, created]);
      for (const m of matches.slice(0, 6)) {
        const ost = m.id === accepted ? "won" : status === "open" ? "pending" : accepted ? "taken" : "expired";
        await c.query("INSERT INTO request_offers(request_id,provider_id,notify_at,distance_miles,status) VALUES ($1,$2,$3,$4,$5)",
          [rid, m.id, created, Math.round(between(2, 40) * 10) / 10, ost]);
      }
      if (accepted) {
        await c.query("INSERT INTO request_events(request_id,status,note,created_at) VALUES ($1,'accepted','Accepted',$2)", [rid, acceptedAt]);
        const steps = ["on_the_way", "in_progress", "done"];
        for (const st of steps.slice(0, steps.indexOf(status) + 1)) {
          await c.query("INSERT INTO request_events(request_id,status,note,created_at) VALUES ($1,$2,'',$3)", [rid, st, new Date(acceptedAt!.getTime() + 3600e3)]);
        }
        const owner = (await c.query("SELECT id FROM users WHERE provider_id=$1 AND provider_role='owner' LIMIT 1", [accepted])).rows[0].id;
        await c.query("INSERT INTO messages(request_id,sender_id,body,created_at) VALUES ($1,$2,'On my way. About 25 minutes out.',$3),($1,$4,'Thanks, I''m at the fuel island.',$3)",
          [rid, owner, acceptedAt, cust]);
        if (status === "done") {
          await c.query("UPDATE providers SET jobs_completed=jobs_completed+1 WHERE id=$1", [accepted]);
          const quoteCents = 25000 + Math.round(rnd() * 90) * 2500;
          const b = computeBreakdown(quoteCents, service === "financing" ? { percent: 0, feeCents: 0, ruleId: null, scope: "service" } : { percent: 8, feeCents: 1500, ruleId: null, scope: "global" }, []);
          const paidAt = new Date(acceptedAt!.getTime() + 2.5 * 3600e3);
          const qt = await c.query(`INSERT INTO quotes(request_id,provider_id,created_by,quote_cents,markup_percent,markup_cents,fee_cents,discount_cents,total_cents,provider_payout_cents,platform_cents,status,decided_at,created_at)
              VALUES ($1,$2,$3,$4,$5,$6,$7,0,$8,$9,$10,'paid',$11,$11) RETURNING id`,
            [rid, accepted, owner, quoteCents, b.markup_percent, b.markup_cents, b.fee_cents, b.total_cents, b.provider_payout_cents, b.platform_cents, paidAt]);
          await c.query(`INSERT INTO payments(request_id,quote_id,customer_id,provider_id,total_cents,provider_payout_cents,platform_cents,discount_cents,card_brand,card_last4,created_at)
              VALUES ($1,$2,$3,$4,$5,$6,$7,0,'Test card','4242',$8)`, [rid, qt.rows[0].id, cust, accepted, b.total_cents, b.provider_payout_cents, b.platform_cents, paidAt]);
          if (rnd() < 0.85) {
            const sc = () => (rnd() < 0.8 ? 4 + Math.round(rnd()) : 2 + Math.floor(rnd() * 3));
            await c.query("INSERT INTO reviews(request_id,customer_id,provider_id,speed,price,quality,communication,body,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
              [rid, cust, accepted, sc(), sc(), sc(), sc(), pick(REVIEW_TEXT), new Date(acceptedAt!.getTime() + 5 * 3600e3)]);
          }
        }
        if (i % 17 === 3) {
          const owner2 = (await c.query("SELECT id FROM users WHERE provider_id=$1 AND provider_role='owner' LIMIT 1", [accepted])).rows[0].id;
          await c.query("INSERT INTO reports(request_id,provider_id,reporter_id,reason) VALUES ($1,$2,$3,'Customer was not at the location and did not answer the phone.')", [rid, accepted, owner2]);
        }
      } else if (status === "cancelled") {
        await c.query("INSERT INTO request_events(request_id,status,note,created_at) VALUES ($1,'cancelled','Cancelled by customer',$2)", [rid, new Date(created.getTime() + 120_000)]);
      } else if (status === "expired") {
        await c.query("INSERT INTO request_events(request_id,status,note,created_at) VALUES ($1,'expired','No provider accepted in time',$2)", [rid, expires]);
      }
    }
    // F5-F7 demo data: verified documents, verified trucks with live-capture photos, a review queue, arrival checks, chat flags.
    await c.query(`UPDATE providers SET docs_status='approved', usdot=(1000000 + id * 7919)::text, insurance_expires_at = current_date + 200 + id
        WHERE license_file IS NOT NULL AND insurance_file IS NOT NULL`);
    // H14 demo: each verified business has the insurance types its services need (same placeholder PDF).
    await c.query(`INSERT INTO provider_policies(provider_id,kind,file_id,expires_at)
        SELECT p.id, k.kind, p.insurance_file, p.insurance_expires_at FROM providers p
        CROSS JOIN (VALUES ('general_liability'),('garagekeepers'),('on_hook')) k(kind)
        WHERE p.insurance_file IS NOT NULL AND (k.kind='general_liability' OR (k.kind='garagekeepers' AND p.categories && ARRAY['repair','tires']) OR (k.kind='on_hook' AND 'towing' = ANY(p.categories)))
        ON CONFLICT DO NOTHING`);
    const COLORS: [number, number, number][] = [[200, 40, 30], [20, 70, 160], [30, 120, 60], [230, 150, 20], [60, 60, 70], [240, 240, 240]];
    const savePhoto = async (ownerId: number, png: Buffer) => {
      const stored = "demo-" + crypto.randomBytes(8).toString("hex");
      fs.writeFileSync(path.join(config.uploadDir, stored), png);
      return (await c.query("INSERT INTO files(owner_id,stored_name,mime,size,sha256,public) VALUES ($1,$2,'image/png',$3,$4,true) RETURNING id",
        [ownerId, stored, png.length, crypto.createHash("sha256").update(png).digest("hex")])).rows[0].id as number;
    };
    const fleet = (await c.query(`SELECT p.id, p.categories, p.business_type, (SELECT id FROM users u WHERE u.provider_id=p.id AND u.provider_role='owner' LIMIT 1) AS owner
        FROM providers p WHERE p.status='approved' AND p.docs_status='approved' AND p.categories && ARRAY['towing','repair','tires'] ORDER BY p.id`)).rows;
    const MAKES = [["Peterbilt", "567"], ["Kenworth", "T880"], ["Freightliner", "M2 106"], ["International", "HX"], ["Mack", "Granite"], ["Ford", "F-550"]];
    for (const [k, p] of fleet.entries()) {
      const pending = k < 2; // the first two wait in the admin review queue
      if (k % 3 === 2 && !pending) continue; // some providers have no verified truck yet
      const [make, model] = MAKES[k % MAKES.length];
      const title = p.categories.includes("towing") ? (k % 2 ? "Heavy wrecker" : "Rollback / flatbed tow") : p.categories.includes("tires") ? "Tire service truck" : "Mobile service truck";
      const checklist = { annual_inspection: true, tires: true, lights: true, brakes: true, no_leaks: true, safety_gear: true, inspection_date: new Date(Date.now() - (20 + k * 9) * 864e5).toISOString().slice(0, 10) };
      const a = await c.query(`INSERT INTO assets(provider_id,kind,title,year,make,model,plate,vin,services,checklist,status,submitted_at,verified_at,verified_by,expires_at)
          VALUES ($1,'truck',$2,$3,$4,$5,$6,$7,$8,$9,$10, now() - interval '3 days', $11, $12, $13) RETURNING id`,
        [p.id, title, 2016 + (k % 9), make, model, `TX${String(4100 + k * 37).padStart(5, "0")}`, `1XP${String(k).padStart(3, "0")}DEMO${String(100000 + k * 7).slice(0, 6)}${k % 10}`.slice(0, 17).padEnd(17, "0"),
         p.categories.filter((x: string) => ["towing", "repair", "tires"].includes(x)), checklist, pending ? "pending" : "approved",
         pending ? null : new Date(Date.now() - (10 + k) * 864e5), pending ? null : ownerAdmin, pending ? null : new Date(Date.now() + (170 - k) * 864e5)]);
      const code = `HBT-${String(1000 + k * 13).slice(-4)}`;
      for (const shot of ["front", "side", "plate"] as const) {
        const fid = await savePhoto(p.owner, truckPng(COLORS[k % COLORS.length], shot, k));
        await c.query(`INSERT INTO asset_photos(asset_id,file_id,shot,challenge_code,lat,lng,captured_at) SELECT $1,$2,$3,$4,lat+0.002,lng+0.002, now() - interval '3 days' FROM providers WHERE id=$5`,
          [a.rows[0].id, fid, shot, code, p.id]);
      }
    }
    await c.query(`UPDATE reviews SET truck_condition = LEAST(5, GREATEST(2, quality + CASE WHEN id % 5 = 0 THEN -1 ELSE 0 END)), honesty = LEAST(5, GREATEST(2, price + CASE WHEN id % 4 = 0 THEN 1 ELSE 0 END))`);
    // Arrival checks on finished road calls: most match, one doesn't (shows in the admin queue).
    const doneJobs = (await c.query(`SELECT r.id, r.accepted_provider_id, r.accepted_at, (SELECT id FROM users u WHERE u.provider_id=r.accepted_provider_id AND u.provider_role='owner' LIMIT 1) AS owner,
        (SELECT a.id FROM assets a WHERE a.provider_id=r.accepted_provider_id AND a.status='approved' LIMIT 1) AS asset
        FROM requests r WHERE r.status IN ('done','in_progress') AND r.service IN ('towing','repair','tires') ORDER BY r.id`)).rows;
    for (const [k, j] of doneJobs.entries()) {
      if (!j.asset) continue;
      const fid = await savePhoto(j.owner, truckPng(COLORS[(k + 1) % COLORS.length], "side", 100 + k));
      await c.query("UPDATE files SET public=false WHERE id=$1", [fid]);
      const match = k === 1 ? false : k % 4 === 3 ? null : true;
      await c.query(`UPDATE requests SET arrival_photo=$2, arrival_asset_id=$3, arrived_at=$4, customer_match=$5, customer_match_note=$6 WHERE id=$1`,
        [j.id, fid, j.asset, new Date(new Date(j.accepted_at).getTime() + 40 * 60_000), match, match === false ? "Demo: an older wrecker with a different company name came" : ""]);
    }
    // Guided intake on open requests, and one pin far from the phone.
    const open = (await c.query("SELECT id, service, lat, lng FROM requests WHERE status IN ('open','accepted','on_the_way','in_progress') ORDER BY id")).rows;
    const DEMO_SYMPTOMS: Record<string, string[]> = { repair: ["Overheating", "Warning light"], towing: ["Won't move", "Loaded trailer"], tires: ["Blowout", "Steer tire"], parts: ["Need it today"], rental: ["Day cab"], financing: ["Used truck"] };
    for (const [k, r] of open.entries()) {
      await c.query("UPDATE requests SET intake=$2, device_lat=$3, device_lng=$4, location_flag=$5 WHERE id=$1",
        [r.id, { symptoms: DEMO_SYMPTOMS[r.service] ?? [], canMove: r.service === "towing" ? false : null, loaded: k % 2 === 0, safeSpot: true },
         k === 0 ? r.lat + 2.1 : r.lat + 0.01, r.lng + 0.01, k === 0 ? "mismatch:146" : ""]);
    }
    const chatJob = (await c.query("SELECT r.id, r.customer_id, (SELECT id FROM users u WHERE u.provider_id=r.accepted_provider_id AND u.provider_role='owner' LIMIT 1) AS owner FROM requests r WHERE r.status='in_progress' LIMIT 1")).rows[0];
    if (chatJob) await c.query("INSERT INTO messages(request_id,sender_id,body,flag,created_at) VALUES ($1,$2,'If you pay cash I can do it cheaper, just Zelle me after.','outside payment app, cash deal', now() - interval '20 minutes')", [chatJob.id, chatJob.owner]);
    // S10 demo risk queue: the signals above, plus a price jump and a customer report, so Admin > Risk has something to review.
    if (chatJob) {
      const pr = (await c.query("SELECT accepted_provider_id FROM requests WHERE id=$1", [chatJob.id])).rows[0].accepted_provider_id;
      await c.query(`INSERT INTO risk_flags(kind,request_id,provider_id,detail,created_at) VALUES
          ('offapp_chat',$1,$2,'outside payment app, cash deal', now() - interval '20 minutes'),
          ('price_jump',$1,$2,'New quote is 60% above the first', now() - interval '15 minutes'),
          ('customer_report',$1,$2,'Price raised after arrival: Demo, asked for more once the truck was hooked', now() - interval '10 minutes')`, [chatJob.id, pr]);
    }
    if (open[0]) await c.query("INSERT INTO risk_flags(kind,request_id,user_id,detail) SELECT 'location_mismatch', id, customer_id, 'Pin 146 mi from phone' FROM requests WHERE id=$1", [open[0].id]);
    await c.query(`INSERT INTO risk_flags(kind,request_id,provider_id,detail)
        SELECT 'arrival_far', r.id, r.accepted_provider_id, 'Arrived 3.4 mi from the pin' FROM requests r WHERE r.customer_match = false LIMIT 1`);
    await c.query(`UPDATE providers p SET avg_reply_minutes = sub.m FROM (SELECT accepted_provider_id id, GREATEST(1, round(avg(extract(epoch FROM accepted_at-created_at)/60)))::int m
                   FROM requests WHERE accepted_at IS NOT NULL GROUP BY 1) sub WHERE p.id=sub.id`);
    await c.query("INSERT INTO blocked_phones(phone,reason) VALUES ('+14695559999','Demo: repeated fake requests')");
    await c.query("INSERT INTO audit_log(action,target) VALUES ('demo.reset','all')");
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  migrate().then(seed).then(() => { console.log("Demo data loaded"); return pool.end(); });
}
