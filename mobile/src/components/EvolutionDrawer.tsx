import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  Box,
  CalendarCheck,
  Cat,
  Check,
  CheckCircle2,
  ChevronRight,
  CloudLightning,
  Code2,
  Compass,
  Cookie,
  Copy,
  Crown,
  Flame,
  FlaskConical,
  Gauge,
  Heart,
  Layers,
  Lock,
  MessageCircle,
  MessageSquareText,
  Mic,
  Play,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Star,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  normalizePermissions,
  type MossProfile,
  type VoiceOption,
} from '../types';
import {
  POOP_COOL_STAGES,
  getStageSpec,
  type CareInteractionType,
  type EvolutionAchievement,
  type EvolutionStageLevel,
  type EvolutionState,
  type EvolutionTimelineItem,
  type QuotaSummary,
  type SandboxSnapshot,
  type SpeciesCatalogEntry,
  type SpeciesId,
} from '../core/evolutionTypes';

export interface EvolutionDrawerProps {
  profile: MossProfile;
  evolution: EvolutionState;
  effectiveStageLevel: EvolutionStageLevel;
  voices: VoiceOption[];
  stageActions: Array<{ id: string; label: string; category: string }>;
  activeActionLabel?: string;
  sandboxSnapshots: SandboxSnapshot[];
  activeSandboxId: string | null;
  lastSandboxError?: string | null;
  customGlbUrl?: string | null;
  speciesCatalog?: SpeciesCatalogEntry[];
  quota?: QuotaSummary | null;
  onCareInteract?: (type: CareInteractionType) => Promise<void> | void;
  careBusy?: boolean;
  onClose: () => void;
  onChangeProfile: (next: MossProfile) => void;
  onPreviewStage: (level: EvolutionStageLevel | null) => void;
  onTriggerEvolutionDemo: (targetLevel: EvolutionStageLevel) => void;
  onPlayAction: (actionId: string) => void;
  onPlayRandomCombo: () => void;
  onSelectSandbox: (versionId: string | null) => void;
  onRollbackSandbox: () => void;
  onRequestSandboxRepair: () => void;
  onTestSandboxCrash: () => void;
  onOpenFullSettings: () => void;
  onResetHatch: () => void;
  onReplayGuide?: () => void;
  onSelectSpecies?: (speciesId: SpeciesId) => void;
  onOpenHistory?: () => void;
  onStartQuickFocus?: () => void;
}

type DrawerTabId = 'evolution' | 'actions' | 'sandbox' | 'quick';
type TileTone = 'cyan' | 'blue' | 'coral' | 'amber' | 'neutral';
type EvolutionWithPreviewExpiry = EvolutionState & { previewExpiresAt?: number | null };

const EVOLUTION_PROGRESSION_HINT =
  'Lv.1→2: 300 XP · Lv.2→3: 900 XP · Lv.3→4: 3300 XP · Lv.4→5: 17700 XP';

const TONE_MAP: Record<TileTone, { color: string; bg: string; border: string }> = {
  cyan: {
    color: 'var(--moss-accent, #67e8f9)',
    bg: 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))',
    border: 'var(--moss-card-border, rgba(103, 232, 249, 0.18))',
  },
  blue: {
    color: '#3b82f6',
    bg: 'rgba(59, 130, 246, 0.12)',
    border: 'rgba(59, 130, 246, 0.22)',
  },
  coral: {
    color: '#f43f5e',
    bg: 'rgba(244, 63, 94, 0.12)',
    border: 'rgba(244, 63, 94, 0.22)',
  },
  amber: {
    color: '#d97706',
    bg: 'rgba(245, 158, 11, 0.13)',
    border: 'rgba(245, 158, 11, 0.24)',
  },
  neutral: {
    color: 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
    bg: 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
    border: 'var(--moss-card-border, rgba(255, 255, 255, 0.08))',
  },
};

const TABS: Array<{
  id: DrawerTabId;
  label: string;
  Icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
}> = [
  { id: 'evolution', label: '图鉴', Icon: Sparkles },
  { id: 'actions', label: '动作', Icon: Activity },
  { id: 'sandbox', label: '工坊', Icon: Code2 },
  { id: 'quick', label: '设置', Icon: SlidersHorizontal },
];

const SANDBOX_PROMPT_EXAMPLES = [
  '给我头上加个会旋转的赛博皇冠',
  '给我周围加一圈随说话律动的霓虹星环',
  '给舞台右下角加个极简透明时钟挂件',
  '把背景改成深空流星雨粒子特效',
];

const CATEGORY_LABELS: Record<string, string> = {
  all: '全部',
  idle: '待机',
  playful: '才艺',
  work: '演出',
  emotion: '情绪',
  speak: '交互',
  daily: '日常',
  social: '社交',
  listen: '倾听',
  mobile: '专属',
};

interface AchievementDisplaySlot {
  id: string;
  title: string;
  desc: string;
  icon: string;
  unlocked: boolean;
  unlockedAt?: number;
}

const DEFAULT_ACHIEVEMENT_CATALOG: ReadonlyArray<{
  id: string;
  title: string;
  desc: string;
  icon: string;
}> = [
  { id: 'first_hatch', title: '破壳初见', desc: '唤醒你的第一只电子生命', icon: 'sparkles' },
  { id: 'first_chat', title: '初次对话', desc: '完成首次语音或文字交流', icon: 'chat' },
  { id: 'pet_lover', title: '贴贴达人', desc: '累计抚摸互动达到 5 次', icon: 'heart' },
  { id: 'snack_master', title: '零食投喂官', desc: '累计投喂零食达到 5 次', icon: 'cookie' },
  { id: 'streak_3', title: '三日相守', desc: '连续每日打卡达到 3 天', icon: 'flame' },
  { id: 'task_helper', title: '靠谱小帮手', desc: '协同完成 3 项日常待办', icon: 'check' },
  { id: 'stage_3', title: '红领巾跑腿仔', desc: '进化至 Lv.3 长手脚形态', icon: 'zap' },
  { id: 'stage_5', title: '酷拽完全体', desc: '达成 Lv.5 终极形态进化', icon: 'crown' },
];

const DEFAULT_SPECIES_CATALOG: readonly SpeciesCatalogEntry[] = [
  {
    id: 'poop_cool',
    name: '酷拽便便',
    tagline: '毒舌护主 · 5 阶段潮玩进化形态',
    comingSoon: false,
    accentColor: '#ff4757',
    previewStageCount: 5,
  },
  {
    id: 'cyber_cat',
    name: '赛博折耳猫',
    tagline: '霓虹机械耳 · 慵懒御宅毒舌搭档',
    comingSoon: false,
    accentColor: '#38e8ff',
    previewStageCount: 5,
  },
  {
    id: 'storm_cloud',
    name: '暴躁小雷云',
    tagline: '充电式静电团 · 元气炸毛气象精灵',
    comingSoon: false,
    accentColor: '#a78bfa',
    previewStageCount: 5,
  },
];

function renderAchievementIcon(iconKey: string): React.ReactNode {
  const k = (iconKey || '').toLowerCase();
  if (k.includes('heart') || k.includes('pet') || k.includes('love')) {
    return <Heart size={14} strokeWidth={1.75} />;
  }
  if (k.includes('cookie') || k.includes('feed') || k.includes('food') || k.includes('snack')) {
    return <Cookie size={14} strokeWidth={1.75} />;
  }
  if (k.includes('flame') || k.includes('streak') || k.includes('fire') || k.includes('checkin')) {
    return <Flame size={14} strokeWidth={1.75} />;
  }
  if (k.includes('chat') || k.includes('talk') || k.includes('message')) {
    return <MessageCircle size={14} strokeWidth={1.75} />;
  }
  if (k.includes('crown') || k.includes('max') || k.includes('king') || k.includes('lv5')) {
    return <Crown size={14} strokeWidth={1.75} />;
  }
  if (k.includes('check') || k.includes('task')) {
    return <CheckCircle2 size={14} strokeWidth={1.75} />;
  }
  if (k.includes('zap') || k.includes('bolt') || k.includes('evolve') || k.includes('stage')) {
    return <Zap size={14} strokeWidth={1.75} />;
  }
  if (k.includes('trophy')) {
    return <Trophy size={14} strokeWidth={1.75} />;
  }
  if (k.includes('star')) {
    return <Star size={14} strokeWidth={1.75} />;
  }
  if (k.includes('sparkle') || k.includes('hatch') || k.includes('egg')) {
    return <Sparkles size={14} strokeWidth={1.75} />;
  }
  return <Award size={14} strokeWidth={1.75} />;
}

