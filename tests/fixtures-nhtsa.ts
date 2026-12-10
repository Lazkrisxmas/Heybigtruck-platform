/** A fake NHTSA server for tests and screenshots (the real one needs no key, but tests must not depend on the internet). */
import http from "node:http";
export function startFakeNhtsa(): Promise<{ url: string; close: () => void; hits: () => number }> {
  let hits = 0;
  const srv = http.createServer((req, res) => {
    hits++;
    const u = new URL(req.url ?? "/", "http://x");
    res.setHeader("content-type", "application/json");
    if (u.pathname.startsWith("/api/vehicles/DecodeVinValues/")) {
      const vin = u.pathname.split("/").pop();
      if (vin === "1FUJGLDR0CLBP8834") return res.end(JSON.stringify({ Results: [{ ModelYear: "2012", Make: "FREIGHTLINER", Model: "Cascadia", Series: "125",
        BodyClass: "Truck-Tractor", VehicleType: "TRUCK", GVWR: "Class 8: 33,001 lb (14,969 kg) and above", EngineManufacturer: "Detroit", EngineModel: "DD15",
        DisplacementL: "14.8", FuelTypePrimary: "Diesel", ErrorCode: "0", ErrorText: "0 - VIN decoded clean." }] }));
      return res.end(JSON.stringify({ Results: [{ Make: "", ErrorCode: "11", ErrorText: "11 - Incorrect Model Year" }] }));
    }
    if (u.pathname === "/recalls/recallsByVehicle") {
      if (u.searchParams.get("make")?.toLowerCase() === "freightliner") return res.end(JSON.stringify({ Count: 2, results: [
        { NHTSACampaignNumber: "19V123000", ReportReceivedDate: "01/03/2019", Component: "SERVICE BRAKES, AIR", Summary: "Brake chamber may crack.", Consequence: "Reduced braking.", Remedy: "Dealers will replace the chamber free of charge.", parkIt: false },
        { NHTSACampaignNumber: "20V456000", ReportReceivedDate: "12/05/2020", Component: "STEERING", Summary: "Steering gear bolts may loosen.", Consequence: "Loss of steering control.", Remedy: "Dealers will torque the bolts.", parkIt: true },
      ] }));
      return res.end(JSON.stringify({ Count: 0, results: [] }));
    }
    res.statusCode = 404; res.end("{}");
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => {
    const port = (srv.address() as any).port;
    ok({ url: `http://127.0.0.1:${port}`, close: () => srv.close(), hits: () => hits });
  }));
}
