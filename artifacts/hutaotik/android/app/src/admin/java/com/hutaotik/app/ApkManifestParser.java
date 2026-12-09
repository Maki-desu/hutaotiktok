package com.hutaotik.app;

import android.content.Context;
import android.net.Uri;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

public final class ApkManifestParser {
    private static final int RES_XML_TYPE = 0x0003;
    private static final int RES_STRING_POOL_TYPE = 0x0001;
    private static final int RES_XML_RESOURCE_MAP_TYPE = 0x0180;
    private static final int RES_XML_START_ELEMENT_TYPE = 0x0102;
    private static final int UTF8_FLAG = 1 << 8;
    private static final int ATTR_VERSION_CODE_RES_ID = 0x0101021b;
    private static final int ATTR_VERSION_NAME_RES_ID = 0x0101021c;
    private static final int TYPE_STRING = 0x03;
    private static final int TYPE_INT_DEC = 0x10;
    private static final int TYPE_INT_HEX = 0x11;

    public static final class ManifestInfo {
        public final String versionName;
        public final int versionCode;

        public ManifestInfo(String versionName, int versionCode) {
            this.versionName = versionName != null ? versionName : "";
            this.versionCode = versionCode;
        }
    }

    private ApkManifestParser() {}

    public static String extractVersionName(Context context, Uri apkUri) {
        return extractManifestInfo(context, apkUri).versionName;
    }

