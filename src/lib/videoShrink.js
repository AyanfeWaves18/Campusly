// Shrinks a video on the phone before it is uploaded: smaller picture (720p), lower bitrate, MP4.
// It uses the phone's own video hardware through WebCodecs, so a minute of video takes seconds,
// not minutes. If the phone or browser can't do it, the original video is used as it is.
// The library is only downloaded when someone actually picks a big video.

const SKIP_UNDER = 6 * 1024 * 1024; // small videos aren't worth the trouble
const TARGET_SHORT_SIDE = 720; // 720p class: 720 x 1280 for a phone held upright

// The biggest original video we'll try to shrink. A minute of 4K is a few hundred MB, so this is only
// a safety net: in practice people can pick any video they have. The 1 minute length limit still applies.
export const RAW_VIDEO_MAX = 4 * 1024 * 1024 * 1024;

// A shrink that finishes within this time is silent. Only a slower one shows a "shrinking" message.
export const QUIET_MS = 1500;

// Will picking this file lead to a real shrink (so the "getting ready" bar is worth showing)?
export function worthShrinking(file) {
  return canShrinkVideo() && file.size > SKIP_UNDER;
}

export function canShrinkVideo() {
  return typeof VideoEncoder !== "undefined" && typeof VideoDecoder !== "undefined" && typeof Blob !== "undefined";
}

const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/**
 * Starts shrinking. Answers { promise, cancel }.
 * promise settles to { file, shrunk }, where `file` is the new MP4 (shrunk: true) or the original
 * (shrunk: false), or to { cancelled: true } if cancel() was called. It never throws.
 * onProgress gets a number from 0 to 1.
 */
export function startShrink(file, onProgress) {
  let conversion = null;
  let cancelled = false;

  const run = async () => {
    if (!canShrinkVideo() || file.size <= SKIP_UNDER) return { file, shrunk: false };
    try {
      const mb = await import("mediabunny");
      const input = new mb.Input({ source: new mb.BlobSource(file), formats: [mb.MP4, mb.QTFF, mb.MATROSKA, mb.WEBM] });
      const track = await input.getPrimaryVideoTrack();
      if (!track || cancelled) return cancelled ? { cancelled: true } : { file, shrunk: false };

      const dw = track.displayWidth;
      const dh = track.displayHeight;
      const short = Math.min(dw, dh);
      const scale = short > TARGET_SHORT_SIDE ? TARGET_SHORT_SIDE / short : 1;
      const outW = even(dw * scale);
      const outH = even(dh * scale);
      const video = { bitrate: Math.min(2_500_000, Math.max(700_000, outW * outH * 2)) };
      if (scale < 1) video.width = outW;

      const output = new mb.Output({
        format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }),
        target: new mb.BufferTarget(),
      });
      conversion = await mb.Conversion.init({ input, output, video });
      if (!conversion.isValid) return { file, shrunk: false };
      if (cancelled) return { cancelled: true };
      if (onProgress) conversion.onProgress = (p) => onProgress(Math.min(1, Math.max(0, p)));
      await conversion.execute();

      const buffer = output.target.buffer;
      if (!buffer || buffer.byteLength === 0 || buffer.byteLength >= file.size) return { file, shrunk: false };
      const name = (file.name || "video").replace(/\.[^.]+$/, "") + ".mp4";
      return { file: new File([buffer], name, { type: "video/mp4" }), shrunk: true };
    } catch (e) {
      if (cancelled || (e && e.name === "ConversionCanceledError")) return { cancelled: true };
      return { file, shrunk: false }; // anything went wrong: just use the original
    }
  };

  return {
    promise: run(),
    cancel() {
      cancelled = true;
      if (conversion) conversion.cancel().catch(() => {});
    },
  };
}