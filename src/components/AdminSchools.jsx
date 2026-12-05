import { useCallback, useEffect, useState } from "react";
import { useToast } from "./Toast.jsx";
import { supabase } from "../lib/supabase.js";
import { UNIVERSITIES } from "../utils/universities.js";
import { hasOwnList } from "../utils/departments.js";

const REFRESH_MS = 30000;
const plural = (n, word) => `${n} ${word}${Number(n) === 1 ? "" : "s"}`;
const clock = (d) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

// Every school the picker offers right now. The database leaves these out of the answer.
const pickerNames = () =>
  Object.values(UNIVERSITIES)
    .flat()
    .map((u) => u.name);

async function fetchCustomSchools() {
  const { data, error } = await supabase.rpc("admin_custom_schools", { listed: pickerNames() });
  if (error) return { error: "We couldn't load the school names.", rows: [] };
  return { rows: data || [] };
}

/* The Schools tab: schools people typed in because theirs wasn't in the picker.
   It checks again every 30 seconds while it is open, and when you come back to the page. */
export default function AdminSchools() {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetchCustomSchools();
    if (res.error) {
      setError(res.error);
    } else {
      setError("");
      setRows(res.rows);
      setUpdated(new Date());
    }
  }, []);

  useEffect(() => {
    load();
    const tick = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, REFRESH_MS);
    const back = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [load]);

  async function refresh() {
    setBusy(true);
    await load();
    setBusy(false);
  }

  async function copy(name) {
    try {
      await navigator.clipboard.writeText(name);
      toast("Copied");
    } catch {
      toast("Couldn't copy. Select the name and copy it.", "err");
    }
  }

  const total = (rows || []).reduce((n, r) => n + Number(r.people || 0), 0);

  return (
    <>
      <p className="pg-note">
        Schools people typed in because theirs wasn't in the picker. Add the busy ones to the picker.
        {updated ? ` Updated ${clock(updated)}.` : ""}{" "}
        <button type="button" className="ad-small" onClick={refresh} disabled={busy}>
          {busy ? "..." : "Refresh"}
        </button>
      </p>

      {error && rows === null ? (
        <div className="empty">
          <i className="ti ti-wifi-off"></i>
          <h3>Couldn't load</h3>
          <p>{error}</p>
          <a href="/admin" onClick={(e) => { e.preventDefault(); load(); }}>Try again</a>
        </div>
      ) : rows === null ? (
        <p className="pg-note">Loading...</p>
      ) : rows.length === 0 ? (
        <div className="empty">
          <i className="ti ti-school"></i>
          <h3>No typed-in schools</h3>
          <p>Everyone has picked their school from the list.</p>
        </div>
      ) : (
        <>
          <p className="pg-note">
            {plural(rows.length, "school")} · {plural(total, "person")}. Most people first.
          </p>
          {rows.map((r) => (
            <div className="row plain" key={r.school}>
              <div className="row-main">
                <b>{r.school}</b>
                <span style={{ whiteSpace: "normal" }}>
                  {plural(r.people, "person")}
                  {r.departments ? ` · ${r.departments}` : ""}
                </span>
                {r.spellings && (
                  <span style={{ whiteSpace: "normal" }}>Also typed as: {r.spellings}</span>
                )}
                <span>{hasOwnList(r.school) ? "Course list ready" : "No course list yet"}</span>
              </div>
              <button className="ad-small" onClick={() => copy(r.school)}>Copy</button>
            </div>
          ))}
        </>
      )}
    </>
  );
}