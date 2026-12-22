import type { CompanionCharacterId } from "./companion-character";

export const COMPANION_REACTIONS_STORAGE_KEY = "hutaotik-companion-reactions-v1";
export const COMPANION_REACTIONS_CHANGED_EVENT = "hutaotik:companion-reactions-changed";
export const MASCOT_REACTION_EVENT = "hutaotik:mascot-reaction";
export const DEFAULT_COMPANION_REACTIONS_ENABLED = true;

export type MascotReactionTrigger = "tap" | "download_complete" | "tip";

export interface MascotReactionEventDetail {
  trigger: MascotReactionTrigger;
  text?: string;
}

const GENERAL_TIPS: readonly string[] = [
  "Tip: Use 'Trim before download' to grab just your favorite clip!",
  "Tip: Toggle 'Custom filename' to organize clips by creator & date.",
  "Tip: TaoTools can compress any video to Discord 10 MB in one tap!",
  "Tip: Tap 'Thumbnail / Subs / Caption' to save HD covers & hashtags.",
  "Tip: Drop up to 20 photos in Batch Images to convert & shrink them at once!",
];

const GENERAL_CHEERS: readonly string[] = [
  "Saved cleanly! Ready for the next link~",
  "Download complete! Crisp and ready to watch!",
  "Boom! Safely tucked into your downloads!",
  "All done! That one was super smooth!",
];

type ActiveCharacterId = Exclude<CompanionCharacterId, "off">;

