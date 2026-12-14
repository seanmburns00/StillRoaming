import { describe, expect, it, vi } from "vitest";
import type { InaturalistObservation } from "../api/inaturalist";
import type { Sighting } from "../models/sighting";
import type { SpeciesSummary } from "../models/species";
import { buildRound, CHOICES_PER_QUESTION, liveSightings, QUESTIONS_PER_ROUND, type RatedSighting } from "./quizRound";

function species(gbifKey: number, commonName: string, order: SpeciesSummary["order"] = "Carnivora", family?: string): SpeciesSummary {
  return { gbifKey, taxonName: `Taxon ${gbifKey}`, commonName, category: "EN", order, family, sightings: 1, subspecies: [] };
}

function sighting(id: number, speciesKey: number, withPhoto = true, faves = 0): RatedSighting {
  return {
    id,
    speciesKey,
    scientificName: "",
    category: "EN",
    lat: 0,
    lng: 0,
    place: "",
    gbifUrl: "",
    photo: withPhoto ? { url: `https://example.org/${id}.jpg` } : undefined,
    faves,
  };
}

function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

const index = [
  species(1, "Tiger"),
  species(2, "Lion"),
  species(3, "Snow leopard"),
  species(4, "Red panda"),
  species(5, "Dhole"),
  species(6, "Bornean orangutan", "Primates"),
  species(7, "Mountain gorilla", "Primates"),
  species(8, "Asian elephant", "Proboscidea"),
];

