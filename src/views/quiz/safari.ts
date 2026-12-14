import type { Answer } from "./scoring";

export interface Tier {
  emoji: string;
  label: string;
  minPoints: number;
}

export interface Landmark {
  emoji: string;
  name: string;
  share: number;
}

export const METRES_PER_POINT = 10;
const ROAD_CELLS = 8;

export const TIERS: Tier[] = [
  { emoji: "🎯", label: "Spot on", minPoints: 900 },
  { emoji: "🔭", label: "Great sighting", minPoints: 600 },
  { emoji: "🐾", label: "On the trail", minPoints: 300 },
  { emoji: "🌾", label: "Lost in the grass", minPoints: 0 },
];

export const LANDMARKS: Landmark[] = [
  { emoji: "🌳", name: "Acacia Plains", share: 0.16 },
  { emoji: "🦓", name: "Zebra Crossing", share: 0.32 },
  { emoji: "🦛", name: "Hippo Pool", share: 0.48 },
  { emoji: "🐘", name: "Elephant Ridge", share: 0.64 },
  { emoji: "🦁", name: "Lion's Den", share: 0.8 },
];

export function tierFor(points: number): Tier {
  return TIERS.find((tier) => points >= tier.minPoints)!;
}

export function landmarkReached(points: number, maxPoints: number): Landmark | undefined {
  return LANDMARKS.filter((landmark) => points >= landmark.share * maxPoints).at(-1);
}

export function nextLandmark(points: number, maxPoints: number): Landmark | undefined {
  return LANDMARKS.find((landmark) => points < landmark.share * maxPoints);
}

export function formatKm(points: number): string {
  const km = (points * METRES_PER_POINT) / 1000;
  return `${km.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
}

export function shareText(quizNumber: number, answers: Answer[], maxPoints: number): string {
  const total = answers.reduce((sum, answer) => sum + answer.points, 0);
  return [
    `Still Roaming #${quizNumber}`,
    `Traveled ${formatKm(total)}`,
    "",
    answers.map((answer) => tierFor(answer.points).emoji).join(""),
    roadTo(total / maxPoints),
  ].join("\n");
}

function roadTo(share: number): string {
  const stoppedAt = Math.round(Math.min(1, share) * (ROAD_CELLS - 1));
  const road = Array.from({ length: ROAD_CELLS }, (_, i) => (i < stoppedAt ? "🟫" : i === stoppedAt ? "📍" : "⬜"));
  return `🚩${road.join("")}🏁`;
}
