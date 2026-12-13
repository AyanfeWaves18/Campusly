import { useEffect, useRef } from "react";

// Pop-ups (comments, photo viewer, menus...) close with the Esc key on a computer and with the
// back button on a phone, instead of leaving the page. Each open pop-up adds one history step.
// Only the top-most pop-up reacts, so stacked ones close one at a time.
const stack = []; // open pop-ups, last one is on top
let ignorePops = 0; // pop-ups that closed themselves also step history back, and we skip that echo
let seq = 0;

function onPop() {
  if (ignorePops > 0) {
    ignorePops--;
    return;
  }
  const top = stack.pop();
  if (top) {
    // A pop-up can refuse to close (a video is recording, a post is uploading): put its step back
    if (top.close() === false) {
      stack.push(top);
      window.history.pushState({ ...(window.history.state || {}), campuslyPopup: top.id }, "");
    }
    return;
  }
  // Landed on a step left behind by a pop-up we navigated away from: skip over it
  if (window.history.state && window.history.state.campuslyPopup) {
    window.history.back();
  }
}

function onKey(e) {
  if (e.key !== "Escape" || !stack.length) return;
  e.preventDefault();
  stack[stack.length - 1].close();
}

if (typeof window !== "undefined") {
  window.addEventListener("popstate", onPop);
  window.addEventListener("keydown", onKey);
}

// Call inside a pop-up: useBackClose(onClose). Pass active=false while it isn't showing.
// onClose can return false to say "not now".
export function useBackClose(onClose, active = true) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!active) return undefined;
    const entry = { id: `p${++seq}`, close: () => closeRef.current?.() };
    let pushed = false;
    // Slightly delayed so a quick open-and-close (or a dev double render) doesn't leave stray steps
    const t = setTimeout(() => {
      stack.push(entry);
      try {
        window.history.pushState({ ...(window.history.state || {}), campuslyPopup: entry.id }, "");
        pushed = true;
      } catch {
        stack.pop();
      }
    }, 0);

    return () => {
      clearTimeout(t);
      if (!pushed) return;
      const i = stack.indexOf(entry);
      if (i === -1) return; // closed by the back button, which already stepped history back
      stack.splice(i, 1);
      // Closed with the X or by tapping outside: remove our history step, unless the page moved on
      if (window.history.state && window.history.state.campuslyPopup === entry.id) {
        ignorePops++;
        window.history.back();
      }
    };
  }, [active]);
}