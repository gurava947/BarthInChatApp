// The browser-tab icon: the INChat symbol on the tile colour the person picked.
let painted = "#ffffff";

export function paintIcons(tile: string) {
  if (tile === painted) return;
  painted = tile;
  const symbol = new Image();
  symbol.onload = () => {
    if (painted !== tile) return;
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const pen = canvas.getContext("2d");
    if (!pen) return;
    pen.fillStyle = tile;
    pen.beginPath();
    pen.roundRect(0, 0, size, size, 28);
    pen.fill();
    const width = size * 0.94;
    const height = width * (symbol.naturalHeight / symbol.naturalWidth);
    pen.drawImage(symbol, (size - width) / 2, (size - height) / 2, width, height);
    const link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
    if (!link) return;
    link.type = "image/png";
    link.href = canvas.toDataURL("image/png");
  };
  symbol.src = "/brand/symbol.webp";
}
