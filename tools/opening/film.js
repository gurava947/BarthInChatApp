const { spawn } = require("child_process");
(async () => { const f = await require("./scene.js")(), fps = 30, n = 13 * fps;
  const p = spawn("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${f.W}x${f.H}`, "-r", fps, "-i", "-", "-an", "-c:v", "libx264", "-preset", "slow", "-profile:v", "main", "-pix_fmt", "yuv420p", "-crf", process.argv[3] || "27", "-force_key_frames", "0,5", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-vf", "scale=out_color_matrix=bt709", "-movflags", "+faststart", process.argv[2]], { stdio: ["pipe", "inherit", "inherit"] });
  for (let i = 0; i < n; i++) if (!p.stdin.write(Buffer.from(f.frame(i / fps).data()))) await new Promise((r) => p.stdin.once("drain", r));
  p.stdin.end(); p.on("close", (c) => console.log("ffmpeg", c)); })();
