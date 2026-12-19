# App videos for the landing page (LP18)

Records the client and provider flows in the demo app, hides the demo banner, and makes vertical (1080x1920) and horizontal (1920x1080) MP4s with captions.

1. Start the demo app on port 5055 with a fresh seed (APP_ENV=demo DEMO_MODE=true).
2. In that database: cancel open requests and remove provider 3's discounts, so only the recorded job shows.
3. `node scripts/landing-video/record.cjs <outDir> 54 53` (customer for the client video, customer for the provider video).
4. `python3 scripts/landing-video/compose.py <outDir>`

Re-record after Kris sets the real commission %: the provider video shows the % from Admin > Commission (10% is a placeholder).
