import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AppLayout from "../components/AppLayout.jsx";
import Avatar from "../components/Avatar.jsx";
import CalendarSheet from "../components/CalendarSheet.jsx";
import DeptPicker, { DeptMulti } from "../components/DeptPicker.jsx";
import Lightbox from "../components/Lightbox.jsx";
import UserPosts from "../components/UserPosts.jsx";
import { ReplayProfileCard } from "../components/Replay.jsx";
import { XIcon } from "../components/Icons.jsx";
import { useToast } from "../components/Toast.jsx";
import { getUser } from "../utils/storage.js";
import { completeness, formatWhen } from "../utils/data.js";
import { fetchMyGoingEvents } from "../lib/events.js";
import { fetchCompanions } from "../lib/invites.js";
import { allDepartments, departmentsFor } from "../utils/departments.js";
import {
  levels,
  interestsList,
  promptQuestions,
  interestedInOptions,
  lookingForOptions,
} from "../utils/options.js";
import { saveProfileToCloud } from "../lib/profile.js";
import { isOffline, useOnReconnect, useOnline } from "../lib/online.js";
import { addPhoto, loadPhotoUrls, removePhoto as removePhotoFromCloud, MAX_PHOTOS } from "../lib/photos.js";
import "./Inner.css";

const ANY = "Any department";

