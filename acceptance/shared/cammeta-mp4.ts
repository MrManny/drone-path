import type { LatLon } from 'drone-path-core/geo';

export interface CamMetaPacketSpec {
  tSec: number;
  payload: Buffer;
}

export interface DvtmCameraPacketSpec extends LatLon {
  relAltM?: number;
  absAltM?: number;
  faiDeg?: number;
  gimbal?: {
    pitchDeg: number;
    rollDeg?: number;
    yawDeg: number;
  };
}

const TIMESCALE = 1000;
const CAM_META_TRACK_ID = 2;

function varint(value: number): Buffer {
  const bytes: number[] = [];
  let rest = value < 0 ? BigInt.asUintN(64, BigInt(Math.trunc(value))) : BigInt(Math.trunc(value));
  do {
    let byte = Number(rest & 0x7fn);
    rest >>= 7n;
    if (rest > 0n) byte |= 0x80;
    bytes.push(byte);
  } while (rest > 0n);
  return Buffer.from(bytes);
}

function fieldBytes(num: number, value: Buffer): Buffer {
  return Buffer.concat([varint((num << 3) | 2), varint(value.length), value]);
}

function fieldDouble(num: number, value: number): Buffer {
  const bytes = Buffer.alloc(8);
  bytes.writeDoubleLE(value);
  return Buffer.concat([varint((num << 3) | 1), bytes]);
}

function fieldFloat(num: number, value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeFloatLE(value);
  return Buffer.concat([varint((num << 3) | 5), bytes]);
}

function fieldVarint(num: number, value: number): Buffer {
  return Buffer.concat([varint(num << 3), varint(value)]);
}

// Minimal DJI ProductMeta packet (field map per drone-path-core cammeta-decode):
// ProductMeta { 3 frame_meta { 4 drone { 4 GpsBasic { 1 PositionCoord { 2 lat, 3 lon } } } } }.
export function dvtmPositionPacket({ lat, lon }: LatLon): Buffer {
  const coord = Buffer.concat([fieldDouble(2, lat), fieldDouble(3, lon)]);
  return fieldBytes(3, fieldBytes(4, fieldBytes(4, fieldBytes(1, coord))));
}

/** DJI ProductMeta packet with GPS, optional altitudes, FaiDegree, and gimbal Euler angles. */
export function dvtmCameraPacket(spec: DvtmCameraPacketSpec): Buffer {
  const coord = Buffer.concat([fieldDouble(2, spec.lat), fieldDouble(3, spec.lon)]);
  const droneParts: Buffer[] = [fieldBytes(4, fieldBytes(1, coord))];
  if (spec.relAltM !== undefined) {
    droneParts.push(fieldBytes(5, fieldFloat(1, spec.relAltM * 1000)));
  }
  if (spec.faiDeg !== undefined) {
    const faiDeci = Math.round(spec.faiDeg * 10);
    droneParts.push(fieldBytes(9, faiDeci !== 0 ? fieldVarint(1, faiDeci) : Buffer.alloc(0)));
  }

  const frameParts: Buffer[] = [];
  if (spec.absAltM !== undefined) {
    frameParts.push(fieldBytes(2, fieldBytes(11, fieldFloat(1, spec.absAltM))));
  }
  frameParts.push(fieldBytes(4, Buffer.concat(droneParts)));
  if (spec.gimbal) {
    const euler = Buffer.concat([
      fieldVarint(1, Math.round(spec.gimbal.pitchDeg * 10)),
      fieldVarint(2, Math.round((spec.gimbal.rollDeg ?? 0) * 10)),
      fieldVarint(3, Math.round(spec.gimbal.yawDeg * 10)),
    ]);
    frameParts.push(fieldBytes(5, fieldBytes(2, euler)));
  }
  return fieldBytes(3, Buffer.concat(frameParts));
}

function uints(...values: number[]): Buffer {
  const bytes = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => bytes.writeUInt32BE(value, index * 4));
  return bytes;
}

function box(type: string, ...children: Buffer[]): Buffer {
  const size = children.reduce((total, child) => total + child.length, 8);
  return Buffer.concat([uints(size), Buffer.from(type, 'latin1'), ...children]);
}

interface TopLevelBox {
  type: string;
  offset: number;
  size: number;
}

function topLevelBoxes(file: Buffer): TopLevelBox[] {
  const boxes: TopLevelBox[] = [];
  for (let offset = 0; offset + 8 <= file.length;) {
    const size = file.readUInt32BE(offset);
    if (size < 8 || offset + size > file.length) {
      throw new Error(`unsupported mp4 box layout at offset ${offset}`);
    }
    boxes.push({ type: file.toString('latin1', offset + 4, offset + 8), offset, size });
    offset += size;
  }
  return boxes;
}

function sampleDeltas(packets: readonly CamMetaPacketSpec[], durationTicks: number): number[] {
  const starts = packets.map((packet) => Math.round(packet.tSec * TIMESCALE));
  return starts.map((start, index) => Math.max(1, (starts[index + 1] ?? durationTicks) - start));
}

function camMetaTrak(packets: readonly CamMetaPacketSpec[], chunkOffset: number, durationSec: number): Buffer {
  const durationTicks = Math.max(1, Math.round(durationSec * TIMESCALE));
  const deltas = sampleDeltas(packets, durationTicks);
  const sampleTable = box('stbl',
    box('stsd', uints(0, 1), box('djmd', Buffer.from([0, 0, 0, 0, 0, 0, 0, 1]))),
    box('stts', uints(0, deltas.length, ...deltas.flatMap((delta) => [1, delta]))),
    box('stsc', uints(0, 1, 1, packets.length, 1)),
    box('stsz', uints(0, 0, packets.length, ...packets.map((packet) => packet.payload.length))),
    box('stco', uints(0, 1, chunkOffset)),
  );
  const dataInfo = box('dinf', box('dref', uints(0, 1), box('url ', uints(1))));
  const handler = box('hdlr', uints(0, 0), Buffer.from('meta'), uints(0, 0, 0), Buffer.from('CAM meta\0'));
  const media = box('mdia',
    box('mdhd', uints(0, 0, 0, TIMESCALE, durationTicks, 0)),
    handler,
    box('minf', box('nmhd', uints(0)), dataInfo, sampleTable),
  );
  const trackHeader = box('tkhd', uints(7, 0, 0, CAM_META_TRACK_ID, 0, durationTicks, 0, 0, 0, 0,
    0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000, 0, 0));
  return box('trak', trackHeader, media);
}

/**
 * Adds a DJI-style "CAM meta" data track to an MP4 whose `moov` box comes last
 * (FFmpeg's default without `+faststart`), so existing chunk offsets stay valid.
 */
export function withCamMetaTrack(
  mp4: Buffer,
  packets: readonly CamMetaPacketSpec[],
  durationSec: number,
): Buffer {
  if (packets.length === 0) throw new Error('expected at least one cam meta packet');
  const boxes = topLevelBoxes(mp4);
  const movie = boxes.at(-1);
  if (movie?.type !== 'moov' || boxes.filter((entry) => entry.type === 'moov').length !== 1) {
    throw new Error('expected a single trailing moov box in the template mp4');
  }
  const head = mp4.subarray(0, movie.offset);
  const mediaData = box('mdat', ...packets.map((packet) => packet.payload));
  const trak = camMetaTrak(packets, head.length + 8, durationSec);
  const movieBox = box('moov', mp4.subarray(movie.offset + 8, movie.offset + movie.size), trak);
  return Buffer.concat([head, mediaData, movieBox]);
}
