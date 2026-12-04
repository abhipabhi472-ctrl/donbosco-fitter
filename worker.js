const VPS_ORIGIN = "http://139.99.122.52/livetv";

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
          "Access-Control-Allow-Headers": "*",
        },
      });
    }

    const targetPath = url.pathname === "/" ? "/stream.m3u8" : url.pathname;
    const upstreamUrl = `${VPS_ORIGIN}${targetPath}`;

    const upstreamRes = await fetch(upstreamUrl, {
      headers: {
        "User-Agent": "AsplayzWorker/1.0",
      },
      cf: { cacheTtl: 0, cacheEverything: false },
    });

    if (!upstreamRes.ok) {
      return new Response(`Upstream error: ${upstreamRes.status}`, {
        status: upstreamRes.status,
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    }

    const headers = new Headers();
    headers.set("Access-Control-Allow-Origin", "*");
    headers.set("Cache-Control", "no-cache, no-store, must-revalidate");

    if (targetPath.endsWith(".m3u8")) {
      let playlist = await upstreamRes.text();
      const workerBase = `${url.protocol}//${url.host}`;
      playlist = playlist.replace(/^(seg_\d+\.ts)$/gm, `${workerBase}/$1`);
      headers.set("Content-Type", "application/vnd.apple.mpegurl");
      return new Response(playlist, { status: 200, headers });
    }

    headers.set("Content-Type", "video/mp2t");
    return new Response(upstreamRes.body, { status: 200, headers });
  },
};
