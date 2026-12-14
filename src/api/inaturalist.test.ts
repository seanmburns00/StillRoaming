import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchObservations, IDS_PER_REQUEST, isLiveAnimal, observationId, type InaturalistObservation } from "./inaturalist";

const ALIVE = { controlled_attribute_id: 17, controlled_value_id: 18, vote_score: 0 };
const DEAD = { controlled_attribute_id: 17, controlled_value_id: 19, vote_score: 0 };
const ORGANISM = { controlled_attribute_id: 22, controlled_value_id: 24, vote_score: 0 };
const TRACK = { controlled_attribute_id: 22, controlled_value_id: 26, vote_score: 0 };

const observation = (annotations?: InaturalistObservation["annotations"]): InaturalistObservation => ({ id: 1, faves_count: 0, annotations });

describe("isLiveAnimal", () => {
  it("accepts an observation tagged alive", () => {
    expect(isLiveAnimal(observation([ALIVE]))).toBe(true);
    expect(isLiveAnimal(observation([ALIVE, ORGANISM]))).toBe(true);
  });

  it("rejects an observation nobody has tagged, since it could be anything", () => {
    expect(isLiveAnimal(observation())).toBe(false);
    expect(isLiveAnimal(observation([]))).toBe(false);
  });

  it("rejects dead animals", () => {
    expect(isLiveAnimal(observation([DEAD]))).toBe(false);
  });

  it("rejects tracks, scat and other signs even when tagged alive", () => {
    expect(isLiveAnimal(observation([ALIVE, TRACK]))).toBe(false);
    expect(isLiveAnimal(observation([ALIVE, ORGANISM, TRACK]))).toBe(false);
  });

  it("ignores tags the community has voted down", () => {
    expect(isLiveAnimal(observation([{ ...ALIVE, vote_score: -1 }]))).toBe(false);
    expect(isLiveAnimal(observation([ALIVE, { ...TRACK, vote_score: -2 }]))).toBe(true);
  });
});

describe("observationId", () => {
  it("reads the observation id from an iNaturalist occurrence id", () => {
    expect(observationId("https://www.inaturalist.org/observations/415044513")).toBe(415044513);
    expect(observationId("http://www.inaturalist.org/observations/7")).toBe(7);
  });

  it("has none for other sources", () => {
    expect(observationId(undefined)).toBeUndefined();
    expect(observationId("urn:catalog:MVZ:Mamm:12345")).toBeUndefined();
    expect(observationId("https://example.org/observations/415044513")).toBeUndefined();
  });
});

describe("fetchObservations", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("asks for observations in batches and returns them all", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const ids = new URL(url).searchParams.get("id")!.split(",").map(Number);
      return new Response(JSON.stringify({ results: ids.map((id) => ({ id, faves_count: 0 })) }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const ids = Array.from({ length: IDS_PER_REQUEST + 1 }, (_, i) => i + 1);

    const observations = await fetchObservations(ids);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(observations.map((entry) => entry.id)).toEqual(ids);
  });

  it("makes no request when there is nothing to look up", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await fetchObservations([])).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