function getAchievementTone(iconKey: string): TileTone {
  const k = (iconKey || '').toLowerCase();
  if (k.includes('heart') || k.includes('pet') || k.includes('love')) return 'coral';
  if (k.includes('flame') || k.includes('streak') || k.includes('crown') || k.includes('cookie') || k.includes('feed') || k.includes('trophy') || k.includes('star')) {
    return 'amber';
  }
  if (k.includes('chat') || k.includes('check') || k.includes('task')) return 'blue';
  return 'cyan';
}

function renderSpeciesIcon(id: string): React.ReactNode {
  const k = (id || '').toLowerCase();
  if (k.includes('cat')) return <Cat size={15} strokeWidth={1.75} />;
  if (k.includes('cloud') || k.includes('storm') || k.includes('thunder')) {
    return <CloudLightning size={15} strokeWidth={1.75} />;
  }
  if (k.includes('poop')) return <Sparkles size={15} strokeWidth={1.75} />;
  return <Box size={15} strokeWidth={1.75} />;
}

function getTimelineNodeColor(type: EvolutionTimelineItem['type']): string {
  switch (type) {
    case 'hatch':
      return '#fda4af';
    case 'evolve':
      return '#67e8f9';
    case 'achievement':
      return '#fcd34d';
    case 'checkin':
      return '#93c5fd';
    case 'milestone':
    default:
      return '#cbd5e1';
  }
}

function formatTimelineDate(ts: number): string {
  try {
    const d = new Date(ts);
    if (!Number.isFinite(d.getTime())) return '';
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    if (sameDay) return `今天 ${hh}:${mm}`;
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const da = String(d.getDate()).padStart(2, '0');
    return `${mo}-${da} ${hh}:${mm}`;
  } catch {
    return '';
  }
}

function getLocalTodayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatSnapshotTime(ts: number): string {
  try {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  } catch {
    return '';
  }
}

const groupedCardStyle: React.CSSProperties = {
  background: 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
  border: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
  borderRadius: 16,
  overflow: 'hidden',
};

const sectionHeadingStyle: React.CSSProperties = {
  fontSize: 11.5,
  fontWeight: 600,
  color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
  letterSpacing: '0.04em',
  padding: '0 4px 6px',
  marginTop: 16,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
};

const rowBaseStyle: React.CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  padding: '11px 14px',
  background: 'transparent',
  border: 'none',
  textAlign: 'left',
  color: 'var(--moss-text-primary, #f1f5f9)',
};

const rowTitleStyle: React.CSSProperties = {
  fontSize: 13.5,
  fontWeight: 500,
  color: 'var(--moss-text-primary, #f1f5f9)',
  lineHeight: 1.3,
};

