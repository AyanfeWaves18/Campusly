import { useEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import Footer from "./Footer.jsx";
import Logo from "./Logo.jsx";
import SharedPost from "./SharedPost.jsx";
import Tour, { tourPending } from "./Tour.jsx";
import { useToast } from "./Toast.jsx";
import { UnreadProvider, useUnread } from "./Unread.jsx";
import { checkReminders } from "../utils/reminders.js";
import { currentTheme, getUser, isLoggedIn, toggleTheme } from "../utils/storage.js";
import { supabase } from "../lib/supabase.js";
import { syncUser } from "../lib/auth.js";
import { fetchMyGoingEvents } from "../lib/events.js";
import { startPresence } from "../lib/presence.js";
import { useNotifCount } from "../lib/notifications.js";
import { slowNotice, watchConnection } from "../lib/slow.js";
import "./AppLayout.css";

const tabs = [
  { to: "/feed", icon: "ti-flame", label: "Feed" },
  { to: "/events", icon: "ti-calendar-event", label: "Events" },
  { to: "/matches", icon: "ti-heart", label: "Matches", badge: "likes" },
  { to: "/notifications", icon: "ti-bell", label: "Notifications", short: "Alerts", badge: "notifs" },
  { to: "/messages", icon: "ti-message", label: "Messages", badge: "chats" },
  { to: "/profile", icon: "ti-user", label: "Profile" },
];

// Messages: every unread message, personal chats and groups together. Matches: people who liked you that you haven't liked back.
function TabBadge({ kind }) {
  const { total, likedCount } = useUnread();
  const notifs = useNotifCount();
  const n = kind === "chats" ? total : kind === "notifs" ? notifs : likedCount;
  if (!n) return null;
  const what = kind === "chats" ? "unread messages" : kind === "notifs" ? "new notifications" : "new likes";
  return (
    <span className="tab-badge" aria-label={`${n} ${what}`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

export default function AppLayout({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  // A link like /feed?post=... (from a notification) opens that post on top of the page
  const linkedPost = (() => {
    const v = new URLSearchParams(location.search).get("post");
    return v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null;
  })();
  const [openPost, setOpenPost] = useState(null);
  // Take the post out of the address right away, so going back later doesn't open it again
  useEffect(() => {
    if (!linkedPost) return;
    setOpenPost(linkedPost);
    navigate(location.pathname, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedPost]);
  const toast = useToast();
  const [theme, setTheme] = useState(currentTheme());
  const [, setTick] = useState(0);
  const [showTour, setShowTour] = useState(false);
  const user = getUser();
  const ok = isLoggedIn() && user;
  // A new Google account has no department yet, so it must finish its profile first
  const needsWelcome = !!ok && !user.department;
  // Everyone confirms once that they are 18 or older
  const needsConfirm = !!ok && !needsWelcome && !user.adult;

  // If we aren't logged in yet, ask Supabase first. It may be about to restore a session,
  // for example right after coming back from Google or from the confirmation email.
  useEffect(() => {
    if (ok) return;
    let cancelled = false;
    supabase.auth.getSession().then(async ({ data }) => {
      if (cancelled) return;
      if (data.session && (await syncUser())) {
        setTick((t) => t + 1);
      } else {
        navigate("/login");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [ok, navigate]);

  useEffect(() => {
    if (needsWelcome) navigate("/welcome", { replace: true });
    else if (needsConfirm) navigate("/confirm", { replace: true });
  }, [needsWelcome, needsConfirm, navigate]);

  // Day-before reminders for the events you are going to
  useEffect(() => {
    if (!ok || needsWelcome || needsConfirm) return;
    let list = [];
    let stopped = false;

    const refresh = async () => {
      const res = await fetchMyGoingEvents();
      if (stopped) return;
      if (!res.error) list = res.events;
      checkReminders(toast, list);
    };

    refresh();
    const tick = setInterval(() => checkReminders(toast, list), 60000);
    const reload = setInterval(refresh, 10 * 60000);
    return () => {
      stopped = true;
      clearInterval(tick);
      clearInterval(reload);
    };
  }, [ok, needsWelcome, needsConfirm, toast]);

  // Tells people when the network is slow
  useEffect(() => {
    if (!ok || needsWelcome || needsConfirm) return;
    return watchConnection(() => slowNotice(toast));
  }, [ok, needsWelcome, needsConfirm, toast]);

  // Tells the database you're in the app, so people can see you as online (if you allow it)
  useEffect(() => {
    if (!ok || needsWelcome || needsConfirm) return;
    return startPresence();
  }, [ok, needsWelcome, needsConfirm]);

  // Only right after signing up: show the app tour once, after the page has settled
  useEffect(() => {
    if (!ok || needsWelcome || needsConfirm) return;
    if (!tourPending()) return;
    const t = setTimeout(() => setShowTour(true), 800);
    return () => clearTimeout(t);
  }, [ok, needsWelcome, needsConfirm]);

  // Lets Settings replay the tour ("Replay tour")
  useEffect(() => {
    const open = () => setShowTour(true);
    window.addEventListener("campusly:tour", open);
    return () => window.removeEventListener("campusly:tour", open);
  }, []);

  if (!ok || needsWelcome || needsConfirm) return null;

  return (
    <UnreadProvider>
      <div className="al">
        <header className="al-top">
          <Link to="/feed" className="al-logo"><Logo /></Link>
          <span className="al-uni">{user.uni}</span>

          <nav className="al-tabs">
            {tabs.map((t) => (
              <NavLink key={t.to} to={t.to} data-tour={t.label.toLowerCase()} className={({ isActive }) => (isActive ? "on" : "")}>
                {t.label}
                {t.badge && <TabBadge kind={t.badge} />}
              </NavLink>
            ))}
          </nav>

          <div className="al-icons">
            <button onClick={() => setTheme(toggleTheme())} aria-label="Switch light or dark mode">
              <i className={`ti ${theme === "dark" ? "ti-sun" : "ti-moon"}`}></i>
            </button>
            <Link to="/wall" data-tour="wall" aria-label="The Wall (anonymous messages)"><i className="ti ti-ghost"></i></Link>
            <Link to="/settings" data-tour="settings" aria-label="Account settings"><i className="ti ti-settings"></i></Link>
          </div>
        </header>

        <main className="al-main">{children}</main>
        <Footer />

        <nav className="bn">
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} data-tour={t.label.toLowerCase()} className={({ isActive }) => (isActive ? "on" : "")}>
              <i className={`ti ${t.icon}`}></i>
              {t.short || t.label}
              {t.badge && <TabBadge kind={t.badge} />}
            </NavLink>
          ))}
        </nav>

        {showTour && <Tour onClose={() => setShowTour(false)} />}
        {openPost && isLoggedIn() && <SharedPost key={openPost} id={openPost} bare onClose={() => setOpenPost(null)} />}
      </div>
    </UnreadProvider>
  );
}