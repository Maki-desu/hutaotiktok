export type MetadataMediaCategory = "audio" | "video" | "image" | "other";

export type TaggableAudioFormat = "mp3" | "wav" | "flac" | "m4a";

export interface CoverArtData {
  mimeType: string;
  data: Uint8Array;
  description?: string;
}

export interface AudioTagFields {
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  year: string;
  track: string;
  genre: string;
  composer: string;
  bpm: string;
  comment: string;
}

export interface MetadataEntry {
  key: string;
  label: string;
  value: string;
  group: "technical" | "tags" | "exif";
}

export interface ParsedMediaMetadata {
  fileName: string;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  lastModified: number | null;
  category: MetadataMediaCategory;
  formatLabel: string;
  taggableFormat: TaggableAudioFormat | null;
  durationSec?: number;
  bitrateKbps?: number;
  sampleRateHz?: number;
  channels?: number;
  bitDepth?: number;
  width?: number;
  height?: number;
  codec?: string;
  frameCount?: number;
  tagFormat?: string;
  tags: AudioTagFields;
  coverArt: CoverArtData | null;
  entries: MetadataEntry[];
  rawTags: Record<string, string>;
}

export const EMPTY_AUDIO_TAGS: AudioTagFields = {
  title: "",
  artist: "",
  album: "",
  albumArtist: "",
  year: "",
  track: "",
  genre: "",
  composer: "",
  bpm: "",
  comment: "",
};

const ID3V1_GENRES = [
  "Blues", "Classic Rock", "Country", "Dance", "Disco", "Funk", "Grunge", "Hip-Hop",
  "Jazz", "Metal", "New Age", "Oldies", "Other", "Pop", "R&B", "Rap", "Reggae",
  "Rock", "Techno", "Industrial", "Alternative", "Ska", "Death Metal", "Pranks",
  "Soundtrack", "Euro-Techno", "Ambient", "Trip-Hop", "Vocal", "Jazz+Funk", "Fusion",
  "Trance", "Classical", "Instrumental", "Acid", "House", "Game", "Sound Clip",
  "Gospel", "Noise", "AlternRock", "Bass", "Soul", "Punk", "Space", "Meditative",
  "Instrumental Pop", "Instrumental Rock", "Ethnic", "Gothic", "Darkwave",
  "Techno-Industrial", "Electronic", "Pop-Folk", "Eurodance", "Dream", "Southern Rock",
  "Comedy", "Cult", "Gangsta", "Top 40", "Christian Rap", "Pop/Funk", "Jungle",
  "Native American", "Cabaret", "New Wave", "Psychedelic", "Rave", "Showtunes",
  "Trailer", "Lo-Fi", "Tribal", "Acid Punk", "Acid Jazz", "Polka", "Retro", "Musical",
  "Rock & Roll", "Hard Rock", "Folk", "Folk-Rock", "National Folk", "Swing",
  "Fast Fusion", "Bebob", "Latin", "Revival", "Celtic", "Bluegrass", "Avantgarde",
  "Gothic Rock", "Progressive Rock", "Psychedelic Rock", "Symphonic Rock", "Slow Rock",
  "Big Band", "Chorus", "Easy Listening", "Acoustic", "Humour", "Speech", "Chanson",
  "Opera", "Chamber Music", "Sonata", "Symphony", "Booty Bass", "Primus", "Porn Groove",
  "Satire", "Slow Jam", "Club", "Tango", "Samba", "Folklore", "Ballad", "Power Ballad",
  "Rhythmic Soul", "Freestyle", "Duet", "Punk Rock", "Drum Solo", "A capella",
  "Euro-House", "Dance Hall", "Goa", "Drum & Bass", "Club-House", "Hardcore", "Terror",
  "Indie", "BritPop", "Negerpunk", "Polsk Punk", "Beat", "Christian Gangsta",
  "Heavy Metal", "Black Metal", "Crossover", "Contemporary Christian", "Christian Rock",
  "Merengue", "Salsa", "Thrash Metal", "Anime", "JPop", "Synthpop",
];

export const COMMON_AUDIO_GENRES = [
  "Pop",
  "Hip-Hop",
  "R&B",
  "Rock",
  "Electronic",
  "Lo-Fi",
  "Anime",
  "JPop",
  "K-Pop",
  "Indie",
  "Jazz",
  "Classical",
  "Soundtrack",
  "Acoustic",
  "House",
  "Dance",
  "Metal",
  "Podcast",
] as const;

const utf8Decoder = new TextDecoder("utf-8", { fatal: false });
const utf8Encoder = new TextEncoder();

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  const end = Math.min(bytes.length, offset + length);
  let out = "";
  for (let i = offset; i < end; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function readLatin1(bytes: Uint8Array, offset: number, length: number): string {
  const end = Math.min(bytes.length, offset + length);
  let out = "";
  for (let i = offset; i < end; i += 1) {
    const c = bytes[i];
    if (c === 0) break;
    out += String.fromCharCode(c);
  }
  return out;
}

function encodeAscii(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i += 1) {
    out[i] = str.charCodeAt(i) & 0xff;
  }
  return out;
}

