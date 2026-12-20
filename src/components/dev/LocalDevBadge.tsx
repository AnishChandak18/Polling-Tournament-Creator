import Link from "next/link";

/** Fixed corner badge shown on every page in local dev mode: a reminder plus a user switcher. */
export default function LocalDevBadge() {
  return (
    <Link
      href="/login"
      title="Local database with seeded users. Click to switch user."
      className="fixed bottom-20 right-3 z-[100] border border-amber-400/50 bg-black/80 px-2 py-1 text-[10px] font-bold uppercase tracking-widest text-amber-300 backdrop-blur hover:bg-black"
    >
      Local data · switch user
    </Link>
  );
}
