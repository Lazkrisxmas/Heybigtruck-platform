export const SERVICES = [
  { id: "repair", label: "Repair" },
  { id: "towing", label: "Towing" },
  { id: "tires", label: "Tires" },
  { id: "parts", label: "Parts" },
  { id: "rental", label: "Rental" },
  { id: "financing", label: "Financing" },
] as const;
export type ServiceId = (typeof SERVICES)[number]["id"];
export const SERVICE_IDS = SERVICES.map((s) => s.id) as [ServiceId, ...ServiceId[]];
/** Batch 1 (approved 2026-12-10): day one is Repair, Towing and Tires only. Parts, Rental and Financing stay in the
 *  database for later but are hidden from customers and providers, and new requests for them are refused. */
export const LIVE_SERVICE_IDS = ["repair", "towing", "tires"] as const satisfies readonly ServiceId[];
export const LIVE_SERVICES = SERVICES.filter((s) => (LIVE_SERVICE_IDS as readonly string[]).includes(s.id));
export const isLiveService = (id: string) => (LIVE_SERVICE_IDS as readonly string[]).includes(id);

export const TRUCK_TYPES = [
  "Semi / Class 8", "Box truck", "Dump truck", "Reefer", "Flatbed", "Tanker", "Pickup / Class 3-5", "Bus / Coach", "Other",
] as const;

export const BRANDS = ["Freightliner", "Peterbilt", "Kenworth", "Volvo", "International", "Mack", "Western Star", "Isuzu", "Hino", "Ford", "Cummins", "Detroit"] as const;

export const BUSINESS_TYPES = [
  "Repair shop", "Mobile mechanic", "Towing & recovery", "Tire shop", "Parts supplier", "Rental yard", "Dealer", "Lender / financing",
] as const;
/** Business types offered at sign-up during the pilot (the others stay valid for existing records). */
export const LIVE_BUSINESS_TYPES = ["Repair shop", "Mobile mechanic", "Towing & recovery", "Tire shop", "Dealer"] as const;

/** Insurance each provider needs, by the services they offer. General liability is always required. */
export const INSURANCE_TYPES = {
  general_liability: { label: "General liability", why: "Required for every provider." },
  garagekeepers: { label: "Garagekeepers", why: "Covers a customer's truck while it's in your care. Required for Repair and Tires." },
  on_hook: { label: "On-hook (cargo / towing)", why: "Covers the truck while it's on your tow. Required for Towing." },
} as const;
export type InsuranceType = keyof typeof INSURANCE_TYPES;
export function requiredInsurance(categories: readonly string[]): InsuranceType[] {
  const out: InsuranceType[] = ["general_liability"];
  if (categories.some((c) => c === "repair" || c === "tires")) out.push("garagekeepers");
  if (categories.includes("towing")) out.push("on_hook");
  return out;
}

/** Time a provider has to accept, by urgency. */
export const ACCEPT_WINDOW_SEC = { urgent: 10 * 60, planned: 24 * 60 * 60 } as const;

export const REQUEST_STATUS_LABEL: Record<string, string> = {
  open: "Waiting for a provider",
  accepted: "Accepted",
  on_the_way: "On the way",
  in_progress: "In progress",
  done: "Done",
  quote_sent: "Quote sent",
  quote_declined: "Quote declined",
  paid: "Paid in the app",
  prep: "Parts and tools listed",
  arrival_check: "Arrival check",
  cancelled: "Cancelled",
  expired: "No one accepted in time",
};

