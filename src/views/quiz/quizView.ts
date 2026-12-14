import L from "leaflet";
import { getJson } from "../../api/http";
import { fetchSpeciesIndex } from "../../api/speciesIndex";
import { nextQuizAt, quizDateAt, todaysQuiz } from "../../data/dailyQuiz";
import { unsealQuiz } from "../../data/publishedQuiz";
import type { DailyQuestion, DailyQuiz, QuizSchedule } from "../../models/dailyQuiz";
import type { SpeciesSummary } from "../../models/species";
import { routes } from "../../router";
import { el } from "../../ui/dom";
import { reducedMotion, scrollBehavior } from "../../ui/motion";
import { driveScene } from "./drive";
import { loadAnswers, saveAnswers } from "./progress";
import { formatKm, landmarkReached, nextLandmark, shareText, tierFor } from "./safari";
import { POINTS_PER_QUESTION, score, timeUntil, type Answer } from "./scoring";

const COUNTDOWN_TICK_MS = 1000;
const BURST_PIECES = 14;
const MAP_FLIGHT_SECONDS = 1.2;
const CELEBRATION_MS = 600;
const SHARE_FEEDBACK_MS = 2000;
const SHARE_LABEL = "Share results";

export function mountQuizView(outlet: HTMLElement): () => void {
  let disposed = false;
  let cleanup = () => {};
  const heading = el("h2", {}, "Who's that mammal?");
  const stage = el("div", { className: "quiz__stage" }, el("p", { className: "book-status", role: "status" }, "Fetching today's photos…"));
  outlet.append(
    el(
      "section",
      { className: "book" },
      el(
        "div",
        { className: "page page--single quiz" },
        heading,
        el(
          "p",
          { className: "lede" },
          "Five real photos of threatened mammals in the wild. Name each one, then pin where it was photographed. Everyone gets the same five each day.",
        ),
        stage,
      ),
    ),
  );

  Promise.all([getJson<QuizSchedule>(`${import.meta.env.BASE_URL}daily-quiz.json`), fetchSpeciesIndex()])
    .then(async ([schedule, index]) => {
      const published = todaysQuiz(schedule.quizzes, quizDateAt(new Date()));
      const quiz = published && (await unsealQuiz(published));
      if (disposed) return;
      if (!quiz) {
        stage.replaceChildren(el("p", { className: "book-status" }, "The first quiz isn't out yet. Check back tomorrow."));
        return;
      }
      heading.textContent = `Who's that mammal? #${quiz.number}`;
      const speciesByKey = new Map(index.map((species) => [species.gbifKey, species]));
      const answers = loadAnswers(quiz.date);

      const show = (scrollToStage = false) => {
        cleanup();
        const question = quiz.questions[answers.length];
        cleanup = question
          ? ask(stage, quiz, answers, question, speciesByKey, (answer) => {
              answers.push(answer);
              saveAnswers(quiz.date, answers);
            }, () => show(true))
          : results(stage, quiz, answers, speciesByKey);
        if (scrollToStage || (question && !fitsOnScreen(stage))) stage.scrollIntoView({ block: "start" });
      };
      show();
    })
    .catch((error: unknown) => {
      if (disposed) return;
      console.error(error);
      stage.replaceChildren(el("p", { className: "book-status" }, "Couldn't fetch today's quiz just now. Please refresh to try again."));
    });

  return () => {
    disposed = true;
    cleanup();
  };
}

