SMART CLIP MAKER V4 - DEPLOY NOTES

ZIP root contains index.html, netlify.toml, and netlify/functions/gemini.mjs.

Before deploying:
1. In Netlify Project > Environment variables / Keys and secrets, keep GEMINI_API_KEY as a secret.
2. Ensure the variable is available to Functions if the UI offers scopes. On plans where scope selection is unavailable, check Netlify's default scope behavior.
3. Deploy this ZIP to the existing project. A new deploy is required after changing environment variables.

Important limitations:
- This prototype uses Gemini 2.5 Flash video understanding through the Gemini Files API.
- The browser uploads the video directly to Google using a short-lived resumable upload URL; the API key stays in the Netlify Function.
- Gemini free-tier quotas and model availability vary by account/region and can change.
- Netlify synchronous functions have execution time limits. A long analysis may time out.
- Browser export uses MediaRecorder and outputs WebM. It preserves the source aspect ratio and includes audio when captureStream supports it, but it re-encodes and is not a bit-for-bit copy of the original MP4.
- The browser needs enough memory and a stable connection. Test with a short video first.
- The uploaded video is sent to Google Gemini for analysis. Do not upload private/sensitive footage unless comfortable with that.
