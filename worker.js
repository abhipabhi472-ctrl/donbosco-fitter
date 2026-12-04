const SEGMENTS_JSON_URL = "https://raw.githubusercontent.com/abhipabhi472-ctrl/asplayz-hls-stream/main/segments.json";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Range, Content-Type",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
};

async function loadSegmentsFromGitHub() {
  try {
    const resp = await fetch(SEGMENTS_JSON_URL, {
      headers: { "User-Agent": "ASPLAYZ-Worker/1.0", "Cache-Control": "no-cache" },
    });
    if (!resp.ok) return [];
    const data = await resp.json();
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.segments)) return data.segments;
    return [];
  } catch (_) {
    return [];
  }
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

    const url = new URL(request.url);
    const name = url.pathname.replace(/^\/+/, "") || "stream.m3u8";
    const botToken = (env && env.BOT_TOKEN) ? String(env.BOT_TOKEN).trim() : "";

    if (name.endsWith(".m3u8")) {
      const list = await loadSegmentsFromGitHub();
      if (!list.length) {
        return new Response("Segments list empty on GitHub", {
          status: 404,
          headers: { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
        });
      }

      const lines = [
        "#EXTM3U",
        "#EXT-X-VERSION:3",
        "#EXT-X-TARGETDURATION:6",
        "#EXT-X-MEDIA-SEQUENCE:0",
      ];
      for (const seg of list) {
        if (seg && seg.filename) {
          const dur = Number(seg.duration || 4.0).toFixed(3);
          lines.push(`#EXTINF:${dur},`);
          lines.push(`${url.origin}/${seg.filename}`);
        }
      }
      lines.push("#EXT-X-ENDLIST");

      return new Response(lines.join("\n") + "\n", {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8",
          "Cache-Control": "no-cache, no-store, must-revalidate",
        },
      });
    }

    if (name.endsWith(".ts")) {
      if (!botToken) {
        return new Response("Missing BOT_TOKEN secret on Worker", {
          status: 500,
          headers: { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" },
        });
      }
      const list = await loadSegmentsFromGitHub();
      const seg = list.find((s) => s && s.filename === name);
      if (!seg || !seg.tg_file_id) {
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
                        