export const CHARACTER_TAP_QUOTES: Record<ActiveCharacterId, readonly string[]> = {
  hutao: [
    "Oya? Need a link downloaded? Double speed, half the fuss!",
    "Butterfly-fast saves! Paste another link whenever you're ready~",
    "Hehe, Boo Tao approves of your video taste!",
  ],
  cyrene: [
    "Every clip is a memory worth keeping crystal clear~",
    "Like petals in starlight, your media is ready in a blink!",
    "A gentle tap? Let's preserve your favorite moments together~",
  ],
  robin: [
    "May this download hit every note in perfect harmony~",
    "Ready to save your next favorite track or MV?",
    "A smooth rhythm makes every clip shine!",
  ],
  furina: [
    "Magnifique! Only the highest-definition clips for our grand stage!",
    "Encore! Paste another link and watch the magic happen!",
    "A true star always keeps their HD thumbnails handy~",
  ],
  yaemiko: [
    "Oh my, tapping me again? Try TaoTools if you want extra polish~",
    "A clever fox always trims clips before sharing them.",
    "Fufufu~ Your downloads are in very capable hands.",
  ],
  frieren: [
    "Even a thousand years from now, clean backups matter.",
    "No rush... though this download finished pretty quickly.",
    "Found another clip worth collecting on our journey?",
  ],
  yoimiya: [
    "Sparkling HD saves coming right up! Boom!",
    "Ooh, let's turn your favorite clips into GIFs too!",
    "Nothing beats a crisp, fast download with zero wait!",
  ],
  eula: [
    "Mark my words — your video quality will remain immaculate.",
    "Hmph. Tapping me casually? Fine, I'll cheer on your next save.",
    "Clean framing and crisp audio — just as it should be.",
  ],
  columbina: [
    "Soft and quiet... your download will be ready before you know it~",
    "Hmm~ Which melody or clip shall we keep today?",
    "Let the link drift in, and I'll handle the rest.",
  ],
  sandrone: [
    "Precision engineering ensures every frame stays sharp.",
    "Batch tools are built for efficiency — try them in TaoTools.",
    "My automatons could never drop a single frame.",
  ],
  zibai: [
    "Calm, crisp, and effortless — your media is ready.",
    "A steady breeze carries every download home.",
    "Want cleaner filenames? Try the custom template button!",
  ],
  linnea: [
    "Yay! Tap anytime for a quick tip or cheer~",
    "Your downloads look super neat today!",
    "Let's grab the HD cover thumbnail too while we're here!",
  ],
  lily: [
    "Soft glow, fast saves — ready whenever you are~",
    "Need to resize for Discord or a PFP? Preset Sizer has you covered!",
    "Hehe, thanks for the tap! Let's save something cute.",
  ],
  yangyang: [
    "The wind whispers that your next download will be super fast!",
    "Stay safe and keep your favorite clips backed up nicely.",
    "Everything's set — just paste any link above!",
  ],
  phrolova: [
    "An elegant encore awaits your next video link.",
    "Every frame orchestrated to perfection~",
    "Silent clips or crisp audio? Audio / Mute in TaoTools handles both.",
  ],
  denia: [
    "Ready to sparkle? Paste your next clip right here!",
    "Don't forget to check the Lobby poll if one is live~",
    "Tap-tap! Your downloads are looking fabulous!",
  ],
  shorekeeper: [
    "Observing the stream... signal clear, ready for lossless saves.",
    "Every waveform and frame safely archived for you.",
    "I'll stay right here while your downloads complete.",
  ],
  phoebe: [
    "Light and bright! Let's save something wonderful today~",
    "Oops, a duplicate link? I'll gently warn you before saving twice!",
    "All set and shining for your next download!",
  ],
  si: [
    "Quiet focus, instant results. Paste away~",
    "Short clips are easiest to share — try Trim before download!",
    "Here whenever you need a quick media tool.",
  ],
  sigrika: [
    "Standing by! Fast fetch, clean save, zero clutter.",
    "Need smaller files? Batch Images shrinks 20 photos at once!",
    "Locked on target — your next download is ready.",
  ],
  hiyuki: [
    "Cool as snow, smooth as silk — ready to download~",
    "Tap anytime! I've always got a tiny tip ready.",
    "Crisp HD quality makes every clip sparkle.",
  ],
  iroha: [
    "Take it easy~ Let HutaoTik do the heavy lifting.",
    "Extracting audio from a local clip? TaoTools makes it 1-tap!",
    "Nice and chill... your downloads are all lined up.",
  ],
  aemeath: [
    "Starlight resonance active! Paste a link to begin~",
    "Every preset in TaoTools is tuned for effortless sharing.",
    "Hehe, a tap for good luck on your next fetch!",
  ],
  mornye: [
    "Systems green and ready! What are we saving today?",
    "Custom filenames keep your archive spotless!",
    "Smooth sailing from link paste to saved file~",
  ],
  perlica: [
    "Protocol ready. Paste any link for high-speed extraction.",
    "Need a 16:9 wallpaper or 1:1 PFP? Preset Sizer is online.",
    "Mission status: all downloaders standing by.",
  ],
  kurumi: [
    "Ara ara~ Want to rewind and trim just the best seconds?",
    "Time waits for no one, so let's download at full speed~",
    "Tick-tock... your favorite clip is ready to keep forever.",
  ],
  skirk: [
    "Cut straight to the point. Paste the link and leave the rest to me.",
    "Even from the abyss, a clean blade wastes no frames.",
    "Precision matters. Trim only the seconds worth keeping.",
  ],
  citlali: [
    "Hmph... fine, I'll watch over your downloads while I read.",
    "Stay cozy and let HutaoTik handle the fetch — no rushing!",
    "Oh? Another clip to save? Try the custom filename template~",
  ],
  miyabi: [
    "A single clean strike. Paste the link and leave the rest to Section 6.",
    "Tailless grows restless when files stay messy — keep them crisp.",
    "Consider this my training for precision. Ready to download.",
  ],
};

