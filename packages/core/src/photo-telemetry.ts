import { open } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';

import { ERR_NO_TELEMETRY, codedError } from './errors.js';
import { isGpsFix } from './geo.js';
import type { TrackRecord } from './track.js';

export type PhotoTelemetrySource = 'xmp' | 'exif';

export interface PhotoVelocity {
  x: number | null;
  y: number | null;
  z: number | null;
}

export interface PhotoOptics {
  focalLengthMm: number | null;
  focalLength35mm: number | null;
  digitalZoomRatio: number | null;
}

export interface PhotoExposure {
  shutterTimeSec: number | null;
  fNumber: number | null;
  iso: number | null;
}

export interface PhotoDimensions {
  width: number;
  height: number;
}

export interface PhotoTelemetry {
  source: PhotoTelemetrySource;
  lat: number | null;
  lng: number | null;
  altAbs: number | null;
  altRel: number | null;
  gimbalYawDeg: number | null;
  gimbalPitchDeg: number | null;
  gimbalRollDeg: number | null;
  flightYawDeg: number | null;
  flightPitchDeg: number | null;
  flightRollDeg: number | null;
  velocity: PhotoVelocity | null;
  createdAt: string | null;
  optics: PhotoOptics;
  exposure: PhotoExposure;
  dimensions: PhotoDimensions | null;
  make: string | null;
  model: string | null;
}

export type PhotoTelemetryMethod = 'photo-xmp' | 'photo-exif';

export function photoTelemetryMethod(source: PhotoTelemetrySource): PhotoTelemetryMethod {
  return source === 'xmp' ? 'photo-xmp' : 'photo-exif';
}

/** The photo as a single track record at t=0; `yawDeg` is aircraft yaw, as for video records. */
export function photoTrackRecord(photo: PhotoTelemetry): TrackRecord {
  return {
    tSec: 0,
    lat: photo.lat,
    lng: photo.lng,
    altAbs: photo.altAbs,
    altRel: photo.altRel,
    gimbalYawDeg: photo.gimbalYawDeg,
    gimbalPitchDeg: photo.gimbalPitchDeg,
    gimbalRollDeg: photo.gimbalRollDeg,
    yawDeg: photo.flightYawDeg,
    pitchDeg: photo.flightPitchDeg,
    rollDeg: photo.flightRollDeg,
    iso: photo.exposure.iso,
    shutterTime: photo.exposure.shutterTimeSec,
  };
}

const JPEG_SOI = 0xffd8;
const MARKER_APP1 = 0xffe1;
const MARKER_SOS = 0xffda;
const MARKER_EOI = 0xffd9;

const EXIF_HEADER = Buffer.from('Exif\0\0', 'ascii');
const XMP_HEADER = Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'ascii');

const TIFF_LITTLE_ENDIAN = 0x4949;
const TIFF_BIG_ENDIAN = 0x4d4d;
const TIFF_MAGIC = 42;

const TAG_IMAGE_WIDTH = 0x0100;
const TAG_IMAGE_LENGTH = 0x0101;
const TAG_MAKE = 0x010f;
const TAG_MODEL = 0x0110;
const TAG_XMP = 0x02bc;
const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;

const TAG_EXPOSURE_TIME = 0x829a;
const TAG_F_NUMBER = 0x829d;
const TAG_ISO_SPEED_RATINGS = 0x8827;
const TAG_DATE_TIME_ORIGINAL = 0x9003;
const TAG_OFFSET_TIME_ORIGINAL = 0x9011;
const TAG_FOCAL_LENGTH = 0x920a;
const TAG_PIXEL_X_DIMENSION = 0xa002;
const TAG_PIXEL_Y_DIMENSION = 0xa003;
const TAG_DIGITAL_ZOOM_RATIO = 0xa404;
const TAG_FOCAL_LENGTH_35MM = 0xa405;

const TAG_GPS_LAT_REF = 0x0001;
const TAG_GPS_LAT = 0x0002;
const TAG_GPS_LNG_REF = 0x0003;
const TAG_GPS_LNG = 0x0004;
const TAG_GPS_ALT_REF = 0x0005;
const TAG_GPS_ALT = 0x0006;

interface ParsedXmp {
  lat: number | null;
  lng: number | null;
  altAbs: number | null;
  altRel: number | null;
  gimbalYawDeg: number | null;
  gimbalPitchDeg: number | null;
  gimbalRollDeg: number | null;
  flightYawDeg: number | null;
  flightPitchDeg: number | null;
  flightRollDeg: number | null;
  velocity: PhotoVelocity | null;
  createdAt: string | null;
}

