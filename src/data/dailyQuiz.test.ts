import { describe, expect, it, vi } from "vitest";
import type { DailyQuiz, QuizHistory } from "../models/dailyQuiz";
import type { SpeciesSummary } from "../models/species";
import { FIRST_QUIZ_DATE, nextQuizAt, NO_REPEAT_DAYS, pickDailyQuiz, quizDateAt, quizDates, quizNumber, scheduleQuizzes, todaysQuiz } from "./dailyQuiz";
import { MAX_SPECIES_TRIED, QUESTIONS_PER_ROUND, type RatedSighting } from "./quizRound";

const index: SpeciesSummary[] = Array.from({ length: 40 }, (_, i) => ({
  gbifKey: i + 1,
  taxonName: `Taxon ${i + 1}`,
  commonName: `Species ${i + 1}`,
  category: "EN",
  order: "Carnivora",
  sightings: 1,
  subspecies: [],
}));

const sighting = (id: number, speciesKey: number): RatedSighting => ({
  id,
  speciesKey,
  scientificName: "",
  category: "EN",
  lat: 10,
  lng: 20,
  place: "Kenya",
  date: "2026-11-01",
  gbifUrl: "",
  photo: { url: `https://example.org/${id}.jpg`, credit: "A. Ranger" },
  faves: 0,
});

const sightings = index.map((species) => sighting(species.gbifKey * 100, species.gbifKey));
const manySightings = index.flatMap((species) => Array.from({ length: 20 }, (_, i) => sighting(species.gbifKey * 100 + i, species.gbifKey)));
const empty: QuizHistory = { days: [] };
const ids = (quiz: DailyQuiz) => quiz.questions.map((question) => question.occurrenceId);
const speciesOf = (quiz: DailyQuiz) => quiz.questions.map((question) => question.speciesKey).sort((a, b) => a - b);
const keys = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const findIn = (candidates: RatedSighting[]) => async (species: SpeciesSummary) =>
  candidates.filter((candidate) => candidate.speciesKey === species.gbifKey);
const seeded = (seed: number) => {
  let state = seed * 104_729;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
};

describe("quizDateAt", () => {
  it("is the date in Eastern Time, so everyone switches quiz at the same moment", () => {
    expect(quizDateAt(new Date("2026-11-20T04:59:00Z"))).toBe("2026-11-19");
    expect(quizDateAt(new Date("2026-11-20T05:00:00Z"))).toBe("2026-11-20");
    expect(quizDateAt(new Date("2026-07-05T03:59:00Z"))).toBe("2026-07-04");
    expect(quizDateAt(new Date("2026-07-05T04:00:00Z"))).toBe("2026-07-05");
  });
});