function encodeUtf16LeWithBom(str: string): Uint8Array {
  const out = new Uint8Array(2 + str.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    out[2 + i * 2] = code & 0xff;
    out[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  return out;
}

function decodeUtf16(bytes: Uint8Array, defaultLittleEndian = true): string {
  if (bytes.length < 2) return "";
  let offset = 0;
  let littleEndian = defaultLittleEndian;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    littleEndian = true;
    offset = 2;
  } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    littleEndian = false;
    offset = 2;
  }
  let out = "";
  for (let i = offset; i + 1 < bytes.length; i += 2) {
    const code = littleEndian
      ? bytes[i] | (bytes[i + 1] << 8)
      : (bytes[i] << 8) | bytes[i + 1];
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function decodeId3Text(encoding: number, payload: Uint8Array): string {
  if (payload.length === 0) return "";
  let text = "";
  if (encoding === 0) {
    text = readLatin1(payload, 0, payload.length);
  } else if (encoding === 1) {
    text = decodeUtf16(payload, true);
  } else if (encoding === 2) {
    text = decodeUtf16(payload, false);
  } else {
    let end = payload.length;
    while (end > 0 && payload[end - 1] === 0) end -= 1;
    text = utf8Decoder.decode(payload.subarray(0, end));
  }
  return text.replace(/\0+$/g, "").trim();
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  if (offset + 4 > bytes.length) return 0;
  return (
    ((bytes[offset] << 24) >>> 0) |
    (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) |
    bytes[offset + 3]
  );
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  if (offset + 4 > bytes.length) return 0;
  return (
    bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    ((bytes[offset + 3] << 24) >>> 0)
  );
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  if (offset + 2 > bytes.length) return 0;
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  if (offset + 2 > bytes.length) return 0;
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint24BE(bytes: Uint8Array, offset: number): number {
  if (offset + 3 > bytes.length) return 0;
  return (bytes[offset] << 16) | (bytes[offset + 1] << 8) | bytes[offset + 2];
}

function writeUint32BE(value: number): Uint8Array {
  return new Uint8Array([
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ]);
}

function writeUint32LE(value: number): Uint8Array {
  return new Uint8Array([
    value & 0xff,
    (value >>> 8) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 24) & 0xff,
  ]);
}

function readSynchsafe32(bytes: Uint8Array, offset: number): number {
  if (offset + 4 > bytes.length) return 0;
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function writeSynchsafe32(value: number): Uint8Array {
  return new Uint8Array([
    (value >>> 21) & 0x7f,
    (value >>> 14) & 0x7f,
    (value >>> 7) & 0x7f,
    value & 0x7f,
  ]);
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

function normalizeId3Genre(raw: string): string {
  const trimmed = raw.trim();
  const parenMatch = /^\((\d+)\)(.*)$/.exec(trimmed);
  if (parenMatch) {
    const idx = Number(parenMatch[1]);
    const suffix = parenMatch[2].trim();
    if (suffix) return suffix;
    return ID3V1_GENRES[idx] ?? trimmed;
  }
  if (/^\d+$/.test(trimmed)) {
    const idx = Number(trimmed);
    return ID3V1_GENRES[idx] ?? trimmed;
  }
  return trimmed;
}

export function formatBytesReadable(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${idx === 0 ? Math.round(val) : val.toFixed(val >= 100 ? 0 : 2)} ${units[idx]}`;
}

export function formatDurationReadable(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return "—";
  const totalSec = Math.round(seconds);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function getFileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function findNullTerminator(bytes: Uint8Array, start: number, isUtf16: boolean): number {
  if (isUtf16) {
    for (let i = start; i + 1 < bytes.length; i += 2) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
    }
    return bytes.length;
  }
  for (let i = start; i < bytes.length; i += 1) {
    if (bytes[i] === 0) return i;
  }
  return bytes.length;
}

function detectImageMime(data: Uint8Array, fallback = "image/jpeg"): string {
  if (data.length >= 4 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
    return "image/png";
  }
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    data.length >= 12 &&
    readAscii(data, 0, 4) === "RIFF" &&
    readAscii(data, 8, 4) === "WEBP"
  ) {
    return "image/webp";
  }
  if (data.length >= 4 && readAscii(data, 0, 4) === "GIF8") {
    return "image/gif";
  }
  return fallback;
}

// ── ID3v2 / ID3v1 Parser ──────────────────────────────────────────────────

interface Id3ParseResult {
  tagFormat: string;
  tagSize: number;
  tags: Partial<AudioTagFields>;
  coverArt: CoverArtData | null;
  rawTags: Record<string, string>;
}

function parseId3v2(bytes: Uint8Array, startOffset = 0): Id3ParseResult | null {
  if (startOffset + 10 > bytes.length || readAscii(bytes, startOffset, 3) !== "ID3") {
    return null;
  }
  const major = bytes[startOffset + 3];
  const minor = bytes[startOffset + 4];
  const flags = bytes[startOffset + 5];
  const bodySize = readSynchsafe32(bytes, startOffset + 6);
  const tagEnd = Math.min(bytes.length, startOffset + 10 + bodySize);

  let cursor = startOffset + 10;
  // Skip extended header if present
  if ((flags & 0x40) !== 0 && cursor + 4 <= tagEnd) {
    const extSize =
      major === 4 ? readSynchsafe32(bytes, cursor) : readUint32BE(bytes, cursor);
    cursor += major === 4 ? extSize : extSize + 4;
  }

  const tags: Partial<AudioTagFields> = {};
  const rawTags: Record<string, string> = {};
  let coverArt: CoverArtData | null = null;

  const isV22 = major === 2;
  const headerSize = isV22 ? 6 : 10;

  while (cursor + headerSize <= tagEnd) {
    const frameId = readAscii(bytes, cursor, isV22 ? 3 : 4);
    if (!frameId || frameId.charCodeAt(0) === 0 || !/^[A-Z0-9]{3,4}$/.test(frameId)) {
      break;
    }

    let frameSize = 0;
    if (isV22) {
      frameSize = readUint24BE(bytes, cursor + 3);
    } else if (major === 4) {
      frameSize = readSynchsafe32(bytes, cursor + 4);
    } else {
      frameSize = readUint32BE(bytes, cursor + 4);
    }

    const dataStart = cursor + headerSize;
    const dataEnd = Math.min(tagEnd, dataStart + frameSize);
    if (frameSize <= 0 || dataStart >= tagEnd) break;

    const frameData = bytes.subarray(dataStart, dataEnd);
    cursor = dataEnd;

    if (frameId === "APIC" || frameId === "PIC") {
      if (frameData.length > 4) {
        const enc = frameData[0];
        const isUtf16 = enc === 1 || enc === 2;
        let p = 1;
        let mimeType = "image/jpeg";
        if (frameId === "PIC") {
          const fmt = readAscii(frameData, p, 3).toUpperCase();
          mimeType = fmt === "PNG" ? "image/png" : "image/jpeg";
          p += 3;
        } else {
          const mimeEnd = findNullTerminator(frameData, p, false);
          const rawMime = readLatin1(frameData, p, mimeEnd - p).trim();
          if (rawMime) {
            mimeType = rawMime.includes("/") ? rawMime : `image/${rawMime.toLowerCase()}`;
          }
          p = mimeEnd + 1;
        }
        // picture type byte
        p += 1;
        const descEnd = findNullTerminator(frameData, p, isUtf16);
        const description = decodeId3Text(enc, frameData.subarray(p, descEnd));
        p = descEnd + (isUtf16 ? 2 : 1);
        if (p < frameData.length) {
          const imgBytes = frameData.slice(p);
          if (imgBytes.length > 16) {
            coverArt = {
              mimeType: detectImageMime(imgBytes, mimeType),
              data: imgBytes,
              description: description || undefined,
            };
          }
        }
      }
      continue;
    }

    if (frameId === "COMM" || frameId === "COM") {
      if (frameData.length > 4) {
        const enc = frameData[0];
        const isUtf16 = enc === 1 || enc === 2;
        const descEnd = findNullTerminator(frameData, 4, isUtf16);
        const textStart = descEnd + (isUtf16 ? 2 : 1);
        const comment = decodeId3Text(enc, frameData.subarray(textStart));
        if (comment && !tags.comment) {
          tags.comment = comment;
          rawTags.Comment = comment;
        }
      }
      continue;
    }

    if (frameId === "TXXX" || frameId === "TXX") {
      if (frameData.length > 1) {
        const enc = frameData[0];
        const isUtf16 = enc === 1 || enc === 2;
        const keyEnd = findNullTerminator(frameData, 1, isUtf16);
        const key = decodeId3Text(enc, frameData.subarray(1, keyEnd));
        const val = decodeId3Text(enc, frameData.subarray(keyEnd + (isUtf16 ? 2 : 1)));
        if (key && val) rawTags[key] = val;
      }
      continue;
    }

    if (frameId.startsWith("T") && frameData.length > 1) {
      const enc = frameData[0];
      const value = decodeId3Text(enc, frameData.subarray(1));
      if (!value) continue;

      switch (frameId) {
        case "TIT2":
        case "TT2":
          tags.title = value;
          rawTags.Title = value;
          break;
        case "TPE1":
        case "TP1":
          tags.artist = value;
          rawTags.Artist = value;
          break;
        case "TALB":
        case "TAL":
          tags.album = value;
          rawTags.Album = value;
          break;
        case "TPE2":
        case "TP2":
          tags.albumArtist = value;
          rawTags["Album Artist"] = value;
          break;
        case "TYER":
        case "TDRC":
        case "TYE":
          if (!tags.year) {
            tags.year = value.slice(0, 4);
            rawTags.Year = tags.year;
          }
          break;
        case "TRCK":
        case "TRK":
          tags.track = value;
          rawTags.Track = value;
          break;
        case "TCON":
        case "TCO": {
          const normalized = normalizeId3Genre(value);
          tags.genre = normalized;
          rawTags.Genre = normalized;
          break;
        }
        case "TCOM":
        case "TCM":
          tags.composer = value;
          rawTags.Composer = value;
          break;
        case "TBPM":
        case "TBP":
          tags.bpm = value;
          rawTags.BPM = value;
          break;
        case "TSSE":
          rawTags.Encoder = value;
          break;
        case "TPUB":
          rawTags.Publisher = value;
          break;
        case "TCOP":
          rawTags.Copyright = value;
          break;
        default:
          rawTags[frameId] = value;
          break;
      }
    }
  }

  return {
    tagFormat: `ID3v2.${major}.${minor}`,
    tagSize: 10 + bodySize,
    tags,
    coverArt,
    rawTags,
  };
}

function parseId3v1(bytes: Uint8Array): Partial<AudioTagFields> | null {
  if (bytes.length < 128) return null;
  const start = bytes.length - 128;
  if (readAscii(bytes, start, 3) !== "TAG") return null;

  const title = readLatin1(bytes, start + 3, 30).trim();
  const artist = readLatin1(bytes, start + 33, 30).trim();
  const album = readLatin1(bytes, start + 63, 30).trim();
  const year = readLatin1(bytes, start + 93, 4).trim();
  const hasTrack = bytes[start + 125] === 0 && bytes[start + 126] !== 0;
  const comment = readLatin1(bytes, start + 97, hasTrack ? 28 : 30).trim();
  const track = hasTrack ? String(bytes[start + 126]) : "";
  const genreIdx = bytes[start + 127];
  const genre = genreIdx < ID3V1_GENRES.length ? ID3V1_GENRES[genreIdx] : "";

  return {
    ...(title ? { title } : {}),
    ...(artist ? { artist } : {}),
    ...(album ? { album } : {}),
    ...(year ? { year } : {}),
    ...(comment ? { comment } : {}),
    ...(track ? { track } : {}),
    ...(genre ? { genre } : {}),
  };
}

function parseMpegAudioFrame(bytes: Uint8Array, startOffset: number): {
  codec?: string;
  bitrateKbps?: number;
  sampleRateHz?: number;
  channels?: number;
  durationSec?: number;
} {
  const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
  const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
  const SAMPLE_RATES: Record<number, number[]> = {
    3: [44100, 48000, 32000], // MPEG 1
    2: [22050, 24000, 16000], // MPEG 2
    0: [11025, 12000, 8000],  // MPEG 2.5
  };

  const searchLimit = Math.min(bytes.length - 4, startOffset + 16384);
  for (let i = startOffset; i < searchLimit; i += 1) {
    if (bytes[i] !== 0xff || (bytes[i + 1] & 0xe0) !== 0xe0) continue;
    const versionBits = (bytes[i + 1] >> 3) & 0x03;
    const layerBits = (bytes[i + 1] >> 1) & 0x03;
    const bitrateIdx = (bytes[i + 2] >> 4) & 0x0f;
    const srIdx = (bytes[i + 2] >> 2) & 0x03;
    const channelMode = (bytes[i + 3] >> 6) & 0x03;

    if (versionBits === 1 || layerBits === 0 || bitrateIdx === 0 || bitrateIdx === 15 || srIdx === 3) {
      continue;
    }

    const sampleRates = SAMPLE_RATES[versionBits];
    if (!sampleRates) continue;
    const sampleRateHz = sampleRates[srIdx];
    const bitrateKbps = versionBits === 3 ? BITRATES_V1_L3[bitrateIdx] : BITRATES_V2_L3[bitrateIdx];
    const channels = channelMode === 3 ? 1 : 2;
    const versionLabel = versionBits === 3 ? "MPEG-1" : versionBits === 2 ? "MPEG-2" : "MPEG-2.5";
    const layerLabel = layerBits === 1 ? "Layer III (MP3)" : layerBits === 2 ? "Layer II" : "Layer I";

    const audioBytes = Math.max(0, bytes.length - startOffset - (parseId3v1(bytes) ? 128 : 0));
    const durationSec = bitrateKbps > 0 ? (audioBytes * 8) / (bitrateKbps * 1000) : undefined;

    return {
      codec: `${versionLabel} ${layerLabel}`,
      bitrateKbps: bitrateKbps || undefined,
      sampleRateHz,
      channels,
      durationSec,
    };
  }
  return {};
}

// ── WAV Parser ────────────────────────────────────────────────────────────

function parseWav(bytes: Uint8Array) {
  let channels: number | undefined;
  let sampleRateHz: number | undefined;
  let bitDepth: number | undefined;
  let bitrateKbps: number | undefined;
  let durationSec: number | undefined;
  let codec = "PCM";
  const tags: Partial<AudioTagFields> = {};
  const rawTags: Record<string, string> = {};
  let coverArt: CoverArtData | null = null;
  let tagFormat: string | undefined;

  let offset = 12;
  let byteRate = 0;

  while (offset + 8 <= bytes.length) {
    const id = readAscii(bytes, offset, 4);
    const size = readUint32LE(bytes, offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(bytes.length, dataStart + size);

    if (id === "fmt " && size >= 16) {
      const audioFormat = readUint16LE(bytes, dataStart);
      channels = readUint16LE(bytes, dataStart + 2);
      sampleRateHz = readUint32LE(bytes, dataStart + 4);
      byteRate = readUint32LE(bytes, dataStart + 8);
      bitDepth = readUint16LE(bytes, dataStart + 14);
      bitrateKbps = byteRate > 0 ? Math.round((byteRate * 8) / 1000) : undefined;
      codec = audioFormat === 1 ? "Uncompressed PCM" : audioFormat === 3 ? "IEEE Float PCM" : `WAV Format #${audioFormat}`;
    } else if (id === "data" && byteRate > 0) {
      durationSec = size / byteRate;
    } else if (id === "LIST" && size >= 4 && readAscii(bytes, dataStart, 4) === "INFO") {
      tagFormat = tagFormat ? `${tagFormat} + RIFF INFO` : "RIFF INFO";
      let sub = dataStart + 4;
      while (sub + 8 <= dataEnd) {
        const subId = readAscii(bytes, sub, 4);
        const subSize = readUint32LE(bytes, sub + 4);
        const val = utf8Decoder
          .decode(bytes.subarray(sub + 8, Math.min(dataEnd, sub + 8 + subSize)))
          .replace(/\0+$/g, "")
          .trim();
        if (val) {
          switch (subId) {
            case "INAM": tags.title = val; rawTags.Title = val; break;
            case "IART": tags.artist = val; rawTags.Artist = val; break;
            case "IPRD": tags.album = val; rawTags.Album = val; break;
            case "ICRD": tags.year = val.slice(0, 4); rawTags.Year = tags.year; break;
            case "IGNR": tags.genre = val; rawTags.Genre = val; break;
            case "ICMT": tags.comment = val; rawTags.Comment = val; break;
            case "ITRK": tags.track = val; rawTags.Track = val; break;
            case "ISFT": rawTags.Software = val; break;
            case "ICOP": rawTags.Copyright = val; break;
            default: rawTags[subId] = val; break;
          }
        }
        sub += 8 + subSize + (subSize % 2);
      }
    } else if (id.toLowerCase() === "id3 ") {
      const id3 = parseId3v2(bytes, dataStart);
      if (id3) {
        tagFormat = id3.tagFormat;
        Object.assign(tags, id3.tags);
        Object.assign(rawTags, id3.rawTags);
        if (id3.coverArt) coverArt = id3.coverArt;
      }
    }

    offset = dataStart + size + (size % 2);
    if (size === 0 && offset <= dataStart) break;
  }

  return { channels, sampleRateHz, bitDepth, bitrateKbps, durationSec, codec, tags, rawTags, coverArt, tagFormat };
}

// ── FLAC Parser ───────────────────────────────────────────────────────────

function parseVorbisCommentBlock(block: Uint8Array): {
  tags: Partial<AudioTagFields>;
  rawTags: Record<string, string>;
} {
  const tags: Partial<AudioTagFields> = {};
  const rawTags: Record<string, string> = {};
  if (block.length < 8) return { tags, rawTags };

  let cursor = 0;
  const vendorLen = readUint32LE(block, cursor);
  cursor += 4;
  if (cursor + vendorLen > block.length) return { tags, rawTags };
  const vendor = utf8Decoder.decode(block.subarray(cursor, cursor + vendorLen)).trim();
  if (vendor) rawTags.Encoder = vendor;
  cursor += vendorLen;

  if (cursor + 4 > block.length) return { tags, rawTags };
  const count = readUint32LE(block, cursor);
  cursor += 4;

  for (let i = 0; i < count && cursor + 4 <= block.length; i += 1) {
    const len = readUint32LE(block, cursor);
    cursor += 4;
    if (cursor + len > block.length) break;
    const entry = utf8Decoder.decode(block.subarray(cursor, cursor + len));
    cursor += len;
    const eq = entry.indexOf("=");
    if (eq <= 0) continue;
    const key = entry.slice(0, eq).toUpperCase();
    const val = entry.slice(eq + 1).trim();
    if (!val) continue;

    switch (key) {
      case "TITLE": tags.title = val; rawTags.Title = val; break;
      case "ARTIST": tags.artist = val; rawTags.Artist = val; break;
      case "ALBUM": tags.album = val; rawTags.Album = val; break;
      case "ALBUMARTIST":
      case "ALBUM_ARTIST":
        tags.albumArtist = val; rawTags["Album Artist"] = val; break;
      case "DATE":
      case "YEAR":
        if (!tags.year) { tags.year = val.slice(0, 4); rawTags.Year = tags.year; }
        break;
      case "TRACKNUMBER": tags.track = val; rawTags.Track = val; break;
      case "GENRE": tags.genre = val; rawTags.Genre = val; break;
      case "COMPOSER": tags.composer = val; rawTags.Composer = val; break;
      case "BPM": tags.bpm = val; rawTags.BPM = val; break;
      case "COMMENT":
      case "DESCRIPTION":
        if (!tags.comment) { tags.comment = val; rawTags.Comment = val; }
        break;
      default:
        rawTags[key] = val;
        break;
    }
  }
  return { tags, rawTags };
}

function parseFlacPictureBlock(block: Uint8Array): CoverArtData | null {
  if (block.length < 32) return null;
  let pos = 4; // skip picture type
  const mimeLen = readUint32BE(block, pos);
  pos += 4;
  if (pos + mimeLen + 4 > block.length) return null;
  const mimeType = readAscii(block, pos, mimeLen) || "image/jpeg";
  pos += mimeLen;
  const descLen = readUint32BE(block, pos);
  pos += 4;
  if (pos + descLen + 20 > block.length) return null;
  const description = utf8Decoder.decode(block.subarray(pos, pos + descLen)).trim();
  pos += descLen + 16; // skip width, height, depth, colors
  const dataLen = readUint32BE(block, pos);
  pos += 4;
  if (dataLen <= 0 || pos + dataLen > block.length) return null;
  const data = block.slice(pos, pos + dataLen);
  return { mimeType: detectImageMime(data, mimeType), data, description: description || undefined };
}

function parseFlac(bytes: Uint8Array) {
  let sampleRateHz: number | undefined;
  let channels: number | undefined;
  let bitDepth: number | undefined;
  let durationSec: number | undefined;
  let bitrateKbps: number | undefined;
  const tags: Partial<AudioTagFields> = {};
  const rawTags: Record<string, string> = {};
  let coverArt: CoverArtData | null = null;
  let tagFormat: string | undefined;

  let pos = 4; // after 'fLaC'
  while (pos + 4 <= bytes.length) {
    const headerByte = bytes[pos];
    const isLast = (headerByte & 0x80) !== 0;
    const blockType = headerByte & 0x7f;
    const blockLen = readUint24BE(bytes, pos + 1);
    const blockStart = pos + 4;
    const blockEnd = Math.min(bytes.length, blockStart + blockLen);
    const block = bytes.subarray(blockStart, blockEnd);

    if (blockType === 0 && block.length >= 18) {
      // STREAMINFO
      sampleRateHz = (block[10] << 12) | (block[11] << 4) | ((block[12] & 0xf0) >>> 4);
      channels = ((block[12] & 0x0e) >>> 1) + 1;
      bitDepth = (((block[12] & 0x01) << 4) | ((block[13] & 0xf0) >>> 4)) + 1;
      const totalSamplesHigh = block[13] & 0x0f;
      const totalSamplesLow = readUint32BE(block, 14);
      const totalSamples = totalSamplesHigh * 0x100000000 + totalSamplesLow;
      if (sampleRateHz > 0 && totalSamples > 0) {
        durationSec = totalSamples / sampleRateHz;
        bitrateKbps = Math.round((bytes.length * 8) / (durationSec * 1000));
      }
    } else if (blockType === 4) {
      tagFormat = "Vorbis Comment (FLAC)";
      const parsed = parseVorbisCommentBlock(block);
      Object.assign(tags, parsed.tags);
      Object.assign(rawTags, parsed.rawTags);
    } else if (blockType === 6 && !coverArt) {
      coverArt = parseFlacPictureBlock(block);
    }

    pos = blockEnd;
    if (isLast) break;
  }

  return {
    sampleRateHz,
    channels,
    bitDepth,
    durationSec,
    bitrateKbps,
    codec: "FLAC Lossless",
    tags,
    rawTags,
    coverArt,
    tagFormat,
  };
}

// ── MP4 / M4A Parser ──────────────────────────────────────────────────────

interface Mp4Box {
  type: string;
  start: number;
  dataStart: number;
  end: number;
}

function readMp4Boxes(bytes: Uint8Array, start: number, end: number): Mp4Box[] {
  const boxes: Mp4Box[] = [];
  let pos = start;
  while (pos + 8 <= end) {
    let size = readUint32BE(bytes, pos);
    const type = readAscii(bytes, pos + 4, 4);
    let headerSize = 8;
    if (size === 1 && pos + 16 <= end) {
      // 64-bit extended size
      const high = readUint32BE(bytes, pos + 8);
      const low = readUint32BE(bytes, pos + 12);
      size = high * 0x100000000 + low;
      headerSize = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < headerSize || pos + size > end) break;
    boxes.push({ type, start: pos, dataStart: pos + headerSize, end: pos + size });
    pos += size;
  }
  return boxes;
}

function parseMp4(bytes: Uint8Array) {
  let durationSec: number | undefined;
  let width: number | undefined;
  let height: number | undefined;
  let codec: string | undefined;
  let hasVideoTrack = false;
  const tags: Partial<AudioTagFields> = {};
  const rawTags: Record<string, string> = {};
  let coverArt: CoverArtData | null = null;
  let tagFormat: string | undefined;

  const topBoxes = readMp4Boxes(bytes, 0, bytes.length);
  for (const box of topBoxes) {
    if (box.type === "ftyp" && box.end - box.dataStart >= 4) {
      const majorBrand = readAscii(bytes, box.dataStart, 4).trim();
      if (majorBrand) rawTags["Container Brand"] = majorBrand;
    }
    if (box.type !== "moov") continue;

    const moovChildren = readMp4Boxes(bytes, box.dataStart, box.end);
    for (const child of moovChildren) {
      if (child.type === "mvhd" && child.end - child.dataStart >= 20) {
        const version = bytes[child.dataStart];
        if (version === 1 && child.end - child.dataStart >= 32) {
          const timescale = readUint32BE(bytes, child.dataStart + 20);
          const durHigh = readUint32BE(bytes, child.dataStart + 24);
          const durLow = readUint32BE(bytes, child.dataStart + 28);
          const dur = durHigh * 0x100000000 + durLow;
          if (timescale > 0 && dur > 0) durationSec = dur / timescale;
        } else {
          const timescale = readUint32BE(bytes, child.dataStart + 12);
          const dur = readUint32BE(bytes, child.dataStart + 16);
          if (timescale > 0 && dur > 0) durationSec = dur / timescale;
        }
      } else if (child.type === "trak") {
        const trakChildren = readMp4Boxes(bytes, child.dataStart, child.end);
        for (const tc of trakChildren) {
          if (tc.type === "tkhd" && tc.end - tc.dataStart >= 84) {
            const version = bytes[tc.dataStart];
            const dimOffset = tc.dataStart + (version === 1 ? 88 : 76);
            if (dimOffset + 8 <= tc.end) {
              const w = readUint32BE(bytes, dimOffset) >>> 16;
              const h = readUint32BE(bytes, dimOffset + 4) >>> 16;
              if (w > 0 && h > 0) {
                hasVideoTrack = true;
                width = w;
                height = h;
              }
            }
          } else if (tc.type === "mdia") {
            const mdiaChildren = readMp4Boxes(bytes, tc.dataStart, tc.end);
            for (const mc of mdiaChildren) {
              if (mc.type === "minf") {
                const minfChildren = readMp4Boxes(bytes, mc.dataStart, mc.end);
                for (const stbl of minfChildren) {
                  if (stbl.type !== "stbl") continue;
                  const stblChildren = readMp4Boxes(bytes, stbl.dataStart, stbl.end);
                  for (const stsd of stblChildren) {
                    if (stsd.type === "stsd" && stsd.end - stsd.dataStart >= 16) {
                      const entryType = readAscii(bytes, stsd.dataStart + 12, 4).trim();
                      if (entryType) {
                        const label =
                          entryType === "avc1" ? "H.264 (AVC)"
                            : entryType === "hvc1" || entryType === "hev1" ? "H.265 (HEVC)"
                            : entryType === "mp4a" ? "AAC"
                            : entryType === "alac" ? "ALAC"
                            : entryType === "Opus" ? "Opus"
                            : entryType;
                        codec = codec ? (codec.includes(label) ? codec : `${codec} / ${label}`) : label;
                      }
                    }
                  }
                }
              }
            }
          }
        }
      } else if (child.type === "udta") {
        const udtaChildren = readMp4Boxes(bytes, child.dataStart, child.end);
        for (const uc of udtaChildren) {
          if (uc.type !== "meta" || uc.end - uc.dataStart < 12) continue;
          const metaChildren = readMp4Boxes(bytes, uc.dataStart + 4, uc.end);
          for (const mc of metaChildren) {
            if (mc.type !== "ilst") continue;
            tagFormat = "MP4 / iTunes Atoms";
            const items = readMp4Boxes(bytes, mc.dataStart, mc.end);
            for (const item of items) {
              const subBoxes = readMp4Boxes(bytes, item.dataStart, item.end);
              const dataBox = subBoxes.find((b) => b.type === "data");
              if (!dataBox || dataBox.end - dataBox.dataStart < 8) continue;
              const dataType = readUint32BE(bytes, dataBox.dataStart);
              const payload = bytes.subarray(dataBox.dataStart + 8, dataBox.end);

              if (item.type === "covr" && payload.length > 16) {
                const mime = dataType === 14 ? "image/png" : "image/jpeg";
                coverArt = { mimeType: detectImageMime(payload, mime), data: payload.slice() };
                continue;
              }
              if (item.type === "trkn" && payload.length >= 4) {
                const trackNum = readUint16BE(payload, 2);
                const total = payload.length >= 6 ? readUint16BE(payload, 4) : 0;
                if (trackNum > 0) {
                  tags.track = total > 0 ? `${trackNum}/${total}` : String(trackNum);
                  rawTags.Track = tags.track;
                }
                continue;
              }
              if (item.type === "tmpo" && payload.length >= 2) {
                const bpm = readUint16BE(payload, 0);
                if (bpm > 0) {
                  tags.bpm = String(bpm);
                  rawTags.BPM = tags.bpm;
                }
                continue;
              }
              if (item.type === "gnre" && payload.length >= 2) {
                const idx = readUint16BE(payload, 0) - 1;
                if (idx >= 0 && idx < ID3V1_GENRES.length) {
                  tags.genre = ID3V1_GENRES[idx];
                  rawTags.Genre = tags.genre;
                }
                continue;
              }

              const text = utf8Decoder.decode(payload).replace(/\0+$/g, "").trim();
              if (!text) continue;
              switch (item.type) {
                case "\u00a9nam": tags.title = text; rawTags.Title = text; break;
                case "\u00a9ART": tags.artist = text; rawTags.Artist = text; break;
                case "\u00a9alb": tags.album = text; rawTags.Album = text; break;
                case "aART": tags.albumArtist = text; rawTags["Album Artist"] = text; break;
                case "\u00a9day": tags.year = text.slice(0, 4); rawTags.Year = tags.year; break;
                case "\u00a9gen": tags.genre = text; rawTags.Genre = text; break;
                case "\u00a9wrt": tags.composer = text; rawTags.Composer = text; break;
                case "\u00a9cmt": tags.comment = text; rawTags.Comment = text; break;
                case "\u00a9too": rawTags.Encoder = text; break;
                default: rawTags[item.type] = text; break;
              }
            }
          }
        }
      }
    }
  }

  const bitrateKbps =
    durationSec && durationSec > 0 ? Math.round((bytes.length * 8) / (durationSec * 1000)) : undefined;

  return {
    durationSec,
    bitrateKbps,
    width,
    height,
    codec,
    hasVideoTrack,
    tags,
    rawTags,
    coverArt,
    tagFormat,
  };
}

// ── Image Parsers (PNG / JPEG EXIF / GIF / WebP) ──────────────────────────

function parsePng(bytes: Uint8Array) {
  let width: number | undefined;
  let height: number | undefined;
  let bitDepth: number | undefined;
  const rawTags: Record<string, string> = {};

  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const len = readUint32BE(bytes, pos);
    const type = readAscii(bytes, pos + 4, 4);
    const dataStart = pos + 8;
    const dataEnd = Math.min(bytes.length, dataStart + len);

    if (type === "IHDR" && len >= 13) {
      width = readUint32BE(bytes, dataStart);
      height = readUint32BE(bytes, dataStart + 4);
      bitDepth = bytes[dataStart + 8];
      const colorType = bytes[dataStart + 9];
      const colorNames: Record<number, string> = {
        0: "Grayscale",
        2: "RGB",
        3: "Indexed Palette",
        4: "Grayscale + Alpha",
        6: "RGBA",
      };
      if (colorNames[colorType]) rawTags["Color Mode"] = colorNames[colorType];
    } else if (type === "tEXt") {
      const zero = findNullTerminator(bytes.subarray(dataStart, dataEnd), 0, false);
      const key = readLatin1(bytes, dataStart, zero).trim();
      const val = readLatin1(bytes, dataStart + zero + 1, len - zero - 1).trim();
      if (key && val) rawTags[key] = val.slice(0, 300);
    } else if (type === "iTXt") {
      const sub = bytes.subarray(dataStart, dataEnd);
      const zero = findNullTerminator(sub, 0, false);
      const key = readLatin1(sub, 0, zero).trim();
      if (zero + 3 < sub.length && sub[zero + 1] === 0) {
        const langEnd = findNullTerminator(sub, zero + 3, false);
        const transEnd = findNullTerminator(sub, langEnd + 1, false);
        const val = utf8Decoder.decode(sub.subarray(transEnd + 1)).trim();
        if (key && val) rawTags[key] = val.slice(0, 300);
      }
    } else if (type === "IEND") {
      break;
    }
    pos = dataEnd + 4;
  }

  return { width, height, bitDepth, rawTags };
}

function parseExifBlock(bytes: Uint8Array, tiffStart: number, blockEnd: number): Record<string, string> {
  const out: Record<string, string> = {};
  if (tiffStart + 8 > blockEnd) return out;
  const endian = readAscii(bytes, tiffStart, 2);
  const le = endian === "II";
  if (!le && endian !== "MM") return out;

  const u16 = (o: number) => (le ? readUint16LE(bytes, o) : readUint16BE(bytes, o));
  const u32 = (o: number) => (le ? readUint32LE(bytes, o) : readUint32BE(bytes, o));

  const TAG_NAMES: Record<number, string> = {
    0x010f: "Camera Make",
    0x0110: "Camera Model",
    0x0112: "Orientation",
    0x0131: "Software",
    0x0132: "Date Modified",
    0x013b: "Artist",
    0x8298: "Copyright",
    0x829a: "Exposure Time",
    0x829d: "F-Number",
    0x8827: "ISO",
    0x9003: "Date Taken",
    0x920a: "Focal Length",
    0xa434: "Lens Model",
  };

  const readIfd = (ifdOffset: number, depth = 0) => {
    if (depth > 2) return;
    const base = tiffStart + ifdOffset;
    if (base + 2 > blockEnd) return;
    const count = u16(base);
    for (let i = 0; i < count; i += 1) {
      const entry = base + 2 + i * 12;
      if (entry + 12 > blockEnd) break;
      const tag = u16(entry);
      const type = u16(entry + 2);
      const num = u32(entry + 4);
      const valOffsetField = entry + 8;

      if (tag === 0x8769) {
        readIfd(u32(valOffsetField), depth + 1);
        continue;
      }

      const name = TAG_NAMES[tag];
      if (!name) continue;

      if (type === 2 && num > 0 && num < 512) {
        const strOff = num <= 4 ? valOffsetField : tiffStart + u32(valOffsetField);
        if (strOff + num <= blockEnd) {
          const val = readLatin1(bytes, strOff, num).trim();
          if (val) out[name] = val;
        }
      } else if (type === 3 && num >= 1) {
        out[name] = String(u16(valOffsetField));
      } else if (type === 4 && num >= 1) {
        out[name] = String(u32(valOffsetField));
      } else if (type === 5 && num >= 1) {
        const ratOff = tiffStart + u32(valOffsetField);
        if (ratOff + 8 <= blockEnd) {
          const numVal = u32(ratOff);
          const denVal = u32(ratOff + 4);
          if (denVal > 0) {
            if (tag === 0x829a && numVal > 0 && numVal < denVal) {
              out[name] = `1/${Math.round(denVal / numVal)}s`;
            } else if (tag === 0x829d) {
              out[name] = `f/${(numVal / denVal).toFixed(1)}`;
            } else if (tag === 0x920a) {
              out[name] = `${(numVal / denVal).toFixed(1)}mm`;
            } else {
              out[name] = String(Number((numVal / denVal).toFixed(2)));
            }
          }
        }
      }
    }
  };

  readIfd(u32(tiffStart + 4));
  return out;
}

function parseJpeg(bytes: Uint8Array) {
  let width: number | undefined;
  let height: number | undefined;
  const exif: Record<string, string> = {};

  let pos = 2;
  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) break;
    while (pos < bytes.length && bytes[pos] === 0xff) pos += 1;
    if (pos >= bytes.length) break;
    const marker = bytes[pos];
    pos += 1;
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (pos + 2 > bytes.length) break;
    const segLen = readUint16BE(bytes, pos);
    const segStart = pos + 2;
    const segEnd = Math.min(bytes.length, pos + segLen);

    if (
      (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) &&
      segStart + 5 <= segEnd
    ) {
      height = readUint16BE(bytes, segStart + 1);
      width = readUint16BE(bytes, segStart + 3);
    } else if (marker === 0xe1 && segStart + 6 <= segEnd && readAscii(bytes, segStart, 6) === "Exif\0\0") {
      Object.assign(exif, parseExifBlock(bytes, segStart + 6, segEnd));
    } else if (marker === 0xfe && segEnd > segStart) {
      const comment = utf8Decoder.decode(bytes.subarray(segStart, segEnd)).trim();
      if (comment) exif.Comment = comment.slice(0, 300);
    }

    pos = segEnd;
  }

  return { width, height, exif };
}

