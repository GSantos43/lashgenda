export type CropRotation = 0 | 90 | 180 | 270;

export interface CropDimensions {
  width: number;
  height: number;
}

export interface CropState {
  zoom: number;
  offsetX: number;
  offsetY: number;
  rotation: CropRotation;
}

export interface CropSourceRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export const MIN_CROP_ZOOM = 1;
export const MAX_CROP_ZOOM = 3;

export function normalizeRotation(deg: number): CropRotation {
  const normalized = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  if (normalized === 90 || normalized === 180 || normalized === 270) {
    return normalized;
  }
  return 0;
}

export function getOrientedDimensions(
  naturalWidth: number,
  naturalHeight: number,
  rotation: CropRotation
): CropDimensions {
  if (rotation === 90 || rotation === 270) {
    return { width: naturalHeight, height: naturalWidth };
  }
  return { width: naturalWidth, height: naturalHeight };
}

export function clampCropZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_CROP_ZOOM;
  return Math.min(MAX_CROP_ZOOM, Math.max(MIN_CROP_ZOOM, zoom));
}

export function computeCropDisplayLayout(params: {
  naturalWidth: number;
  naturalHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  zoom: number;
  rotation: CropRotation;
}): {
  orientedWidth: number;
  orientedHeight: number;
  baseScale: number;
  scale: number;
  displayWidth: number;
  displayHeight: number;
  maxOffsetX: number;
  maxOffsetY: number;
} {
  const { width: orientedWidth, height: orientedHeight } =
    getOrientedDimensions(
      params.naturalWidth,
      params.naturalHeight,
      params.rotation
    );
  const safeZoom = clampCropZoom(params.zoom);

  if (
    orientedWidth <= 0 ||
    orientedHeight <= 0 ||
    params.viewportWidth <= 0 ||
    params.viewportHeight <= 0
  ) {
    return {
      orientedWidth: Math.max(0, orientedWidth),
      orientedHeight: Math.max(0, orientedHeight),
      baseScale: 1,
      scale: 1,
      displayWidth: 0,
      displayHeight: 0,
      maxOffsetX: 0,
      maxOffsetY: 0,
    };
  }

  const baseScale = Math.max(
    params.viewportWidth / orientedWidth,
    params.viewportHeight / orientedHeight
  );
  const scale = baseScale * safeZoom;
  const displayWidth = orientedWidth * scale;
  const displayHeight = orientedHeight * scale;
  const maxOffsetX = Math.max(0, (displayWidth - params.viewportWidth) / 2);
  const maxOffsetY = Math.max(0, (displayHeight - params.viewportHeight) / 2);

  return {
    orientedWidth,
    orientedHeight,
    baseScale,
    scale,
    displayWidth,
    displayHeight,
    maxOffsetX,
    maxOffsetY,
  };
}

export function clampCropOffsets(params: {
  naturalWidth: number;
  naturalHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  zoom: number;
  rotation: CropRotation;
  offsetX: number;
  offsetY: number;
}): { offsetX: number; offsetY: number } {
  const layout = computeCropDisplayLayout(params);
  const clampedX = Math.min(
    layout.maxOffsetX,
    Math.max(-layout.maxOffsetX, params.offsetX)
  );
  const clampedY = Math.min(
    layout.maxOffsetY,
    Math.max(-layout.maxOffsetY, params.offsetY)
  );
  return {
    offsetX: clampedX === 0 ? 0 : clampedX,
    offsetY: clampedY === 0 ? 0 : clampedY,
  };
}

export function computeCropSourceRect(params: {
  naturalWidth: number;
  naturalHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  zoom: number;
  rotation: CropRotation;
  offsetX: number;
  offsetY: number;
}): CropSourceRect {
  const layout = computeCropDisplayLayout(params);
  if (layout.orientedWidth <= 0 || layout.orientedHeight <= 0 || layout.scale <= 0) {
    return { sx: 0, sy: 0, sw: 0, sh: 0 };
  }

  const clamped = clampCropOffsets(params);
  const viewLeftInDisplay =
    (layout.displayWidth - params.viewportWidth) / 2 - clamped.offsetX;
  const viewTopInDisplay =
    (layout.displayHeight - params.viewportHeight) / 2 - clamped.offsetY;

  const invScale = 1 / layout.scale;
  const rawSw = params.viewportWidth * invScale;
  const rawSh = params.viewportHeight * invScale;
  const sw = Math.min(layout.orientedWidth, Math.max(1, rawSw));
  const sh = Math.min(layout.orientedHeight, Math.max(1, rawSh));
  const sx = Math.min(
    Math.max(0, viewLeftInDisplay * invScale),
    Math.max(0, layout.orientedWidth - sw)
  );
  const sy = Math.min(
    Math.max(0, viewTopInDisplay * invScale),
    Math.max(0, layout.orientedHeight - sh)
  );

  return { sx, sy, sw, sh };
}

export function renderCroppedImageToDataUrl(params: {
  image: HTMLImageElement;
  viewportWidth: number;
  viewportHeight: number;
  zoom: number;
  rotation: CropRotation;
  offsetX: number;
  offsetY: number;
  outputWidth: number;
  outputHeight: number;
  quality?: number;
}): string {
  const {
    image,
    viewportWidth,
    viewportHeight,
    zoom,
    rotation,
    offsetX,
    offsetY,
    outputWidth,
    outputHeight,
    quality = 0.88,
  } = params;

  const naturalWidth = image.naturalWidth || image.width;
  const naturalHeight = image.naturalHeight || image.height;
  if (!naturalWidth || !naturalHeight) {
    throw new Error("Não foi possível ler as dimensões da imagem.");
  }

  const rect = computeCropSourceRect({
    naturalWidth,
    naturalHeight,
    viewportWidth,
    viewportHeight,
    zoom,
    rotation,
    offsetX,
    offsetY,
  });

  // Render onto an oriented source canvas first when rotated so crop coordinates stay exact
  let sourceCanvas: CanvasImageSource = image;
  if (rotation !== 0) {
    const oriented = getOrientedDimensions(naturalWidth, naturalHeight, rotation);
    const rotCanvas = document.createElement("canvas");
    rotCanvas.width = oriented.width;
    rotCanvas.height = oriented.height;
    const rotCtx = rotCanvas.getContext("2d");
    if (!rotCtx) {
      throw new Error("Não foi possível processar o recorte da imagem.");
    }
    rotCtx.translate(oriented.width / 2, oriented.height / 2);
    rotCtx.rotate((rotation * Math.PI) / 180);
    rotCtx.drawImage(image, -naturalWidth / 2, -naturalHeight / 2);
    sourceCanvas = rotCanvas;
  }

  const outCanvas = document.createElement("canvas");
  outCanvas.width = Math.max(1, Math.round(outputWidth));
  outCanvas.height = Math.max(1, Math.round(outputHeight));
  const outCtx = outCanvas.getContext("2d");
  if (!outCtx) {
    throw new Error("Não foi possível gerar a imagem recortada.");
  }

  outCtx.fillStyle = "#FFFFFF";
  outCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = "high";
  outCtx.drawImage(
    sourceCanvas,
    rect.sx,
    rect.sy,
    rect.sw,
    rect.sh,
    0,
    0,
    outCanvas.width,
    outCanvas.height
  );

  return outCanvas.toDataURL("image/jpeg", quality);
}
