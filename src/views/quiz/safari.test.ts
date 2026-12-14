import { describe, expect, it } from "vitest";
import { formatKm, landmarkReached, LANDMARKS, nextLandmark, shareText, tierFor } from "./safari";
import type { Answer } from "./scoring";

const answer = (points: number): Answer => ({ nameCorrect: points >= 500, guess: { lat: 0, lng: 0 }, km: 0, points });

describe("tierFor", () => {
  it("grades each photo by its points, best first", () => {
    expect(tierFor(1000).emoji).toBe("🎯");
    expect(tierFor(900).emoji).toBe("🎯");
    expect(tierFor(899).emoji).toBe("🔭");
    expect(tierFor(600).emoji).toBe("🔭");
    expect(tierFor(300).emoji).toBe("🐾");
    expect(tierFor(299).emoji).toBe("🌾");
    expect(tierFor(0).emoji).toBe("🌾");
  });
});

describe("landmarkReached", () => {
  it("is the furthest landmark the score drives past", () => {
    expect(landmarkReached(0, 5000)).toBeUndefined();
    expect(landmarkReached(799, 5000)).toBeUndefined();
    expect(landmarkReached(800, 5000)?.name).toBe("Acacia Plains");
    expect(landmarkReached(3300, 5000)?.name).toBe("Elephant Ridge");
  });

  it("puts the last landmark within reach of a great game, not only a perfect one", () => {
    expect(landmarkReached(4000, 5000)).toBe(LANDMARKS.at(-1));
  });

  it("scales the road to a shorter quiz", () => {
    expect(landmarkReached(480, 3000)?.name).toBe("Acacia Plains");
    expect(landmarkReached(2400, 3000)).toBe(LANDMARKS.at(-1));
  });
});

describe("nextLandmark", () => {
  it("is the first landmark still up the road", () => {
    expect(nextLandmark(0, 5000)?.name).toBe("Acacia Plains");
    expect(nextLandmark(800, 5000)?.name).toBe("Zebra Crossing");
    expect(nextLandmark(3999, 5000)?.name).toBe("Lion's Den");
  });

  it("has none once the drive reaches the last one", () => {
    expect(nextLandmark(4000, 5000)).toBeUndefined();
  });
});

describe("formatKm", () => {
  it("drives 10 metres a point", () => {
    expect(formatKm(0)).toBe("0.0 km");
    expect(formatKm(3241)).toBe("32.4 km");
    expect(formatKm(5000)).toBe("50.0 km");
  });
});

describe("shareText", () => {
  it("shares how far the drive got, a grade per photo and where on the road it stopped, without the answers", () => {
    const text = shareText(27, [answer(968), answer(310), answer(640), answer(120), answer(1000)], 5000);
    expect(text).toBe(["Still Roaming #27", "Traveled 30.4 km", "", "🎯🐾🔭🌾🎯", "🚩🟫🟫🟫🟫📍⬜⬜⬜🏁"].join("\n"));
  });

  it("pins a drive that never got going at the start of the road", () => {
    expect(shareText(1, [answer(0)], 1000).split("\n").at(-1)).toBe("🚩📍⬜⬜⬜⬜⬜⬜⬜🏁");
  });

  it("pins a perfect drive at the end of the road", () => {
    expect(shareText(1, [answer(1000)], 1000).split("\n").at(-1)).toBe("🚩🟫🟫🟫🟫🟫🟫🟫📍🏁");
  });
});