interface ParsedExif {
  lat: number | null;
  lng: number | null;
  altAbs: number | null;
  createdAt: string | null;
  optics: PhotoOptics;
  exposure: PhotoExposure;
  dimensions: PhotoDimensions | null;
  make: string | null;
  model: string | null;
}

interface JpegSegments {
  exif: Buffer | null;
  xmp: string | null;
  sofDimensions: PhotoDimensions | null;
}

// Signals that parsing reached `end` past a file prefix; with complete input it is a no-op.
type NeedBytes = (end: number) => void;
const COMPLETE_INPUT: NeedBytes = () => {};

function isSofMarker(marker: number): boolean {
  // Baseline, extended sequential, and progressive SOF markers carry frame dimensions.
  return marker === 0xffc0 || marker === 0xffc1 || marker === 0xffc2;
}

function extractJpegSegments(bytes: Buffer, need: NeedBytes): JpegSegments {
  if (bytes.length < 4) need(4);
  if (bytes.length < 4 || bytes.readUInt16BE(0) !== JPEG_SOI) {
    throw new Error('input is not a valid JPEG or MPO file');
  }

  let exif: Buffer | null = null;
  let xmp: string | null = null;
  let sofDimensions: PhotoDimensions | null = null;
  let offset = 2;

  while (true) {
    if (offset + 1 >= bytes.length) {
      need(offset + 2);
      break;
    }
    if (bytes[offset] !== 0xff) {
      break;
    }
    // Skip any 0xff fill bytes.
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.length) {
      need(offset + 1);
      break;
    }
    const marker = 0xff00 | bytes[offset];
    offset += 1;

    if (marker === MARKER_SOS || marker === MARKER_EOI) {
      break;
    }
    // Standalone markers without a length field.
    if (marker === 0xff01 || (marker >= 0xffd0 && marker <= 0xffd9)) {
      continue;
    }
    if (offset + 2 > bytes.length) {
      need(offset + 2);
      break;
    }

    const segmentLength = bytes.readUInt16BE(offset);
    if (segmentLength < 2) {
      break;
    }
    if (offset + segmentLength > bytes.length) {
      need(offset + segmentLength);
      break;
    }
    const payload = bytes.subarray(offset + 2, offset + segmentLength);

    if (marker === MARKER_APP1) {
      if (exif === null && payload.length >= EXIF_HEADER.length && payload.subarray(0, EXIF_HEADER.length).equals(EXIF_HEADER)) {
        exif = payload.subarray(EXIF_HEADER.length);
      } else if (xmp === null && payload.length >= XMP_HEADER.length && payload.subarray(0, XMP_HEADER.length).equals(XMP_HEADER)) {
        xmp = payload.subarray(XMP_HEADER.length).toString('utf8');
      }
    } else if (sofDimensions === null && isSofMarker(marker) && payload.length >= 5) {
      const height = payload.readUInt16BE(1);
      const width = payload.readUInt16BE(3);
      if (width > 0 && height > 0) {
        sofDimensions = { width, height };
      }
    }

    offset += segmentLength;
  }

  return { exif, xmp, sofDimensions };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function readXmpTag(xml: string, tagName: string): string | null {
  const escaped = escapeRegExp(tagName);
  const attrMatch = xml.match(new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*"([^"]*)"`, 'i'));
  if (attrMatch) {
    const trimmed = attrMatch[1].trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  const singleAttrMatch = xml.match(new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*'([^']*)'`, 'i'));
  if (singleAttrMatch) {
    const trimmed = singleAttrMatch[1].trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  const elemMatch = xml.match(new RegExp(`<${escaped}(?:\\s[^>]*)?>([^<]*)</${escaped}>`, 'i'));
  if (elemMatch) {
    const trimmed = elemMatch[1].trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

function parseFiniteNumber(raw: string | null): number | null {
  if (raw === null) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function parseXmp(xml: string): ParsedXmp {
  const vx = parseFiniteNumber(readXmpTag(xml, 'drone-dji:FlightXSpeed'));
  const vy = parseFiniteNumber(readXmpTag(xml, 'drone-dji:FlightYSpeed'));
  const vz = parseFiniteNumber(readXmpTag(xml, 'drone-dji:FlightZSpeed'));
  const velocity = vx !== null || vy !== null || vz !== null ? { x: vx, y: vy, z: vz } : null;

  return {
    lat: parseFiniteNumber(readXmpTag(xml, 'drone-dji:GpsLatitude') ?? readXmpTag(xml, 'drone-dji:GPSLatitude')),
    lng: parseFiniteNumber(readXmpTag(xml, 'drone-dji:GpsLongitude') ?? readXmpTag(xml, 'drone-dji:GPSLongitude')),
    altAbs: parseFiniteNumber(readXmpTag(xml, 'drone-dji:AbsoluteAltitude')),
    altRel: parseFiniteNumber(readXmpTag(xml, 'drone-dji:RelativeAltitude')),
    gimbalYawDeg: parseFiniteNumber(readXmpTag(xml, 'drone-dji:GimbalYawDegree')),
    gimbalPitchDeg: parseFiniteNumber(readXmpTag(xml, 'drone-dji:GimbalPitchDegree')),
    gimbalRollDeg: parseFiniteNumber(readXmpTag(xml, 'drone-dji:GimbalRollDegree')),
    flightYawDeg: parseFiniteNumber(readXmpTag(xml, 'drone-dji:FlightYawDegree')),
    flightPitchDeg: parseFiniteNumber(readXmpTag(xml, 'drone-dji:FlightPitchDegree')),
    flightRollDeg: parseFiniteNumber(readXmpTag(xml, 'drone-dji:FlightRollDegree')),
    velocity,
    createdAt: readXmpTag(xml, 'xmp:CreateDate') ?? readXmpTag(xml, 'photoshop:DateCreated'),
  };
}

interface TiffReader {
  buf: Buffer;
  le: boolean;
  need: NeedBytes;
  u16(offset: number): number;
  u32(offset: number): number;
  i32(offset: number): number;
}

function createTiffReader(buf: Buffer, need: NeedBytes): TiffReader | null {
  if (buf.length < 8) need(8);
  if (buf.length < 8) return null;
  const byteOrder = buf.readUInt16BE(0);
  const le = byteOrder === TIFF_LITTLE_ENDIAN ? true : byteOrder === TIFF_BIG_ENDIAN ? false : null;
  if (le === null) return null;

  const reader: TiffReader = {
    buf,
    le,
    need,
    u16: (off) => (le ? buf.readUInt16LE(off) : buf.readUInt16BE(off)),
    u32: (off) => (le ? buf.readUInt32LE(off) : buf.readUInt32BE(off)),
    i32: (off) => (le ? buf.readInt32LE(off) : buf.readInt32BE(off)),
  };

  if (reader.u16(2) !== TIFF_MAGIC) return null;
  return reader;
}

interface IfdEntry {
  tag: number;
  type: number;
  count: number;
  valueOffset: number;
  inlineOffset: number;
}

const TIFF_TYPE_SIZES: Record<number, number> = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  7: 1, // UNDEFINED
  9: 4, // SLONG
  10: 8, // SRATIONAL
};

function readIfdEntries(reader: TiffReader, ifdOffset: number): Map<number, IfdEntry> {
  const entries = new Map<number, IfdEntry>();
  if (ifdOffset <= 0) return entries;
  if (ifdOffset + 2 > reader.buf.length) reader.need(ifdOffset + 2);
  if (ifdOffset + 2 > reader.buf.length) return entries;

  const count = reader.u16(ifdOffset);
  let cursor = ifdOffset + 2;
  for (let i = 0; i < count; i += 1) {
    if (cursor + 12 > reader.buf.length) {
      reader.need(cursor + 12);
      break;
    }
    const tag = reader.u16(cursor);
    const type = reader.u16(cursor + 2);
    const valueCount = reader.u32(cursor + 4);
    const inlineOffset = cursor + 8;
    const valueOffset = reader.u32(inlineOffset);
    entries.set(tag, { tag, type, count: valueCount, valueOffset, inlineOffset });
    cursor += 12;
  }
  return entries;
}

function entryDataOffset(reader: TiffReader, entry: IfdEntry): number | null {
  const unitSize = TIFF_TYPE_SIZES[entry.type];
  if (!unitSize) return null;
  const totalBytes = unitSize * entry.count;
  const offset = totalBytes <= 4 ? entry.inlineOffset : entry.valueOffset;
  if (offset < 0) return null;
  if (offset + totalBytes > reader.buf.length) reader.need(offset + totalBytes);
  if (offset + totalBytes > reader.buf.length) return null;
  return offset;
}

function readAscii(reader: TiffReader, entry: IfdEntry | undefined): string | null {
  if (!entry || entry.type !== 2 || entry.count === 0) return null;
  const offset = entryDataOffset(reader, entry);
  if (offset === null) return null;
  const raw = reader.buf.subarray(offset, offset + entry.count).toString('ascii').replace(/\0+$/, '').trim();
  return raw.length > 0 ? raw : null;
}

function readUInt(reader: TiffReader, entry: IfdEntry | undefined): number | null {
  if (!entry || entry.count === 0) return null;
  const offset = entryDataOffset(reader, entry);
  if (offset === null) return null;
  if (entry.type === 1) return reader.buf[offset];
  if (entry.type === 3) return reader.u16(offset);
  if (entry.type === 4) return reader.u32(offset);
  return null;
}

function readRational(reader: TiffReader, entry: IfdEntry | undefined, index = 0): number | null {
  if (!entry || (entry.type !== 5 && entry.type !== 10) || index >= entry.count) return null;
  const offset = entryDataOffset(reader, entry);
  if (offset === null) return null;
  const pos = offset + index * 8;
  const numerator = entry.type === 10 ? reader.i32(pos) : reader.u32(pos);
  const denominator = entry.type === 10 ? reader.i32(pos + 4) : reader.u32(pos + 4);
  if (denominator === 0) return null;
  const value = numerator / denominator;
  return Number.isFinite(value) ? value : null;
}

function readGpsCoord(reader: TiffReader, coordEntry: IfdEntry | undefined, refEntry: IfdEntry | undefined): number | null {
  if (!coordEntry || coordEntry.count < 3) return null;
  const deg = readRational(reader, coordEntry, 0);
  const min = readRational(reader, coordEntry, 1);
  const sec = readRational(reader, coordEntry, 2);
  if (deg === null || min === null || sec === null) return null;

  let decimal = deg + min / 60 + sec / 3600;
  const ref = readAscii(reader, refEntry)?.toUpperCase();
  if (ref === 'S' || ref === 'W') {
    decimal = -decimal;
  }
  return Number.isFinite(decimal) ? decimal : null;
}

function formatExifDateTime(dateTime: string | null, offsetTime: string | null): string | null {
  if (!dateTime) return null;
  // Convert EXIF "YYYY:MM:DD HH:MM:SS" to ISO-8601.
  const match = dateTime.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}:\d{2}:\d{2})$/);
  if (!match) return dateTime;
  const [, year, month, day, time] = match;
  return `${year}-${month}-${day}T${time}${offsetTime ?? ''}`;
}

