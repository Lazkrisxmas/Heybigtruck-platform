import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import "@fontsource/montserrat/400.css";
import "@fontsource/montserrat/600.css";
import "@fontsource/montserrat/700.css";
import "../styles.css";
import { DisputePolicy, PrivacyPolicy, TermsPage } from "../pages/public/PublicPages";

/* LP2: the formal policies as their own small public bundle, so the landing page footer can link to them
 * without opening the app (which stays behind the demo password). Same components as inside the app. */
const titles: Record<string, string> = { "/policy/privacy": "Privacy Notice", "/policy/terms": "Terms", "/policy/disputes": "Dispute & Refund Policy" };
document.title = `${titles[location.pathname] ?? "Policies"} | HeyBigTruck`;
createRoot(document.getElementById("root")!).render(<StrictMode><BrowserRouter><Routes>
  <Route path="/policy/privacy" element={<PrivacyPolicy />} />
  <Route path="/policy/terms" element={<TermsPage />} />
  <Route path="/policy/disputes" element={<DisputePolicy />} />
</Routes></BrowserRouter></StrictMode>);
