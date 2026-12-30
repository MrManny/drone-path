import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { parsePhotoTelemetry, readPhotoTelemetry } from '../src/photo-telemetry.js';
import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';

afterEach(cleanupTmpDirs);

function jpegSegment(marker: number, payload: Buffer): Buffer {
  const header = Buffer.alloc(4);
  header.writeUInt16BE(marker, 0);
  header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([header, payload]);
}

function app1Xmp(xml: string): Buffer {
  const prefix = Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'ascii');
  return jpegSegment(0xffe1, Buffer.concat([prefix, Buffer.from(xml, 'utf8')]));
}

interface MockExifOptions {
  littleEndian?: boolean;
  xmpXml?: string;
  lat?: [number, number, number];
  latRef?: 'N' | 'S';
  lng?: [number, number, number];
  lngRef?: 'E' | 'W';
  alt?: number;
  altRef?: 0 | 1;
  focalLength?: [number, number];
  focalLength35mm?: number;
  digitalZoom?: [number, number];
  exposureTime?: [number, number];
  fNumber?: [number, number];
  iso?: number;
  width?: number;
  height?: number;
  make?: string;
  model?: string;
  dateTimeOriginal?: string;
  offsetTimeOriginal?: string;
}

function buildTiff(options: MockExifOptions): Buffer {
  const le = options.littleEndian ?? true;
  const writeU16 = (buf: Buffer, off: number, val: number) =>
    le ? buf.writeUInt16LE(val, off) : buf.writeUInt16BE(val, off);
  const writeU32 = (buf: Buffer, off: number, val: number) =>
    le ? buf.writeUInt32LE(val, off) : buf.writeUInt32BE(val, off);

  type EntrySpec = { tag: number; type: number; count: number; data: Buffer };

  function packIfd(startOffset: number, specs: EntrySpec[]): Buffer {
    const dirSize = 2 + specs.length * 12 + 4;
    const extraParts: Buffer[] = [];
    let extraCursor = startOffset + dirSize;

    const dir = Buffer.alloc(dirSize);
    writeU16(dir, 0, specs.length);

    specs.forEach((spec, idx) => {
      const off = 2 + idx * 12;
      writeU16(dir, off, spec.tag);
      writeU16(dir, off + 2, spec.type);
      writeU32(dir, off + 4, spec.count);
      if (spec.data.length <= 4) {
        spec.data.copy(dir, off + 8);
      } else {
        writeU32(dir, off + 8, extraCursor);
        extraParts.push(spec.data);
        extraCursor += spec.data.length;
      }
    });

    return Buffer.concat([dir, ...extraParts]);
  }

  const ascii = (s: string) => Buffer.from(`${s}\0`, 'ascii');
  const u16 = (v: number) => {
    const b = Buffer.alloc(2);
    writeU16(b, 0, v);
    return b;
  };
  const u32 = (v: number) => {
    const b = Buffer.alloc(4);
    writeU32(b, 0, v);
    return b;
  };
  const rational = (num: number, den: number) => {
    const b = Buffer.alloc(8);
    writeU32(b, 0, num);
    writeU32(b, 4, den);
    return b;
  };
  const dms = (vals: [number, number, number]) =>
    Buffer.concat(vals.map((v) => rational(Math.round(v * 1000), 1000)));

  const exifSpecs: EntrySpec[] = [];
  if (options.exposureTime) exifSpecs.push({ tag: 0x829a, type: 5, count: 1, data: rational(...options.exposureTime) });
  if (options.fNumber) exifSpecs.push({ tag: 0x829d, type: 5, count: 1, data: rational(...options.fNumber) });
  if (options.iso !== undefined) exifSpecs.push({ tag: 0x8827, type: 3, count: 1, data: u16(options.iso) });
  if (options.dateTimeOriginal) {
    const d = ascii(options.dateTimeOriginal);
    exifSpecs.push({ tag: 0x9003, type: 2, count: d.length, data: d });
  }
  if (options.offsetTimeOriginal) {
    const d = ascii(options.offsetTimeOriginal);
    exifSpecs.push({ tag: 0x9011, type: 2, count: d.length, data: d });
  }
  if (options.focalLength) exifSpecs.push({ tag: 0x920a, type: 5, count: 1, data: rational(...options.focalLength) });
  if (options.width !== undefined) exifSpecs.push({ tag: 0xa002, type: 4, count: 1, data: u32(options.width) });
  if (options.height !== undefined) exifSpecs.push({ tag: 0xa003, type: 4, count: 1, data: u32(options.height) });
  if (options.digitalZoom) exifSpecs.push({ tag: 0xa404, type: 5, count: 1, data: rational(...options.digitalZoom) });
  if (options.focalLength35mm !== undefined) exifSpecs.push({ tag: 0xa405, type: 3, count: 1, data: u16(options.focalLength35mm) });

  const gpsSpecs: EntrySpec[] = [];
  if (options.latRef) {
    const d = ascii(options.latRef);
    gpsSpecs.push({ tag: 0x0001, type: 2, count: d.length, data: d });
  }
  if (options.lat) gpsSpecs.push({ tag: 0x0002, type: 5, count: 3, data: dms(options.lat) });
  if (options.lngRef) {
    const d = ascii(options.lngRef);
    gpsSpecs.push({ tag: 0x0003, type: 2, count: d.length, data: d });
  }
  if (options.lng) gpsSpecs.push({ tag: 0x0004, type: 5, count: 3, data: dms(options.lng) });
  if (options.altRef !== undefined) gpsSpecs.push({ tag: 0x0005, type: 1, count: 1, data: Buffer.from([options.altRef]) });
  if (options.alt !== undefined) gpsSpecs.push({ tag: 0x0006, type: 5, count: 1, data: rational(Math.round(options.alt * 100), 100) });

  const tiffHeader = Buffer.alloc(8);
  tiffHeader.write(le ? 'II' : 'MM', 0, 'ascii');
  writeU16(tiffHeader, 2, 42);
  writeU32(tiffHeader, 4, 8);

  const xmpBytes = options.xmpXml ? Buffer.from(options.xmpXml, 'utf8') : undefined;
  const baseIfd0Count =
    (options.make ? 1 : 0) +
    (options.model ? 1 : 0) +
    (xmpBytes ? 1 : 0) +
    (exifSpecs.length > 0 ? 1 : 0) +
    (gpsSpecs.length > 0 ? 1 : 0);

  const extraLen = (s?: string) => (s && s.length + 1 > 4 ? s.length + 1 : 0);
  const xmpExtraLen = xmpBytes && xmpBytes.length > 4 ? xmpBytes.length : 0;
  const estimatedIfd0Size =
    2 +
    baseIfd0Count * 12 +
    4 +
    extraLen(options.make) +
    extraLen(options.model) +
    xmpExtraLen;

  const exifOffset = 8 + estimatedIfd0Size;
  const exifBuf = exifSpecs.length > 0 ? packIfd(exifOffset, exifSpecs) : Buffer.alloc(0);

  const gpsOffset = exifOffset + exifBuf.length;
  const gpsBuf = gpsSpecs.length > 0 ? packIfd(gpsOffset, gpsSpecs) : Buffer.alloc(0);

  const ifd0Specs: EntrySpec[] = [];
  if (options.make) {
    const d = ascii(options.make);
    ifd0Specs.push({ tag: 0x010f, type: 2, count: d.length, data: d });
  }
  if (options.model) {
    const d = ascii(options.model);
    ifd0Specs.push({ tag: 0x0110, type: 2, count: d.length, data: d });
  }
  if (xmpBytes) {
    ifd0Specs.push({ tag: 0x02bc, type: 1, count: xmpBytes.length, data: xmpBytes });
  }
  if (exifSpecs.length > 0) ifd0Specs.push({ tag: 0x8769, type: 4, count: 1, data: u32(exifOffset) });
  if (gpsSpecs.length > 0) ifd0Specs.push({ tag: 0x8825, type: 4, count: 1, data: u32(gpsOffset) });

  const ifd0Buf = packIfd(8, ifd0Specs);
  return Buffer.concat([tiffHeader, ifd0Buf, exifBuf, gpsBuf]);
}

