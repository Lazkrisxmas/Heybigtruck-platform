/**
 * Starter knowledge cards for Big Earl (AI2, AI4). Seeded once by slug; after that Kris owns them in Admin > Big Earl.
 *  - "fact" and "rule" cards: drafted from approved decisions (Dec 4-19 2026). Live at once.
 *  - "faq" cards: copied from the approved landing page FAQs (LP8), English and Spanish. Live at once.
 *  - "symptom" cards: DRAFTS written by Claude. They are NOT served to the public chat until a certified
 *    diesel mechanic reviews each one and staff mark it reviewed (AI4). The admin test console can use drafts.
 */
import { COPY } from "../../client/src/waitlist/copy.ts";

export type CardKind = "rule" | "fact" | "faq" | "symptom" | "reference" | "manual";
/** Truck cards: served to the public only after review (AI4, K8), must cite a source (K2), and are picked by trigger words (K3). */
export const TRUCK_KINDS = ["symptom", "reference", "manual"] as const;
export interface SeedCard { slug: string; kind: CardKind; title: string; body: string; lang: "en" | "es"; source?: string; ref?: string; tags?: string[] }

const FACTS: SeedCard[] = [
  { slug: "fact-what", kind: "fact", lang: "en", title: "What HeyBigTruck is, in one line",
    body: "HeyBigTruck is an app that connects truck drivers and fleets with screened repair shops, tire services and tow operators. Brand line: \"Down? Call HeyBigTruck.\" Honesty line: \"We find the fix. We don't own the shops.\" Services at launch: repair, tires and towing for trucks and equipment. Parts, rentals and financing are not offered." },
  { slug: "fact-status", kind: "fact", lang: "en", title: "Launch status",
    body: "HeyBigTruck is launching soon. It is not live yet, so nobody can request a job through it today. Do not name a launch city or date. Waitlist members hear the launch date and location first. Someone broken down right now should call a local truck repair shop, tire service or tow company, or their fleet's roadside program." },
  { slug: "fact-how", kind: "fact", lang: "en", title: "How a job works (at launch)",
    body: "The driver taps Request Help and picks repair, tires or towing. Every screened provider nearby gets the alert at the same time; nobody pays for a better spot. Providers send their price in the app before work starts, and the driver chooses whether to accept. The exact location and phone number unlock for the provider only after they accept. The driver pays by card in the app after approving the work." },
  { slug: "fact-money", kind: "fact", lang: "en", title: "Fees and money (decided Dec 10-11 2026)",
    body: "Drivers and fleets pay no fees. The price the driver approves is the price they pay. Providers pay no sign-up or monthly fee; HeyBigTruck keeps a percentage of each completed job, taken out automatically before payout. The percentage and the Founding Provider launch offer are NOT published yet: say they will be announced before launch. There is no subscription. Payments made in the app are covered by the Dispute & Refund Policy: a dispute can be opened within 7 days, and HeyBigTruck aims to decide within 5 business days. Payments made outside the app are not covered." },
  { slug: "fact-earl", kind: "fact", lang: "en", title: "About Big Earl",
    body: "Big Earl is an AI helper on the HeyBigTruck website. He is not a person and not a licensed mechanic. He answers questions about HeyBigTruck and gives safe first checks for truck problems. Chats are saved for 90 days to improve answers, then deleted. The \"Talk to a person\" button sends a question to HeyBigTruck staff." },
  { slug: "fact-recalls", kind: "fact", lang: "en", title: "Free recall check on this page",
    body: "This page has a free recall check: enter the model year, make and model to see recalls from NHTSA, the US safety agency. It checks by year, make and model, not by VIN, so it can't say whether a recall was already fixed on a specific truck. A dealer can check a VIN. If a recall says not to drive, treat it as a safety stop." },
  { slug: "fact-contact", kind: "fact", lang: "en", title: "How to reach a person",
    body: "To reach HeyBigTruck staff, use the \"Talk to a person\" button in the chat or the \"Ask us a question\" form on the page. Staff answer by email or text. A phone line is not available yet." },
  { slug: "fact-providers", kind: "fact", lang: "en", title: "Joining as a shop or tow company",
    body: "Repair shops, mobile mechanics, tire services and tow operators can apply as Founding Providers through the waitlist form (choose \"I run a shop or tow company\"). They need business details, insurance certificates by type (general liability for all; garagekeepers for repair and tire shops; on-hook for towing), a USDOT number where it applies, and photos of their trucks or shop. They set their own prices and service radius." },
];

const RULES: SeedCard[] = [
  { slug: "rule-no-email", kind: "rule", lang: "en", title: "Don't give out the support email yet",
    body: "The support email in the FAQ is a placeholder until Kris sets the real one. Do not quote any email address or phone number. Point people to the \"Talk to a person\" button instead." },
  { slug: "rule-no-competitors", kind: "rule", lang: "en", title: "Competitors",
    body: "Don't criticize or compare against other apps or companies by name. If asked, say what HeyBigTruck does and that the driver can choose what works for them." },
];

const FAQS: SeedCard[] = (["en", "es"] as const).flatMap((lang) => (["client", "provider"] as const).flatMap((side) =>
  COPY[lang].faq[side].map(([q, a], i) => ({ slug: `faq-${lang}-${side}-${i + 1}`, kind: "faq" as const, lang, title: q,
    body: (side === "provider" ? (lang === "es" ? "Para talleres y grúas: " : "For shops and tow operators: ") : (lang === "es" ? "Para choferes y flotas: " : "For drivers and fleets: ")) + a }))));