const rowSubtitleStyle: React.CSSProperties = {
  fontSize: 11.5,
  color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
  lineHeight: 1.35,
  marginTop: 2,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const IconTile: React.FC<{ tone: TileTone; children: React.ReactNode }> = ({ tone, children }) => {
  const palette = TONE_MAP[tone];
  return (
    <div
      style={{
        width: 28,
        height: 28,
        borderRadius: 8,
        background: palette.bg,
        border: `0.5px solid ${palette.border}`,
        color: palette.color,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {children}
    </div>
  );
};

const InsetDivider: React.FC<{ inset?: number }> = ({ inset = 54 }) => (
  <div
    style={{
      height: 0.5,
      marginLeft: inset,
      background: 'var(--moss-divider, rgba(255, 255, 255, 0.065))',
    }}
  />
);

const StatusDot: React.FC<{ color: string; label: string }> = ({ color, label }) => (
  <span
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 5,
      fontSize: 11.5,
      fontWeight: 500,
      color: 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
      whiteSpace: 'nowrap',
      flexShrink: 0,
    }}
  >
    <span
      style={{
        width: 6,
        height: 6,
        borderRadius: '50%',
        background: color,
        flexShrink: 0,
      }}
    />
    {label}
  </span>
);

export const EvolutionDrawer: React.FC<EvolutionDrawerProps> = ({
  profile,
  evolution,
  effectiveStageLevel,
  voices,
  stageActions,
  activeActionLabel,
  sandboxSnapshots,
  activeSandboxId,
  lastSandboxError,
  customGlbUrl,
  speciesCatalog,
  quota,
  onCareInteract,
  careBusy = false,
  onClose,
  onChangeProfile,
  onPreviewStage,
  onTriggerEvolutionDemo,
  onPlayAction,
  onPlayRandomCombo,
  onSelectSandbox,
  onRollbackSandbox,
  onRequestSandboxRepair,
  onTestSandboxCrash,
  onOpenFullSettings,
  onResetHatch,
  onReplayGuide,
  onSelectSpecies,
  onOpenHistory,
  onStartQuickFocus,
}) => {
  const [activeTab, setActiveTab] = useState<DrawerTabId>('evolution');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [copiedPrompt, setCopiedPrompt] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const perms = normalizePermissions(profile.permissions);
  const effectiveSpec = getStageSpec(effectiveStageLevel);
  const realSpec = getStageSpec(evolution.stageLevel);
  const isPreviewing =
    evolution.previewStageOverride != null &&
    evolution.previewStageOverride !== evolution.stageLevel;
  const previewExpiresAt = (evolution as EvolutionWithPreviewExpiry).previewExpiresAt ?? null;
  const previewRemainingSec =
    evolution.previewStageOverride != null &&
    typeof previewExpiresAt === 'number' &&
    previewExpiresAt > nowMs
      ? Math.max(0, Math.ceil((previewExpiresAt - nowMs) / 1000))
      : 0;

  useEffect(() => {
    if (
      evolution.previewStageOverride == null ||
      typeof previewExpiresAt !== 'number' ||
      previewExpiresAt <= Date.now()
    ) {
      return;
    }
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= previewExpiresAt) {
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [evolution.previewStageOverride, previewExpiresAt]);

  const affectionVal = Math.max(0, Math.min(100, Math.round(evolution.affection ?? 60)));
  const satietyVal = Math.max(0, Math.min(100, Math.round(evolution.satiety ?? 70)));
  const streakDays = Math.max(0, Math.floor(evolution.streakDays ?? evolution.daysActive ?? 0));
  const checkedInToday = evolution.lastCheckinDate === getLocalTodayKey();

  const achievementSlots = useMemo<AchievementDisplaySlot[]>(() => {
    const unlockedList: EvolutionAchievement[] = Array.isArray(evolution.achievements)
      ? evolution.achievements
      : [];
    const byId = new Map<string, EvolutionAchievement>();
    const usedIds = new Set<string>();
    const usedTitles = new Set<string>();
    for (const item of unlockedList) {
      if (item && item.id) {
        byId.set(item.id, item);
      }
    }

    const result: AchievementDisplaySlot[] = [];
    for (const unlocked of unlockedList) {
      if (!unlocked?.id) continue;
      usedIds.add(unlocked.id);
      usedTitles.add(unlocked.title);
      result.push({
        id: unlocked.id,
        title: unlocked.title,
        desc: unlocked.desc,
        icon: unlocked.icon || 'award',
        unlocked: true,
        unlockedAt: unlocked.unlockedAt,
      });
    }

    for (const def of DEFAULT_ACHIEVEMENT_CATALOG) {
      if (result.length >= 8) break;
      if (usedIds.has(def.id) || usedTitles.has(def.title)) continue;
      const matched = byId.get(def.id);
      result.push({
        id: def.id,
        title: matched?.title ?? def.title,
        desc: matched?.desc ?? def.desc,
        icon: matched?.icon ?? def.icon,
        unlocked: Boolean(matched),
        unlockedAt: matched?.unlockedAt,
      });
    }

    return result.slice(0, Math.max(8, unlockedList.length));
  }, [evolution.achievements]);

  const unlockedAchievementCount = useMemo(
    () => achievementSlots.filter((a) => a.unlocked).length,
    [achievementSlots]
  );

  const timelineItems = useMemo<EvolutionTimelineItem[]>(() => {
    if (Array.isArray(evolution.timeline) && evolution.timeline.length > 0) {
      return [...evolution.timeline]
        .sort((a, b) => (b.at || 0) - (a.at || 0))
        .slice(0, 6);
    }
    const synthesized: EvolutionTimelineItem[] = (evolution.unlockedHistory || []).map((entry) => {
      const spec = getStageSpec(entry.level);
      return {
        id: `stage-${entry.level}-${entry.unlockedAt}`,
        type: entry.level === 1 ? 'hatch' : 'evolve',
        title: entry.level === 1 ? '破壳诞生' : `进化至 Lv.${entry.level} ${spec.title}`,
        detail: entry.level === 1 ? `初始形态 · ${spec.title}` : spec.subtitle,
        at: entry.unlockedAt,
      };
    });
    return synthesized.sort((a, b) => b.at - a.at).slice(0, 6);
  }, [evolution.timeline, evolution.unlockedHistory]);

  const resolvedSpeciesCatalog = useMemo<readonly SpeciesCatalogEntry[]>(() => {
    if (Array.isArray(speciesCatalog) && speciesCatalog.length > 0) {
      return speciesCatalog;
    }
    return DEFAULT_SPECIES_CATALOG;
  }, [speciesCatalog]);

  const unlockedSpeciesCount = useMemo(
    () => resolvedSpeciesCatalog.filter((s) => !s.comingSoon).length,
    [resolvedSpeciesCatalog]
  );

  const currentStageMinXp = realSpec.minXp;
  const nextStageXp = evolution.nextStageXp;
  const xpProgressPct = useMemo(() => {
    if (nextStageXp === null || nextStageXp <= currentStageMinXp) return 100;
    const ratio = (evolution.xp - currentStageMinXp) / (nextStageXp - currentStageMinXp);
    return Math.max(4, Math.min(100, Math.round(ratio * 100)));
  }, [evolution.xp, currentStageMinXp, nextStageXp]);

  const unlockedLevels = useMemo(() => {
    const set = new Set<number>([1, evolution.stageLevel]);
    for (const item of evolution.unlockedHistory || []) {
      set.add(item.level);
    }
    for (let lv = 1; lv <= evolution.stageLevel; lv++) {
      set.add(lv);
    }
    return set;
  }, [evolution.stageLevel, evolution.unlockedHistory]);

  const voiceLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of voices) {
      map.set(v.id, v.name);
    }
    return map;
  }, [voices]);

  const actionCategories = useMemo(() => {
    const cats = new Set<string>();
    for (const a of stageActions) {
      if (a.category) cats.add(a.category);
    }
    return ['all', ...Array.from(cats)];
  }, [stageActions]);

  const filteredActions = useMemo(() => {
    if (selectedCategory === 'all') return stageActions;
    return stageActions.filter((a) => a.category === selectedCategory);
  }, [stageActions, selectedCategory]);

  const activeSandbox = useMemo(
    () => sandboxSnapshots.find((s) => s.versionId === activeSandboxId) ?? null,
    [sandboxSnapshots, activeSandboxId]
  );

  const demoTargetLevel: EvolutionStageLevel =
    effectiveStageLevel < 5 ? ((effectiveStageLevel + 1) as EvolutionStageLevel) : 5;

  const enabledPermCount = [
    perms.micAccess,
    perms.calendarAndAlarm,
    perms.webBrowserOverlay,
    perms.appIntents,
    perms.proactiveReminders,
    perms.taskManagement,
    perms.smsDigestRead,
    perms.htmlSelfEvolution,
  ].filter(Boolean).length;

  const handleCopyPrompt = (text: string) => {
    setCopiedPrompt(text);
    try {
      navigator.clipboard?.writeText(text).catch(() => {});
    } catch {
      // Ignore clipboard unavailability
    }
    window.setTimeout(() => setCopiedPrompt((prev) => (prev === text ? null : prev)), 1800);
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet-panel"
        style={{
          maxHeight: '86%',
          display: 'flex',
          flexDirection: 'column',
          padding: '12px 16px max(18px, env(safe-area-inset-bottom))',
          background: 'var(--moss-sheet-bg, rgba(13, 16, 23, 0.95))',
          borderTop: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.12))',
          color: 'var(--moss-text-primary, #f1f5f9)',
          backdropFilter: 'blur(28px)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle */}
        <div
          style={{
            width: 36,
            height: 4,
            borderRadius: 999,
            background: 'var(--moss-btn-border, rgba(255, 255, 255, 0.18))',
            margin: '0 auto 12px',
            flexShrink: 0,
          }}
        />

        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            marginBottom: 14,
            flexShrink: 0,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h3
                style={{
                  margin: 0,
                  fontSize: 16.5,
                  fontWeight: 600,
                  color: 'var(--moss-text-primary, #f1f5f9)',
                  letterSpacing: '-0.01em',
                }}
              >
                {profile.name || 'Moss'}
              </h3>
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 500,
                  color: 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                }}
              >
                Lv.{effectiveStageLevel} · {effectiveSpec.title}
              </span>
              {isPreviewing && (
                <StatusDot
                  color="var(--moss-accent, #67e8f9)"
                  label={
                    previewRemainingSec > 0
                      ? `预览剩余 ${String(previewRemainingSec).padStart(2, '0')}s`
                      : '预览'
                  }
                />
              )}
            </div>
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                marginTop: 2,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {effectiveSpec.personalityTag} · 声线 {effectiveSpec.fixedVoice}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭生命中枢"
            style={{
              width: 30,
              height: 30,
              borderRadius: '50%',
              border: '0.5px solid var(--moss-btn-border, rgba(255, 255, 255, 0.12))',
              background: 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
              color: 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={15} strokeWidth={1.75} />
          </button>
        </div>

        {/* Quick Action Tiles Bar */}
        {(onOpenHistory || onStartQuickFocus) && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns:
                onOpenHistory && onStartQuickFocus ? 'repeat(2, minmax(0, 1fr))' : '1fr',
              gap: 8,
              marginBottom: 12,
              flexShrink: 0,
            }}
          >
            {onOpenHistory && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenHistory();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 9,
                  padding: '8px 10px',
                  borderRadius: 12,
                  background: 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
                  border: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                  color: 'var(--moss-text-primary, #f1f5f9)',
                  cursor: 'pointer',
                  textAlign: 'left',
                  minWidth: 0,
                }}
              >
                <IconTile tone="cyan">
                  <MessageSquareText size={14} strokeWidth={1.75} />
                </IconTile>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: 'var(--moss-text-primary, #f1f5f9)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    对话与记忆
                  </div>
                  <div
                    style={{
                      fontSize: 10.5,
                      color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                      marginTop: 1,
                    }}
                  >
                    历史回放 · 偏好编辑
                  </div>
                </div>
              </button>
            )}

            {onStartQuickFocus && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onStartQuickFocus();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 9,
                  padding: '8px 10px',
                  borderRadius: 12,
                  background: 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
                  border: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                  color: 'var(--moss-text-primary, #f1f5f9)',
                  cursor: 'pointer',
                  textAlign: 'left',
                  minWidth: 0,
                }}
              >
                <IconTile tone="amber">
                  <Timer size={14} strokeWidth={1.75} />
                </IconTile>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: 'var(--moss-text-primary, #f1f5f9)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    25分钟专注
                  </div>
                  <div
                    style={{
                      fontSize: 10.5,
                      color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                      marginTop: 1,
                    }}
                  >
                    番茄钟陪伴计时
                  </div>
                </div>
              </button>
            )}
          </div>
        )}

        {/* 4-Segment Control */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gap: 2,
            padding: 3,
            borderRadius: 12,
            background: 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
            border: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
            marginBottom: 14,
            flexShrink: 0,
          }}
        >
          {TABS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            const hasFaultDot = id === 'sandbox' && Boolean(lastSandboxError);
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                style={{
                  position: 'relative',
                  height: 32,
                  borderRadius: 9,
                  border: active
                    ? '0.5px solid var(--moss-accent, #67e8f9)'
                    : '0.5px solid transparent',
                  background: active
                    ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                    : 'transparent',
                  color: active
                    ? 'var(--moss-text-primary, #f1f5f9)'
                    : 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                  fontSize: 12,
                  fontWeight: active ? 600 : 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  transition: 'background 0.15s ease, color 0.15s ease',
                }}
              >
                <Icon size={13} strokeWidth={1.75} />
                <span>{label}</span>
                {hasFaultDot && (
                  <span
                    style={{
                      position: 'absolute',
                      top: 5,
                      right: 6,
                      width: 5,
                      height: 5,
                      borderRadius: '50%',
                      background: '#f43f5e',
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Scrollable Body */}
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', paddingBottom: 4 }}>
          {/* TAB 1: 图鉴 */}
          {activeTab === 'evolution' && (
            <>
              {/* Hero Stage Summary Card */}
              <div style={groupedCardStyle}>
                <div style={{ padding: '14px 14px 12px' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'baseline',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--moss-text-primary, #f1f5f9)' }}>
                      Lv.{evolution.stageLevel} · {realSpec.title}
                    </div>
                    <div
                      style={{
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: 'var(--moss-accent, #67e8f9)',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {evolution.xp} / {nextStageXp ?? 'MAX'} XP
                    </div>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))', marginTop: 3 }}>
                    {realSpec.subtitle}
                  </div>

                  {/* Clean XP Bar */}
                  <div
                    style={{
                      height: 4,
                      borderRadius: 999,
                      background: 'var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                      overflow: 'hidden',
                      marginTop: 11,
                    }}
                  >
                    <div
                      style={{
                        height: '100%',
                        width: `${xpProgressPct}%`,
                        borderRadius: 999,
                        background: 'var(--moss-accent, #67e8f9)',
                        transition: 'width 0.4s cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    />
                  </div>
                </div>

                <InsetDivider inset={0} />

                {/* 3-Column Metrics */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)' }}>
                  {[
                    { label: '相伴天数', value: `${evolution.daysActive}` },
                    { label: '互动对话', value: `${evolution.totalChats}` },
                    { label: '办成事项', value: `${evolution.totalTasksDone}` },
                  ].map((stat, idx) => (
                    <div
                      key={stat.label}
                      style={{
                        padding: '10px 8px',
                        textAlign: 'center',
                        borderLeft: idx > 0 ? '0.5px solid var(--moss-divider, rgba(255, 255, 255, 0.065))' : 'none',
                      }}
                    >
                      <div
                        style={{
                          fontSize: 14,
                          fontWeight: 600,
                          color: 'var(--moss-text-primary, #f1f5f9)',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {stat.value}
                      </div>
                      <div
                        style={{
                          fontSize: 10.5,
                          color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                          marginTop: 2,
                        }}
                      >
                        {stat.label}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Card 1: 每日互动与亲密度 */}
              <div style={sectionHeadingStyle}>
                <span>每日互动与亲密度</span>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    fontWeight: 600,
                    color: '#d97706',
                    background: 'rgba(245, 158, 11, 0.13)',
                    border: '0.5px solid rgba(245, 158, 11, 0.28)',
                    borderRadius: 999,
                    padding: '2px 8px',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  <Flame size={11} strokeWidth={2} />
                  连续打卡 {streakDays} 天
                </span>
              </div>
              <div style={groupedCardStyle}>
                <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {/* Affection Bar */}
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 5,
                      }}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          fontSize: 12,
                          fontWeight: 500,
                          color: 'var(--moss-text-primary, #f1f5f9)',
                        }}
                      >
                        <Heart size={12} strokeWidth={1.85} color="#f43f5e" />
                        亲密度
                      </span>
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: '#f43f5e',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {affectionVal} / 100
                      </span>
                    </div>
                    <div
                      style={{
                        height: 4,
                        borderRadius: 999,
                        background: 'var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          height: '100%',
                          width: `${Math.max(4, affectionVal)}%`,
                          borderRadius: 999,
                          background: '#f43f5e',
                          transition: 'width 0.35s cubic-bezier(0.22, 1, 0.36, 1)',
                        }}
                      />
                    </div>
                  </div>

                  {/* Satiety / Vitality Bar */}
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 5,
                      }}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          fontSize: 12,
                          fontWeight: 500,
                          color: 'var(--moss-text-primary, #f1f5f9)',
                        }}
                      >
                        <Zap size={12} strokeWidth={1.85} color="var(--moss-accent, #67e8f9)" />
                        活力值
                      </span>
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: 'var(--moss-accent, #67e8f9)',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {satietyVal} / 100
                      </span>
                    </div>
                    <div
                      style={{
                        height: 4,
                        borderRadius: 999,
                        background: 'var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          height: '100%',
                          width: `${Math.max(4, satietyVal)}%`,
                          borderRadius: 999,
                          background: 'var(--moss-accent, #67e8f9)',
                          transition: 'width 0.35s cubic-bezier(0.22, 1, 0.36, 1)',
                        }}
                      />
                    </div>
                  </div>
                </div>

                <InsetDivider inset={14} />

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                    gap: 8,
                    padding: '10px 12px 12px',
                  }}
                >
                  {(
                    [
                      {
                        type: 'pet' as const,
                        label: '摸摸头',
                        tone: 'coral' as TileTone,
                        Icon: Heart,
                        done: false,
                      },
                      {
                        type: 'feed' as const,
                        label: '投喂零食',
                        tone: 'amber' as TileTone,
                        Icon: Cookie,
                        done: false,
                      },
                      {
                        type: 'checkin' as const,
                        label: checkedInToday ? '今日已签' : '每日打卡',
                        tone: 'cyan' as TileTone,
                        Icon: CalendarCheck,
                        done: checkedInToday,
                      },
                    ] as const
                  ).map(({ type, label, tone, Icon, done }) => {
                    const palette = TONE_MAP[tone];
                    const disabled = careBusy || !onCareInteract;
                    return (
                      <button
                        key={type}
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          if (!disabled) {
                            void onCareInteract?.(type);
                          }
                        }}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                          padding: '10px 6px',
                          borderRadius: 12,
                          border: done
                            ? `0.5px solid ${palette.border}`
                            : '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                          background: done ? palette.bg : 'var(--moss-input-bg, rgba(255, 255, 255, 0.04))',
                          color: done ? palette.color : 'var(--moss-text-primary, #f1f5f9)',
                          opacity: careBusy ? 0.55 : 1,
                          cursor: disabled ? 'default' : 'pointer',
                          transition: 'opacity 0.15s ease, background 0.15s ease',
                        }}
                      >
                        <IconTile tone={tone}>
                          <Icon size={14} strokeWidth={1.75} />
                        </IconTile>
                        <span style={{ fontSize: 11.5, fontWeight: 500, whiteSpace: 'nowrap' }}>
                          {label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quick Stage Preview Controls */}
              <div style={sectionHeadingStyle}>
                <span>形态预览</span>
                {evolution.previewStageOverride != null && previewRemainingSec > 0 ? (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: 11,
                      fontWeight: 600,
                      color: 'var(--moss-accent, #67e8f9)',
                      background: 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))',
                      border: '0.5px solid var(--moss-accent, #67e8f9)',
                      borderRadius: 999,
                      padding: '2px 8px',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    <Timer size={11} strokeWidth={2} />
                    预览剩余 {String(previewRemainingSec).padStart(2, '0')}s
                  </span>
                ) : (
                  <span style={{ fontWeight: 500, color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))' }}>
                    高阶限时预览 1 分钟
                  </span>
                )}
              </div>
              <div style={groupedCardStyle}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(5, 1fr)',
                    gap: 6,
                    padding: '10px 12px 8px',
                  }}
                >
                  {POOP_COOL_STAGES.map((st) => {
                    const selected = effectiveStageLevel === st.level;
                    const isLockedStage = st.level > evolution.stageLevel;
                    return (
                      <button
                        key={st.level}
                        type="button"
                        onClick={() => onPreviewStage(st.level)}
                        title={isLockedStage ? `Lv.${st.level} 限时预览 1 分钟` : `Lv.${st.level} 已解锁`}
                        style={{
                          minHeight: 38,
                          padding: '4px 2px',
                          borderRadius: 9,
                          border: selected
                            ? '1px solid var(--moss-accent, #67e8f9)'
                            : '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                          background: selected
                            ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                            : 'var(--moss-input-bg, rgba(255, 255, 255, 0.04))',
                          color: selected
                            ? 'var(--moss-text-primary, #f1f5f9)'
                            : 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 1,
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                          {isLockedStage && <Lock size={9} strokeWidth={2} />}
                          Lv.{st.level}
                        </span>
                        <span
                          style={{
                            fontSize: 9,
                            fontWeight: 500,
                            color: selected
                              ? 'var(--moss-accent, #67e8f9)'
                              : 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                            lineHeight: 1.1,
                          }}
                        >
                          {isLockedStage ? '1分钟' : '已解锁'}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Progression Hint & Locked Preview Explanation */}
                <div
                  style={{
                    padding: '0 12px 10px',
                    fontSize: 10.5,
                    lineHeight: 1.5,
                    color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                  }}
                >
                  <div>未解锁高阶形态支持「限时预览 1 分钟」，到期自动回到真实等级</div>
                  <div style={{ marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
                    {EVOLUTION_PROGRESSION_HINT}
                  </div>
                </div>

                <InsetDivider inset={14} />

                <button
                  type="button"
                  style={{ ...rowBaseStyle, cursor: 'pointer' }}
                  onClick={() => {
                    onTriggerEvolutionDemo(demoTargetLevel);
                    onClose();
                  }}
                >
                  <IconTile tone="cyan">
                    <Sparkles size={15} strokeWidth={1.75} />
                  </IconTile>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={rowTitleStyle}>试看变身仪式</div>
                    <div style={rowSubtitleStyle}>演播升阶至 Lv.{demoTargetLevel} 动画</div>
                  </div>
                  <ChevronRight size={15} strokeWidth={1.75} color="var(--moss-text-muted, rgba(203, 213, 225, 0.52))" />
                </button>

                {evolution.previewStageOverride != null && (
                  <>
                    <InsetDivider />
                    <button
                      type="button"
                      style={{ ...rowBaseStyle, cursor: 'pointer' }}
                      onClick={() => onPreviewStage(null)}
                    >
                      <IconTile tone="neutral">
                        <RotateCcw size={15} strokeWidth={1.75} />
                      </IconTile>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={rowTitleStyle}>恢复真实等级</div>
                        <div style={rowSubtitleStyle}>
                          回到当前实际阶段 Lv.{evolution.stageLevel}
                          {previewRemainingSec > 0
                            ? ` · 预览剩余 ${String(previewRemainingSec).padStart(2, '0')}s`
                            : ''}
                        </div>
                      </div>
                      <ChevronRight size={15} strokeWidth={1.75} color="var(--moss-text-muted, rgba(203, 213, 225, 0.52))" />
                    </button>
                  </>
                )}
              </div>

              {/* 5-Stage Evolution Roadmap */}
              <div style={sectionHeadingStyle}>
                <span>五阶段进化路线</span>
              </div>
              <div style={groupedCardStyle}>
                {POOP_COOL_STAGES.map((stage, idx) => {
                  const unlocked = unlockedLevels.has(stage.level);
                  const isLockedStage = stage.level > evolution.stageLevel;
                  const active = effectiveStageLevel === stage.level;
                  const voiceText = voiceLabelMap.get(stage.fixedVoice) || stage.fixedVoice;
                  return (
                    <React.Fragment key={stage.code}>
                      {idx > 0 && <InsetDivider />}
                      <button
                        type="button"
                        onClick={() => onPreviewStage(stage.level)}
                        style={{
                          ...rowBaseStyle,
                          cursor: 'pointer',
                          background: active
                            ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                            : 'transparent',
                        }}
                      >
                        <IconTile tone={active ? 'cyan' : unlocked ? 'blue' : 'neutral'}>
                          <span style={{ fontSize: 11, fontWeight: 700 }}>L{stage.level}</span>
                        </IconTile>

                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={rowTitleStyle}>{stage.title}</div>
                          <div style={rowSubtitleStyle}>
                            {stage.subtitle} · {voiceText}
                          </div>
                        </div>

                        {active ? (
                          <StatusDot
                            color="var(--moss-accent, #67e8f9)"
                            label={
                              isPreviewing && previewRemainingSec > 0
                                ? `剩余 ${String(previewRemainingSec).padStart(2, '0')}s`
                                : '展示中'
                            }
                          />
                        ) : !isLockedStage ? (
                          <span
                            style={{
                              fontSize: 11.5,
                              fontWeight: 500,
                              color: 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                              flexShrink: 0,
                            }}
                          >
                            已解锁
                          </span>
                        ) : (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              fontSize: 10.5,
                              color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                              background: 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
                              border: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                              borderRadius: 999,
                              padding: '2px 7px',
                              flexShrink: 0,
                            }}
                          >
                            <Lock size={10} strokeWidth={1.75} />
                            限时预览 1 分钟
                          </span>
                        )}
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Card 2: 养成成就徽章 */}
              <div style={sectionHeadingStyle}>
                <span>养成成就徽章</span>
                <span
                  style={{
                    fontWeight: 600,
                    color: 'var(--moss-accent, #67e8f9)',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  已解锁 {unlockedAchievementCount}/{achievementSlots.length}
                </span>
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: 8,
                }}
              >
                {achievementSlots.map((badge) => {
                  const tone: TileTone = badge.unlocked
                    ? getAchievementTone(badge.icon)
                    : 'neutral';
                  return (
                    <div
                      key={badge.id}
                      style={{
                        background: badge.unlocked
                          ? 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))'
                          : 'var(--moss-input-bg, rgba(255, 255, 255, 0.04))',
                        border: badge.unlocked
                          ? '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))'
                          : '0.5px solid var(--moss-divider, rgba(255, 255, 255, 0.065))',
                        borderRadius: 14,
                        padding: '10px 10px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 9,
                        minWidth: 0,
                        opacity: badge.unlocked ? 1 : 0.62,
                      }}
                    >
                      <IconTile tone={tone}>
                        {badge.unlocked ? (
                          renderAchievementIcon(badge.icon)
                        ) : (
                          <Lock size={13} strokeWidth={1.75} />
                        )}
                      </IconTile>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 12,
                            fontWeight: 600,
                            color: badge.unlocked
                              ? 'var(--moss-text-primary, #f1f5f9)'
                              : 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {badge.title}
                        </div>
                        <div
                          style={{
                            fontSize: 10.5,
                            color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                            marginTop: 2,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {badge.desc}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Card 3: 进化历程时间轴 */}
              <div style={sectionHeadingStyle}>
                <span>进化历程时间轴</span>
                <span style={{ fontWeight: 500, color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))' }}>
                  最近 {timelineItems.length} 条
                </span>
              </div>
              <div style={groupedCardStyle}>
                {timelineItems.length === 0 ? (
                  <div
                    style={{
                      padding: '16px 14px',
                      textAlign: 'center',
                      fontSize: 12,
                      color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                    }}
                  >
                    暂无成长历程记录，和 {profile.name || 'Moss'} 互动即可留下印记
                  </div>
                ) : (
                  <div style={{ padding: '12px 14px' }}>
                    {timelineItems.map((item, idx) => {
                      const isLast = idx === timelineItems.length - 1;
                      const dotColor = getTimelineNodeColor(item.type);
                      return (
                        <div
                          key={item.id}
                          style={{
                            display: 'flex',
                            alignItems: 'stretch',
                            gap: 11,
                          }}
                        >
                          {/* Vertical Hairline Rail + Node */}
                          <div
                            style={{
                              width: 12,
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <span
                              style={{
                                width: 7,
                                height: 7,
                                borderRadius: '50%',
                                background: dotColor,
                                marginTop: 5,
                                flexShrink: 0,
                                boxShadow: `0 0 8px ${dotColor}55`,
                              }}
                            />
                            {!isLast && (
                              <span
                                style={{
                                  width: 1,
                                  flex: 1,
                                  minHeight: 18,
                                  background: 'var(--moss-divider, rgba(255, 255, 255, 0.065))',
                                  marginTop: 4,
                                  marginBottom: 2,
                                }}
                              />
                            )}
                          </div>

                          {/* Content */}
                          <div
                            style={{
                              flex: 1,
                              minWidth: 0,
                              paddingBottom: isLast ? 0 : 12,
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'baseline',
                                justifyContent: 'space-between',
                                gap: 8,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: 12.5,
                                  fontWeight: 500,
                                  color: 'var(--moss-text-primary, #f1f5f9)',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {item.title}
                              </span>
                              <span
                                style={{
                                  fontSize: 10.5,
                                  color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                                  flexShrink: 0,
                                  fontVariantNumeric: 'tabular-nums',
                                }}
                              >
                                {formatTimelineDate(item.at)}
                              </span>
                            </div>
                            {item.detail && (
                              <div
                                style={{
                                  fontSize: 11,
                                  color: 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                                  marginTop: 2,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {item.detail}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Card 4: 物种盲盒图鉴 */}
              <div style={sectionHeadingStyle}>
                <span>物种盲盒图鉴</span>
                <span
                  style={{
                    fontWeight: 500,
                    color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  已解锁 {unlockedSpeciesCount}/{resolvedSpeciesCatalog.length}
                </span>
              </div>
              <div style={groupedCardStyle}>
                {resolvedSpeciesCatalog.map((sp, idx) => {
                  const locked = Boolean(sp.comingSoon);
                  const isCurrent = !locked && sp.id === evolution.speciesId;
                  const canSwitch = !locked && !isCurrent && Boolean(onSelectSpecies);
                  const handlePickSpecies = () => {
                    if (!locked && !isCurrent && onSelectSpecies) {
                      onSelectSpecies(sp.id as SpeciesId);
                    }
                  };
                  return (
                    <React.Fragment key={sp.id}>
                      {idx > 0 && <InsetDivider />}
                      <div
                        role={canSwitch ? 'button' : undefined}
                        tabIndex={canSwitch ? 0 : undefined}
                        onClick={canSwitch ? handlePickSpecies : undefined}
                        onKeyDown={
                          canSwitch
                            ? (e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handlePickSpecies();
                                }
                              }
                            : undefined
                        }
                        style={{
                          ...rowBaseStyle,
                          opacity: locked ? 0.62 : 1,
                          background: isCurrent
                            ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                            : 'transparent',
                          cursor: canSwitch ? 'pointer' : 'default',
                        }}
                      >
                        <IconTile tone={isCurrent ? 'coral' : locked ? 'neutral' : 'cyan'}>
                          {renderSpeciesIcon(sp.id)}
                        </IconTile>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={rowTitleStyle}>{sp.name}</div>
                          <div style={rowSubtitleStyle}>
                            {sp.tagline ||
                              (locked ? '神秘盲盒物种孵化筹备中' : '专属 5 阶段潮玩电子生命')}
                          </div>
                        </div>
                        {locked ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              fontSize: 11,
                              color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                              background: 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
                              border: '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                              borderRadius: 999,
                              padding: '2px 8px',
                              flexShrink: 0,
                            }}
                          >
                            <Lock size={10} strokeWidth={1.75} />
                            即将上线
                          </span>
                        ) : isCurrent ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              fontSize: 11,
                              fontWeight: 600,
                              color: 'var(--moss-accent, #67e8f9)',
                              background: 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))',
                              border: '0.5px solid var(--moss-accent, #67e8f9)',
                              borderRadius: 999,
                              padding: '3px 9px',
                              flexShrink: 0,
                            }}
                          >
                            <span
                              style={{
                                width: 5,
                                height: 5,
                                borderRadius: '50%',
                                background: 'var(--moss-accent, #67e8f9)',
                              }}
                            />
                            使用中
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handlePickSpecies();
                            }}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 999,
                              border: '0.5px solid var(--moss-btn-border, rgba(255, 255, 255, 0.12))',
                              background: 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
                              color: 'var(--moss-text-primary, #f1f5f9)',
                              fontSize: 11,
                              fontWeight: 500,
                              cursor: onSelectSpecies ? 'pointer' : 'default',
                              flexShrink: 0,
                            }}
                          >
                            切换陪伴
                          </button>
                        )}
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Lightweight Daily Cloud Quota Strip */}
              {quota && (
                <div
                  style={{
                    ...groupedCardStyle,
                    marginTop: 10,
                  }}
                >
                  <div style={{ ...rowBaseStyle, padding: '9px 14px' }}>
                    <IconTile tone={quota.tier === 'pro' ? 'amber' : 'blue'}>
                      <Gauge size={14} strokeWidth={1.75} />
                    </IconTile>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 500,
                          color: 'var(--moss-text-primary, #f1f5f9)',
                        }}
                      >
                        今日云端额度
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                          marginTop: 1,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        对话 {quota.chatTurns}/{quota.dailyChatLimit} · 语音 {quota.ttsCalls}/
                        {quota.dailyTtsLimit}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 600,
                        letterSpacing: '0.04em',
                        color: quota.tier === 'pro' ? '#d97706' : '#3b82f6',
                        background:
                          quota.tier === 'pro'
                            ? 'rgba(245, 158, 11, 0.13)'
                            : 'rgba(59, 130, 246, 0.12)',
                        border:
                          quota.tier === 'pro'
                            ? '0.5px solid rgba(245, 158, 11, 0.28)'
                            : '0.5px solid rgba(59, 130, 246, 0.24)',
                        borderRadius: 999,
                        padding: '2px 8px',
                        flexShrink: 0,
                      }}
                    >
                      {quota.tier === 'pro' ? 'PRO' : 'FREE'}
                    </span>
                  </div>
                </div>
              )}
            </>
          )}

          {/* TAB 2: 动作 */}
          {activeTab === 'actions' && (
            <>
              <div style={groupedCardStyle}>
                <button
                  type="button"
                  style={{ ...rowBaseStyle, cursor: 'pointer' }}
                  onClick={() => {
                    onPlayRandomCombo();
                    onClose();
                  }}
                >
                  <IconTile tone="cyan">
                    <Shuffle size={15} strokeWidth={1.75} />
                  </IconTile>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={rowTitleStyle}>随机 6 连招</div>
                    <div style={rowSubtitleStyle}>
                      Lv.{effectiveStageLevel} 共 {stageActions.length} 个动作
                      {activeActionLabel ? ` · 当前 ${activeActionLabel}` : ''}
                    </div>
                  </div>
                  <ChevronRight size={15} strokeWidth={1.75} color="var(--moss-text-muted, rgba(203, 213, 225, 0.52))" />
                </button>
              </div>

              {/* Clean Category Pills */}
              <div
                className="action-cat-tabs"
                style={{ marginTop: 14, marginBottom: 10, gap: 6 }}
              >
                {actionCategories.map((cat) => {
                  const active = selectedCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      style={{
                        flex: '0 0 auto',
                        height: 28,
                        padding: '0 11px',
                        borderRadius: 999,
                        border: active
                          ? '1px solid var(--moss-accent, #67e8f9)'
                          : '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                        background: active
                          ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                          : 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
                        color: active
                          ? 'var(--moss-text-primary, #f1f5f9)'
                          : 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))',
                        fontSize: 11.5,
                        fontWeight: active ? 600 : 500,
                        cursor: 'pointer',
                      }}
                    >
                      {CATEGORY_LABELS[cat] || cat}
                    </button>
                  );
                })}
              </div>

              {/* 3-Column Stage Actions Grid */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: 7,
                  paddingBottom: 6,
                }}
              >
                {filteredActions.map((act) => {
                  const isPlaying = activeActionLabel === act.label;
                  return (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() => onPlayAction(act.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 5,
                        padding: '9px 7px',
                        borderRadius: 11,
                        border: isPlaying
                          ? '1px solid var(--moss-accent, #67e8f9)'
                          : '0.5px solid var(--moss-card-border, rgba(255, 255, 255, 0.08))',
                        background: isPlaying
                          ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                          : 'var(--moss-card-bg, rgba(255, 255, 255, 0.04))',
                        color: isPlaying
                          ? 'var(--moss-accent, #67e8f9)'
                          : 'var(--moss-text-primary, #f1f5f9)',
                        fontSize: 12,
                        fontWeight: 500,
                        cursor: 'pointer',
                        minWidth: 0,
                      }}
                    >
                      <Play size={11} strokeWidth={1.75} style={{ flexShrink: 0 }} />
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {act.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {filteredActions.length === 0 && (
                <div
                  style={{
                    ...groupedCardStyle,
                    padding: '18px 14px',
                    textAlign: 'center',
                    fontSize: 12,
                    color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                  }}
                >
                  当前分类暂无动作
                </div>
              )}
            </>
          )}

          {/* TAB 3: 工坊 */}
          {activeTab === 'sandbox' && (
            <>
              {/* Fault Repair Card */}
              {lastSandboxError && (
                <div
                  style={{
                    ...groupedCardStyle,
                    background: 'rgba(244, 63, 94, 0.08)',
                    border: '0.5px solid rgba(244, 63, 94, 0.28)',
                    marginBottom: 14,
                  }}
                >
                  <div style={rowBaseStyle}>
                    <IconTile tone="coral">
                      <AlertTriangle size={15} strokeWidth={1.75} />
                    </IconTile>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ ...rowTitleStyle, color: '#f43f5e' }}>沙盒熔断保护已触发</div>
                      <div style={{ ...rowSubtitleStyle, color: 'var(--moss-text-secondary, rgba(203, 213, 225, 0.68))' }}>
                        {lastSandboxError}
                      </div>
                    </div>
                  </div>
                  <InsetDivider />
                  <button
                    type="button"
                    style={{ ...rowBaseStyle, cursor: 'pointer' }}
                    onClick={() => {
                      onRequestSandboxRepair();
                      onClose();
                    }}
                  >
                    <IconTile tone="coral">
                      <Wrench size={15} strokeWidth={1.75} />
                    </IconTile>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={rowTitleStyle}>一键修复</div>
                      <div style={rowSubtitleStyle}>自动修正最近一次沙盒异常</div>
                    </div>
                    <ChevronRight size={15} strokeWidth={1.75} color="rgba(244, 63, 94, 0.6)" />
                  </button>
                </div>
              )}

              {/* Sandbox Control Card */}
              <div style={groupedCardStyle}>
                <div style={rowBaseStyle}>
                  <IconTile tone="cyan">
                    <Code2 size={15} strokeWidth={1.75} />
                  </IconTile>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={rowTitleStyle}>HTML 自我改造</div>
                    <div style={rowSubtitleStyle}>隔离沙盒运行，异常自动熔断</div>
                  </div>
                  <button
                    type="button"
                    className={`switch ${perms.htmlSelfEvolution ? 'on' : ''}`}
                    style={{
                      background: perms.htmlSelfEvolution
                        ? '#30d158'
                        : 'var(--moss-btn-border, rgba(255, 255, 255, 0.14))',
                    }}
                    aria-label="切换 HTML 自我改造沙盒"
                    onClick={() =>
                      onChangeProfile({
                        ...profile,
                        permissions: {
                          ...perms,
                          htmlSelfEvolution: !perms.htmlSelfEvolution,
                        },
                      })
                    }
                  />
                </div>

                <InsetDivider />

                <div style={rowBaseStyle}>
                  <IconTile tone="blue">
                    <Layers size={15} strokeWidth={1.75} />
                  </IconTile>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={rowTitleStyle}>当前生效叠层</div>
                    <div style={rowSubtitleStyle}>
                      {activeSandbox
                        ? `${activeSandbox.prompt} · ${activeSandbox.mode === 'overlay_html' ? '挂件叠层' : '自定义舞台'}`
                        : '纯净 3D 舞台运行中'}
                    </div>
                  </div>
                  {activeSandbox ? (
                    <button
                      type="button"
                      onClick={() => onSelectSandbox(null)}
                      style={{
                        padding: '4px 10px',
                        borderRadius: 8,
                        border: '0.5px solid var(--moss-btn-border, rgba(255, 255, 255, 0.12))',
                        background: 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
                        color: 'var(--moss-text-primary, #f1f5f9)',
                        fontSize: 11.5,
                        fontWeight: 500,
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      停用
                    </button>
                  ) : (
                    <StatusDot color="var(--moss-text-muted, rgba(203, 213, 225, 0.52))" label="未叠加" />
                  )}
                </div>

                <InsetDivider />

                <button
                  type="button"
                  style={{ ...rowBaseStyle, cursor: 'pointer' }}
                  onClick={onRollbackSandbox}
                >
                  <IconTile tone="neutral">
                    <RotateCcw size={15} strokeWidth={1.75} />
                  </IconTile>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={rowTitleStyle}>回滚健康版本</div>
                    <div style={rowSubtitleStyle}>恢复到最近一个正常快照</div>
                  </div>
                  <ChevronRight size={15} strokeWidth={1.75} color="var(--moss-text-muted, rgba(203, 213, 225, 0.52))" />
                </button>

                <InsetDivider />

                <button
                  type="button"
                  style={{ ...rowBaseStyle, cursor: 'pointer' }}
                  onClick={() => {
                    onTestSandboxCrash();
                    onClose();
                  }}
                >
                  <IconTile tone="amber">
                    <FlaskConical size={15} strokeWidth={1.75} />
                  </IconTile>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={rowTitleStyle}>模拟故障</div>
                    <div style={rowSubtitleStyle}>测试 100ms 熔断与自愈流程</div>
                  </div>
                  <ChevronRight size={15} strokeWidth={1.75} color="var(--moss-text-muted, rgba(203, 213, 225, 0.52))" />
                </button>

                {!lastSandboxError && (
                  <>
                    <InsetDivider />
                    <button
                      type="button"
                      style={{ ...rowBaseStyle, cursor: 'pointer' }}
                      onClick={() => {
                        onRequestSandboxRepair();
                        onClose();
                      }}
                    >
                      <IconTile tone="neutral">
                        <Wrench size={15} strokeWidth={1.75} />
                      </IconTile>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={rowTitleStyle}>一键修复</div>
                        <div style={rowSubtitleStyle}>请 {profile.name || 'Moss'} 检视并修正当前叠层</div>
                      </div>
                      <ChevronRight size={15} strokeWidth={1.75} color="var(--moss-text-muted, rgba(203, 213, 225, 0.52))" />
                    </button>
                  </>
                )}
              </div>

              {/* Voice Prompt Inspirations */}
              <div style={sectionHeadingStyle}>
                <span>语音指令示例</span>
              </div>
              <div style={groupedCardStyle}>
                {SANDBOX_PROMPT_EXAMPLES.map((example, idx) => {
                  const isCopied = copiedPrompt === example;
                  return (
                    <React.Fragment key={example}>
                      {idx > 0 && <InsetDivider inset={14} />}
                      <button
                        type="button"
                        onClick={() => handleCopyPrompt(example)}
                        style={{ ...rowBaseStyle, padding: '10px 14px', cursor: 'pointer' }}
                      >
                        <div
                          style={{
                            flex: 1,
                            minWidth: 0,
                            fontSize: 12.5,
                            color: 'var(--moss-text-primary, #f1f5f9)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {example}
                        </div>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 11,
                            color: isCopied
                              ? 'var(--moss-accent, #67e8f9)'
                              : 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                            flexShrink: 0,
                          }}
                        >
                          {isCopied ? (
                            <>
                              <Check size={12} strokeWidth={1.75} />
                              已复制
                            </>
                          ) : (
                            <Copy size={12} strokeWidth={1.75} />
                          )}
                        </span>
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Version Snapshot History */}
              <div style={sectionHeadingStyle}>
                <span>版本历史</span>
                <span style={{ fontWeight: 500, color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))' }}>
                  {sandboxSnapshots.length} / 10
                </span>
              </div>
              <div style={groupedCardStyle}>
                {sandboxSnapshots.length === 0 ? (
                  <div
                    style={{
                      padding: '18px 14px',
                      textAlign: 'center',
                      fontSize: 12,
                      color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                    }}
                  >
                    暂无改造记录，开启上方开关后直接开口指挥即可
                  </div>
                ) : (
                  sandboxSnapshots.map((snap, idx) => {
                    const isCurrent = snap.versionId === activeSandboxId;
                    return (
                      <React.Fragment key={snap.versionId}>
                        {idx > 0 && <InsetDivider />}
                        <div style={rowBaseStyle}>
                          <IconTile tone={snap.healthy ? (isCurrent ? 'cyan' : 'neutral') : 'coral'}>
                            {snap.healthy ? (
                              <CheckCircle2 size={15} strokeWidth={1.75} />
                            ) : (
                              <AlertTriangle size={15} strokeWidth={1.75} />
                            )}
                          </IconTile>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                ...rowTitleStyle,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              #{sandboxSnapshots.length - idx} {snap.prompt}
                            </div>
                            <div style={rowSubtitleStyle}>
                              {formatSnapshotTime(snap.createdAt)} ·{' '}
                              {snap.mode === 'overlay_html' ? '挂件叠层' : '自定义舞台'} ·{' '}
                              {snap.healthy ? '健康' : '已熔断'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onSelectSandbox(isCurrent ? null : snap.versionId)}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 8,
                              border: isCurrent
                                ? '1px solid var(--moss-accent, #67e8f9)'
                                : '0.5px solid var(--moss-btn-border, rgba(255, 255, 255, 0.12))',
                              background: isCurrent
                                ? 'var(--moss-accent-soft, rgba(103, 232, 249, 0.12))'
                                : 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
                              color: isCurrent
                                ? 'var(--moss-accent, #67e8f9)'
                                : 'var(--moss-text-primary, #f1f5f9)',
                              fontSize: 11.5,
                              fontWeight: 500,
                              cursor: 'pointer',
                              flexShrink: 0,
                            }}
                          >
                            {isCurrent ? '停用' : '恢复'}
                          </button>
                        </div>
                      </React.Fragment>
                    );
                  })
                )}
              </div>
            </>
          )}

          {/* TAB 4: 设置 */}
          {activeTab === 'quick' && (
            <>
              <div style={{ ...sectionHeadingStyle, marginTop: 2 }}>
                <span>快捷开关</span>
              </div>
              <div style={groupedCardStyle}>
                <div style={rowBaseStyle}>
                  <IconTile tone={profile.voiceOutput ? 'cyan' : 'neutral'}>
                    {profile.voiceOutput ? (
                      <Volume2 size={15} strokeWidth={1.75} />
                    ) : (
                      <VolumeX size={15} strokeWidth={1.75} />
                    )}
                  </IconTile>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={rowTitleStyle}>语音播报</div>
                    <div style={rowSubtitleStyle}>
                      {profile.voiceOutput
                        ? `当前音色 ${effectiveSpec.fixedVoice}`
                        : '已静音，仅显示字幕'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`switch ${profile.voiceOutput ? 'on' : ''}`}
                    style={{
                      background: profile.voiceOutput
                        ? '#30d158'
                        : 'var(--moss-btn-border, rgba(255, 255, 255, 0.14))',
                    }}
                    aria-label="切换语音播报"
                    onClick={() =>
                      onChangeProfile({ ...profile, voiceOutput: !profile.voiceOutput })
                    }
                  />
                </div>

                <InsetDivider />

                <div style={rowBaseStyle}>
                  <IconTile tone={profile.alwaysOnVoice ? 'cyan' : 'neutral'}>
                    <Mic size={15} strokeWidth={1.75} />
                  </IconTile>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={rowTitleStyle}>打开即聊</div>
                    <div style={rowSubtitleStyle}>进入应用自动收音，免按键对话</div>
                  </div>
                  <button
                    type="button"
                    className={`switch ${profile.alwaysOnVoice ? 'on' : ''}`}
                    style={{
                      background: profile.alwaysOnVoice
                        ? '#30d158'
                        : 'var(--moss-btn-border, rgba(255, 255, 255, 0.14))',
                    }}
                    aria-label="切换打开即聊"
                    onClick={() => {
                      const next = !profile.alwaysOnVoice;
                      onChangeProfile({
                        ...profile,
                        alwaysOnVoice: next,
                        permissions: { ...perms, micAccess: next },
                      });
                    }}
                  />
                </div>
              </div>

              <div style={sectionHeadingStyle}>
                <span>系统与权限</span>
              </div>
              <div style={groupedCardStyle}>
                <button
                  type="button"
                  style={{ ...rowBaseStyle, cursor: 'pointer' }}
                  onClick={() => {
                    onClose();
                    onOpenFullSettings();
                  }}
                >
                  <IconTile tone="blue">
                    <SlidersHorizontal size={15} strokeWidth={1.75} />
                  </IconTile>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={rowTitleStyle}>完整设置</div>
                    <div style={rowSubtitleStyle}>主题 · 悬浮宠物 · 权限 · 声纹锁 · 3D 模型</div>
                  </div>
                  <span
                    style={{
                      fontSize: 11.5,
                      color: 'var(--moss-text-muted, rgba(203, 213, 225, 0.52))',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {enabledPermCount}/8
                  </span>
                  <ChevronRight size={15} strokeWidth={1.75} color="var(--moss-text-muted, rgba(203, 213, 225, 0.52))" />
                </button>

                {customGlbUrl && (
                  <>
                    <InsetDivider />
                    <div style={rowBaseStyle}>
                      <IconTile tone="neutral">
                        <Box size={15} strokeWidth={1.75} />
                      </IconTile>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={rowTitleStyle}>自定义 3D 模型</div>
                        <div style={rowSubtitleStyle}>已加载本地 .glb 手办文件</div>
                      </div>
                      <StatusDot color="var(--moss-accent, #67e8f9)" label="生效中" />
                    </div>
                  </>
                )}
              </div>

              <div style={sectionHeadingStyle}>
                <span>引导与重置</span>
              </div>
              <div style={groupedCardStyle}>
                {onReplayGuide && (
                  <>
                    <button
                      type="button"
                      style={{ ...rowBaseStyle, cursor: 'pointer' }}
                      onClick={() => {
                        onClose();
                        onReplayGuide();
                      }}
                    >
                      <IconTile tone="blue">
                        <Compass size={15} strokeWidth={1.75} />
                      </IconTile>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={rowTitleStyle}>重播新手引导</div>
                        <div style={rowSubtitleStyle}>再次查看核心功能说明</div>
                      </div>
                      <ChevronRight
                        size={15}
                        strokeWidth={1.75}
                        color="var(--moss-text-muted, rgba(203, 213, 225, 0.52))"
                      />
                    </button>
                    <InsetDivider />
                  </>
                )}

                {!confirmReset ? (
                  <button
                    type="button"
                    style={{ ...rowBaseStyle, cursor: 'pointer' }}
                    onClick={() => setConfirmReset(true)}
                  >
                    <IconTile tone="coral">
                      <RotateCcw size={15} strokeWidth={1.75} />
                    </IconTile>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ ...rowTitleStyle, color: '#f43f5e' }}>重新从 Lv.1 孵化</div>
                      <div style={rowSubtitleStyle}>重置成长进度并回到孵化引导页</div>
                    </div>
                    <ChevronRight size={15} strokeWidth={1.75} color="rgba(244, 63, 94, 0.6)" />
                  </button>
                ) : (
                  <div style={{ padding: '12px 14px' }}>
                    <div
                      style={{
                        fontSize: 12.5,
                        color: '#f43f5e',
                        lineHeight: 1.45,
                        marginBottom: 10,
                      }}
                    >
                      确认重置成长进度并从 Lv.1 重新孵化吗？
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        style={{
                          flex: 1,
                          height: 34,
                          borderRadius: 10,
                          border: '0.5px solid var(--moss-btn-border, rgba(255, 255, 255, 0.12))',
                          background: 'var(--moss-btn-bg, rgba(255, 255, 255, 0.06))',
                          color: 'var(--moss-text-primary, #f1f5f9)',
                          fontSize: 12.5,
                          fontWeight: 500,
                          cursor: 'pointer',
                        }}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmReset(false);
                          onClose();
                          onResetHatch();
                        }}
                        style={{
                          flex: 1,
                          height: 34,
                          borderRadius: 10,
                          border: '0.5px solid rgba(244, 63, 94, 0.42)',
                          background: 'rgba(244, 63, 94, 0.16)',
                          color: '#f43f5e',
                          fontSize: 12.5,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        确认重新孵化
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
