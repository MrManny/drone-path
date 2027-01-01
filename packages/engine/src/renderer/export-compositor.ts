import type { HeadingFormat, HudLayout, HudPosition } from '../config.js';
import type { SceneData } from './scene.js';
import {
  BOTTOM_CHROME_CLEARANCE_PX,
  EXPORT_HUD_LABELS,
  formatHeadingDegrees,
  HEADING_ARROW_PATH,
} from './dom.js';
import { computeScale, metersPerPixel, scaleBarMeters } from './framemath.js';
import type { Theme } from './theme.js';
import { themeFor } from './theme.js';
import { parseAttributionCredits } from './tilesources.js';
import { lastIndexAtOrBefore } from './trail.js';

const TILE_SIZE_PX = 256;
const MAX_MERCATOR_LAT = 85.05112878;
const DEG_TO_RAD = Math.PI / 180;
const FONT_FAMILY = '"Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const DRONE_ARROW_PATH = 'M12 1.8 L21 22 L12 16.9 L3 22 Z';

// Cap the stitched offscreen basemap so ultra-long flights stay within browser
// canvas limits and reasonable memory; larger flights fall back to per-frame tile blits.
const MAX_BASE_CANVAS_DIM = 8192;
const MAX_BASE_CANVAS_PIXELS = 32_000_000;

interface Point2D {
  x: number;
  y: number;
}

export interface Compositor {
  ready: Promise<void>;
  renderFrame(i: number): void;
}

type DrawingContext = Pick<CanvasRenderingContext2D,
  | 'arc' | 'beginPath' | 'clip' | 'closePath' | 'createRadialGradient' | 'fillRect'
  | 'fillStyle' | 'fillText' | 'font' | 'globalAlpha' | 'lineCap' | 'lineJoin' | 'lineTo'
  | 'lineWidth' | 'moveTo' | 'quadraticCurveTo' | 'restore' | 'rotate' | 'save' | 'scale'
  | 'setLineDash' | 'shadowBlur' | 'shadowColor' | 'shadowOffsetX' | 'shadowOffsetY'
  | 'strokeStyle' | 'textBaseline' | 'translate'
> & { measureText(text: string): { width: number } };

type BasicContext = DrawingContext & { fill(): void; stroke(): void };
type MakeCanvas<Canvas> = (width: number, height: number) => { canvas: Canvas; ctx: BasicContext };

type SurfaceContext<Image, Path> = DrawingContext & {
  drawImage: {
    (image: Image, x: number, y: number): void;
    (image: Image, x: number, y: number, w: number, h: number): void;
    (image: Image, sx: number, sy: number, sw: number, sh: number, x: number, y: number, w: number, h: number): void;
  };
  fill(path?: Path): void;
  stroke(path?: Path): void;
};

interface CompositorPlatform<Canvas, Image, Path> {
  createCanvas: (width: number, height: number) => {
    canvas: Canvas;
    ctx: SurfaceContext<Canvas | Image, Path>;
  };
  createPath2D(svg: string): Path;
  loadTile(z: number, x: number, y: number): Promise<Image | null>;
  disposeTile?(image: Image): void;
}

