// Draws the shareable picture of someone's year, from their own numbers. No AI, just canvas.
import { postUrl } from "./posts.js";

const W = 1080;
const H = 1920;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const n = (x) => Number(x) || 0;
const fmt = (x) => n(x).toLocaleString("en");

// What can fill the four tiles, in the order we'd rather show them
const TILES = [
  ["likes_received", "likes received"],
  ["matches", "matches"],
  ["messages_sent", "messages sent"],
  ["posts", "posts shared"],
  ["events_went", "events attended"],
  ["post_likes", "likes on posts"],
  ["comments_written", "comments written"],
  ["likes_sent", "likes sent"],
];

export function tilesFor(stats) {
  return TILES.filter(([k]) => n(stats[k]) > 0)
    .slice(0, 4)
    .map(([k, label]) => ({ value: fmt(stats[k]), label: n(stats[k]) === 1 ? singular(label) : label }));
}

function singular(label) {
  return label
    .replace("likes", "like")
    .replace("matches", "match")
    .replace("messages", "message")
    .replace("posts", "post")
    .replace("events", "event")
    .replace("comments", "comment");
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Shrinks the text until it fits the width
function fit(ctx, text, weight, size, maxW) {
  let s = size;
  ctx.font = `${weight} ${s}px ${FONT}`;
  while (ctx.measureText(text).width > maxW && s > 20) {
    s -= 2;
    ctx.font = `${weight} ${s}px ${FONT}`;
  }
  return s;
}

function loadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
    setTimeout(() => resolve(null), 6000);
  });
}

// Fills a rounded box with a picture, cropped to fit
function drawCover(ctx, img, x, y, w, h, r) {
  ctx.save();
  roundRect(ctx, x, y, w, h, r);
  ctx.clip();
  const k = Math.max(w / img.width, h / img.height);
  const dw = img.width * k;
  const dh = img.height * k;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}

/**
 * stats: what year_replay() returned. opts: { name, badges: [titles], topImage: HTMLImageElement|null, site }
 * Draws onto ctx (W x H). Exported on its own so it can be tested without a network.
 */
