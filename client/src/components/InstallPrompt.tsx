import { useEffect, useState } from "react";

// D3: "Install on home screen". Android/desktop Chrome get a one-tap Install button;
// iPhone Safari has no install API, so it gets the Share > Add to Home Screen hint instead.
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
const KEY = "hbt_install_dismissed";

const dismissed = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
const standalone = () => window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);

export function InstallPrompt() {
  const [evt, setEvt] = useState<InstallEvent | null>(null);
  const [hidden, setHidden] = useState(() => dismissed() || standalone());
  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setEvt(e as InstallEvent); };
    const onInstalled = () => setHidden(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);
  if (hidden || (!evt && !isIos())) return null;
  const close = () => { try { localStorage.setItem(KEY, "1"); } catch { /* private mode */ } setHidden(true); };
  const install = async () => { if (!evt) return; await evt.prompt(); const r = await evt.userChoice; if (r.outcome === "accepted") setHidden(true); setEvt(null); };
  return <div className="install-bar" role="region" aria-label="Install the app">
    <img src="/icon-192.png" alt="" width={36} height={36} />
    <div className="install-text">
      <b>Put HeyBigTruck on your home screen</b>
      <span>{evt ? "Opens full screen, like a normal app." : <>Tap <b>Share</b> (the square with an arrow), then <b>Add to Home Screen</b>.</>}</span>
    </div>
    {evt && <button className="btn-primary btn-sm" onClick={install}>Install</button>}
    <button className="btn-link install-x" onClick={close} aria-label="Not now">Not now</button>
  </div>;
}