function parseGif(bytes: Uint8Array) {
  const version = readAscii(bytes, 0, 6);
  const width = readUint16LE(bytes, 6);
  const height = readUint16LE(bytes, 8);
  let frameCount = 0;
  for (let i = 13; i + 1 < bytes.length; i += 1) {
    if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9) frameCount += 1;
  }
  return { version, width, height, frameCount: Math.max(1, frameCount) };
}

// ── Unified Binary Metadata Parser (pure, synchronous, unit-testable) ─────

export function parseMetadataFromBytes(
  bytes: Uint8Array,
  meta: { name: string; type?: string; lastModified?: number | null },
): ParsedMediaMetadata {
  const extension = getFileExtension(meta.name);
  const mimeType = meta.type || guessMimeFromExtension(extension);
  const tags: AudioTagFields = { ...EMPTY_AUDIO_TAGS };
  const rawTags: Record<string, string> = {};
  const exifTags: Record<string, string> = {};
  let coverArt: CoverArtData | null = null;
  let tagFormat: string | undefined;
  let category: MetadataMediaCategory = "other";
  let formatLabel = extension ? extension.toUpperCase() : "Binary File";
  let taggableFormat: TaggableAudioFormat | null = null;
  let durationSec: number | undefined;
  let bitrateKbps: number | undefined;
  let sampleRateHz: number | undefined;
  let channels: number | undefined;
  let bitDepth: number | undefined;
  let width: number | undefined;
  let height: number | undefined;
  let codec: string | undefined;
  let frameCount: number | undefined;

  const isId3Mp3 = bytes.length >= 3 && readAscii(bytes, 0, 3) === "ID3";
  const isRawMp3 =
    bytes.length >= 2 &&
    bytes[0] === 0xff &&
    (bytes[1] & 0xe0) === 0xe0 &&
    (extension === "mp3" || mimeType === "audio/mpeg");
  const isWav =
    bytes.length >= 12 &&
    readAscii(bytes, 0, 4) === "RIFF" &&
    readAscii(bytes, 8, 4) === "WAVE";
  const isFlac = bytes.length >= 4 && readAscii(bytes, 0, 4) === "fLaC";
  const isMp4Family = bytes.length >= 8 && readAscii(bytes, 4, 4) === "ftyp";
  const isPng =
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47;
  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isGif = bytes.length >= 6 && (readAscii(bytes, 0, 6) === "GIF87a" || readAscii(bytes, 0, 6) === "GIF89a");
  const isWebp =
    bytes.length >= 12 &&
    readAscii(bytes, 0, 4) === "RIFF" &&
    readAscii(bytes, 8, 4) === "WEBP";
  const isOgg = bytes.length >= 4 && readAscii(bytes, 0, 4) === "OggS";

  if (isId3Mp3 || isRawMp3 || extension === "mp3") {
    category = "audio";
    formatLabel = "MP3 Audio";
    taggableFormat = "mp3";
    let audioStart = 0;
    const id3v2 = parseId3v2(bytes, 0);
    if (id3v2) {
      tagFormat = id3v2.tagFormat;
      audioStart = id3v2.tagSize;
      Object.assign(tags, id3v2.tags);
      Object.assign(rawTags, id3v2.rawTags);
      coverArt = id3v2.coverArt;
    }
    const id3v1 = parseId3v1(bytes);
    if (id3v1) {
      tagFormat = tagFormat ? `${tagFormat} + ID3v1` : "ID3v1";
      for (const [k, v] of Object.entries(id3v1) as Array<[keyof AudioTagFields, string]>) {
        if (!tags[k] && v) {
          tags[k] = v;
          rawTags[k.charAt(0).toUpperCase() + k.slice(1)] = v;
        }
      }
    }
    const mpeg = parseMpegAudioFrame(bytes, audioStart);
    codec = mpeg.codec ?? "MPEG Layer III (MP3)";
    bitrateKbps = mpeg.bitrateKbps;
    sampleRateHz = mpeg.sampleRateHz;
    channels = mpeg.channels;
    durationSec = mpeg.durationSec;
  } else if (isWav) {
    category = "audio";
    formatLabel = "WAV Audio";
    taggableFormat = "wav";
    const wav = parseWav(bytes);
    channels = wav.channels;
    sampleRateHz = wav.sampleRateHz;
    bitDepth = wav.bitDepth;
    bitrateKbps = wav.bitrateKbps;
    durationSec = wav.durationSec;
    codec = wav.codec;
    tagFormat = wav.tagFormat;
    Object.assign(tags, wav.tags);
    Object.assign(rawTags, wav.rawTags);
    coverArt = wav.coverArt;
  } else if (isFlac) {
    category = "audio";
    formatLabel = "FLAC Lossless Audio";
    taggableFormat = "flac";
    const flac = parseFlac(bytes);
    sampleRateHz = flac.sampleRateHz;
    channels = flac.channels;
    bitDepth = flac.bitDepth;
    durationSec = flac.durationSec;
    bitrateKbps = flac.bitrateKbps;
    codec = flac.codec;
    tagFormat = flac.tagFormat;
    Object.assign(tags, flac.tags);
    Object.assign(rawTags, flac.rawTags);
    coverArt = flac.coverArt;
  } else if (isMp4Family) {
    const mp4 = parseMp4(bytes);
    const isAudioExt = extension === "m4a" || extension === "m4b" || mimeType.startsWith("audio/");
    const isAudio = isAudioExt || !mp4.hasVideoTrack;
    category = isAudio ? "audio" : "video";
    formatLabel = extension === "mov" ? "QuickTime MOV" : isAudio ? "M4A Audio" : "MP4 Video";
    taggableFormat = isAudio ? "m4a" : null;
    durationSec = mp4.durationSec;
    bitrateKbps = mp4.bitrateKbps;
    width = mp4.width;
    height = mp4.height;
    codec = mp4.codec;
    tagFormat = mp4.tagFormat;
    Object.assign(tags, mp4.tags);
    Object.assign(rawTags, mp4.rawTags);
    coverArt = mp4.coverArt;
  } else if (isOgg) {
    category = "audio";
    formatLabel = extension === "opus" ? "Opus Audio" : "OGG Audio";
    codec = readAscii(bytes, 28, 8).includes("OpusHead") ? "Opus" : "Vorbis";
  } else if (isPng) {
    category = "image";
    formatLabel = "PNG Image";
    const png = parsePng(bytes);
    width = png.width;
    height = png.height;
    bitDepth = png.bitDepth;
    Object.assign(rawTags, png.rawTags);
  } else if (isJpeg) {
    category = "image";
    formatLabel = "JPEG Image";
    const jpg = parseJpeg(bytes);
    width = jpg.width;
    height = jpg.height;
    Object.assign(exifTags, jpg.exif);
  } else if (isGif) {
    category = "image";
    const gif = parseGif(bytes);
    formatLabel = gif.frameCount > 1 ? `Animated GIF (${gif.version})` : `GIF (${gif.version})`;
    width = gif.width;
    height = gif.height;
    frameCount = gif.frameCount;
  } else if (isWebp) {
    category = "image";
    formatLabel = "WebP Image";
  } else if (mimeType.startsWith("audio/")) {
    category = "audio";
  } else if (mimeType.startsWith("video/")) {
    category = "video";
  } else if (mimeType.startsWith("image/")) {
    category = "image";
  }

  const entries: MetadataEntry[] = [];
  entries.push({ key: "format", label: "Format", value: formatLabel, group: "technical" });
  entries.push({
    key: "size",
    label: "File Size",
    value: `${formatBytesReadable(bytes.length)} (${bytes.length.toLocaleString()} bytes)`,
    group: "technical",
  });
  if (mimeType) entries.push({ key: "mime", label: "MIME Type", value: mimeType, group: "technical" });
  if (codec) entries.push({ key: "codec", label: "Codec", value: codec, group: "technical" });
  if (durationSec && durationSec > 0) {
    entries.push({ key: "duration", label: "Duration", value: formatDurationReadable(durationSec), group: "technical" });
  }
  if (bitrateKbps && bitrateKbps > 0) {
    entries.push({ key: "bitrate", label: "Bitrate", value: `${bitrateKbps} kbps`, group: "technical" });
  }
  if (sampleRateHz && sampleRateHz > 0) {
    entries.push({ key: "sampleRate", label: "Sample Rate", value: `${(sampleRateHz / 1000).toFixed(1)} kHz`, group: "technical" });
  }
  if (channels && channels > 0) {
    entries.push({
      key: "channels",
      label: "Channels",
      value: channels === 1 ? "Mono (1 ch)" : channels === 2 ? "Stereo (2 ch)" : `${channels} channels`,
      group: "technical",
    });
  }
  if (bitDepth && bitDepth > 0) {
    entries.push({ key: "bitDepth", label: "Bit Depth", value: `${bitDepth}-bit`, group: "technical" });
  }
  if (width && height) {
    entries.push({ key: "dimensions", label: "Resolution", value: `${width} × ${height} px`, group: "technical" });
  }
  if (frameCount && frameCount > 1) {
    entries.push({ key: "frames", label: "Frames", value: `${frameCount} frames`, group: "technical" });
  }
  if (tagFormat) {
    entries.push({ key: "tagFormat", label: "Tag Standard", value: tagFormat, group: "technical" });
  }
  if (meta.lastModified && Number.isFinite(meta.lastModified)) {
    entries.push({
      key: "modified",
      label: "Last Modified",
      value: new Date(meta.lastModified).toLocaleString(),
      group: "technical",
    });
  }

  for (const [k, v] of Object.entries(rawTags)) {
    if (v) entries.push({ key: `tag-${k}`, label: k, value: v, group: "tags" });
  }
  for (const [k, v] of Object.entries(exifTags)) {
    if (v) entries.push({ key: `exif-${k}`, label: k, value: v, group: "exif" });
  }

  return {
    fileName: meta.name,
    extension,
    mimeType,
    sizeBytes: bytes.length,
    lastModified: meta.lastModified ?? null,
    category,
    formatLabel,
    taggableFormat,
    durationSec,
    bitrateKbps,
    sampleRateHz,
    channels,
    bitDepth,
    width,
    height,
    codec,
    frameCount,
    tagFormat,
    tags,
    coverArt,
    entries,
    rawTags: { ...rawTags, ...exifTags },
  };
}

