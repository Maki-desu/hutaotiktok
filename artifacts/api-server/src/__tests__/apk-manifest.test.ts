import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import zlib from "node:zlib";
import { extractApkManifestMeta, parseAxmlManifestBuffer } from "../lib/apk-manifest";

function buildTestAxmlManifest(versionCode: number, versionName: string): Buffer {
  const strings = ["versionCode", "versionName", "manifest", versionName];
  const encodedStrings = strings.map((str) => {
    const utf8 = Buffer.from(str, "utf8");
    return Buffer.concat([Buffer.from([str.length, utf8.length]), utf8, Buffer.from([0])]);
  });

  const offsetsBuf = Buffer.alloc(strings.length * 4);
  let rel = 0;
  for (let i = 0; i < encodedStrings.length; i++) {
    offsetsBuf.writeUInt32LE(rel, i * 4);
    rel += encodedStrings[i].length;
  }
  const stringsData = Buffer.concat(encodedStrings);
  const padLen = (4 - (stringsData.length % 4)) % 4;
  const stringsPadded = Buffer.concat([stringsData, Buffer.alloc(padLen)]);

  const spHeaderSize = 28;
  const stringsStart = spHeaderSize + offsetsBuf.length;
  const spChunkSize = stringsStart + stringsPadded.length;
  const spHeader = Buffer.alloc(spHeaderSize);
  spHeader.writeUInt16LE(0x0001, 0);
  spHeader.writeUInt16LE(spHeaderSize, 2);
  spHeader.writeUInt32LE(spChunkSize, 4);
  spHeader.writeUInt32LE(strings.length, 8);
  spHeader.writeUInt32LE(0, 12);
  spHeader.writeUInt32LE(1 << 8, 16);
  spHeader.writeUInt32LE(stringsStart, 20);
  spHeader.writeUInt32LE(0, 24);
  const stringPoolChunk = Buffer.concat([spHeader, offsetsBuf, stringsPadded]);

  const rmChunk = Buffer.alloc(16);
  rmChunk.writeUInt16LE(0x0180, 0);
  rmChunk.writeUInt16LE(8, 2);
  rmChunk.writeUInt32LE(16, 4);
  rmChunk.writeUInt32LE(0x0101021b, 8);
  rmChunk.writeUInt32LE(0x0101021c, 12);

  const elHeaderSize = 16;
  const elBodyFixed = 20;
  const attrsBuf = Buffer.alloc(40);
  attrsBuf.writeInt32LE(-1, 0);
  attrsBuf.writeInt32LE(0, 4);
  attrsBuf.writeInt32LE(-1, 8);
  attrsBuf.writeUInt16LE(8, 12);
  attrsBuf.writeUInt8(0, 14);
  attrsBuf.writeUInt8(0x10, 15);
  attrsBuf.writeInt32LE(versionCode, 16);

  attrsBuf.writeInt32LE(-1, 20);
  attrsBuf.writeInt32LE(1, 24);
  attrsBuf.writeInt32LE(3, 28);
  attrsBuf.writeUInt16LE(8, 32);
  attrsBuf.writeUInt8(0, 34);
  attrsBuf.writeUInt8(0x03, 35);
  attrsBuf.writeInt32LE(3, 36);

  const elChunkSize = elHeaderSize + elBodyFixed + attrsBuf.length;
  const elChunk = Buffer.alloc(elHeaderSize + elBodyFixed);
  elChunk.writeUInt16LE(0x0102, 0);
  elChunk.writeUInt16LE(elHeaderSize, 2);
  elChunk.writeUInt32LE(elChunkSize, 4);
  elChunk.writeUInt32LE(1, 8);
  elChunk.writeInt32LE(-1, 12);
  elChunk.writeInt32LE(-1, 16);
  elChunk.writeInt32LE(2, 20);
  elChunk.writeUInt16LE(20, 24);
  elChunk.writeUInt16LE(20, 26);
  elChunk.writeUInt16LE(2, 28);

  const startElChunk = Buffer.concat([elChunk, attrsBuf]);
  const totalSize = 8 + stringPoolChunk.length + rmChunk.length + startElChunk.length;
  const fileHeader = Buffer.alloc(8);
  fileHeader.writeUInt16LE(0x0003, 0);
  fileHeader.writeUInt16LE(8, 2);
  fileHeader.writeUInt32LE(totalSize, 4);

  return Buffer.concat([fileHeader, stringPoolChunk, rmChunk, startElChunk]);
}

function buildMinimalZipWithManifest(axml: Buffer): Buffer {
  const nameBuf = Buffer.from("AndroidManifest.xml", "utf8");
  const compressed = zlib.deflateRawSync(axml);

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(0, 6);
  localHeader.writeUInt16LE(8, 8);
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(axml.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(localHeader, 30);

  const centralOffset = localHeader.length + compressed.length;
  const centralHeader = Buffer.alloc(46 + nameBuf.length);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(8, 10);
  centralHeader.writeUInt32LE(compressed.length, 20);
  centralHeader.writeUInt32LE(axml.length, 24);
  centralHeader.writeUInt16LE(nameBuf.length, 28);
  centralHeader.writeUInt32LE(0, 42);
  nameBuf.copy(centralHeader, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralHeader.length, 12);
  eocd.writeUInt32LE(centralOffset, 16);

  return Buffer.concat([localHeader, compressed, centralHeader, eocd]);
}

describe("apk-manifest automatic versionCode & versionName extraction", () => {
  it("parses versionCode and versionName from compiled AXML AndroidManifest.xml buffer", () => {
    const axml = buildTestAxmlManifest(77, "2.5.0");
    assert.deepEqual(parseAxmlManifestBuffer(axml), {
      versionCode: 77,
      versionName: "2.5.0",
    });
  });

  it("extracts versionCode and versionName from an APK zip on disk and returns nulls on non-manifest zips", async () => {
    const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "hutao-apk-meta-"));
    try {
      const validApkPath = path.join(tmpDir, "valid.apk");
      const fakeZipPath = path.join(tmpDir, "fake.apk");
      await fs.promises.writeFile(
        validApkPath,
        buildMinimalZipWithManifest(buildTestAxmlManifest(88, "1.3.0")),
      );
      await fs.promises.writeFile(fakeZipPath, Buffer.from("PK\x03\x04fake-test-apk"));

      assert.deepEqual(await extractApkManifestMeta(validApkPath), {
        versionCode: 88,
        versionName: "1.3.0",
      });
      assert.deepEqual(await extractApkManifestMeta(fakeZipPath), {
        versionCode: null,
        versionName: null,
      });
    } finally {
      await fs.promises.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("extracts real versionCode and versionName from workspace hutaotik.apk when present", async () => {
    const repoApk = path.resolve(process.cwd(), "../../hutaotik.apk");
    if (!fs.existsSync(repoApk)) return;
    const meta = await extractApkManifestMeta(repoApk);
    assert.ok(typeof meta.versionCode === "number" && meta.versionCode >= 50);
    assert.match(meta.versionName ?? "", /^\d+\.\d+\.\d+$/);
  });
});
