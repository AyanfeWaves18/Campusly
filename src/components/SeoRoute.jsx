import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { seoFor, DEFAULT_IMAGE } from "../utils/seoData.mjs";

function setMeta(attr, key, value) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", value);
}

function setCanonical(href) {
  let el = document.head.querySelector('link[rel="canonical"]');
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

// Keeps the browser tab title, the Google description and the link-preview text right on every page.
// It only changes text in the page head. It reads nothing about the person using the app.
export default function SeoRoute() {
  const { pathname } = useLocation();
  useEffect(() => {
    const s = seoFor(pathname);
    document.title = s.title;
    setMeta("name", "description", s.description);
    setMeta("name", "robots", s.robots);
    setCanonical(s.canonical);
    setMeta("property", "og:title", s.title);
    setMeta("property", "og:description", s.social);
    setMeta("property", "og:url", s.canonical);
    setMeta("property", "og:image", DEFAULT_IMAGE);
    setMeta("name", "twitter:title", s.title);
    setMeta("name", "twitter:description", s.social);
    setMeta("name", "twitter:image", DEFAULT_IMAGE);
  }, [pathname]);
  return null;
}