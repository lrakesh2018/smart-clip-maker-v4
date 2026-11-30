export default async (req) => {
  if (req.method !== "POST") return Response.json({ error: "POST only" }, { status: 405 });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return Response.json({ error: "GEMINI_API_KEY भेटिएन। Netlify मा secret variable जाँचेर फेरि deploy गर्नुहोस्।" }, { status: 500 });
  let body;
  try { body = await req.json(); } catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }

  try {
    if (body.action === "start-upload") {
      const size = Number(body.size || 0);
      if (!size || size > 2 * 1024 * 1024 * 1024) {
        return Response.json({ error: "फाइल आकार मान्य छैन वा Free-tier सीमा नाघेको छ।" }, { status: 400 });
      }
      const mime = String(body.mimeType || "video/mp4").slice(0, 100);
      const r = await fetch("https://generativelanguage.googleapis.com/upload/v1beta/files", {
        method: "POST",
        headers: {
  "x-goog-api-key": key,
  "Origin": req.headers.get("origin") || "",
  "X-Goog-Upload-Protocol": "resumable",
  "X-Goog-Upload-Command": "start",
          "X-Goog-Upload-Command": "start",
          "X-Goog-Upload-Header-Content-Length": String(size),
          "X-Goog-Upload-Header-Content-Type": mime,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ file: { display_name: String(body.name || "Smart Clip video").slice(0, 120) } })
      });
      if (!r.ok) return Response.json({ error: "Gemini upload session बनाउन सकेन: " + await r.text() }, { status: r.status });
      const uploadUrl = r.headers.get("x-goog-upload-url");
      if (!uploadUrl) return Response.json({ error: "Google बाट upload URL आएन।" }, { status: 502 });
      return Response.json({ uploadUrl });
    }

    if (body.action === "file-status") {
      const fileName = String(body.fileName || "");
      if (!/^files\/[a-zA-Z0-9_-]+$/.test(fileName)) return Response.json({ error: "Invalid file name" }, { status: 400 });
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/${fileName}`, { headers: { "x-goog-api-key": key } });
      const j = await r.json();
      if (!r.ok) return Response.json({ error: j.error?.message || "File status error" }, { status: r.status });
      return Response.json({ state: j.state || "PROCESSING" });
    }

    if (body.action === "analyze") {
      const uri = String(body.fileUri || "");
      if (!uri.startsWith("https://")) return Response.json({ error: "Invalid Gemini file URI" }, { status: 400 });
      const duration = Math.max(1, Number(body.duration || 1));
      const seconds = Math.max(15, Math.min(90, Number(body.clipSeconds || 30)));
      const language = ["Nepali", "English", "Both"].includes(body.language) ? body.language : "Nepali";
      const prompt = `You are an expert universal short-form video editor. Watch and understand the ENTIRE uploaded video, including spoken audio and visuals. Find up to FIVE distinct, non-overlapping, highest-value moments that make excellent standalone short clips. Do NOT simply take the first ${seconds} seconds or evenly spaced chunks. Select moments based on strong hook, useful information, emotional/interesting moment, clear context, and satisfying ending. Each clip should be about ${seconds} seconds (allow 2 seconds shorter or longer only if necessary), must begin/end at natural sentence or scene boundaries, and must be within total duration ${duration.toFixed(2)} seconds. Return fewer than five if there are not five genuinely good moments. Give titles and concise reasons in ${language}. Provide exact start and end times in seconds. Output ONLY valid JSON with this schema: {"clips":[{"start":12.3,"end":42.3,"title":"...","hook":"...","reason":"..."}]}. Sort clips by quality, best first. No overlap. Do not invent content.`;
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent", {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [
            { file_data: { mime_type: String(body.mimeType || "video/mp4"), file_uri: uri } },
            { text: prompt }
          ]}],
          generationConfig: { responseMimeType: "application/json", temperature: 0.2 }
        })
      });
      const j = await r.json();
      if (!r.ok) return Response.json({ error: j.error?.message || "Gemini analysis failed" }, { status: r.status });
      const raw = j.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "";
      let parsed;
      try { parsed = JSON.parse(raw); } catch { 
        const match = raw.match(/\{[\s\S]*\}/);
        if (!match) throw new Error("Gemini ले JSON नदिएकोले क्लिप सूची पढ्न सकिएन।");
        parsed = JSON.parse(match[0]);
      }
      const safe = (Array.isArray(parsed.clips) ? parsed.clips : []).map(c => {
        const start = Math.max(0, Math.min(duration - 1, Number(c.start)));
        const end = Math.max(start + 1, Math.min(duration, Number(c.end)));
        return { start, end, title: String(c.title || "Key moment").slice(0, 120), hook: String(c.hook || "").slice(0, 220), reason: String(c.reason || "").slice(0, 350) };
      }).filter(c => Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > c.start).slice(0, 5);
      return Response.json({ clips: safe });
    }
    return Response.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: e.message || "Unexpected server error" }, { status: 500 });
  }
};
