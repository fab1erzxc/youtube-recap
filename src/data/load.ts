import { Manifest, ManifestSchema, YearChunk, YearChunkSchema, AiInsightsPayload } from './types';

let manifestCache: Manifest | null = null;
const yearChunkCache = new Map<number, YearChunk>();

export async function fetchManifest(): Promise<Manifest> {
  if (manifestCache) return manifestCache;
  const res = await fetch('/data/manifest.json');
  if (!res.ok) {
    throw new Error(`Не удалось загрузить manifest.json (HTTP ${res.status})`);
  }
  const parsed = ManifestSchema.parse(await res.json());
  manifestCache = parsed;
  return parsed;
}

export async function fetchYearChunk(year: number): Promise<YearChunk> {
  const existing = yearChunkCache.get(year);
  if (existing) return existing;
  const res = await fetch(`/data/years/${year}.json`);
  if (!res.ok) {
    throw new Error(`Не удалось загрузить данные за ${year} год (HTTP ${res.status})`);
  }
  const parsed = YearChunkSchema.parse(await res.json());
  yearChunkCache.set(year, parsed);
  return parsed;
}

export async function fetchYears(years: number[]): Promise<Map<number, YearChunk>> {
  const entries = await Promise.all(years.map(async (y) => [y, await fetchYearChunk(y)] as const));
  return new Map(entries);
}

export async function fetchAiInsights(): Promise<AiInsightsPayload | null> {
  try {
    const res = await fetch('/data/ai-insights.json');
    if (!res.ok) return null;
    return (await res.json()) as AiInsightsPayload;
  } catch {
    return null;
  }
}

export function clearDataCache(): void {
  manifestCache = null;
  yearChunkCache.clear();
}
