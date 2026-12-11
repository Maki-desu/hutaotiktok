import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import {
  canDownloadAsGif,
  seedSocialInfoCache,
  SocialVideoSection,
} from "./social-video-section";
import { setWebEditionOverrideForTests } from "@/lib/web-edition";

afterEach(() => {
  setWebEditionOverrideForTests(null);
});

describe("SocialVideoSection Pinterest MP4 to GIF option", () => {
  it("enables GIF option strictly for Pinterest video pins", () => {
    expect(canDownloadAsGif("pinterest", "video")).toBe(true);
    expect(canDownloadAsGif("pinterest", undefined)).toBe(true);
    expect(canDownloadAsGif("pinterest", "image")).toBe(false);
    expect(canDownloadAsGif("instagram", "video")).toBe(false);
    expect(canDownloadAsGif("reddit", "video")).toBe(false);
    expect(canDownloadAsGif("threads", "video")).toBe(false);
  });

  it("renders both MP4 and Animated GIF download buttons for Pinterest video pins", () => {
    const url = "https://www.pinterest.com/pin/123456789012345678/";
    seedSocialInfoCache("pinterest", url, {
      id: "123456789012345678",
      title: "Cozy Rainy Desk Loop",
      thumbnail: "https://i.pinimg.com/736x/ab/cd/ef.jpg",
      channelName: "Pin Creator",
      duration: 24,
      height: 1080,
      mediaType: "video",
    });

    setWebEditionOverrideForTests(false);
    const appHtml = renderToStaticMarkup(
      <SocialVideoSection platform="pinterest" url={url} folderName="HutaoTik Downloads" />,
    );
    expect(appHtml).toContain("Save Highest Quality MP4 to HutaoTik Downloads");
    expect(appHtml).toContain('data-testid="pinterest-download-gif-btn"');
    expect(appHtml).toContain("Save as Animated GIF (.gif)");
    expect(appHtml).toContain("first 15s");

    setWebEditionOverrideForTests(true);
    const webHtml = renderToStaticMarkup(
      <SocialVideoSection platform="pinterest" url={url} folderName={null} />,
    );
    expect(webHtml).toContain("Download Highest Quality MP4");
    expect(webHtml).toContain("Download as Animated GIF (.gif)");
  });

  it("does not render the Animated GIF button for Pinterest image pins or non-Pinterest videos", () => {
    const pinImageUrl = "https://www.pinterest.com/pin/987654321098765432/";
    seedSocialInfoCache("pinterest", pinImageUrl, {
      id: "987654321098765432",
      title: "Minimalist Wallpaper",
      thumbnail: "https://i.pinimg.com/736x/11/22/33.jpg",
      channelName: "Design Board",
      duration: 0,
      height: null,
      mediaType: "image",
    });

    const imageHtml = renderToStaticMarkup(
      <SocialVideoSection platform="pinterest" url={pinImageUrl} folderName="HutaoTik Downloads" />,
    );
    expect(imageHtml).toContain("Save Original Image to HutaoTik Downloads");
    expect(imageHtml).not.toContain('data-testid="pinterest-download-gif-btn"');
    expect(imageHtml).not.toContain("Animated GIF");

    const igVideoUrl = "https://www.instagram.com/reel/C5v9t3vR3qB/";
    seedSocialInfoCache("instagram", igVideoUrl, {
      id: "C5v9t3vR3qB",
      title: "City Timelapse",
      thumbnail: null,
      channelName: "IG Creator",
      duration: 12,
      height: 1080,
      mediaType: "video",
    });

    const igHtml = renderToStaticMarkup(
      <SocialVideoSection platform="instagram" url={igVideoUrl} folderName="HutaoTik Downloads" />,
    );
    expect(igHtml).toContain("Save Highest Quality MP4 to HutaoTik Downloads");
    expect(igHtml).not.toContain('data-testid="pinterest-download-gif-btn"');
  });
});
