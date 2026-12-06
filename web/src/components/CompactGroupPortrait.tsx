import type { ReactNode } from 'react';

export function CompactGroupPortrait({
  size,
  className,
  items,
  total,
  partial = false,
}: {
  size?: number;
  className: string;
  items: ReactNode[];
  total: number;
  partial?: boolean;
}) {
  const slots = total > 4 || total > items.length ? 3 : 4;
  const shown = items.slice(0, Math.min(total, slots));
  const remaining = total - shown.length;
  const label = partial ? '…' : '+' + remaining;
  const labelWidth = Math.max(24, label.length * 8);
  return (
    <span
      aria-hidden="true"
      className={`${className} compact-group-portrait`}
      data-count={shown.length + Number(remaining > 0)}
      style={size ? { width: size, height: size } : undefined}
    >
      {shown}
      {remaining > 0 && (
        <span className="compact-group-remainder">
          <svg viewBox={`0 0 ${labelWidth} 24`} focusable="false" aria-hidden="true">
            <text
              x={labelWidth / 2}
              y="12"
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={label.length > 2 ? 13 : 17}
            >
              {label}
            </text>
          </svg>
        </span>
      )}
    </span>
  );
}
