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
      /<activity[\s\S]*?android:name="\.ShareFastLaneActivity"[\s\S]*?<\/activity>/,
    )?.[0] ?? "";

    expect(mainActivityBlock).not.toContain("android.intent.action.SEND");
    expect(fastLaneBlock).toContain("android.intent.action.SEND");
    expect(fastLaneBlock).toContain('android:mimeType="text/plain"');
    expect(fastLaneBlock).toContain('android:theme="@style/AppTheme.ShareSheet"');
    expect(fastLaneBlock).toContain('android:launchMode="singleInstance"');
    expect(fastLaneBlock).toContain('android:taskAffinity=""');
    expect(fastLaneBlock).toContain('android:excludeFromRecents="true"');
    expect(fastLaneBlock).toContain('android:noHistory="true"');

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
    expect(fastLaneJava).toContain("finish()");

    const engineJava = readRepoFile(
      "artifacts/hutaotik/android/app/src/main/java/com/hutaotik/app/NativeMediaEngine.java",
    );
    expect(engineJava).toContain("DownloadForegroundService.runBackgroundTask");
    expect(engineJava).toContain("MediaFolderSaver.saveFileToUserFolder");
    expect(engineJava).toContain("resolveUserDownloadFolder");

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
    expect(html).toContain("Fast Lane");
    expect(html).toContain('data-testid="fast-lane-quality-normal"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Save in Background");
    expect(html).toContain("Open App");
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
