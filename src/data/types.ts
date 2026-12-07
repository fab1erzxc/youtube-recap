import { z } from 'zod';

export const TzIntervalSchema = z.object({
  fromDay: z.string(),
  toDay: z.string(),
  offsetMin: z.number(),
  status: z.enum(['measured', 'user_reported', 'assumed']),
  label: z.string(),
});

export const YearMetaSchema = z.object({
  year: z.number(),
  partial: z.boolean(),
  firstDay: z.string(),
  lastDay: z.string(),
  activeDays: z.number(),
  daysInPeriod: z.number(),
  eventCount: z.number(),
  musicEventCount: z.number(),
  postCount: z.number(),
  adCount: z.number(),
  pageClickCount: z.number(),
  searchCount: z.number(),
});

export const ManifestSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string(),
  hasApiEnrichment: z.boolean(),
  totals: z.record(z.unknown()),
  coverageByYear: z.record(
    z.object({
      resolved: z.number(),
      unavailable: z.number(),
      apiOk: z.number(),
      total: z.number(),
    }),
  ),
  tzTimeline: z.array(TzIntervalSchema),
  categories: z.record(z.object({ ru: z.string(), en: z.string() })),
  topicClusters: z.array(
    z.object({
      id: z.string(),
      labelRu: z.string(),
      color: z.string(),
    }),
  ),
  watchModelConfig: z.object({
    sessionGapSec: z.number(),
    quickSkipMaxSec: z.number(),
    shortLoopMultiplier: z.number(),
    unknownDurationCapSec: z.number(),
    sessionEndShortThresholdSec: z.number(),
    sessionEndNormalFactor: z.number(),
    sessionEndLongFactor: z.number(),
    sessionEndLongCapSec: z.number(),
  }),
  years: z.array(YearMetaSchema),
});

export const ChannelTupleSchema = z.tuple([
  z.string(),
  z.string(),
  z.number().nullable(),
  z.string().nullable(),
  z.string().nullable(),
  z.number().nullable(),
  z.union([z.literal(0), z.literal(1)]),
]);

export const VideoTupleSchema = z.tuple([
  z.string(),
  z.string().nullable(),
  z.number().nullable(),
  z.number().nullable(),
  z.number(),
  z.string().nullable(),
  z.number(),
  z.string(),
  z.number().nullable(),
  z.number().nullable(),
  z.number(),
]);

export const EventTupleSchema = z.tuple([
  z.number(),
  z.number(),
  z.union([z.literal(0), z.literal(1)]),
  z.number(),
  z.number(),
  z.number(),
]);

export const YearChunkSchema = z.object({
  year: z.number(),
  channels: z.array(ChannelTupleSchema),
  videos: z.array(VideoTupleSchema),
  events: z.array(EventTupleSchema),
  posts: z.array(z.tuple([z.number(), z.number().nullable(), z.string()])),
  ads: z.array(z.number()),
  pageClicks: z.array(z.tuple([z.number(), z.string().nullable(), z.string().nullable()])),
  searches: z.array(z.tuple([z.number(), z.string(), z.union([z.literal(0), z.literal(1)])])),
});

export type TzInterval = z.infer<typeof TzIntervalSchema>;
export type YearMeta = z.infer<typeof YearMetaSchema>;
export type Manifest = z.infer<typeof ManifestSchema>;
export type ChannelTuple = z.infer<typeof ChannelTupleSchema>;
export type VideoTuple = z.infer<typeof VideoTupleSchema>;
export type EventTuple = z.infer<typeof EventTupleSchema>;
export type YearChunk = z.infer<typeof YearChunkSchema>;

export const FLAG_IS_SHORT = 1;
export const FLAG_IS_VERIFIED_SHORT = 2;
export const FLAG_IS_LIVE_OR_VOD = 4;
export const FLAG_UNAVAILABLE = 8;
export const FLAG_API_OK = 16;

export type ScopeMode = 'all' | number;
export type TzMode = 'measured' | 'fixed:+2' | 'fixed:+3' | 'fixed:+5' | 'fixed:UTC';
export type ShortsMode = 'all' | 'exclude' | 'only';
export type PlatformMode = 'all' | 'youtube' | 'music';
export type WatchMetricMode = 'smart' | 'raw';

export interface FilterState {
  scope: ScopeMode;
  tzMode: TzMode;
  shortsMode: ShortsMode;
  platformMode: PlatformMode;
  watchMetricMode: WatchMetricMode;
}

export interface AiInsightsPayload {
  generatedAt: string;
  model: string;
  scope: string;
  headline: string;
  summary: string;
  chapters: Array<{ title: string; body: string }>;
  predictions: string[];
}
