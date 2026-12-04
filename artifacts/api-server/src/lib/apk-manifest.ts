import fs from "fs";
import zlib from "zlib";

export interface ApkManifestMeta {
  versionCode: number | null;
  versionName: string | null;
}

const ZIP_EOCD_SIGNATURE = 0x06054b50;
const ZIP_CEN_SIGNATURE = 0x02014b50;
const ZIP_LOC_SIGNATURE = 0x04034b50;

const RES_XML_TYPE = 0x0003;
const RES_STRING_POOL_TYPE = 0x0001;
const RES_XML_RESOURCE_MAP_TYPE = 0x0180;
const RES_XML_START_ELEMENT_TYPE = 0x0102;

const UTF8_FLAG = 1 << 8;
const ATTR_VERSION_CODE_RES_ID = 0x0101021b;
const ATTR_VERSION_NAME_RES_ID = 0x0101021c;

const TYPE_STRING = 0x03;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;

const MAX_EOCD_SEARCH = 65_557;
const MAX_CENTRAL_DIR_BYTES = 8 * 1024 * 1024;
const MAX_MANIFEST_COMPRESSED_BYTES = 2 * 1024 * 1024;
const MAX_MANIFEST_UNCOMPRESSED_BYTES = 4 * 1024 * 1024;

function decodeStringPool(buf: Buffer, chunkOffset: number, headerSize: number, chunkSize: number): string[] {
  if (chunkSize < 28 || chunkOffset + chunkSize > buf.length) return [];
  const stringCount = buf.readUInt32LE(chunkOffset + 8);
  const flags = buf.readUInt32LE(chunkOffset + 16);
  const stringsStartRel = buf.readUInt32LE(chunkOffset + 20);
  const isUtf8 = (flags & UTF8_FLAG) !== 0;

  const offsetsBase = chunkOffset + headerSize;
  const stringsBase = chunkOffset + stringsStartRel;
  const chunkEnd = chunkOffset + chunkSize;

  if (stringCount > 200_000 || offsetsBase + stringCount * 4 > chunkEnd || stringsBase > chunkEnd) {
    return [];
  }

  const result: string[] = new Array(stringCount);
  for (let i = 0; i < stringCount; i++) {
    const strRel = buf.readUInt32LE(offsetsBase + i * 4);
    let p = stringsBase + strRel;
    if (p >= chunkEnd) {
      result[i] = "";
      continue;
    }

    if (isUtf8) {
      // Skip UTF-16 char length varint (1 or 2 bytes)
      const firstCharLen = buf.readUInt8(p);
      p += (firstCharLen & 0x80) !== 0 ? 2 : 1;
      if (p >= chunkEnd) {
        result[i] = "";
        continue;
      }
      // Read UTF-8 byte length varint (1 or 2 bytes)
      const firstByteLen = buf.readUInt8(p);
      let byteLen: number;
      if ((firstByteLen & 0x80) !== 0) {
        if (p + 1 >= chunkEnd) {
          result[i] = "";
          continue;
        }
        byteLen = ((firstByteLen & 0x7f) << 8) | buf.readUInt8(p + 1);
        p += 2;
      } else {
        byteLen = firstByteLen;
        p += 1;
      }
      const end = Math.min(chunkEnd, p + byteLen);
      result[i] = buf.subarray(p, end).toString("utf8");
    } else {
      if (p + 2 > chunkEnd) {
        result[i] = "";
        continue;
      }
      let charLen = buf.readUInt16LE(p);
      p += 2;
      if ((charLen & 0x8000) !== 0) {
        if (p + 2 > chunkEnd) {
          result[i] = "";
          continue;
        }
        charLen = ((charLen & 0x7fff) << 16) | buf.readUInt16LE(p);
        p += 2;
      }
      const byteLen = charLen * 2;
      const end = Math.min(chunkEnd, p + byteLen);
      result[i] = buf.subarray(p, end).toString("utf16le");
    }
  }
  return result;
}

/**
 * Parses a compiled Android Binary XML (`AndroidManifest.xml`) buffer and extracts
 * `android:versionCode` and `android:versionName` from the root `<manifest>` element.
 */