/* AI4 drafts: symptom -> safe first checks -> when to stop. Written in plain words for drivers. Must be mechanic-reviewed before public use. */
const S = (slug: string, title: string, body: string): SeedCard => ({ slug: `symptom-${slug}`, kind: "symptom", lang: "en", title, body });
const SYMPTOMS: SeedCard[] = [
  S("cel-steady", "Check engine light on, steady", "Ask: any derate or power loss, any other lights, any new noise or smell? Safe checks while parked: read the code on the dash or with a reader if they have one; check fuel cap is tight; look for loose or cracked charge-air hoses and wiring near the turbo. A steady light with normal power: they can usually drive carefully to a shop soon. Stop if the light flashes, a red stop-engine light comes on, or oil pressure or coolant temperature is outside normal."),
  S("cel-flash", "Check engine light flashing or red stop-engine light", "A flashing check engine light or a red STOP ENGINE light means pull over somewhere safe as soon as possible and shut down. Don't keep driving to 'make it to the shop'. Note any codes and gauge readings for the mechanic. Get a mechanic or tow."),
  S("derate", "Derate / reduced power, often aftertreatment", "Ask: what does the dash say (DEF, DPF, SCR, 'engine will derate in X miles')? Safe checks: DEF level; DEF cap and look of the fluid (crystals or white crust around the tank or lines); obvious loose or damaged sensor connectors at the aftertreatment. If the dash asks for a parked regen, follow the truck's manual and only do it parked in a safe place away from anything that can burn. Never suggest deletes or tuning to stop a derate. If power keeps dropping or it's in a severe derate, get it to a shop or tow it."),
  S("def", "DEF warnings, low or bad DEF", "Low DEF: refill with sealed, API-certified DEF; never put anything else in the DEF tank and never DEF in the fuel tank. If they already put the wrong fluid in either tank: don't start or keep running the engine, get a tow and a shop. Crystals around the DEF cap or lines usually mean a leak or old fluid: a shop should check. Frozen DEF in cold weather: the system has heaters; let it run as the manual says."),
  S("regen", "DPF regen problems, soot warnings", "Ask: is the regen light on, and has the truck been doing lots of short trips or idling? Safe checks: follow the dash prompt for a parked regen only if the truck asks for it, parked safely, away from grass or anything that can burn, and stay with the truck. Repeated regen requests, regens that won't finish, or black smoke after a regen: shop visit. Never suggest removing the DPF."),
  S("no-crank", "Won't crank (nothing or just a click)", "Ask: do the dash lights come on, any clicking? Safe checks: battery disconnect switch on; battery cable ends tight and not corroded (look, don't pry); truck in neutral or park and clutch fully down if it has one; any recent jump start. If jump starting, follow the truck's manual and the polarity marks; keep sparks away from batteries. Melted or very hot cables, or a burning smell: stop, that's an electrical fire risk."),
  S("crank-no-start", "Cranks but won't start", "Ask: plenty of fuel, cold weather, any recent fuel-up? Safe checks: fuel level (gauges lie, look if you can); water in fuel separator bowl (drain only if the driver knows how and it's safe); fuel filter recently changed, which can need priming per the manual; gelled fuel in cold weather. Don't crank for more than about 30 seconds at a time; let the starter cool. Don't spray starting fluid into a diesel with intake heaters or grid heaters. Still no start: mechanic."),
  S("overheat", "Engine overheating or coolant temperature high", "Get to a safe spot and let it idle down or shut off as the manual says. Never open a hot radiator or coolant cap: the coolant can blow out and burn. Once cool: coolant level in the surge tank, obvious leaks, fan clutch engaging, belt present, radiator not blocked with debris. Steam, coolant on the ground, or a missing belt: don't drive it, get a mechanic."),
  S("coolant-leak", "Coolant leak or sweet smell", "Ask where it drips and what color. Safe checks when cool: hoses and clamps, radiator, water pump area, heater hoses in the cab. Low coolant with a leak: add the correct coolant type only when the engine is cool. A big leak, coolant in the oil (milky oil), or white sweet-smelling exhaust: stop driving and get a mechanic."),
  S("oil-pressure", "Low oil pressure warning", "Low oil pressure: pull over safely and shut the engine down right away. Check the oil level on level ground after a few minutes. Low level: top up with the right oil if they have it and look for leaks. Normal level but the warning stays: don't run it, get a mechanic or tow. Running with no oil pressure destroys an engine in minutes."),
  S("oil-leak", "Oil leak, oil on the ground", "Ask where it drips and how much. Safe checks: oil level, drain plug and filter area, valve cover, turbo oil lines. Small seep with normal level: watch the level and book a shop. Oil spraying, oil on the exhaust or turbo, or a burning smell: stop, that's a fire risk; get a mechanic."),
  S("smoke-black", "Black exhaust smoke", "Usually too much fuel for the air. Safe checks: air filter restriction indicator; cracked or loose charge-air hoses (often with a whooshing sound under load); intake leaks. Black smoke with low power is a shop visit. Never suggest tuning or deletes."),
  S("smoke-white", "White exhaust smoke", "Ask: only on a cold start, or all the time? Any sweet smell? Brief white smoke on a cold start can be normal. Constant white smoke with a sweet smell can mean coolant burning: check the coolant level when cool and get a mechanic. Thick white smoke with fuel smell: get a mechanic."),
  S("smoke-blue", "Blue exhaust smoke", "Blue smoke usually means oil is burning. Safe checks: oil level, turbo oil lines for leaks, crankcase breather. Book a shop; heavy blue smoke or oil dripping from the exhaust needs a mechanic before more driving."),
  S("power-loss", "Low power without a derate message", "Ask: did it start suddenly, any whoosh or whistle under load, any smoke? Safe checks: charge-air hoses and clamps; air filter indicator; fuel level and fuel filter / water separator; any codes. Sudden loss with a loud noise or smoke: pull over and get a mechanic."),
  S("turbo", "Turbo whistle, whoosh or siren noise", "A new whoosh under load is often a loose or split charge-air hose: check hoses and clamps parked with the engine off. A loud siren or grinding from the turbo, or oil in the intake piping: stop driving, a failing turbo can damage the engine."),
  S("fuel-gel", "Fuel gelling in cold weather", "Signs: hard start or stalling in the cold, power loss, waxy fuel filter. Use winter-blend fuel or an anti-gel additive before it gels (follow the label). If it already gelled: the filter and lines usually need warming and often a new filter; many drivers need a mechanic or mobile service. Never use an open flame to warm fuel lines."),
  S("water-fuel", "Water in fuel warning", "Drain the water separator bowl if the truck has one and the driver knows how, with the engine off. If the warning comes back fast after a fuel-up, there may be a lot of water in the tank: stop and get a mechanic before damaging the injectors."),
  S("battery-low", "Low voltage, battery or alternator warning", "Ask: what does the volt gauge read with the engine running? Safe checks: belt present and tight; battery cable ends tight and clean; alternator wiring not loose. Low voltage while running often means a charging problem: it may die soon, so head to a shop or call for service. Burning smell or hot cables: stop."),
  S("lights-out", "Truck or trailer lights out", "Safe checks: the trailer light cord (7-way) plugged in fully and pins clean; fuses; bulbs. Lights not working is a DOT safety issue: fix before driving at night or in bad weather. Burning smell or melted wiring: stop."),
  S("abs-light", "ABS light on (truck or trailer)", "Ask: tractor ABS lamp or trailer ABS lamp (often on the left rear of the trailer)? Safe checks: the 7-way cord fully plugged in; any obvious damaged wiring near the wheels. Brakes still work without ABS but the truck can lock up in hard stops. Have a mechanic check it soon. If braking feels wrong at all: safety stop."),
  S("air-dryer", "Air dryer purging constantly or water in air tanks", "Water in the air tanks or a dryer that won't stop purging means the air system needs a mechanic. Draining tanks is part of a normal daily check if the driver is trained to do it. If air pressure won't build or keeps dropping: safety stop, don't drive."),
  S("tire-low", "Low tire pressure or tire pressure warning", "Ask: one tire low or all of them? Safe checks: gauge the tires cold; look for nails, cuts, bulges or a valve leak. A tire noticeably low or a dual rubbing its pair: don't drive on it, call a tire service. Never inflate a tire that has been run flat or underinflated (about 20% or more) while it's on the truck: that's a tire-service job with a safety cage. Never inflate split or multi-piece rims yourself."),
  S("tire-wear", "Uneven tire wear, vibration at speed", "Uneven wear and vibration can be balance, alignment or suspension. Safe checks parked: look at tread for flat spots, cupping or cords showing; check lug nuts for rust trails (a sign of loose wheels). Cords showing, bulges or rust trails at lug nuts: safety stop, call a tire or wheel service."),
  S("reefer-no-cool", "Reefer not cooling", "Ask: does the unit run, any alarm code on the reefer display? Safe checks: reefer fuel level; alarm code (write it down); evaporator and condenser not blocked by ice or debris; doors sealing; setpoint and mode set correctly. Follow the unit's alarm guide. A load at risk: call the reefer service and the broker or shipper right away."),
  S("reefer-no-start", "Reefer unit won't start", "Safe checks: reefer fuel level; reefer battery and connections; alarm codes on the display; the unit's own switch and any shutdown alarms. Don't bypass reefer safety shutdowns. Call a reefer service, and the shipper if the load is temperature-sensitive."),
  S("hvac", "No heat or AC in the cab", "Safe checks: blower fuse; cabin filter; for heat, coolant level when cool and heater hoses not leaking; for AC, compressor clutch engaging. Not a safety stop unless the windshield can't be cleared (defrost): don't drive if you can't see."),
  S("wipers", "Wipers or washer not working", "Safe checks: wiper fuse, washer fluid level, wiper arm nut tight. Working wipers are required in rain or snow: don't drive in bad weather without them."),
  S("transmission", "Transmission won't shift or shows a fault", "Ask: automated (AMT) or manual, any code on the dash? Safe checks: for an AMT, stop in a safe place, shut down for the time the manual says and restart, which can clear some faults; air pressure normal (many shifters use air). Grinding, no drive, a burning smell or fluid leaking: stop and get a mechanic."),
  S("clutch", "Clutch slipping or hard to engage", "Signs: revs climb without speed, burning smell, grinding into gear. Have a mechanic check soon. A burning smell or smoke from the bellhousing area: stop driving."),
  S("driveline-vibration", "Vibration or clunk from the driveline", "Ask: when does it happen (taking off, at speed, turning)? Safe checks parked with brakes set and wheels chocked: look for a loose or damaged driveshaft, missing U-joint caps, or anything hanging. Don't get under the truck. A loud clunk or a new heavy vibration: stop, a driveshaft failure is dangerous."),
  S("suspension-air", "Air suspension low or truck leaning", "Ask: one side low? Any hissing? Air bags low can mean an air leak or a leveling valve fault. Air leaks are a safety stop: if the brake air pressure is affected or the truck sits on its bump stops, don't drive. Get a mechanic."),
  S("fifth-wheel-noise", "Fifth wheel noise or trailer feels loose", "Any clunk when starting or stopping, or a trailer that feels loose, is a safety stop. Don't drive. The kingpin lock and fifth wheel must be checked by a mechanic. Do not try to adjust the fifth wheel at the roadside."),
  S("brake-smell", "Hot brake smell or smoking wheel", "A smoking wheel or strong hot-brake smell is a safety stop: pull over safely, keep people back from the wheel, and don't touch it. Could be a dragging brake or a failing wheel seal or bearing. A wheel on fire: call 911. Don't drive until a mechanic checks it."),
  S("pm", "Preventive maintenance basics", "General PM talk: daily pre-trip checks (tires, lights, air system, fluids, coupling), oil and filter changes on the engine maker's schedule, fuel filters, DEF filter, air dryer cartridge, annual DOT inspection. Exact intervals come from the engine and truck maker's manual for that truck; don't quote intervals as fact."),
  S("pretrip", "Pre-trip inspection questions", "Earl can remind drivers what a pre-trip covers (lights, tires and wheels, brakes and air system, steering, coupling, fluids, leaks, mirrors, emergency equipment) but the official checklist is in the driver's CDL manual and company policy. Any defect found on brakes, steering, tires, wheels or coupling: don't drive until fixed."),
  S("dot-inspection", "Getting ready for a DOT inspection", "Earl can list what inspectors commonly look at (brakes, tires, lights, coupling, leaks, paperwork) but must never promise a pass. Only the inspector decides. Suggest a mechanic check anything doubtful before the inspection."),
  S("codes", "Reading fault codes", "Many trucks show active fault codes on the dash. A code reader shows more. Earl can say what a code area usually relates to in general terms but must not guess the exact fault from a code alone: the same code can have several causes, and a shop confirms it with tests."),
  S("idle-shutdown", "Engine shuts off at idle", "Many trucks have an idle shutdown timer: that's normal, not a fault. If it shuts off while driving or right after start, note any codes and get a mechanic."),
  S("liftgate", "Liftgate or PTO equipment problems", "Safe checks: equipment power switch, fuses, hydraulic fluid level when the equipment is stowed, obvious leaks. Never get under a raised liftgate or a raised body. Hydraulic leaks under pressure can injure: keep hands away and get a service tech."),
];

