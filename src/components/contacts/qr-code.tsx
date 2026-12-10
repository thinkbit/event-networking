import { create } from "qrcode";

type Props = {
  /** What the QR encodes. */
  value: string;
  /** Screen-reader description of the image. */
  label: string;
  className?: string;
};

const QUIET_ZONE = 4; // modules of empty border the QR spec asks for

/**
 * A QR code as inline SVG, drawn from the module matrix (no HTML injected). Always dark on light,
 * whatever the theme, because scanners need the contrast: the `qr-ink` and `qr-paper` tokens have the
 * same value in light and dark mode on purpose. Server component: no JS is shipped.
 */
export function QrCode({ value, label, className }: Props) {
  const { size, data } = create(value, { errorCorrectionLevel: "M" }).modules;
  const total = size + QUIET_ZONE * 2;

  let path = "";
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (data[row * size + col]) path += `M${col + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`;
    }
  }

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${total} ${total}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={total} height={total} className="fill-qr-paper" />
      <path d={path} className="fill-qr-ink" />
    </svg>
  );
}
