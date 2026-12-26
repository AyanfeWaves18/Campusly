import { XMAS_LOGOS, chooseXmasLogo, useXmasLogo, xmasWindowOpen } from "../lib/xmasLogo.js";
import "./XmasLogoCard.css";

// Shown in Settings only from 14 December to 5 January
export default function XmasLogoCard() {
  const current = useXmasLogo();
  if (!xmasWindowOpen()) return null;

  const options = [{ id: "", name: "Normal", src: "/favicon.svg" }, ...XMAS_LOGOS];

  return (
    <div className="in-card">
      <h2>Christmas logo</h2>
      <p className="xl-note">
        Dress up the Campusly logo for Christmas. It only changes on this device, and goes back to normal on 6 January.
      </p>
      <div className="xl-grid" role="radiogroup" aria-label="Christmas logo">
        {options.map((o) => {
          const on = (current ? current.id : "") === o.id;
          return (
            <button
              key={o.id || "normal"}
              type="button"
              role="radio"
              aria-checked={on}
              className={"xl-opt" + (on ? " on" : "")}
              onClick={() => chooseXmasLogo(o.id)}
            >
              <img src={o.src} alt="" width="64" height="64" />
              <span>{o.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}