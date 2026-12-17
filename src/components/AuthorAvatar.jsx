import { useEffect, useState } from "react";
import { knownPhoto, wantPhoto } from "../lib/authorPhotos.js";

// The round picture beside a post or a search result: their profile photo if they have one,
// otherwise the first letter of their name on the colour gradient.
export default function AuthorAvatar({ userId, name, gradient, as: Tag = "div" }) {
  const [url, setUrl] = useState(() => (userId ? knownPhoto(userId) || "" : ""));
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
    if (!userId) {
      setUrl("");
      return undefined;
    }
    let alive = true;
    wantPhoto(userId, (u) => {
      if (alive) setUrl(u);
    });
    return () => {
      alive = false;
    };
  }, [userId]);

  return (
    <Tag className="pt-av" style={{ background: gradient, overflow: "hidden" }}>
      {url && !broken ? (
        <img
          src={url}
          alt=""
          onError={() => setBroken(true)}
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
      ) : (
        name?.[0] || "?"
      )}
    </Tag>
  );
}