export function projectMercator(lon: number, lat: number, zoom: number): Point2D {
  const scale = TILE_SIZE_PX * Math.pow(2, zoom);
  const x = ((lon + 180) / 360) * scale;
  const clamped = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const sinLat = Math.sin(clamped * DEG_TO_RAD);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function strokePolyline(
  ctx: BasicContext,
  points: readonly Point2D[],
  count: number,
  tip: Point2D | null,
  offsetX: number,
  offsetY: number,
): void {
  const total = count + (tip ? 1 : 0);
  if (total < 2) return;
  ctx.beginPath();
  const first = count > 0 ? points[0] : tip!;
  ctx.moveTo(first.x + offsetX, first.y + offsetY);
  for (let j = 1; j < count; j++) {
    ctx.lineTo(points[j].x + offsetX, points[j].y + offsetY);
  }
  if (tip && count > 0) {
    ctx.lineTo(tip.x + offsetX, tip.y + offsetY);
  }
  ctx.stroke();
}

function drawGhostTrail(
  ctx: BasicContext,
  trailPx: readonly Point2D[],
  theme: Theme,
  scale: number,
  offsetX: number,
  offsetY: number,
): void {
  if (trailPx.length < 2) return;
  const dash = [Math.round(7 * scale), Math.round(9 * scale)];
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(dash);
  if (theme.ghostCasing) {
    ctx.strokeStyle = theme.ghostCasing;
    ctx.lineWidth = Math.max(3, 4.6 * scale);
    ctx.globalAlpha = 1;
    strokePolyline(ctx, trailPx, trailPx.length, null, offsetX, offsetY);
  }
  ctx.strokeStyle = theme.ghost;
  ctx.lineWidth = Math.max(2, 2.8 * scale);
  ctx.globalAlpha = theme.ghostOpacity;
  strokePolyline(ctx, trailPx, trailPx.length, null, offsetX, offsetY);
  ctx.restore();
}

function drawActiveTrail(
  ctx: BasicContext,
  trailPx: readonly Point2D[],
  count: number,
  tip: Point2D | null,
  theme: Theme,
  scale: number,
  offsetX: number,
  offsetY: number,
): void {
  if (count + (tip ? 1 : 0) < 2) return;
  const wCore = Math.max(3, 5.5 * scale);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.strokeStyle = theme.glow;
  ctx.lineWidth = wCore * 2.6;
  ctx.globalAlpha = 1;
  strokePolyline(ctx, trailPx, count, tip, offsetX, offsetY);

  ctx.strokeStyle = theme.casing;
  ctx.lineWidth = wCore * 1.6;
  ctx.globalAlpha = 0.9;
  strokePolyline(ctx, trailPx, count, tip, offsetX, offsetY);

  ctx.strokeStyle = theme.trailCore;
  ctx.lineWidth = wCore;
  ctx.globalAlpha = 1;
  strokePolyline(ctx, trailPx, count, tip, offsetX, offsetY);
  ctx.restore();
}

function drawStartDot(
  ctx: BasicContext,
  pt: Point2D,
  theme: Theme,
  scale: number,
  offsetX: number,
  offsetY: number,
): void {
  const radius = Math.round(7 * scale);
  ctx.save();
  ctx.beginPath();
  ctx.arc(pt.x + offsetX, pt.y + offsetY, radius, 0, Math.PI * 2);
  ctx.fillStyle = theme.core;
  ctx.fill();
  ctx.lineWidth = Math.max(2, 2 * scale);
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.restore();
}

interface DroneSprite<Canvas> {
  canvas: Canvas;
  half: number;
  arrowSize: number;
}

function buildDroneDiscSprite<Canvas>(
  theme: Theme,
  scale: number,
  makeCanvas: MakeCanvas<Canvas>,
): DroneSprite<Canvas> {
  const size = Math.round(46 * scale);
  const r = size / 2;
  const glowSpread = Math.round(7 * scale);
  const shadowBlur = Math.round(12 * scale);
  const shadowOffsetY = Math.round(3 * scale);
  const borderW = Math.max(2, Math.round(2.2 * scale));
  const pad = Math.ceil(Math.max(glowSpread, shadowBlur + shadowOffsetY) + 4);
  const dim = size + pad * 2;
  const half = dim / 2;
  const { canvas, ctx } = makeCanvas(dim, dim);

  // Drop shadow behind disc
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = shadowBlur;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = shadowOffsetY;
  ctx.beginPath();
  ctx.arc(half, half, r, 0, Math.PI * 2);
  ctx.fillStyle = theme.discBg;
  ctx.fill();
  ctx.restore();

  // Outer glow ring (box-shadow: 0 0 0 7*scale theme.glow)
  ctx.save();
  ctx.beginPath();
  ctx.arc(half, half, r + glowSpread / 2, 0, Math.PI * 2);
  ctx.lineWidth = glowSpread;
  ctx.strokeStyle = theme.glow;
  ctx.stroke();
  ctx.restore();

  // Disc fill + white border
  ctx.save();
  ctx.beginPath();
  ctx.arc(half, half, r - borderW / 2, 0, Math.PI * 2);
  ctx.fillStyle = theme.discBg;
  ctx.fill();
  ctx.lineWidth = borderW;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.stroke();
  ctx.restore();

  return { canvas, half, arrowSize: size * 0.72 };
}

function drawVignette(
  ctx: BasicContext,
  width: number,
  height: number,
  vignetteAlpha: number,
): void {
  if (vignetteAlpha <= 0) return;
  const cx = width * 0.5;
  const cy = height * 0.44;
  const rx = width * 0.78;
  const ry = height * 0.78;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(rx, ry);
  const grad = ctx.createRadialGradient(0, 0, 0.52, 0, 0, 1);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, `rgba(0,0,0,${vignetteAlpha})`);
  ctx.fillStyle = grad;
  ctx.fillRect(-cx / rx, -cy / ry, width / rx, height / ry);
  ctx.restore();
}

