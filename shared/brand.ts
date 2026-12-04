/**
 * HeyBigTruck brand: brand foundation v2 + visual guidelines v3 (APPROVED 4 Dec 2026).
 * Every brand word and color lives here so a rebrand is one file.
 * Yellow is for the one main action only, with navy text. Never use yellow as text on white.
 */
export const brand = {
  name: "HeyBigTruck",
  domain: "heybigtruck.com",
  tagline: "Down? Call HeyBigTruck.",
  subline: "Repair, tires and towing for trucks and equipment. Dallas–Fort Worth.",
  honesty: "We find the fix. We don't own the shops.",
  logo: { onLight: "/brand/logo-colour-on-white.png", onDark: "/brand/logo-white-on-black.png" },
  colors: {
    accent: "#F2A900",     // industrial yellow: main action background only
    accentText: "#0A1222", // navy text on yellow
    ink: "#0A1222",        // navy black: text, admin side bar, secondary buttons
    muted: "#4B5563",      // steel grey: captions, hints
    line: "#D1D5DB",       // border grey: borders only, never text
    surface: "#FFFFFF",
    background: "#F3F4F6", // light grey
    link: "#2F6BFF",       // link blue: links only
    good: "#15803D",       // success green
    bad: "#B91C1C",        // alert red
    warn: "#B45309",       // warning amber
    preferred: "#2F6BFF",
  },
  // TODO(Kris): real support email and staffed phone number (brand foundation v2: "Call" must reach a real person).
  supportEmail: "support@heybigtruck.example",
};
