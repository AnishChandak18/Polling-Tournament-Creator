"use client";

import { useEffect, useState } from "react";
import { deletePushSubscription, savePushSubscription } from "@/services/api";

type State =
  | "loading"
  | "unconfigured"
  | "unsupported"
  | "ios-install"
  | "denied"
  | "off"
  | "on";

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

function urlBase64ToUint8Array(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function isIos() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

async function registration() {
  return navigator.serviceWorker.register("/sw.js");
}

/** Opt in or out of "picks lock soon" reminders on this device. */
export default function PickRemindersToggle() {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      if (!VAPID_PUBLIC_KEY) return setState("unconfigured");
      const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      if (!supported) return setState(isIos() && !isStandalone() ? "ios-install" : "unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      setState(sub ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  async function turnOn() {
    setBusy(true);
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await registration();
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
        }));
      await savePushSubscription(sub.toJSON());
      setState("on");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Couldn't turn on reminders");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setError(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        await deletePushSubscription(sub.endpoint).catch(() => undefined);
        await sub.unsubscribe();
      }
      setState("off");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Couldn't turn off reminders");
    } finally {
      setBusy(false);
    }
  }

  const message: Record<State, string> = {
    loading: "Checking this device…",
    unconfigured: "Reminders aren't set up on this server yet.",
    unsupported: "This browser can't show notifications.",
    "ios-install":
      "On iPhone and iPad: tap Share → Add to Home Screen, open Stadium Pulse from there, then turn reminders on.",
    denied: "Notifications are blocked for this site. Allow them in your browser's site settings, then reload.",
    off: "Get a notification about an hour before voting locks on a match you haven't picked.",
    on: "On for this device. You'll hear from us about an hour before voting locks on a match you haven't picked.",
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="font-headline text-sm font-bold uppercase tracking-tight">Pick reminders</p>
          <p className="mt-1 text-xs text-zinc-500">{message[state]}</p>
        </div>
        {state === "on" || state === "off" ? (
          <button
            type="button"
            role="switch"
            aria-checked={state === "on"}
            aria-label="Pick reminders"
            disabled={busy}
            onClick={state === "on" ? turnOff : turnOn}
            className={[
              "relative h-7 w-12 shrink-0 rounded-full border transition-colors disabled:opacity-50",
              state === "on" ? "border-primary bg-primary/30" : "border-zinc-700 bg-zinc-800",
            ].join(" ")}
          >
            <span
              className={[
                "absolute top-0.5 h-5 w-5 rounded-full transition-all",
                state === "on" ? "left-6 bg-primary" : "left-0.5 bg-zinc-400",
              ].join(" ")}
            />
          </button>
        ) : null}
      </div>
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
    </div>
  );
}