function app1Exif(options: MockExifOptions): Buffer {
  const prefix = Buffer.from('Exif\0\0', 'ascii');
  return jpegSegment(0xffe1, Buffer.concat([prefix, buildTiff(options)]));
}

function buildJpeg(segments: Buffer[]): Buffer {
  return Buffer.concat([Buffer.from([0xff, 0xd8]), ...segments, Buffer.from([0xff, 0xda, 0x00, 0x02]), Buffer.from([0xff, 0xd9])]);
}

describe('photo-telemetry', () => {
  it('parses full DJI XMP (attribute form) and EXIF metadata from a 16:9 nadir JPEG', () => {
    const xml = `<x:xmpmeta xmlns:x="adobe:ns:meta/">
      <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
        <rdf:Description
          xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/"
          xmlns:xmp="http://ns.adobe.com/xap/1.0/"
          xmp:CreateDate="2026-08-14T10:22:31+02:00"
          drone-dji:GpsLatitude="+48.208200"
          drone-dji:GpsLongitude="+16.373800"
          drone-dji:AbsoluteAltitude="+289.45"
          drone-dji:RelativeAltitude="+98.10"
          drone-dji:GimbalYawDegree="-12.4"
          drone-dji:GimbalPitchDegree="-90.0"
          drone-dji:GimbalRollDegree="0.0"
          drone-dji:FlightYawDegree="-10.2"
          drone-dji:FlightPitchDegree="1.5"
          drone-dji:FlightRollDegree="-0.3"
          drone-dji:FlightXSpeed="3.2"
          drone-dji:FlightYSpeed="-1.1"
          drone-dji:FlightZSpeed="0.4"
        />
      </rdf:RDF>
    </x:xmpmeta>`;

    const jpeg = buildJpeg([
      app1Exif({
        focalLength: [672, 100],
        focalLength35mm: 24,
        digitalZoom: [1, 1],
        exposureTime: [1, 500],
        fNumber: [17, 10],
        iso: 100,
        width: 5280,
        height: 2970,
        make: 'DJI',
        model: 'FC4382',
      }),
      app1Xmp(xml),
    ]);

    const result = parsePhotoTelemetry(jpeg);
    expect(result.source).toBe('xmp');
    expect(result.lat).toBe(48.2082);
    expect(result.lng).toBe(16.3738);
    expect(result.altAbs).toBe(289.45);
    expect(result.altRel).toBe(98.1);
    expect(result.gimbalYawDeg).toBe(-12.4);
    expect(result.gimbalPitchDeg).toBe(-90);
    expect(result.gimbalRollDeg).toBe(0);
    expect(result.flightYawDeg).toBe(-10.2);
    expect(result.flightPitchDeg).toBe(1.5);
    expect(result.flightRollDeg).toBe(-0.3);
    expect(result.velocity).toEqual({ x: 3.2, y: -1.1, z: 0.4 });
    expect(result.createdAt).toBe('2026-08-14T10:22:31+02:00');
    expect(result.optics).toEqual({ focalLengthMm: 6.72, focalLength35mm: 24, digitalZoomRatio: 1 });
    expect(result.exposure).toEqual({ shutterTimeSec: 0.002, fNumber: 1.7, iso: 100 });
    expect(result.dimensions).toEqual({ width: 5280, height: 2970 });
    expect(result.make).toBe('DJI');
    expect(result.model).toBe('FC4382');
  });

  it('parses element-form DJI XMP tags from a 4:3 oblique photo', () => {
    const xml = `<x:xmpmeta>
      <rdf:Description>
        <xmp:CreateDate>2026-09-01T18:05:12-07:00</xmp:CreateDate>
        <drone-dji:GpsLatitude>37.7749</drone-dji:GpsLatitude>
        <drone-dji:GpsLongitude>-122.4194</drone-dji:GpsLongitude>
        <drone-dji:AbsoluteAltitude>120.0</drone-dji:AbsoluteAltitude>
        <drone-dji:RelativeAltitude>55.5</drone-dji:RelativeAltitude>
        <drone-dji:GimbalPitchDegree>-35.0</drone-dji:GimbalPitchDegree>
        <drone-dji:GimbalYawDegree>135.0</drone-dji:GimbalYawDegree>
      </rdf:Description>
    </x:xmpmeta>`;

    const jpeg = buildJpeg([
      app1Exif({ width: 4000, height: 3000, focalLength35mm: 24 }),
      app1Xmp(xml),
    ]);

    const result = parsePhotoTelemetry(jpeg);
    expect(result.source).toBe('xmp');
    expect(result.lat).toBe(37.7749);
    expect(result.lng).toBe(-122.4194);
    expect(result.gimbalPitchDeg).toBe(-35);
    expect(result.gimbalYawDeg).toBe(135);
    expect(result.createdAt).toBe('2026-09-01T18:05:12-07:00');
    expect(result.dimensions).toEqual({ width: 4000, height: 3000 });
  });

  it('falls back to EXIF GPS when DJI XMP is absent (big-endian S/W and below sea level)', () => {
    const jpeg = buildJpeg([
      app1Exif({
        littleEndian: false,
        lat: [33, 52, 7.68],
        latRef: 'S',
        lng: [151, 12, 33.48],
        lngRef: 'W',
        alt: 12.5,
        altRef: 1,
        dateTimeOriginal: '2026:07:20 09:15:00',
        offsetTimeOriginal: '+10:00',
        iso: 200,
        fNumber: [28, 10],
      }),
    ]);

    const result = parsePhotoTelemetry(jpeg);
    expect(result.source).toBe('exif');
    expect(result.lat).toBeCloseTo(-33.8688, 4);
    expect(result.lng).toBeCloseTo(-151.2093, 4);
    expect(result.altAbs).toBe(-12.5);
    expect(result.altRel).toBeNull();
    expect(result.createdAt).toBe('2026-07-20T09:15:00+10:00');
    expect(result.exposure.iso).toBe(200);
    expect(result.exposure.fNumber).toBe(2.8);
  });

  it('throws NO_TELEMETRY when neither XMP nor EXIF contains GPS coordinates', () => {
    const jpeg = buildJpeg([app1Exif({ make: 'TestCam', iso: 400 })]);
    expect(() => parsePhotoTelemetry(jpeg)).toThrow(/no telemetry found/i);
    try {
      parsePhotoTelemetry(jpeg);
    } catch (err) {
      expect((err as { code?: string }).code).toBe('NO_TELEMETRY');
    }
  });

  it('falls back to EXIF GPS when DJI XMP contains (0, 0) no-lock coordinates', () => {
    const xml = `<x:xmpmeta xmlns:x="adobe:ns:meta/">
      <rdf:Description
        xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/"
        xmlns:xmp="http://ns.adobe.com/xap/1.0/"
        xmp:CreateDate="2026-08-14T10:22:31+02:00"
        drone-dji:GpsLatitude="0"
        drone-dji:GpsLongitude="0"
        drone-dji:RelativeAltitude="+42.5"
        drone-dji:GimbalPitchDegree="-35.0"
      />
    </x:xmpmeta>`;
    const jpeg = buildJpeg([
      app1Exif({
        lat: [48, 12, 29.52],
        latRef: 'N',
        lng: [16, 22, 25.68],
        lngRef: 'E',
        alt: 215,
        altRef: 0,
      }),
      app1Xmp(xml),
    ]);

    const result = parsePhotoTelemetry(jpeg);
    expect(result.source).toBe('exif');
    expect(result.lat).toBeCloseTo(48.2082, 4);
    expect(result.lng).toBeCloseTo(16.3738, 4);
    expect(result.altRel).toBe(42.5);
    expect(result.altAbs).toBe(215);
    expect(result.gimbalPitchDeg).toBe(-35);
    expect(result.createdAt).toBe('2026-08-14T10:22:31+02:00');
  });

  it.for([
    {
      name: 'JPEG with XMP (0, 0) and non-GPS metadata',
      bytes: () =>
        buildJpeg([
          app1Exif({ make: 'DJI', model: 'FC4382', width: 4000, height: 3000 }),
          app1Xmp(`<x:xmpmeta xmlns:x="adobe:ns:meta/">
            <rdf:Description xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/" xmlns:xmp="http://ns.adobe.com/xap/1.0/"
              xmp:CreateDate="2026-08-14T10:22:31+02:00"
              drone-dji:GpsLatitude="0"
              drone-dji:GpsLongitude="0"
              drone-dji:AbsoluteAltitude="+150.0"
              drone-dji:RelativeAltitude="+12.5"
              drone-dji:GimbalYawDegree="-10.0"
              drone-dji:GimbalPitchDegree="-25.0" />
          </x:xmpmeta>`),
        ]),
      expectedSource: 'xmp' as const,
      expectedCreatedAt: '2026-08-14T10:22:31+02:00',
      expectedAltRel: 12.5,
      expectedAltAbs: 150,
    },
    {
      name: 'DNG with XMP (0, 0) and EXIF (0, 0)',
      bytes: () =>
        buildTiff({
          xmpXml: `<x:xmpmeta xmlns:x="adobe:ns:meta/">
            <rdf:Description xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/" xmlns:xmp="http://ns.adobe.com/xap/1.0/"
              xmp:CreateDate="2026-08-14T10:25:00+02:00"
              drone-dji:GpsLatitude="0"
              drone-dji:GpsLongitude="0"
              drone-dji:RelativeAltitude="+8.0" />
          </x:xmpmeta>`,
          lat: [0, 0, 0],
          latRef: 'N',
          lng: [0, 0, 0],
          lngRef: 'E',
          alt: 120,
          altRef: 0,
        }),
      expectedSource: 'xmp' as const,
      expectedCreatedAt: '2026-08-14T10:25:00+02:00',
      expectedAltRel: 8,
      expectedAltAbs: 120,
    },
    {
      name: 'JPEG with EXIF (0, 0) and timestamp',
      bytes: () =>
        buildJpeg([
          app1Exif({
            lat: [0, 0, 0],
            latRef: 'N',
            lng: [0, 0, 0],
            lngRef: 'E',
            alt: 95,
            altRef: 0,
            dateTimeOriginal: '2026:07:20 09:15:00',
          }),
        ]),
      expectedSource: 'exif' as const,
      expectedCreatedAt: '2026-07-20T09:15:00',
      expectedAltRel: null,
      expectedAltAbs: 95,
    },
    {
      name: 'JPEG with non-GPS XMP metadata and no GPS tags',
      bytes: () =>
        buildJpeg([
          app1Xmp(`<x:xmpmeta xmlns:x="adobe:ns:meta/">
            <rdf:Description xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/" xmlns:xmp="http://ns.adobe.com/xap/1.0/"
              xmp:CreateDate="2026-08-14T10:30:00Z"
              drone-dji:RelativeAltitude="+15.0"
              drone-dji:GimbalPitchDegree="-45.0" />
          </x:xmpmeta>`),
        ]),
      expectedSource: 'xmp' as const,
      expectedCreatedAt: '2026-08-14T10:30:00Z',
      expectedAltRel: 15,
      expectedAltAbs: null,
    },
  ])('returns null coordinates while preserving metadata for $name', ({
    bytes,
    expectedSource,
    expectedCreatedAt,
    expectedAltRel,
    expectedAltAbs,
  }) => {
    const result = parsePhotoTelemetry(bytes());
    expect(result.source).toBe(expectedSource);
    expect(result.lat).toBeNull();
    expect(result.lng).toBeNull();
    expect(result.createdAt).toBe(expectedCreatedAt);
    expect(result.altRel).toBe(expectedAltRel);
    expect(result.altAbs).toBe(expectedAltAbs);
  });

  it('keeps real coordinates on the equator or prime meridian when the other axis is non-zero', () => {
    const equator = buildJpeg([app1Xmp('<x drone-dji:GpsLatitude="0" drone-dji:GpsLongitude="16.3738"/>')]);
    expect(parsePhotoTelemetry(equator)).toMatchObject({ source: 'xmp', lat: 0, lng: 16.3738 });

    const meridian = buildJpeg([app1Xmp('<x drone-dji:GpsLatitude="48.2082" drone-dji:GpsLongitude="0"/>')]);
    expect(parsePhotoTelemetry(meridian)).toMatchObject({ source: 'xmp', lat: 48.2082, lng: 0 });
  });

  it('throws a clear error for non-JPEG/DNG input', () => {
    expect(() => parsePhotoTelemetry(Buffer.from('not a jpeg'))).toThrow(/not a valid JPEG, MPO, or DNG file/);
  });

  it('parses DJI DNG (TIFF-based) files with XMP tag 700 and EXIF/GPS IFDs', () => {
    const xml = `<x:xmpmeta xmlns:x="adobe:ns:meta/">
      <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
        <rdf:Description
          xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/"
          xmlns:xmp="http://ns.adobe.com/xap/1.0/"
          xmp:CreateDate="2026-08-14T10:25:00+02:00"
          drone-dji:GpsLatitude="+48.208200"
          drone-dji:GpsLongitude="+16.373800"
          drone-dji:AbsoluteAltitude="+290.00"
          drone-dji:RelativeAltitude="+99.50"
          drone-dji:GimbalYawDegree="-15.0"
          drone-dji:GimbalPitchDegree="-12.5"
          drone-dji:GimbalRollDegree="0.0"
        />
      </rdf:RDF>
    </x:xmpmeta>`;
    const dng = buildTiff({
      xmpXml: xml,
      focalLength: [672, 100],
      focalLength35mm: 24,
      exposureTime: [1, 1000],
      fNumber: [17, 10],
      iso: 100,
      width: 4032,
      height: 3024,
      make: 'DJI',
      model: 'FC4382',
    });

    const result = parsePhotoTelemetry(dng);
    expect(result.source).toBe('xmp');
    expect(result.lat).toBe(48.2082);
    expect(result.lng).toBe(16.3738);
    expect(result.altAbs).toBe(290);
    expect(result.altRel).toBe(99.5);
    expect(result.gimbalPitchDeg).toBe(-12.5);
    expect(result.gimbalYawDeg).toBe(-15);
    expect(result.createdAt).toBe('2026-08-14T10:25:00+02:00');
    expect(result.dimensions).toEqual({ width: 4032, height: 3024 });
    expect(result.make).toBe('DJI');
    expect(result.model).toBe('FC4382');
  });

  it('falls back to EXIF GPS in big-endian DNG when XMP is absent', async () => {
    const dir = tmpDir();
    const filePath = join(dir, 'sample.dng');
    const dng = buildTiff({
      littleEndian: false,
      lat: [48, 12, 29.52],
      latRef: 'N',
      lng: [16, 22, 25.68],
      lngRef: 'E',
      alt: 215,
      altRef: 0,
      make: 'DJI',
    });
    await writeFile(filePath, dng);

    const result = await readPhotoTelemetry(filePath);
    expect(result.source).toBe('exif');
    expect(result.lat).toBeCloseTo(48.2082, 4);
    expect(result.lng).toBeCloseTo(16.3738, 4);
    expect(result.altAbs).toBe(215);
    expect(result.make).toBe('DJI');
  });

  it('reads a large padded DNG without loading the full RAW payload into memory', async () => {
    const dir = tmpDir();
    const filePath = join(dir, 'large.dng');
    const dngHeader = buildTiff({
      lat: [48, 12, 29.52],
      latRef: 'N',
      lng: [16, 22, 25.68],
      lngRef: 'E',
      alt: 220,
      altRef: 0,
      make: 'DJI',
      model: 'FC4382',
    });
    // Append 4 MiB of zeroed RAW payload beyond the 2 MiB metadata read cap.
    const paddedDng = Buffer.concat([dngHeader, Buffer.alloc(4 * 1024 * 1024)]);
    await writeFile(filePath, paddedDng);

    const result = await readPhotoTelemetry(filePath);
    expect(result.source).toBe('exif');
    expect(result.lat).toBeCloseTo(48.2082, 4);
    expect(result.lng).toBeCloseTo(16.3738, 4);
    expect(result.altAbs).toBe(220);
    expect(result.model).toBe('FC4382');
  });

  it('reads photo telemetry from disk with readPhotoTelemetry', async () => {
    const dir = tmpDir();
    const filePath = join(dir, 'sample.jpg');
    const jpeg = buildJpeg([
      app1Exif({
        lat: [48, 12, 29.52],
        latRef: 'N',
        lng: [16, 22, 25.68],
        lngRef: 'E',
        alt: 210,
        altRef: 0,
      }),
    ]);
    await writeFile(filePath, jpeg);

    const result = await readPhotoTelemetry(filePath);
    expect(result.source).toBe('exif');
    expect(result.lat).toBeCloseTo(48.2082, 4);
    expect(result.lng).toBeCloseTo(16.3738, 4);
    expect(result.altAbs).toBe(210);
  });

  it.for([
    {
      name: 'JPEG metadata segments past the first 64 KiB',
      file: 'late-segments.jpg',
      bytes: () =>
        buildJpeg([
          jpegSegment(0xffe2, Buffer.alloc(40_000)),
          jpegSegment(0xffe2, Buffer.alloc(40_000)),
          app1Exif({ lat: [48, 12, 29.52], latRef: 'N', lng: [16, 22, 25.68], lngRef: 'E', make: 'DJI' }),
          app1Xmp(`<x drone-dji:GpsLatitude="48.5" drone-dji:GpsLongitude="16.5"/>${' '.repeat(30_000)}`),
          Buffer.alloc(3 * 1024 * 1024),
        ]),
    },
    {
      name: 'DNG XMP and GPS IFD past the first 64 KiB',
      file: 'late-ifds.dng',
      bytes: () =>
        Buffer.concat([
          buildTiff({
            xmpXml: `<x drone-dji:RelativeAltitude="+42.5"/>${' '.repeat(100_000)}`,
            lat: [48, 12, 29.52],
            latRef: 'N',
            lng: [16, 22, 25.68],
            lngRef: 'E',
            model: 'FC4382',
          }),
          Buffer.alloc(3 * 1024 * 1024),
        ]),
    },
  ])('reads $name from disk as parsing the whole file does', async ({ file, bytes }) => {
    const filePath = join(tmpDir(), file);
    const data = bytes();
    await writeFile(filePath, data);

    const result = await readPhotoTelemetry(filePath);
    expect(result).toEqual(parsePhotoTelemetry(data));
    expect(result.lat).toBeCloseTo(file.endsWith('.jpg') ? 48.5 : 48.2082, 4);
  });
});
