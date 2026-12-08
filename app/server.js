import express from "express";
import { randomUUID } from "node:crypto";
import { fal } from "@fal-ai/client";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";

const PORT = Number(process.env.PORT || 3000);
const HOST = "0.0.0.0";
const IMAGE_MODEL = process.env.FAL_IMAGE_MODEL || "fal-ai/flux/dev";
const VIDEO_MODEL = process.env.FAL_VIDEO_MODEL || "fal-ai/kling-video/v2.5-turbo/pro/image-to-video";
const OUTPUT_DIR = path.resolve(process.env.OUTPUT_DIR || "./output");
const CONCURRENCY = Math.max(1, Math.min(3, Number(process.env.MAX_CONCURRENCY || 2)));
const VIDEO_COST_PER_CLIP = 0.35; // indicative only; verify current fal price
const IMAGE_COST_PER_MP = 0.025; // indicative only; verify current fal price
const app = express();
app.use(express.json({ limit: "2mb" }));
// Protect the paid-generation tools. Set a long random MCP_AUTH_TOKEN in the hosting dashboard.
app.use("/mcp", (req, res, next) => {
  const expected = process.env.MCP_AUTH_TOKEN;
  if (!expected) return res.status(503).json({ error: "MCP_AUTH_TOKEN belum dikonfigurasi di server." });
  const supplied = req.headers.authorization || "";
  if (supplied !== `Bearer ${expected}`) return res.status(401).json({ error: "Unauthorized" });
  next();
});
app.use("/files", express.static(OUTPUT_DIR, { fallthrough: false, setHeaders(res) {
  res.setHeader("Content-Disposition", "attachment");
  res.setHeader("Cache-Control", "no-store");
}}));

