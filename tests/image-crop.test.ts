import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  MAX_CROP_ZOOM,
  MIN_CROP_ZOOM,
  clampCropOffsets,
  clampCropZoom,
  computeCropDisplayLayout,
  computeCropSourceRect,
  getOrientedDimensions,
  normalizeRotation,
} from "@/lib/image-crop";

test("normalizeRotation e getOrientedDimensions tratam rotações de 0/90/180/270 graus", () => {
  assert.equal(normalizeRotation(0), 0);
  assert.equal(normalizeRotation(90), 90);
  assert.equal(normalizeRotation(180), 180);
  assert.equal(normalizeRotation(270), 270);
  assert.equal(normalizeRotation(360), 0);
  assert.equal(normalizeRotation(-90), 270);

  assert.deepEqual(getOrientedDimensions(1200, 800, 0), {
    width: 1200,
    height: 800,
  });
  assert.deepEqual(getOrientedDimensions(1200, 800, 90), {
    width: 800,
    height: 1200,
  });
  assert.deepEqual(getOrientedDimensions(1200, 800, 270), {
    width: 800,
    height: 1200,
  });
});

test("clampCropZoom e clampCropOffsets impedem bordas vazias ao arrastar a imagem", () => {
  assert.equal(clampCropZoom(0.5), MIN_CROP_ZOOM);
  assert.equal(clampCropZoom(99), MAX_CROP_ZOOM);
  assert.equal(clampCropZoom(1.75), 1.75);

  // Imagem 1000x500 em viewport 256x256 com zoom 1: display = 512x256 -> maxOffsetX = 128, maxOffsetY = 0
  const layout = computeCropDisplayLayout({
    naturalWidth: 1000,
    naturalHeight: 500,
    viewportWidth: 256,
    viewportHeight: 256,
    zoom: 1,
    rotation: 0,
  });

  assert.equal(Math.round(layout.displayWidth), 512);
  assert.equal(Math.round(layout.displayHeight), 256);
  assert.equal(Math.round(layout.maxOffsetX), 128);
  assert.equal(Math.round(layout.maxOffsetY), 0);

  const clamped = clampCropOffsets({
    naturalWidth: 1000,
    naturalHeight: 500,
    viewportWidth: 256,
    viewportHeight: 256,
    zoom: 1,
    rotation: 0,
    offsetX: 500,
    offsetY: -80,
  });

  assert.equal(Math.round(clamped.offsetX), 128);
  assert.equal(Math.round(clamped.offsetY), 0);
});

test("computeCropSourceRect calcula coordenadas exatas no centro, nas bordas, com zoom e com rotação", () => {
  // Centro em 1000x500 (zoom 1) -> recorta quadrado central 500x500 em sx=250, sy=0
  const centerRect = computeCropSourceRect({
    naturalWidth: 1000,
    naturalHeight: 500,
    viewportWidth: 256,
    viewportHeight: 256,
    zoom: 1,
    rotation: 0,
    offsetX: 0,
    offsetY: 0,
  });
  assert.equal(Math.round(centerRect.sx), 250);
  assert.equal(Math.round(centerRect.sy), 0);
  assert.equal(Math.round(centerRect.sw), 500);
  assert.equal(Math.round(centerRect.sh), 500);

  // Arrastar tudo para direita (offsetX = +128) -> mostra borda esquerda (sx = 0)
  const leftEdgeRect = computeCropSourceRect({
    naturalWidth: 1000,
    naturalHeight: 500,
    viewportWidth: 256,
    viewportHeight: 256,
    zoom: 1,
    rotation: 0,
    offsetX: 999,
    offsetY: 0,
  });
  assert.equal(Math.round(leftEdgeRect.sx), 0);
  assert.equal(Math.round(leftEdgeRect.sw), 500);

  // Zoom 2x em quadrado 1000x1000 -> recorta 500x500 central (sx=250, sy=250)
  const zoomedRect = computeCropSourceRect({
    naturalWidth: 1000,
    naturalHeight: 1000,
    viewportWidth: 256,
    viewportHeight: 256,
    zoom: 2,
    rotation: 0,
    offsetX: 0,
    offsetY: 0,
  });
  assert.equal(Math.round(zoomedRect.sx), 250);
  assert.equal(Math.round(zoomedRect.sy), 250);
  assert.equal(Math.round(zoomedRect.sw), 500);
  assert.equal(Math.round(zoomedRect.sh), 500);

  // Rotação 90° em 1000x500 -> dimensão orientada 500x1000, centro em sx=0, sy=250
  const rotatedRect = computeCropSourceRect({
    naturalWidth: 1000,
    naturalHeight: 500,
    viewportWidth: 256,
    viewportHeight: 256,
    zoom: 1,
    rotation: 90,
    offsetX: 0,
    offsetY: 0,
  });
  assert.equal(Math.round(rotatedRect.sx), 0);
  assert.equal(Math.round(rotatedRect.sy), 250);
  assert.equal(Math.round(rotatedRect.sw), 500);
  assert.equal(Math.round(rotatedRect.sh), 500);
});

test("todos os uploads de foto do admin passam pelo ImageCropModal antes de aplicar/enviar", () => {
  const adminSource = readFileSync(
    path.join(process.cwd(), "src/app/admin/page.tsx"),
    "utf8"
  );

  assert.match(adminSource, /<ImageCropModal/);
  assert.match(adminSource, /openCropForFile\(file,\s*"profile"\)/);
  assert.match(adminSource, /openCropForFile\(file,\s*"service"\)/);
  assert.doesNotMatch(adminSource, /readImageFileAsDataUrl/);
});