export function parseAxmlManifestBuffer(buf: Buffer): ApkManifestMeta {
  if (buf.length < 8) return { versionCode: null, versionName: null };
  const fileType = buf.readUInt16LE(0);
  const fileHeaderSize = buf.readUInt16LE(2);
  if (fileType !== RES_XML_TYPE || fileHeaderSize < 8 || fileHeaderSize > buf.length) {
    return { versionCode: null, versionName: null };
  }

  let strings: string[] = [];
  let resourceIds: number[] = [];
  let pos = fileHeaderSize;

  while (pos + 8 <= buf.length) {
    const chunkType = buf.readUInt16LE(pos);
    const headerSize = buf.readUInt16LE(pos + 2);
    const chunkSize = buf.readUInt32LE(pos + 4);
    if (chunkSize < 8 || headerSize < 8 || chunkSize < headerSize || pos + chunkSize > buf.length) {
      break;
    }

    if (chunkType === RES_STRING_POOL_TYPE) {
      strings = decodeStringPool(buf, pos, headerSize, chunkSize);
    } else if (chunkType === RES_XML_RESOURCE_MAP_TYPE) {
      const count = Math.floor((chunkSize - headerSize) / 4);
      resourceIds = new Array(count);
      for (let i = 0; i < count; i++) {
        resourceIds[i] = buf.readUInt32LE(pos + headerSize + i * 4);
      }
    } else if (chunkType === RES_XML_START_ELEMENT_TYPE && pos + headerSize + 20 <= pos + chunkSize) {
      const bodyOffset = pos + headerSize;
      const elemNameIdx = buf.readInt32LE(bodyOffset + 4);
      const elemName = elemNameIdx >= 0 && elemNameIdx < strings.length ? strings[elemNameIdx] : "";

      if (elemName === "manifest") {
        const attrStart = buf.readUInt16LE(bodyOffset + 8);
        const attrSize = buf.readUInt16LE(bodyOffset + 10);
        const attrCount = buf.readUInt16LE(bodyOffset + 12);

        let versionCode: number | null = null;
        let versionName: string | null = null;

        if (attrSize >= 20) {
          for (let i = 0; i < attrCount; i++) {
            const attrPos = bodyOffset + attrStart + i * attrSize;
            if (attrPos + 20 > pos + chunkSize) break;

            const attrNameIdx = buf.readInt32LE(attrPos + 4);
            const rawValueIdx = buf.readInt32LE(attrPos + 8);
            const dataType = buf.readUInt8(attrPos + 15);
            const data = buf.readInt32LE(attrPos + 16);

            const resId =
              attrNameIdx >= 0 && attrNameIdx < resourceIds.length ? resourceIds[attrNameIdx] : 0;
            const attrName =
              attrNameIdx >= 0 && attrNameIdx < strings.length ? strings[attrNameIdx] : "";

            if (
              (resId === ATTR_VERSION_CODE_RES_ID || attrName === "versionCode") &&
              (dataType === TYPE_INT_DEC || dataType === TYPE_INT_HEX) &&
              data >= 1 &&
              data <= 2_147_483_647
            ) {
              versionCode = data;
            } else if (resId === ATTR_VERSION_NAME_RES_ID || attrName === "versionName") {
              let resolved = "";
              if (dataType === TYPE_STRING && data >= 0 && data < strings.length) {
                resolved = strings[data].trim();
              } else if (rawValueIdx >= 0 && rawValueIdx < strings.length) {
                resolved = strings[rawValueIdx].trim();
              }
              if (resolved && /^[0-9A-Za-z._-]{1,32}$/.test(resolved)) {
                versionName = resolved;
              }
            }
          }
        }

        return { versionCode, versionName };
      }
    }

    pos += chunkSize;
  }

  return { versionCode: null, versionName: null };
}

/**
 * Reads ONLY the `AndroidManifest.xml` entry from an `.apk` ZIP file on disk and returns
 * its compiled `versionCode` and `versionName`. Never throws on non-APK or synthetic test files.
 */
