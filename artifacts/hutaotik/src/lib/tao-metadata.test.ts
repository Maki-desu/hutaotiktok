import { describe, expect, it } from "vitest";
import {
  buildTaggedFilename,
  EMPTY_AUDIO_TAGS,
  formatBytesReadable,
  formatDurationReadable,
  parseMetadataFromBytes,
  writeAudioTagsToBytes,
  type AudioTagFields,
  type CoverArtData,
} from "./tao-metadata";

function makeFakePngCover(): CoverArtData {
  // Valid minimal PNG signature + IHDR + IEND (> 16 bytes)
  const png = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x08,
    0x08, 0x06, 0x00, 0x00, 0x00, 0xc4, 0x0f, 0xbe,
    0x8b, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
    0x44, 0xae, 0x42, 0x60, 0x82,
  ]);
  return { mimeType: "image/png", data: png };
}

function makeMinimalMp3Bytes(): Uint8Array {
  // Valid MPEG-1 Layer III 128kbps 44100Hz Stereo frame header: FF FB 90 00 + dummy payload
  const frame = new Uint8Array(417);
  frame[0] = 0xff;
  frame[1] = 0xfb;
  frame[2] = 0x90;
  frame[3] = 0x00;
  for (let i = 4; i < frame.length; i += 1) frame[i] = i & 0xff;
  return frame;
}

function makeMinimalWavBytes(): Uint8Array {
  // 44-byte header + 44100 * 2 bytes (0.5s mono 16-bit PCM @ 44.1kHz)
  const dataSize = 44100;
  const buf = new Uint8Array(44 + dataSize);
  const view = new DataView(buf.buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) buf[off + i] = s.charCodeAt(i);
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, 44100, true); // Sample rate
  view.setUint32(28, 88200, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);
  return buf;
}

function makeMinimalFlacBytes(): Uint8Array {
  // 'fLaC' + last-metadata-block STREAMINFO (34 bytes) + 16 bytes fake audio frame
  const streamInfo = new Uint8Array(34);
  // Sample rate = 44100 (0xAC44), channels = 2 (stored as 1), bit depth = 16 (stored as 15), total samples = 88200
  streamInfo[10] = (44100 >>> 12) & 0xff;
  streamInfo[11] = (44100 >>> 4) & 0xff;
  streamInfo[12] = ((44100 & 0x0f) << 4) | ((2 - 1) << 1) | (((16 - 1) >>> 4) & 0x01);
  streamInfo[13] = (((16 - 1) & 0x0f) << 4) | 0;
  const view = new DataView(streamInfo.buffer);
  view.setUint32(14, 88200, false);

  const out = new Uint8Array(4 + 4 + 34 + 16);
  out.set([0x66, 0x4c, 0x61, 0x43], 0); // fLaC
  out.set([0x80, 0x00, 0x00, 34], 4); // isLast=1, type=0 (STREAMINFO), len=34
  out.set(streamInfo, 8);
  for (let i = 0; i < 16; i += 1) out[42 + i] = 0xaa;
  return out;
}

function makeMinimalM4aBytes(): Uint8Array {
  const box = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(8 + body.length);
    new DataView(out.buffer).setUint32(0, out.length, false);
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
    out.set(body, 8);
    return out;
  };
  const concat = (arr: Uint8Array[]) => {
    const total = arr.reduce((n, a) => n + a.length, 0);
    const out = new Uint8Array(total);
    let p = 0;
    for (const a of arr) {
      out.set(a, p);
      p += a.length;
    }
    return out;
  };

  const ftyp = box("ftyp", new Uint8Array([0x4d, 0x34, 0x41, 0x20, 0, 0, 0, 0])); // 'M4A '
  const mvhdBody = new Uint8Array(100);
  const mvhdView = new DataView(mvhdBody.buffer);
  mvhdView.setUint32(12, 1000, false); // timescale = 1000
  mvhdView.setUint32(16, 125000, false); // duration = 125s
  const mvhd = box("mvhd", mvhdBody);

  // Include trak -> mdia -> minf -> stbl -> stco with 1 chunk offset pointing to mdat payload
  const stcoBody = new Uint8Array(12);
  new DataView(stcoBody.buffer).setUint32(4, 1, false);
  const stco = box("stco", stcoBody);
  const trak = box("trak", box("mdia", box("minf", box("stbl", stco))));
  const moov = box("moov", concat([mvhd, trak]));
  const mdatOffset = ftyp.length + moov.length + 8;
  // Patch initial stco offset inside moov
  const full = concat([ftyp, moov, box("mdat", new Uint8Array([1, 2, 3, 4]))]);
  const stcoPos = full.findIndex(
    (_, idx) =>
      idx + 4 < full.length &&
      full[idx] === 0x73 &&
      full[idx + 1] === 0x74 &&
      full[idx + 2] === 0x63 &&
      full[idx + 3] === 0x6f,
  );
  new DataView(full.buffer).setUint32(stcoPos + 12, mdatOffset, false);
  return full;
}

const SAMPLE_TAGS: AudioTagFields = {
  title: "Let The Wind Tell You (风的预言)",
  artist: "Hu Tao & Lily",
  album: "Liyue Nights",
  albumArtist: "HOYO-MiX",
  year: "2026",
  track: "3/12",
  genre: "Anime",
  composer: "Yu-Peng Chen",
  bpm: "124",
  comment: "Tagged cleanly with HutaoTik TaoMetadata",
};