export function drawReplay(ctx, stats, opts = {}) {
  const year = n(stats.year);
  const tiles = tilesFor(stats);
  const name = (opts.name || "").trim();
  const top = opts.topImage && n(stats.top_post?.likes) > 0 ? opts.topImage : null;
  const badges = (opts.badges || []).slice(0, top ? 3 : 6);

  // background
  const g = ctx.createLinearGradient(0, 0, W * 0.4, H);
  g.addColorStop(0, "#4c1d95");
  g.addColorStop(0.5, "#7c3aed");
  g.addColorStop(1, "#ec4899");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.beginPath(); ctx.arc(W * 0.92, 160, 330, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(-40, H * 0.58, 280, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(245,158,11,0.16)";
  ctx.beginPath(); ctx.arc(W * 0.85, H * 0.9, 360, 0, Math.PI * 2); ctx.fill();

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#fff";

  // heading
  ctx.font = `700 44px ${FONT}`;
  ctx.globalAlpha = 0.9;
  ctx.fillText("CAMPUSLY", W / 2, 130);
  ctx.globalAlpha = 1;
  ctx.font = `500 46px ${FONT}`;
  ctx.globalAlpha = 0.9;
  const first = name.split(/\s+/)[0];
  ctx.fillText(first ? `${first}'s` : "My", W / 2, 250);
  ctx.globalAlpha = 1;
  fit(ctx, `${year} replay`, 800, 170, W - 140);
  ctx.fillText(`${year} replay`, W / 2, 410);

  let y = 520;

  if (!tiles.length) {
    ctx.font = `600 54px ${FONT}`;
    ctx.fillText("A quiet year.", W / 2, y + 160);
    ctx.font = `400 40px ${FONT}`;
    ctx.globalAlpha = 0.9;
    ctx.fillText(`${year + 1} is wide open.`, W / 2, y + 240);
    ctx.globalAlpha = 1;
    y += 360;
  } else {
    // up to four tiles in two columns
    const cols = tiles.length === 1 ? 1 : 2;
    const tw = cols === 1 ? 700 : 450;
    const th = 250;
    const gap = 30;
    const rows = Math.ceil(tiles.length / cols);
    const startX = (W - (cols * tw + (cols - 1) * gap)) / 2;
    tiles.forEach((t, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = startX + col * (tw + gap);
      const ty = y + row * (th + gap);
      ctx.fillStyle = "rgba(255,255,255,0.17)";
      roundRect(ctx, x, ty, tw, th, 36);
      ctx.fill();
      ctx.fillStyle = "#fff";
      fit(ctx, t.value, 800, 118, tw - 50);
      ctx.fillText(t.value, x + tw / 2, ty + 142);
      ctx.font = `500 36px ${FONT}`;
      ctx.globalAlpha = 0.92;
      ctx.fillText(t.label, x + tw / 2, ty + 204);
      ctx.globalAlpha = 1;
    });
    y += rows * (th + gap) + 20;
  }

  // most liked post
  if (top) {
    const pw = 340;
    const ph = 340;
    const px = (W - pw) / 2;
    ctx.font = `500 38px ${FONT}`;
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = "#fff";
    ctx.fillText(`My most liked post · ${fmt(stats.top_post.likes)} ${n(stats.top_post.likes) === 1 ? "like" : "likes"}`, W / 2, y + 36);
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 14;
    ctx.fillStyle = "#000";
    roundRect(ctx, px, y + 60, pw, ph, 32);
    ctx.fill();
    ctx.restore();
    drawCover(ctx, top, px, y + 60, pw, ph, 32);
    y += 60 + ph + 50;
  }

  // badges
  if (badges.length) {
    ctx.font = `600 34px ${FONT}`;
    ctx.fillStyle = "#fff";
    ctx.globalAlpha = 0.92;
    ctx.fillText("Achievements", W / 2, y + 28);
    ctx.globalAlpha = 1;
    y += 56;
    const lines = [];
    badges.forEach((b) => {
      ctx.font = `600 30px ${FONT}`;
      lines.push({ text: b, w: ctx.measureText(b).width + 52 });
    });
    // lay the pills out in rows
    const rowsOf = [];
    let row = [];
    let rw = 0;
    lines.forEach((l) => {
      if (rw + l.w + (row.length ? 16 : 0) > W - 140 && row.length) {
        rowsOf.push(row);
        row = [];
        rw = 0;
      }
      row.push(l);
      rw += l.w + (row.length > 1 ? 16 : 0);
    });
    if (row.length) rowsOf.push(row);
    rowsOf.forEach((r) => {
      const total = r.reduce((a, l) => a + l.w, 0) + (r.length - 1) * 16;
      let x = (W - total) / 2;
      r.forEach((l) => {
        ctx.fillStyle = "rgba(255,255,255,0.22)";
        roundRect(ctx, x, y, l.w, 64, 32);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.font = `600 30px ${FONT}`;
        ctx.textAlign = "center";
        ctx.fillText(l.text, x + l.w / 2, y + 43);
        x += l.w + 16;
      });
      y += 82;
    });
  }

  // footer
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.font = `600 40px ${FONT}`;
  ctx.fillText("Meet students on your campus and beyond", W / 2, H - 130);
  if (opts.site) {
    ctx.font = `500 34px ${FONT}`;
    ctx.globalAlpha = 0.85;
    ctx.fillText(opts.site, W / 2, H - 72);
    ctx.globalAlpha = 1;
  }
}

// Makes the picture as a PNG file (null if the browser can't)
export async function makeReplayImage(stats, { name, badges, site } = {}) {
  let topImage = null;
  const tp = stats.top_post;
  if (tp && tp.path && tp.kind !== "video" && n(tp.likes) > 0) topImage = await loadImage(postUrl(tp.path));
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  drawReplay(ctx, stats, { name, badges, site, topImage });
  const blob = await new Promise((resolve) => {
    try {
      canvas.toBlob(resolve, "image/png");
    } catch {
      resolve(null);
    }
  });
  if (!blob) return null;
  return new File([blob], `campusly-${n(stats.year)}-replay.png`, { type: "image/png" });
}

export { W as IMAGE_W, H as IMAGE_H };