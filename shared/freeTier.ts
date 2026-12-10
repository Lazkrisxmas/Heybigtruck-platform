/**
 * D1-D3 free tools (approved 2026-12-06). Price ranges are EARLY ESTIMATES (UNVERIFIED) from public
 * research, shown with that label; they are replaced by Dallas–Fort Worth pilot job data each month.
 */
export interface PriceGuide { id: string; label: string; low: number; high: number; unit: string; includes: string; ask: string[] }

export const FAIR_PRICE: PriceGuide[] = [
  { id: "tow_heavy", label: "Heavy tow (semi / Class 8), local", low: 500, high: 1500, unit: "per tow",
    includes: "Hookup ($200-500) plus miles. Recovery, winching and waiting time are extra.",
    ask: ["What is the hookup fee?", "What is the rate per mile, and how many miles?", "Is there an after-hours or recovery charge?", "Can I see the rate card before you hook up?"] },
  { id: "tow_medium", label: "Medium tow (box truck, dump, Class 6-7), local", low: 300, high: 800, unit: "per tow",
    includes: "Hookup plus miles. Dollies and after-hours can add more.",
    ask: ["What is the hookup fee?", "What is the rate per mile?", "Is anything else on the bill (storage, admin, fuel)?"] },
  { id: "safe_spot", label: "Safe Spot move (shoulder to a safe spot, up to 5 miles)", low: 300, high: 600, unit: "per move",
    includes: "A short tow off an active shoulder to a truck stop, lot or yard.",
    ask: ["Will you take it to the nearest safe spot, not your yard?", "Is storage charged at the safe spot?"] },
  { id: "mobile_repair", label: "Mobile repair visit (diagnose and fix at the truck)", low: 600, high: 800, unit: "typical job",
    includes: "Callout fee plus labor and parts. Big parts cost more.",
    ask: ["What is the callout fee?", "What is the hourly rate and the minimum?", "Will you send any price change in writing before doing it?"] },
  { id: "tire_roadside", label: "Roadside tire replacement (one truck tire)", low: 450, high: 900, unit: "per tire",
    includes: "Tire, mounting and callout. Steer tires cost more than drive or trailer tires.",
    ask: ["Is the tire included in the price?", "New or retread?", "What size and position do you have?"] },
];

export const SAFE_SPOT_GUIDE: { title: string; steps: string[] }[] = [
  { title: "1. Get off the road if you can", steps: [
    "If the truck still moves, take the next exit, truck stop, rest area or wide lot. Don't stop on a bridge, curve or hill.",
    "Can't move it? Pull as far right as you safely can, wheels turned away from traffic." ] },
  { title: "2. Make the truck visible", steps: [
    "Hazard lights on right away.",
    "Put out warning triangles within 10 minutes (federal rule): on a two-way road, about 10 ft, 100 ft and 200 ft from the truck; on a divided highway, 10 ft, 100 ft and 200 ft behind it.",
    "At night, keep your lights on and wear a reflective vest." ] },
  { title: "3. Keep people safe", steps: [
    "Stand away from traffic and upwind of the truck, never between the truck and the road.",
    "If you smell fuel, see smoke or are blocking a lane, call 911 first." ] },
  { title: "4. Get the right help", steps: [
    "Tell us where you are, what you drive, what happened, and whether the truck can move.",
    "If it's unsafe to work where you sit, ask for a Safe Spot move first, then the repair.",
    "Get the price in writing before anyone starts. A good provider will send any change for your OK." ] },
];

export const REPAIR_SPEND = [["under_1k", "Under $1,000"], ["1k_5k", "$1,000-5,000"], ["5k_20k", "$5,000-20,000"], ["over_20k", "Over $20,000"]] as const;
export const REMINDER_PRESETS = ["Annual DOT inspection", "Oil and filter service", "Brake inspection", "Tire check", "Registration renewal", "Insurance renewal"] as const;

/** D5 launch gates for switching "Request help" on in a metro. */
export const LAUNCH_GATES = { registeredTrucks: 1000, monthlyActivePercent: 30, helpTaps: 200, wouldPayPercent: 25, providersSigned: 25 } as const;