    public static ManifestInfo extractManifestInfo(Context context, Uri apkUri) {
        if (context == null || apkUri == null) return new ManifestInfo("", 0);
        try (InputStream rawIn = context.getContentResolver().openInputStream(apkUri)) {
            if (rawIn == null) return new ManifestInfo("", 0);
            try (ZipInputStream zis = new ZipInputStream(rawIn)) {
                int scanned = 0;
                ZipEntry entry;
                while (scanned < 64 && (entry = zis.getNextEntry()) != null) {
                    scanned++;
                    if ("AndroidManifest.xml".equals(entry.getName())) {
                        ByteArrayOutputStream baos = new ByteArrayOutputStream();
                        byte[] buf = new byte[8192];
                        int read;
                        int total = 0;
                        while ((read = zis.read(buf)) != -1) {
                            total += read;
                            if (total > 2 * 1024 * 1024) return new ManifestInfo("", 0);
                            baos.write(buf, 0, read);
                        }
                        return parseManifestFromAxml(baos.toByteArray());
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        return new ManifestInfo("", 0);
    }

    public static String parseVersionNameFromAxml(byte[] data) {
        return parseManifestFromAxml(data).versionName;
    }

    public static ManifestInfo parseManifestFromAxml(byte[] data) {
        if (data == null || data.length < 8) return new ManifestInfo("", 0);
        ByteBuffer buf = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
        int fileType = buf.getShort(0) & 0xffff;
        int fileHeaderSize = buf.getShort(2) & 0xffff;
        if (fileType != RES_XML_TYPE || fileHeaderSize < 8 || fileHeaderSize > data.length) {
            return new ManifestInfo("", 0);
        }

        String[] strings = new String[0];
        int[] resourceIds = new int[0];
        int pos = fileHeaderSize;

        while (pos + 8 <= data.length) {
            int chunkType = buf.getShort(pos) & 0xffff;
            int headerSize = buf.getShort(pos + 2) & 0xffff;
            int chunkSize = buf.getInt(pos + 4);
            if (chunkSize < 8 || headerSize < 8 || chunkSize < headerSize || pos + chunkSize > data.length) {
                break;
            }

            if (chunkType == RES_STRING_POOL_TYPE) {
                strings = decodeStringPool(buf, data, pos, headerSize, chunkSize);
            } else if (chunkType == RES_XML_RESOURCE_MAP_TYPE) {
                int count = (chunkSize - headerSize) / 4;
                resourceIds = new int[Math.max(0, count)];
                for (int i = 0; i < resourceIds.length; i++) {
                    resourceIds[i] = buf.getInt(pos + headerSize + i * 4);
                }
            } else if (chunkType == RES_XML_START_ELEMENT_TYPE && pos + headerSize + 20 <= pos + chunkSize) {
                int body = pos + headerSize;
                int elemNameIdx = buf.getInt(body + 4);
                String elemName = (elemNameIdx >= 0 && elemNameIdx < strings.length) ? strings[elemNameIdx] : "";
                if ("manifest".equals(elemName)) {
                    String foundVersionName = "";
                    int foundVersionCode = 0;
                    int attrStart = buf.getShort(body + 8) & 0xffff;
                    int attrSize = buf.getShort(body + 10) & 0xffff;
                    int attrCount = buf.getShort(body + 12) & 0xffff;
                    if (attrSize >= 20) {
                        for (int i = 0; i < attrCount; i++) {
                            int attrPos = body + attrStart + i * attrSize;
                            if (attrPos + 20 > pos + chunkSize) break;
                            int attrNameIdx = buf.getInt(attrPos + 4);
                            int rawValIdx = buf.getInt(attrPos + 8);
                            int dataType = data[attrPos + 15] & 0xff;
                            int valData = buf.getInt(attrPos + 16);

                            int resId = (attrNameIdx >= 0 && attrNameIdx < resourceIds.length)
                                ? resourceIds[attrNameIdx]
                                : 0;
                            String attrName = (attrNameIdx >= 0 && attrNameIdx < strings.length)
                                ? strings[attrNameIdx]
                                : "";

                            if (resId == ATTR_VERSION_NAME_RES_ID || "versionName".equals(attrName)) {
                                String resolved = "";
                                if (dataType == TYPE_STRING && valData >= 0 && valData < strings.length) {
                                    resolved = strings[valData].trim();
                                } else if (rawValIdx >= 0 && rawValIdx < strings.length) {
                                    resolved = strings[rawValIdx].trim();
                                }
                                if (resolved.matches("^[0-9A-Za-z._-]{1,32}$")) {
                                    foundVersionName = resolved;
                                }
                            } else if (resId == ATTR_VERSION_CODE_RES_ID || "versionCode".equals(attrName)) {
                                if ((dataType == TYPE_INT_DEC || dataType == TYPE_INT_HEX) && valData > 0) {
                                    foundVersionCode = valData;
                                }
                            }
                        }
                    }
                    return new ManifestInfo(foundVersionName, foundVersionCode);
                }
            }
            pos += chunkSize;
        }
        return new ManifestInfo("", 0);
    }

    private static String[] decodeStringPool(ByteBuffer buf, byte[] raw, int chunkOffset, int headerSize, int chunkSize) {
        if (chunkSize < 28 || chunkOffset + chunkSize > raw.length) return new String[0];
        int stringCount = buf.getInt(chunkOffset + 8);
        int flags = buf.getInt(chunkOffset + 16);
        int stringsStartRel = buf.getInt(chunkOffset + 20);
        boolean isUtf8 = (flags & UTF8_FLAG) != 0;

        int offsetsBase = chunkOffset + headerSize;
        int stringsBase = chunkOffset + stringsStartRel;
        int chunkEnd = chunkOffset + chunkSize;
        if (stringCount < 0 || stringCount > 200_000 || offsetsBase + stringCount * 4 > chunkEnd || stringsBase > chunkEnd) {
            return new String[0];
        }

        String[] result = new String[stringCount];
        for (int i = 0; i < stringCount; i++) {
            int strRel = buf.getInt(offsetsBase + i * 4);
            int p = stringsBase + strRel;
            if (p < stringsBase || p >= chunkEnd) {
                result[i] = "";
                continue;
            }
            if (isUtf8) {
                int firstCharLen = raw[p] & 0xff;
                p += (firstCharLen & 0x80) != 0 ? 2 : 1;
                if (p >= chunkEnd) {
                    result[i] = "";
                    continue;
                }
                int firstByteLen = raw[p] & 0xff;
                int byteLen;
                if ((firstByteLen & 0x80) != 0) {
                    if (p + 1 >= chunkEnd) {
                        result[i] = "";
                        continue;
                    }
                    byteLen = ((firstByteLen & 0x7f) << 8) | (raw[p + 1] & 0xff);
                    p += 2;
                } else {
                    byteLen = firstByteLen;
                    p += 1;
                }
                int end = Math.min(chunkEnd, p + Math.max(0, byteLen));
                result[i] = new String(raw, p, Math.max(0, end - p), StandardCharsets.UTF_8);
            } else {
                if (p + 2 > chunkEnd) {
                    result[i] = "";
                    continue;
                }
                int charLen = buf.getShort(p) & 0xffff;
                p += 2;
                if ((charLen & 0x8000) != 0) {
                    if (p + 2 > chunkEnd) {
                        result[i] = "";
                        continue;
                    }
                    charLen = ((charLen & 0x7fff) << 16) | (buf.getShort(p) & 0xffff);
                    p += 2;
                }
                int byteLen = Math.max(0, charLen * 2);
                int end = Math.min(chunkEnd, p + byteLen);
                result[i] = new String(raw, p, Math.max(0, end - p), StandardCharsets.UTF_16LE);
            }
        }
        return result;
    }
}