function guessMimeFromExtension(ext: string): string {
  const map: Record<string, string> = {
    mp3: "audio/mpeg",
    wav: "audio/wav",
    flac: "audio/flac",
    m4a: "audio/mp4",
    ogg: "audio/ogg",
    opus: "audio/opus",
    aac: "audio/aac",
    mp4: "video/mp4",
    mov: "video/quicktime",
    webm: "video/webm",
    mkv: "video/x-matroska",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
  };
  return map[ext] ?? "application/octet-stream";
}

// ── Lossless Audio Tag Writers (MP3 ID3v2.3, WAV RIFF+ID3, FLAC, M4A) ─────

function buildId3v23TextFrame(frameId: string, text: string): Uint8Array | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const encoded = encodeUtf16LeWithBom(trimmed);
  const payload = new Uint8Array(1 + encoded.length);
  payload[0] = 0x01; // UTF-16 with BOM (universal ID3v2.3 Unicode support)
  payload.set(encoded, 1);
  return concatBytes([
    encodeAscii(frameId),
    writeUint32BE(payload.length),
    new Uint8Array([0, 0]),
    payload,
  ]);
}

function buildId3v23CommentFrame(comment: string): Uint8Array | null {
  const trimmed = comment.trim();
  if (!trimmed) return null;
  const textBytes = encodeUtf16LeWithBom(trimmed);
  // encoding(1) + lang('eng') + empty UTF-16 description (FF FE 00 00) + text
  const payload = concatBytes([
    new Uint8Array([0x01]),
    encodeAscii("eng"),
    new Uint8Array([0xff, 0xfe, 0x00, 0x00]),
    textBytes,
  ]);
  return concatBytes([
    encodeAscii("COMM"),
    writeUint32BE(payload.length),
    new Uint8Array([0, 0]),
    payload,
  ]);
}

