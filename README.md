# HeyBigTruck

A mobile-first web app (installable on phones) that connects **truck owners and fleets** with **truck service providers**. The pilot covers **repair, tires and towing**; parts, rental and financing are built but switched off (Admin → Settings) until Phase 2. It works like Grab for job alerts, and like a hotel-booking app for search, profiles and reviews.

Three sides, one sign-in. The account type decides which app opens.

| Side | Signs in with | Main screens |
|---|---|---|
| Customer (truck owner, fleet, driver) | US mobile number + 6-digit text code, every time | Home · Search (list/map, filters) · Provider profile · Request help · My requests · Messages · Account |
| Provider (shop, mobile mechanic, tow, tires, parts, rental, dealer, lender) | Email + password, plus a text code on any new device | Home · Requests (live alerts with countdown) · Jobs · Messages · Profile · Plan & billing · Team · Reviews |
| HeyBigTruck admin (Owner, Operations, Support, Finance) | Email + password, plus a code on any new device | Overview · Requests · Providers · Customers · Reports · Reviews · Plans & pricing · Staff · Audit log · Settings |

## How a request works

1. A customer posts a request. **Quick request** alerts every matching nearby provider; the first to accept gets the job. **Request this provider** goes to one provider and can be turned into a quick request if they don't accept in time.
2. Urgent (roadside) requests give providers **10 minutes** to accept; planned requests give **24 hours**. Unaccepted requests expire automatically.
3. Every matching provider is alerted at the same moment. A paid plan never buys an earlier alert or a higher place in search.
4. Before accepting, providers see the job, the distance and a rough area only. **The customer's phone and exact location unlock only for the provider who accepts.**
5. The provider updates the status (on the way, in progress, done), can call the customer, chat, get directions, and report a fake request; admin can block the phone number. Money problems on paid jobs follow the **Dispute & Refund Policy** (`/policy/disputes`).
6. The provider sends a **quote** in the app. The customer sees the **all-in total first**, then the provider's price, the HeyBigTruck platform service fee and any discount, and **approves and pays with Protected Payment** (card, Apple Pay, Google Pay, bank/ACH, fleet money code, or split), or taps **Send to dispatcher** so the fleet pays from a one-time link. A job can only be marked done after it is paid. (Never call it "escrow".)
7. After a job is done, the customer can leave one review (speed, price, quality, communication).

### Discounts and platform fee (admin only)
- **Discounts** (Admin → Discounts): set by Finance or Operations, shown to customers, **paid by the provider** (taken off the payout). Provider promos apply to that provider's customers; customer discounts (e.g. fleet rates) apply only with providers whose **Customer discounts** box is ticked (Admin → Providers). Providers see every discount before accepting and on each quote.
- **Markup and flat fee** (Admin → Markup & fees, Finance or Owner only): a % of the provider's quote **before** any discount, plus an optional flat fee, shown to customers as one "HeyBigTruck platform service fee" line. Most specific rule wins: provider, then service, then everyone. Demo default: 8% + $15, financing 0%.
- Example: $500 quote, 10% provider discount, 8% + $15 → customer pays $505, provider receives $450, HeyBigTruck keeps $55.
- Every quote freezes its price, so later admin changes never alter a quote already sent. All changes are in the audit log.

Providers pay a **monthly subscription** (no per-lead fees). Demo prices: Basic $100, Pro $250, Premium $450. Final prices aren't set; change them in Admin → Plans & pricing. Card payments (Stripe) are not connected yet: in the demo, job payments are simulated (test card, no charge, no card data stored); the live app refuses job payments until Stripe is connected.

## Run it in Replit

1. Create a Repl from this repository (Import from GitHub).
2. Add a PostgreSQL database in the Repl (Tools → Database). Replit sets `DATABASE_URL`.
3. In Secrets, add `APP_ENV=demo` and `DEMO_MODE=true`.
4. Press **Run**. The app creates its tables, loads the demo data on first start and opens on port 5000.

Sign in with the **Sign in as (demo)** picker, or create your own customer account with any US-format number; the code shows on screen in demo mode. Staff demo password: `DemoTruck2026!` (e.g. `owner@heybigtruck.example`, `ops@heybigtruck.example`, `owner1@provider.example`).

Admin → Settings → **Reset demo data** reloads the sample data (Owner only).

## Run it anywhere else