export const CHARACTER_CHEER_QUOTES: Partial<Record<ActiveCharacterId, readonly string[]>> = {
  hutao: ["All saved! That was lightning fast~", "Done and dusted! Boo Tao gives it 10/10!"],
  cyrene: ["Memory preserved in crystal clarity~", "Saved! Like a blooming rose in starlight~"],
  robin: ["Encore! Download complete in perfect harmony!", "Saved! Ready to play on repeat~"],
  furina: ["Bravo! A flawless download performance!", "Magnifique! Saved straight to your collection!"],
  frieren: ["Nicely saved. One more treasure for the collection.", "Done. That barely took a second."],
  kurumi: ["Right on time~ Saved without a single wasted second!", "Ara ara, cleanly captured~"],
  yoimiya: ["Boom! Download complete and sparkling crisp!", "Saved! Ready to light up your gallery!"],
  skirk: ["Swift and clean. Saved without a single flaw.", "Done. Your clip is secured."],
  citlali: ["All saved! See? Nothing to worry about~", "Done and cozy! Back to my plushies now~"],
  miyabi: ["Target secured. Cleanly saved without hesitation.", "Mission complete. Ready for the next link."],
};

export function loadCompanionReactionsEnabled(): boolean {
  if (typeof window === "undefined") return DEFAULT_COMPANION_REACTIONS_ENABLED;
  try {
    const raw = window.localStorage.getItem(COMPANION_REACTIONS_STORAGE_KEY);
    if (raw === "false" || raw === "0") return false;
    if (raw === "true" || raw === "1") return true;
    return DEFAULT_COMPANION_REACTIONS_ENABLED;
  } catch {
    return DEFAULT_COMPANION_REACTIONS_ENABLED;
  }
}

export function saveCompanionReactionsEnabled(enabled: boolean): boolean {
  const next = Boolean(enabled);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(COMPANION_REACTIONS_STORAGE_KEY, next ? "true" : "false");
    } catch {
      /* ignore storage errors */
    }
    window.dispatchEvent(
      new CustomEvent<boolean>(COMPANION_REACTIONS_CHANGED_EVENT, { detail: next }),
    );
  }
  return next;
}

export function onCompanionReactionsChanged(listener: (enabled: boolean) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<boolean>;
    listener(typeof custom.detail === "boolean" ? custom.detail : loadCompanionReactionsEnabled());
  };
  const storageHandler = (event: StorageEvent) => {
    if (event.key === COMPANION_REACTIONS_STORAGE_KEY) {
      listener(loadCompanionReactionsEnabled());
    }
  };
  window.addEventListener(COMPANION_REACTIONS_CHANGED_EVENT, handler);
  window.addEventListener("storage", storageHandler);
  return () => {
    window.removeEventListener(COMPANION_REACTIONS_CHANGED_EVENT, handler);
    window.removeEventListener("storage", storageHandler);
  };
}

export function pickCompanionQuote(
  characterId: CompanionCharacterId,
  trigger: MascotReactionTrigger,
  seed = Date.now(),
): string {
  if (characterId === "off") return "";
  const index = Math.abs(Math.floor(seed));
  if (trigger === "download_complete") {
    const charCheers = CHARACTER_CHEER_QUOTES[characterId];
    const pool = charCheers && charCheers.length > 0 ? [...charCheers, ...GENERAL_CHEERS] : GENERAL_CHEERS;
    return pool[index % pool.length];
  }
  if (trigger === "tip") {
    return GENERAL_TIPS[index % GENERAL_TIPS.length];
  }
  const charLines = CHARACTER_TAP_QUOTES[characterId] ?? [];
  // Mix character lines with occasional helpful tips (roughly 3:1 ratio)
  const pool = [...charLines, ...charLines, GENERAL_TIPS[index % GENERAL_TIPS.length]];
  return pool[index % pool.length] || GENERAL_TIPS[0];
}

export function emitMascotReaction(trigger: MascotReactionTrigger, text?: string): void {
  if (typeof window === "undefined") return;
  if (!loadCompanionReactionsEnabled()) return;
  window.dispatchEvent(
    new CustomEvent<MascotReactionEventDetail>(MASCOT_REACTION_EVENT, {
      detail: { trigger, text },
    }),
  );
}

export function onMascotReaction(
  listener: (detail: MascotReactionEventDetail) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<MascotReactionEventDetail>;
    if (custom.detail) {
      listener(custom.detail);
    }
  };
  window.addEventListener(MASCOT_REACTION_EVENT, handler);
  return () => {
    window.removeEventListener(MASCOT_REACTION_EVENT, handler);
  };
}
