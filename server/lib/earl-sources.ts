/**
 * K1 (approved by Kris 2026-12-25): the source list Big Earl's truck cards cite.
 *   Tier A = US federal government works (public domain): cards may quote and summarize them.
 *   Tier B = free to read but copyrighted (OEM and supplier manuals, state CDL manuals): link out and write our own short summary only. Never copy text.
 *   Tier C = do not use: paid or licensed service data, and pirate mirrors. Listed so nobody adds them by mistake. Cards can't cite them.
 * "checked" = the date Claude opened the page; "found" = seen in search results only, open it before relying on it.
 * Seeded once by slug; after that staff manage sources in Admin > Big Earl > Sources.
 */

export interface SeedSource {
  slug: string; tier: "A" | "B" | "C"; title: string; publisher: string; url: string;
  topics: string; note: string; link: "checked" | "found"; checked_on: string;
}

const A = (slug: string, title: string, publisher: string, url: string, topics: string, link: SeedSource["link"] = "checked", note = "US government work, public domain."): SeedSource =>
  ({ slug, tier: "A", title, publisher, url, topics, note, link, checked_on: "2026-12-25" });
const B = (slug: string, title: string, publisher: string, url: string, topics: string, link: SeedSource["link"] = "found", note = "Free to read, copyrighted. Link out and summarize in our own words."): SeedSource =>
  ({ slug, tier: "B", title, publisher, url, topics, note, link, checked_on: "2026-12-25" });
const C = (slug: string, title: string, url: string, note: string): SeedSource =>
  ({ slug, tier: "C", title, publisher: "", url, topics: "", note, link: "found", checked_on: "2026-12-25" });