function parseExif(exifBuf: Buffer, need: NeedBytes): ParsedExif {
  const empty: ParsedExif = {
    lat: null,
    lng: null,
    altAbs: null,
    createdAt: null,
    optics: { focalLengthMm: null, focalLength35mm: null, digitalZoomRatio: null },
    exposure: { shutterTimeSec: null, fNumber: null, iso: null },
    dimensions: null,
    make: null,
    model: null,
  };

  const reader = createTiffReader(exifBuf, need);
  if (!reader) return empty;

  const ifd0Offset = reader.u32(4);
  const ifd0 = readIfdEntries(reader, ifd0Offset);

  const exifIfdOffset = readUInt(reader, ifd0.get(TAG_EXIF_IFD));
  const exifIfd = exifIfdOffset !== null ? readIfdEntries(reader, exifIfdOffset) : new Map<number, IfdEntry>();

  const gpsIfdOffset = readUInt(reader, ifd0.get(TAG_GPS_IFD));
  const gpsIfd = gpsIfdOffset !== null ? readIfdEntries(reader, gpsIfdOffset) : new Map<number, IfdEntry>();

  const lat = readGpsCoord(reader, gpsIfd.get(TAG_GPS_LAT), gpsIfd.get(TAG_GPS_LAT_REF));
  const lng = readGpsCoord(reader, gpsIfd.get(TAG_GPS_LNG), gpsIfd.get(TAG_GPS_LNG_REF));

  const rawAlt = readRational(reader, gpsIfd.get(TAG_GPS_ALT));
  const altRef = readUInt(reader, gpsIfd.get(TAG_GPS_ALT_REF));
  const altAbs = rawAlt === null ? null : altRef === 1 ? -rawAlt : rawAlt;

  const width =
    readUInt(reader, exifIfd.get(TAG_PIXEL_X_DIMENSION)) ??
    readUInt(reader, ifd0.get(TAG_IMAGE_WIDTH));
  const height =
    readUInt(reader, exifIfd.get(TAG_PIXEL_Y_DIMENSION)) ??
    readUInt(reader, ifd0.get(TAG_IMAGE_LENGTH));

  return {
    lat,
    lng,
    altAbs,
    createdAt: formatExifDateTime(
      readAscii(reader, exifIfd.get(TAG_DATE_TIME_ORIGINAL)),
      readAscii(reader, exifIfd.get(TAG_OFFSET_TIME_ORIGINAL)),
    ),
    optics: {
      focalLengthMm: readRational(reader, exifIfd.get(TAG_FOCAL_LENGTH)),
      focalLength35mm: readUInt(reader, exifIfd.get(TAG_FOCAL_LENGTH_35MM)),
      digitalZoomRatio: readRational(reader, exifIfd.get(TAG_DIGITAL_ZOOM_RATIO)),
    },
    exposure: {
      shutterTimeSec: readRational(reader, exifIfd.get(TAG_EXPOSURE_TIME)),
      fNumber: readRational(reader, exifIfd.get(TAG_F_NUMBER)),
      iso: readUInt(reader, exifIfd.get(TAG_ISO_SPEED_RATINGS)),
    },
    dimensions: width !== null && height !== null && width > 0 && height > 0 ? { width, height } : null,
    make: readAscii(reader, ifd0.get(TAG_MAKE)),
    model: readAscii(reader, ifd0.get(TAG_MODEL)),
  };
}

