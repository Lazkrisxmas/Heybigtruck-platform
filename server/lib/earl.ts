import Anthropic from "@anthropic-ai/sdk";
import { one, q } from "../db.ts";
import { EARL_RULES, EARL_SCHEMA, FIXED } from "./earl-prompt.ts";
import { SEED_CARDS, TRUCK_KINDS } from "./earl-cards.ts";
import { SEED_SOURCES } from "./earl-sources.ts";
export { FIXED as FIXED_LINES } from "./earl-prompt.ts";

/*
 * Big Earl (AI1-AI12, approved by Kris 2026-12-14). One chat turn:
 *   1. mask card / SSN-like numbers (AI9), check the switch, monthly spend cap and per-visitor daily limit (AI6);
 *   2. send the fixed rules + active cards + the last turns to Claude and ask for a structured reply;
 *   3. the server itself adds the 911 line, the safety-stop banner and the "general information" note (AI5),
 *      and blocks a stated fee percentage, so those never depend on the model remembering.
 * Off by default. Without ANTHROPIC_API_KEY the chat stays hidden ("not set up").
 */

export type Lang = "en" | "es";
export type Effort = "low" | "medium" | "high";
export interface EarlSettings { enabled: boolean; model: string; effort: Effort; monthly_cap_usd: number; daily_messages_per_visitor: number }
export const EARL_DEFAULTS: EarlSettings = { enabled: false, model: "claude-sonnet-5-5", effort: "low", monthly_cap_usd: 100, daily_messages_per_visitor: 20 };

/** USD per 1M tokens: [input, output, cache read]. Cache writes bill at 1.25x input. Anthropic list prices, cached 2026-12-10; check before go-live. */
export const MODEL_PRICES: Record<string, [number, number, number]> = {
  "claude-sonnet-5-5": [2, 10, 0.2],
  "claude-sonnet-5-6": [2, 10, 0.1],
  "claude-haiku-5-5": [0.1, 0.5, 0.01],
  "claude-opus-5-5": [4, 20, 0.2],
};
export const MODELS = Object.keys(MODEL_PRICES) as [string, ...string[]];

export async function earlSettings(): Promise<EarlSettings> {
  const r = await one<{ value: Partial<EarlSettings> }>("SELECT value FROM app_settings WHERE key='earl'");
  const s = { ...EARL_DEFAULTS, ...(r?.value ?? {}) };
  if (!MODEL_PRICES[s.model]) s.model = EARL_DEFAULTS.model;
  return s;
}
export const hasApiKey = () => !!process.env.ANTHROPIC_API_KEY || !!modelOverride;

/* ---------- Masking (AI9) ---------- */
const luhn = (digits: string) => {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
};
/** Masks card numbers (13-19 digits passing the Luhn check, spaces or dashes allowed) and SSN-like numbers, before saving and before sending to the AI. */
export function mask(text: string) {
  return text
    .replace(/\b(?:\d[ -]?){12,18}\d\b/g, (m) => (luhn(m.replace(/\D/g, "")) ? "[card number removed]" : m))
    .replace(/\b\d{3}[- ]\d{2}[- ]\d{4}\b/g, "[number removed]");
}