describe("nextQuizAt", () => {
  it("is midnight Eastern Standard Time in winter", () => {
    expect(nextQuizAt(new Date("2026-11-20T15:00:00Z")).toISOString()).toBe("2026-11-21T05:00:00.000Z");
  });

  it("is midnight Eastern Daylight Time in summer", () => {
    expect(nextQuizAt(new Date("2026-07-04T12:00:00Z")).toISOString()).toBe("2026-07-05T04:00:00.000Z");
  });

  it("handles the nights the clocks change", () => {
    expect(nextQuizAt(new Date("2026-03-07T20:00:00Z")).toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(nextQuizAt(new Date("2026-03-08T12:00:00Z")).toISOString()).toBe("2026-03-09T04:00:00.000Z");
    expect(nextQuizAt(new Date("2026-10-31T16:00:00Z")).toISOString()).toBe("2026-11-01T04:00:00.000Z");
    expect(nextQuizAt(new Date("2026-11-01T16:00:00Z")).toISOString()).toBe("2026-11-02T05:00:00.000Z");
  });

  it("is the following midnight one second after a new quiz starts", () => {
    expect(nextQuizAt(new Date("2026-11-21T05:00:01Z")).toISOString()).toBe("2026-11-22T05:00:00.000Z");
  });
});

describe("quizDates", () => {
  it("covers today to two days ahead in Eastern Time, so the next quiz is live even when the nightly build runs late", () => {
    expect(quizDates(new Date("2026-11-20T15:00:00Z"))).toEqual(["2026-11-20", "2026-11-21", "2026-11-22"]);
    expect(quizDates(new Date("2026-11-21T03:00:00Z"))).toEqual(["2026-11-20", "2026-11-21", "2026-11-22"]);
  });

  it("crosses month and year ends", () => {
    expect(quizDates(new Date("2027-01-01T04:30:00Z"))).toEqual(["2026-12-31", "2027-01-01", "2027-01-02"]);
  });

  it("schedules nothing before the first quiz", () => {
    expect(quizDates(new Date("2026-11-19T15:00:00Z"))).toEqual(["2026-11-20", "2026-11-21"]);
  });
});

describe("pickDailyQuiz", () => {
  const pick = (overrides: Partial<Parameters<typeof pickDailyQuiz>[0]> = {}) =>
    pickDailyQuiz({ date: "2026-11-25", index, history: empty, findSightings: findIn(sightings), ...overrides });

  it("picks a full quiz with everything the page needs to play it", async () => {
    const { quiz } = await pick();
    expect(quiz.date).toBe("2026-11-25");
    expect(quiz.number).toBe(quizNumber("2026-11-25"));
    expect(quiz.questions).toHaveLength(QUESTIONS_PER_ROUND);
    const [question] = quiz.questions;
    expect(question!.choices).toContain(question!.speciesKey);
    expect(question).toMatchObject({ lat: 10, lng: 20, place: "Kenya", date: "2026-11-01", photo: { credit: "A. Ranger" } });
    expect(question!.occurrenceId).toBe(question!.speciesKey * 100);
  });

  it("skips sightings used within 90 days on either side, including quizzes already scheduled ahead", async () => {
    const history = {
      days: [
        { date: "2026-08-28", occurrenceIds: [100], triedSpeciesKeys: [] },
        { date: "2026-11-26", occurrenceIds: [200], triedSpeciesKeys: [] },
        { date: "2026-08-27", occurrenceIds: [300], triedSpeciesKeys: [] },
      ],
    };
    const candidates = [100, 200, 300, 400, 500, 600, 700].map((id, i) => sighting(id, i + 1));
    const { quiz } = await pick({ history, index: index.slice(0, 7), findSightings: findIn(candidates) });
    expect(ids(quiz).sort()).toEqual([300, 400, 500, 600, 700]);
  });

  it("asks about the species tried least recently, oldest first, so no species gets extra turns", async () => {
    const history = {
      days: [
        { date: "2026-11-24", occurrenceIds: [], triedSpeciesKeys: keys(1, 35) },
        { date: "2026-11-23", occurrenceIds: [], triedSpeciesKeys: [36, 37] },
      ],
    };
    const { quiz } = await pick({ history });
    expect(speciesOf(quiz)).toEqual(keys(36, 40));
  });

  it("records the species it skipped for having no live photos, so they wait their turn like the rest", async () => {
    const history = { days: [{ date: "2026-11-24", occurrenceIds: [], triedSpeciesKeys: keys(9, 40) }] };
    const { quiz, triedSpeciesKeys } = await pick({ history, findSightings: findIn(sightings.slice(3)), random: seeded(1) });
    expect(speciesOf(quiz)).toEqual(keys(4, 8));
    expect(triedSpeciesKeys.sort((a, b) => a - b)).toEqual(keys(1, 8));
  });

  it("forgets species tried more than 90 days ago, like sightings", async () => {
    const history = {
      days: [
        { date: "2026-08-26", occurrenceIds: [], triedSpeciesKeys: [1] },
        { date: "2026-11-24", occurrenceIds: [], triedSpeciesKeys: keys(7, 40) },
      ],
    };
    const rounds = await Promise.all(Array.from({ length: 20 }, (_, seed) => pick({ history, random: seeded(seed + 1) })));
    expect(rounds.some(({ quiz }) => speciesOf(quiz).includes(1))).toBe(true);
  });

  it("repeats a recent species rather than failing when every species was tried recently", async () => {
    const history = { days: [{ date: "2026-11-24", occurrenceIds: [], triedSpeciesKeys: keys(1, 40) }] };
    const { quiz } = await pick({ history });
    expect(quiz.questions).toHaveLength(QUESTIONS_PER_ROUND);
  });

  it("fails rather than publishing a short quiz, so every day has the same top score", async () => {
    await expect(pick({ findSightings: findIn(sightings.slice(0, 4)) })).rejects.toThrow("need 5");
  });

  it("gives up after a few species instead of searching every species when no photos come back", async () => {
    const findSightings = vi.fn(async () => []);
    await expect(pick({ findSightings })).rejects.toThrow("need 5");
    expect(findSightings).toHaveBeenCalledTimes(MAX_SPECIES_TRIED);
  });
});

describe("scheduleQuizzes", () => {
  const dates = ["2026-11-20", "2026-11-21", "2026-11-22"];
  const schedule = (overrides: Partial<Parameters<typeof scheduleQuizzes>[0]> = {}) =>
    scheduleQuizzes({ dates, published: [], history: empty, index, findSightings: findIn(sightings), ...overrides });

  it("keeps quizzes already published, so a rebuild never changes a quiz people may have played", async () => {
    const { quiz: today } = await pickDailyQuiz({ date: "2026-11-20", index, history: empty, findSightings: findIn(sightings) });
    const { quizzes } = await schedule({ published: [today] });
    expect(quizzes[0]).toBe(today);
    expect(quizzes.map((quiz) => quiz.date)).toEqual(dates);
  });

  it("keeps the species already recorded for a published quiz, including the ones it skipped", async () => {
    const { quiz: today } = await pickDailyQuiz({ date: "2026-11-20", index, history: empty, findSightings: findIn(sightings) });
    const recorded = { date: "2026-11-20", occurrenceIds: ids(today), triedSpeciesKeys: [...speciesOf(today), 39, 40] };
    const result = await schedule({ published: [today], history: { days: [recorded] } });
    expect(result.history.days[0]).toEqual(recorded);
  });

  it("never repeats a sighting or a species across the scheduled days", async () => {
    const { quizzes } = await schedule();
    const all = quizzes.flatMap(ids);
    expect(new Set(all).size).toBe(all.length);
    const asked = quizzes.flatMap(speciesOf);
    expect(new Set(asked).size).toBe(asked.length);
  });

  it("records every scheduled quiz and forgets days the no-repeat rule no longer needs", async () => {
    const history = {
      days: [
        { date: "2026-08-24", occurrenceIds: [1], triedSpeciesKeys: [] },
        { date: "2026-08-25", occurrenceIds: [2], triedSpeciesKeys: [] },
      ],
    };
    const result = await schedule({ history });
    expect(result.history.days.map((day) => day.date)).toEqual(["2026-08-25", ...dates]);
    expect(result.history.days.at(-1)!.occurrenceIds).toEqual(ids(result.quizzes.at(-1)!));
    expect(result.history.days.at(-1)!.triedSpeciesKeys.sort((a, b) => a - b)).toEqual(speciesOf(result.quizzes.at(-1)!));
  });

  it("asks about every species before repeating one", async () => {
    let history = empty;
    let published: DailyQuiz[] = [];
    const asked: number[] = [];
    for (let day = 0; day < index.length / QUESTIONS_PER_ROUND; day += 1) {
      const result = await schedule({ dates: quizDates(new Date(Date.UTC(2026, 10, 20 + day, 12))), published, history, findSightings: findIn(manySightings) });
      ({ history } = result);
      published = result.quizzes;
      asked.push(...speciesOf(result.quizzes[0]!));
    }
    expect(new Set(asked).size).toBe(index.length);
  });

  it("stays the same size day after day", async () => {
    let history = empty;
    let published: DailyQuiz[] = [];
    const sizes: number[] = [];
    for (let day = 0; day < 120; day += 1) {
      const result = await schedule({ dates: quizDates(new Date(Date.UTC(2026, 10, 19 + day, 12))), published, history, findSightings: findIn(manySightings) });
      ({ history } = result);
      published = result.quizzes;
      sizes.push(history.days.length);
    }
    expect(Math.max(...sizes)).toBeLessThanOrEqual(NO_REPEAT_DAYS + 3);
  });
});

describe("todaysQuiz", () => {
  const quizzes = ["2026-11-19", "2026-11-20", "2026-11-21"].map((date) => ({ date, number: quizNumber(date), questions: [] }));

  it("finds today's quiz", () => {
    expect(todaysQuiz(quizzes, "2026-11-20")?.date).toBe("2026-11-20");
  });

  it("falls back to the newest earlier quiz when the build has stopped publishing", () => {
    expect(todaysQuiz(quizzes, "2026-11-25")?.date).toBe("2026-11-21");
  });

  it("has nothing before the first published quiz", () => {
    expect(todaysQuiz(quizzes, "2026-11-18")).toBeUndefined();
  });
});

describe("quizNumber", () => {
  it("counts from the first quiz", () => {
    expect(quizNumber(FIRST_QUIZ_DATE)).toBe(1);
    expect(quizNumber("2026-12-20")).toBe(31);
  });
});