function extractDngSegments(bytes: Buffer, need: NeedBytes): JpegSegments | null {
  const reader = createTiffReader(bytes, need);
  if (!reader) return null;

  const ifd0Offset = reader.u32(4);
  const ifd0 = readIfdEntries(reader, ifd0Offset);
  const xmpEntry = ifd0.get(TAG_XMP);
  let xmp: string | null = null;
  if (xmpEntry && (xmpEntry.type === 1 || xmpEntry.type === 2 || xmpEntry.type === 7) && xmpEntry.count > 0) {
    const offset = entryDataOffset(reader, xmpEntry);
    if (offset !== null) {
      const raw = bytes.subarray(offset, offset + xmpEntry.count).toString('utf8').replace(/\0+$/, '');
      if (raw.length > 0) xmp = raw;
    }
  }

  return { exif: bytes, xmp, sofDimensions: null };
}

function hasXmpTelemetry(xmp: ParsedXmp | null): boolean {
  if (!xmp) return false;
  return (
    xmp.lat !== null ||
    xmp.lng !== null ||
    xmp.altAbs !== null ||
    xmp.altRel !== null ||
    xmp.gimbalYawDeg !== null ||
    xmp.gimbalPitchDeg !== null ||
    xmp.gimbalRollDeg !== null ||
    xmp.flightYawDeg !== null ||
    xmp.flightPitchDeg !== null ||
    xmp.flightRollDeg !== null ||
    xmp.velocity !== null ||
    xmp.createdAt !== null
  );
}