function buildId3v23ApicFrame(cover: CoverArtData): Uint8Array {
  const mimeBytes = encodeAscii(cover.mimeType || "image/jpeg");
  const payload = concatBytes([
    new Uint8Array([0x00]), // ISO-8859-1 description
    mimeBytes,
    new Uint8Array([0x00]), // null terminator for MIME
    new Uint8Array([0x03]), // picture type: Front Cover
    new Uint8Array([0x00]), // empty description null terminator
    cover.data,
  ]);
  return concatBytes([
    encodeAscii("APIC"),
    writeUint32BE(payload.length),
    new Uint8Array([0, 0]),
    payload,
  ]);
}

export function buildId3v23Tag(tags: AudioTagFields, coverArt: CoverArtData | null): Uint8Array {
  const frames: Uint8Array[] = [];
  const pushFrame = (frame: Uint8Array | null) => {
    if (frame) frames.push(frame);
  };

  pushFrame(buildId3v23TextFrame("TIT2", tags.title));
  pushFrame(buildId3v23TextFrame("TPE1", tags.artist));
  pushFrame(buildId3v23TextFrame("TALB", tags.album));
  pushFrame(buildId3v23TextFrame("TPE2", tags.albumArtist));
  pushFrame(buildId3v23TextFrame("TYER", tags.year));
  pushFrame(buildId3v23TextFrame("TRCK", tags.track));
  pushFrame(buildId3v23TextFrame("TCON", tags.genre));
  pushFrame(buildId3v23TextFrame("TCOM", tags.composer));
  pushFrame(buildId3v23TextFrame("TBPM", tags.bpm));
  pushFrame(buildId3v23CommentFrame(tags.comment));
  if (coverArt && coverArt.data.length > 0) {
    frames.push(buildId3v23ApicFrame(coverArt));
  }

  if (frames.length === 0) return new Uint8Array(0);

  const body = concatBytes(frames);
  const header = concatBytes([
    encodeAscii("ID3"),
    new Uint8Array([3, 0, 0]), // ID3v2.3.0, flags=0
    writeSynchsafe32(body.length),
  ]);
  return concatBytes([header, body]);
}

