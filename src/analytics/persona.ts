import { Manifest } from '../data/types';
import { formatDecimal, formatInt, formatPct } from '../lib/format';
import { AdsAndPostsStats } from './ads';
import { ChannelStats } from './channels';
import { ContentStats } from './content';
import { NormalizedView } from './normalize';
import { SearchStats } from './search';
import { TimingAndGeographyStats } from './timing';
import { VolumeStats } from './volume';

export interface PersonaAxis {
  id: string;
  label: string;
  score: number; // 0..100
  evidence: string;
}

export interface ArchetypeDef {
  id: string;
  title: string;
  tagline: string;
  description: string;
  vector: [number, number, number, number, number, number]; // night, shortForm, concentration, novelty, searchIntent, diversity
}

export interface InsightItem {
  id: string;
  strength: number;
  title: string;
  summary: string;
  sectionId: string;
  evidence: string;
}

const ARCHETYPES: ArchetypeDef[] = [
  {
    id: 'night_archaeologist',
    title: 'Полуночный архивист',
    tagline: 'Ночные погружения в длинные разборы и старые видео',
    description: 'Пик внимания приходится на позднюю ночь, при этом контент подбирается осознанно и глубоко.',
    vector: [80, 20, 45, 50, 75, 70],
  },
  {
    id: 'rabbit_hole_hunter',
    title: 'Охотник за кроличьими норами',
    tagline: 'Один поисковый запрос запускает целую серию просмотров',
    description: 'Не плывёшь по течению главной страницы: вбиваешь запрос и уходишь в длинные цепочки.',
    vector: [55, 25, 35, 70, 90, 75],
  },
  {
    id: 'scroll_sprinter',
    title: 'Спринтер короткой ленты',
    tagline: 'Быстрый ритм Shorts и высокая новизна авторов',
    description: 'Динамичный поток коротких форматов с постоянным переключением между десятками новых каналов.',
    vector: [55, 85, 20, 85, 30, 65],
  },
  {
    id: 'loyal_monogamist',
    title: 'Преданный фанат',
    tagline: 'Высокая концентрация часов на избранных авторах',
    description: 'Опираешься на проверенный круг любимых каналов и пересматриваешь лучшие выпуски.',
    vector: [40, 20, 85, 25, 50, 40],
  },
  {
    id: 'nomad_explorer',
    title: 'Кочевник часовых поясов',
    tagline: 'Разнообразные жанры и постоянное открытие новых авторов',
    description: 'Широкий тематический спектр и высокая доля каналов вне подписок.',
    vector: [60, 35, 25, 80, 55, 90],
  },
  {
    id: 'daytime_polymath',
    title: 'Дневной энциклопедист',
    tagline: 'Лонгриды, лекции и системное изучение тем днём',
    description: 'Стабильный дневной ритм, фокус на длинных форматах и минимальная зависимость от Shorts.',
    vector: [20, 15, 40, 55, 65, 85],
  },
  {
    id: 'algorithm_surfer',
    title: 'Сёрфер рекомендаций',
    tagline: 'Широкая лента открытий без жёсткой привязки к подпискам',
    description: 'Доверяешь ленте и открываешь сотни новых каналов, редко возвращаясь к старым подпискам.',
    vector: [50, 45, 20, 85, 25, 70],
  },
  {
    id: 'balanced_curator',
    title: 'Осознанный куратор',
    tagline: 'Баланс длинных выпусков, поиска и проверенных авторов',
    description: 'Умеренный ритм без крайностей: сочетание подписок, целевого поиска и тематического баланса.',
    vector: [45, 35, 50, 55, 60, 75],
  },
];

function clamp100(x: number): number {
  return Math.max(0, Math.min(100, Math.round(x)));
}