function hasExifTelemetry(exif: ParsedExif | null): boolean {
  if (!exif) return false;
  return (
    exif.lat !== null ||
    exif.lng !== null ||
    exif.altAbs !== null ||
    exif.createdAt !== null
  );
}

/**
 * Parses a single-sample telemetry record from a JPEG, MPO, or DNG photo buffer.
 * Prefers `drone-dji` XMP tags and falls back to EXIF GPS when absent or invalid.
 */
export function parsePhotoTelemetry(input: Uint8Array | Buffer): PhotoTelemetry {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  return parsePhotoBytes(bytes, COMPLETE_INPUT);
}

function parsePhotoBytes(bytes: Buffer, need: NeedBytes): PhotoTelemetry {
  if (bytes.length < 2) need(2);
  const isJpeg = bytes.length >= 2 && bytes.readUInt16BE(0) === JPEG_SOI;
  let segments: JpegSegments;
  if (isJpeg) {
    segments = extractJpegSegments(bytes, need);
  } else {
    const dngSegments = extractDngSegments(bytes, need);
    if (!dngSegments) {
      throw new Error('input is not a valid JPEG, MPO, or DNG file');
    }
    segments = dngSegments;
  }
  const { exif: exifBuf, xmp: xmpXml, sofDimensions } = segments;

  const xmp = xmpXml ? parseXmp(xmpXml) : null;
  // A JPEG EXIF payload is a complete segment; a DNG's EXIF is the file prefix itself.
  const exif = exifBuf ? parseExif(exifBuf, isJpeg ? COMPLETE_INPUT : need) : null;

  const hasXmpGps = xmp !== null && xmp.lat !== null && xmp.lng !== null && isGpsFix(xmp.lat, xmp.lng);
  const hasExifGps = exif !== null && exif.lat !== null && exif.lng !== null && isGpsFix(exif.lat, exif.lng);
  const hasXmpMeta = hasXmpTelemetry(xmp);
  const hasExifMeta = hasExifTelemetry(exif);

  if (!hasXmpGps && !hasExifGps && !hasXmpMeta && !hasExifMeta) {
    throw codedError(`${ERR_NO_TELEMETRY}no GPS coordinates found in photo XMP or EXIF metadata`, {
      code: 'NO_TELEMETRY',
    });
  }

  const source: PhotoTelemetrySource = hasXmpGps
    ? 'xmp'
    : hasExifGps
      ? 'exif'
      : hasXmpMeta
        ? 'xmp'
        : 'exif';
  const lat = hasXmpGps ? xmp.lat! : hasExifGps ? exif.lat! : null;
  const lng = hasXmpGps ? xmp.lng! : hasExifGps ? exif.lng! : null;

  return {
    source,
    lat,
    lng,
    altAbs: xmp?.altAbs ?? exif?.altAbs ?? null,
    altRel: xmp?.altRel ?? null,
    gimbalYawDeg: xmp?.gimbalYawDeg ?? null,
    gimbalPitchDeg: xmp?.gimbalPitchDeg ?? null,
    gimbalRollDeg: xmp?.gimbalRollDeg ?? null,
    flightYawDeg: xmp?.flightYawDeg ?? null,
    flightPitchDeg: xmp?.flightPitchDeg ?? null,
    flightRollDeg: xmp?.flightRollDeg ?? null,
    velocity: xmp?.velocity ?? null,
    createdAt: xmp?.createdAt ?? exif?.createdAt ?? null,
    optics: exif?.optics ?? { focalLengthMm: null, focalLength35mm: null, digitalZoomRatio: null },
    exposure: exif?.exposure ?? { shutterTimeSec: null, fNumber: null, iso: null },
    dimensions: exif?.dimensions ?? sofDimensions ?? null,
    make: exif?.make ?? null,
    model: exif?.model ?? null,
  };
}

