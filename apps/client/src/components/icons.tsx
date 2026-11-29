/**
 * Icons of the interface (M10), drawn in code in the map's cartoon style: resources in their own colours with a
 * dark outline, navigation and controls as line icons in the current text colour. Decorative unless titled.
 */
import type { ResourceId } from "@hradby/rules";
import type { ReactNode } from "react";

function Svg({ children, size, title }: { children: ReactNode; size: number; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className="shrink-0"
    >
      {children}
    </svg>
  );
}

const RESOURCE: Record<ResourceId, ReactNode> = {
  grain: (
    <>
      <path d="M16 29V9" stroke="#7a5a1c" strokeWidth="2.2" strokeLinecap="round" />
      <g fill="#e9b93a" stroke="#7a5a1c" strokeWidth="1.3">
        <ellipse cx="12.5" cy="12" rx="3" ry="4.6" transform="rotate(-28 12.5 12)" />
        <ellipse cx="19.5" cy="12" rx="3" ry="4.6" transform="rotate(28 19.5 12)" />
        <ellipse cx="12.5" cy="19" rx="3" ry="4.6" transform="rotate(-28 12.5 19)" />
        <ellipse cx="19.5" cy="19" rx="3" ry="4.6" transform="rotate(28 19.5 19)" />
        <ellipse cx="16" cy="6.5" rx="2.8" ry="4.3" />
      </g>
    </>
  ),
  wood: (
    <>
      <rect x="3" y="11" width="22" height="11" rx="5.5" fill="#9a6a3c" stroke="#4a2f17" strokeWidth="1.4" />
      <ellipse cx="24" cy="16.5" rx="5" ry="5.5" fill="#e0b77c" stroke="#4a2f17" strokeWidth="1.4" />
      <ellipse cx="24" cy="16.5" rx="2.2" ry="2.6" fill="none" stroke="#a87a45" strokeWidth="1.2" />
      <path d="M7 14.5h9M9 19h8" stroke="#6b4522" strokeWidth="1.2" strokeLinecap="round" />
    </>
  ),
  stone: (
    <>
      <path d="M5 23l3-8 7-3 6 3 2 8z" fill="#a8a59c" stroke="#4b4942" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M17 25l2-7 6-2 4 4-1 5z" fill="#c4c1b7" stroke="#4b4942" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M9 16l4 2" stroke="#e6e3da" strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
  ore: (
    <>
      <path d="M5 22l4-10 9-3 7 5 2 9-10 3z" fill="#5e5852" stroke="#2c2824" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="12" cy="16" r="1.8" fill="#d9763f" />
      <circle cx="19" cy="20" r="2.1" fill="#d9763f" />
      <circle cx="20" cy="13.5" r="1.4" fill="#e89a5a" />
    </>
  ),
  flour: (
    <>
      <path
        d="M9 11c-1 5-2 9-1 14 4 2 12 2 16 0 1-5 0-9-1-14z"
        fill="#f3ead4"
        stroke="#7c6a4c"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M10 11c2-3 10-3 12 0" fill="none" stroke="#7c6a4c" strokeWidth="1.4" />
      <path d="M12 8l4 3 4-3" fill="none" stroke="#b08b4f" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M13 19h6" stroke="#c9b48a" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  bread: (
    <>
      <path d="M4 20c0-6 6-10 12-10s12 4 12 10c0 3-3 4-12 4S4 23 4 20z" fill="#c98a3c" stroke="#6b3f14" strokeWidth="1.4" />
      <path d="M10 14l2 4M15 12.5l1.5 4.5M20 13l1 4.5" stroke="#f0c784" strokeWidth="1.7" strokeLinecap="round" />
    </>
  ),
  iron: (
    <>
      <path d="M4 21l5-7h16l3 7z" fill="#9fb0bd" stroke="#36434d" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M4 21h24v3H4z" fill="#6f808c" stroke="#36434d" strokeWidth="1.4" />
      <path d="M11 16h9" stroke="#dbe5ec" strokeWidth="1.5" strokeLinecap="round" />
    </>
  ),
  weapons: (
    <>
      <path d="M22 4l4 2-11 13-3-2z" fill="#d6dde3" stroke="#3a434a" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M9 15l6 5" stroke="#7a5a1c" strokeWidth="3" strokeLinecap="round" />
      <path d="M12 20l-6 7" stroke="#5b3f26" strokeWidth="3" strokeLinecap="round" />
      <circle cx="5.5" cy="27.5" r="2" fill="#d9a82e" stroke="#5b3f26" strokeWidth="1" />
    </>
  ),
  silver: (
    <>
      <circle cx="16" cy="16" r="10" fill="#d9dde0" stroke="#5c646a" strokeWidth="1.5" />
      <circle cx="16" cy="16" r="6.8" fill="none" stroke="#9aa3a9" strokeWidth="1.3" />
      <path d="M16 12v8M13 14.5l3-2.5 3 2.5" stroke="#6d767c" strokeWidth="1.4" fill="none" strokeLinecap="round" />
    </>
  ),
};

/** A resource in its own colours. */
export function ResourceIcon({ id, size = 24, title }: { id: ResourceId; size?: number; title?: string }) {
  return (
    <Svg size={size} title={title}>
      {RESOURCE[id]}
    </Svg>
  );
}

const line = { fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const SYMBOL = {
  people: (
    <>
      <circle cx="12" cy="11" r="4" fill="#e9cfa8" stroke="#5b3f26" strokeWidth="1.3" />
      <path d="M5 26c0-6 3-9 7-9s7 3 7 9z" fill="#8a5a33" stroke="#5b3f26" strokeWidth="1.3" />
      <circle cx="21" cy="12" r="3.4" fill="#e9cfa8" stroke="#5b3f26" strokeWidth="1.3" />
      <path d="M17 26c0-5 2-8 5-8s5 3 5 8z" fill="#6b7f3a" stroke="#5b3f26" strokeWidth="1.3" />
    </>
  ),
  helmet: (
    <>
      <path d="M7 20c0-7 4-12 9-12s9 5 9 12z" fill="#b8c1c8" stroke="#3a434a" strokeWidth="1.4" />
      <path d="M5 20h22v3H5z" fill="#8a949b" stroke="#3a434a" strokeWidth="1.4" />
      <path d="M16 8v12" stroke="#3a434a" strokeWidth="1.4" />
      <path d="M16 8c1-3 4-4 6-3" stroke="#c23b22" strokeWidth="2.5" fill="none" strokeLinecap="round" />
    </>
  ),
  hammer: (
    <>
      <path d="M9 26l10-11" stroke="#7a5a1c" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M15 8l7-3 6 6-3 7z" fill="#9aa3a9" stroke="#3a434a" strokeWidth="1.4" strokeLinejoin="round" />
    </>
  ),
  clock: (
    <>
      <circle cx="16" cy="16" r="10" fill="#fffaf0" stroke="#5b3f26" strokeWidth="1.6" />
      <path d="M16 10v6l4 3" stroke="#5b3f26" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    </>
  ),
  district: (
    <>
      <path d="M5 15l11-9 11 9" {...line} />
      <path d="M8 14v12h16V14" {...line} />
      <path d="M14 26v-6h4v6" {...line} strokeWidth={2} />
    </>
  ),
  market: (
    <>
      <path d="M4 12l3-6h18l3 6z" {...line} />
      <path d="M4 12c0 2 2 3 4 3s4-1 4-3c0 2 2 3 4 3s4-1 4-3c0 2 2 3 4 3s4-1 4-3" {...line} strokeWidth={2} />
      <path d="M7 16v10h18V16" {...line} />
    </>
  ),
  loans: (
    <>
      <path d="M8 6h14a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3H11" {...line} />
      <path d="M8 6a3 3 0 0 0-3 3v2h6V9a3 3 0 0 0-3-3z" {...line} />
      <path d="M11 11v13M15 12h6M15 16h6" {...line} strokeWidth={2} />
      <circle cx="11" cy="25" r="3.2" fill="#c23b22" />
    </>
  ),
  influence: (
    <>
      <path d="M5 23l-1-13 7 6 5-9 5 9 7-6-1 13z" {...line} />
      <path d="M6 27h20" {...line} />
    </>
  ),
  city: (
    <>
      <path d="M4 12l12-7 12 7z" {...line} />
      <path d="M7 14v10M12.5 14v10M19.5 14v10M25 14v10M4 27h24" {...line} />
    </>
  ),
  war: (
    <>
      <path d="M6 6l14 14M26 6L12 20" {...line} strokeWidth={2.4} />
      <path d="M17 23l6-6M9 17l6 6" {...line} strokeWidth={2.4} />
      <path d="M22 22l4 4M10 22l-4 4" {...line} strokeWidth={2.6} />
    </>
  ),
  council: (
    <>
      <circle cx="16" cy="15" r="9" {...line} />
      <path d="M12 15l3 3 5-6" {...line} />
      <path d="M11 23l-2 6 7-3 7 3-2-6" {...line} strokeWidth={2} />
    </>
  ),
  more: (
    <>
      <circle cx="8" cy="16" r="2.6" fill="currentColor" />
      <circle cx="16" cy="16" r="2.6" fill="currentColor" />
      <circle cx="24" cy="16" r="2.6" fill="currentColor" />
    </>
  ),
  region: (
    <>
      <path d="M4 8l8-3 8 3 8-3v19l-8 3-8-3-8 3z" {...line} strokeWidth={2} />
      <path d="M12 5v19M20 8v19" {...line} strokeWidth={2} />
    </>
  ),
  banner: (
    <>
      <path d="M9 4v25" {...line} />
      <path d="M9 6h14v12l-7-3-7 3" {...line} />
    </>
  ),
  plus: <path d="M16 8v16M8 16h16" {...line} strokeWidth={2.8} />,
  minus: <path d="M8 16h16" {...line} strokeWidth={2.8} />,
  home: (
    <>
      <circle cx="16" cy="16" r="9" {...line} />
      <circle cx="16" cy="16" r="2.5" fill="currentColor" />
      <path d="M16 3v5M16 24v5M3 16h5M24 16h5" {...line} />
    </>
  ),
  whole: <path d="M5 12V5h7M27 12V5h-7M5 20v7h7M27 20v7h-7" {...line} />,
  close: <path d="M9 9l14 14M23 9L9 23" {...line} strokeWidth={2.6} />,
  dove: <path d="M5 18c5 0 7-3 9-7 2 4 6 6 13 5-3 5-8 8-14 8-3 0-6-2-8-6z" fill="currentColor" />,
  fire: (
    <path
      d="M16 4c1 5 7 7 7 14a7 7 0 0 1-14 0c0-4 2-6 4-8 0 3 1 4 3 5-1-4 0-8 0-11z"
      fill="currentColor"
    />
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof SYMBOL;

/** An interface icon; line icons take the current text colour. */
export function Icon({ name, size = 24, title }: { name: IconName; size?: number; title?: string }) {
  return (
    <Svg size={size} title={title}>
      {SYMBOL[name]}
    </Svg>
  );
}