/* ---------- F3 guided intake: tap-to-answer symptoms per service, and what a provider may want to bring ---------- */
export const INTAKE_SYMPTOMS: Record<string, string[]> = {
  repair: ["Won't start", "Overheating", "Air leak / brakes", "Warning light", "Electrical", "Fluid leak", "DEF / emissions", "Strange noise", "Other"],
  towing: ["Won't move", "Accident", "Stuck / off road", "Loaded trailer", "Bobtail (no trailer)", "Other"],
  tires: ["Blowout", "Flat", "Low pressure", "Damaged rim", "Steer tire", "Drive tire", "Trailer tire", "Other"],
  parts: ["Need it today", "Need it delivered", "OEM only", "Aftermarket OK", "Other"],
  rental: ["Day cab", "Sleeper", "Reefer trailer", "Dry van trailer", "Other"],
  financing: ["New truck", "Used truck", "Repair financing", "Other"],
};
/** Suggested parts and tools for the provider's "bringing these" list, by symptom. */
export const PREP_SUGGESTIONS: Record<string, string[]> = {
  "Won't start": ["Jump pack", "Batteries", "Starter", "Multimeter"],
  "Overheating": ["Coolant", "Hoses and clamps", "Thermostat", "Fan clutch check"],
  "Air leak / brakes": ["Air lines and fittings", "Glad hands", "Brake chamber", "Slack adjuster"],
  "Warning light": ["Diagnostic scanner"],
  "Electrical": ["Multimeter", "Fuses and relays", "Wiring kit"],
  "Fluid leak": ["Oil", "Coolant", "Absorbent pads", "Hoses and clamps"],
  "DEF / emissions": ["DEF fluid", "Diagnostic scanner", "DEF sensor"],
  "Blowout": ["Steer tire", "Drive tire", "Tire iron and impact gun", "Valve stems"],
  "Flat": ["Tire plug kit", "Air compressor", "Spare tire"],
  "Low pressure": ["Air compressor", "Valve stems"],
  "Damaged rim": ["Replacement rim", "Lug nuts"],
  "Accident": ["Heavy wrecker", "Absorbent pads", "Cones and flares"],
  "Stuck / off road": ["Winch and rigging", "Heavy wrecker"],
  "Loaded trailer": ["Heavy wrecker", "Landoll or lowboy"],
};
export const INTAKE_QUESTIONS = [
  { id: "canMove", label: "Can the truck move under its own power?" },
  { id: "loaded", label: "Is it loaded?" },
  { id: "safeSpot", label: "Is the driver in a safe spot?" },
] as const;

/* ---------- F4 chat quick replies ---------- */
export const QUICK_REPLIES = {
  customer: ["I'm at the truck", "Hazards are on", "Where are you now?", "Please call me when you arrive", "Thank you!"],
  provider: ["On my way", "About 15 minutes out", "I've arrived", "Can you send a photo of the problem?", "Parts are on board"],
} as const;

/* ---------- F5 truthful providers: what each declared item needs before it can carry a "Verified" badge ---------- */
export const ASSET_KINDS = ["truck", "equipment", "service"] as const;
export const REQUIRED_SHOTS: Record<string, string[]> = {
  truck: ["front", "side", "plate"],
  equipment: ["equipment"],
  service: ["proof"],
};
export const SHOT_LABEL: Record<string, string> = {
  front: "Front of the truck", side: "Driver side", plate: "License plate (readable)", tires: "Tires", inside: "Cab / tool area",
  equipment: "The equipment", proof: "Certificate or work sample",
};
/** Roadworthiness checklist. Every answer must be "yes" (and the inspection date current) to submit a truck. */
export const ROADWORTHY_CHECKS = [
  { id: "annual_inspection", label: "Annual DOT inspection is current" },
  { id: "tires", label: "Tires have legal tread, no cuts or bulges" },
  { id: "lights", label: "All lights and signals work" },
  { id: "brakes", label: "Brakes and air system checked in the last 90 days" },
  { id: "no_leaks", label: "No active oil, fuel or coolant leaks" },
  { id: "safety_gear", label: "Fire extinguisher, triangles and cones on board" },
] as const;
/** Verified items are checked again after this many days. */
export const RECHECK_DAYS = 180;

/**
 * S11: coverage of Kris's 50 high-risk stress-test scenarios (2026-11-29), shown in Admin > Attack lab.
 * covered = handled now (test or lab scenario) · partial = handled in part · later = needs a feature the MVP doesn't have · golive = needs Stripe/Twilio/Cloudflare/FMCSA.
 */