function ask(
  stage: HTMLElement,
  quiz: DailyQuiz,
  answers: Answer[],
  question: DailyQuestion,
  speciesByKey: Map<number, SpeciesSummary>,
  onAnswer: (answer: Answer) => void,
  onNext: () => void,
): () => void {
  const answer = speciesByKey.get(question.speciesKey);
  const choices = question.choices.flatMap((key) => speciesByKey.get(key) ?? []);
  const reveal = el("div", { className: "quiz__reveal", role: "status" });
  const where = el("div", { className: "quiz__where", hidden: true });
  let map: L.Map | undefined;
  let gone = false;

  const photo = el("img", { src: question.photo.url, alt: "A threatened mammal photographed in the wild" });
  const figure = el("figure", { className: "quiz__photo" }, photo, el("figcaption", {}, `© ${question.photo.credit ?? "Unknown"}`));
  const developed = () => figure.classList.add("quiz__photo--developed");
  photo.addEventListener("load", developed, { once: true });
  photo.addEventListener("error", developed, { once: true });
  const frame = el("div", { className: "quiz__frame" }, figure);

  const buttons = choices.map((choice, i) => {
    const button = el("button", { type: "button", className: "quiz__choice" }, choice.commonName);
    button.style.setProperty("--i", String(i));
    return button;
  });
  const choiceList = el("div", { className: "quiz__choices" }, ...buttons);
  buttons.forEach((button, i) =>
    button.addEventListener("click", () => {
      const nameCorrect = choices[i] === answer;
      buttons.forEach((other, j) => {
        other.disabled = true;
        other.classList.toggle("quiz__choice--answer", choices[j] === answer);
      });
      if (nameCorrect) {
        burst(button);
        buzz(15);
      } else {
        button.classList.add("quiz__choice--wrong");
        buzz([30, 40, 30]);
      }
      reveal.replaceChildren(
        el(
          "p",
          { className: "quiz__verdict" },
          nameCorrect ? "Correct! " : "Not quite. ",
          "It's a ",
          answer ? el("a", { href: routes.species(answer.gbifKey), target: "_blank", rel: "noopener" }, answer.commonName) : "mystery mammal",
          ".",
        ),
      );
      window.setTimeout(
        () => {
          if (gone) return;
          choiceList.hidden = true;
          map = pinTheSighting(frame, where, question, nameCorrect, answers.length === quiz.questions.length - 1, onAnswer, onNext);
        },
        reducedMotion() ? 0 : CELEBRATION_MS,
      );
    }),
  );

  const drive = driveScene({
    from: totalPoints(answers.slice(0, -1)),
    to: totalPoints(answers),
    max: quiz.questions.length * POINTS_PER_QUESTION,
  });
  stage.replaceChildren(
    el(
      "article",
      { className: "quiz__question" },
      drive.element,
      el("p", { className: "quiz__progress" }, `Photo ${answers.length + 1} of ${quiz.questions.length}`),
      frame,
      choiceList,
      reveal,
      where,
    ),
  );
  drive.start();

  return () => {
    gone = true;
    map?.remove();
  };
}

