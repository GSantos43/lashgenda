"use client";

import React, { useRef, useState } from "react";
import {
  Check,
  Crop,
  Loader2,
  Maximize2,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { AnimatedModal } from "@/components/AnimatedModal";
import {
  MAX_CROP_ZOOM,
  MIN_CROP_ZOOM,
  clampCropOffsets,
  clampCropZoom,
  computeCropDisplayLayout,
  normalizeRotation,
  renderCroppedImageToDataUrl,
  type CropRotation,
} from "@/lib/image-crop";

export type CropMaskShape = "circle" | "rounded";

interface ImageCropModalProps {
  open: boolean;
  imageSrc: string | null;
  title?: string;
  subtitle?: string;
  shape?: CropMaskShape;
  outputSize?: number;
  quality?: number;
  onCancel: () => void;
  onConfirm: (croppedDataUrl: string) => void;
}

const CROP_VIEWPORT_SIZE = 256;

interface CropStageProps {
  imageSrc: string;
  title: string;
  subtitle: string;
  shape: CropMaskShape;
  outputSize: number;
  quality: number;
  onCancel: () => void;
  onConfirm: (croppedDataUrl: string) => void;
}

function ImageCropStage({
  imageSrc,
  title,
  subtitle,
  shape,
  outputSize,
  quality,
  onCancel,
  onConfirm,
}: CropStageProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const lastDragPointRef = useRef<{ x: number; y: number } | null>(null);

  const [naturalSize, setNaturalSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState<CropRotation>(0);
  const [offset, setOffset] = useState({ offsetX: 0, offsetY: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [processing, setProcessing] = useState(false);

  const layout = naturalSize
    ? computeCropDisplayLayout({
        naturalWidth: naturalSize.width,
        naturalHeight: naturalSize.height,
        viewportWidth: CROP_VIEWPORT_SIZE,
        viewportHeight: CROP_VIEWPORT_SIZE,
        zoom,
        rotation,
      })
    : null;

  const updateZoom = (nextZoomRaw: number) => {
    const nextZoom = clampCropZoom(nextZoomRaw);
    setZoom(nextZoom);
    if (naturalSize) {
      setOffset((prev) =>
        clampCropOffsets({
          naturalWidth: naturalSize.width,
          naturalHeight: naturalSize.height,
          viewportWidth: CROP_VIEWPORT_SIZE,
          viewportHeight: CROP_VIEWPORT_SIZE,
          zoom: nextZoom,
          rotation,
          offsetX: prev.offsetX,
          offsetY: prev.offsetY,
        })
      );
    }
  };

  const handleRotate = () => {
    const nextRotation = normalizeRotation(rotation + 90);
    setRotation(nextRotation);
    if (naturalSize) {
      setOffset((prev) =>
        clampCropOffsets({
          naturalWidth: naturalSize.width,
          naturalHeight: naturalSize.height,
          viewportWidth: CROP_VIEWPORT_SIZE,
          viewportHeight: CROP_VIEWPORT_SIZE,
          zoom,
          rotation: nextRotation,
          offsetX: prev.offsetX,
          offsetY: prev.offsetY,
        })
      );
    }
  };

  const handleReset = () => {
    setZoom(1);
    setRotation(0);
    setOffset({ offsetX: 0, offsetY: 0 });
  };

  const getPinchDistance = (): number | null => {
    const pts = Array.from(pointersRef.current.values());
    if (pts.length < 2) return null;
    return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!naturalSize) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      lastDragPointRef.current = { x: e.clientX, y: e.clientY };
      pinchStartDistRef.current = null;
      setIsDragging(true);
    } else if (pointersRef.current.size === 2) {
      pinchStartDistRef.current = getPinchDistance();
      pinchStartZoomRef.current = zoom;
      lastDragPointRef.current = null;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!naturalSize || !pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size >= 2 && pinchStartDistRef.current) {
      const dist = getPinchDistance();
      if (dist && pinchStartDistRef.current > 0) {
        const ratio = dist / pinchStartDistRef.current;
        updateZoom(pinchStartZoomRef.current * ratio);
      }
      return;
    }

    if (pointersRef.current.size === 1 && lastDragPointRef.current) {
      const dx = e.clientX - lastDragPointRef.current.x;
      const dy = e.clientY - lastDragPointRef.current.y;
      lastDragPointRef.current = { x: e.clientX, y: e.clientY };

      setOffset((prev) =>
        clampCropOffsets({
          naturalWidth: naturalSize.width,
          naturalHeight: naturalSize.height,
          viewportWidth: CROP_VIEWPORT_SIZE,
          viewportHeight: CROP_VIEWPORT_SIZE,
          zoom,
          rotation,
          offsetX: prev.offsetX + dx,
          offsetY: prev.offsetY + dy,
        })
      );
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 1) {
      const remaining = Array.from(pointersRef.current.values())[0];
      lastDragPointRef.current = remaining ?? null;
      pinchStartDistRef.current = null;
    } else if (pointersRef.current.size === 0) {
      lastDragPointRef.current = null;
      pinchStartDistRef.current = null;
      setIsDragging(false);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!naturalSize) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.14 : -0.14;
    updateZoom(zoom + delta);
  };

  const handleConfirmCrop = () => {
    const img = imgRef.current;
    if (!img || !naturalSize || processing) return;
    setProcessing(true);
    setLoadError("");
    try {
      const dataUrl = renderCroppedImageToDataUrl({
        image: img,
        viewportWidth: CROP_VIEWPORT_SIZE,
        viewportHeight: CROP_VIEWPORT_SIZE,
        zoom,
        rotation,
        offsetX: offset.offsetX,
        offsetY: offset.offsetY,
        outputWidth: outputSize,
        outputHeight: outputSize,
        quality,
      });
      onConfirm(dataUrl);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Não foi possível recortar esta imagem."
      );
    } finally {
      setProcessing(false);
    }
  };

  const preRotationWidth =
    naturalSize && layout ? naturalSize.width * layout.scale : 0;
  const preRotationHeight =
    naturalSize && layout ? naturalSize.height * layout.scale : 0;

  return (
    <>
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#F2EFE9]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-full bg-[#EADCE0] flex items-center justify-center text-[#111111] shrink-0">
            <Crop className="w-4 h-4 stroke-[2.2]" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[15px] font-extrabold text-[#111111] leading-tight truncate">
              {title}
            </h3>
            <p className="text-[11px] font-medium text-[#78716C] truncate">
              {subtitle}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onCancel}
          disabled={processing}
          aria-label="Cancelar recorte"
          className="w-8 h-8 rounded-full bg-[#F4F1EC] hover:bg-[#E7E2DA] flex items-center justify-center text-[#111111] smooth-press cursor-pointer shrink-0 disabled:opacity-50"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Interactive Crop Area */}
      <div className="flex flex-col items-center">
        <div
          role="application"
          aria-label="Área de recorte de imagem. Arraste para reposicionar e use o zoom para ajustar."
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUpOrCancel}
          onPointerCancel={handlePointerUpOrCancel}
          onWheel={handleWheel}
          style={{
            width: CROP_VIEWPORT_SIZE + 32,
            height: CROP_VIEWPORT_SIZE + 32,
          }}
          className={`relative rounded-[22px] bg-[#141519] dark:bg-[#0B0B0C] dark:border dark:border-[#2C2926] overflow-hidden touch-none select-none flex items-center justify-center ${
            isDragging ? "cursor-grabbing" : "cursor-grab"
          }`}
        >
          {!naturalSize && !loadError && (
            <div className="flex flex-col items-center gap-2 text-white/75 z-10">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span className="text-[11px] font-semibold">
                Carregando foto...
              </span>
            </div>
          )}

          {/* Source Image */}
          <img
            ref={imgRef}
            src={imageSrc}
            alt="Prévia para recorte"
            draggable={false}
            onLoad={(e) => {
              const target = e.currentTarget;
              if (target.naturalWidth > 0 && target.naturalHeight > 0) {
                setNaturalSize({
                  width: target.naturalWidth,
                  height: target.naturalHeight,
                });
                setLoadError("");
              } else {
                setLoadError("Não foi possível ler as dimensões da foto.");
              }
            }}
            onError={() => {
              setLoadError("Não foi possível carregar esta imagem.");
            }}
            style={
              naturalSize && layout
                ? {
                    width: `${preRotationWidth}px`,
                    height: `${preRotationHeight}px`,
                    maxWidth: "none",
                    maxHeight: "none",
                    transform: `translate(-50%, -50%) translate(${offset.offsetX}px, ${offset.offsetY}px) rotate(${rotation}deg)`,
                  }
                : { opacity: 0, position: "absolute" }
            }
            className="absolute left-1/2 top-1/2 pointer-events-none select-none will-change-transform"
          />

          {/* Crop Frame Vignette Mask */}
          <div
            style={{
              width: CROP_VIEWPORT_SIZE,
              height: CROP_VIEWPORT_SIZE,
              boxShadow: "0 0 0 9999px rgba(15, 17, 21, 0.58)",
            }}
            className={`relative pointer-events-none z-10 border-2 border-white/90 ${
              shape === "circle" ? "rounded-full" : "rounded-2xl"
            }`}
          >
            {/* Subtle Rule-of-Thirds Grid */}
            <div
              className={`absolute inset-0 overflow-hidden transition-opacity duration-150 ${
                shape === "circle" ? "rounded-full" : "rounded-2xl"
              } ${isDragging ? "opacity-75" : "opacity-30"}`}
            >
              <div className="absolute inset-x-0 top-1/3 h-px bg-white/50" />
              <div className="absolute inset-x-0 top-2/3 h-px bg-white/50" />
              <div className="absolute inset-y-0 left-1/3 w-px bg-white/50" />
              <div className="absolute inset-y-0 left-2/3 w-px bg-white/50" />
            </div>
          </div>
        </div>

        <p className="text-[11px] font-medium text-[#78716C] mt-2 text-center">
          Arraste a foto para enquadrar e ajuste o zoom abaixo
        </p>
      </div>

      {/* Zoom Slider + Quick Actions */}
      <div className="space-y-3 bg-[#FAF8F5] border border-[#EFECE6] rounded-2xl p-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label="Diminuir zoom"
            disabled={!naturalSize || zoom <= MIN_CROP_ZOOM}
            onClick={() => updateZoom(zoom - 0.15)}
            className="w-8 h-8 rounded-xl bg-white border border-[#E5E0D8] flex items-center justify-center text-[#111111] hover:bg-[#F3EFEA] cursor-pointer disabled:opacity-40 shrink-0"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          <input
            type="range"
            aria-label="Zoom do recorte"
            min={MIN_CROP_ZOOM}
            max={MAX_CROP_ZOOM}
            step={0.02}
            disabled={!naturalSize}
            value={zoom}
            onChange={(e) => updateZoom(Number(e.target.value))}
            className="flex-1 accent-[#141519] dark:accent-[#C5A880] cursor-pointer h-2"
          />

          <button
            type="button"
            aria-label="Aumentar zoom"
            disabled={!naturalSize || zoom >= MAX_CROP_ZOOM}
            onClick={() => updateZoom(zoom + 0.15)}
            className="w-8 h-8 rounded-xl bg-white border border-[#E5E0D8] flex items-center justify-center text-[#111111] hover:bg-[#F3EFEA] cursor-pointer disabled:opacity-40 shrink-0"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <span className="text-[11px] font-extrabold text-[#111111] w-9 text-right tabular-nums shrink-0">
            {zoom.toFixed(1)}x
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!naturalSize}
            onClick={handleRotate}
            className="py-2 px-3 rounded-xl bg-white border border-[#E5E0D8] hover:bg-[#F3EFEA] text-[#111111] text-[11px] font-bold flex items-center justify-center gap-1.5 smooth-press cursor-pointer disabled:opacity-40"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Girar 90°</span>
          </button>

          <button
            type="button"
            disabled={
              !naturalSize ||
              (zoom === 1 &&
                rotation === 0 &&
                offset.offsetX === 0 &&
                offset.offsetY === 0)
            }
            onClick={handleReset}
            className="py-2 px-3 rounded-xl bg-white border border-[#E5E0D8] hover:bg-[#F3EFEA] text-[#111111] text-[11px] font-bold flex items-center justify-center gap-1.5 smooth-press cursor-pointer disabled:opacity-40"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Centralizar</span>
          </button>
        </div>
      </div>

      {loadError && (
        <p
          role="alert"
          className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-center"
        >
          {loadError}
        </p>
      )}

      {/* Actions */}
      <div className="grid grid-cols-2 gap-2.5 pt-1">
        <button
          type="button"
          onClick={onCancel}
          disabled={processing}
          className="py-3 rounded-2xl bg-[#F4F1EC] hover:bg-[#EAE4DC] text-[#111111] text-xs font-extrabold smooth-press cursor-pointer disabled:opacity-50"
        >
          Cancelar
        </button>

        <button
          type="button"
          onClick={handleConfirmCrop}
          disabled={!naturalSize || processing}
          className="py-3 rounded-2xl bg-[#141519] hover:bg-zinc-800 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm smooth-press cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          {processing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Recortando...</span>
            </>
          ) : (
            <>
              <Check className="w-4 h-4 stroke-[2.5]" />
              <span>Aplicar Recorte</span>
            </>
          )}
        </button>
      </div>
    </>
  );
}

export function ImageCropModal({
  open,
  imageSrc,
  title = "Recortar Foto",
  subtitle = "Ajuste o enquadramento antes de enviar",
  shape = "rounded",
  outputSize = 720,
  quality = 0.88,
  onCancel,
  onConfirm,
}: ImageCropModalProps) {
  return (
    <AnimatedModal
      open={open && Boolean(imageSrc)}
      onClose={onCancel}
      maxWidthClass="max-w-[390px]"
      roundedClass="rounded-[28px]"
      paddingClass="p-5"
      centerOnMobile
      zIndexClass="z-[10050]"
    >
      {imageSrc && (
        <ImageCropStage
          key={imageSrc}
          imageSrc={imageSrc}
          title={title}
          subtitle={subtitle}
          shape={shape}
          outputSize={outputSize}
          quality={quality}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />
      )}
    </AnimatedModal>
  );
}