function drawScaleBar(
  ctx: BasicContext,
  height: number,
  latC: number,
  zoom: number,
  scale: number,
): void {
  const mPerPx = metersPerPixel(latC, zoom);
  const bestM = scaleBarMeters(mPerPx, 110 * scale);
  const barW = Math.round(bestM / mPerPx);
  const label = bestM >= 1000 ? `${bestM / 1000} km` : `${bestM} m`;

  const left = Math.round(10 * scale);
  const bottom = Math.round(8 * scale);
  const barH = Math.max(4, Math.round(5 * scale));
  const fontSize = Math.round(11 * scale);
  const barBottom = height - bottom;
  const barTop = barBottom - barH;

  ctx.save();
  ctx.font = `400 ${fontSize}px ${FONT_FAMILY}`;
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'bottom';
  ctx.shadowColor = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur = 2;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 1;
  ctx.fillText(label, left, barTop - 2);

  // U-shaped scale bar (left, bottom, right 1px strokes)
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 2;
  ctx.shadowOffsetY = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left + 0.5, barTop);
  ctx.lineTo(left + 0.5, barBottom - 0.5);
  ctx.lineTo(left + barW - 0.5, barBottom - 0.5);
  ctx.lineTo(left + barW - 0.5, barTop);
  ctx.stroke();
  ctx.restore();
}

function wrapTextLines(
  ctx: BasicContext,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && ctx.measureText(candidate).width > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawAttribution(
  ctx: BasicContext,
  width: number,
  height: number,
  attributionHtml: string,
  scale: number,
): number {
  const plain = parseAttributionCredits(attributionHtml)
    .map((segs) => segs.map((s) => s.text).join(''))
    .join(' | ')
    .trim();
  if (!plain) return 0;

  const fontSize = Math.round(11 * scale);
  const lineHeight = Math.round(fontSize * 1.35);
  const padY = Math.round(2 * scale);
  const padX = Math.round(8 * scale);
  const radius = Math.round(4 * scale);
  const maxBoxW = Math.floor(width * 0.72);
  const maxTextW = Math.max(40, maxBoxW - padX * 2);

  ctx.save();
  ctx.font = `400 ${fontSize}px ${FONT_FAMILY}`;
  const lines = wrapTextLines(ctx, plain, maxTextW);
  let textW = 0;
  for (const line of lines) {
    textW = Math.max(textW, ctx.measureText(line).width);
  }
  const boxW = Math.min(maxBoxW, Math.ceil(textW) + padX * 2);
  const boxH = lines.length * lineHeight + padY * 2;
  const x = width - boxW;
  const y = height - boxH;

  ctx.fillStyle = 'rgba(12, 14, 22, 0.8)';
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(width, y);
  ctx.lineTo(width, height);
  ctx.lineTo(x, height);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], x + padX, y + padY + lineHeight * (i + 0.5));
  }
  ctx.restore();
  return boxH;
}