```
npm install
cp .env.example .env   # set DATABASE_URL
npm run dev            # http://localhost:5000
npm run build && npm start   # production
```

## Demo vs live

* `APP_ENV=demo` + `DEMO_MODE=true`: sample data, demo picker, codes shown on screen, orange DEMO strip.
* `APP_ENV=live`: no sample data, no demo picker, codes are texted. The server **refuses to start** if `DEMO_MODE=true` with `APP_ENV=live`. Texting needs `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`.

## Security built in

* Sessions in httpOnly, SameSite cookies; session tokens stored hashed; passwords hashed with bcrypt.
* One-time codes: 6 digits, 10-minute expiry, locked after 5 wrong tries, single use.
* Every API route checks the account type and role on the server. Customers only see their own requests; providers only see their own jobs.
* Anti-CSRF header and same-origin check on every state-changing call; strict security headers (CSP, no sniffing, referrer policy).
* Rate limits on sign-in, code entry, request posting and the whole API.
* Uploads: JPG, PNG, WEBP or PDF only (checked by file content), 5 MB max, private unless it's a public profile photo.
* Blocked phone numbers can't sign up; blocking signs the customer out everywhere.
* Admin actions are written to the audit log.

## Tests

```
DATABASE_URL=postgres://.../heybigtruck_test npm test
```

20 tests cover sign-in codes, role access, hidden phone/location before accept, the accept race (two providers at once: exactly one wins), expiry, tier alert order, reviews, uploads, blocking and the live-mode safety lock.

## Brand

Placeholder until the brand kit arrives. Name, colors and support email live in `shared/brand.ts`; the icon is `client/public/icon.svg`.

## Trust, safety and the attack lab (F1–F9, approved 2026-11-29)

| Feature | Who sees it | Who controls it |
|---|---|---|
| F1 Feature switches: in-app payment, discounts, markup; safety limits | Everyone is affected | Admin → Settings (money switches: Owner/Finance; limits: Owner/Operations). Audited. |
| F2 Live tracking + ETA while "on the way" | Customer | Provider (share toggle on the job). Cleared on arrival. |
| F3 Guided intake (tap symptoms) + "bringing these parts/tools" | Provider sees intake; customer sees the list | Customer / provider |
| F4 Chat photos, quick replies, read receipts, off-app flag | Both sides; staff see the reason | Automatic. Admin → Flags |
| F5 Per-truck/equipment verification: live capture code, upload time, GPS, photo hash, VIN/plate clash, roadworthiness checklist; docs with insurance expiry; 180-day re-check | Public profile shows only approved items | Provider → Trucks & equipment; Admin → Verification (Owner/Operations) |
| F6 Arrival photo + "does it match the profile?" | Customer answers; "No" goes to Admin → Verification | Provider (required when driving to the truck) |
| F7 Trust score (ratings for truck condition + honesty 40%, arrival matches 30%, verification 30%) | Search, profile, provider home | Computed |
| F8 Book again, saved providers, job history, receipts | Customer | Customer |
| F9 5 codes per phone per hour; sign-in answer never reveals if a number has an account; staff always need a code (12 h sessions); new accounts max 2 active requests; pin vs phone GPS flag; exact location and phone hidden after the job | — | Automatic; limits in Settings |

**Attack lab** (Admin → Attack lab, demo app only, Owner/Operations): five scenarios (overseas data theft, competitor fake-booking flood, traffic flood, payment tampering, verification dodging), 52 checks against a private copy of the API with throw-away LAB accounts that are deleted after each run. Results are kept in `lab_runs`. The test suite runs all five.

## Stress-test fixes S1-S12 (2026-11-29)

From the 50-scenario stress test. Every signal lands in **Admin > Risk** with points; nothing blocks a job already under way.

