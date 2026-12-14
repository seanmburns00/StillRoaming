import { el } from "../../ui/dom";
import { reducedMotion } from "../../ui/motion";
import { formatKm, LANDMARKS } from "./safari";

const SECONDS_FOR_WHOLE_ROAD = 3;
const SHORTEST_DRIVE_SECONDS = 0.8;
const START_DELAY_MS = 350;

const HILLS = `<svg class="drive__hills" viewBox="0 0 400 40" preserveAspectRatio="none">
  <path class="drive__hill drive__hill--far" d="M0 40V20Q45 6 90 16T180 12T270 18T350 8T400 16V40Z"/>
  <path class="drive__hill drive__hill--near" d="M0 40V30Q55 18 115 27T225 23T330 29T400 22V40Z"/>
</svg>`;

const ACACIA = `<svg viewBox="0 0 40 30"><path d="M1 10Q20-1 39 10Q31 13.5 21 12.5L23.5 30H20.5L20 19L19.3 30H16.5L19 12.5Q9 13.5 1 10Z"/></svg>`;
const TREES = [
  { left: 1, scale: 0.8 },
  { left: 10, scale: 1.15 },
  { left: 19, scale: 0.7 },
  { left: 86, scale: 1 },
  { left: 96, scale: 0.8 },
];

const JEEP = `<svg viewBox="0 0 72 44">
  <path class="drive__beam" d="M66 24L104 16V36Z"/>
  <circle class="drive__tyre" cx="7" cy="23" r="6"/><circle class="drive__hub" cx="7" cy="23" r="2.4"/>
  <path class="drive__frame" d="M19 18V6H41V18M46 18L43.5 7.5"/>
  <path class="drive__body" d="M10 17H50L58 23H66Q69 23 69 26V33H10Z"/>
  <path class="drive__trim" d="M10 26H69V28.5H10Z"/>
  <path class="drive__arch" d="M12 33A8 8 0 0 1 28 33ZM48 33A8 8 0 0 1 64 33Z"/>
  <circle class="drive__light" cx="66.5" cy="25" r="1.6"/>
  <g class="drive__wheel" style="transform-origin: 20px 34px"><circle class="drive__tyre" cx="20" cy="34" r="6.5"/><circle class="drive__hub" cx="20" cy="34" r="2.6"/><path class="drive__spoke" d="M20 28.5V39.5M14.5 34H25.5"/></g>
  <g class="drive__wheel" style="transform-origin: 56px 34px"><circle class="drive__tyre" cx="56" cy="34" r="6.5"/><circle class="drive__hub" cx="56" cy="34" r="2.6"/><path class="drive__spoke" d="M56 28.5V39.5M50.5 34H61.5"/></g>
</svg>`;

export interface Drive {
  element: HTMLElement;
  start: () => void;
  arrivesAfterSeconds: number;
}

export function driveScene({ from, to, max }: { from: number; to: number; max: number }): Drive {
  const share = (points: number) => Math.min(1, points / max);
  const jeep = el("div", { className: "drive__jeep" });
  jeep.innerHTML = JEEP;
  const hills = el("div", { className: "drive__layer drive__layer--hills" });
  hills.innerHTML = HILLS;
  const trees = el(
    "div",
    { className: "drive__layer drive__layer--trees" },
    ...TREES.map(({ left, scale }) => {
      const tree = el("span", { className: "drive__tree" });
      tree.innerHTML = ACACIA;
      tree.style.left = `${left}%`;
      tree.style.setProperty("--scale", String(scale));
      return tree;
    }),
  );
  const landmarks = LANDMARKS.map((landmark) => {
    const marker = el("span", { className: "drive__landmark" }, el("span", { className: "drive__sign" }, landmark.emoji));
    marker.style.left = `calc(${landmark.share} * (100% - var(--jeep-width)) + var(--jeep-width) * 0.75)`;
    marker.classList.toggle("drive__landmark--passed", landmark.share * max <= from);
    return { landmark, marker };
  });
  const odometer = el("span", { className: "drive__odometer" }, formatKm(from));
  const scene = el(
    "div",
    { className: "drive" },
    el("span", { className: "drive__sun" }),
    hills,
    trees,
    el("span", { className: "drive__road" }),
    ...landmarks.map(({ marker }) => marker),
    jeep,
    el("span", { className: "drive__badge" }, "🚙 ", odometer),
  );
  scene.ariaHidden = "true";
  scene.style.setProperty("--progress", String(share(from)));

  const seconds = reducedMotion() || to <= from ? 0 : Math.max(SHORTEST_DRIVE_SECONDS, (share(to) - share(from)) * SECONDS_FOR_WHOLE_ROAD);
  const delayMs = seconds > 0 ? START_DELAY_MS : 0;
  const start = () => {
    window.setTimeout(
      () => {
        scene.style.setProperty("--drive-seconds", `${seconds}s`);
        scene.style.setProperty("--progress", String(share(to)));
        scene.classList.toggle("drive--moving", seconds > 0);
        window.setTimeout(() => scene.classList.remove("drive--moving"), seconds * 1000);
        for (const { landmark, marker } of landmarks) {
          const at = landmark.share * max;
          if (at <= from || at > to) continue;
          const passAfter = ((share(at) - share(from)) / (share(to) - share(from))) * seconds * 1000;
          window.setTimeout(() => marker.classList.add("drive__landmark--passed", "drive__landmark--arrived"), passAfter);
        }
        tickOdometer(odometer, from, to, seconds);
      },
      delayMs,
    );
  };
  return { element: scene, start, arrivesAfterSeconds: delayMs / 1000 + seconds };
}

function tickOdometer(odometer: HTMLElement, from: number, to: number, seconds: number) {
  if (seconds === 0) {
    odometer.textContent = formatKm(to);
    return;
  }
  const started = performance.now();
  const frame = (now: number) => {
    const done = Math.min(1, (now - started) / (seconds * 1000));
    odometer.textContent = formatKm(from + (to - from) * done);
    if (done < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