function buildStaticOverlay<Canvas>(
  data: SceneData,
  theme: Theme,
  scale: number,
  latC: number,
  makeCanvas: MakeCanvas<Canvas>,
): { canvas: Canvas; attrHeight: number } {
  const { canvas, ctx } = makeCanvas(data.width, data.height);
  drawVignette(ctx, data.width, data.height, theme.vignette);
  drawScaleBar(ctx, data.height, latC, data.zoom, scale);
  const attrHeight =
    data.attributionOnMap !== false
      ? drawAttribution(ctx, data.width, data.height, data.attribution, scale)
      : 0;
  return { canvas, attrHeight };
}

function roundRectPath(
  ctx: BasicContext,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const cr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + cr, y);
  ctx.lineTo(x + w - cr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + cr);
  ctx.lineTo(x + w, y + h - cr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - cr, y + h);
  ctx.lineTo(x + cr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - cr);
  ctx.lineTo(x, y + cr);
  ctx.quadraticCurveTo(x, y, x + cr, y);
  ctx.closePath();
}

interface ChipSpec {
  label: string;
  value: string | null;
  unit?: string;
  arrowDeg?: number | null;
}

interface MeasuredHudChip {
  chip: ChipSpec;
  boxW: number;
  boxH: number;
  labelW: number;
  middleW: number;
  hasArrow: boolean;
  labelFont: string;
  valueFont: string;
  unitFont: string;
  padLeft: number;
  gap: number;
  radius: number;
  accentW: number;
  arrowSlot: number;
}

function measureHudChip(
  ctx: DrawingContext,
  chip: ChipSpec,
  scale: number,
): MeasuredHudChip {
  const fontSize = Math.round(14 * scale);
  const labelSize = Math.max(7, Math.round(fontSize * 0.62));
  const unitSize = Math.max(8, Math.round(fontSize * 0.72));
  const padY = Math.round(4 * scale);
  const padRight = Math.round(11 * scale);
  const padLeft = Math.round(10 * scale);
  const gap = Math.round(5 * scale);
  const radius = Math.round(10 * scale);
  const accentW = Math.max(3, Math.round(3 * scale));
  const arrowSlot = Math.round(16 * scale);

  const labelFont = `700 ${labelSize}px ${FONT_FAMILY}`;
  const valueFont = `600 ${fontSize}px ${FONT_FAMILY}`;
  const unitFont = `500 ${unitSize}px ${FONT_FAMILY}`;

  ctx.save();
  ctx.font = labelFont;
  const labelW = ctx.measureText(chip.label).width;

  const hasArrow = chip.arrowDeg !== undefined && chip.arrowDeg !== null;
  let middleW: number;
  if (hasArrow) {
    middleW = arrowSlot;
  } else {
    ctx.font = valueFont;
    middleW = ctx.measureText(chip.value ?? '--').width;
  }

  let unitW = 0;
  if (chip.unit) {
    ctx.font = unitFont;
    unitW = ctx.measureText(chip.unit).width;
  }
  ctx.restore();

  const contentW = labelW + gap + middleW + (chip.unit ? gap + unitW : 0);
  const boxW = Math.ceil(padLeft + contentW + padRight);
  const contentH = Math.max(Math.round(fontSize * 1.25), hasArrow ? arrowSlot : 0);
  const boxH = contentH + padY * 2;

  return {
    chip,
    boxW,
    boxH,
    labelW,
    middleW,
    hasArrow,
    labelFont,
    valueFont,
    unitFont,
    padLeft,
    gap,
    radius,
    accentW,
    arrowSlot,
  };
}