export function computePersonaAndInsights(params: {
  view: NormalizedView;
  manifest: Manifest;
  volume: VolumeStats;
  timing: TimingAndGeographyStats;
  channels: ChannelStats;
  content: ContentStats;
  search: SearchStats;
  ads: AdsAndPostsStats;
}): {
  persona: { axes: PersonaAxis[]; archetype: ArchetypeDef };
  insights: InsightItem[];
} {
  const { view, manifest, volume, timing, channels, content, search, ads } = params;

  const nightScore = clamp100((timing.nightShare / 0.22) * 100);
  const shortsShare = volume.views > 0 ? volume.shortsViews / volume.views : 0;
  const shortScore = clamp100((shortsShare / 0.65) * 100);
  const concScore = clamp100((Math.sqrt(channels.hhi) / 35) * 100);
  const novBase =
    typeof view.filters.scope === 'number'
      ? channels.noveltyRate
      : channels.subscriptionsAudit.unsubscribedChannelPct;
  const noveltyScore = clamp100(novBase * 100);
  const searchScore = clamp100((Math.max(search.intentShareOfSessions, search.totalSearches / Math.max(1, timing.sessions.length * 1.5))) * 100);

  // Shannon diversity entropy across active clusters
  let entropy = 0;
  const activeTopics = content.topics.filter((t) => t.views > 0);
  if (activeTopics.length > 1) {
    const totalT = activeTopics.reduce((s, t) => s + t.views, 0);
    for (const t of activeTopics) {
      const p = t.views / totalT;
      if (p > 0) entropy -= p * Math.log2(p);
    }
    entropy = entropy / Math.log2(manifest.topicClusters.length);
  }
  const diversityScore = clamp100(entropy * 115);

  const axes: PersonaAxis[] = [
    {
      id: 'night',
      label: 'Ночная активность',
      score: nightScore,
      evidence: `${formatPct(timing.nightShare)} просмотров в 00:00–05:00`,
    },
    {
      id: 'shortForm',
      label: 'Короткий формат',
      score: shortScore,
      evidence: `${formatPct(shortsShare)} просмотров — Shorts`,
    },
    {
      id: 'concentration',
      label: 'Концентрация (HHI)',
      score: concScore,
      evidence: `Индекс HHI = ${formatInt(channels.hhi)}`,
    },
    {
      id: 'novelty',
      label: 'Новизна авторов',
      score: noveltyScore,
      evidence: `${formatPct(novBase)} доля новых/внешних каналов`,
    },
    {
      id: 'searchIntent',
      label: 'Осознанный поиск',
      score: searchScore,
      evidence: `${formatInt(search.totalSearches)} запросов (${formatPct(search.conversionRate15m)} в просмотр)`,
    },
    {
      id: 'diversity',
      label: 'Жанровое разнообразие',
      score: diversityScore,
      evidence: `${activeTopics.length} активных тематических кластеров`,
    },
  ];

  const curVec = axes.map((a) => a.score);
  let bestArch = ARCHETYPES[0];
  let bestDist = Infinity;
  for (const arch of ARCHETYPES) {
    let dist = 0;
    for (let i = 0; i < 6; i++) dist += Math.abs(curVec[i] - arch.vector[i]);
    if (dist < bestDist) {
      bestDist = dist;
      bestArch = arch;
    }
  }

  // Deterministic Insight Engine
  const insights: InsightItem[] = [];

  if (volume.deltaVsPrevDailyPct !== null && Math.abs(volume.deltaVsPrevDailyPct) >= 0.3) {
    const ratio = volume.deltaVsPrevDailyPct < 0 ? 1 / (1 + volume.deltaVsPrevDailyPct) : 1 + volume.deltaVsPrevDailyPct;
    const dir = volume.deltaVsPrevDailyPct < 0 ? 'снизилась в' : 'выросла в';
    insights.push({
      id: 'delta_activity',
      strength: Math.min(100, Math.abs(volume.deltaVsPrevDailyPct) * 100),
      title: volume.deltaVsPrevDailyPct < 0 ? 'Год резкого замедления' : 'Резкий скачок активности',
      summary: `Дневная интенсивность просмотров ${dir} ${formatDecimal(ratio, 1)} раза относительно прошлого года (${formatDecimal(volume.viewsPerPeriodDay, 1)}/день).`,
      sectionId: 'section-hero',
      evidence: `Δ к предыдущему году (с учётом неполных лет): ${formatPct(volume.deltaVsPrevDailyPct)}`,
    });
  }

  if (volume.longestStreakDays >= 30) {
    insights.push({
      id: 'long_streak',
      strength: Math.min(98, 40 + volume.longestStreakDays / 10),
      title: `Серия ${formatInt(volume.longestStreakDays)} дней подряд`,
      summary: `Непрерывная полоса ежедневного YouTube с ${volume.longestStreakStartDay ?? '—'} по ${volume.longestStreakEndDay ?? '—'} (макс. пауза — ${volume.maxPauseDays} дн.).`,
      sectionId: 'section-calendar',
      evidence: `Подряд активных локальных дней: ${volume.longestStreakDays}`,
    });
  }

  if (timing.peakDay && timing.dailyList.length >= 5) {
    const sortedDaily = [...timing.dailyList].sort((a, b) => a.views - b.views);
    const med = sortedDaily[sortedDaily.length >> 1].views;
    const mult = med > 0 ? timing.peakDay.views / med : 1;
    if (mult >= 2.5) {
      insights.push({
        id: 'peak_day',
        strength: Math.min(95, 35 + mult * 5),
        title: `День-пик: ${formatInt(timing.peakDay.views)} видео`,
        summary: `${timing.peakDay.day} — в ${formatDecimal(mult, 1)} раза выше медианного дня (${formatInt(med)} видео).`,
        sectionId: 'section-calendar',
        evidence: `Максимум за сутки: ${timing.peakDay.views} при медиане ${med}`,
      });
    }
  }

  if (timing.geography.tzSwitches >= 1) {
    const offsetLabels = timing.geography.byOffset.map((o) => o.label).join(' ↔ ');
    insights.push({
      id: 'tz_geography',
      strength: Math.min(92, 45 + timing.geography.tzSwitches * 2),
      title: `География поясов: ${timing.geography.tzSwitches} смен`,
      summary: `Собрано по динамическому таймлайну часовых поясов (${offsetLabels}).`,
      sectionId: 'section-geography',
      evidence: `Поясов в выборке: ${timing.geography.byOffset.map((o) => `${o.label} (${formatInt(o.views)})`).join(', ')}`,
    });
  }

  if (channels.subscriptionsAudit.totalSubscriptions > 0 && channels.subscriptionsAudit.unsubscribedChannelPct >= 0.5) {
    insights.push({
      id: 'subs_paradox',
      strength: Math.round(channels.subscriptionsAudit.unsubscribedChannelPct * 90),
      title: 'Парадокс подписок',
      summary: `${formatPct(channels.subscriptionsAudit.unsubscribedChannelPct)} просмотренных каналов (${formatInt(channels.subscriptionsAudit.unsubscribedChannelsCount)}) не входят в твои подписки.`,
      sectionId: 'section-subscriptions',
      evidence: `Активных подписок в периоде: ${channels.subscriptionsAudit.activeSubsCount} из ${channels.subscriptionsAudit.totalSubscriptions}`,
    });
  }

  if (timing.nightShare >= 0.1) {
    insights.push({
      id: 'night_owl',
      strength: Math.round(timing.nightShare * 300),
      title: 'Ночной дозор',
      summary: `${formatPct(timing.nightShare)} всех просмотров пришлось на период с 00:00 до 05:00 по местному времени.`,
      sectionId: 'section-rhythm',
      evidence: `Прайм-час: ${timing.primeHour}:00`,
    });
  }

  if (ads.adsPer100Views >= 3) {
    insights.push({
      id: 'ads_heavy',
      strength: Math.min(88, 30 + ads.adsPer100Views * 3),
      title: 'Эра рекламы',
      summary: `На каждые 100 видео приходилось ${formatDecimal(ads.adsPer100Views, 1)} рекламных вставок (${formatInt(ads.totalAds)} всего, CTR ${formatPct(ads.ctr, 2)}).`,
      sectionId: 'section-ads',
      evidence: `Импрессий: ${ads.totalAds}, кликов: ${ads.totalClicks}`,
    });
  }

  if (channels.comfortVideos.length > 0 && channels.comfortVideos[0].views >= 4) {
    const topV = channels.comfortVideos[0];
    insights.push({
      id: 'rewatch_obsession',
      strength: Math.min(86, 30 + topV.views * 5),
      title: `Комфорт-видео: ${topV.views} повторов`,
      summary: `Ролик «${topV.title}» (${topV.channelTitle ?? 'без канала'}) открывался ${topV.views} раз.`,
      sectionId: 'section-channels',
      evidence: `Всего пересмотренных видео (2+ раза): ${channels.comfortVideos.length}`,
    });
  }

  if (channels.shyFans.length > 0) {
    const sf = channels.shyFans[0];
    insights.push({
      id: 'shy_fan',
      strength: 65 + Math.min(20, sf.searchHits),
      title: `Застенчивый фанат: ${sf.title}`,
      summary: `Искал канал «${sf.title}» ${sf.searchHits} раз(а) и посмотрел ${sf.views} видео, но так и не подписался.`,
      sectionId: 'section-subscriptions',
      evidence: `Таких каналов найдено: ${channels.shyFans.length}`,
    });
  }

  if (content.archaeology.medianLagDays !== null && content.archaeology.medianLagDays > 250) {
    insights.push({
      id: 'archaeology',
      strength: Math.min(82, 35 + content.archaeology.medianLagDays / 15),
      title: 'Археология контента',
      summary: `Медианный возраст видео на момент просмотра — ${formatInt(content.archaeology.medianLagDays)} дней (${formatPct(content.archaeology.olderThan1YearPct)} старше года).`,
      sectionId: 'section-content',
      evidence: `Старше 5 лет: ${formatPct(content.archaeology.olderThan5YearsPct)}`,
    });
  }

  if (volume.unavailablePct >= 0.05) {
    insights.push({
      id: 'deleted_videos',
      strength: 55 + Math.round(volume.unavailablePct * 100),
      title: 'То, чего больше нет',
      summary: `${formatInt(volume.unavailableCount)} просмотров (${formatPct(volume.unavailablePct)}) ведут на удалённые или скрытые ролики.`,
      sectionId: 'section-deleted',
      evidence: `ID сохранены в выгрузке без названий`,
    });
  }

  insights.sort((a, b) => b.strength - a.strength);

  return {
    persona: { axes, archetype: bestArch },
    insights,
  };
}