// Cap metadata reads so large RAW (.dng) payloads are never loaded into memory.
const MAX_METADATA_READ_BYTES = 2 * 1024 * 1024;
// JPEG APPn headers and DNG IFD0 usually fit here, so most photos need one read.
const INITIAL_METADATA_READ_BYTES = 64 * 1024;

class MoreBytesNeeded extends Error {
  constructor(readonly end: number) {
    super('photo metadata extends past the bytes read');
  }
}

/**
 * Reads a JPEG, MPO, or DNG photo from disk and parses its telemetry record
 * without loading large RAW image payloads into memory. Reads grow on demand
 * up to {@link MAX_METADATA_READ_BYTES}, so the result matches parsing that
 * capped prefix in one go.
 */
export async function readPhotoTelemetry(filePath: string): Promise<PhotoTelemetry> {
  const handle = await open(filePath, 'r');
  try {
    const { size } = await handle.stat();
    const limit = Math.min(size, MAX_METADATA_READ_BYTES);
    let bytes: Buffer = Buffer.alloc(0);
    let want = Math.min(limit, INITIAL_METADATA_READ_BYTES);
    for (;;) {
      bytes = await readPrefix(handle, bytes, want);
      const complete = bytes.length < want || bytes.length >= limit;
      try {
        return parsePhotoBytes(bytes, complete ? COMPLETE_INPUT : needMoreBytes);
      } catch (error) {
        if (!(error instanceof MoreBytesNeeded)) throw error;
        want = Math.min(limit, Math.max(error.end, bytes.length * 2));
      }
    }
  } finally {
    await handle.close();
  }
}

function needMoreBytes(end: number): never {
  throw new MoreBytesNeeded(end);
}

async function readPrefix(handle: FileHandle, prefix: Buffer, length: number): Promise<Buffer> {
  const bytes = Buffer.allocUnsafe(length);
  prefix.copy(bytes);
  let offset = prefix.length;
  while (offset < length) {
    const { bytesRead } = await handle.read(bytes, offset, length - offset, offset);
    if (bytesRead === 0) break;
    offset += bytesRead;
  }
  return offset === length ? bytes : bytes.subarray(0, offset);
}