function drawMeasuredHudChip<Path>(
  ctx: DrawingContext & { fill(path?: Path): void; stroke(): void },
  x: number,
  y: number,
  m: MeasuredHudChip,
  theme: Theme,
  scale: number,
  headingArrowPath: Path,
): void {
  const {
    chip,
    boxW,
    boxH,
    labelW,
    middleW,
    hasArrow,
    labelFont,
    valueFont,
    unitFont,
    padLeft,
    gap,
    radius,
    accentW,
    arrowSlot,
  } = m;

  ctx.save();

  // Background + drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.30)';
  ctx.shadowBlur = Math.round(18 * scale);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = Math.round(6 * scale);
  roundRectPath(ctx, x, y, boxW, boxH, radius);
  ctx.fillStyle = theme.chipBg;
  ctx.fill();
  ctx.restore();

  // Left accent bar clipped inside rounded pill
  ctx.save();
  roundRectPath(ctx, x, y, boxW, boxH, radius);
  ctx.clip();
  ctx.fillStyle = theme.core;
  ctx.fillRect(x, y, accentW, boxH);
  ctx.restore();

  // Crisp 1px border
  roundRectPath(ctx, x + 0.5, y + 0.5, boxW - 1, boxH - 1, radius);
  ctx.strokeStyle = theme.chipBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Content
  const midY = y + boxH / 2;
  let curX = x + padLeft;

  ctx.font = labelFont;
  ctx.fillStyle = theme.core;
  ctx.globalAlpha = 0.95;
  ctx.textBaseline = 'middle';
  ctx.fillText(chip.label, curX, midY + 0.5);
  ctx.globalAlpha = 1;
  curX += labelW + gap;

  if (hasArrow) {
    const cx = curX + arrowSlot / 2;
    const cy = midY;
    const svgScale = arrowSlot / 24;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((chip.arrowDeg! * Math.PI) / 180);
    ctx.scale(svgScale, svgScale);
    ctx.translate(-12, -12);
    ctx.fillStyle = theme.chipFg;
    ctx.fill(headingArrowPath);
    ctx.restore();
    curX += arrowSlot;
  } else {
    ctx.font = valueFont;
    ctx.fillStyle = theme.chipFg;
    ctx.textBaseline = 'middle';
    ctx.fillText(chip.value ?? '--', curX, midY);
    curX += middleW;
  }

  if (chip.unit) {
    curX += gap;
    ctx.font = unitFont;
    ctx.fillStyle = theme.chipUnit;
    ctx.textBaseline = 'middle';
    ctx.fillText(chip.unit, curX, midY + 0.5);
  }

  ctx.restore();
}

interface HudFrameGeometry {
  width: number;
  height: number;
  frameScale: number;
  attrHeight: number;
  hudPosition: HudPosition;
}

