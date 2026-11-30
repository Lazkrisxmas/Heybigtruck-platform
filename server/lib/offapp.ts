/**
 * F4 + S1/S2: spots chat messages that try to move the job or the payment off HeyBigTruck, and outside links.
 * The message is still delivered (blocking real conversations would push people off the app faster),
 * but both sides see the "not protected" notice and HeyBigTruck staff see the flag.
 *
 * S1 adds disguised versions: spelled or spaced phone numbers ("two one four five five five..."), look-alike spellings
 * ("venm0", "z3lle"), and social handles ("IG @joetowing", "find me on fb"). Normal talk with small numbers
 * ("5 minutes away", "exit 45") is not flagged: a phone number needs 7 or more digits in a row.
 * S2: any link outside heybigtruck.com is flagged; a look-alike of our name ("heybigtruck-support.com") is phishing.
 */
const RULES: [string, RegExp][] = [
  ["email address", /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i],
  ["outside payment app", /\b(venmo|zelle|cash ?app|cashapp|paypal|apple ?pay|google ?pay|wire (me|it)|money ?order|western union|crypto|bitcoin|usdt)\b/i],
  ["cash deal", /\b(pay (me |you )?(in )?cash|cash (only|price|deal)|cash is cheaper|cheaper in cash)\b/i],
  ["leave the app", /\b(off (the )?app|outside (the|this) app|skip (the )?app|without the app|direct(ly)? with me|cancel (it|the job|the request) (on|in) the app|call me direct|text me (at|on))\b/i],
  ["other messenger", /\b(whats ?app|telegram|signal app|facebook messenger|messenger|wechat|viber|kik)\b/i],
  ["social handle", /\b(ig|insta(gram)?|fb|facebook|tiktok|snap(chat)?|twitter|x\.com)\b.{0,25}(@?[a-z0-9_.]{3,}|search|find|dm|look me up|add me)|\b(find|search|look|add|dm) (me|us) on (ig|insta(gram)?|fb|facebook|tiktok|snap(chat)?)\b/i],
  ["social handle", /(^|\s)@[a-z0-9_.]{3,}\b/i],
];

const WORD_DIGITS: Record<string, string> = { zero: "0", oh: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10" };
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "$": "s", "@": "a", "!": "i", "|": "l" };

/** "two one four 555-01 88" -> "2 1 4 555-01 88", then digits joined across spaces, dots, dashes and brackets. */
export function digitRuns(body: string): string[] {
  const words = body.toLowerCase().replace(/[a-z]+/g, (w) => WORD_DIGITS[w] ?? w);
  return (words.match(/\d(?:[\s.\-()\/_,*]{0,3}\d)+/g) ?? []).map((m) => m.replace(/\D/g, ""));
}

/** "venm0", "z3lle", "c@sh app" -> "venmo", "zelle", "cash app" (only used to look for app names). */
const unleet = (body: string) => body.toLowerCase().replace(/[013457$@!|]/g, (c) => LEET[c] ?? c);

const URL_RE = /\b((?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|me|ly|app|link|info|biz|us|xyz|site|online|shop|pay|page|gl|to|cc|ru|cn)))(\/[^\s]*)?/gi;
const OUR_DOMAIN = /(^|\.)heybigtruck\.com$/i;

export interface LinkInfo { url: string; host: string; lookalike: boolean }
export function findLinks(body: string): LinkInfo[] {
  const out: LinkInfo[] = [];
  for (const m of body.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, " ").matchAll(URL_RE)) {
    const host = m[2].toLowerCase().replace(/^www\./, "");
    if (OUR_DOMAIN.test(host)) continue;
    const squashed = unleet(host).replace(/[^a-z]/g, "");
    out.push({ url: m[0], host, lookalike: /heybigtruck|heybigtrck|heybigtruk|hbtsupport/.test(squashed) });
  }
  return out;
}

export function offAppFlag(body: string): string {
  const hits = new Set<string>();
  const plain = unleet(body);
  for (const [label, re] of RULES) if (re.test(body) || (label === "outside payment app" || label === "other messenger" || label === "leave the app" ? re.test(plain) : false)) hits.add(label);
  if (digitRuns(body).some((d) => d.length >= 7)) hits.add("phone number");
  const links = findLinks(body);
  if (links.some((l) => l.lookalike)) hits.add("look-alike HeyBigTruck link");
  else if (links.length) hits.add("outside link");
  return [...hits].join(", ");
}