function initFal() {
  if (!process.env.FAL_KEY) throw new Error("Server belum memiliki FAL_KEY.");
  fal.config({ credentials: process.env.FAL_KEY });
}
function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", d => err += d.toString());
    p.on("error", reject);
    p.on("close", c => c === 0 ? resolve() : reject(new Error(`${cmd} gagal (${c}): ${err.slice(-2500)}`)));
  });
}
async function download(url, dest) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Download gagal: HTTP ${r.status}`);
  await fs.writeFile(dest, Buffer.from(await r.arrayBuffer()));
}
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length); let cursor = 0;
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, async () => {
    while (true) { const i = cursor++; if (i >= items.length) return; out[i] = await fn(items[i], i); }
  }));
  return out;
}
function makeServer() {
  const mcp = new McpServer({ name: "fal-cartoon-remote-mcp", version: "1.0.0" });

  mcp.tool("estimate_video_cost",
    "Estimasi biaya 39 adegan tanpa membuat gambar/video atau memakai kredit.",
    { scene_count: z.number().int().min(1).max(39).default(39) },
    async ({scene_count}) => {
      const video = scene_count * VIDEO_COST_PER_CLIP;
      const images = scene_count * IMAGE_COST_PER_MP;
      return { content: [{type:"text", text:
        `Estimasi indikatif ${scene_count} klip × 5 detik.\nVideo: US$${video.toFixed(2)}.\nGambar: US$${images.toFixed(2)}.\nTotal: US$${(video+images).toFixed(2)}.\nHarga dapat berubah; belum termasuk retry/audio. Tool ini tidak menjalankan generasi.`}]};
    }
  );

  mcp.tool("render_video",
    "Render video kartun 2D: 39 adegan × 5 detik, rakit MP4 16:9 1920x1080 30fps timeline tepat 195 detik. Panggil hanya setelah persetujuan biaya eksplisit.",
    {
      title: z.string().min(1).max(90),
      scenes: z.array(z.object({imagePrompt:z.string().min(20), videoPrompt:z.string().min(20)})).length(39),
      confirm_paid_generation: z.boolean(),
      max_budget_usd: z.number().positive(),
      background_audio_url: z.string().url().optional()
    },
    async ({title, scenes, confirm_paid_generation, max_budget_usd, background_audio_url}) => {
      if (!confirm_paid_generation) throw new Error("Perlu persetujuan eksplisit untuk generasi berbayar.");
      const estimate = 39 * (VIDEO_COST_PER_CLIP + IMAGE_COST_PER_MP);
      if (max_budget_usd < estimate) throw new Error(`Batas anggaran di bawah estimasi indikatif US$${estimate.toFixed(2)}.`);
      initFal();
      await fs.mkdir(OUTPUT_DIR,{recursive:true});
      const slug = title.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,48) || "kartun";
      const job = await fs.mkdtemp(path.join(os.tmpdir(),"cartoon-mcp-"));
      const clipsDir = path.join(job,"clips"); await fs.mkdir(clipsDir);
      try {
        const stills = await mapLimit(scenes,CONCURRENCY,async (s,i)=>{
          const r=await fal.subscribe(IMAGE_MODEL,{input:{
            prompt:`${s.imagePrompt}. 2D cartoon illustration, bold clean outlines, flat bright colors, gentle cel shading, NOT 3D, NOT CGI, NOT photorealistic. Landscape 16:9. No text or logo.`,
            image_size:"landscape_16_9",num_images:1,output_format:"png",enable_safety_checker:true
          }});
          const u=r?.data?.images?.[0]?.url; if(!u) throw new Error(`Gambar adegan ${i+1} gagal.`); return u;
        });
        const clips = await mapLimit(scenes,CONCURRENCY,async(s,i)=>{
          const r=await fal.subscribe(VIDEO_MODEL,{input:{
            prompt:`${s.videoPrompt}. Smooth simple 2D cartoon animation, preserve flat color palette, bold outlines and vehicle silhouette. Not 3D, not CGI, not photorealistic.`,
            image_url:stills[i],duration:"5",
            negative_prompt:"3D, CGI, photorealistic, flicker, morphing, extra wheels, changing vehicle design, text, watermark, logo",
            enable_safety_checker:true
          }});
          const u=r?.data?.video?.url; if(!u) throw new Error(`Video adegan ${i+1} gagal.`);
          const raw=path.join(clipsDir,`raw-${String(i+1).padStart(2,"0")}.mp4`);
          const normalized=path.join(clipsDir,`clip-${String(i+1).padStart(2,"0")}.mp4`);
          await download(u,raw);
          await run("ffmpeg",["-y","-i",raw,"-vf","scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,fps=30,tpad=stop_mode=clone:stop_duration=5,trim=duration=5,setpts=PTS-STARTPTS","-an","-t","5","-c:v","libx264","-preset","veryfast","-crf","21","-pix_fmt","yuv420p",normalized]);
          return normalized;
        });
        const list=path.join(job,"concat.txt");
        await fs.writeFile(list,clips.map(x=>`file '${x.replace(/'/g,"'\\\\''")}'`).join("\n"));
        const silent=path.join(job,"silent.mp4");
        await run("ffmpeg",["-y","-f","concat","-safe","0","-i",list,"-an","-t","195","-r","30","-c:v","libx264","-preset","veryfast","-crf","20","-pix_fmt","yuv420p","-movflags","+faststart",silent]);
        const filename=`${slug}-cartoon-16x9-195s-${Date.now()}.mp4`;
        const final=path.join(OUTPUT_DIR,filename);
        if(background_audio_url){
          const audio=path.join(job,"audio"); await download(background_audio_url,audio);
          await run("ffmpeg",["-y","-i",silent,"-stream_loop","-1","-i",audio,"-map","0:v:0","-map","1:a:0","-c:v","copy","-c:a","aac","-b:a","192k","-t","195","-shortest","-movflags","+faststart",final]);
        } else await fs.copyFile(silent,final);
        const st=await fs.stat(final);
        const base=(process.env.PUBLIC_BASE_URL||"").replace(/\/$/,"");
        const url=base ? `${base}/files/${encodeURIComponent(filename)}` : `File tersedia di server: ${final}`;
        return {content:[{type:"text",text:`MP4 BERHASIL DIBUAT\nNama: ${filename}\nUnduh: ${url}\nUkuran: ${(st.size/1048576).toFixed(1)} MB\nFormat: MP4 H.264, 1920×1080, 16:9, 30fps, timeline tepat 195 detik (39×5 detik).\nAudio: ${background_audio_url?"audio yang diberikan":"tanpa audio"}.\nCatatan: 1080p merupakan ekspor/upscale; bukan jaminan generasi native 1080p.`}]};
      } catch(e) {
        throw new Error(`Render gagal/tidak lengkap: ${e.message}. Periksa fal dashboard sebelum retry karena generasi parsial mungkin sudah ditagih.`);
      } finally { await fs.rm(job,{recursive:true,force:true}).catch(()=>{}); }
    }
  );
  return mcp;
}

const transports = new Map();
app.get("/health", (_req,res)=>res.json({ok:true,service:"fal-cartoon-remote-mcp"}));
app.post("/mcp", async (req,res)=>{
  const sid=req.headers["mcp-session-id"];
  let transport=sid ? transports.get(sid) : undefined;
  try {
    if (!transport) {
      const mcp=makeServer();
      transport=new StreamableHTTPServerTransport({
        sessionIdGenerator:()=>randomUUID(),
        onsessioninitialized:(id)=>transports.set(id,transport)
      });
      transport.onclose=()=>{ if(transport.sessionId) transports.delete(transport.sessionId); };
      await mcp.connect(transport);
    }
    await transport.handleRequest(req,res,req.body);
  } catch(e) {
    console.error("MCP request failed",e);
    if(!res.headersSent) res.status(500).json({error:String(e.message||e)});
  }
});
app.get("/mcp", async (req,res)=>{
  const sid=req.headers["mcp-session-id"];
  const t=sid ? transports.get(sid) : undefined;
  if(!t) return res.status(400).send("Unknown MCP session");
  await t.handleRequest(req,res);
});
app.delete("/mcp", async (req,res)=>{
  const sid=req.headers["mcp-session-id"];
  const t=sid ? transports.get(sid) : undefined;
  if(!t) return res.status(404).end();
  await t.handleRequest(req,res);
});
app.get("/",(_req,res)=>res.type("text").send("fal Cartoon Remote MCP is running. MCP endpoint: /mcp"));
app.listen(PORT,HOST,()=>console.log(`Remote MCP listening on ${HOST}:${PORT}`));
