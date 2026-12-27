(async () => { const f = await require("./scene.js")(); require("fs").writeFileSync(process.argv[2], f.frame(5).toBuffer("image/webp", 74)); })();
