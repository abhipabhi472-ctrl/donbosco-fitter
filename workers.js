const BASE_RAW = "https://raw.githubusercontent.com/abhipabhi472-ctrl/donbosco-fitter/main";
const SEGMENTS_URL = `${BASE_RAW}/segments.json`;
const TRACKS_URL = `${BASE_RAW}/tracks.json`;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Range, Content-Type",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
};

async function fetchJsonFresh(url) {
  try {
    const resp = await fetch(`${url}?t=${Date.now()}`, {
      cf: { cacheTtl: 0, cacheEverything: false },
      headers: {
        "User-Agent": "ASPLAYZ-247-Channel/3.0",
        "Cache-Control": "no-cache, no-store, must-revalidate",
      },
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch (_) {
    return null;
  }
}

async function getAllChannelSegments() {
  const [tracksData, segsData] = await Promise.all([
    fetchJsonFresh(TRACKS_URL),
    fetchJsonFresh(SEGMENTS_URL),
  ]);

  const combined = [];
  const seen = new Set();

  function addList(arr) {
    if (!Array.isArray(arr)) return;
    for (const s of arr) {
      if (!s || !s.filename || !s.tg_file_id) continue;
      if (seen.has(s.filename)) continue;
      seen.add(s.filename);
      combined.push({
        filename: String(s.filename),
        duration: Number(s.duration || 4.0),
        tg_file_id: String(s.tg_file_id),
      });
    }
  }

  if (segsData) {
    if (Array.isArray(segsData)) addList(segsData);
    else if (Array.isArray(segsData.segments)) addList(segsData.segments);
  }

  if (tracksData && typeof tracksData === "object" && !Array.isArray(tracksData)) {
    for (const val of Object.values(tracksData)) {
      addList(val);
    }
  }

  return combined;
}

async function fetchTelegramSegment(fileId, botToken) {
  const gfUrl = `https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`;
  const gfResp = await fetch(gfUrl);
  if (!gfResp.ok) return null;
  const gfData = await gfResp.json();
  if (!gfData.ok || !gfData.result || !gfData.result.file_path) return null;

  const tgFileUrl = `https://api.telegram.org/file/bot${botToken}/${gfData.result.file_path}`;
  const mediaResp = await fetch(tgFileUrl);
  if (!mediaResp.ok) return null;

  return new Response(mediaResp.body, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "video/mp2t",
      "Cache-Control": "public, max-age=3600",
    },
  });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const reqUrl = new URL(request.url);
    const cleanPath = reqUrl.pathname.replace(/^\/+/, "") || "stream.m3u8";
    const botToken = (env && env.BOT_TOKEN) ? String(env.BOT_TOKEN).trim() : "";

    const allSegments = await getAllChannelSegments();

    if (cleanPath.endsWith(".m3u8")) {
      if (!allSegments.length) {
        return new Response("No segments available in channel list", {
          status: 404,
          headers: { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
        });
      }

      const totalDur = allSegments.reduce((acc, s) => acc + (s.duration || 4.0), 0) || 1;
      const nowSec = Math.floor(Date.now() / 1000);
      const mediaSeq = Math.floor((nowSec % 86400) / 4);

      const lines = [
        "#EXTM3U",
        "#EXT-X-VERSION:3",
        "#EXT-X-TARGETDURATION:6",
        `#EXT-X-MEDIA-SEQUENCE:${mediaSeq}`,
      ];

      for (const seg of allSegments) {
        lines.push(`#EXTINF:${seg.duration.toFixed(3)},`);
        lines.push(`${reqUrl.origin}/${encodeURIComponent(seg.filename)}`);
      }

      return new Response(lines.join("\n") + "\n", {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8",
          "Cache-Control": "no-cache, no-store, must-revalidate",
        },
      });
    }

    if (cleanPath.endsWith(".ts")) {
      if (!botToken) {
        return new Response("Missing BOT_TOKEN secret on Worker", {
          status: 500,
          headers: { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
        });
      }

      const decodedName = decodeURIComponent(cleanPath);
      const seg = allSegments.find((s) => s.filename === decodedName || s.filename === cleanPath);
      if (!seg) {
        return new Response("Segment not found", {
          status: 404,
          headers: { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
        });
      }

      const tgResp = await fetchTelegramSegment(seg.tg_file_id, botToken);
      if (tgResp) return tgResp;

      return new Response("Telegram getFile fetch failed", {
        status: 502,
        headers: { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    return new Response("Not found", {
      status: 404,
      headers: { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
    });
  },
};
          