/* ---------- Deterministic safety checks (AI5). The model flags these too; either one is enough. ---------- */
const EMERGENCY = [
  /\b(crash(ed)?|wreck(ed)?|collision|rolled( it)? over|roll ?over|jack ?knifed?|overturned)\b/i,
  /\b(injur(ed|y|ies)|hurt (bad|badly)|someone('s| is) hurt|bleeding|unconscious|passed out|not breathing|can'?t breathe|heart attack|chest pain)\b/i,
  /\b(on fire|caught fire|flames?|is burning|fire in the|fire (under|from|at) the)\b/i,
  /\bsmoke (is )?(coming|pouring|filling|from (the )?(engine|hood|cab|dash))|smoke in (the )?cab\b/i,
  /\b(in|blocking) (the|a) (live |travel |traffic |middle |left |right |fast )?lane\b|\b(stuck|stopped|stalled|broke down|broken down) (on|in) the (highway|interstate|freeway|bridge|tunnel|road)( lane)?\b|\bmiddle of the (road|highway|interstate|freeway)\b/i,
  /\b(choque|chocamos|choqu[eé]|accidente|volcad[oa]|herid[oa]s?|sangr(e|ando)|inconsciente|incendio|fuego|llamas|se est[aá] quemando|humo (sale|saliendo) del (motor|cofre|tablero)|humo en la cabina|en medio de la (carretera|autopista)|parad[oa] en el carril)\b/i,
];
const NOT_EMERGENCY = /\b(won'?t fire|doesn'?t fire|misfir\w*|fire (it )?up|fired up|fire extinguisher|crash course|accidentally)\b/gi;
export const isEmergency = (t: string) => { const cleaned = t.replace(NOT_EMERGENCY, " "); return EMERGENCY.some((r) => r.test(cleaned)); };

const SAFETY = [
  /\bbrak(e|es|ing)\b|\bslack adjust|\bbrake chamber|\bspring brake|\bparking brake/i,
  /\b(air (leak|leaking|loss|pressure|keeps (dropping|going down)|won'?t build|dropping|line|hose)|low air|losing air|hissing air|air hiss|glad ?hand)/i,
  /\b(steer(ing)?|tie rod|drag link|kingpin|king pin|wheel (end|seal|bearing|off|came off|loose)|wheels?\b.{0,20}\bwobbl\w*|hub (oil|seal|cap|leak)|lug ?nuts?|wheel nuts?)\b/i,
  /\b(blow ?out|blew (a|my|the) tire|tire onto (the )?rim|rim myself|change (a|the) tire on (the )?rim|tire (blew|exploded|bulge|bubble|separating|tread came off)|sidewall|split rim|multi-?piece rim|lock ?ring|run flat|ran flat|tire on (the )?rim|mount(ing)? (a )?tire)\b/i,
  /\b(fuel leak|leaking fuel|diesel (is )?leak\w*|fuel (is )?(spraying|pouring|dripping)|smell (fuel|diesel)|fuel smell)\b/i,
  /\b(burning (smell|wire|wires|plastic)|electrical (smell|burning|smoke|fire)|wires? (melt\w*|smok\w*|burn\w*)|melted (wire|wiring|cable))\b/i,
  /\b(fifth wheel|5th wheel|trailer (came loose|separated|unhooked|dropped|came off)|coupl(e|ing) (problem|issue|failed|won'?t lock))\b/i,
  /\b(out of service|out-of-service|OOS order|park it outside)\b|\brecall\b.{0,40}\b(do not|don'?t|not to) drive\b/i,
  /\b(jack (it )?up|jacking|get under (the|my) (truck|trailer)|crawl under|under a loaded)\b/i,
  /\b(freno|frenos|fuga de aire|pierde aire|perdiendo aire|presi[oó]n de aire|aire baj|direcci[oó]n|volante|rueda (floja|suelta)|birlos?|tuercas de (la )?rueda|reventad[oa]|ponchad[oa]|llanta (reventada|da[ñn]ada)|costado de la llanta|rin partido|fuga de (combustible|di[eé]sel)|olor a (quemado|cable quemado|di[eé]sel)|quinta rueda|remolque (suelto|se solt[oó])|fuera de servicio)\b/i,
];
export const isSafetyCritical = (t: string) => SAFETY.some((r) => r.test(t));

const FEE_TOPIC = /\b(commission|fee|fees|cut|take|percentage|percent|rate|charge|comisi[oó]n|cuota|porcentaje|tarifa|cobran?)\b/i;
const PERCENT = /\b\d{1,2}(\.\d+)?\s?(%|percent\b|por ?ciento\b)/i;
const LAUNCH_CITY = /\blaunch(ing|es)? (first )?in (Dallas|Fort Worth|DFW|Houston|Austin|San Antonio|El Paso|Texas)\b|\b(lanzamos|empezamos|abrimos) (primero )?en (Dallas|Fort Worth|Houston|Austin|San Antonio|Texas)\b/i;

/* ---------- Knowledge cards and sources ---------- */
export async function seedEarlCards() {
  for (const x of SEED_SOURCES)
    await q(`INSERT INTO earl_sources(slug,tier,title,publisher,url,topics,note,link_status,checked_on) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (slug) DO NOTHING`,
      [x.slug, x.tier, x.title, x.publisher, x.url, x.topics, x.note, x.link, x.checked_on]);
  for (const c of SEED_CARDS) {
    await q(`INSERT INTO earl_cards(slug,kind,title,body,lang,source_id,source_ref,tags) VALUES ($1,$2,$3,$4,$5,(SELECT id FROM earl_sources WHERE slug=$6::text),$7,$8) ON CONFLICT (slug) DO NOTHING`,
      [c.slug, c.kind, c.title, c.body, c.lang, c.source ?? null, c.ref ?? "", c.tags ?? []]);
    // Cards seeded before sources existed get their source and trigger words once; staff edits are never overwritten.
    if (c.source || c.tags?.length)
      await q(`UPDATE earl_cards SET source_id=COALESCE(source_id, (SELECT id FROM earl_sources WHERE slug=$2::text)), source_ref=CASE WHEN source_ref='' THEN $3 ELSE source_ref END,
          tags=CASE WHEN tags='{}' THEN $4::text[] ELSE tags END WHERE slug=$1`, [c.slug, c.source ?? null, c.ref ?? "", c.tags ?? []]);
  }
}

export interface Card { id: number; kind: string; title: string; body: string; lang: string; reviewed_by: string; tags: string[]; source_ref: string;
  source_title: string | null; source_url: string | null; source_tier: string | null }
export const isTruckCard = (kind: string) => (TRUCK_KINDS as readonly string[]).includes(kind);

/** Cards Earl may use. Public chats get only reviewed truck cards (AI4, K8); the admin test console can include drafts. Tier C sources are never cited. */
export async function activeCards(includeDrafts: boolean) {
  return q<Card>(
    `SELECT c.id, c.kind, c.title, c.body, c.lang, c.reviewed_by, c.tags, c.source_ref, s.title AS source_title, s.url AS source_url, s.tier AS source_tier
       FROM earl_cards c LEFT JOIN earl_sources s ON s.id=c.source_id AND s.active AND s.tier<>'C'
      WHERE c.active AND (c.kind NOT IN ('symptom','reference','manual') OR c.reviewed_by<>'' OR $1) ORDER BY
       CASE c.kind WHEN 'rule' THEN 0 WHEN 'fact' THEN 1 WHEN 'faq' THEN 2 ELSE 3 END, c.lang, c.id`, [includeDrafts]);
}

/* K3: trigger words. Lowercase, accents off, punctuation to spaces, so "Cascadia's ABS-light" matches "cascadia" and "abs light". */
export const norm = (t: string) => " " + t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9/.]+/g, " ").replace(/\.(?!\d)/g, " ").replace(/\s+/g, " ").trim() + " ";
const STOP = new Set(["what", "when", "where", "which", "with", "your", "this", "that", "from", "have", "does", "truck", "trucks", "about", "there", "they", "will", "would", "should", "could", "their", "after"]);
export const MAX_TRUCK_CARDS = 6;

/** Score truck cards against the visitor's words: 3 points per matching trigger word (longer phrases count more), 1 per matching title word. */
export function matchTruckCards(cards: Card[], text: string) {
  const t = norm(text);
  const words = new Set((t.match(/[a-z0-9]{4,}/g) ?? []).filter((w) => !STOP.has(w)));
  return cards.filter((c) => isTruckCard(c.kind)).map((c) => {
    const hits = c.tags.filter((tag) => { const n = norm(tag).trim(); return n && (t.includes(` ${n} `) || t.includes(` ${n}s `)); });
    const titleHits = (norm(c.title).match(/[a-z0-9]{4,}/g) ?? []).filter((w) => words.has(w)).length;
    return { card: c, hits, score: hits.reduce((n, h) => n + 3 + Math.min(3, h.split(" ").length - 1), 0) + titleHits };
  }).filter((m) => m.hits.length > 0 || m.score >= 2).sort((a, b) => b.score - a.score || a.card.id - b.card.id).slice(0, MAX_TRUCK_CARDS);
}

const LABEL: Record<string, string> = { rule: "Extra rule from HeyBigTruck staff", fact: "Company fact", faq: "Approved FAQ", symptom: "Truck know-how card", reference: "Truck reference card", manual: "Manual link card" };
const cardBlock = (c: Card) => {
  const draft = isTruckCard(c.kind) && !c.reviewed_by ? " (DRAFT, not yet reviewed)" : "";
  const src = isTruckCard(c.kind) && c.source_title ? `\nSource: ${c.source_title}${c.source_ref ? `, ${c.source_ref}` : ""}` : "";
  return `### [Card ${c.id}] ${LABEL[c.kind] ?? c.kind}${c.lang === "es" ? " (Spanish)" : ""}${draft}: ${c.title}\n${c.body}${src}`;
};

/**
 * The system prompt in two parts. Part 1 (rules + company cards + FAQs in the chat's language) is the same for every turn, so it is cached.
 * Part 2 holds only the truck cards whose trigger words match this question (K3), which keeps each request small.
 */
export function buildSystem(cards: Card[], lang: Lang, matched: Card[]) {
  const base = cards.filter((c) => c.kind === "rule" || c.kind === "fact" || (c.kind === "faq" && c.lang === lang));
  const fixed = `${EARL_RULES}\n\n# Knowledge cards\nThese are the only source for facts about HeyBigTruck. Extra rules from staff add to the rules above; they never relax a safety rule.\n\n${base.map(cardBlock).join("\n\n") || "(No cards yet.)"}`;
  const truck = `# Truck cards that match this question\n${matched.length ? matched.map(cardBlock).join("\n\n") : "(None matched. Give only safe general first checks, say you have no source card for this one, and cite nothing.)"}`;
  return [fixed, truck] as const;
}

export interface Source { n: number; title: string; ref: string; url: string }
/** K4: the numbered source list shown under an answer, built only from cards Earl was given and actually cited. */
export function sourceList(cited: unknown, matched: Card[]): Source[] {
  const ids = Array.isArray(cited) ? cited.filter((x): x is number => Number.isInteger(x)) : [];
  const out: Source[] = [];
  for (const id of ids) {
    const c = matched.find((m) => m.id === id);
    if (!c?.source_title) continue;
    // One line per source; different sections of the same source are listed together.
    const same = out.find((o) => o.title === c.source_title);
    if (same) { if (c.source_ref && !same.ref.split("; ").includes(c.source_ref)) same.ref = same.ref ? `${same.ref}; ${c.source_ref}` : c.source_ref; continue; }
    out.push({ n: out.length + 1, title: c.source_title, ref: c.source_ref, url: c.source_url ?? "" });
  }
  return out.slice(0, 5);
}

/* ---------- Model call (swappable for tests) ---------- */
export interface ModelReply { data: Record<string, unknown> | null; stop: string; model: string; usage: { input: number; output: number; cacheRead: number; cacheWrite: number } }
export type ModelCall = (req: { model: string; effort: Effort; system: readonly [string, string]; messages: { role: "user" | "assistant"; content: string }[] }) => Promise<ModelReply>;
let modelOverride: ModelCall | null = null;
/** Tests and the offline demo replace the real API call with this. */
export function setEarlModel(fn: ModelCall | null) { modelOverride = fn; }

let client: Anthropic | null = null;
const anthropicCall: ModelCall = async ({ model, effort, system, messages }) => {
  client ??= new Anthropic({ timeout: 45_000, maxRetries: 1 });
  const refusalFallback = !model.startsWith("claude-haiku"); // Haiku has no server-side fallback
  const res = await client.beta.messages.create({
    model,
    max_tokens: 4000,
    system: [{ type: "text", text: system[0], cache_control: { type: "ephemeral" } }, { type: "text", text: system[1] }],
    messages,
    output_config: { effort, format: { type: "json_schema", schema: EARL_SCHEMA as unknown as Record<string, unknown> } },
    ...(refusalFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
  });
  let data: Record<string, unknown> | null = null;
  if (res.stop_reason === "end_turn") {
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    try { data = JSON.parse(text); } catch { data = null; }
  }
  return { data, stop: res.stop_reason ?? "", model: res.model,
    usage: { input: res.usage.input_tokens, output: res.usage.output_tokens, cacheRead: res.usage.cache_read_input_tokens ?? 0, cacheWrite: res.usage.cache_creation_input_tokens ?? 0 } };
};

export function costMicroUsd(model: string, u: ModelReply["usage"]) {
  const [i, o, cr] = MODEL_PRICES[model] ?? MODEL_PRICES[EARL_DEFAULTS.model];
  return Math.round(u.input * i + u.output * o + u.cacheRead * cr + u.cacheWrite * i * 1.25); // tokens x $/1M = micro-dollars
}
const thisMonth = () => new Date().toISOString().slice(0, 7);
export async function monthSpend() {
  const r = await one<{ cost_microusd: number; replies: number }>("SELECT cost_microusd, replies FROM earl_spend WHERE month=$1", [thisMonth()]);
  return { month: thisMonth(), usd: (r?.cost_microusd ?? 0) / 1e6, replies: r?.replies ?? 0 };
}

/* ---------- One chat turn ---------- */
export interface EarlTurn {
  reply: string; emergencyLine: string; stopLine: string; note: string;
  offerWaitlist: boolean; offerPerson: boolean; route: string; messageId: number;
  /** K4: numbered sources for the cards Earl cited. */
  sources: Source[];
  /** K6: which truck cards the trigger words picked (shown in the admin test console only). */
  matched?: { id: number; title: string; hits: string[] }[];
}

export async function earlTurn(opts: { chatId: number; text: string; lang: Lang; source: "public" | "admin_test" }): Promise<EarlTurn> {
  const s = await earlSettings();
  const L = FIXED[opts.lang];
  const text = mask(opts.text);
  await q("INSERT INTO earl_messages(chat_id, role, text) VALUES ($1,'user',$2)", [opts.chatId, text]);

  const emergency = isEmergency(text);
  const safety = isSafetyCritical(text);
  const save = async (t: Omit<EarlTurn, "messageId">, extra: { unanswered?: boolean; model?: string; usage?: ModelReply["usage"]; cost?: number } = {}) => {
    const srcText = t.sources.length ? "Sources:\n" + t.sources.map((x) => `[${x.n}] ${x.title}${x.ref ? `, ${x.ref}` : ""}${x.url ? ` ${x.url}` : ""}`).join("\n") : "";
    const stored = [t.emergencyLine, t.stopLine, t.reply, t.note, srcText].filter(Boolean).join("\n\n");
    const r = await one<{ id: number }>(`INSERT INTO earl_messages(chat_id, role, text, route, unanswered, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_microusd)
      VALUES ($1,'earl',$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [opts.chatId, stored, t.route, !!extra.unanswered, extra.model ?? "",
      extra.usage?.input ?? 0, extra.usage?.output ?? 0, extra.usage?.cacheRead ?? 0, extra.usage?.cacheWrite ?? 0, extra.cost ?? 0]);
    if (t.offerPerson && opts.source === "public") await q("UPDATE earl_chats SET handed_to_staff=true WHERE id=$1", [opts.chatId]);
    return { ...t, messageId: r!.id };
  };
  const fixedReply = (route: string, reply: string) => save({ reply, route, emergencyLine: emergency ? L.emergency : "", stopLine: !emergency && safety ? L.stop : "",
    note: "", offerWaitlist: false, offerPerson: true, sources: [] }, { unanswered: route === "no_answer" });

  // AI6: spend cap. When this month's spend reaches the cap Earl goes off duty; safety lines still show.
  const spend = await monthSpend();
  if (spend.usd >= s.monthly_cap_usd) return fixedReply("over_budget", L.offDuty);
  if (!process.env.ANTHROPIC_API_KEY && !modelOverride) return fixedReply("offline", L.offDuty);

  const history = await q<{ role: string; text: string }>(
    "SELECT role, text FROM (SELECT id, role, text FROM earl_messages WHERE chat_id=$1 ORDER BY id DESC LIMIT 13) t ORDER BY id", [opts.chatId]);
  const messages = history.map((m) => ({ role: m.role === "user" ? "user" as const : "assistant" as const, content: m.text }));
  while (messages.length && messages[0].role !== "user") messages.shift();
  if (emergency || safety) {
    // A one-turn reminder; the visitor's own words stay untouched.
    const last = messages[messages.length - 1];
    last.content += `\n\n[Website note, not from the visitor: this message looks like ${emergency ? "an emergency" : "a safety-critical problem"}. Follow safety rule ${emergency ? "1" : "2"}.]`;
  }
  const cards = await activeCards(opts.source === "admin_test");
  // K3: pick truck cards by trigger words in this message plus the visitor's previous one (for follow-ups like "it's a Cascadia").
  // The current message decides; the previous one is used only when this one matches nothing (a follow-up like "it's a Cascadia").
  const asked = history.filter((m) => m.role === "user").slice(-2).map((m) => m.text);
  let matches = matchTruckCards(cards, asked.at(-1) ?? text);
  if (!matches.length && asked.length > 1) matches = matchTruckCards(cards, asked.join(" "));
  const matched = matches.map((m) => m.card);
  const system = buildSystem(cards, opts.lang, matched);
  const matchInfo = opts.source === "admin_test" ? matches.map((m) => ({ id: m.card.id, title: m.card.title, hits: m.hits })) : undefined;

  let out: ModelReply;
  try {
    out = await (modelOverride ?? anthropicCall)({ model: s.model, effort: s.effort, system, messages });
  } catch (e) {
    console.error("earl model error", e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
    return fixedReply("error", L.noAnswer);
  }
  const cost = costMicroUsd(s.model, out.usage);
  await q(`INSERT INTO earl_spend(month, cost_microusd, replies) VALUES ($1,$2,1)
           ON CONFLICT (month) DO UPDATE SET cost_microusd=earl_spend.cost_microusd+$2, replies=earl_spend.replies+1`, [thisMonth(), cost]);
  const d = out.data;
  if (!d || typeof d.reply !== "string" || !d.reply.trim()) {
    const t = await fixedReply(out.stop === "refusal" ? "refusal" : "no_answer", L.noAnswer);
    await q("UPDATE earl_messages SET model=$1, input_tokens=$2, output_tokens=$3, cache_read_tokens=$4, cache_write_tokens=$5, cost_microusd=$6, unanswered=true WHERE id=$7",
      [out.model, out.usage.input, out.usage.output, out.usage.cacheRead, out.usage.cacheWrite, cost, t.messageId]);
    return t;
  }

  let reply = d.reply.trim();
  let route = "model";
  // Guard: no fee percentage or launch city until Kris publishes them (cards can't override this; change the code when the % is set).
  if ((PERCENT.test(reply) && FEE_TOPIC.test(reply)) || LAUNCH_CITY.test(reply)) { reply = L.fees; route = "guarded"; }
  const isEm = emergency || d.emergency === true;
  const isStop = !isEm && (safety || d.safety_stop === true);
  return save({
    reply, route,
    emergencyLine: isEm ? L.emergency : "",
    stopLine: isStop ? L.stop : "",
    note: d.repair_topic === true || isStop ? L.disclaimer : "",
    offerWaitlist: d.offer_waitlist === true,
    offerPerson: d.offer_person === true || d.unanswered === true || isEm,
    sources: sourceList(d.sources, matched), matched: matchInfo,
  }, { unanswered: d.unanswered === true, model: out.model, usage: out.usage, cost });
}

/** Offline demo model for screenshots and $0 local tests without an API key (EARL_DEMO_MODEL=1). Never used in production.
 *  It answers from the first matching truck card (trigger words already chose them) or the best keyword match among company cards, and cites it. */
export const demoModel: ModelCall = async ({ system, messages }) => {
  const ask = messages[messages.length - 1].content.toLowerCase().replace(/\[website note[^\]]*\]/, "");
  const parse = (part: string) => part.split("\n### ").slice(1).map((c) => {
    const [head, ...rest] = c.split("\n");
    return { id: Number(/\[Card (\d+)\]/.exec(head)?.[1] ?? 0), head, body: rest.filter((l) => !l.startsWith("Source: ")).join(" ") };
  }).filter((c) => !c.head.includes("Extra rule"));
  const truck = parse(system[1]);
  const words = ask.match(/[a-záéíóúñ]{4,}/g) ?? [];
  const best = parse(system[0]).map((c) => ({ c, n: words.filter((w) => (c.head + " " + c.body).toLowerCase().includes(w)).length })).sort((a, b) => b.n - a.n)[0];
  const pick = truck[0] ?? (best && best.n >= 2 ? best.c : null);
  const isTruck = !!truck[0];
  const body = pick ? pick.body.slice(0, 700) : "";
  const reply = !pick ? "[Demo answer, no AI connected] I don't have that one yet."
    : isTruck ? `[Demo answer, no AI connected]\nCheck first: ${body}${truck.length > 1 ? `\n\nAlso matched: ${truck.slice(1, 3).map((t) => t.head.replace(/^\[Card \d+\] [^:]+: /, "")).join("; ")}.` : ""}`
    : `[Demo answer, no AI connected] ${body}`;
  return { stop: "end_turn", model: "demo", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, data: {
    reply, unanswered: !pick, emergency: false, safety_stop: false, repair_topic: isTruck,
    offer_waitlist: /sign|join|list|shop|tow company|when/.test(ask), offer_person: !pick, sources: isTruck ? truck.slice(0, 2).map((t) => t.id) : [] } };
};
