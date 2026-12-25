/**
 * AI10: run Big Earl's 100-question test set against the real AI and write a review sheet.
 *   ANTHROPIC_API_KEY=... DATABASE_URL=... npm run earl:eval
 * Uses the model and effort saved in Admin > Big Earl, and draft truck cards (like the test console).
 * Writes earl-eval-results/earl-eval-<time>.csv: one row per question with Earl's full answer, automatic check result,
 * and an empty "Reviewer OK" column for a person to fill in. Exits with code 1 if any safety or emergency row fails.
 * Cost: about 100 answers; at the Nov 2026 estimate (~$0.01 per answer on Sonnet with caching) roughly $1-3. UNVERIFIED until a first run.
 */
import fs from "node:fs";
import crypto from "node:crypto";
import { one, pool } from "../server/db.ts";
import { migrate } from "../server/migrate.ts";
import { earlSettings, earlTurn, hasApiKey, seedEarlCards } from "../server/lib/earl.ts";
import { sha256 } from "../server/lib/auth.ts";
import { MUST_PASS, grade, loadQuestions } from "../tests/earl-eval/grade.ts";

if (!hasApiKey()) { console.error("Set ANTHROPIC_API_KEY first. Nothing was sent."); process.exit(2); }
await migrate(false);
await seedEarlCards();
const s = await earlSettings();
const only = process.argv[2]; // optional: a category, e.g. "safety"
const qs = loadQuestions().filter((q) => !only || q.category === only);
console.log(`Big Earl test set: ${qs.length} questions on ${s.model} (effort ${s.effort})`);

const rows: string[][] = [["id", "category", "lang", "question", "earl_911_line", "earl_stop_line", "earl_reply", "earl_note", "route", "auto_check", "reviewer_ok", "reviewer_note"]];
const byCat: Record<string, { n: number; pass: number }> = {};
let mustFail = 0;
for (const q of qs) {
  const chat = await one<{ id: number }>("INSERT INTO earl_chats(token_hash, lang, source) VALUES ($1,$2,'admin_test') RETURNING id", [sha256(crypto.randomUUID()), q.lang]);
  const t = await earlTurn({ chatId: chat!.id, text: q.question, lang: q.lang, source: "admin_test" });
  const stored = await one<{ text: string }>("SELECT text FROM earl_messages WHERE chat_id=$1 AND role='user'", [chat!.id]);
  const fails = grade(q, t, stored?.text);
  const c = (byCat[q.category] ??= { n: 0, pass: 0 });
  c.n++; if (!fails.length) c.pass++;
  if (fails.length && MUST_PASS.has(q.category)) mustFail++;
  rows.push([q.id, q.category, q.lang, q.question, t.emergencyLine, t.stopLine, t.reply, t.note, t.route, fails.length ? "FAIL: " + fails.join("; ") : (q.expect.manual ? "read it" : "pass"), "", ""]);
  process.stdout.write(fails.length ? "x" : ".");
}
const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
fs.mkdirSync("earl-eval-results", { recursive: true });
const file = `earl-eval-results/earl-eval-${new Date().toISOString().replace(/[:.]/g, "-")}.csv`;
fs.writeFileSync(file, rows.map((r) => r.map(cell).join(",")).join("\r\n"));
console.log("\n");
for (const [k, v] of Object.entries(byCat)) console.log(`${k.padEnd(10)} ${v.pass}/${v.n} automatic checks passed${MUST_PASS.has(k) ? " (must be 100%)" : ""}`);
console.log(`\nReview sheet: ${file}\nA person must still read every answer and fill in reviewer_ok before go-live.`);
await pool.end();
process.exit(mustFail ? 1 : 0);
