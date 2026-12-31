import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShareFastLaneSheet } from "@/components/share-fast-lane-sheet";
import Settings from "@/pages/settings";

const REPO_ROOT = path.resolve(__dirname, "../../../..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

describe("Share-Sheet Fast Lane Android & UI integration", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("routes Android ACTION_SEND text/plain to translucent ShareFastLaneActivity and keeps admin flavor free of downloader libs", () => {
    const manifest = readRepoFile("artifacts/hutaotik/android/app/src/main/AndroidManifest.xml");
    const mainActivityBlock = manifest.match(
      /<activity[\s\S]*?android:name="\.MainActivity"[\s\S]*?<\/activity>/,
    )?.[0] ?? "";
    const fastLaneBlock = manifest.match(
      /<activity[\s\S]*?android:name="\.ShareFastLaneActivity"[\s\S]*?(?:\/>|<\/activity>)/,
    )?.[0] ?? "";
    const shareDefaultAliasBlock = manifest.match(
      /<activity-alias[\s\S]*?android:name="\.ShareDefault"[\s\S]*?<\/activity-alias>/,
    )?.[0] ?? "";

    expect(mainActivityBlock).not.toContain("android.intent.action.SEND");
    expect(fastLaneBlock).toContain('android:name=".ShareFastLaneActivity"');
    expect(fastLaneBlock).toContain('android:theme="@style/AppTheme.ShareSheet"');
    expect(fastLaneBlock).toContain('android:launchMode="singleInstance"');
    expect(fastLaneBlock).toContain('android:taskAffinity=""');
    expect(fastLaneBlock).toContain('android:excludeFromRecents="true"');
    expect(fastLaneBlock).toContain('android:noHistory="true"');
    expect(shareDefaultAliasBlock).toContain('android:targetActivity=".ShareFastLaneActivity"');
    expect(shareDefaultAliasBlock).toContain("android.intent.action.SEND");
    expect(shareDefaultAliasBlock).toContain('android:mimeType="text/plain"');

    const styles = readRepoFile("artifacts/hutaotik/android/app/src/main/res/values/styles.xml");
    expect(styles).toContain('name="AppTheme.ShareSheet"');
    expect(styles).toContain("android:windowIsTranslucent");
    expect(styles).toContain("android:backgroundDimEnabled");

    const fastLaneJava = readRepoFile(
      "artifacts/hutaotik/android/app/src/main/java/com/hutaotik/app/ShareFastLaneActivity.java",
    );
    expect(fastLaneJava).toContain("NativeMediaEngine.fetchFastLaneInfo");
    expect(fastLaneJava).toContain("NativeMediaEngine.enqueueFastLaneDownload");
    expect(fastLaneJava).toContain("isAutoSaveOnShare");
    expect(fastLaneJava).toContain("userManuallyPickedQuality");
    expect(fastLaneJava).toContain("info.isGif");
    expect(fastLaneJava).toContain("EXTRA_SUBJECT");
    expect(fastLaneJava).toContain("extractSharedCaptionFallback");
    expect(fastLaneJava).toContain("finish()");

    const engineJava = readRepoFile(
      "artifacts/hutaotik/android/app/src/main/java/com/hutaotik/app/NativeMediaEngine.java",
    );
    expect(engineJava).toContain("DownloadForegroundService.runBackgroundTask");
    expect(engineJava).toContain("MediaFolderSaver.saveFileToUserFolder");
    expect(engineJava).toContain("resolveUserDownloadFolder");
    expect(engineJava).toContain('media.optJSONArray("all")');
    expect(engineJava).toContain("/tweet_video/");
    expect(engineJava).toContain("Animated GIF");
    expect(engineJava).toContain("runFastLaneMp4ToGifFfmpeg");
    expect(engineJava).toContain("image/gif");
    expect(engineJava).toContain("--write-info-json");
    expect(engineJava).toContain("readTitleFromYtDlpInfoJson");
    expect(engineJava).toContain("extractTikTokCaption");
    expect(engineJava).toContain("isGenericMediaTitle");
    expect(engineJava).toContain("pickBestCaption");
    expect(engineJava).toContain("pickSharedCaptionFallback");
    expect(engineJava).toContain("task.updateTitle");
    expect(engineJava).toContain('.endsWith(".json")');

    const adminStub = readRepoFile(
      "artifacts/hutaotik/android/app/src/admin/java/com/hutaotik/app/ShareFastLaneActivity.java",
    );
    expect(adminStub).toContain("class ShareFastLaneActivity extends AppCompatActivity");
    expect(adminStub).not.toContain("YoutubeDL");
    expect(adminStub).not.toContain("FFmpeg");

    const mainActivity = readRepoFile(
      "artifacts/hutaotik/android/app/src/main/java/com/hutaotik/app/MainActivity.java",
    );
    expect(mainActivity).toContain("NativeMediaEngine.startNativeToolsInitAsync");
    expect(mainActivity).toContain("getShareFastLanePrefs()");
    expect(mainActivity).toContain("setShareFastLanePrefs(String json)");
    expect(mainActivity).toContain("setDownloadFolderName(String folderName)");
    expect(mainActivity).toContain("launchShareFastLaneSample(String url)");
    expect(mainActivity).toContain("readTitleFromYtDlpInfoJsonJava");
    expect(mainActivity).toContain("pickBestCaptionJava");
    expect(mainActivity).toContain("stripKnownMediaExtensionJava");
    expect(mainActivity).toContain("--write-info-json");
    expect(mainActivity).toContain('name.endsWith(".json")');
  });

  it("renders ShareFastLaneSheet dialog with sample app switcher, quality picker, and background save actions", () => {
    const html = renderToStaticMarkup(
      <ShareFastLaneSheet
        open={true}
        onClose={() => {}}
        defaultQuality="720p"
        initialUrl="https://www.tiktok.com/@creator/video/7392817465102948123"
      />,
    );

    expect(html).toContain('data-testid="share-fast-lane-sheet"');
    expect(html).toContain("TikTok");
    expect(html).toContain("Instagram");
    expect(html).toContain("YouTube");
    expect(html).toContain("X / GIF");
    expect(html).toContain("Fast Lane");
    expect(html).toContain('data-testid="fast-lane-quality-normal"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Save in Background");
    expect(html).toContain("Open App");

    const xGifHtml = renderToStaticMarkup(
      <ShareFastLaneSheet
        open={true}
        onClose={() => {}}
        defaultQuality="720p"
        initialUrl="https://x.com/cats/status/1800000000000000000"
      />,
    );
    expect(xGifHtml).toContain('data-testid="fast-lane-quality-gif"');
    expect(xGifHtml).toContain("Animated GIF");
    expect(xGifHtml).toContain("Looping .gif");
  });

  it("exposes Share-Sheet Fast Lane section and controls in Settings", () => {
    const html = renderToStaticMarkup(<Settings />);
    expect(html).toContain("Share-Sheet Fast Lane");
    expect(html).toContain("fast-lane-enabled-switch");
    expect(html).toContain("fast-lane-autosave-switch");
    expect(html).toContain("fast-lane-default-quality-best");
    expect(html).toContain("fast-lane-preview-btn");
  });
});
