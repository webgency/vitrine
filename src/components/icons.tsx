import type { SVGProps } from "react";

/**
 * The few glyphs the collection card needs, drawn on one 24px grid with one
 * stroke weight so they read as a set. Inline rather than an icon package: four
 * shapes don't justify a dependency, and inline SVG inherits `currentColor`, so
 * a pressed state is a text-color change like any other button.
 */
type IconProps = SVGProps<SVGSVGElement> & { filled?: boolean };

/** The round white button the card's icon rail is made of. 40px, or 32px in
 * the phone's two-up grid: both clear the 24px minimum target, and the rail
 * stays one even column inside a square image. */
export function iconButtonClass(active = false): string {
  return `inline-flex h-8 w-8 items-center sm:h-10 sm:w-10 justify-center rounded-full shadow-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cocoa-900 disabled:cursor-not-allowed disabled:opacity-40 ${
    active ? "bg-cocoa-900 text-white" : "bg-white/95 text-cocoa-800 hover:bg-white hover:text-cocoa-950"
  }`;
}

function Base({ children, filled, ...props }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={18}
      height={18}
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable={false}
      {...props}
    >
      {children}
    </svg>
  );
}

export function StarIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.7l5.9-.9z" />
    </Base>
  );
}

/** Two tiles and a plus: "add to comparison", not a generic grid. */
export function CompareIcon({ filled, ...props }: IconProps) {
  return (
    <Base {...props}>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.75" fill={filled ? "currentColor" : "none"} />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.75" fill={filled ? "currentColor" : "none"} />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.75" fill={filled ? "currentColor" : "none"} />
      {filled ? <path d="M14 17l2 2 4-4" /> : <path d="M16.75 13.75v6M13.75 16.75h6" />}
    </Base>
  );
}

export function FlagIcon({ filled, ...props }: IconProps) {
  return (
    <Base {...props}>
      <path d="M5.5 21V4" />
      <path d="M5.5 4.5h11l-2.25 4 2.25 4h-11" fill={filled ? "currentColor" : "none"} />
    </Base>
  );
}

export function EyeIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.75" />
    </Base>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Base>
  );
}
