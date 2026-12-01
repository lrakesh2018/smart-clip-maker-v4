
export default async (req) => {
  if (req.method !== "POST") {
    return Response.json({ error: "POST only" }, { status: 405 });
  }

  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    return Response.json({
      error: "GEMINI_API_KEY भेटिएन। Netlify मा secret variable जाँच्नुहोस्।"
    }, { status: 500 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  try {
   
    // 1. START GEMINI RESUMABLE UPLOAD
    if (body.action === "start-upload") {
      const size = Number(body.size || 0);

      if (!Number.isFinite(size) || size <= 0 || size > 2 * 1024 * 1024 * 1024) {
        return Response.json({
          error: "फाइल आकार मान्य छैन वा 2GB सीमा नाघेको छ।"
        }, { status: 400 });
      }

      const mime = String(body.mimeType || "video/mp4").slice(0, 100);
      const origin = req.headers.get("origin");
      const r = await fetch(
        "https://generativelanguage.googleapis.com/upload/v1beta/files",
        {
          method: "POST",
          headers: {
            "x-goog-api-key": key,
            "X-Goog-Upload-Protocol": "resumable",
            ...(origin ? { "Origin": origin } : {}),
            "X-Goog-Upload-Command": "start",
            "X-Goog-Upload-Header-Content-Length": String(size),
            "X-Goog-Upload-Header-Content-Type": mime,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            file: {
              display_name: String(body.name || "Smart Clip video").slice(0, 120)
            }
          })
        }
      );

      if (!r.ok) {
        return Response.json({
          error: "Gemini upload session बनाउन सकेन: " + await r.text()
        }, { status: r.status });
      }

      const uploadUrl = r.headers.get("x-goog-upload-url");

      if (!uploadUrl) {
        return Response.json({
          error: "Google बाट upload URL आएन।"
        }, { status: 502 });
      }

      return Response.json({ uploadUrl });
    }


    // 2. CHECK FILE PROCESSING STATUS
    if (body.action === "file-status") {
      const fileName = String(body.fileName || "");

      if (!/^files\/[a-zA-Z0-9_-]+$/.test(fileName)) {
        return Response.json({ error: "Invalid file name" }, { status: 400 });
      }

      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/${fileName}`,
        {
          headers: { "x-goog-api-key": key }
        }
      );

            const responseText = await r.text();

      let j = {};
      try {
        j = JSON.parse(responseText);
      } catch {
        j = {};
      }

      if (!r.ok) {
        return Response.json({
          error: `Google File Status HTTP ${r.status}: ${responseText.slice(0, 500)}`
        }, { status: r.status });
      }

      return Response.json({
        state: j.state || "PROCESSING"
      });
    }

    // 3. ANALYZE THE ENTIRE VIDEO AND SELECT THE BEST HOOKS
    if (body.action === "analyze") {
      const uri = String(body.fileUri || "");

      if (!uri.startsWith("https://")) {
        return Response.json({
          error: "Invalid Gemini file URI"
        }, { status: 400 });
      }

      const duration = Number(body.duration || 0);
      const seconds = Number(body.clipSeconds || 30);

      if (!Number.isFinite(duration) || duration < 15) {
        return Response.json({
          error: "भिडियो कम्तीमा 15 सेकेन्डको हुनुपर्छ।"
        }, { status: 400 });
      }

      if (![15, 30, 45, 60, 90].includes(seconds)) {
        return Response.json({
          error: "क्लिप अवधि 15, 30, 45, 60 वा 90 सेकेन्ड हुनुपर्छ।"
        }, { status: 400 });
      }

      const language = ["Nepali", "English", "Both"].includes(body.language)
        ? body.language
        : "Nepali";

      const prompt = `
You are a professional documentary video editor and short-form content strategist.

Your task is to carefully understand the ENTIRE uploaded video, including:
- Spoken words and narration
- Visual scenes and important objects
- Historical facts, explanations and events
- Emotional, surprising or curiosity-building moments
- The context before and after each moment

IMPORTANT: Do not choose clips by simply taking the beginning, middle or evenly spaced portions.

FOLLOW THIS ANALYSIS PROCESS:

STEP 1 — FULL VIDEO UNDERSTANDING
First understand the video's overall subject, story, timeline and main message.
Pay attention to what is actually said and shown.
Never invent historical facts or visual events.

STEP 2 — FIND CANDIDATE MOMENTS

Analyze the ENTIRE video from beginning to end.

Search every part of the video, not just the introduction.

Identify 10 to 12 potential Shorts from different timestamps.

Give special attention to:
- Surprising historical discoveries
- Unanswered historical mysteries
- Important facts viewers may not know
- Powerful questions and contradictions
- Unexpected events and turning points
- Interesting explanations supported by the narration
- Visually interesting scenes that match the spoken story

IMPORTANT:
- Do not automatically prefer the opening of the video.
- Do not ignore interesting moments near the middle or end.
- Do not create hooks that are not supported by the actual narration.
- Avoid ordinary introductions, greetings and channel promotions.
- Each candidate must communicate one clear and interesting idea.
- Prefer moments that can make viewers curious within the first 3 seconds.
STEP 3 — SCORE EACH CANDIDATE
Evaluate each candidate using these priorities:

- Hook strength and curiosity: 30 points
- Interesting or surprising information: 25 points
- Historical or educational value: 20 points
- Clear context and standalone meaning: 15 points
- Satisfying ending and completeness: 10 points

A strong hook should make viewers want to know what happens next.
Prefer surprising questions, mysteries, contradictions, discoveries and powerful statements when they are genuinely supported by the video.


STEP 4 — SELECT THE BEST CLIPS

Select up to FIVE strongest candidates based on their actual quality scores.

STRICT SELECTION RULES:

- Every selected clip must cover a different interesting fact, event, mystery or story.
- Never select two clips that explain the same historical information.
- Select clips from different parts of the video whenever possible.
- Do not select five clips just to fill the limit.
- Return fewer clips if there are not enough excellent moments.
- Prefer clips with a powerful opening, meaningful information and a satisfying ending.
- Each clip must make sense independently without requiring viewers to watch the full video.
- Prioritize genuine viewer curiosity over sensational or misleading hooks.
- Keep the original meaning and historical accuracy of the narration.
- Rank the final clips from strongest to weakest.


STEP 5 — PRECISE CLIP BOUNDARIES

Each clip should be approximately ${seconds} seconds.
Preferred duration: ${seconds} seconds.
Allowed duration: ${Math.max(15, seconds - 2)} to ${seconds + 2} seconds.

STRICT TIMING RULES:

- Listen carefully to the narration before choosing the start time.
- Start at the beginning of a complete, meaningful sentence or question.
- Never start in the middle of a spoken sentence.
- Include the complete question, statement or explanation that creates curiosity.
- Keep the strongest hook within the first 3 seconds whenever possible.
- Do not waste the opening seconds on greetings or unnecessary introductions.
- End after a complete sentence or meaningful conclusion.
- Never cut off the speaker's final words.
- Include enough context so a new viewer understands the topic.
- Avoid unnecessary silence and unrelated footage.
- Match timestamps with the actual video and audio.
- Use precise timestamps in seconds, including decimals when useful.
- All timestamps must remain within ${duration.toFixed(2)} seconds.
- Clips must not overlap.
- Never invent timestamps or dialogue.
- If a perfect boundary is impossible, choose the closest natural sentence boundary.



LANGUAGE:
- Selected output language: ${language}
- If language is Nepali, write all titles, hooks and reasons in natural, fluent Nepali.
- If language is English, write everything in clear, engaging English.
- If language is Both, provide both Nepali and English versions for every title, hook and reason.
- Never mix languages randomly.
- Preserve historical names, dates and factual accuracy.
OUTPUT:
Return ONLY valid JSON.
Do not use Markdown or explanations outside JSON.

Use exactly this structure:
{
  "clips": [
    {
      "start": 12.3,
      "end": 42.3,
      "imageTime": 25.5,
      "title": "Short attractive title",
      "hook": "Powerful opening hook or question",
      "reason": "Why this moment deserves to become a Short"
    }
  ]
}

Sort clips from strongest to weakest.
Do not invent dialogue, facts, scenes or timestamps.


Sort clips from strongest to weakest.
Do not invent dialogue, facts, scenes or timestamps.
`;

            let r;

      for (let attempt = 1; attempt <= 3; attempt++) {
        r = await fetch(
          "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
          {
            method: "POST",
            headers: {
              "x-goog-api-key": key,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              contents: [{
                parts: [
                  {
                    fileData: {
                      mimeType: String(body.mimeType || "video/mp4"),
                      fileUri: uri
                    }
                  },
                  { text: prompt }
                ]
              }],
              generationConfig: {
                responseMimeType: "application/json",
                temperature: 0.2
              }
            })
          }
        );

        if (![429, 503].includes(r.status) || attempt === 3) break;

        await new Promise(resolve =>
          setTimeout(resolve, attempt * 5000)
        );
      }
      const responseText = await r.text();
      let j = {};
      try {
        j = JSON.parse(responseText);
      } catch {
        j = {};
      }

      if (!r.ok) {
        return Response.json({
          error: `Gemini Analyze HTTP ${r.status}: ${j.error?.message || responseText.slice(0, 500) || "Unknown error"}`
        }, { status: r.status });
      }

      const raw = j.candidates?.[0]?.content?.parts
        ?.map(p => p.text || "")
        .join("") || "";

      if (!raw) {
        return Response.json({
          error: "Gemini बाट विश्लेषणको नतिजा आएन। फेरि प्रयास गर्नुहोस्।"
        }, { status: 502 });
      }

      let parsed;

      try {
        parsed = JSON.parse(raw);
      } catch {
        const match = raw.match(/\{[\s\S]*\}/);
        if (!match) {
          throw new Error("Gemini ले मान्य JSON दिएन। फेरि प्रयास गर्नुहोस्।");
        }
        parsed = JSON.parse(match[0]);
      }

      const candidates = Array.isArray(parsed.clips) ? parsed.clips : [];
      const valid = [];

      for (const c of candidates) {
        let start = Number(c.start);
        let end = Number(c.end);

        if (!Number.isFinite(start) || !Number.isFinite(end)) continue;

        start = Math.max(0, start);
        end = Math.min(duration, end);

        const clipLength = end - start;
        if (clipLength < Math.max(15, seconds - 2)) continue;
        if (clipLength > seconds + 2) continue;
        if (start >= duration || end <= start) continue;

        valid.push({
          start: Math.round(start * 10) / 10,
          end: Math.round(end * 10) / 10,
imageTime: Math.max(start, Math.min(end, Number(c.imageTime) || (start + end) / 2)),
title: String(c.title || "Key moment").slice(0, 120),
          hook: String(c.hook || "").slice(0, 220),
          reason: String(c.reason || "").slice(0, 350)
        });
      }

      // Keep the AI's quality ranking and remove overlapping clips.
      const selected = [];

      for (const clip of valid) {
        const overlaps = selected.some(existing =>
          clip.start < existing.end && clip.end > existing.start
        );

        if (!overlaps) selected.push(clip);
        if (selected.length === 5) break;
      }

      if (selected.length === 0) {
        return Response.json({
          clips: [],
          message: "यो भिडियोबाट तोकिएको अवधिका मान्य क्लिप भेटिएनन्। अर्को अवधि छानेर प्रयास गर्नुहोस्।"
        });
      }

      return Response.json({ clips: selected });
    }

    return Response.json({ error: "Unknown action" }, { status: 400 });

    } catch (e) {
    console.error("GEMINI FUNCTION ERROR:", e);

    return Response.json({
      error: "Gemini Function Error: " + (e.message || "Unexpected server error"),
      details: String(e.stack || "").slice(0, 1500)
    }, { status: 500 });
  }
};
