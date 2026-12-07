import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const TzIntervalSchema = z.object({
  fromDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  toDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  offsetMin: z.number().int(),
  status: z.enum(['measured', 'user_reported', 'assumed']),
  label: z.string().min(1),
});

const YearMetaSchema = z.object({
  year: z.number().int().min(2005).max(2100),
  partial: z.boolean(),
  firstDay: z.string(),
  lastDay: z.string(),
  activeDays: z.number().int().nonnegative(),
  daysInPeriod: z.number().int().positive(),
  eventCount: z.number().int().nonnegative(),
  musicEventCount: z.number().int().nonnegative(),
  postCount: z.number().int().nonnegative(),
  adCount: z.number().int().nonnegative(),
  pageClickCount: z.number().int().nonnegative(),
  searchCount: z.number().int().nonnegative(),
});

const ManifestSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string(),
  hasApiEnrichment: z.boolean(),
  totals: z.record(z.unknown()),
  coverageByYear: z.record(
    z.object({
      resolved: z.number().int().nonnegative(),
      unavailable: z.number().int().nonnegative(),
      apiOk: z.number().int().nonnegative(),
      total: z.number().int().nonnegative(),
    }),
  ),
  tzTimeline: z.array(TzIntervalSchema).min(1),
  categories: z.record(z.object({ ru: z.string(), en: z.string() })),
  topicClusters: z.array(
    z.object({
      id: z.string(),
      labelRu: z.string(),
      color: z.string(),
    }),
  ),
  watchModelConfig: z.object({
    sessionGapSec: z.number().int().positive(),
    quickSkipMaxSec: z.number().int().nonnegative(),
    shortLoopMultiplier: z.number().positive(),
    unknownDurationCapSec: z.number().int().positive(),
    sessionEndShortThresholdSec: z.number().int().positive(),
    sessionEndNormalFactor: z.number().positive(),
    sessionEndLongFactor: z.number().positive(),
    sessionEndLongCapSec: z.number().int().positive(),
  }),
  years: z.array(YearMetaSchema).min(1),
});

const ChannelTupleSchema = z.tuple([
  z.string().min(1),
  z.string(),
  z.number().int().nullable(),
  z.string().nullable(),
  z.string().nullable(),
  z.number().int().nullable(),
  z.union([z.literal(0), z.literal(1)]),
]);

const VideoTupleSchema = z.tuple([
  z.string().min(1),
  z.string().nullable(),
  z.number().int().nonnegative().nullable(),
  z.number().int().nonnegative().nullable(),
  z.number().int().nonnegative(),
  z.string().nullable(),
  z.number().int().nonnegative(),
  z.string(),
  z.number().int().nullable(),
  z.number().int().nonnegative().nullable(),
  z.number().int().nonnegative(),
]);

const EventTupleSchema = z.tuple([
  z.number().int().positive(),
  z.number().int().nonnegative(),
  z.union([z.literal(0), z.literal(1)]),
  z.number().int().nonnegative(),
  z.number().int().nonnegative(),
  z.number().int().min(0).max(4),
]);

const YearChunkSchema = z.object({
  year: z.number().int(),
  channels: z.array(ChannelTupleSchema),
  videos: z.array(VideoTupleSchema),
  events: z.array(EventTupleSchema),
  posts: z.array(z.tuple([z.number().int().positive(), z.number().int().nonnegative().nullable(), z.string()])),
  ads: z.array(z.number().int().positive()),
  pageClicks: z.array(z.tuple([z.number().int().positive(), z.string().nullable(), z.string().nullable()])),
  searches: z.array(z.tuple([z.number().int().positive(), z.string(), z.union([z.literal(0), z.literal(1)])])),
});

const dataDir = path.join(process.cwd(), 'public', 'data');
const manifestPath = path.join(dataDir, 'manifest.json');

if (!fs.existsSync(manifestPath)) {
  console.error(`ERROR: Missing ${manifestPath}. Run \`pnpm recap\` first.`);
  process.exit(1);
}

const manifest = ManifestSchema.parse(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));
const clusterCount = manifest.topicClusters.length;

let totalBytes = fs.statSync(manifestPath).size;
for (const ym of manifest.years) {
  const chunkPath = path.join(dataDir, 'years', `${ym.year}.json`);
  if (!fs.existsSync(chunkPath)) {
    console.error(`ERROR: Missing chunk ${chunkPath}`);
    process.exit(1);
  }
  totalBytes += fs.statSync(chunkPath).size;
  const chunk = YearChunkSchema.parse(JSON.parse(fs.readFileSync(chunkPath, 'utf8')));

  if (chunk.year !== ym.year) throw new Error(`Year mismatch in ${chunkPath}`);
  if (chunk.events.length !== ym.eventCount) throw new Error(`Event count mismatch for ${ym.year}`);

  for (const v of chunk.videos) {
    if (v[2] !== null && v[2] >= chunk.channels.length) throw new Error(`video channelIdx out of bounds in ${ym.year}`);
    if (v[6] >= clusterCount) throw new Error(`video topicClusterId out of bounds in ${ym.year}`);
  }
  for (const e of chunk.events) {
    if (e[1] >= chunk.videos.length) throw new Error(`event videoIdx out of bounds in ${ym.year}`);
  }
  for (const p of chunk.posts) {
    if (p[1] !== null && p[1] >= chunk.channels.length) throw new Error(`post channelIdx out of bounds in ${ym.year}`);
  }
}

console.log(
  `Data validation passed: ${manifest.years.length} year chunks, total ${(totalBytes / 1024 / 1024).toFixed(2)} MB raw JSON.`,
);