function drawHud<Path>(
  ctx: DrawingContext & { fill(path?: Path): void; stroke(): void },
  hud: HudLayout,
  headingFormat: HeadingFormat,
  headingDeg: number | null | undefined,
  alt: number | null | undefined,
  speed: number | null | undefined,
  theme: Theme,
  scale: number,
  headingArrowPath: Path,
  frame: HudFrameGeometry,
): void {
  const specs: ChipSpec[] = [];
  if (hud.heading) {
    const missing = headingDeg === null || headingDeg === undefined;
    specs.push(
      headingFormat === 'degrees'
        ? { label: EXPORT_HUD_LABELS.heading, value: missing ? '--' : formatHeadingDegrees(headingDeg) }
        : { label: EXPORT_HUD_LABELS.heading, value: missing ? '--' : null, arrowDeg: missing ? null : headingDeg },
    );
  }
  if (hud.alt) {
    const missing = alt === null || alt === undefined;
    specs.push({
      label: EXPORT_HUD_LABELS.alt,
      value: missing ? '--' : String(Math.round(alt)),
      unit: 'm',
    });
  }
  if (hud.speed) {
    const missing = speed === null || speed === undefined;
    specs.push({
      label: EXPORT_HUD_LABELS.speed,
      value: missing ? '--' : speed.toFixed(1),
      unit: 'm/s',
    });
  }
  if (specs.length === 0) return;

  const measured = specs.map((spec) => measureHudChip(ctx, spec, scale));
  const margin = Math.round(14 * scale);
  const gap = Math.round(6 * scale);
  const isBottom = frame.hudPosition.startsWith('bottom-');
  const isCenter = frame.hudPosition.endsWith('-center');
  const isRight = frame.hudPosition.endsWith('-right');
  const baseBottom = Math.round(BOTTOM_CHROME_CLEARANCE_PX * frame.frameScale);
  const bottomOffset =
    (frame.hudPosition === 'bottom-left' ? baseBottom : Math.max(baseBottom, frame.attrHeight)) +
    margin;

  if (isCenter) {
    const totalW =
      measured.reduce((sum, m) => sum + m.boxW, 0) + gap * (measured.length - 1);
    const maxH = measured.reduce((max, m) => Math.max(max, m.boxH), 0);
    let curX = Math.round((frame.width - totalW) / 2);
    const rowTop = isBottom ? frame.height - bottomOffset - maxH : margin;
    for (const m of measured) {
      const y = rowTop + Math.round((maxH - m.boxH) / 2);
      drawMeasuredHudChip(ctx, curX, y, m, theme, scale, headingArrowPath);
      curX += m.boxW + gap;
    }
    return;
  }

  const totalH =
    measured.reduce((sum, m) => sum + m.boxH, 0) + gap * (measured.length - 1);
  let curY = isBottom ? frame.height - bottomOffset - totalH : margin;
  for (const m of measured) {
    const x = isRight ? frame.width - margin - m.boxW : margin;
    drawMeasuredHudChip(ctx, x, curY, m, theme, scale, headingArrowPath);
    curY += m.boxH + gap;
  }
}

