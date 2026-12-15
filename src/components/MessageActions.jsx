import { useCallback, useRef } from "react";
import "./MessageActions.css";

// Swipe a message sideways to reply (right on theirs, left on yours feels natural, but both work). Press and hold it on a phone, or right-click it on a computer,
// to get Reply, Copy and Edit. Works on text, photos, videos and voice notes, yours and theirs.
const HOLD_MS = 450; // how long a finger has to stay down
const MOVE = 10; // moving further than this means scrolling, not holding
const TRIGGER = 40; // how far a swipe must go before letting go counts as a reply
const MAX = 80;
// Things inside a message that must keep working on their own (typing, sliders, links, audio bars)
const OWN_TOUCH = "a, input, textarea, audio, select, [role=slider]";

// dx is how far it has moved (always positive); left says which way
function paint(el, dx, ready, left) {
  el.style.transition = "none";
  el.style.transform = dx ? `translateX(${left ? -dx : dx}px)` : "";
  el.style.setProperty("--sw", `${dx}px`);
  el.classList.toggle("sw-ready", ready);
  el.classList.toggle("sw-left", left);
}

function release(el) {
  el.classList.remove("sw-drag", "sw-ready", "sw-left");
  el.style.transition = "transform 0.18s ease";
  el.style.transform = "";
  el.style.setProperty("--sw", "0px");
  setTimeout(() => {
    el.style.transition = "";
  }, 220);
}

const NO_SELECT = { WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none" };
const hasMouse = () => !!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;

// ---------- The small menu ----------
let openMenu = null;

function closeMenu() {
  if (openMenu) {
    openMenu();
    openMenu = null;
  }
}

function showMenu(x, y, items, touch) {
  closeMenu();
  const box = document.createElement("div");
  box.className = `rp-menu ${touch ? "touch" : ""}`;
  box.setAttribute("role", "menu");
  items.forEach((item) => {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "menuitem");
    const icon = document.createElement("i");
    icon.className = `ti ${item.icon}`;
    b.appendChild(icon);
    b.appendChild(document.createTextNode(item.label));
    b.addEventListener("click", () => {
      closeMenu();
      item.run();
    });
    box.appendChild(b);
  });
  document.body.appendChild(box);

  // Keep it inside the window. On a phone it sits above the finger so the finger doesn't cover it.
  const r = box.getBoundingClientRect();
  const left = Math.max(8, Math.min(x - (touch ? r.width / 2 : 0), window.innerWidth - r.width - 8));
  let top = touch ? y - r.height - 18 : y;
  if (touch && top < 8) top = y + 18;
  box.style.left = `${left}px`;
  box.style.top = `${Math.max(8, Math.min(top, window.innerHeight - r.height - 8))}px`;

  const openedAt = Date.now();
  const onDown = (e) => {
    if (touch && Date.now() - openedAt < 400) return; // the finger that opened it is still lifting
    if (!box.contains(e.target)) closeMenu();
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation(); // closes the menu only, not the chat behind it
      closeMenu();
    }
  };
  const onAway = () => closeMenu();
  document.addEventListener("pointerdown", onDown, true);
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("scroll", onAway, true);
  document.addEventListener("wheel", onAway, true);
  window.addEventListener("resize", onAway);
  window.addEventListener("blur", onAway);

  openMenu = () => {
    document.removeEventListener("pointerdown", onDown, true);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("scroll", onAway, true);
    document.removeEventListener("wheel", onAway, true);
    window.removeEventListener("resize", onAway);
    window.removeEventListener("blur", onAway);
    box.remove();
  };
  if (!touch) box.querySelector("button")?.focus();
}

function copyText(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  return new Promise((resolve, reject) => {
    const t = document.createElement("textarea");
    t.value = text;
    t.style.cssText = "position:fixed;opacity:0";
    document.body.appendChild(t);
    t.select();
    try {
      document.execCommand("copy") ? resolve() : reject();
    } catch (err) {
      reject(err);
    } finally {
      t.remove();
    }
  });
}

