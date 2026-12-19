/**
 * Waitlist (W1-W8, approved 2026-12-05): roles, services and the sign-up poll.
 * Shared by the public page, the server's validation and Admin > Waitlist, so a wording change happens in one place.
 */
export const CLIENT_ROLES = [
  { id: "owner_operator", label: "Owner-operator" },
  { id: "fleet", label: "Fleet owner or manager" },
  { id: "company_driver", label: "Company driver" },
  { id: "dispatcher", label: "Dispatcher" },
] as const;

export const PROVIDER_ROLES = [
  { id: "repair_shop", label: "Repair shop" },
  { id: "mobile_mechanic", label: "Mobile mechanic" },
  { id: "tow", label: "Towing / wrecker" },
  { id: "tire", label: "Tire service" },
  { id: "parts", label: "Parts supplier" },
  { id: "other_provider", label: "Other truck service" },
] as const;

export const WAITLIST_SERVICES = [
  { id: "repair", label: "Repair" },
  { id: "roadside", label: "Roadside / mobile repair" },
  { id: "towing", label: "Towing" },
  { id: "tires", label: "Tires" },
  { id: "parts", label: "Parts" },
] as const;

export type Side = "client" | "provider";
export interface PollQuestion { id: string; q: string; kind: "one" | "many" | "text"; options?: { id: string; label: string }[]; optional?: boolean }

const o = (pairs: [string, string][]) => pairs.map(([id, label]) => ({ id, label }));

/** Three quick taps per side, then two optional questions. Each answer feeds a launch decision (see the research doc). */
export const POLL: Record<Side, PollQuestion[]> = {
  client: [
    { id: "pain", q: "What cost you the most time or money in the last 12 months?", kind: "one",
      options: o([["roadside", "Roadside breakdown"], ["trusted_shop", "Finding a shop I trust"], ["tires", "Tire blowout"], ["tow_price", "Towing price"], ["parts_wait", "Waiting for parts"], ["other", "Something else"]]) },
    { id: "find_help", q: "How do you find help today?", kind: "many",
      options: o([["google", "Google"], ["dispatch", "Fleet or dispatch"], ["app", "A truck service app"], ["facebook", "Facebook groups"], ["known_shop", "A shop I already know"]]) },
    { id: "pay", q: "How would you want to pay?", kind: "one",
      options: o([["card", "Card"], ["fleet_card", "Fleet card or money code"], ["company", "My company pays"], ["cash", "Cash"]]) },
  ],
  provider: [
    { id: "lead_source", q: "Where do most of your jobs come from today?", kind: "one",
      options: o([["repeat", "Repeat customers"], ["google", "Google"], ["directories", "Directories or apps"], ["fleets", "Fleets or brokers"], ["facebook", "Facebook"]]) },
    // LP15: no monthly plans. What providers pay for a job today helps Kris set the commission %.
    { id: "lead_cost", q: "What does it cost you to get one new job today?", kind: "one",
      options: o([["nothing", "Nothing, word of mouth"], ["under_25", "Under $25"], ["25_75", "$25 to $75"], ["over_75", "More than $75"], ["not_sure", "Not sure"]]) },
    { id: "radius", q: "How far will you drive for a roadside job?", kind: "one",
      options: o([["10", "10 miles"], ["25", "25 miles"], ["50", "50 miles"], ["100", "100+ miles"]]) },
  ],
};
export const POLL_OPTIONAL: PollQuestion[] = [
  { id: "wish", q: "What should we build that nobody does well today?", kind: "text", optional: true },
];

/** Drivers move up this many places for each friend who joins with their link. */
export const REFERRAL_JUMP = 5;

/** The consent wording shown next to each box. Stored with every sign-up. Changing it bumps the version. */
export const CONSENT_VERSION = "2026-12-11";
/** LP3 (approved 2026-12-11): full text-message consent. Optional, unticked, separate from joining. Carrier (A2P 10DLC) and TCPA wording. */
export const CONSENT_SMS = "I agree to receive text messages from HeyBigTruck about the waitlist, launch updates and service availability. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help. Consent is not a condition of joining. We will not share mobile information with third parties for promotional or marketing purposes.";
export const CONSENT_EMAIL = "I agree to receive emails from HeyBigTruck about the waitlist and launch. Unsubscribe any time.";
