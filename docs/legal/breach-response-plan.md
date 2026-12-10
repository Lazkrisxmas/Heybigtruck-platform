# HeyBigTruck: data breach response plan (L6)

Pilot version, December 10, 2026. Approved for drafting by Kris on 2026-12-10. **Needs a US attorney's review before launch.**
Legal points are marked CONFIRMED, LIKELY or UNVERIFIED.

## 1. What counts as a breach
Someone who shouldn't have it gets, or may have got, personal data we hold. That includes names with phone numbers, provider license or insurance papers, job addresses, location, or chat messages. Examples: a leaked database backup, a stolen staff login, a bug that shows one user's job to another, or a lost laptop holding an export.

## 2. First 24 hours
| Step | Who | What |
|---|---|---|
| 1 | Whoever spots it | Tell the Owner right away (phone, then email). Don't delete evidence. |
| 2 | Owner | Name an incident lead. Open an incident log with the time, what happened and who knows. |
| 3 | Tech lead | Contain it: rotate the database password and `SESSION_SECRET`, sign everyone out (Admin > Settings), disable the bad login or route, and take a database snapshot for evidence. |
| 4 | Tech lead | Use the audit log (Admin > Audit log) and the host logs to find what data, which users and what dates. |
| 5 | Owner | Call the company's attorney and cyber-insurance carrier, if there is one, before telling anyone outside the company. |

## 3. Who must be told (Texas, where the pilot runs)
- **People affected:** tell each Texas resident whose sensitive personal information was taken. Do it as quickly as possible, and **no later than 60 days** after confirming the breach (Tex. Bus. & Com. Code §521.053). LIKELY.
- **Texas Attorney General:** if **250 or more Texans** are affected, report through the AG's online form **no later than 30 days** after confirming the breach. LIKELY.
- **Credit reporting agencies:** if more than 10,000 people are notified at once. LIKELY.
- **Other states:** people living in other states are covered by their own state's law. Ask the attorney. UNVERIFIED.
- **Payment card data:** we don't hold any (Stripe does). If Stripe tells us about a card issue, follow Stripe's process. CONFIRMED (no card numbers are stored in our database).

"Sensitive personal information" under Texas law includes a name together with a driver's license number, a government ID number or an account number with its access code. Phone numbers and locations on their own may not trigger the law. We still tell users when their data is exposed, because it's the honest thing to do. LIKELY.

## 4. What the notice says
Plain words: what happened, when, what data, what we've done, what they can do, and how to reach us. Send it by text and email where we have them, and post it on the site if we can't reach everyone.

## 5. Afterwards
- Within 2 weeks: a short write-up (cause, fix, and how to stop it happening again). Review it at the next team meeting.
- Keep the incident log for at least 3 years.
- Test this plan once a year with a 30-minute tabletop exercise.

## Contacts (fill in)
- Owner: Kris, phone ______
- Tech lead: ______
- Attorney: ______
- Cyber insurance: ______ (policy no. ______)
- Host (Replit) and database (Neon) support: through each dashboard