function writeMp3Tags(
  originalBytes: Uint8Array,
  tags: AudioTagFields,
  coverArt: CoverArtData | null,
): Uint8Array {
  let audioStart = 0;
  if (originalBytes.length >= 10 && readAscii(originalBytes, 0, 3) === "ID3") {
    audioStart = Math.min(originalBytes.length, 10 + readSynchsafe32(originalBytes, 6));
  }
  let audioEnd = originalBytes.length;
  // Remove trailing ID3v1 tag so stale v1 tags never clash with new v2.3 tags
  if (audioEnd - audioStart >= 128 && readAscii(originalBytes, audioEnd - 128, 3) === "TAG") {
    audioEnd -= 128;
  }

  const audioBody = originalBytes.subarray(audioStart, audioEnd);
  const id3Header = buildId3v23Tag(tags, coverArt);
  return concatBytes([id3Header, audioBody]);
}

function writeWavTags(
  originalBytes: Uint8Array,
  tags: AudioTagFields,
  coverArt: CoverArtData | null,
): Uint8Array {
  if (
    originalBytes.length < 12 ||
    readAscii(originalBytes, 0, 4) !== "RIFF" ||
    readAscii(originalBytes, 8, 4) !== "WAVE"
  ) {
    throw new Error("Invalid WAV container.");
  }

  const keptChunks: Uint8Array[] = [];
  let offset = 12;
  while (offset + 8 <= originalBytes.length) {
    const id = readAscii(originalBytes, offset, 4);
    const size = readUint32LE(originalBytes, offset + 4);
    const chunkTotal = 8 + size + (size % 2);
    const chunkEnd = Math.min(originalBytes.length, offset + chunkTotal);

    const isInfoList =
      id === "LIST" &&
      size >= 4 &&
      offset + 12 <= originalBytes.length &&
      readAscii(originalBytes, offset + 8, 4) === "INFO";
    const isId3Chunk = id.toLowerCase() === "id3 ";

    if (!isInfoList && !isId3Chunk) {
      keptChunks.push(originalBytes.subarray(offset, chunkEnd));
      if (size % 2 === 1 && chunkEnd - offset === 8 + size) {
        keptChunks.push(new Uint8Array([0]));
      }
    }
    offset += chunkTotal;
    if (size === 0 && chunkTotal <= 8) break;
  }

  // Build LIST/INFO subchunks
  const infoPairs: Array<[string, string]> = [
    ["INAM", tags.title],
    ["IART", tags.artist],
    ["IPRD", tags.album],
    ["ICRD", tags.year],
    ["IGNR", tags.genre],
    ["ICMT", tags.comment],
    ["ITRK", tags.track],
  ];
  const infoSubChunks: Uint8Array[] = [];
  for (const [key, value] of infoPairs) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    const raw = concatBytes([utf8Encoder.encode(trimmed), new Uint8Array([0])]);
    infoSubChunks.push(encodeAscii(key), writeUint32LE(raw.length), raw);
    if (raw.length % 2 === 1) infoSubChunks.push(new Uint8Array([0]));
  }
  if (infoSubChunks.length > 0) {
    const listBody = concatBytes([encodeAscii("INFO"), ...infoSubChunks]);
    keptChunks.push(encodeAscii("LIST"), writeUint32LE(listBody.length), listBody);
    if (listBody.length % 2 === 1) keptChunks.push(new Uint8Array([0]));
  }

  // Also embed ID3v2.3 chunk (carries cover art + Album Artist / Composer / BPM cleanly)
  const id3 = buildId3v23Tag(tags, coverArt);
  if (id3.length > 0) {
    keptChunks.push(encodeAscii("id3 "), writeUint32LE(id3.length), id3);
    if (id3.length % 2 === 1) keptChunks.push(new Uint8Array([0]));
  }

  const riffBody = concatBytes([encodeAscii("WAVE"), ...keptChunks]);
  return concatBytes([encodeAscii("RIFF"), writeUint32LE(riffBody.length), riffBody]);
}

