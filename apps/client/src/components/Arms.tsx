import { useId } from "react";
import { css, ordinaryShapes, type Arms } from "../heraldry.ts";

/** A heater shield in a 0..1 box: straight top, sides that curve in to a point at the bottom. */
const SHIELD = "M0 0 H1 V0.45 C1 0.78 0.78 0.92 0.5 1 C0.22 0.92 0 0.78 0 0.45 Z";

/** A house's coat of arms as a small shield (M8), e.g. beside its name. */
export function ArmsShield({ arms, size = 18, title }: { arms: Arms; size?: number; title?: string }) {
  const clip = useId();
  return (
    <svg
      width={size}
      height={size * 1.15}
      viewBox="-0.06 -0.06 1.12 1.12"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className="inline-block shrink-0 align-[-0.2em]"
    >
      <clipPath id={clip}>
        <path d={SHIELD} />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect x={0} y={0} width={1} height={1} fill={css(arms.field)} />
        {ordinaryShapes(arms.ordinary).map((poly, i) => (
          <polygon key={i} points={poly.map((p) => `${p.x},${p.y}`).join(" ")} fill={css(arms.charge)} />
        ))}
      </g>
      <path d={SHIELD} fill="none" stroke="var(--color-text)" strokeWidth={0.05} strokeLinejoin="round" />
    </svg>
  );
}