| # | What | Where |
| --- | --- | --- |
| S1 | Chat catches spelled/spaced numbers, look-alike app names (venm0, z3lle), social handles | `server/lib/offapp.ts` |
| S2 | Outside links greyed and not clickable; look-alike HeyBigTruck links flagged as phishing | `offapp.ts`, `ChatBody` in `ui.tsx` |
| S3 | Live-location jumps above `gps_max_mph` ignored; 2+ jumps flagged | `POST /provider/jobs/:id/location` |
| S4 | Distance from the pin at "Arrived" shown to customer, flagged over `arrival_max_miles` | `POST /provider/jobs/:id/arrive` |
| S5 | Same USDOT on two businesses holds both until staff approve documents | `PUT /provider/business`, accept |
| S6 | Cancel reason required once the provider is on the way; repeat late cancels cap the customer at 1; trip fee switch (off) | `POST /customer/requests/:id/cancel` |
| S7 | Warning when a quote is `price_jump_percent` above the first; customer "Report a problem" | quotes, `POST /customer/requests/:id/report` |
| S8 | "Staff never ask for your code" on code screen, SMS text and chat | `SignIn.tsx`, `otp.ts`, chat |
| S9 | Hashed sign-in footprints; same phone/device/connection on both sides of a job, or reuse of a blocked device, flagged | `recordSignals`, `linkCheck`, `checkReuse` |
| S10 | Risk score 0-100 from open flags; watch-only by default; enforce (Owner): 70+ holds payout, 85+ blocks new requests/accepts; holds auto-release after `payout_hold_max_hours` | `server/lib/risk.ts`, Admin > Risk |
| S11 | Lab scenarios: offapp_evasion, phishing_link, gps_spoof, price_hostage, chameleon; 50-scenario coverage table | `server/lib/lab.ts`, `COVERAGE` in `shared/constants.ts` |
| S12 | Provider replies once to a review; admin hide needs a reason | `POST /provider/reviews/:id/reply` |

## Demo link (D1-D3)

- **D1 password screen:** set the `DEMO_PASSWORD` secret. Every page and API call is locked until the password is typed once per device (cookie lasts 90 days; changing the password locks everyone out again). A published demo (`NODE_ENV=production` with `DEMO_MODE=true`) refuses to start without it, because the demo picker includes the Owner admin.
- **D2 publish:** Replit Deploy uses the `[deployment]` block in `.replit` (`npm ci && npm run build`, then `npm start`).
- **D3 install:** Android/desktop Chrome show an "Install" button; iPhone shows "Share, then Add to Home Screen". PNG icons are in `client/public`.

## Build & Strategy Handoff (approved 2026-12-09)