function buildVorbisCommentPayload(tags: AudioTagFields): Uint8Array {
  const vendor = utf8Encoder.encode("HutaoTik TaoMetadata");
  const fields: Array<[string, string]> = [
    ["TITLE", tags.title],
    ["ARTIST", tags.artist],
    ["ALBUM", tags.album],
    ["ALBUMARTIST", tags.albumArtist],
    ["DATE", tags.year],
    ["TRACKNUMBER", tags.track],
    ["GENRE", tags.genre],
    ["COMPOSER", tags.composer],
    ["BPM", tags.bpm],
    ["COMMENT", tags.comment],
  ].filter(([, v]) => v.trim().length > 0) as Array<[string, string]>;

  const chunks: Uint8Array[] = [
    writeUint32LE(vendor.length),
    vendor,
    writeUint32LE(fields.length),
  ];
  for (const [k, v] of fields) {
    const entry = utf8Encoder.encode(`${k}=${v.trim()}`);
    chunks.push(writeUint32LE(entry.length), entry);
  }
  return concatBytes(chunks);
}

function buildFlacPicturePayload(cover: CoverArtData): Uint8Array {
  const mime = encodeAscii(cover.mimeType || "image/jpeg");
  return concatBytes([
    writeUint32BE(3), // Cover (front)
    writeUint32BE(mime.length),
    mime,
    writeUint32BE(0), // description len
    writeUint32BE(0), // width
    writeUint32BE(0), // height
    writeUint32BE(0), // color depth
    writeUint32BE(0), // indexed colors
    writeUint32BE(cover.data.length),
    cover.data,
  ]);
}

function writeFlacTags(
  originalBytes: Uint8Array,
  tags: AudioTagFields,
  coverArt: CoverArtData | null,
): Uint8Array {
  if (originalBytes.length < 4 || readAscii(originalBytes, 0, 4) !== "fLaC") {
    throw new Error("Invalid FLAC container.");
  }

  const keptBlocks: Array<{ type: number; data: Uint8Array }> = [];
  let pos = 4;
  while (pos + 4 <= originalBytes.length) {
    const header = originalBytes[pos];
    const isLast = (header & 0x80) !== 0;
    const type = header & 0x7f;
    const len = readUint24BE(originalBytes, pos + 1);
    const dataStart = pos + 4;
    const dataEnd = Math.min(originalBytes.length, dataStart + len);
    // Replace Vorbis Comment (4) and Picture (6) blocks
    if (type !== 4 && type !== 6) {
      keptBlocks.push({ type, data: originalBytes.subarray(dataStart, dataEnd) });
    }
    pos = dataEnd;
    if (isLast) break;
  }

  const audioFrames = originalBytes.subarray(pos);
  keptBlocks.push({ type: 4, data: buildVorbisCommentPayload(tags) });
  if (coverArt && coverArt.data.length > 0) {
    keptBlocks.push({ type: 6, data: buildFlacPicturePayload(coverArt) });
  }

  const out: Uint8Array[] = [encodeAscii("fLaC")];
  keptBlocks.forEach((block, index) => {
    const isLast = index === keptBlocks.length - 1;
    const headerByte = (isLast ? 0x80 : 0) | (block.type & 0x7f);
    const len = block.data.length;
    out.push(
      new Uint8Array([headerByte, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff]),
      block.data,
    );
  });
  out.push(audioFrames);
  return concatBytes(out);
}

// ── MP4 / M4A Atom Builder (updates stco/co64 offsets losslessly) ─────────

function makeMp4Box(type: string, body: Uint8Array): Uint8Array {
  return concatBytes([writeUint32BE(8 + body.length), encodeAscii(type), body]);
}

function makeMp4DataItem(atomType: string, dataType: number, payload: Uint8Array): Uint8Array {
  const dataBox = makeMp4Box(
    "data",
    concatBytes([writeUint32BE(dataType), new Uint8Array([0, 0, 0, 0]), payload]),
  );
  return makeMp4Box(atomType, dataBox);
}

