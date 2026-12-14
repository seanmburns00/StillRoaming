import { getJson } from "./http";

export const INATURALIST_API_URL = "https://api.inaturalist.org/v1";
export const IDS_PER_REQUEST = 200;
const ALIVE_OR_DEAD = 17;
const ALIVE = 18;
const EVIDENCE_OF_PRESENCE = 22;
const ORGANISM = 24;

interface Annotation {
  controlled_attribute_id: number;
  controlled_value_id: number;
  vote_score: number;
}

export interface InaturalistObservation {
  id: number;
  faves_count: number;
  annotations?: Annotation[];
}

export async function fetchObservations(ids: number[]): Promise<InaturalistObservation[]> {
  const observations: InaturalistObservation[] = [];
  for (let start = 0; start < ids.length; start += IDS_PER_REQUEST) {
    const batch = ids.slice(start, start + IDS_PER_REQUEST);
    const { results } = await getJson<{ results: InaturalistObservation[] }>(
      `${INATURALIST_API_URL}/observations?id=${batch.join(",")}&per_page=${IDS_PER_REQUEST}`,
    );
    observations.push(...results);
  }
  return observations;
}

export function isLiveAnimal({ annotations = [] }: InaturalistObservation): boolean {
  const agreed = annotations.filter((annotation) => annotation.vote_score >= 0);
  const evidence = agreed.filter((annotation) => annotation.controlled_attribute_id === EVIDENCE_OF_PRESENCE);
  return (
    agreed.some((annotation) => annotation.controlled_attribute_id === ALIVE_OR_DEAD && annotation.controlled_value_id === ALIVE) &&
    evidence.every((annotation) => annotation.controlled_value_id === ORGANISM)
  );
}

export function observationId(occurrenceId: string | undefined): number | undefined {
  const match = occurrenceId?.match(/^https?:\/\/www\.inaturalist\.org\/observations\/(\d+)$/);
  return match ? Number(match[1]) : undefined;
}
