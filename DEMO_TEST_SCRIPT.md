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

### What to send back
For each step: **works**, **confusing**, or **broken**, plus a screenshot if you can. Also note anything a real tow operator or driver in Texas would expect but didn't find.