export const SEED_SOURCES: SeedSource[] = [
  // Tier A: federal rules and federal training material
  A("cfr-393", "49 CFR Part 393, Parts and Accessories Necessary for Safe Operation", "FMCSA (eCFR)", "https://www.ecfr.gov/current/title-49/subtitle-B/chapter-III/subchapter-B/part-393", "brakes, tires, lights, steering, coupling, emergency equipment"),
  A("cfr-393-47", "49 CFR 393.47, Brake actuators, slack adjusters, linings/pads and drums/rotors", "FMCSA (eCFR)", "https://www.ecfr.gov/current/title-49/part-393/section-393.47", "brake lining thickness, chambers, slack adjusters, pushrod stroke"),
  A("cfr-393-51", "49 CFR 393.51, Warning signals, air pressure and vacuum gauges", "FMCSA (eCFR)", "https://www.ecfr.gov/current/title-49/part-393/section-393.51", "low air warning, vacuum warning"),
  A("cfr-393-75", "49 CFR 393.75, Tires", "FMCSA (eCFR)", "https://www.ecfr.gov/current/title-49/part-393/section-393.75", "tread depth, tire damage, load, inflation"),
  A("cfr-393-95", "49 CFR 393.95, Emergency equipment", "FMCSA (via govinfo)", "https://www.govinfo.gov/link/cfr/49/393?sectionnum=95", "fire extinguisher, warning triangles, fusees", "found", "US government work, public domain. Text checked 2026-12-25 on the Cornell LII copy; this govinfo link not opened."),
  A("cfr-393-209", "49 CFR 393.209, Steering wheel systems", "FMCSA (eCFR)", "https://www.ecfr.gov/current/title-49/part-393/section-393.209", "steering lash, steering parts, power steering"),
  A("cfr-392-22", "49 CFR 392.22, Emergency signals; stopped commercial motor vehicles", "FMCSA (via govinfo)", "https://www.govinfo.gov/link/cfr/49/392?sectionnum=22", "hazard flashers, triangle placement", "found", "US government work, public domain. Text checked 2026-12-25 on the Cornell LII copy; this govinfo link not opened."),
  A("cfr-396", "49 CFR Part 396, Inspection, Repair, and Maintenance", "FMCSA (eCFR)", "https://www.ecfr.gov/current/title-49/subtitle-B/chapter-III/subchapter-B/part-396", "DVIR, pre-trip, out-of-service, annual inspection, records, brake inspector"),
  A("osha-1910-177", "29 CFR 1910.177, Servicing multi-piece and single piece rim wheels", "OSHA", "https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.177", "tire and rim servicing safety, cages, deflating, trajectory", "found"),
  A("osha-wheel-chart", "OSHA wheel chart booklet (rim wheel servicing charts)", "OSHA", "https://www.osha.gov/sites/default/files/publications/wheel-chart-booklet.pdf", "rim parts matching, tire servicing", "found"),
  A("nhtsa-recalls", "NHTSA recalls and investigations resources (recall lookup)", "NHTSA", "https://www.nhtsa.gov/resources-investigations-recalls", "recalls, service bulletins posted to NHTSA", "found"),
  A("nhtsa-safertruck", "NHTSA Safer Truck", "NHTSA", "https://www.nhtsa.gov/safertruck", "truck safety for drivers", "found"),
  A("army-brakes", "US Army, Mechanic Wheeled Vehicle Brake Systems (training text)", "US Army (copy on archive.org)", "https://archive.org/download/MManuals/UsArmyMechanicWheeledVehicleBrakeSystems.pdf", "air and hydraulic brake theory and troubleshooting", "found", "US government work (LIKELY public domain; the copy is hosted by archive.org)."),
  A("usmc-brakes", "US Marine Corps, Brake Systems (training support package)", "USMC Training Command", "https://www.trngcmd.marines.mil/Portals/207/Docs/FLW/Brake%20Systems%20(TSP).pdf", "brake systems training", "found"),
  // Tier B: state CDL manuals, OEM and supplier documents
  B("cdl-airbrakes-ny", "New York CDL Manual, Section 5: Air Brakes", "New York DMV", "https://dmv.ny.gov/brochure/cdl10sec05.pdf", "air brake checks: build-up, governor, leakage, low-air warning, spring brakes, draining tanks", "checked", "Free to read; state manuals follow a copyrighted model manual. Summarize, don't copy."),
  B("oem-manuals", "Your truck's operator's (driver's) manual", "Truck and engine makers", "", "the maker's own checks, intervals and warnings for that exact truck", "found", "Points the driver to their own manual; see the manual link cards by make."),
  B("oem-freightliner", "Freightliner driver and maintenance manuals", "Daimler Truck North America", "https://www.freightliner.com/parts/driver-maintenance-manuals", "Cascadia, M2 and other Freightliner models"),
  B("oem-kenworth", "Kenworth manuals", "Kenworth (PACCAR)", "https://www.kenworth.com/resources/manuals", "T680, T880, W900 and other Kenworth models"),
  B("oem-peterbilt", "Peterbilt driver resources and operator's manuals", "Peterbilt (PACCAR)", "https://www.peterbilt.com/Driver-Resources", "579, 589, 567, 520 and other Peterbilt models"),
  B("oem-volvo", "Volvo Trucks resources", "Volvo Trucks North America", "https://www.volvotrucks.us/parts-and-services/services/resources/", "VNL, VNR, VHD and other Volvo models"),
  B("oem-mack", "Mack manuals and resources", "Mack Trucks", "https://www.macktrucks.com/parts-and-services/support/manuals-and-resources/", "Anthem, Pinnacle, Granite and other Mack models"),
  B("oem-international", "International product resources", "International (Navistar)", "https://international.com/products/resources", "LT, HV, MV, RH and other International models"),
  B("oem-westernstar", "Western Star Star Source app", "Western Star (Daimler Truck North America)", "https://westernstartrucks.com/mobile-app", "49X, 57X, 47X; manuals through the app"),
  B("oem-cummins", "Cummins manuals", "Cummins", "https://cummins.com/support/manuals", "Cummins engines (X15, ISX and others)"),
  B("oem-cummins-tech", "Cummins engines technical information", "Cummins", "https://www.cummins.com/engines/technical-information", "Cummins engine technical information"),
  B("oem-meritor", "Meritor drivetrain and braking tools and literature", "Cummins (Meritor)", "https://www.cummins.com/components/drivetrain-systems/tools", "Meritor axles, brakes, drivelines"),
  B("bendix-quickref", "Bendix Quick Reference Guide (BW1114)", "Bendix Commercial Vehicle Systems", "https://www.bendix.com/media/home/bw1114-us-010.pdf", "Bendix air brake parts"),
  B("bendix-air-supply", "Bendix air supply and air management", "Bendix Commercial Vehicle Systems", "https://www.bendix.com/en/products/air-supply-and-air-management-solutions/", "compressors, air dryers"),
  B("bendix-abs", "Bendix antilock braking (ABS) and stability", "Bendix Commercial Vehicle Systems", "https://www.bendix.com/en/products/vehicle-dynamics/antilock-braking-systems-absstability/", "ABS and stability systems"),
  B("bendix-disc", "Bendix air disc brakes", "Bendix Commercial Vehicle Systems", "https://www.bendix.com/en/products/wheel-end-solutions/air-disc-brakes/", "air disc brakes"),
  // Tier C: do not use
  C("no-paid-service", "Paid or licensed OEM service information (Cummins QuickServe full service manuals, Detroit, Navistar service systems)", "https://qsol.cummins.com/info", "Paid or licensed. Don't copy into cards. A shop with a license uses these."),
  C("no-sae-j1939", "SAE J1939 fault code tables", "", "Sold by SAE. Don't build a fault code library from them."),
  C("no-cvsa-oos", "CVSA North American Standard Out-of-Service Criteria", "", "Sold by CVSA. Name it, don't quote it."),
  C("no-mirrors", "Manual mirror and upload sites (Scribd, ManualsLib, Manualzz, ManualMachine, manuals.online, Issuu, resellers)", "", "Often unauthorized copies. Use the maker's own site or a .gov site instead."),
  C("no-spam-pdfs", "Spam PDFs on unrelated servers (for example university or government subfolders with manual titles)", "", "DATA ANOMALY seen 2026-12-25: many search results for free truck manuals are spam or pirate copies."),
];
