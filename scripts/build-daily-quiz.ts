import { readFile, writeFile } from "node:fs/promises";
import "./politeFetch";
import { sampleSightings } from "../src/api/gbif";
import { fetchObservations } from "../src/api/inaturalist";
import { SITE_URL } from "../src/config";
import { quizDates, scheduleQuizzes } from "../src/data/dailyQuiz";
import { liveSightings } from "../src/data/quizRound";
import { sealHistory, sealQuiz, unsealHistory, unsealQuiz } from "../src/data/publishedQuiz";
import type { PublishedHistory, QuizSchedule } from "../src/models/dailyQuiz";
import type { SpeciesIndex, SpeciesSummary } from "../src/models/species";

const PUBLIC = new URL("../public/", import.meta.url);
const QUIZ_FILE = "daily-quiz.json";
const HISTORY_FILE = "quiz-history.json";

async function published<T>(file: string): Promise<T | undefined> {
  const response = await fetch(new URL(file, SITE_URL)).catch(() => undefined);
  if (!response?.ok) {
    console.warn(`No published ${file} (${response?.status ?? "unreachable"}); starting fresh`);
    return undefined;
  }
  return (await response.json()) as T;
}

const [publishedSchedule, publishedHistory] = await Promise.all([published<QuizSchedule>(QUIZ_FILE), published<PublishedHistory>(HISTORY_FILE)]);
const { species } = JSON.parse(await readFile(new URL("species-index.json", PUBLIC), "utf8")) as SpeciesIndex;

async function findSightings(entry: SpeciesSummary) {
  const sightings = await sampleSightings(entry);
  return liveSightings(sightings, await fetchObservations(sightings.flatMap((sighting) => sighting.inaturalistId ?? [])));
}

const { quizzes, history } = await scheduleQuizzes({
  dates: quizDates(new Date()),
  published: await Promise.all((publishedSchedule?.quizzes ?? []).map(unsealQuiz)),
  history: publishedHistory ? await unsealHistory(publishedHistory) : { days: [] },
  index: species,
  findSightings,
});

const schedule: QuizSchedule = { quizzes: await Promise.all(quizzes.map(sealQuiz)) };
await writeFile(new URL(QUIZ_FILE, PUBLIC), JSON.stringify(schedule));
await writeFile(new URL(HISTORY_FILE, PUBLIC), JSON.stringify(await sealHistory(history)));
console.log(`Scheduled quizzes #${quizzes[0]?.number}–#${quizzes.at(-1)?.number} (${quizzes[0]?.date} to ${quizzes.at(-1)?.date})`);