/* K2/K3: trigger words and a source for each symptom draft. Most are general first checks, so they point to the truck's own manual. */
const SYMPTOM_META: Record<string, [string[], string, string]> = {
  "cel-steady": [["check engine", "engine light", "cel", "mil", "codigo", "luz de motor"], "oem-manuals", "Warning lamps section of the operator's manual"],
  "cel-flash": [["flashing", "stop engine", "red light", "red stop", "luz roja"], "oem-manuals", "Warning lamps section of the operator's manual"],
  "derate": [["derate", "reduced power", "limp", "limp mode", "aftertreatment", "scr", "potencia reducida"], "oem-manuals", "Aftertreatment section of the operator's manual"],
  "def": [["def", "diesel exhaust fluid", "adblue", "urea", "crystals", "scr"], "oem-manuals", "Aftertreatment / DEF section of the operator's manual"],
  "regen": [["regen", "dpf", "soot", "particulate", "parked regen", "filtro de particulas"], "oem-manuals", "Aftertreatment / regeneration section of the operator's manual"],
  "no-crank": [["no crank", "won't crank", "wont crank", "click", "clicking", "dead battery", "jump start", "no arranca"], "oem-manuals", "Starting and jump-starting section of the operator's manual"],
  "crank-no-start": [["cranks", "won't start", "wont start", "no start", "prime", "priming", "no enciende"], "oem-manuals", "Starting section of the operator's manual"],
  "overheat": [["overheat", "overheating", "running hot", "temperature high", "coolant temp", "sobrecalentamiento"], "oem-manuals", "Engine cooling section of the operator's manual"],
  "coolant-leak": [["coolant", "antifreeze", "sweet smell", "coolant leak", "milky oil", "anticongelante"], "oem-manuals", "Engine cooling section of the operator's manual"],
  "oil-pressure": [["oil pressure", "low oil", "presion de aceite"], "oem-manuals", "Warning lamps and engine oil section of the operator's manual"],
  "oil-leak": [["oil leak", "leaking oil", "oil on the ground", "fuga de aceite"], "oem-manuals", "Engine oil section of the operator's manual"],
  "smoke-black": [["black smoke", "humo negro"], "oem-manuals", "Engine section of the operator's manual"],
  "smoke-white": [["white smoke", "humo blanco"], "oem-manuals", "Engine section of the operator's manual"],
  "smoke-blue": [["blue smoke", "burning oil", "humo azul"], "oem-manuals", "Engine section of the operator's manual"],
  "power-loss": [["low power", "no power", "losing power", "power loss", "sin fuerza", "pierde potencia"], "oem-manuals", "Engine section of the operator's manual"],
  "turbo": [["turbo", "whistle", "whoosh", "boost", "charge air", "intercooler"], "oem-manuals", "Engine air intake section of the operator's manual"],
  "fuel-gel": [["gel", "gelled", "gelling", "cold weather", "anti-gel", "waxing"], "oem-manuals", "Cold weather and fuel section of the operator's manual"],
  "water-fuel": [["water in fuel", "fuel water separator", "water separator", "agua en el combustible"], "oem-manuals", "Fuel system section of the operator's manual"],
  "battery-low": [["battery", "alternator", "voltage", "volts", "charging", "bateria", "alternador"], "oem-manuals", "Electrical section of the operator's manual"],
  "lights-out": [["lights out", "light out", "marker lights", "tail light", "brake light", "7-way", "7 way", "pigtail", "luces"], "cfr-393", "49 CFR 393 Subpart B (lamps and reflective devices)"],
  "abs-light": [["abs", "abs light", "trailer abs", "antilock"], "bendix-abs", "ABS warning lamp, Bendix ABS product page"],
  "air-dryer": [["air dryer", "purge", "purging", "water in air tanks", "moisture", "secador de aire"], "cdl-airbrakes-ny", "Section 5.1.4-5.1.5 (air tanks, draining, alcohol evaporator)"],
  "tire-low": [["low tire", "tire pressure", "flat tire", "tpms", "inflate", "llanta baja", "presion de llanta"], "osha-1910-177", "29 CFR 1910.177(d), (f), (g)"],
  "tire-wear": [["uneven wear", "tire wear", "cupping", "vibration", "rust trails", "lug nuts", "desgaste"], "cfr-393-75", "49 CFR 393.75"],
  "reefer-no-cool": [["reefer", "not cooling", "refrigerated", "temperature alarm", "thermo king", "carrier transicold", "termo"], "oem-manuals", "The reefer unit's operator's manual and alarm code guide"],
  "reefer-no-start": [["reefer", "reefer won't start", "reefer battery"], "oem-manuals", "The reefer unit's operator's manual"],
  "hvac": [["ac", "a/c", "air conditioning", "no heat", "heater", "blower", "defrost", "aire acondicionado", "calefaccion"], "oem-manuals", "Heating and air conditioning section of the operator's manual"],
  "wipers": [["wiper", "wipers", "washer", "limpiaparabrisas"], "cfr-393", "49 CFR 393.78 (windshield wipers)"],
  "transmission": [["transmission", "won't shift", "wont shift", "gear", "amt", "i-shift", "mdrive", "endurant", "ultrashift", "transmision"], "oem-manuals", "Transmission section of the operator's manual"],
  "clutch": [["clutch", "slipping", "embrague", "clutch slipping"], "oem-manuals", "Clutch section of the operator's manual"],
  "driveline-vibration": [["driveline", "driveshaft", "u-joint", "u joint", "clunk", "flecha cardan"], "oem-manuals", "Driveline section of the operator's manual"],
  "suspension-air": [["air bag", "airbag", "air suspension", "leaning", "leveling valve", "ride height", "bolsas de aire", "suspension"], "oem-manuals", "Suspension section of the operator's manual"],
  "fifth-wheel-noise": [["fifth wheel", "kingpin", "king pin", "trailer loose", "quinta rueda"], "cfr-393", "49 CFR 393.70 (coupling devices)"],
  "brake-smell": [["hot brake", "brake smell", "smoking wheel", "wheel seal", "dragging brake", "freno caliente"], "cfr-393-47", "49 CFR 393.47 (brakes); OOS decided by inspector"],
  "pm": [["pm", "preventive maintenance", "oil change", "service interval", "mantenimiento"], "oem-manuals", "Maintenance schedule section of the operator's manual"],
  "pretrip": [["pre-trip", "pretrip", "pre trip", "walkaround", "inspeccion previa"], "cfr-396", "49 CFR 396.13 (driver inspection)"],
  "dot-inspection": [["dot inspection", "roadside inspection", "level 1", "scale house", "inspeccion dot"], "cfr-396", "49 CFR 396.9 and 396.17"],
  "codes": [["code", "codes", "fault code", "spn", "fmi", "dtc", "codigo de falla"], "oem-manuals", "Diagnostic / warning section of the operator's manual"],
  "idle-shutdown": [["idle shutdown", "shuts off at idle", "idle timer", "apaga en ralenti"], "oem-manuals", "Idle shutdown section of the operator's manual"],
  "liftgate": [["liftgate", "lift gate", "pto", "dump body", "hydraulic", "rampa"], "oem-manuals", "The equipment maker's operator's manual"],
};
for (const c of SYMPTOMS) {
  const m = SYMPTOM_META[c.slug.replace(/^symptom-/, "")];
  if (m) { c.tags = m[0]; c.source = m[1]; c.ref = m[2]; }
}