function pinTheSighting(
  frame: HTMLElement,
  below: HTMLElement,
  question: DailyQuestion,
  nameCorrect: boolean,
  isLast: boolean,
  onAnswer: (answer: Answer) => void,
  onNext: () => void,
): L.Map {
  const tap = window.matchMedia("(pointer: coarse)").matches ? "Tap" : "Click";
  const prompt = el("p", { className: "quiz__where-prompt" }, `Where was it photographed? ${tap} the map to drop a pin.`);
  const mapElement = el("div", { className: "quiz__map" });
  const lockIn = el("button", { type: "button", className: "button quiz__lock-in", disabled: true }, "Lock in guess");
  const outcome = el("div", { className: "quiz__outcome", role: "status" });
  const peek = photoPeek(frame);
  frame.append(mapElement, peek.button);
  frame.classList.add("quiz__frame--map");
  below.replaceChildren(prompt, lockIn, outcome);
  below.hidden = false;

  const map = L.map(mapElement, { worldCopyJump: true, minZoom: 1 }).setView([15, 20], 1);
  map.attributionControl.setPrefix(false);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    className: "base-tiles",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  let pin: L.CircleMarker | undefined;

  function placePin(event: L.LeafletMouseEvent) {
    pin ??= L.circleMarker(event.latlng, { radius: 8, className: "quiz__pin" }).addTo(map);
    pin.setLatLng(event.latlng);
    lockIn.disabled = false;
  }
  map.on("click", placePin);

  lockIn.addEventListener("click", () => {
    if (!pin) return;
    const guessed = pin.getLatLng().wrap();
    const actual = L.latLng(question.lat, question.lng);
    const answer = score(nameCorrect, { lat: guessed.lat, lng: guessed.lng }, { lat: actual.lat, lng: actual.lng });
    onAnswer(answer);

    map.off("click", placePin);
    prompt.remove();
    lockIn.remove();
    peek.minimize();
    L.circleMarker(actual, { radius: 16, className: "quiz__ripple", interactive: false }).addTo(map);
    L.circleMarker(actual, { radius: 8, className: "quiz__actual" }).addTo(map);
    L.polyline([guessed, actual], { className: "quiz__line" }).addTo(map).getElement()?.setAttribute("pathLength", "1");
    const bounds = L.latLngBounds([guessed, actual]);
    const framing = { padding: L.point(40, 40), maxZoom: 6 };
    if (reducedMotion()) map.fitBounds(bounds, framing);
    else map.flyToBounds(bounds, { ...framing, duration: MAP_FLIGHT_SECONDS });

    const tier = tierFor(answer.points);
    outcome.replaceChildren(
      el(
        "p",
        { className: "quiz__tier" },
        emoji(tier.emoji, "quiz__tier-emoji"),
        el("span", { className: "quiz__tier-label" }, `${tier.label}!`),
        el("span", { className: "quiz__tier-km" }, `🚙 +${formatKm(answer.points)}`),
      ),
      el(
        "p",
        { className: "quiz__place" },
        `Your pin was ${Math.round(answer.km).toLocaleString()} km off. It was photographed ${question.place ? `in ${question.place}` : "here"}${question.date ? ` on ${question.date}` : ""}.`,
      ),
      el("button", { type: "button", className: "button quiz__next-button", onclick: onNext }, isLast ? "See your score" : "Next mammal"),
    );
    outcome.scrollIntoView({ behavior: scrollBehavior(), block: "nearest" });
  });

  return map;
}

function photoPeek(frame: HTMLElement): { button: HTMLButtonElement; minimize: () => void } {
  const button = el("button", { type: "button", className: "quiz__peek" });
  const show = (peeking: boolean) => {
    frame.classList.toggle("quiz__frame--peeking", peeking);
    button.textContent = peeking ? "✕ Back to map" : "⤢";
    button.ariaLabel = peeking ? null : "Show the photo full size";
    button.ariaExpanded = String(peeking);
  };
  button.addEventListener("click", () => show(!frame.classList.contains("quiz__frame--peeking")));
  show(false);
  return { button, minimize: () => show(false) };
}

