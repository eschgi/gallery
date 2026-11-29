// A QR code, drawn as one SVG path from lean-qr's modules: black on white whatever the theme, as a camera reads it best,
// with the quiet zone of four modules the standard asks for.

import { generate } from "lean-qr";
import { useMemo } from "react";

const QUIET = 4;

export function QrCode({ text, label }: { text: string; label: string }) {
  const { path, modules } = useMemo(() => {
    const code = generate(text);
    let d = "";
    for (let y = 0; y < code.size; y += 1) {
      for (let x = 0; x < code.size; x += 1) {
        if (code.get(x, y)) {
          d += `M${x + QUIET} ${y + QUIET}h1v1h-1z`;
        }
      }
    }
    return { path: d, modules: code.size + QUIET * 2 };
  }, [text]);
  return (
    <svg className="qr-code" viewBox={`0 0 ${modules} ${modules}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={modules} height={modules} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}