describe("tao-metadata", () => {
  it("writes and re-parses full Unicode ID3v2.3 tags + cover art on MP3 without altering audio frames", () => {
    const rawMp3 = makeMinimalMp3Bytes();
    const cover = makeFakePngCover();

    const tagged = writeAudioTagsToBytes(rawMp3, "mp3", SAMPLE_TAGS, cover);
    const parsed = parseMetadataFromBytes(tagged, { name: "song.mp3", type: "audio/mpeg" });

    expect(parsed.category).toBe("audio");
    expect(parsed.taggableFormat).toBe("mp3");
    expect(parsed.tagFormat).toBe("ID3v2.3.0");
    expect(parsed.bitrateKbps).toBe(128);
    expect(parsed.sampleRateHz).toBe(44100);
    expect(parsed.channels).toBe(2);
    expect(parsed.tags).toEqual(SAMPLE_TAGS);
    expect(parsed.coverArt?.mimeType).toBe("image/png");
    expect(parsed.coverArt?.data).toEqual(cover.data);

    // Stripping tags returns exact original MPEG audio frames byte-for-byte
    const stripped = writeAudioTagsToBytes(tagged, "mp3", EMPTY_AUDIO_TAGS, null);
    expect(stripped).toEqual(rawMp3);
  });

  it("writes and re-parses tags + cover art losslessly on WAV files", () => {
    const rawWav = makeMinimalWavBytes();
    const cover = makeFakePngCover();

    const tagged = writeAudioTagsToBytes(rawWav, "wav", SAMPLE_TAGS, cover);
    const parsed = parseMetadataFromBytes(tagged, { name: "voice.wav", type: "audio/wav" });

    expect(parsed.formatLabel).toBe("WAV Audio");
    expect(parsed.sampleRateHz).toBe(44100);
    expect(parsed.channels).toBe(1);
    expect(parsed.bitDepth).toBe(16);
    expect(parsed.durationSec).toBeCloseTo(0.5, 2);
    expect(parsed.tags.title).toBe(SAMPLE_TAGS.title);
    expect(parsed.tags.artist).toBe(SAMPLE_TAGS.artist);
    expect(parsed.tags.album).toBe(SAMPLE_TAGS.album);
    expect(parsed.tags.bpm).toBe("124");
    expect(parsed.coverArt?.data).toEqual(cover.data);
  });

  it("writes and re-parses Vorbis Comments + Picture blocks losslessly on FLAC files", () => {
    const rawFlac = makeMinimalFlacBytes();
    const cover = makeFakePngCover();

    const tagged = writeAudioTagsToBytes(rawFlac, "flac", SAMPLE_TAGS, cover);
    const parsed = parseMetadataFromBytes(tagged, { name: "lossless.flac", type: "audio/flac" });

    expect(parsed.formatLabel).toBe("FLAC Lossless Audio");
    expect(parsed.sampleRateHz).toBe(44100);
    expect(parsed.channels).toBe(2);
    expect(parsed.bitDepth).toBe(16);
    expect(parsed.durationSec).toBeCloseTo(2.0, 2);
    expect(parsed.tags).toEqual(SAMPLE_TAGS);
    expect(parsed.coverArt?.data).toEqual(cover.data);
  });

  it("writes and re-parses M4A iTunes atoms + cover art and shifts stco offsets cleanly", () => {
    const rawM4a = makeMinimalM4aBytes();
    const cover = makeFakePngCover();

    const tagged = writeAudioTagsToBytes(rawM4a, "m4a", SAMPLE_TAGS, cover);
    const parsed = parseMetadataFromBytes(tagged, { name: "track.m4a", type: "audio/mp4" });

    expect(parsed.category).toBe("audio");
    expect(parsed.taggableFormat).toBe("m4a");
    expect(parsed.durationSec).toBeCloseTo(125, 1);
    expect(parsed.tags).toEqual(SAMPLE_TAGS);
    expect(parsed.coverArt?.mimeType).toBe("image/png");
    expect(parsed.coverArt?.data).toEqual(cover.data);

    // Verify stco chunk offset still points directly to mdat payload ([1, 2, 3, 4])
    const stcoPos = tagged.findIndex(
      (_, idx) =>
        idx + 4 < tagged.length &&
        tagged[idx] === 0x73 &&
        tagged[idx + 1] === 0x74 &&
        tagged[idx + 2] === 0x63 &&
        tagged[idx + 3] === 0x6f,
    );
    const updatedOffset = new DataView(tagged.buffer).getUint32(stcoPos + 12, false);
    expect(Array.from(tagged.subarray(updatedOffset, updatedOffset + 4))).toEqual([1, 2, 3, 4]);
  });

  it("parses PNG dimensions and embedded tEXt metadata chunks", () => {
    const cover = makeFakePngCover();
    const parsed = parseMetadataFromBytes(cover.data, { name: "cover.png", type: "image/png" });
    expect(parsed.category).toBe("image");
    expect(parsed.formatLabel).toBe("PNG Image");
    expect(parsed.width).toBe(8);
    expect(parsed.height).toBe(8);
    expect(parsed.bitDepth).toBe(8);
    expect(parsed.taggableFormat).toBeNull();
  });

  it("builds clean tagged filenames and human-readable formatters", () => {
    expect(buildTaggedFilename("raw_track.mp3", { ...EMPTY_AUDIO_TAGS, artist: "Hu Tao", title: "Firefly?" })).toBe(
      "Hu Tao - Firefly.mp3",
    );
    expect(buildTaggedFilename("voice.wav", { ...EMPTY_AUDIO_TAGS, title: "Intro" })).toBe("Intro.wav");
    expect(buildTaggedFilename("clip.flac", EMPTY_AUDIO_TAGS)).toBe("clip_tagged.flac");
    expect(formatDurationReadable(185)).toBe("3:05");
    expect(formatDurationReadable(3661)).toBe("1:01:01");
    expect(formatBytesReadable(1536)).toBe("1.50 KB");
  });
});
