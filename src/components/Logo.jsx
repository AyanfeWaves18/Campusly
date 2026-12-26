import { useXmasLogo } from "../lib/xmasLogo.js";

export default function Logo({ size = 30 }) {
  const xmas = useXmasLogo();
  // The Christmas logos have room around the icon for the decoration, so they are drawn a bit
  // bigger (and pulled back with a negative margin) to keep the icon itself the same size.
  const big = Math.round(size * 1.25);
  const style = xmas ? { width: big, height: big, margin: -Math.round((big - size) / 2) } : undefined;
  return (
    <span className="logo">
      <img src={xmas ? xmas.src : "/favicon.svg"} alt="" width={xmas ? big : size} height={xmas ? big : size} style={style} />
      <span>
        Campus<b>ly</b>
      </span>
    </span>
  );
}