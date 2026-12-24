// One place for every page title and description (Google, WhatsApp, X and AI assistants read these).
// The app (SeoRoute.jsx) and the build step (scripts/seo-pages.mjs) both use this file.
//
// WHEN YOU BUY A DOMAIN: change SITE below (and the same address in index.html, public/sitemap.xml,
// public/robots.txt and public/llms.txt). Nothing else needs touching.

export const SITE = "https://campusly-psi.vercel.app";
export const BRAND = "Campusly";
export const DEFAULT_IMAGE = SITE + "/og-image.png";

// Pages anyone can find on Google. Titles stay under about 60 characters and descriptions under 160,
// so search results do not cut them off.
export const PUBLIC_PAGES = {
  "/": {
    title: "Campusly: Campus Dating App for University Students",
    description:
      "Campusly is a campus dating app for university students in Nigeria. Meet people on your campus and beyond, match, chat, share posts and stories, find events.",
    social:
      "Campusly is where university students meet, match and chat, on their own campus and across others.",
    about: "Campusly home page",
  },
  "/safety": {
    title: "Safety on Campusly: Reporting, Blocking and Moderation",
    description:
      "How reporting, blocking and moderation work on Campusly, plus safety tips for students meeting new people. Campusly is for adults aged 18 and over.",
    about: "Campusly safety page",
  },
  "/privacy": {
    title: "Privacy Policy | Campusly",
    description:
      "What data Campusly collects, why we keep it, who can see it, and how you can delete your account and your data at any time.",
    about: "Campusly privacy policy",
  },
  "/terms": {
    title: "Terms of Use | Campusly",
    description:
      "The rules for using Campusly: who can join (18 and over), what you can post, how reports and suspensions work, and what we expect from every student.",
    about: "Campusly terms of use",
  },
};

// Pages inside the app. They only need a tab title; Google is told to skip them.
const PRIVATE_TITLES = {
  "/login": "Log in",
  "/signup": "Create your account",
  "/forgot": "Forgot password",
  "/reset": "Reset password",
  "/verify": "Verify your account",
  "/welcome": "Welcome",
  "/confirm": "Confirm your age",
  "/suspended": "Account suspended",
  "/feed": "Feed",
  "/matches": "Matches",
  "/notifications": "Notifications",
  "/messages": "Messages",
  "/events": "Events",
  "/profile": "Your profile",
  "/settings": "Settings",
  "/admin": "Admin",
  "/wall": "The Wall",
};
const PRIVATE_PREFIXES = {
  "/user/": "Profile",
  "/chat/": "Chat",
  "/group/": "Group chat",
  "/join/": "Join a group",
};

export function cleanPath(pathname) {
  let p = String(pathname || "/").split("?")[0].split("#")[0];
  if (p.length > 1) p = p.replace(/\/+$/, "");
  return p || "/";
}

// Everything the head of the page needs for one address
export function seoFor(pathname) {
  const path = cleanPath(pathname);
  const pub = PUBLIC_PAGES[path];
  if (pub) {
    return {
      path,
      isPublic: true,
      title: pub.title,
      description: pub.description,
      social: pub.social || pub.description,
      robots: "index, follow, max-image-preview:large",
      canonical: SITE + (path === "/" ? "/" : path),
      about: pub.about,
    };
  }
  let name = PRIVATE_TITLES[path];
  if (!name) {
    const hit = Object.keys(PRIVATE_PREFIXES).find((p) => path.startsWith(p));
    if (hit) name = PRIVATE_PREFIXES[hit];
  }
  const home = PUBLIC_PAGES["/"];
  return {
    path,
    isPublic: false,
    title: (name || "Page not found") + " | " + BRAND,
    description: home.description,
    social: home.social,
    robots: "noindex, nofollow",
    // Private pages point search engines at the home page, so a stray link never becomes its own result
    canonical: SITE + "/",
    about: "",
  };
}