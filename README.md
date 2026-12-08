# Remote MCP Cloud — fal Cartoon MP4

This is a cloud-deployable remote MCP service for Android-controlled Claude video production.

## Included
- `app/server.js`: Remote MCP endpoint using Streamable HTTP at `/mcp`.
- `app/Dockerfile`: Node 20 + FFmpeg container.
- `render.yaml`: one-click Render blueprint (free plan template).
- `skill/SKILL.md`: Claude Skill instructions.
- `app/package.json`: dependencies.

## Important free-hosting reality
Render's free web service may sleep after inactivity, has limited CPU/RAM, and its filesystem is ephemeral. A long job producing 39 image/video generations may exceed practical free-tier limits or be interrupted. Files stored on the instance may disappear after restart/redeploy/sleep. Therefore the included Render free deployment is for a low-cost test, not a guaranteed reliable production setup. A persistent object store (Cloudflare R2, Supabase Storage, or equivalent) and a paid always-on compute service are recommended before relying on it for final videos.

The fal.ai generation itself is NOT free. The cloud host being free does not pay for fal image/video credits. A 195-second 39-clip project can cost money; always run the estimate and approve a budget before generation.

## Deploy on Render free (test only)
1. Upload this folder to a GitHub repository.
2. In Render, choose New > Blueprint and connect the repository containing `render.yaml`.
3. Set `FAL_KEY` as a secret environment variable in Render. Never commit it.
4. Set `MCP_AUTH_TOKEN` to a long random secret (at least 32 characters); keep it private.
5. Set `PUBLIC_BASE_URL` to your deployed HTTPS service origin, e.g. `https://your-service.onrender.com`.
6. Deploy. Wait until `/health` returns `{"ok":true,...}`.
7. MCP endpoint: `https://YOUR-SERVICE.onrender.com/mcp`.

## Connect to Claude
In Claude, add a custom remote MCP connector/server using the HTTPS URL ending in `/mcp`. Choose API key / Bearer authentication and use the same `MCP_AUTH_TOKEN` value as the key. Install `skill/SKILL.md` as a Skill. If Claude mobile doesn't expose connector setup, configure it in Claude web once; then use the connected integration on mobile if supported by your account.

## Android use
- Use Chrome to manage Render, GitHub, fal.ai, and Claude web setup.
- Use Claude Android to prompt the connected Skill and MCP tools after setup.
- The cloud server does the rendering; the phone is only the control surface.

## API and output
- Health: `GET /health`
- MCP Streamable HTTP: `/mcp`
- Download route: `/files/<filename>`
- Tools: `estimate_video_cost`, `render_video`

## Known limitations and next production upgrade
This initial template writes MP4 to local instance storage. On Render free, storage is ephemeral and may not persist. Before production, add object-storage upload and return a durable signed download URL; use persistent compute/worker hosting with adequate RAM, CPU, disk and request/job timeout. Long render jobs should ideally run asynchronously with job IDs and progress polling rather than one long MCP request. Do not rely on a free sleeping web instance for a multi-hour production render.

## Security
- Keep FAL_KEY only in hosting provider secret environment variables.
- Do not expose admin/debug endpoints.
- Use HTTPS only.
- Add authentication / allowlisting before exposing this endpoint publicly for real use. This starter is a deployment scaffold, not a hardened multi-tenant service.