export function createExportCompositor<Canvas, Image, Path>(
  ctx: SurfaceContext<Canvas | Image, Path>,
  data: SceneData,
  platform: CompositorPlatform<Canvas, Image, Path>,
): Compositor {
  const { width, height, zoom } = data;
  const { createCanvas: makeCanvas } = platform;

  const theme = themeFor(data.style, data.trailColor);
  const scale = computeScale(width, height);
  const headingFormat: HeadingFormat = data.headingFormat ?? 'arrow';
  const tileZoom = data.tileSource.maxNativeZoom
    ? Math.min(zoom, data.tileSource.maxNativeZoom)
    : zoom;
  const tileScale = Math.pow(2, zoom - tileZoom);
  const tileDrawSize = TILE_SIZE_PX * tileScale;
  const tileCount = Math.pow(2, tileZoom);
  const maxTileIndex = tileCount - 1;
  const wrapTileX = (tx: number): number => ((tx % tileCount) + tileCount) % tileCount;

  // Pre-project every frame and decimated trail vertex once.
  const framePx: Point2D[] = new Array(data.lat.length);
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < data.lat.length; i++) {
    const la = data.lat[i];
    const lo = data.lon[i];
    if (la < minLat) minLat = la;
    if (la > maxLat) maxLat = la;
    const p = projectMercator(lo, la, zoom);
    framePx[i] = p;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const trailPx: Point2D[] = new Array(data.trailLat.length);
  for (let i = 0; i < data.trailLat.length; i++) {
    trailPx[i] = projectMercator(data.trailLon[i], data.trailLat[i], zoom);
  }

  const overviewCenter = projectMercator(data.center.lon, data.center.lat, zoom);
  const latC = data.view === 'follow' ? (minLat + maxLat) / 2 : data.center.lat;

  const worldMinX = (data.view === 'follow' ? minX : overviewCenter.x) - width / 2;
  const worldMaxX = (data.view === 'follow' ? maxX : overviewCenter.x) + width / 2;
  const worldMinY = (data.view === 'follow' ? minY : overviewCenter.y) - height / 2;
  const worldMaxY = (data.view === 'follow' ? maxY : overviewCenter.y) + height / 2;

  const originX = Math.floor(worldMinX);
  const originY = Math.floor(worldMinY);
  const baseW = Math.ceil(worldMaxX - originX);
  const baseH = Math.ceil(worldMaxY - originY);
  const useStitchedBase =
    baseW <= MAX_BASE_CANVAS_DIM &&
    baseH <= MAX_BASE_CANVAS_DIM &&
    baseW * baseH <= MAX_BASE_CANVAS_PIXELS;

  // Compute the exact set of visible tiles needed across all frames, wrapping
  // tile columns across the ±180° antimeridian so viewports there stay seamless.
  const neededTiles = new Map<string, { wx: number; y: number }>();
  const tilePlacements = new Map<string, { tx: number; wx: number; y: number }>();
  const addBox = (cx: number, cy: number): void => {
    const xMin = Math.floor((cx - width / 2) / tileDrawSize);
    const xMax = Math.floor((cx + width / 2) / tileDrawSize);
    const yMin = Math.max(0, Math.floor((cy - height / 2) / tileDrawSize));
    const yMax = Math.min(maxTileIndex, Math.floor((cy + height / 2) / tileDrawSize));
    for (let tx = xMin; tx <= xMax; tx++) {
      const wx = wrapTileX(tx);
      for (let ty = yMin; ty <= yMax; ty++) {
        const fetchKey = `${wx},${ty}`;
        if (!neededTiles.has(fetchKey)) neededTiles.set(fetchKey, { wx, y: ty });
        const placeKey = `${tx},${ty}`;
        if (!tilePlacements.has(placeKey)) tilePlacements.set(placeKey, { tx, wx, y: ty });
      }
    }
  };

  if (data.view === 'follow') {
    for (let i = 0; i < framePx.length; i++) {
      addBox(framePx[i].x, framePx[i].y);
    }
  } else {
    addBox(overviewCenter.x, overviewCenter.y);
  }

  let baseCanvas: Canvas | null = null;
  const tileBitmaps = new Map<string, Image>();
  const { canvas: overlayCanvas, attrHeight } = buildStaticOverlay(data, theme, scale, latC, makeCanvas);
  const hudPosition: HudPosition = data.hudPosition ?? 'top-left';
  const droneSprite = buildDroneDiscSprite(theme, scale, makeCanvas);
  const droneArrowPath = platform.createPath2D(DRONE_ARROW_PATH);
  const headingArrowPath = platform.createPath2D(HEADING_ARROW_PATH);

  const ready = (async (): Promise<void> => {
    const entries = [...neededTiles.entries()];
    const loaded = await Promise.all(
      entries.map(async ([key, t]) => {
        const bmp = await platform.loadTile(tileZoom, t.wx, t.y);
        return { key, bmp };
      }),
    );

    if (useStitchedBase) {
      const loadedByKey = new Map<string, Image>();
      for (const { key, bmp } of loaded) {
        if (bmp) loadedByKey.set(key, bmp);
      }
      const stitched = makeCanvas(baseW, baseH);
      stitched.ctx.fillStyle = data.tileSource.bg;
      stitched.ctx.fillRect(0, 0, baseW, baseH);
      for (const { tx, wx, y } of tilePlacements.values()) {
        const bmp = loadedByKey.get(`${wx},${y}`);
        if (!bmp) continue;
        stitched.ctx.drawImage(
          bmp,
          tx * tileDrawSize - originX,
          y * tileDrawSize - originY,
          tileDrawSize,
          tileDrawSize,
        );
      }
      for (const bmp of loadedByKey.values()) platform.disposeTile?.(bmp);
      drawGhostTrail(stitched.ctx, trailPx, theme, scale, -originX, -originY);
      baseCanvas = stitched.canvas;
    } else {
      for (const { key, bmp } of loaded) {
        if (bmp) tileBitmaps.set(key, bmp);
      }
    }
  })();

  function renderFrame(i: number): void {
    const cam = data.view === 'follow' ? framePx[i] : overviewCenter;
    const offsetX = width / 2 - cam.x;
    const offsetY = height / 2 - cam.y;

    // 1. Background + map tiles + ghost trail
    if (baseCanvas) {
      const sx = cam.x - width / 2 - originX;
      const sy = cam.y - height / 2 - originY;
      ctx.drawImage(baseCanvas, sx, sy, width, height, 0, 0, width, height);
    } else {
      ctx.fillStyle = data.tileSource.bg;
      ctx.fillRect(0, 0, width, height);
      const xMin = Math.floor((cam.x - width / 2) / tileDrawSize);
      const xMax = Math.floor((cam.x + width / 2) / tileDrawSize);
      const yMin = Math.max(0, Math.floor((cam.y - height / 2) / tileDrawSize));
      const yMax = Math.min(maxTileIndex, Math.floor((cam.y + height / 2) / tileDrawSize));
      for (let tx = xMin; tx <= xMax; tx++) {
        const wx = wrapTileX(tx);
        for (let ty = yMin; ty <= yMax; ty++) {
          const bmp = tileBitmaps.get(`${wx},${ty}`);
          if (!bmp) continue;
          ctx.drawImage(
            bmp,
            tx * tileDrawSize + offsetX,
            ty * tileDrawSize + offsetY,
            tileDrawSize,
            tileDrawSize,
          );
        }
      }
      drawGhostTrail(ctx, trailPx, theme, scale, offsetX, offsetY);
    }

    // 2. Active trail
    let end = lastIndexAtOrBefore(data.trailFrame, i);
    const tip = i >= 0 && i < framePx.length ? framePx[i] : null;
    if (tip !== null && end >= 0 && data.trailFrame[end] === i) end -= 1;
    drawActiveTrail(ctx, trailPx, end + 1, tip, theme, scale, offsetX, offsetY);

    // 3. Start dot (above active trail, below drone marker)
    if (framePx.length > 0) {
      drawStartDot(ctx, framePx[0], theme, scale, offsetX, offsetY);
    }

    // 4. Drone marker
    if (tip !== null) {
      const dx = tip.x + offsetX;
      const dy = tip.y + offsetY;
      ctx.drawImage(droneSprite.canvas, dx - droneSprite.half, dy - droneSprite.half);
      if (data.hud.heading) {
        const deg = data.headingDeg[i] ?? 0;
        const svgScale = droneSprite.arrowSize / 24;
        ctx.save();
        ctx.translate(dx, dy);
        ctx.rotate((deg * Math.PI) / 180);
        ctx.scale(svgScale, svgScale);
        ctx.translate(-12, -12);
        ctx.fillStyle = theme.core;
        ctx.fill(droneArrowPath);
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 0.9;
        ctx.lineJoin = 'round';
        ctx.stroke(droneArrowPath);
        ctx.restore();
      }
    }

    // 5. Pre-rendered static overlays (vignette, scale bar, attribution)
    ctx.drawImage(overlayCanvas, 0, 0);

    // 6. Dynamic HUD chips
    if (data.hudPills !== false) {
      const chipScale = scale * (data.hudScale ?? 1);
      drawHud(
        ctx,
        data.hud,
        headingFormat,
        data.headingDeg[i],
        data.alt[i],
        data.speed[i],
        theme,
        chipScale,
        headingArrowPath,
        { width, height, frameScale: scale, attrHeight, hudPosition },
      );
    }
  }

  return { ready, renderFrame };
}
