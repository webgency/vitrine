"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { StarIcon, iconButtonClass } from "./icons";

/**
 * Pin or unpin a finalist. The server enforces the cap, so a refused pin
 * explains itself here rather than the button pretending to know the count.
 */
export default function FinalistToggle({ watchId, watchName, finalist, variant = "pill" }: {
  watchId: string;
  watchName: string;
  finalist: boolean;
  /** "icon" is the collection card's rail button; "pill" keeps the label. */
  variant?: "pill" | "icon";
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/watches/${watchId}/finalist`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ finalist: !finalist }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Couldn't save. Please try again.");
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  const label = `${finalist ? "Unpin" : "Pin"} ${watchName} as a finalist`;
  return (
    <span className="relative inline-flex">
      {variant === "icon" ? (
        <button
          type="button"
          aria-pressed={finalist}
          aria-label={label}
          title={finalist ? "Finalist · click to unpin" : "Pin as a finalist"}
          disabled={saving}
          onClick={toggle}
          // Azalea marks selection in this app, and a finalist is the user's pick.
          className={`${iconButtonClass()} ${finalist ? "!text-azalea-500" : ""}`}
        >
          <StarIcon filled={finalist} />
        </button>
      ) : (
        <button
          type="button"
          aria-pressed={finalist}
          aria-label={label}
          disabled={saving}
          onClick={toggle}
          className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium shadow-sm transition-colors ${
            finalist ? "bg-azalea text-cocoa-950" : "bg-white/95 text-cocoa-700 hover:bg-cocoa-50"
          }`}
        >
          <span aria-hidden>{finalist ? "★" : "☆"}</span>
          Finalist
        </button>
      )}
      {error && (
        <span role="alert" className={`absolute top-full z-20 mt-1 w-56 rounded-lg border border-cocoa-200 bg-white p-2 text-xs text-red-700 shadow-lg ${variant === "icon" ? "right-0" : "left-0"}`}>
          {error}{" "}
          {error.includes("Decide") && (
            <Link href="/decide" className="font-medium text-azalea-700 underline-offset-4 hover:underline">Open Decide</Link>
          )}
        </span>
      )}
    </span>
  );
}
