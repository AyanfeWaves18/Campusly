import { useEffect, useState } from "react";
import { supabase } from "./supabase.js";

// Your notifications: likes, comments, replies and tags around your posts
export async function fetchNotifications(before = null, limit = 30) {
  const { data, error } = await supabase.rpc("my_notifications", { p_before: before, p_limit: limit });
  if (error) return { error: "We couldn't load your notifications. Please try again." };
  return { items: data || [] };
}

export async function fetchNotificationCount() {
  const { data, error } = await supabase.rpc("my_notification_count");
  if (error) return { error: true };
  return { count: Number(data) || 0 };
}

// Marks some (or, with nothing passed, all) as seen
export async function markNotificationsRead(ids = null) {
  const { error } = await supabase.rpc("mark_notifications_read", { p_ids: ids });
  return error ? { error: true } : {};
}

// ---- The number on the menu: one shared counter, refreshed every minute and when you come back to the app ----
let count = 0;
const subs = new Set();
let timer = null;

async function refresh() {
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
  const res = await fetchNotificationCount();
  if (res.error) return;
  count = res.count;
  subs.forEach((fn) => fn(count));
}

// Tell the menu to check again (after you read your notifications)
export function refreshNotifCount() {
  refresh();
}

export function useNotifCount() {
  const [n, setN] = useState(count);
  useEffect(() => {
    subs.add(setN);
    setN(count);
    if (subs.size === 1) {
      refresh();
      timer = setInterval(refresh, 60000);
      document.addEventListener("visibilitychange", refresh);
    }
    return () => {
      subs.delete(setN);
      if (subs.size === 0) {
        clearInterval(timer);
        document.removeEventListener("visibilitychange", refresh);
      }
    };
  }, []);
  return n;
}