function buildMp4UdtaBox(tags: AudioTagFields, coverArt: CoverArtData | null): Uint8Array {
  const items: Uint8Array[] = [];
  const addText = (atom: string, value: string) => {
    const t = value.trim();
    if (t) items.push(makeMp4DataItem(atom, 1, utf8Encoder.encode(t)));
  };

  addText("\u00a9nam", tags.title);
  addText("\u00a9ART", tags.artist);
  addText("\u00a9alb", tags.album);
  addText("aART", tags.albumArtist);
  addText("\u00a9day", tags.year);
  addText("\u00a9gen", tags.genre);
  addText("\u00a9wrt", tags.composer);
  addText("\u00a9cmt", tags.comment);

  const trackMatch = /^(\d+)(?:\/(\d+))?$/.exec(tags.track.trim());
  if (trackMatch) {
    const num = Number(trackMatch[1]) & 0xffff;
    const total = trackMatch[2] ? Number(trackMatch[2]) & 0xffff : 0;
    const buf = new Uint8Array(8);
    buf[2] = (num >>> 8) & 0xff;
    buf[3] = num & 0xff;
    buf[4] = (total >>> 8) & 0xff;
    buf[5] = total & 0xff;
    items.push(makeMp4DataItem("trkn", 0, buf));
  }

  const bpmNum = Number(tags.bpm.trim());
  if (Number.isFinite(bpmNum) && bpmNum > 0 && bpmNum < 65535) {
    items.push(makeMp4DataItem("tmpo", 21, new Uint8Array([(bpmNum >>> 8) & 0xff, bpmNum & 0xff])));
  }

  if (coverArt && coverArt.data.length > 0) {
    const typeFlag = coverArt.mimeType === "image/png" ? 14 : 13;
    items.push(makeMp4DataItem("covr", typeFlag, coverArt.data));
  }

  const hdlr = makeMp4Box(
    "hdlr",
    concatBytes([
      new Uint8Array(8),
      encodeAscii("mdir"),
      encodeAscii("appl"),
      new Uint8Array(9),
    ]),
  );
  const ilst = makeMp4Box("ilst", concatBytes(items));
  const meta = makeMp4Box("meta", concatBytes([new Uint8Array(4), hdlr, ilst]));
  return makeMp4Box("udta", meta);
}

function shiftChunkOffsetsInMoov(moovBytes: Uint8Array, delta: number): Uint8Array {
  if (delta === 0) return moovBytes;
  const copy = moovBytes.slice();
  const walk = (start: number, end: number) => {
    const boxes = readMp4Boxes(copy, start, end);
    for (const box of boxes) {
      if (box.type === "stco" && box.end - box.dataStart >= 8) {
        const count = readUint32BE(copy, box.dataStart + 4);
        for (let i = 0; i < count; i += 1) {
          const offPos = box.dataStart + 8 + i * 4;
          if (offPos + 4 > box.end) break;
          const updated = Math.max(0, readUint32BE(copy, offPos) + delta);
          copy.set(writeUint32BE(updated), offPos);
        }
      } else if (box.type === "co64" && box.end - box.dataStart >= 8) {
        const count = readUint32BE(copy, box.dataStart + 4);
        for (let i = 0; i < count; i += 1) {
          const offPos = box.dataStart + 8 + i * 8;
          if (offPos + 8 > box.end) break;
          const high = readUint32BE(copy, offPos);
          const low = readUint32BE(copy, offPos + 4);
          const updated = Math.max(0, high * 0x100000000 + low + delta);
          copy.set(writeUint32BE(Math.floor(updated / 0x100000000)), offPos);
          copy.set(writeUint32BE(updated >>> 0), offPos + 4);
        }
      } else if (["moov", "trak", "mdia", "minf", "stbl"].includes(box.type)) {
        walk(box.dataStart, box.end);
      }
    }
  };
  walk(0, copy.length);
  return copy;
}

function writeM4aTags(
  originalBytes: Uint8Array,
  tags: AudioTagFields,
  coverArt: CoverArtData | null,
): Uint8Array {
  const topBoxes = readMp4Boxes(originalBytes, 0, originalBytes.length);
  const moovIdx = topBoxes.findIndex((b) => b.type === "moov");
  if (moovIdx === -1) throw new Error("Invalid M4A/MP4 container (missing moov atom).");
  const mdatIdx = topBoxes.findIndex((b) => b.type === "mdat");

  const moovBox = topBoxes[moovIdx];
  const moovChildren = readMp4Boxes(originalBytes, moovBox.dataStart, moovBox.end);
  const keptMoovChildren = moovChildren
    .filter((child) => child.type !== "udta")
    .map((child) => originalBytes.subarray(child.start, child.end));

  const newUdta = buildMp4UdtaBox(tags, coverArt);
  let newMoov = makeMp4Box("moov", concatBytes([...keptMoovChildren, newUdta]));

  // If moov precedes mdat, shift chunk offsets by the moov size delta
  if (mdatIdx !== -1 && moovIdx < mdatIdx) {
    const oldMoovSize = moovBox.end - moovBox.start;
    const delta = newMoov.length - oldMoovSize;
    newMoov = shiftChunkOffsetsInMoov(newMoov, delta);
  }

  const out: Uint8Array[] = [];
  topBoxes.forEach((box, idx) => {
    if (idx === moovIdx) {
      out.push(newMoov);
    } else {
      out.push(originalBytes.subarray(box.start, box.end));
    }
  });
  return concatBytes(out);
}

export function writeAudioTagsToBytes(
  originalBytes: Uint8Array,
  format: TaggableAudioFormat,
  tags: AudioTagFields,
  coverArt: CoverArtData | null,
): Uint8Array {
  switch (format) {
    case "mp3":
      return writeMp3Tags(originalBytes, tags, coverArt);
    case "wav":
      return writeWavTags(originalBytes, tags, coverArt);
    case "flac":
      return writeFlacTags(originalBytes, tags, coverArt);
    case "m4a":
      return writeM4aTags(originalBytes, tags, coverArt);
  }
}

export function buildTaggedFilename(originalName: string, tags: AudioTagFields): string {
  const ext = getFileExtension(originalName) || "mp3";
  const base = originalName.replace(/\.[^.]+$/, "");
  const cleanPart = (s: string) =>
    s
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "")
      .replace(/\s+/g, " ")
      .slice(0, 64);

  const title = cleanPart(tags.title);
  const artist = cleanPart(tags.artist);
  if (artist && title) {
    return `${artist} - ${title}.${ext}`;
  }
  if (title) {
    return `${title}.${ext}`;
  }
  return `${base}_tagged.${ext}`;
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string | null> {
  if (typeof crypto === "undefined" || !crypto.subtle) return null;
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

export async function probeBrowserMediaMetadata(
  file: File,
  parsed: ParsedMediaMetadata,
): Promise<ParsedMediaMetadata> {
  if (typeof window === "undefined" || typeof URL === "undefined") return parsed;
  const needsDuration =
    (parsed.category === "audio" || parsed.category === "video") && !parsed.durationSec;
  const needsDimensions =
    (parsed.category === "video" || parsed.category === "image") && (!parsed.width || !parsed.height);

  if (!needsDuration && !needsDimensions) return parsed;

  const objectUrl = URL.createObjectURL(file);
  try {
    let width = parsed.width;
    let height = parsed.height;
    let durationSec = parsed.durationSec;

    if (parsed.category === "image" && needsDimensions) {
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          width = img.naturalWidth || width;
          height = img.naturalHeight || height;
          resolve();
        };
        img.onerror = () => resolve();
        img.src = objectUrl;
      });
    } else if (parsed.category === "video" || parsed.category === "audio") {
      await new Promise<void>((resolve) => {
        const el = document.createElement(parsed.category === "video" ? "video" : "audio");
        el.preload = "metadata";
        const done = () => {
          el.onloadedmetadata = null;
          el.onerror = null;
          resolve();
        };
        el.onloadedmetadata = () => {
          if (Number.isFinite(el.duration) && el.duration > 0) {
            durationSec = el.duration;
          }
          if (el instanceof HTMLVideoElement && el.videoWidth > 0 && el.videoHeight > 0) {
            width = el.videoWidth;
            height = el.videoHeight;
          }
          done();
        };
        el.onerror = done;
        el.src = objectUrl;
      });
    }

    const nextEntries = [...parsed.entries];
    const hasKey = (k: string) => nextEntries.some((e) => e.key === k);
    if (durationSec && !hasKey("duration")) {
      nextEntries.push({
        key: "duration",
        label: "Duration",
        value: formatDurationReadable(durationSec),
        group: "technical",
      });
    }
    const bitrateKbps =
      parsed.bitrateKbps ??
      (durationSec && durationSec > 0
        ? Math.round((parsed.sizeBytes * 8) / (durationSec * 1000))
        : undefined);
    if (bitrateKbps && !hasKey("bitrate")) {
      nextEntries.push({
        key: "bitrate",
        label: "Est. Bitrate",
        value: `${bitrateKbps} kbps`,
        group: "technical",
      });
    }
    if (width && height && !hasKey("dimensions")) {
      nextEntries.push({
        key: "dimensions",
        label: "Resolution",
        value: `${width} × ${height} px`,
        group: "technical",
      });
    }

    return {
      ...parsed,
      durationSec,
      bitrateKbps,
      width,
      height,
      entries: nextEntries,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