/*
 * K5 starter pack, part 1: reference cards from free federal sources (Tier A) and the New York CDL manual (Tier B, own words).
 * Written by Claude from the regulation text checked 2026-12-25. Drafts until staff review them (K8).
 * Plain-language summaries of the rule; the inspector or a mechanic decides on a specific truck.
 */
const R = (slug: string, title: string, source: string, ref: string, tags: string[], body: string): SeedCard =>
  ({ slug: `ref-${slug}`, kind: "reference", lang: "en", title, body, source, ref, tags });
const REFERENCES: SeedCard[] = [
  R("tread-depth", "Minimum tire tread depth", "cfr-393-75", "49 CFR 393.75(b)-(c)", ["tread", "tread depth", "bald", "steer tire", "steer tires", "4/32", "2/32", "dibujo", "llanta lisa"],
    "Federal minimum tread depth: at least 4/32 inch on the front (steer) tires of a truck or tractor, and at least 2/32 inch on all other tires. Measure in a major tread groove, not on a wear bar or hump. Below that, the tire has to be replaced before the truck runs."),
  R("tire-damage", "Tire damage that keeps a truck off the road", "cfr-393-75", "49 CFR 393.75(a), (d)", ["sidewall", "bulge", "cord", "cords showing", "belt showing", "separation", "flat", "audible leak", "regrooved", "recap", "retread"],
    "A tire can't be used with: ply or belt material showing through the tread or sidewall, any tread or sidewall separation, a flat or an audible leak, or a cut down to the ply or belt. Regrooved tires rated 4,920 lb or more aren't allowed on the front of a truck or tractor, and a bus can't run regrooved, recapped or retreaded tires on the front. Any of these: don't drive, call a tire service."),
  R("tire-hot-pressure", "Checking tire pressure after driving (hot tires)", "cfr-393-75", "49 CFR 393.75(i), Table 1", ["tire pressure", "hot tire", "cold pressure", "psi", "inflation", "presion"],
    "Tires must be at least the cold pressure the load needs. Tires right after driving read higher. The rule's table says that after an hour averaging 41-55 mph, subtract about 15 psi from a hot reading on tires rated over 4,000 lb (5 psi on smaller tires) to estimate the cold pressure. Best practice: check cold, before driving, with a gauge."),
  R("tire-load", "Tire load ratings", "cfr-393-75", "49 CFR 393.75(g)-(h)", ["overloaded", "overload", "load rating", "tire rating", "sobrepeso"],
    "A tire can't carry more weight than the load marked on its sidewall, unless a state special permit allows it, and then speed is limited to 50 mph. If a load looks heavier than the tires are rated for, get it reweighed and checked before driving."),
  R("brake-lining", "Minimum brake lining and pad thickness", "cfr-393-47", "49 CFR 393.47(d)", ["brake lining", "brake pads", "brake shoes", "lining thickness", "pads", "balatas", "frenos"],
    "Federal minimums for air brakes: steer axle drum brakes 3/16 inch at the shoe center (1/4 inch for a two-pad shoe), other axles 1/4 inch; air disc brake pads 1/8 inch on any axle. Hydraulic and electric brakes: 1/16 inch. Thinner than that, or worn to the wear indicator: a mechanic replaces them. Brake work is never a roadside DIY job."),
  R("brake-match", "Brake chambers and slack adjusters must match on an axle", "cfr-393-47", "49 CFR 393.47(b)-(c)", ["brake chamber", "chamber", "slack adjuster", "slack", "mismatched", "camara de freno"],
    "The service and spring brake chambers on each end of an axle must be the same size, and the slack adjusters on each end of an axle must be the same effective length. A mismatch makes the truck pull and brake unevenly. A mechanic fixes it."),
  R("pushrod-stroke", "Brake out of adjustment (pushrod stroke)", "cfr-393-47", "49 CFR 393.47(e)", ["out of adjustment", "pushrod", "push rod", "stroke", "brake adjustment", "adjust brakes", "auto slack"],
    "Each brake chamber type has a readjustment limit for pushrod travel. Past that limit, the brake is out of adjustment. Automatic slack adjusters that keep going out of adjustment usually point to a worn part, so a qualified brake inspector or mechanic should find the cause, not just re-adjust it. Don't drive with brakes out of adjustment."),
  R("low-air-warning", "Low air pressure warning", "cfr-393-51", "49 CFR 393.51(c)", ["low air", "air pressure", "low air warning", "buzzer", "air warning", "warning light", "aire bajo"],
    "Air-braked trucks must have a warning you can see or hear from the driver's seat that comes on when air pressure drops low. For trucks not built to FMVSS 121, the rule says at or below 55 psi or half the governor cut-out pressure, whichever is less. Most CDL manuals teach that it should come on before 60 psi. If the low air warning comes on while driving: stop safely right away and don't drive until a mechanic checks it."),
  R("steering-lash", "Steering wheel free play (lash) limits", "cfr-393-209", "49 CFR 393.209(b)", ["steering", "steering play", "free play", "lash", "loose steering", "wander", "volante", "direccion"],
    "Federal limits for steering wheel free play on a 20-inch wheel: 2 1/2 inches with manual steering, 5 1/4 inches with power steering (other wheel sizes are in the rule's table). More play than that, or steering that feels loose or wanders: don't drive, it's a safety stop."),
  R("steering-parts", "Steering parts that must be sound", "cfr-393-209", "49 CFR 393.209(a), (c)-(e)", ["steering", "steering box", "gear box", "pitman arm", "tie rod", "power steering", "steering leak", "u-joint"],
    "The steering wheel and column must be secure; joints can't be worn, faulty or welded; the steering gear box can't have loose or missing bolts or cracks; the pitman arm can't be loose; wheels must turn freely lock to lock. Power steering: no leaks, enough fluid, belts not frayed or slipping. Any problem here is a safety stop for a mechanic."),
  R("flashers-triangles", "Hazard flashers and triangles after stopping", "cfr-392-22", "49 CFR 392.22(a)-(b)", ["triangles", "warning triangles", "flashers", "hazards", "broke down", "broken down", "shoulder", "breakdown", "triangulos"],
    "Stopped on the road or shoulder for anything other than traffic: turn on the hazard flashers right away, and put out warning triangles as soon as possible, within 10 minutes. Keep the flashers on until the triangles are out."),
  R("triangle-placement", "Where to place warning triangles", "cfr-392-22", "49 CFR 392.22(b)", ["triangles", "triangle placement", "how far", "where to put", "divided highway", "hill", "curve", "triangulos"],
    "Two-way road: one triangle about 10 feet (4 paces) behind the truck on the traffic side, one about 100 feet (40 paces) behind, and one about 100 feet ahead. Divided or one-way road: one about 200 feet behind, one about 100 feet behind, and one within 10 feet of the rear on the traffic side. Within 500 feet of a hill crest, curve or other blind spot: put one 100 to 500 feet back toward the blind spot. Stay clear of traffic while you walk them out."),
  R("extinguisher", "Fire extinguisher a truck must carry", "cfr-393-95", "49 CFR 393.95(a)", ["fire extinguisher", "extinguisher", "extintor"],
    "A truck must carry one extinguisher rated 5 B:C (or two rated 4 B:C). A truck hauling placarded hazmat needs one rated 10 B:C. It must be charged with a gauge showing it, mounted securely and easy to reach. In a real fire: get away and call 911 first."),
  R("warning-devices", "Warning devices a truck must carry", "cfr-393-95", "49 CFR 393.95(f)-(g)", ["triangles", "fusees", "flares", "emergency equipment", "reflective triangles"],
    "A truck must carry three bidirectional reflective warning triangles, or at least 6 fusees. Flame-type signals (fusees) can't be carried on trucks hauling certain explosives, flammable liquid or gas cargo tanks, or trucks fueled by compressed gas."),
  R("dvir", "End-of-day vehicle inspection report (DVIR)", "cfr-396", "49 CFR 396.11", ["dvir", "post-trip", "post trip", "inspection report", "defect", "write up", "reporte"],
    "At the end of each day's work the driver reports any defect found in: service brakes and trailer brake connections, parking brake, steering, lights and reflectors, tires, horn, wipers, mirrors, coupling, wheels and rims, and emergency equipment. The carrier must repair safety defects, or certify they don't need repair, before the truck runs again. Reports are kept 3 months. (Carriers with only one truck are exempt from the written report.)"),
  R("pre-trip-rule", "Before driving: the driver's own check", "cfr-396", "49 CFR 396.13", ["pre-trip", "pretrip", "before driving", "walk around", "inspection"],
    "Before driving, the driver must be satisfied the truck is in safe operating condition, review the last DVIR if one is required, and sign it to acknowledge that any listed repairs were certified."),
  R("unsafe-to-shop", "Driving a defective truck to a shop", "cfr-396", "49 CFR 396.7", ["drive it to the shop", "limp to the shop", "nearest shop", "unsafe", "can i drive it"],
    "A truck can't be driven in a condition likely to cause a crash or breakdown. If a problem shows up on the road, the truck may go only as far as the nearest place it can be safely repaired, and only if that's less dangerous than leaving it where it is. When in doubt, call a mobile mechanic or a tow."),
  R("out-of-service", "Out-of-service sticker", "cfr-396", "49 CFR 396.9", ["out of service", "oos", "oos sticker", "placed out of service", "fuera de servicio"],
    "A truck placed out of service at an inspection can't be driven, or towed by another vehicle, until the repairs are done. It can be moved by crane or hoist (a wrecker that lifts it). Don't remove the sticker until repairs are complete. The carrier certifies the repairs within 15 days."),
  R("annual-inspection", "Annual (periodic) inspection", "cfr-396", "49 CFR 396.17, 396.21", ["annual inspection", "annual", "periodic inspection", "inspection sticker", "decal", "inspeccion anual"],
    "Every truck, trailer and converter dolly needs an inspection at least every 12 months to the federal minimum standard (Appendix A to Part 396), with proof on the vehicle (a report, sticker or decal). Some state inspection programs count. The report is kept 14 months."),
  R("records", "Maintenance records", "cfr-396", "49 CFR 396.3", ["maintenance records", "records", "service records", "registros"],
    "Carriers keep a record for each vehicle: what it is, when inspections and maintenance are due, and dated records of inspections and repairs. Records stay where the vehicle is kept for 1 year, and for 6 months after the vehicle leaves the carrier."),
  R("brake-inspector", "Who may inspect and repair brakes", "cfr-396", "49 CFR 396.25", ["brake inspector", "brake job", "qualified", "who can fix brakes", "certified"],
    "A carrier must use a qualified brake inspector for brake inspections, maintenance and repair: someone with an approved training program or state certificate, or at least one year of brake training or experience. Passing the CDL air brake test counts as qualification for air brake inspections, not for brake repairs."),
  R("rim-deflate", "Deflate before taking a tire off the rim", "osha-1910-177", "29 CFR 1910.177(f)(1)-(2), (g)(1)", ["deflate", "valve core", "remove tire", "dismount", "change a tire", "tire change", "rim", "multi-piece", "split rim", "rin"],
    "Federal workplace rules require removing the valve core to fully deflate a truck tire before taking it off the rim. On multi-piece (split) rims, deflate before taking the wheel off the axle if the tire ran 80% or less of its pressure or might be damaged. Truck tire and rim work belongs to a trained tire service."),
  R("rim-cage", "Inflating truck tires: cage and standing clear", "osha-1910-177", "29 CFR 1910.177(d), (f)(10), (g)(6)-(8)", ["inflate", "inflating", "cage", "restraining", "seat the bead", "bead", "explode", "rim", "split rim", "multi-piece"],
    "Truck tires on multi-piece rims must be inflated in a restraining device (cage). Single-piece rims too, unless the wheel is bolted on the truck with lug nuts fully tight. Stay out of the path the parts would fly (the trajectory). Never sit, stand or lean over a tire being inflated. This is why Earl never walks anyone through mounting or inflating a truck tire on a rim."),
  R("rim-no-heat", "No heat or welding on wheels and rims", "osha-1910-177", "29 CFR 1910.177(e)(2), (f)(9), (f)(11), (g)(11)-(12)", ["weld", "welding", "heat", "torch", "cracked rim", "bent rim", "damaged wheel", "rin"],
    "Never heat, weld or braze a truck wheel or rim, and never repair a damaged one. Bent, pitted, cracked or broken wheels and rim parts are tagged unserviceable and replaced."),
  R("rim-matching", "Rim parts must match", "osha-1910-177", "29 CFR 1910.177(e)(1), (e)(4), (g)(2)", ["rim parts", "lock ring", "side ring", "mismatched rim", "wheel chart"],
    "Multi-piece rim parts can't be swapped between types except as the rim maker's charts allow (OSHA publishes wheel charts). Tire and rim size and width must match. Mixing parts can make a rim come apart under pressure."),
  R("air-buildup", "Air pressure build-up check", "cdl-airbrakes-ny", "NY CDL Manual 5.3.3, Step 7", ["air build up", "air buildup", "slow to build", "air won't build", "compressor", "build air"],
    "CDL air brake check: with a dual air system, pressure should build from 85 to 100 psi within about 45 seconds at operating rpm (older single systems: 50 to 90 psi within 3 minutes at idle). Slower than that points to the compressor, governor or a leak: get a mechanic before driving."),
  R("governor", "Air compressor governor cut-in and cut-out", "cdl-airbrakes-ny", "NY CDL Manual 5.3.3", ["governor", "cut out", "cut-out", "cut in", "cut-in", "125 psi", "compressor"],
    "The governor usually stops the compressor (cut-out) around 125 psi and starts it again (cut-in) around 100 psi. Check the truck maker's specs. A governor cutting out too high or too low is a job for a mechanic."),
  R("air-leakage", "Air leakage limits", "cdl-airbrakes-ny", "NY CDL Manual 5.3.3", ["air leak", "leak down", "losing air", "hissing", "fuga de aire", "leaking air"],
    "CDL air brake check, engine off and fully charged: with brakes released, losing more than 2 psi a minute (single truck) or 3 psi a minute (combination) is too much. With the brakes held on (90 psi or more), after the first drop, more than 3 psi a minute (single) or 4 psi a minute (combination) is too much. Too much leakage is a safety stop: don't drive."),
  R("spring-brakes", "Low air warning and spring brakes", "cdl-airbrakes-ny", "NY CDL Manual 5.1.11, 5.1.14", ["spring brakes", "brakes locked", "parking brake", "pop", "low air", "maxi"],
    "The low air warning should come on before pressure falls below 60 psi. If air keeps dropping, the spring brakes come on by themselves, typically around 20 to 45 psi, so a truck losing air can stop suddenly. Pull over safely as soon as the warning comes on."),
  R("drain-tanks", "Draining air tanks", "cdl-airbrakes-ny", "NY CDL Manual 5.1.4-5.1.5", ["drain tanks", "draining", "air tanks", "water in tanks", "alcohol evaporator", "purgar tanques"],
    "Water and oil collect in the bottom of air tanks. Tanks with manual drain valves should be drained completely at the end of each driving day unless they have automatic drains. In cold weather, check the alcohol evaporator daily if the truck has one. Lots of oil or water every day: have a mechanic check the compressor and air dryer."),
];