export async function extractApkManifestMeta(filePath: string): Promise<ApkManifestMeta> {
  let handle: fs.promises.FileHandle | null = null;
  try {
    handle = await fs.promises.open(filePath, "r");
    const stat = await handle.stat();
    const fileSize = stat.size;
    if (fileSize < 22) return { versionCode: null, versionName: null };

    const tailSize = Math.min(fileSize, MAX_EOCD_SEARCH);
    const tailBuf = Buffer.alloc(tailSize);
    const { bytesRead: tailRead } = await handle.read(tailBuf, 0, tailSize, fileSize - tailSize);
    if (tailRead < 22) return { versionCode: null, versionName: null };

    let eocdOffset = -1;
    for (let i = tailRead - 22; i >= 0; i--) {
      if (tailBuf.readUInt32LE(i) === ZIP_EOCD_SIGNATURE) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) return { versionCode: null, versionName: null };

    const centralDirSize = tailBuf.readUInt32LE(eocdOffset + 12);
    const centralDirOffset = tailBuf.readUInt32LE(eocdOffset + 16);
    if (
      centralDirSize === 0 ||
      centralDirSize > MAX_CENTRAL_DIR_BYTES ||
      centralDirOffset === 0xffffffff ||
      centralDirOffset + centralDirSize > fileSize
    ) {
      return { versionCode: null, versionName: null };
    }

    const cenBuf = Buffer.alloc(centralDirSize);
    const { bytesRead: cenRead } = await handle.read(cenBuf, 0, centralDirSize, centralDirOffset);
    if (cenRead < centralDirSize) return { versionCode: null, versionName: null };

    let cPos = 0;
    while (cPos + 46 <= cenBuf.length) {
      if (cenBuf.readUInt32LE(cPos) !== ZIP_CEN_SIGNATURE) break;
      const compressionMethod = cenBuf.readUInt16LE(cPos + 10);
      const compressedSize = cenBuf.readUInt32LE(cPos + 20);
      const uncompressedSize = cenBuf.readUInt32LE(cPos + 24);
      const nameLen = cenBuf.readUInt16LE(cPos + 28);
      const extraLen = cenBuf.readUInt16LE(cPos + 30);
      const commentLen = cenBuf.readUInt16LE(cPos + 32);
      const localHeaderOffset = cenBuf.readUInt32LE(cPos + 42);

      if (cPos + 46 + nameLen > cenBuf.length) break;
      const entryName = cenBuf.subarray(cPos + 46, cPos + 46 + nameLen).toString("utf8");

      if (entryName === "AndroidManifest.xml") {
        if (
          compressedSize === 0 ||
          compressedSize > MAX_MANIFEST_COMPRESSED_BYTES ||
          uncompressedSize > MAX_MANIFEST_UNCOMPRESSED_BYTES ||
          localHeaderOffset + 30 > fileSize
        ) {
          return { versionCode: null, versionName: null };
        }

        const locHeader = Buffer.alloc(30);
        const { bytesRead: locRead } = await handle.read(locHeader, 0, 30, localHeaderOffset);
        if (locRead < 30 || locHeader.readUInt32LE(0) !== ZIP_LOC_SIGNATURE) {
          return { versionCode: null, versionName: null };
        }
        const locNameLen = locHeader.readUInt16LE(26);
        const locExtraLen = locHeader.readUInt16LE(28);
        const dataOffset = localHeaderOffset + 30 + locNameLen + locExtraLen;
        if (dataOffset + compressedSize > fileSize) {
          return { versionCode: null, versionName: null };
        }

        const rawEntry = Buffer.alloc(compressedSize);
        const { bytesRead: entryRead } = await handle.read(rawEntry, 0, compressedSize, dataOffset);
        if (entryRead < compressedSize) return { versionCode: null, versionName: null };

        let axmlBuf: Buffer;
        if (compressionMethod === 0) {
          axmlBuf = rawEntry;
        } else if (compressionMethod === 8) {
          axmlBuf = zlib.inflateRawSync(rawEntry, {
            maxOutputLength: MAX_MANIFEST_UNCOMPRESSED_BYTES,
          });
        } else {
          return { versionCode: null, versionName: null };
        }

        return parseAxmlManifestBuffer(axmlBuf);
      }

      cPos += 46 + nameLen + extraLen + commentLen;
    }

    return { versionCode: null, versionName: null };
  } catch {
    return { versionCode: null, versionName: null };
  } finally {
    if (handle) {
      await handle.close().catch(() => {});
    }
  }
}