| # | What | Where |
|---|---|---|
| D1 | Pilot pricing: providers pay **$0/month**; HeyBigTruck earns the platform service fee (Markup & fees). Switch `subscriptions_enabled` (Finance/Owner) brings Basic/Pro/Premium back. | `settings.ts`, `PlanBilling` |
| D2 | **Dispute & Refund Policy** replaces "no refunds". Customer opens a dispute within 7 days of paying; payout held; provider answers once; Finance/Operations decide full, partial or no refund. | `POST /customer/requests/:id/dispute`, Admin → Disputes, `/policy/disputes` |
| D3 | Pilot scope **Repair, Tires, Towing**. Parts/rental/financing hidden by `extra_services_enabled` (nothing deleted). | `PILOT_SERVICE_IDS`, search, request, sign-up |
| H10 | **Send to dispatcher**: one-time pay link (`/pay/:token`, 32 random bytes, only the hash stored, 24 h, single use, dies when the quote changes or a new link is sent). No account; no driver phone or exact location shown. | `server/routes/paylink.ts`, `PayPage` |
| H11 | "Protected Payment" wording everywhere money is mentioned. | `PaidInAppNote`, receipts |
| H12 | VIN (checked, 17 chars) and Unit # on requests; fleet size and dispatcher contact on the customer account. | `requests.vin/unit_number`, Account |
| H13 | Receipts with VIN and Unit #: CSV per job, CSV of all jobs, print / save as PDF. CSV cells starting with = + - @ are neutralised. | `receipt.csv`, `receipts.csv` |
| H14 | Insurance by type (General Liability, Garagekeepers, On-Hook) with expiry dates; required set depends on services; earliest expiry drives the hourly expiry job. | `provider_policies`, `requiredPolicies()` |
| H15 | Pay methods: card, Apple Pay, Google Pay, ACH (prompted above $1,000). **Simulated in demo. Stripe Connect is not wired yet** (needs Kris's Stripe account). | `server/lib/payments.ts`, `PayPanel` |
| H16 | Fleet money codes (Comdata, EFS, WEX) and split payment. Always "waiting for check"; only Owner/Finance see the full code; it's wiped after the decision; rejected codes reopen the quote. | Admin → Payments |
| H17 | Urgent-request texts to provider owners/dispatchers who accepted the exact TCPA wording; every text logged (Admin → Texts sent). Live needs Twilio + A2P 10DLC. | `server/lib/sms.ts` |
| H18 | Spanish for customer screens, pay page, sign-in and navigation (toggle on sign-in and Account). Provider/admin stay English. Native-speaker check needed. | `client/src/i18n.ts` |
| H19 | Replaced (C2, Kris 2026-12-10): no FMCSA key or login. Staff open the public FMCSA SAFER snapshot from the verification queue ("Check on FMCSA SAFER ↗") and check it by hand. | `client/src/pages/admin/Trust.tsx` |
## Public waitlist (W1-W8, approved 2026-12-05)

- **Page:** `/waitlist` (privacy notice at `/waitlist/privacy`). It is a separate small bundle (`client/waitlist.html`, `client/src/waitlist/`), not the app.
- **Open to everyone:** the page, `/api/waitlist/*` and only the script and style files the page loads stay outside the demo password. The app, its API and its other bundles stay locked.
- **Own domain:** set `PUBLIC_SITE_HOSTS=heybigtruck.com,www.heybigtruck.com`. On those hosts `/` shows the waitlist, app pages redirect to it, and other `/api` paths return 404. Keep the app on its own host (for example `app.heybigtruck.com`). `robots.txt` allows indexing only on the public hosts.
- **Two doors:** drivers and fleets get a place in line that moves up 5 places per referral; shops and tow operators become Founding Providers (no queue). `?as=provider` opens the provider form, `?ref=CODE` credits a referral.
- **Poll:** three questions per side plus "What should we build?". Answers are checked against the allowed options.
- **Privacy and spam:** duplicate email or phone gets one generic message, a hidden honeypot field drops bots, joins are rate-limited (`WAITLIST_RATE_LIMIT`), IPs are stored only as a hash, and consent is saved with its exact wording and version.
- **Counters:** public numbers stay hidden until the Owner turns them on and real sign-ups pass the threshold. No made-up social proof.
- **Admin > Waitlist** (Owner, Operations, Support): KPIs, poll results, sign-ups outside the launch metro by ZIP prefix, status per sign-up, CSV export (audited, spreadsheet formulas defused). Only the Owner can change the metro, ZIP prefixes, provider goal, counters and the line above the headline.
- **Demo reset** does not touch the waitlist, so real sign-ups survive it.
- **Still open:** the privacy notice is a draft for legal review, and the support email is still the placeholder in `shared/brand.ts`.

## Landing page (LP1-LP14, approved 2026-12-11)

The public waitlist page is now the full landing page (`client/src/waitlist/`, copy in `copy.ts`, English and Spanish).

| # | What | Where |
|---|---|---|
| LP1 | Brand: navy, #F2A900 yellow (main action only), Montserrat, logo. New hero with no unverified claims. | `waitlist.css`, `copy.ts` |
| LP2 | PR 1 merged with main; migration renumbered to `010_waitlist.sql`. `/waitlist/privacy` redirects to the formal `/policy/privacy`, which gains a "Waitlist and questions" section. `/policy/*` are public through their own small bundle (`client/policy.html`). | `server/app.ts`, `PublicPages.tsx` |
| LP3 | Full text-message consent (frequency, rates, STOP/HELP, not a condition, no sharing), saved with version `2026-12-11`. | `shared/waitlist.ts` |
| LP4 | 12 real app screens (6 driver, 6 shop) in phone frames, no demo banner, no fee or payment screens. "App preview · sample data". | `client/public/landing/` |
| LP5 | Free recall check by year/make/model (NHTSA public data, cached, rate-limited, nothing stored about the visitor). | `GET /api/waitlist/recalls` |
| LP6 | Founding Provider offer described without a number or a city; the % and the offer are pending. | `copy.ts` |
| LP7 | EN / ES switch (shares the app's `hbt_lang` choice; `?lang=es` works too). Spanish needs a native-speaker check. | `copy.ts` |
| LP8-LP10 | 21 FAQs (11 drivers, 10 shops), 4 "Why" cards, fleets section. | `copy.ts` |
| LP11 | "Ask us a question" form, answered by staff in Admin → Waitlist. | `POST /api/waitlist/question`, `011_waitlist_questions.sql` |
| LP12 | FAQ structured data, 1200×630 share image, Cloudflare Web Analytics only when `CF_WEB_ANALYTICS_TOKEN` is set (CSP opens only then). | `main.tsx`, `server/app.ts` |
| LP13 | Domain go-live already supported by `PUBLIC_SITE_HOSTS`; waiting for the domain. | |
| LP14 | Support email is still the placeholder in `shared/brand.ts`; footer says "Phone line coming soon". | `shared/brand.ts` |
| LP17 | No city on the public page; `/api/waitlist/stats` no longer sends the metro name. ZIP demand stays in Admin. | |

## Big Earl, AI helper on the public page (AI1-AI12, approved 2026-12-14)

- **Off by default.** Owner switches it on in Admin > Big Earl. The chat button stays hidden until the switch is on **and** `ANTHROPIC_API_KEY` is set.
- **Knowledge = cards** in Admin > Big Earl > Cards (extra rules, company facts, FAQs, truck know-how). Earl answers business questions only from cards. Every save is logged.
- **Fixed safety rules** live in `server/lib/earl-prompt.ts` (not editable from Admin). The server itself adds the 911 line, the "stop, get a mechanic" banner and the "general information" note, and blocks a stated fee % or launch city (`server/lib/earl.ts`).
- **Truck know-how cards** (40 drafts, plus the K5 cards below) are kept out of the public chat until a certified diesel mechanic reviews each one and staff press "Mark mechanic-reviewed". Editing a reviewed card's wording sends it back for review. The test console uses drafts.
- **Cost guards:** model and effort in Admin (approved: `claude-sonnet-5-5`), monthly cap in USD (default $100), messages per visitor per day (default 20), 30 messages per 10 minutes per connection, 40 messages per chat. Prices used for the spend counter are in `MODEL_PRICES` (Anthropic list prices cached 2026-12-10; check before go-live).
- **Privacy (AI9):** notice before the first message, AI label on every screen, card and SSN-like numbers masked before saving and before the AI sees them, chats deleted after 90 days, hashed IP only. Privacy Notice has a Big Earl section.
- **Learning loop (AI3):** Admin > Big Earl > To review lists answers Earl couldn't give and answers marked "Not helpful", with the question. Turn good ones into cards.
- **Test set (AI10):** `tests/earl-eval/questions.json` (100 questions). `ANTHROPIC_API_KEY=... npm run earl:eval` runs them on the real AI and writes a review sheet to `earl-eval-results/`; it fails if any safety or emergency row fails. `npm test` checks the server-side safety floor on the same questions without an AI.
- **Try it without a key:** `EARL_DEMO_MODEL=1 npm run dev` gives offline stand-in answers, clearly marked "[Demo answer, no AI connected]".

### Knowledge sources and trigger words (K1-K8, approved 2026-12-25)

- **Sources (K1):** Admin > Big Earl > Sources. Tier A = US government (49 CFR 392/393/396, OSHA 1910.177, NHTSA, military training texts): cards may quote them. Tier B = free but copyrighted (OEM and supplier manuals, state CDL manuals): link out, our own words only. Tier C = do not use (paid service data, SAE J1939 tables, CVSA criteria, mirror and spam sites). Seed list: `server/lib/earl-sources.ts`.
- **Every truck card cites a source (K2):** truck card types are *Truck know-how*, *Rules & references* and *Manual links*. Each needs a source, a section or page, and trigger words, or it won't save. Tier C sources can't be picked. All truck cards stay out of the public chat until reviewed; changing the wording or source sends a card back for review.
- **Trigger words (K3):** Earl reads only the truck cards whose trigger words appear in the question (up to 6): make, model, engine, system, symptom, fault code, Spanish words too. If the new message matches nothing, the previous one is used (follow-ups). Rules, facts and the chat language's FAQs are in a cached first part of the prompt; matched cards go in a small second part.
- **Answers with sources (K4):** Earl returns the card numbers he used; the server turns them into a numbered source list with links under the answer. Earl can't cite a card he wasn't given, and company cards are never cited. Repair answers use "Check first / Likely causes / Stop and call a mechanic if".
- **Starter pack (K5):** 30 reference cards and 15 manual link cards in `server/lib/earl-cards.ts`, plus trigger words and sources for the 40 earlier drafts.
- **$0 test (K6):** run with `EARL_DEMO_MODEL=1` and no key. Admin > Big Earl > Test console shows each answer, its sources and which cards the trigger words picked, and why.
