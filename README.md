# Vocal Fix

Free, installable voice recorder with auto-tune. Pure static files, no backend, no build step.

## Files
index.html · style.css · app.js · worker.js (DSP) · sw.js (offline) · manifest.json · icons/

## Adjust pitch and voice
Choose a voice preset or move the **Pitch / tone** slider from -12 to +12 semitones. This shifts the whole audio file without changing its length. For full music mixes, set correction strength to 0 to use the pitch shift without key correction.

Upload or drop a WAV, MP3, M4A, MP4, MOV, or WebM file up to 2 minutes. The on-device audio diagnostic recommends a one-click cleanup; uploaded videos can be muxed with the repaired audio and downloaded as MP4. Video export loads the single-thread FFmpeg build from unpkg (no cross-origin isolation headers required) and requires an internet connection.

## Put it online (from your phone, free)
1. GitHub → New repository → name it `vocal-fix` → Create.
2. "uploading an existing file" → upload ALL files (keep the `icons` folder; on a phone use the desktop-site view, or unzip first and upload via the Files picker).
3. Settings → Pages → Deploy from a branch → `main` / root → Save.
4. Open `https://YOUR-USERNAME.github.io/vocal-fix/` (needs HTTPS for the microphone).
5. iPhone: Share → Add to Home Screen. Android: menu → Install app.

Alternative: drag the folder onto https://app.netlify.com/drop for an instant link.
