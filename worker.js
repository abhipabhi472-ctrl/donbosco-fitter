const GITHUB_SEGMENTS_URL =
  "https://raw.githubusercontent.com/abhipabhi472-ctrl/donbosco-fitter/main/segments.json";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "*",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    const segRes = await fetch(GITHUB_SEGMENTS_URL, {
      cf: { cacheTtl: 10, cacheEverything: true },
    });
    if (!segRes.ok) {
      return new Response("Segments fetch error", { status: 502, headers: cors });
    }

    const raw = await segRes.json();
    const list = Array.isArray(raw) ? raw : raw.segments || [];
    if (!list.length) {
      return new Response("No segments available", { status: 404, headers: cors });
    }

    // 1. Live M3U8 Playlist (True 24/7 Sliding Window Loop without #EXT-X-ENDLIST)
    if (url.pathname === "/stream.m3u8") {
      const segDur = 4;
      const windowSize = Math.min(12, list.length);
      const total = list.length;
      const tick = Math.floor(Date.now() / 1000 / segDur);
      const startIdx = tick % total;

      let lines = [
        "#EXTM3U",
        "#EXT-X-VERSION:3",
        "#EXT-X-TARGETDURATION:6",
        `#EXT-X-MEDIA-SEQUENCE:${tick}`,
      ];

      for (let i = 0; i < windowSize; i++) {
        const idx = (startIdx + i) % total;
        const item = list[idx];
        const dur = item.duration || segDur;
        if (idx === 0 && tick >= total) {
          lines.push("#EXT-X-DISCONTINUITY");
        }
        lines.push(`#EXTINF:${Number(dur).toFixed(3)},`);
        lines.push(`${url.origin}/${item.filename}`);
      }

      return new Response(lines.join("\n") + "\n", {
        headers: {
          ...cors,
          "Content-Type": "application/vnd.apple.mpegurl",
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      });
    }

    // 2. Serve individual .ts segment from Telegram Bot API
    const reqFile = url.pathname.replace(/^\/+/, "");
    const seg = list.find((s) => s.filename === reqFile);
    if (!seg || !seg.tg_file_id) {
      return new Response("Segment not found", { status: 404, headers: cors });
    }

    const botToken = env.BOT_TOKEN;
    const fileMetaRes = await fetch(
      `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(seg.tg_file_id)}`,
      { cf: { cacheTtl: 1800, cacheEverything: true } }
    );
    const fileMeta = await fileMetaRes.json();
    if (!fileMeta.ok || !fileMeta.result?.file_path) {
      return new Response("Telegram file lookup failed", { status: 502, headers: cors });
    }

    const tgFileUrl = `https://api.telegram.org/file/bot${botToken}/${fileMeta.result.file_path}`;
    const videoRes = await fetch(tgFileUrl);

    return new Response(videoRes.body, {
      status: videoRes.status,
      headers: {
        ...cors,
        "Content-Type": "video/mp2t",
        "Cache-Control": "public, max-age=86400",
      },
    });
  },
};
