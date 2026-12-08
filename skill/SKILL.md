
---
name: fal-cartoon-mp4-remote
description: Produce original 2D cartoon vehicle videos with the connected remote fal.ai MCP service and assemble one 16:9 MP4 exactly 195 seconds long.
---

# fal Cartoon MP4 Remote Producer

## Defaults
- Visual style: clear 2D cartoon illustration, not 3D, not CGI, not photorealistic.
- Bold smooth outlines, flat bright colors, gentle cel shading, friendly simplified generic vehicles.
- 16:9 landscape.
- Exactly 195 seconds total.
- Exactly 39 scenes × 5 seconds.
- MP4 1920×1080, 30 fps, H.264.
- Generic cars, ambulance, police vehicle, fire engine, excavator, wheel loader, dump truck, cement mixer, and box truck. No manufacturer logos.

## Required workflow
1. Create a character/vehicle design bible and a complete beginning-middle-ending story.
2. Produce exactly 39 scenes with 5-second durations.
3. For every scene create complete English `imagePrompt` and `videoPrompt` text. Explicitly require 2D cartoon illustration and exclude 3D/CGI/photorealism.
4. Call `estimate_video_cost` before paid generation.
5. Present the current estimate and request explicit approval plus a maximum budget. Do not infer approval from the user's general request.
6. Only after approval call `render_video` with exactly 39 prompt pairs, `confirm_paid_generation: true`, and the approved `max_budget_usd`.
7. Return the download URL only if the tool returns one. Be honest about errors, partial billing, and hosting limitations.

## Important
A remote MCP endpoint must already be deployed and connected to Claude. This Skill cannot deploy the server or configure fal credentials by itself. Never claim an MP4 exists unless `render_video` reports success.
