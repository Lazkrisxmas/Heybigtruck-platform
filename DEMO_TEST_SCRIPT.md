# HeyBigTruck demo: setup and test script

## A. Run it on Replit (one time, about 10 minutes)

1. In Replit, click **Create Repl**, then **Import from GitHub**, and pick `heybigtruck-platform`.
2. If Replit asks about a database, click **Add PostgreSQL**. Replit sets `DATABASE_URL` for you.
3. Click **Run**. The first run installs packages (2-3 minutes), sets up the database and loads the Dallas demo data.
4. When the log shows `HeyBigTruck (demo, demo mode)`, open the web view. To use your phone, copy the preview URL into the phone's browser.

No secrets are needed. Demo mode is already switched on in the `.replit` file. No real texts are sent and no cards are charged.

The **Run** URL works while the Replit workspace is open. A permanent link comes from Replit **Deploy**, which can be done later. After a redeploy, uploaded photos can reset (LIKELY). If that happens, use Admin > Settings > Reset demo data.

## B. Test script (about 45 minutes)

Use two phones, or one phone plus a computer. On the sign-in page, **Sign in as (demo)** lets you jump between accounts. Tick each step when it works, and note anything confusing.

### Customer (new account)
- [ ] 1. Sign in with any US-format number, e.g. (214) 555-0123. The code shows on screen. Check the "staff never ask for your code" note, then enter your name.
- [ ] 2. Search: towing near Dallas. Set distance to 200 mi. Try the map, the filters and a profile showing the trust score and verified trucks.
- [ ] 3. On a profile, tap **Request this provider**. Answer the guided questions, then send.

### Provider (sign in as that provider's owner)
- [ ] 4. **Requests:** the new job appears with your answers. Tap **Accept**.
- [ ] 5. Pick the tools you're bringing and share the list. Tap **I'm on the way**, then **Demo: simulate driving closer**.
- [ ] 6. Take an arrival photo and pick the truck. Tick **Demo only: pretend my phone is at the customer's pin**, because you're testing from Manila. Tap **Arrived**.
- [ ] 7. Send a quote, e.g. $400. Then send a second one at $900.
- [ ] 8. In chat, try `text me two one four five five five zero one eight eight`. It should be flagged.

### Customer again
- [ ] 9. Watch the live pin and ETA while the provider drives.
- [ ] 10. **Arrival check:** compare the photo with the verified truck, then answer Yes or No.
- [ ] 11. See the "125% higher than the first quote" warning. Tap **Ask for a new quote**, or try **Report a problem**.
- [ ] 12. After a fair quote, tap **Approve & pay** (test card). Then, as the provider, tap **Mark job done**.
- [ ] 13. Rate the job, including truck condition and honesty. Open the receipt, then try **Book again**.
- [ ] 14. Make a second request, let the provider tap "on the way", then cancel. A reason should be required.

### Provider extras
- [ ] 15. **Trucks & equipment:** add a truck, then start the live photo session with the capture code.
- [ ] 16. **Reviews:** reply publicly to a review (you can only reply once).

### Admin (sign in as Kris (Owner))
- [ ] 17. **Overview, Requests and Providers:** open the job you just ran and read its timeline and chat.
- [ ] 18. **Verification:** approve or reject a truck. **Flags and Risk:** find your test job, then mark one signal "False alarm" and one "Confirm".
- [ ] 19. **Settings:** flip a switch (e.g. Discounts off), then check that the customer side changes. Turn it back on.
- [ ] 20. **Attack lab:** run 2 or 3 scenarios, then open the 50-scenario coverage table.

### Handoff features (added 2026-12-09, about 20 minutes)
- [ ] 21. **Pilot scope:** as a customer, Home and Search show only Repair, Tires and Towing. Admin → Settings → turn on "Parts, rental and financing", refresh: they come back. Turn it off again.
- [ ] 22. **Fleet details:** Account → fill company, fleet size and dispatcher. Post a towing request with a Unit # and a VIN (try a wrong VIN first: the button stays off).
- [ ] 23. **Send to dispatcher:** after the provider quotes, tap "Send to dispatcher", then "Copy link". Open the link in another browser or a private window (type the demo password there). Pay as the dispatcher with "Bank (ACH)". The driver's job shows who paid.
- [ ] 24. **Money code:** on another job pay with "Fleet money code" (Comdata, any code like CD12345678). Sign in as Fiona Finance → Payments → "Money codes to check" → mark it checked (or reject it and pay by card).
- [ ] 25. **Dispute:** on a paid job tap "Open a dispute". As the provider, send your side. As Olivia Ops → Disputes → give a partial refund. Check both sides see the decision.
- [ ] 26. **Receipts:** My requests → Job history → "Download all receipts (CSV)"; open it in Excel or Google Sheets and check Unit # and VIN.
- [ ] 27. **Texts:** as a provider owner, Account → "Text me urgent requests" → agree. Post an urgent request nearby, then Admin → Texts sent shows the (demo) text.
- [ ] 28. **Insurance and FMCSA:** as a towing provider, Profile → upload General Liability and On-Hook with dates → Save. As Olivia Ops → Verification → "Check on FMCSA SAFER ↗" opens the public SAFER page for that USDOT number (manual check, no login). Approve is refused until every insurance the services need is on file.
- [ ] 29. **Español:** on the sign-in screen tap "Español" and walk through a customer request and payment.
- [ ] 30. **Plan & billing (provider):** shows the $0 pilot. **Policy:** Account → "Dispute & Refund Policy" reads right for your business.

### What to send back
For each step: **works**, **confusing**, or **broken**, plus a screenshot if you can. Also note anything a real tow operator or driver in Texas would expect but didn't find.