function results(stage: HTMLElement, quiz: DailyQuiz, answers: Answer[], speciesByKey: Map<number, SpeciesSummary>): () => void {
  const next = nextQuizAt(new Date());
  const cards = { hours: countdownCard("Hours"), minutes: countdownCard("Minutes"), seconds: countdownCard("Seconds") };
  const countdown = el("div", { className: "countdown" }, cards.hours.element, cards.minutes.element, cards.seconds.element);
  const update = () => {
    const now = new Date();
    if (now >= next) {
      window.clearInterval(tick);
      countdown.replaceWith(el("button", { type: "button", className: "button", onclick: () => window.location.reload() }, "Play today's quiz"));
      return;
    }
    const left = timeUntil(now, next);
    for (const unit of ["hours", "minutes", "seconds"] as const) cards[unit].value.textContent = String(left[unit]).padStart(2, "0");
  };
  const tick = window.setInterval(update, COUNTDOWN_TICK_MS);
  update();
  const maxPoints = quiz.questions.length * POINTS_PER_QUESTION;
  const total = totalPoints(answers);
  const landmark = landmarkReached(total, maxPoints);
  const nextStop = nextLandmark(total, maxPoints);
  const drive = driveScene({ from: 0, to: total, max: maxPoints });
  const share = el("button", { type: "button", className: "button quiz__share" }, SHARE_LABEL);
  share.addEventListener("click", () => {
    shareResults(shareText(quiz.number, answers, maxPoints))
      .then((outcome) => {
        if (outcome === "copied") flash(share, "Copied!");
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        flash(share, "Couldn't share");
      });
  });

  stage.replaceChildren(
    el(
      "div",
      { className: "quiz__results" },
      drive.element,
      el("p", { className: "quiz__score", role: "status" }, `Traveled ${formatKm(total)}`),
      el(
        "p",
        { className: "quiz__reached" },
        landmark && el("span", {}, "Reached ", el("strong", {}, landmark.name), " ", emoji(landmark.emoji), ". "),
        nextStop && el("span", {}, `${nextStop.name} `, emoji(nextStop.emoji), ` is ${formatKm(nextStop.share * maxPoints - total)} further on.`),
      ),
      el(
        "p",
        { className: "quiz__tiers" },
        ...answers.map((answer, i) => {
          const tier = emoji(tierFor(answer.points).emoji, "quiz__tiers-emoji");
          tier.style.setProperty("--i", String(i));
          return tier;
        }),
      ),
      share,
      el(
        "table",
        { className: "quiz__breakdown" },
        el(
          "thead",
          {},
          el("tr", {}, el("th", {}, "Mammal"), el("th", {}, "Result"), el("th", {}, "Traveled")),
        ),
        el(
          "tbody",
          {},
          ...quiz.questions.map((question, i) => {
            const answer = answers[i];
            const species = speciesByKey.get(question.speciesKey);
            const row = el(
              "tr",
              {},
              el("td", {}, species ? el("a", { href: routes.species(species.gbifKey) }, species.commonName) : "Unknown"),
              el("td", { title: tierFor(answer?.points ?? 0).label }, tierFor(answer?.points ?? 0).emoji),
              el("td", {}, formatKm(answer?.points ?? 0)),
            );
            row.style.setProperty("--i", String(i));
            return row;
          }),
        ),
      ),
      el(
        "section",
        { className: "quiz__next", ariaLabel: "Time until the next quiz" },
        el("h3", {}, "Next quiz in"),
        countdown,
        el("p", { className: "quiz__next-note" }, "A new quiz starts for everyone at midnight Eastern Time."),
      ),
    ),
  );
  stage.style.setProperty("--arrival", `${drive.arrivesAfterSeconds}s`);
  drive.start();

  return () => window.clearInterval(tick);
}

function countdownCard(label: string): { element: HTMLElement; value: HTMLElement } {
  const value = el("span", { className: "countdown__value" });
  return { element: el("div", { className: "countdown__card" }, value, el("span", { className: "countdown__label" }, label)), value };
}

function fitsOnScreen(element: HTMLElement): boolean {
  const { top, bottom } = element.getBoundingClientRect();
  return top >= 0 && bottom <= window.innerHeight;
}

function emoji(symbol: string, className?: string): HTMLElement {
  const glyph = el("span", { className }, symbol);
  glyph.ariaHidden = "true";
  return glyph;
}

async function shareResults(text: string): Promise<"shared" | "copied"> {
  if (window.matchMedia("(pointer: coarse)").matches && "share" in navigator) {
    await navigator.share({ text });
    return "shared";
  }
  await navigator.clipboard.writeText(text);
  return "copied";
}

function flash(button: HTMLButtonElement, message: string) {
  button.textContent = message;
  window.setTimeout(() => (button.textContent = SHARE_LABEL), SHARE_FEEDBACK_MS);
}

function burst(anchor: HTMLElement) {
  if (reducedMotion()) return;
  const pieces = el("span", { className: "quiz__burst" });
  pieces.ariaHidden = "true";
  for (let i = 0; i < BURST_PIECES; i += 1) {
    const piece = el("i");
    piece.style.setProperty("--angle", `${(360 / BURST_PIECES) * i + Math.random() * 20}deg`);
    piece.style.setProperty("--distance", `${40 + Math.random() * 40}px`);
    pieces.append(piece);
  }
  anchor.append(pieces);
  pieces.addEventListener("animationend", () => pieces.remove(), { once: true });
}

function buzz(pattern: number | number[]) {
  if ("vibrate" in navigator) navigator.vibrate(pattern);
}


function totalPoints(answers: Answer[]): number {
  return answers.reduce((total, answer) => total + answer.points, 0);
}
