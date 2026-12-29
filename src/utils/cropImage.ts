import { t } from "../i18n";

export type ImageCropAspect = "square" | "portrait" | "landscape";
export type ImageCropSettings = { aspect: ImageCropAspect; zoom: number; x: number; y: number };

const aspectRatios: Record<ImageCropAspect, number> = {
  square: 1,
  portrait: 4 / 5,
  landscape: 16 / 9,
};

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export function getImageCropGeometry(sourceWidth: number, sourceHeight: number, settings: ImageCropSettings) {
  const ratio = aspectRatios[settings.aspect];
  let baseWidth = sourceWidth;
  let baseHeight = sourceHeight;
  if (baseWidth / baseHeight > ratio) baseWidth = baseHeight * ratio;
  else baseHeight = baseWidth / ratio;

  const zoom = clamp(settings.zoom, 1, 3);
  const cropWidth = baseWidth / zoom;
  const cropHeight = baseHeight / zoom;
  const sourceX = (sourceWidth - cropWidth) * (clamp(settings.x, -1, 1) + 1) / 2;
  const sourceY = (sourceHeight - cropHeight) * (clamp(settings.y, -1, 1) + 1) / 2;
  return {
    baseWidth,
    baseHeight,
    cropWidth,
    cropHeight,
    sourceX,
    sourceY,
    previewStyle: {
      width: `${sourceWidth / baseWidth * zoom * 100}%`,
      height: `${sourceHeight / baseHeight * zoom * 100}%`,
      left: `-${sourceX / baseWidth * zoom * 100}%`,
      top: `-${sourceY / baseHeight * zoom * 100}%`,
    },
  };
}

export async function cropImageFile(file: File, settings: ImageCropSettings) {
  if (file.type === "image/gif") return file;
  const imageUrl = URL.createObjectURL(file);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error(t("The selected image could not be decoded.")));
      image.src = imageUrl;
    });
  } finally {
    URL.revokeObjectURL(imageUrl);
  }

  const sourceWidth = image.naturalWidth;
  const sourceHeight = image.naturalHeight;
  const geometry = getImageCropGeometry(sourceWidth, sourceHeight, settings);
  const ratio = aspectRatios[settings.aspect];
  const outputWidth = settings.aspect === "landscape" ? 1600 : 1200;
  const outputHeight = Math.round(outputWidth / ratio);
  const canvas = document.createElement("canvas");
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error(t("Image cropping is unavailable in this browser."));
  context.drawImage(image, geometry.sourceX, geometry.sourceY, geometry.cropWidth, geometry.cropHeight, 0, 0, outputWidth, outputHeight);

  const outputType = file.type === "image/png" ? "image/png" : file.type === "image/webp" ? "image/webp" : "image/jpeg";
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error(t("The selected image could not be cropped.")));
    }, outputType, 0.92);
  });
  const extension = blob.type === "image/png" ? ".png" : blob.type === "image/webp" ? ".webp" : ".jpg";
  const baseName = file.name.replace(/\.[^.]+$/, "");
  return new File([blob], `${baseName}-cropped${extension}`, { type: blob.type || outputType });
}
