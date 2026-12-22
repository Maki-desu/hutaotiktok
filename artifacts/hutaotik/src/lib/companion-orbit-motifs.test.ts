import { describe, expect, it } from "vitest";
import { COMPANION_CHARACTER_IDS, type CompanionCharacterId } from "./companion-character";
import { COMPANION_ORBIT_SPECS, getCompanionOrbitSpec } from "./companion-orbit-motifs";

describe("companion-orbit-motifs", () => {
  it("provides a 4-motif orbit spec for every registered companion character", () => {
    for (const id of COMPANION_CHARACTER_IDS) {
      const spec = getCompanionOrbitSpec(id);
      expect(spec.characterId).toBe(id);
      expect(spec.motifs).toHaveLength(4);
      for (const motif of spec.motifs) {
        expect(motif.label.length).toBeGreaterThan(0);
        expect(motif.src.startsWith("data:image/svg+xml,")).toBe(true);
      }
    }
  });

  it("keeps the classic Hu Tao ghost asset for hutao and off, and uses custom motifs for all other characters", () => {
    expect(getCompanionOrbitSpec("hutao").useGhostAsset).toBe(true);
    expect(getCompanionOrbitSpec("off").useGhostAsset).toBe(true);

    const customIds: CompanionCharacterId[] = [
      "yaemiko",
      "lily",
      "robin",
      "yangyang",
      "phrolova",
      "furina",
      "sandrone",
      "perlica",
      "frieren",
      "denia",
      "columbina",
      "zibai",
      "linnea",
      "kurumi",
      "eula",
      "yoimiya",
      "shorekeeper",
      "phoebe",
      "si",
      "sigrika",
      "hiyuki",
      "iroha",
      "aemeath",
      "mornye",
      "cyrene",
      "skirk",
      "citlali",
      "miyabi",
    ];

    for (const id of customIds) {
      const spec = COMPANION_ORBIT_SPECS[id];
      expect(spec.useGhostAsset).toBe(false);
      expect(spec.motifs[0].src).not.toBe(spec.motifs[1].src);
    }
  });

  it("matches each character's requested signature motif theme", () => {
    expect(getCompanionOrbitSpec("yaemiko").motifs[0].label).toMatch(/sakura/i);
    expect(getCompanionOrbitSpec("lily").motifs[0].label).toMatch(/lily/i);
    expect(getCompanionOrbitSpec("robin").motifs[0].label).toMatch(/feather/i);
    expect(getCompanionOrbitSpec("robin").motifs[1].label).toMatch(/music/i);
    expect(getCompanionOrbitSpec("yangyang").motifs[0].label).toMatch(/wintry bell/i);
    expect(getCompanionOrbitSpec("yangyang").motifs[1].label).toMatch(/cloud/i);
    expect(getCompanionOrbitSpec("phrolova").motifs[0].label).toMatch(/spider lily/i);
    expect(getCompanionOrbitSpec("furina").motifs[0].label).toMatch(/bubble/i);
    expect(getCompanionOrbitSpec("sandrone").motifs[0].label).toMatch(/teacup/i);
    expect(getCompanionOrbitSpec("sandrone").motifs[1].label).toMatch(/gear/i);
    expect(getCompanionOrbitSpec("perlica").motifs[0].label).toMatch(/feather/i);
    expect(getCompanionOrbitSpec("frieren").motifs[0].label).toMatch(/blue flower/i);
    expect(getCompanionOrbitSpec("frieren").motifs[1].label).toMatch(/white flower/i);
    expect(getCompanionOrbitSpec("denia").motifs[0].label).toMatch(/dream of stars/i);
    expect(getCompanionOrbitSpec("columbina").motifs[0].label).toMatch(/moon-prayer/i);
    expect(getCompanionOrbitSpec("zibai").motifs[0].label).toMatch(/jade/i);
    expect(getCompanionOrbitSpec("zibai").motifs[1].label).toMatch(/glaze lily/i);
    expect(getCompanionOrbitSpec("linnea").motifs[0].label).toMatch(/lumi/i);
    expect(getCompanionOrbitSpec("eula").motifs[0].label).toMatch(/cryo/i);
    expect(getCompanionOrbitSpec("eula").motifs[1].label).toMatch(/snow/i);
    expect(getCompanionOrbitSpec("yoimiya").motifs[0].label).toMatch(/spark/i);
    expect(getCompanionOrbitSpec("yoimiya").motifs[1].label).toMatch(/spark/i);
    expect(getCompanionOrbitSpec("shorekeeper").motifs[0].label).toMatch(/butterfly/i);
    expect(getCompanionOrbitSpec("shorekeeper").motifs[1].label).toMatch(/starlight/i);
    expect(getCompanionOrbitSpec("phoebe").motifs[0].label).toMatch(/dove/i);
    expect(getCompanionOrbitSpec("phoebe").motifs[1].label).toMatch(/halo/i);
    expect(getCompanionOrbitSpec("si").motifs[0].label).toMatch(/butterfly/i);
    expect(getCompanionOrbitSpec("si").motifs[1].label).toMatch(/jade ring/i);
    expect(getCompanionOrbitSpec("sigrika").motifs[0].label).toMatch(/spirit/i);
    expect(getCompanionOrbitSpec("sigrika").motifs[1].label).toMatch(/rune/i);
    expect(getCompanionOrbitSpec("hiyuki").motifs[0].label).toMatch(/frost sakura/i);
    expect(getCompanionOrbitSpec("hiyuki").motifs[1].label).toMatch(/glacio/i);
    expect(getCompanionOrbitSpec("iroha").motifs[0].label).toMatch(/tsukuyomi/i);
    expect(getCompanionOrbitSpec("iroha").motifs[1].label).toMatch(/fox diamond/i);
    expect(getCompanionOrbitSpec("aemeath").motifs[0].label).toMatch(/paper plane/i);
    expect(getCompanionOrbitSpec("aemeath").motifs[1].label).toMatch(/wing halo/i);
    expect(getCompanionOrbitSpec("mornye").motifs[0].label).toMatch(/astrolabe/i);
    expect(getCompanionOrbitSpec("mornye").motifs[1].label).toMatch(/constellation prism/i);
    expect(getCompanionOrbitSpec("cyrene").motifs[0].label).toMatch(/crystal memory rose/i);
    expect(getCompanionOrbitSpec("cyrene").motifs[1].label).toMatch(/memory butterfly/i);
    expect(getCompanionOrbitSpec("skirk").motifs[0].label).toMatch(/abyssal void rift/i);
    expect(getCompanionOrbitSpec("skirk").motifs[1].label).toMatch(/frost blade/i);
    expect(getCompanionOrbitSpec("citlali").motifs[0].label).toMatch(/night-spirit halo/i);
    expect(getCompanionOrbitSpec("citlali").motifs[1].label).toMatch(/dream pillow charm/i);
    expect(getCompanionOrbitSpec("miyabi").motifs[0].label).toMatch(/frost katana/i);
    expect(getCompanionOrbitSpec("miyabi").motifs[1].label).toMatch(/tailless fox-fire/i);
  });
});
