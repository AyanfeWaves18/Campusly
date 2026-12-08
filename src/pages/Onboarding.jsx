import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Footer from "../components/Footer.jsx";
import Logo from "../components/Logo.jsx";
import { useToast } from "../components/Toast.jsx";
import { supabase } from "../lib/supabase.js";
import { completeMyProfile, syncUser } from "../lib/auth.js";
import { checkInvite, getRequireInvite, normCode } from "../lib/codes.js";
import { load, save, setLoggedIn } from "../utils/storage.js";
import DeptPicker, { DeptMulti } from "../components/DeptPicker.jsx";
import UniPicker from "../components/UniPicker.jsx";
import { markNewSignup } from "../components/Tour.jsx";
import { allDepartments, departmentsFor } from "../utils/departments.js";
import {
  levels,
  genders,
  interestedInOptions,
  lookingForOptions,
  interestsList,
} from "../utils/options.js";
import "./Auth.css";

const digits = (s) => (s || "").replace(/\D/g, "");

function Chip({ on, onClick, children }) {
  return (
    <button type="button" className={`au-chip ${on ? "on" : ""}`} onClick={onClick}>
      {children}
    </button>
  );
}

export default function Onboarding() {
  const navigate = useNavigate();
  const toast = useToast();
  const saved = load("uni", "");

  // True when the person already ticked the 18+ box on the Create account page
  const alreadyConfirmed = load("adult_pending", false) === true;

  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [agree, setAgree] = useState(alreadyConfirmed);
  const [needCode, setNeedCode] = useState(false);
  useEffect(() => {
    getRequireInvite().then(setNeedCode);
  }, []);
  const [showUni, setShowUni] = useState(false);
  const [invite, setInvite] = useState(() => normCode(load("invite_code", "")));
  const [form, setForm] = useState({
    name: "",
    uni: saved || "",
    phone: "",
    gender: "",
    department: "",
    level: "",
    interestedIn: "",
    lookingFor: "",
    deptPrefs: ["Any department"],
    interests: [],
    bio: "",
  });

  // Only signed-in people with an unfinished profile belong here
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!data.session) {
        navigate("/login", { replace: true });
        return;
      }
      const user = await syncUser();
      if (cancelled) return;
      if (user?.department) {
        navigate("/feed", { replace: true });
        return;
      }
      const meta = data.session.user.user_metadata || {};
      setForm((f) => ({ ...f, name: user?.name || meta.full_name || meta.name || "" }));
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  function update(e) {
    setForm({ ...form, [e.target.name]: e.target.value });
    setError("");
  }
  function setField(field, value) {
    setForm({ ...form, [field]: value });
    setError("");
  }
  function toggleInterest(item) {
    const has = form.interests.includes(item);
    setField("interests", has ? form.interests.filter((i) => i !== item) : [...form.interests, item]);
  }
  // Each school has its own departments, so a new school clears a course that doesn't exist there
  function chooseUni(name) {
    const list = departmentsFor(name);
    save("uni", name);
    setShowUni(false);
    setForm({
      ...form,
      uni: name,
      department: list.includes(form.department) ? form.department : "",
    });
    setError("");
  }

  async function submit(e) {
    e.preventDefault();
    if (!form.name.trim()) return setError("Enter your name.");
    if (!form.uni) return setError("Choose your university.");
    if (digits(form.phone).length < 10) return setError("Enter a valid phone number.");
    if (!form.gender || !form.department || !form.level || !form.interestedIn || !form.lookingFor) {
      return setError("Fill in your gender, department, level, and what you're looking for.");
    }
    if (form.interests.length === 0) return setError("Pick at least one interest.");
    if (needCode && !invite) {
      return setError("An invite code is needed to join right now. Ask a friend for theirs.");
    }
    if (invite && !(await checkInvite(invite))) {
      return setError("We couldn't find that invite code. Check it, or clear the box to continue without one.");
    }
    if (!agree) {
      return setError("Please confirm you're 18 or older and accept the Terms and Privacy Policy.");
    }

    setBusy(true);
    setError("");
    const res = await completeMyProfile({ ...form, adult: agree, invite });
    setBusy(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    save("adult_pending", false);
    save("invite_code", "");
        markNewSignup();
    toast("Welcome to Campusly!");
    toast("Welcome to Campusly!");
    navigate("/feed", { replace: true });
  }

  async function useAnotherAccount() {
    await supabase.auth.signOut();
    setLoggedIn(false);
    save("uni", "");
    save("adult_pending", false);
    navigate("/login", { replace: true });
  }

  if (!ready) {
    return (
      <div className="au-page">
        <main className="au">
          <p className="au-sub">Loading...</p>
        </main>
      </div>
    );
  }

  return (
    <div className="au-page">
      <main className="au">
        <div className="au-logo"><Logo size={38} /></div>

        <div className="au-card">
          <form onSubmit={submit}>
            <h1>Finish your profile</h1>
            <p className="au-sub">One last step. This is what people see on your profile.</p>

            <label>Full name</label>
            <input name="name" placeholder="John Doe" value={form.name} onChange={update} />

            <label htmlFor="au-uni">University</label>
            <input
              id="au-uni"
              readOnly
              value={form.uni}
              placeholder="Choose your university"
              aria-expanded={showUni}
              style={{ cursor: "pointer" }}
              onClick={() => setShowUni(!showUni)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setShowUni(!showUni);
                }
              }}
            />
            {showUni && (
              <div className="au-uni-box">
                <UniPicker onPick={chooseUni} />
              </div>
            )}

            <label>Phone number</label>
            <input name="phone" type="tel" placeholder="0801 234 5678" value={form.phone} onChange={update} />

            <label>Gender</label>
            <div className="au-chips">
              {genders.map((x) => (
                <Chip key={x} on={form.gender === x} onClick={() => setField("gender", x)}>{x}</Chip>
              ))}
            </div>

            <label htmlFor="au-dept">Department</label>
            <DeptPicker
              id="au-dept"
              options={departmentsFor(form.uni)}
              value={form.department}
              onChange={(d) => setField("department", d)}
            />

            <label>Level</label>
            <select name="level" value={form.level} onChange={update}>
              <option value="">Choose your level</option>
              {levels.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>

            <label>Interested in</label>
            <div className="au-chips">
              {interestedInOptions.map((o) => (
                <Chip key={o} on={form.interestedIn === o} onClick={() => setField("interestedIn", o)}>{o}</Chip>
              ))}
            </div>

            <label>Looking for</label>
            <div className="au-chips">
              {lookingForOptions.map((o) => (
                <Chip key={o} on={form.lookingFor === o} onClick={() => setField("lookingFor", o)}>{o}</Chip>
              ))}
            </div>

            <label>Departments you'd like to meet</label>
            <DeptMulti
              options={allDepartments()}
              value={form.deptPrefs}
              onChange={(v) => setField("deptPrefs", v)}
            />

            <label>Your interests</label>
            <div className="au-chips">
              {interestsList.map((i) => (
                <Chip key={i} on={form.interests.includes(i)} onClick={() => toggleInterest(i)}>{i}</Chip>
              ))}
            </div>

            <label>Short bio (optional)</label>
            <textarea
              name="bio"
              rows="3"
              maxLength="160"
              placeholder="Tell people a bit about yourself"
              value={form.bio}
              onChange={update}
            />

            <label>{needCode ? "Invite code (required)" : "Invite code (optional)"}</label>
            <input
              placeholder="ABCD-1234"
              autoCapitalize="characters"
              autoComplete="off"
              value={invite}
              onChange={(e) => { setInvite(normCode(e.target.value)); setError(""); }}
            />
            <p style={{ color: "var(--muted)", fontSize: "0.85rem", margin: "-6px 0 14px" }}>
              Got a code from a friend? Enter it here. You can leave this empty. Ask the person who told you about it.
            </p>

            {/* Only shown if they didn't tick it on the Create account page */}
            {!alreadyConfirmed && (
              <label className="au-agree">
                <input
                  type="checkbox"
                  checked={agree}
                  onChange={(e) => { setAgree(e.target.checked); setError(""); }}
                />
                <span>
                  I'm 18 or older, and I agree to the{" "}
                  <a href="/terms" target="_blank" rel="noreferrer">Terms</a> and{" "}
                  <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.
                </span>
              </label>
            )}

            {error && <div className="au-error">{error}</div>}
            <button type="submit" className="au-btn" disabled={busy}>
              {busy ? "Saving..." : "Finish"}
            </button>

            <button type="button" className="au-link" onClick={useAnotherAccount}>
              Use a different account
            </button>
          </form>
        </div>
      </main>

      <Footer />
    </div>
  );
}