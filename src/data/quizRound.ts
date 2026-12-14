import { isLiveAnimal, type InaturalistObservation } from "../api/inaturalist";
import type { Sighting } from "../models/sighting";
import type { SpeciesSummary } from "../models/species";
import { shuffle } from "../shuffle";

export const QUESTIONS_PER_ROUND = 5;
export const CHOICES_PER_QUESTION = 4;
export const PHOTOS_PER_SPECIES = 3;
export const MAX_SPECIES_TRIED = 25;

export interface RatedSighting extends Sighting {
  faves: number;
}

export interface Question {
  sighting: RatedSighting;
  answer: SpeciesSummary;
  choices: SpeciesSummary[];
}

export interface Round {
  questions: Question[];
  tried: SpeciesSummary[];
}

export interface RoundSources {
  index: SpeciesSummary[];
  findSightings: (species: SpeciesSummary) => Promise<RatedSighting[]>;
  random?: () => number;
}

export function liveSightings(sightings: Sighting[], observations: InaturalistObservation[]): RatedSighting[] {
  const observationsById = new Map(observations.map((observation) => [observation.id, observation]));
  return sightings.flatMap((sighting) => {
    const observation = sighting.inaturalistId === undefined ? undefined : observationsById.get(sighting.inaturalistId);
    return observation && isLiveAnimal(observation) ? [{ ...sighting, faves: observation.faves_count }] : [];
  });
}

export async function buildRound({
  index,
  findSightings,
  random = Math.random,
  lastTried = new Map(),
  used = new Set(),
}: RoundSources & { lastTried?: ReadonlyMap<number, string>; used?: ReadonlySet<number> }): Promise<Round> {
  const leastRecentlyTried = shuffle(index, random).sort((a, b) =>
    (lastTried.get(a.gbifKey) ?? "").localeCompare(lastTried.get(b.gbifKey) ?? ""),
  );
  const questions: Question[] = [];
  const tried: SpeciesSummary[] = [];
  for (const answer of leastRecentlyTried.slice(0, MAX_SPECIES_TRIED)) {
    tried.push(answer);
    const candidates = (await findSightings(answer)).filter((sighting) => sighting.photo && !used.has(sighting.id));
    if (candidates.length === 0) continue;
    questions.push({
      sighting: mostFavorited(shuffle(candidates, random).slice(0, PHOTOS_PER_SPECIES)),
      answer,
      choices: shuffle([answer, ...decoys(answer, index, random)], random),
    });
    if (questions.length === QUESTIONS_PER_ROUND) break;
  }
  return { questions, tried };
}

function mostFavorited(sightings: RatedSighting[]): RatedSighting {
  return sightings.reduce((best, sighting) => (sighting.faves > best.faves ? sighting : best));
}

function decoys(answer: SpeciesSummary, index: SpeciesSummary[], random: () => number): SpeciesSummary[] {
  const others = index.filter((species) => species.commonName !== answer.commonName);
  const sameFamily = (species: SpeciesSummary) => answer.family !== undefined && species.family === answer.family;
  const family = shuffle(others.filter(sameFamily), random);
  const order = shuffle(others.filter((species) => !sameFamily(species) && species.order === answer.order), random);
  const strangers = shuffle(others.filter((species) => species.order !== answer.order), random);
  return uniqueNames([...family, ...order, ...strangers]).slice(0, CHOICES_PER_QUESTION - 1);
}

function uniqueNames(species: SpeciesSummary[]): SpeciesSummary[] {
  const seen = new Set<string>();
  return species.filter((entry) => {
    if (seen.has(entry.commonName)) return false;
    seen.add(entry.commonName);
    return true;
  });
}