export type CoverageStatus = "covered" | "partial" | "later" | "golive";
export const COVERAGE: [number, string, CoverageStatus, string, string][] = [
  [1, "USDOT cloning", "covered", "Duplicate USDOT holds both businesses (S5). Live FMCSA lookup at go-live.", "chameleon"],
  [2, "Chameleon carrier", "covered", "Sign-ups reusing a blocked phone, email or device are flagged (S9).", "chameleon"],
  [3, "Deepfake KYC", "later", "No selfie/ID check in the MVP; staff review documents by hand.", ""],
  [4, "Account renting", "partial", "Truck checked on arrival; the driver's identity is not.", "verification_dodge"],
  [5, "Synthetic credit bust-out", "later", "No credit or net terms.", ""],
  [6, "SIM-swap account takeover", "golive", "Step-up check on payment or phone changes (Twilio).", ""],
  [7, "Promo code race", "covered", "No public codes; discounts priced on the server.", "payment_tamper"],
  [8, "Coupon stacking", "covered", "Discounts computed and frozen per quote.", "payment_tamper"],
  [9, "Referral farming", "later", "No referrals.", ""],
  [10, "Threshold cancel", "later", "No cart or order minimums.", ""],
  [11, "Negative quantity", "covered", "Quotes are whole cents, $1 to $100,000.", "payment_tamper"],
  [12, "Abandoned-cart bots", "later", "No cart.", ""],
  [13, "Double brokering", "covered", "Arrival photo + customer match check catch a different company.", "verification_dodge"],
  [14, "Bank swap before payout", "golive", "Stripe Connect; hold on bank changes.", ""],
  [15, "Collusion / wash trading", "covered", "Same phone, device or connection on both sides is flagged (S9).", "chameleon"],
  [16, "Card testing", "golive", "Stripe Radar + 3-D Secure.", ""],
  [17, "Friendly chargebacks", "golive", "Evidence captured now (timeline, photos, receipt); Stripe disputes later.", ""],
  [18, "Partial capture desync", "covered", "Server price only; job can't close unpaid.", "payment_tamper"],
  [19, "GPS spoofing", "covered", "Impossible jumps ignored and flagged (S3); pin vs phone at booking.", "gps_spoof"],
  [20, "Ghost trips / dry-run fees", "covered", "Distance at 'Arrived' shown and flagged (S4); fair cancels (S6).", "gps_spoof"],
  [21, "Route deviation", "later", "No freight loads; ETA honesty via S3.", ""],
  [22, "Off-platform circumvention", "covered", "Disguised numbers, handles and app names flagged (S1).", "offapp_evasion"],
  [23, "Hostage / ransom fees", "covered", "Price-jump warning + customer report (S7).", "price_hostage"],
  [24, "Support impersonation", "covered", "'We never ask for your code' on sign-in, text and chat (S8); fake support links flagged (S2).", "phishing_link"],
  [25, "AI or stock proof photos", "partial", "Capture code, fresh upload, duplicate check; AI images can't be detected in a web app.", "verification_dodge"],
  [26, "Counterfeit OEM parts", "later", "No parts store yet.", ""],
  [27, "Empty-box returns", "later", "No returns yet.", ""],
  [28, "Core fraud", "later", "No core deposits yet.", ""],
  [29, "Wardrobing", "later", "No returns yet.", ""],
  [30, "Bait-and-switch listing", "covered", "Per-truck verification + arrival match.", "verification_dodge"],
  [31, "Review bombing / extortion", "covered", "Reviews need a paid job; provider reply; hiding needs a reason (S12).", ""],
  [32, "Brushing", "covered", "One review per paid, finished job; self-dealing flagged (S9).", "chameleon"],
  [33, "Competitor book-and-cancel", "covered", "New-account cap; late cancels need a reason and limit repeat cancellers (S6).", "fake_flood"],
  [34, "False reports, auto-suspension", "covered", "Nothing suspends automatically; a person decides.", "price_hostage"],
  [35, "Layer-7 DDoS on search", "golive", "Per-IP limit now; Cloudflare WAF at launch.", "traffic_flood"],
  [36, "Credential stuffing", "covered", "IP limit, bcrypt, code on new devices, staff always need a code.", "data_theft"],
  [37, "IDOR on invoices", "covered", "Other people's ids return 404.", "data_theft"],
  [38, "Scraping", "covered", "Rate-limited; phones and exact spots hidden.", "data_theft"],
  [39, "SMS / OTP pumping", "covered", "US numbers only, per-phone and per-IP limits. Daily cap with Twilio at go-live.", "fake_flood"],
  [40, "GraphQL batching", "later", "REST API only.", ""],
  [41, "Double-booking race", "covered", "Accept is atomic.", ""],
  [42, "Tax jurisdiction arbitrage", "golive", "Stripe Tax with payments.", ""],
  [43, "In-app phishing links", "covered", "Outside links can't be clicked; look-alikes flagged (S2).", "phishing_link"],
  [44, "Time-zone cancellation", "later", "No timed cancel rules; S6 uses server time.", ""],
  [45, "Webhook replay", "golive", "Signed Stripe webhooks + idempotency.", ""],
  [46, "Stored XSS", "covered", "React escaping, no raw HTML, strict CSP.", ""],
  [47, "Malicious PDF / SSRF", "covered", "File type sniffed, served as download, no server-side URL fetches.", ""],
  [48, "Sub-user privilege escalation", "covered", "Role guards (technicians can't quote).", "payment_tamper"],
  [49, "Offline desync", "covered", "Server owns every status change.", ""],
  [50, "Stolen parts / INFORM Act", "later", "Applies when parts sellers launch.", ""],
];