// const bindMessage = useMessageActions({ onReply, onEdit, canEdit, canCopy, onCopied });
// <div {...bindMessage(message, enabled)}>
export function useMessageActions(handlers) {
  const h = useRef(handlers);
  h.current = handlers;
  const hold = useRef(null);
  const swipe = useRef(null);
  const menuAt = useRef(0); // when the hold menu last opened, so the lift of the finger isn't read as a tap

  const cancel = () => {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  };

  const itemsFor = (m) => {
    const x = h.current;
    const items = [];
    if (x.onReply) items.push({ label: "Reply", icon: "ti-arrow-back-up", run: () => x.onReply(m) });
    if (x.canCopy?.(m)) {
      items.push({
        label: "Copy",
        icon: "ti-copy",
        run: () => copyText(m.body).then(() => x.onCopied?.(), () => {}),
      });
    }
    if (x.canEdit?.(m)) items.push({ label: "Edit", icon: "ti-pencil", run: () => x.onEdit?.(m) });
    return items;
  };

  return useCallback((m, enabled = true) => {
    if (!enabled) return {};
    return {
      style: hasMouse() ? undefined : NO_SELECT,
      onContextMenu(e) {
        if (e.target.closest && e.target.closest("a, input, textarea, audio")) return;
        if (Date.now() - menuAt.current < 600) {
          e.preventDefault();
          return;
        }
        const ptr = e.nativeEvent?.pointerType;
        // Phone: the press-and-hold below opens our menu, so keep the phone's own one away
        if (ptr === "touch" || ptr === "pen" || !hasMouse()) {
          e.preventDefault();
          return;
        }
        // Text is selected: let the normal menu appear so it can be copied
        if (window.getSelection?.()?.toString()) return;
        e.preventDefault();
        const items = itemsFor(m);
        if (items.length) showMenu(e.clientX, e.clientY, items, false);
      },
      // A tap that ends a press-and-hold or a swipe must not also press a button inside the message
      onClickCapture(e) {
        if (Date.now() - menuAt.current < 600 || swipe.current?.done) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      onPointerDown(e) {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        if (e.target.closest && e.target.closest(OWN_TOUCH)) return;
        cancel();
        const x = e.clientX;
        const y = e.clientY;
        swipe.current = { el: e.currentTarget, m, x, y, pid: e.pointerId, locked: false, eff: 0, hit: false, done: false };
        if (e.pointerType === "mouse") return; // a mouse right-clicks instead of holding
        hold.current = {
          x,
          y,
          pid: e.pointerId,
          timer: setTimeout(() => {
            hold.current = null;
            swipe.current = null;
            const items = itemsFor(m);
            if (!items.length) return;
            menuAt.current = Date.now();
            navigator.vibrate?.(15);
            window.getSelection?.()?.removeAllRanges();
            showMenu(x, y, items, true);
          }, HOLD_MS),
        };
      },
      onPointerMove(e) {
        const h = hold.current;
        if (h && h.pid === e.pointerId) {
          if (Math.abs(e.clientX - h.x) > MOVE || Math.abs(e.clientY - h.y) > MOVE) cancel();
        }
        const s = swipe.current;
        if (!s || s.pid !== e.pointerId) return;
        const dx = e.clientX - s.x;
        const dy = e.clientY - s.y;
        if (!s.locked) {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
          // Only a clear sideways move starts a swipe. Anything else is scrolling.
          if (Math.abs(dx) > Math.abs(dy) * 1.5) {
            s.locked = true;
            s.left = dx < 0;
            cancel();
            try {
              s.el.setPointerCapture(e.pointerId);
            } catch {
              /* not every browser allows it */
            }
            s.el.classList.add("sw-drag");
            window.getSelection?.()?.removeAllRanges();
          } else {
            swipe.current = null;
            return;
          }
        }
        s.eff = Math.max(0, Math.min(MAX, (s.left ? -dx : dx) * 0.7));
        const ready = s.eff >= TRIGGER;
        if (ready && !s.hit) navigator.vibrate?.(12);
        s.hit = ready;
        paint(s.el, s.eff, ready, s.left);
      },
      onPointerUp(e) {
        cancel();
        const s = swipe.current;
        if (!s || s.pid !== e.pointerId) return;
        if (!s.locked) {
          swipe.current = null;
          return;
        }
        release(s.el);
        s.done = true;
        setTimeout(() => {
          if (swipe.current === s) swipe.current = null;
        }, 400);
        if (s.eff >= TRIGGER) h.current.onReply?.(s.m);
      },
      onPointerCancel(e) {
        cancel();
        const s = swipe.current;
        if (!s || s.pid !== e.pointerId) return;
        swipe.current = null;
        if (s.locked) release(s.el);
      },
    };
  }, []);
}

// Above the typing box while you are changing a message you sent
export function EditBar({ text, onCancel }) {
  return (
    <div className="rp-bar">
      <div className="rp-bar-main">
        <b>Editing message</b>
        <span>{text}</span>
      </div>
      <button type="button" className="rp-x" aria-label="Cancel editing" onClick={onCancel}>
        <i className="ti ti-x"></i>
      </button>
    </div>
  );
}

// Messages can be changed for 15 minutes after they are sent
export const EDIT_MINUTES = 15;
export function withinEditTime(ts) {
  return Date.now() - new Date(ts).getTime() < EDIT_MINUTES * 60 * 1000;
}