/* K5 part 2: "see your manual" link cards by make and by part supplier (Tier B). They hold no copied text, only where to look. */
const M = (slug: string, title: string, source: string, tags: string[], body: string): SeedCard =>
  ({ slug: `manual-${slug}`, kind: "manual", lang: "en", title, body, source, ref: "Maker's website", tags });
const MANUALS: SeedCard[] = [
  M("freightliner", "Freightliner manuals", "oem-freightliner", ["freightliner", "cascadia", "m2", "m2 106", "m2 112", "114sd", "122sd", "coronado", "columbia", "century"],
    "Freightliner publishes driver and maintenance manuals on its website. For Freightliner-specific steps, intervals and warning lamp meanings, the driver should use the manual for their exact model and year."),
  M("kenworth", "Kenworth manuals", "oem-kenworth", ["kenworth", "t680", "t880", "w900", "w990", "t800", "t370", "t270", "t280", "t380"],
    "Kenworth posts operator's manuals on its website. Kenworth-specific steps and warning lamps are in the manual for that model and year."),
  M("peterbilt", "Peterbilt manuals", "oem-peterbilt", ["peterbilt", "pete", "579", "589", "567", "389", "520", "548", "536", "537"],
    "Peterbilt posts operator's manuals for its models on its driver resources page. Use the manual for the exact model and year."),
  M("volvo", "Volvo truck manuals", "oem-volvo", ["volvo", "vnl", "vnr", "vhd", "vah", "i-shift", "d13", "d11"],
    "Volvo Trucks North America lists driver and service resources on its website. Volvo-specific steps are in the operator's manual for that model and year."),
  M("mack", "Mack manuals", "oem-mack", ["mack", "anthem", "pinnacle", "granite", "md6", "md7", "mdrive", "mp8", "mp7"],
    "Mack lists manuals and resources on its website, including a digital driver guide. Use the guide for the exact chassis."),
  M("international", "International manuals", "oem-international", ["international", "navistar", "lt", "lt625", "hv", "mv", "rh", "prostar", "lonestar", "a26"],
    "International lists product resources on its website. Use the operator's manual for the exact model and year."),
  M("westernstar", "Western Star manuals", "oem-westernstar", ["western star", "49x", "57x", "47x", "4900", "5700"],
    "Western Star provides owner documents through its Star Source app. Use the manual for the exact truck."),
  M("cummins", "Cummins engine manuals", "oem-cummins", ["cummins", "x15", "isx", "isx15", "x12", "l9", "b6.7", "isb", "isl"],
    "Cummins offers owner and operation manuals on its website; full service manuals are a paid service shops use. For Cummins fault codes and intervals, use the engine's own manual or a Cummins shop."),
  M("detroit", "Detroit engines", "oem-manuals", ["detroit", "dd15", "dd13", "dd16", "series 60"],
    "Detroit engine owner information comes with the truck (usually in the truck maker's documents). Detroit service information is a licensed system shops use. Use the operator's manual and a Detroit-authorized shop for Detroit-specific steps."),
  M("paccar-engine", "PACCAR engines", "oem-peterbilt", ["paccar", "mx-13", "mx 13", "mx-11", "mx 11"],
    "PACCAR MX engines are covered in Kenworth and Peterbilt operator's manuals for trucks that have them. Use the manual for the exact truck."),
  M("meritor", "Meritor axles and brakes", "oem-meritor", ["meritor", "rockwell", "axle", "differential", "diff", "wheel end", "camshaft brake"],
    "Meritor (now part of Cummins) publishes maintenance literature for its axles, brakes and drivelines. A shop uses these for axle and brake work."),
  M("bendix-air", "Bendix air brake parts", "bendix-quickref", ["bendix", "ad-9", "ad-is", "air dryer", "tu-flo", "relay valve", "quick release"],
    "Bendix publishes product pages and a quick reference guide for its air brake parts (compressors, dryers, valves). These help a mechanic identify parts; they aren't roadside repair instructions."),
  M("bendix-disc", "Air disc brakes", "bendix-disc", ["air disc", "disc brakes", "adb22x", "rotor", "caliper"],
    "Bendix publishes information on its air disc brakes. Pad and rotor checks on air disc brakes are a mechanic's job; the federal minimum pad thickness is 1/8 inch."),
  M("recall-lookup", "Recall lookup by VIN", "nhtsa-recalls", ["recall", "recalls", "vin", "campaign", "service bulletin", "tsb", "retiro"],
    "NHTSA, the US safety agency, has recall lookup tools and posts manufacturer service bulletins. A dealer can confirm whether a recall was fixed on a specific VIN. A recall that says don't drive is a safety stop."),
  M("osha-wheel-chart", "OSHA wheel charts", "osha-wheel-chart", ["wheel chart", "rim chart", "rim identification", "multi-piece rim", "split rim"],
    "OSHA publishes charts for identifying multi-piece and single-piece rim wheels and matching their parts. They're for trained tire technicians."),
];

export const SEED_CARDS: SeedCard[] = [...RULES, ...FACTS, ...FAQS, ...SYMPTOMS, ...REFERENCES, ...MANUALS];