export default function Profile() {
  const toast = useToast();
  const [user, setUser] = useState(() => getUser() || {});
  const [draft, setDraft] = useState(user);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [urls, setUrls] = useState({});
  const [viewIndex, setViewIndex] = useState(null);
  const [calEvent, setCalEvent] = useState(null);
  const [focusOn, setFocusOn] = useState(null); // "bio" | "prompt" | "interests"
  const fileRef = useRef(null);

  // Photos are stored in the cloud as file paths. Old on-device test photos are ignored.
  const paths = (user.photos || []).filter((p) => typeof p === "string" && !p.startsWith("data:"));

  const { pct, items } = completeness(user);
  const [myEvents, setMyEvents] = useState([]);
  const [eventsReady, setEventsReady] = useState(false);
  const [withNames, setWithNames] = useState({});
  const online = useOnline();
  // With no connection, "Nothing yet" would be wrong, so the list stays on "Loading" until it can be asked
  function loadGoing() {
    fetchMyGoingEvents().then((res) => {
      if (isOffline()) return;
      setMyEvents(res.events || []);
      setEventsReady(true);
    });
    fetchCompanions().then((res) => {
      if (!isOffline()) setWithNames(res.map || {});
    });
  }
  useEffect(() => {
    loadGoing();
  }, []);
  useOnReconnect(loadGoing);

  // The photo bucket is private, so ask for temporary viewing links
  useEffect(() => {
    let cancelled = false;
    loadPhotoUrls(paths).then((map) => {
      if (!cancelled) setUrls(map);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paths.join("|"), online]);

  // After the editor opens from a checklist item, scroll to the right spot and focus it
  useEffect(() => {
    if (!editing || !focusOn) return;
    const el = document.getElementById(`pf-${focusOn}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") el.focus({ preventScroll: true });
    }
    setFocusOn(null);
  }, [editing, focusOn]);

  function change(e) {
    setDraft({ ...draft, [e.target.name]: e.target.value });
  }
  function setPrompt(q, value) {
    setDraft({ ...draft, prompts: { ...draft.prompts, [q]: value } });
  }
  function toggleInterest(i) {
    const has = draft.interests?.includes(i);
    setDraft({
      ...draft,
      interests: has ? draft.interests.filter((x) => x !== i) : [...(draft.interests || []), i],
    });
  }

  // The departments you'd like to meet. With none chosen it means "Any department".
  const prefs = draft.deptPrefs?.length ? draft.deptPrefs : [ANY];

  // Your own department comes from your school's list. The ones you'd like to meet come from every school.
  const deptOptions = departmentsFor(user.uni);

  // Opens the editor (if it isn't open already) and points at one part of it
  function startEdit(focus) {
    if (!editing) {
      setDraft(user);
      setEditing(true);
    }
    setFocusOn(focus);
  }

  // Tapping an unfinished checklist item takes you straight to where you finish it
  function doItem(item) {
    if (item.done) return;
    if (item.id === "photo") {
      document.getElementById("pf-photos")?.scrollIntoView({ behavior: "smooth", block: "start" });
      fileRef.current?.click();
    } else if (item.id === "bio") {
      startEdit("bio");
    } else if (item.id === "prompt") {
      startEdit("prompt");
    } else if (item.id === "interests") {
      startEdit("interests");
    }
  }

  async function saveProfile() {
    if (!draft.name?.trim()) {
      toast("Your name can't be empty", "err");
      return;
    }
    if (!draft.interestedIn || !draft.lookingFor) {
      toast("Choose who you're interested in and what you're looking for", "err");
      return;
    }
    setSaving(true);
    const { error } = await saveProfileToCloud({
      name: draft.name,
      department: draft.department,
      level: draft.level,
      interestedIn: draft.interestedIn,
      lookingFor: draft.lookingFor,
      bio: draft.bio || "",
      interests: draft.interests || [],
      prompts: draft.prompts || {},
      deptPrefs: prefs,
    });
    setSaving(false);
    if (error) {
      toast(error, "err");
      return;
    }
    setUser(getUser());
    setEditing(false);
    toast("Profile saved");
  }

  async function onPhoto(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploading) return;
    setUploading(true);
    const { error } = await addPhoto(file);
    setUploading(false);
    if (error) {
      toast(error, "err");
      return;
    }
    setUser(getUser());
    toast("Photo added");
  }

  async function removePhoto(i) {
    if (!window.confirm("Remove this photo?")) return;
    const { error } = await removePhotoFromCloud(paths[i]);
    if (error) {
      toast(error, "err");
      return;
    }
    setUser(getUser());
    setViewIndex(null);
    toast("Photo removed");
  }

  const answered = Object.entries(user.prompts || {}).filter(([, a]) => a);
  // The first icebreaker that isn't answered yet is the one we point at
  const firstOpenPrompt = promptQuestions.find((q) => !draft.prompts?.[q]) || promptQuestions[0];

  return (
    <AppLayout>
      <div className="in-wrap">
        <div className="in-card">
          <div style={{ display: "flex", justifyContent: "center", marginBottom: 12 }}>
            <Avatar photo={urls[paths[0]]} name={user.name} size={92} />
          </div>

          {!editing ? (
            <>
              <div className="in-name">
                {user.name}
                {user.verified && <i className="ti ti-rosette-discount-check vb" title="Verified"></i>}
              </div>
              <div className="in-sub">{user.department} · {user.level}</div>

              {answered.map(([q, a]) => (
                <div className="in-row" key={q}><span>{q}</span><span>{a}</span></div>
              ))}
              <div className="in-row"><span>Campus</span><span>{user.uni}</span></div>
              <div className="in-row"><span>Gender</span><span>{user.gender}</span></div>
              <div className="in-row"><span>Interested in</span><span>{user.interestedIn}</span></div>
              <div className="in-row"><span>Looking for</span><span>{user.lookingFor}</span></div>
              <div className="in-row"><span>Meeting from</span><span>{user.deptPrefs?.join(", ")}</span></div>
              <div className="in-row">
                <span>Interests</span>
                <span className="in-tags">{user.interests?.map((i) => <span key={i}>{i}</span>)}</span>
              </div>
              {user.bio && <div className="in-row"><span>Bio</span><span>{user.bio}</span></div>}

              <div className="in-btns" style={{ marginTop: 16 }}>
                <button className="in-btn" onClick={() => startEdit(null)}>Edit profile</button>
                <Link to="/settings" className="in-btn ghost">Account settings</Link>
              </div>
            </>
          ) : (
            <>
              <label>Full name</label>
              <input name="name" value={draft.name || ""} onChange={change} />

              <label htmlFor="pf-dept">Department</label>
              <DeptPicker
                id="pf-dept"
                options={deptOptions}
                value={draft.department || ""}
                onChange={(d) => setDraft({ ...draft, department: d })}
              />

              <label>Level</label>
              <select name="level" value={draft.level || ""} onChange={change}>
                {levels.map((l) => <option key={l}>{l}</option>)}
              </select>

              <label>Interested in</label>
              <div className="au-chips">
                {interestedInOptions.map((o) => (
                  <button
                    type="button"
                    key={o}
                    className={`au-chip ${draft.interestedIn === o ? "on" : ""}`}
                    onClick={() => setDraft({ ...draft, interestedIn: o })}
                  >
                    {o}
                  </button>
                ))}
              </div>

              <label>Looking for</label>
              <div className="au-chips">
                {lookingForOptions.map((o) => (
                  <button
                    type="button"
                    key={o}
                    className={`au-chip ${draft.lookingFor === o ? "on" : ""}`}
                    onClick={() => setDraft({ ...draft, lookingFor: o })}
                  >
                    {o}
                  </button>
                ))}
              </div>

              <label>Bio</label>
              <textarea id="pf-bio" name="bio" rows="3" maxLength="160" value={draft.bio || ""} onChange={change} />

              <label>Interests</label>
              <div className="au-chips" id="pf-interests">
                {interestsList.map((i) => (
                  <button
                    type="button"
                    key={i}
                    className={`au-chip ${draft.interests?.includes(i) ? "on" : ""}`}
                    onClick={() => toggleInterest(i)}
                  >
                    {i}
                  </button>
                ))}
              </div>

              <label>Departments you'd like to meet</label>
              <div id="pf-depts">
                <DeptMulti
                  options={allDepartments()}
                  value={prefs}
                  onChange={(v) => setDraft({ ...draft, deptPrefs: v })}
                />
              </div>

              <label>Icebreakers (answer any)</label>
              {promptQuestions.map((q) => (
                <div key={q}>
                  <small style={{ color: "var(--muted)" }}>{q}</small>
                  <input
                    id={q === firstOpenPrompt ? "pf-prompt" : undefined}
                    maxLength="80"
                    value={draft.prompts?.[q] || ""}
                    onChange={(e) => setPrompt(q, e.target.value)}
                  />
                </div>
              ))}

              <div className="in-btns">
                <button className="in-btn" onClick={saveProfile} disabled={saving}>
                  {saving ? "Saving..." : "Save changes"}
                </button>
                <button className="in-btn ghost" onClick={() => setEditing(false)} disabled={saving}>Cancel</button>
              </div>
            </>
          )}
        </div>

  <Link to="/promote" className="in-card" style={{ display: "flex", alignItems: "center", gap: 14, textDecoration: "none", color: "inherit" }}>
  <div style={{ width: 46, height: 46, borderRadius: 14, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: "1.4rem", background: "linear-gradient(135deg, var(--purple), var(--pink))" }}>
    <i className="ti ti-rocket"></i>
  </div>
  <div style={{ flex: 1 }}>
    <h2 style={{ margin: 0 }}>Promote</h2>
    <small style={{ color: "var(--muted)" }}>Boost your posts and track how they're doing</small>
  </div>
  <i className="ti ti-chevron-right" style={{ color: "var(--muted)" }}></i>
</Link>

        <div className="in-card" id="pf-photos">
          <h2>My photos</h2>
          <div className="ph-grid">
            {paths.map((p, i) => (
              <div className="ph-item" key={p}>
                {urls[p] ? (
                  <img src={urls[p]} alt={`Photo ${i + 1}`} onClick={() => setViewIndex(i)} />
                ) : (
                  <div className="sk" style={{ width: "100%", height: "100%" }}></div>
                )}
                <button className="ph-x" onClick={() => removePhoto(i)} aria-label="Remove photo">
                  <XIcon size={16} />
                </button>
              </div>
            ))}
            {paths.length < MAX_PHOTOS && (
              <label className="ph-add">
                <span style={{ fontSize: "1.6rem" }}>{uploading ? "..." : "+"}</span>
                {uploading ? "Uploading" : "Add photo"}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={onPhoto}
                  disabled={uploading}
                  hidden
                />
              </label>
            )}
          </div>
          <p className="ph-hint">
            Up to {MAX_PHOTOS} photos. JPG, PNG, WEBP or GIF, max 20 MB each. Tap a photo to view it. The
            first photo is your main one.
          </p>
        </div>

        <ReplayProfileCard />

        <div className="in-card">
          <h2>My posts</h2>
          <UserPosts userId={user.id} />
        </div>

        <div className="in-card">
          <h2>Events I'm going to</h2>
          {!eventsReady ? (
            <div className="sk sk-line w60"></div>
          ) : myEvents.length === 0 ? (
            <p>
              Nothing yet. <Link to="/events" style={{ color: "var(--pink)" }}>Browse events</Link>
            </p>
          ) : (
            myEvents.map((ev) => (
              <div className="in-row" key={ev.id}>
                <span style={{ color: "var(--text)" }}>
                  {ev.title}
                  <br />
                  <small style={{ color: "var(--muted)" }}>{formatWhen(ev.start)} · {ev.where}</small>
                  {withNames[ev.id] && (
                    <>
                      <br />
                      <small style={{ color: "var(--pink)" }}>Going with {withNames[ev.id].join(", ")}</small>
                    </>
                  )}
                </span>
                <button className="in-btn ghost" style={{ padding: "6px 14px" }} onClick={() => setCalEvent(ev)}>
                  Calendar
                </button>
              </div>
            ))
          )}
        </div>

        <div className="in-card">
          <h2>Profile completeness: {pct}%</h2>
          <div className="pb" style={{ marginBottom: 14 }}><span style={{ width: `${pct}%` }}></span></div>
          {pct < 100 && (
            <p style={{ color: "var(--muted)", fontSize: "0.85rem", margin: "-4px 0 8px" }}>
              Tap an item to finish it.
            </p>
          )}

          {items.map((i) => {
            if (i.done) {
              return (
                <div className="in-row" key={i.id}>
                  <span style={{ color: "var(--text)" }}>{i.label}</span>
                  <i className="ti ti-circle-check" style={{ color: "#1D9E75" }}></i>
                </div>
              );
            }
            if (i.id === "verify") {
              return (
                <div className="in-row" key={i.id}>
                  <span style={{ color: "var(--text)" }}>{i.label}</span>
                  <Link to="/verify" style={{ color: "var(--pink)" }}>Verify</Link>
                </div>
              );
            }
            return (
              <div
                className="in-row ck-tap"
                key={i.id}
                role="button"
                tabIndex={0}
                onClick={() => doItem(i)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    doItem(i);
                  }
                }}
              >
                <span style={{ color: "var(--text)" }}>{i.label}</span>
                <span className="ck-go">
                  {i.cta} <i className="ti ti-chevron-right"></i>
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {viewIndex !== null && urls[paths[viewIndex]] && (
        <Lightbox
          src={urls[paths[viewIndex]]}
          onClose={() => setViewIndex(null)}
          onRemove={() => removePhoto(viewIndex)}
        />
      )}
      {calEvent && <CalendarSheet ev={calEvent} onClose={() => setCalEvent(null)} />}
    </AppLayout>
  );
}