describe("buildRound", () => {
  const round = async (sightings: RatedSighting[], seed: number, overrides: Partial<Parameters<typeof buildRound>[0]> = {}) =>
    (
      await buildRound({
        index,
        findSightings: async (entry) => sightings.filter((candidate) => candidate.speciesKey === entry.gbifKey),
        random: seeded(seed * 104_729),
        ...overrides,
      })
    ).questions;

  it("asks about a different species in each question", async () => {
    const sightings = index.flatMap((entry) => [sighting(entry.gbifKey * 10, entry.gbifKey), sighting(entry.gbifKey * 10 + 1, entry.gbifKey)]);
    const questions = await round(sightings, 1);
    expect(questions).toHaveLength(QUESTIONS_PER_ROUND);
    expect(new Set(questions.map((question) => question.answer.gbifKey)).size).toBe(QUESTIONS_PER_ROUND);
  });

  it("prefers species not tried recently, oldest first", async () => {
    const sightings = index.map((entry) => sighting(entry.gbifKey, entry.gbifKey));
    const lastTried = new Map([
      [1, "2026-11-24"],
      [2, "2026-11-23"],
      [3, "2026-11-22"],
      [4, "2026-11-21"],
    ]);
    const questions = await round(sightings, 4, { lastTried });
    expect(questions.map((question) => question.answer.gbifKey).sort()).toEqual([4, 5, 6, 7, 8]);
  });

  it("only looks up photos for the species it asks about", async () => {
    const findSightings = vi.fn(async (entry: SpeciesSummary) => [sighting(entry.gbifKey, entry.gbifKey)]);
    await round([], 5, { findSightings });
    expect(findSightings).toHaveBeenCalledTimes(QUESTIONS_PER_ROUND);
  });

  it("moves on to the next species when one has no usable photos, and reports every species it tried", async () => {
    const sightings = [sighting(1, 1, false), sighting(2, 2), ...index.slice(2).map((entry) => sighting(entry.gbifKey * 10, entry.gbifKey))];
    const { questions, tried } = await buildRound({
      index,
      findSightings: async (entry) => sightings.filter((candidate) => candidate.speciesKey === entry.gbifKey),
      used: new Set([2]),
      lastTried: new Map(index.slice(2).map((entry) => [entry.gbifKey, "2026-11-24"])),
      random: seeded(6),
    });
    expect(questions.map((question) => question.answer.gbifKey)).not.toContain(1);
    expect(questions.map((question) => question.answer.gbifKey)).not.toContain(2);
    expect(questions).toHaveLength(QUESTIONS_PER_ROUND);
    expect(tried.slice(0, 2).map((entry) => entry.gbifKey).sort()).toEqual([1, 2]);
    expect(tried).toHaveLength(QUESTIONS_PER_ROUND + 2);
  });

  it("shows the most favorited of three random photos of each species", async () => {
    const favorites = [sighting(1, 1, true, 0), sighting(2, 1, true, 5), sighting(3, 1, true, 1)];
    for (let seed = 1; seed < 20; seed += 1) {
      expect((await round(favorites, seed))[0]!.sighting.id).toBe(2);
    }
  });

  it("gives every photo a chance, not just the species' single most favorited", async () => {
    const photos = Array.from({ length: 6 }, (_, i) => sighting(i + 1, 1, true, i === 0 ? 100 : 0));
    const shown = new Set(await Promise.all(Array.from({ length: 40 }, async (_, seed) => (await round(photos, seed + 1))[0]!.sighting.id)));
    expect(shown.has(1)).toBe(true);
    expect(shown.size).toBeGreaterThan(1);
  });

  it("offers the answer among distinct choices, preferring relatives from the same order", async () => {
    for (let seed = 1; seed < 20; seed += 1) {
      const [question] = await round([sighting(1, 1)], seed);
      const names = question!.choices.map((choice) => choice.commonName);
      expect(names).toContain("Tiger");
      expect(new Set(names).size).toBe(CHOICES_PER_QUESTION);
      expect(question!.choices.every((choice) => choice.order === "Carnivora")).toBe(true);
    }
  });

  it("offers species from the same family first, so a lemur is up against other lemurs", async () => {
    const primates = [
      species(11, "Ring-tailed lemur", "Primates", "Lemuridae"),
      species(12, "Black lemur", "Primates", "Lemuridae"),
      species(13, "Crowned lemur", "Primates", "Lemuridae"),
      species(14, "Red ruffed lemur", "Primates", "Lemuridae"),
      species(15, "Silky sifaka", "Primates", "Indriidae"),
      species(16, "Drill", "Primates", "Cercopithecidae"),
      ...index,
    ];
    for (let seed = 1; seed < 20; seed += 1) {
      const [question] = await round([sighting(1, 11)], seed, { index: primates });
      expect(question!.choices.every((choice) => choice.family === "Lemuridae")).toBe(true);
    }
  });

  it("fills the rest from the same order when the family is small", async () => {
    const primates = [species(11, "Ring-tailed lemur", "Primates", "Lemuridae"), species(12, "Black lemur", "Primates", "Lemuridae"), ...index];
    for (let seed = 1; seed < 20; seed += 1) {
      const [question] = await round([sighting(1, 11)], seed, { index: primates });
      const families = question!.choices.map((choice) => choice.family);
      expect(families.filter((family) => family === "Lemuridae")).toHaveLength(2);
      expect(question!.choices.every((choice) => choice.order === "Primates")).toBe(true);
    }
  });

  it("fills the choices from other orders when the order is small", async () => {
    const [question] = await round([sighting(1, 8)], 3);
    expect(question!.choices).toHaveLength(CHOICES_PER_QUESTION);
    expect(question!.choices.map((choice) => choice.commonName)).toContain("Asian elephant");
  });

  it("never offers two choices with the same name", async () => {
    const lookalikes = [...index, species(9, "Tiger"), species(10, "Lion")];
    for (let seed = 1; seed < 20; seed += 1) {
      const [question] = await round([sighting(1, 2)], seed, { index: lookalikes });
      const names = question!.choices.map((choice) => choice.commonName);
      expect(new Set(names).size).toBe(names.length);
    }
  });
});

describe("liveSightings", () => {
  const observation = (id: number, faves: number, alive: boolean): InaturalistObservation => ({
    id,
    faves_count: faves,
    annotations: [{ controlled_attribute_id: 17, controlled_value_id: alive ? 18 : 19, vote_score: 0 }],
  });
  const fromInaturalist = (id: number, inaturalistId?: number): Sighting => ({ ...sighting(id, 1), inaturalistId });

  it("keeps only sightings of live animals and carries their favorites", () => {
    const rated = liveSightings(
      [fromInaturalist(1, 11), fromInaturalist(2, 12), fromInaturalist(3, 13), fromInaturalist(4)],
      [observation(11, 4, true), observation(12, 9, false)],
    );
    expect(rated.map(({ id, faves }) => ({ id, faves }))).toEqual([{ id: 1, faves: 4 }]);
  });
});
