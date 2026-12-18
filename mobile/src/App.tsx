import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Hand, Radio, ShieldCheck, Smartphone } from 'lucide-react';
import {
  normalizePermissions,
  RECOMMENDED_DEFAULT_PERMISSIONS,
  type BotTask,
  type ChatTurn,
  type MossMood,
  type MossProfile,
  type VoiceOption,
} from './types';
import {
  createInitialEvolutionState,
  getEffectiveStageLevel,
  getStageSpec,
  type ActiveBrowserSummary,
  type AppVersionInfo,
  type CareInteractionType,
  type ClientToolResult,
  type EvolutionStageLevel,
  type EvolutionState,
  type MemoryFact,
  type PersistedChatTurn,
  type QuotaSummary,
  type SandboxSnapshot,
  type SearchSummaryCard,
  type SpeciesCatalogEntry,
  type SpeciesId,
  type UiCommand,
} from './core/evolutionTypes';
import {
  abortActiveChat,
  ackAlerts,
  addMemoryFact,
  addServerEvolutionXp,
  clearChatHistory,
  createWatch,
  CURRENT_APP_VERSION_CODE,
  deleteMemoryFact,
  deleteWatch,
  fetchChatHistory,
  fetchMemories,
  fetchPendingAlerts,
  fetchServerState,
  fetchServerVersion,
  fetchWatches,
  getActiveApiBase,
  getApkDownloadUrl,
  getOrCreateDeviceId,
  getRemoteConfig,
  interactServerCare,
  requestProactiveCheckIn,
  resetServerEvolution,
  resolveServerConfirmation,
  runWatchNow,
  saveServerProfile,
  sendAgentMessage,
  sendAgentMessageStream,
  sendVisionSearch,
  setServerEvolutionPreview,
  steerActiveChat,
  submitClientToolResults,
  submitInteractionResponse,
  subscribeProactiveEvents,
  synthesizeVoiceLine,
  toggleServerTask,
  triggerEmergencyStop,
  type AgentTurnResponse,
  type ChatAudioChunk,
  type PendingConfirmation,
  type WatchAlert,
  type WatchJob,
  type WatchJobKind,
} from './core/apiClient';
import { StreamingAudioQueue } from './core/streamingAudioQueue';
import {
  executePhoneControlClientTool,
  getPhoneControlStatus,
  hideOperatorOverlay,
  isPhoneControlToolName,
  syncFloatingDeviceId,
} from './core/phoneControlBridge';
import { evaluateProactiveMoment } from './core/proactiveCompanion';
import {
  createPushToTalkController,
  getGlobalAudioGeneration,
  getLiveOutputAudioLevel,
  looksIncompleteChineseTurn,
  playGentleReadyChime,
  playQwen3Audio,
  requestMicrophonePermission,
  setExternalOutputAudioLevel,
  startContinuousVoice,
  stopAllVoiceOutput,
  stopSpeaking,
  type ContinuousVoiceHandle,
  type PushToTalkController,
} from './core/voiceEngine';
import {
  getStandaloneConfig,
  markNativeFiredLocalSchedules,
  saveStandaloneConfig,
  syncAllSchedulesToNative,
} from './core/localBrainStore';
import {
  stripStageDirections,
  synthesizeBailianTts,
  verifyBailianApiKey,
} from './core/dashscopeDirect';
import {
  startTelemetrySessionTracker,
  trackTelemetryEvent,
  type TelemetryFeatureKey,
} from './core/telemetryClient';
import { LiveVoiceprintGate } from './core/voiceprint';
import {
  buildStageShowcaseCombo,
  buildStageSpeechCombo,
  getStageActionCatalog,
} from './core/evolutionChoreography';
import {
  executeClientToolCall,
  isNativeAndroid,
  nativeOverlayBrowser,
  nativePhoneBridge,
  type SharedContentPayload,
} from './core/nativeBridge';
import { loadStageAssetManifest } from './core/stageAssetLoader';
import {
  getActiveSandboxSnapshot,
  getLastSandboxFault,
  loadSandboxSnapshots,
  markSandboxUnhealthy,
  rollbackSandboxToHealthy,
  saveSandboxSnapshot,
  selectSandboxVersion,
} from './core/sandboxStore';
import { LiveSubtitle } from './components/LiveSubtitle';
import { LiquidBottomDock } from './components/LiquidBottomDock';
import { GuidedIntroOverlay } from './components/GuidedIntroOverlay';
import { Moss3DStage, type MossActionOverride } from './components/Moss3DStage';
import { AvatarSandboxLayer } from './components/AvatarSandboxLayer';
import { FloatingStageSheet } from './components/FloatingStageSheet';
import { EvolutionDrawer } from './components/EvolutionDrawer';
import { OnboardingFlow } from './components/OnboardingFlow';
import { SettingsSheet } from './components/SettingsSheet';
import { TasksSheet } from './components/TasksSheet';
import { UpdateBanner } from './components/UpdateBanner';
import { ChatHistorySheet } from './components/ChatHistorySheet';
import { FocusTimerPill } from './components/FocusTimerPill';
import { OverheadCareToast, type OverheadToastItem } from './components/OverheadCareToast';
import {
  InteractionPromptCard,
  type InteractionChoice,
  type PendingInteraction,
} from './components/InteractionPromptCard';
import { PhoneControlGuideSheet } from './components/PhoneControlGuideSheet';
import { ConnectorHubSheet } from './components/ConnectorHubSheet';

const DEFAULT_VOICES: VoiceOption[] = [
  { id: 'Bella', name: '萌宝 (Bella)', desc: 'Lv.1 萌芽小便便 · 奶声软萌', stageLevel: 1 },
  { id: 'Momo', name: '茉兔 (Momo)', desc: 'Lv.2 觉醒大便便 · 古灵精怪', stageLevel: 2 },
  { id: 'Mochi', name: '沙小弥 (Mochi)', desc: 'Lv.3 长手脚便便 · 机灵小大人', stageLevel: 3 },
  { id: 'Ethan', name: '晨煦 (Ethan)', desc: 'Lv.4 潮酷小 Baby · 活力中二', stageLevel: 4 },
  { id: 'Moon', name: '月白 (Moon)', desc: 'Lv.5 酷拽完全体 · 痞帅少年', stageLevel: 5 },
  { id: 'Vivian', name: '十三 (Vivian)', desc: '拽拽傲娇可选声线' },
];

const DEFAULT_PROFILE: MossProfile = {
  onboarded: false,
  name: '小V',
  speciesId: 'poop_cool',
  persona: 'demon_prince',
  voice: 'Bella',
  cyberTheme: 'obsidian',
  uiTheme: 'cream',
  alwaysOnVoice: true,
  voiceInputMode: 'auto',
  bargeInMode: 'safe',
  wakeWordEnabled: false,
  cardOpenMode: 'ask',
  authPreset: 'smart',
  voiceprint: {
    enabled: false,
    guestAllowed: false,
    threshold: 0.84,
    ownerVector: null,
    enrolledAt: null,
  },
  permissions: { ...RECOMMENDED_DEFAULT_PERMISSIONS },
  evolution: createInitialEvolutionState('poop_cool'),
  voiceOutput: true,
};

const MOOD_SHORT_LABELS: Record<MossMood, string> = {
  idle: '',
  listening: '听你说…',
  thinking: '思考中…',
  speaking: '说话中',
  tsundere: '哼！',
  celebrate: '搞定！',
};

interface SheetState {
  visible: boolean;
  mode: 'card' | 'browser_fallback';
  title: string;
  html?: string;
  url?: string;
  summaryCards?: SearchSummaryCard[];
}

function normalizePendingInteraction(resp: AgentTurnResponse): PendingInteraction | null {
  if (resp.status !== 'needs_interaction') return null;
  const nested = resp.interaction;
  const turnId = String(nested?.turnId || resp.turnId || '').trim();
  if (!turnId) return null;
  const interactionType: 'question' | 'approval' =
    (nested?.interactionType || resp.interactionType) === 'approval' ? 'approval' : 'question';
  const title = String(nested?.title || resp.title || (interactionType === 'approval' ? '请主人确认操作' : '请主人选择')).trim();
  const detail = nested?.detail ?? resp.detail ?? resp.question ?? undefined;
  const rawOptions = Array.isArray(nested?.options)
    ? nested.options
    : Array.isArray(resp.options)
      ? resp.options
      : [];
  return {
    turnId,
    interactionType,
    title,
    ...(detail ? { detail: String(detail) } : {}),
    options: rawOptions.map((opt, idx) => ({
      id: String(opt?.id || `opt_${idx + 1}`),
      label: String(opt?.label || `选项 ${idx + 1}`),
      ...(opt?.description ? { description: String(opt.description) } : {}),
      ...(opt?.variant ? { variant: opt.variant } : {}),
    })),
  };
}

function matchVoiceInteractionChoice(
  utterance: string,
  interaction: PendingInteraction
): InteractionChoice | null {
  const cleaned = utterance.trim();
  if (!cleaned) return null;
  const norm = cleaned.replace(/[。，！？,.!?\s~～]+/g, '');
  if (!norm) return null;

  const isApproval = interaction.interactionType === 'approval';
  const opts = interaction.options || [];

  const buildOptionChoice = (idx: number): InteractionChoice | null => {
    const opt = opts[idx];
    if (!opt) return null;
    if (isApproval) {
      const id = opt.id.toLowerCase();
      const approved =
        id === 'approve' || id === 'confirm' || id === 'yes' || id === 'ok'
          ? true
          : id === 'reject' || id === 'cancel' || id === 'no' || id === 'deny'
            ? false
            : idx === 0;
      return { optionId: opt.id, label: opt.label, approved };
    }
    return { optionId: opt.id, label: opt.label };
  };

  // Explicit numbered option matching ("选一" / "第一个" / "选二" / "第二个" / "选三" / "第三个")
  if (/(选一|选1|第一个|第1个|第一项|第1项|方案一|方案1|^一$|^1$)/.test(norm)) {
    return buildOptionChoice(0);
  }
  if (/(选二|选2|第二个|第2个|第二项|第2项|方案二|方案2|^二$|^2$)/.test(norm)) {
    return buildOptionChoice(1);
  }
  if (/(选三|选3|第三个|第3个|第三项|第3项|方案三|方案3|^三$|^3$)/.test(norm)) {
    return buildOptionChoice(2);
  }
  if (/(选四|选4|第四个|第4个|第四项|第4项|方案四|方案4|^四$|^4$)/.test(norm)) {
    return buildOptionChoice(3);
  }

  // Approve phrases ("确认" / "好" / "发吧" / "同意")
  if (
    /^(确认|确认执行|好|好的|发吧|同意|批准|可以|行|没问题|执行|确定|是的|嗯)$/.test(norm) ||
    (norm.length <= 8 && /(确认执行|确认|发吧|同意|批准)/.test(norm))
  ) {
    if (isApproval) {
      const approveOpt =
        opts.find((o) => /^(approve|confirm|yes|ok)$/i.test(o.id)) || opts[0];
      return {
        optionId: approveOpt?.id || 'approve',
        label: approveOpt?.label || '确认执行',
        approved: true,
      };
    }
    return buildOptionChoice(0);
  }

  // Reject / cancel phrases ("取消" / "不要" / "算了")
  if (
    /^(取消|不要|算了|拒绝|不行|别发|别弄|不用了|否|停|停止)$/.test(norm) ||
    (norm.length <= 8 && /(取消|不要|算了|拒绝|别发)/.test(norm))
  ) {
    if (isApproval) {
      const rejectOpt =
        opts.find((o) => /^(reject|cancel|no|deny)$/i.test(o.id)) || opts[1];
      return {
        optionId: rejectOpt?.id || 'reject',
        label: rejectOpt?.label || '取消',
        approved: false,
      };
    }
    return {
      optionId: 'cancel',
      label: cleaned,
      approved: false,
      customText: cleaned,
    };
  }

  // Direct option label match
  for (let i = 0; i < opts.length; i += 1) {
    const lblNorm = opts[i].label.replace(/[。，！？,.!?\s]+/g, '');
    if (lblNorm && (norm === lblNorm || (norm.length >= 2 && lblNorm.includes(norm)))) {
      return buildOptionChoice(i);
    }
  }

  return null;
}

export const App: React.FC = () => {
  const [profile, setProfile] = useState<MossProfile>(DEFAULT_PROFILE);
  const [evolution, setEvolution] = useState<EvolutionState>(() => createInitialEvolutionState('poop_cool'));
  const [tasks, setTasks] = useState<BotTask[]>([]);
  const [pendingConfirmations, setPendingConfirmations] = useState<PendingConfirmation[]>([]);
  const [voices, setVoices] = useState<VoiceOption[]>(DEFAULT_VOICES);
  const [ready, setReady] = useState(false);

  const [mood, setMood] = useState<MossMood>('idle');
  const [introSpeaking, setIntroSpeaking] = useState(false);
  const [introAudioLevel, setIntroAudioLevel] = useState(0);
  const [isListening, setIsListening] = useState(false);
  const [isPttHolding, setIsPttHolding] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [outAudioLevel, setOutAudioLevel] = useState(0);
  const [strangerFlash, setStrangerFlash] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [actionBadge, setActionBadge] = useState('');
  const [thinkingStatus, setThinkingStatus] = useState('');
  const [previewSecLeft, setPreviewSecLeft] = useState<number | null>(null);

  const [showKeyboard, setShowKeyboard] = useState(false);
  const [showEvolutionDrawer, setShowEvolutionDrawer] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showTasks, setShowTasks] = useState(false);
  const [showGuidedIntro, setShowGuidedIntro] = useState(false);
  const [guideStep, setGuideStep] = useState<0 | 1 | 2>(0);

  // V4.0: Phone Control Accessibility, Connector Hub & Structured Interaction state
  const [phoneControlEnabled, setPhoneControlEnabled] = useState(false);
  const [phoneControlGuideOpen, setPhoneControlGuideOpen] = useState(false);
  const [connectorHubOpen, setConnectorHubOpen] = useState(false);
  const [showAccessibilityPrompt, setShowAccessibilityPrompt] = useState(false);
  const [pendingInteraction, setPendingInteraction] = useState<PendingInteraction | null>(null);
  const [interactionBusy, setInteractionBusy] = useState(false);

  const [actionOverride, setActionOverride] = useState<MossActionOverride>(null);
  const [actionQueue, setActionQueue] = useState<string[] | null>(null);
  const [activeActionLabel, setActiveActionLabel] = useState('');
  const [customGlbUrl, setCustomGlbUrl] = useState<string | null>(null);
  const [evolvingTrigger, setEvolvingTrigger] = useState(0);
  const [hatchTrigger, setHatchTrigger] = useState(0);
  const [pokeCount, setPokeCount] = useState(0);
  const [lowBattery, setLowBattery] = useState(false);
  const [batteryInfo, setBatteryInfo] = useState<{ battery?: number; charging?: boolean }>({});
  const [speciesCatalog, setSpeciesCatalog] = useState<SpeciesCatalogEntry[]>([]);
  const [quota, setQuota] = useState<QuotaSummary | null>(null);
  const [careBusy, setCareBusy] = useState(false);
  const [interactionEffect, setInteractionEffect] = useState<{
    type: CareInteractionType;
    seq: number;
  } | null>(null);
  const [remoteVersion, setRemoteVersion] = useState<AppVersionInfo | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [showHistorySheet, setShowHistorySheet] = useState(false);
  const [persistedHistory, setPersistedHistory] = useState<PersistedChatTurn[]>([]);
  const [memories, setMemories] = useState<MemoryFact[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [watches, setWatches] = useState<WatchJob[]>([]);
  const [watchBusyId, setWatchBusyId] = useState<string | null>(null);
  const [focusTimer, setFocusTimer] = useState<{ active: boolean; label: string; totalSeconds: number }>({
    active: false,
    label: '深度专注',
    totalSeconds: 1500,
  });
  const [overheadToast, setOverheadToast] = useState<OverheadToastItem | null>(null);
  const overheadToastTimerRef = useRef<number | null>(null);
  const activeTurnAbortRef = useRef<AbortController | null>(null);
  const pendingUtteranceRef = useRef<string>('');
  const utteranceCommitTimerRef = useRef<number | null>(null);
  const sessionStartMsRef = useRef<number>(Date.now());

  // Floating card / browser sheet + active browser summary for companion Q&A
  const [sheetState, setSheetState] = useState<SheetState>({
    visible: false,
    mode: 'card',
    title: '',
  });
  const activeBrowserSummaryRef = useRef<ActiveBrowserSummary | null>(null);

  // HTML Self-Evolution Sandbox state
  const [sandboxSnapshots, setSandboxSnapshots] = useState<SandboxSnapshot[]>(() => loadSandboxSnapshots());
  const [activeSandbox, setActiveSandbox] = useState<SandboxSnapshot | null>(() => getActiveSandboxSnapshot());
  const [sandboxFault, setSandboxFault] = useState(false);
  const [lastSandboxError, setLastSandboxError] = useState<string | null>(() => getLastSandboxFault()?.error ?? null);

  const [serverEpoch, setServerEpoch] = useState(0);
  const [textDraft, setTextDraft] = useState('');
  const [history, setHistory] = useState<ChatTurn[]>([]);

  const continuousRef = useRef<ContinuousVoiceHandle | null>(null);
  const pttRef = useRef<PushToTalkController | null>(null);
  const vpGateRef = useRef<LiveVoiceprintGate | null>(null);
  const streamingQueueRef = useRef<StreamingAudioQueue | null>(null);
  const isStreamingSpeakingRef = useRef(false);
  const turnBusyRef = useRef(false);
  const streamInFlightRef = useRef(false);
  const proactiveGenRef = useRef(0);
  const streamingBadgeRef = useRef('');
  const pendingInteractionRef = useRef<PendingInteraction | null>(null);
  pendingInteractionRef.current = pendingInteraction;
  const moodRef = useRef<MossMood>(mood);
  moodRef.current = mood;
  const resetMoodTimerRef = useRef<number | null>(null);
  const subtitleTimerRef = useRef<number | null>(null);
  const lastSpeakOrbTapAtRef = useRef<number>(0);
  const lastUserTextRef = useRef('');
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const remoteConfig = getRemoteConfig();
  const effectiveServerUrl = getActiveApiBase();
  const activeDeviceId = getOrCreateDeviceId();

  const effectiveStageLevel = useMemo<EvolutionStageLevel>(
    () => getEffectiveStageLevel(evolution),
    [evolution]
  );
  const effectiveStageRef = useRef<EvolutionStageLevel>(effectiveStageLevel);
  effectiveStageRef.current = effectiveStageLevel;

  const stageActions = useMemo(
    () => getStageActionCatalog(effectiveStageLevel),
    [effectiveStageLevel]
  );

  // V5.0: Transparent anonymous telemetry session tracker & non-blocking feature event helper
  const trackFeatureUse = useCallback((feature: TelemetryFeatureKey) => {
    const cfg = getStandaloneConfig();
    trackTelemetryEvent('feature_use', {
      feature,
      stageLevel: effectiveStageRef.current,
      speciesId: profileRef.current.speciesId,
      uiTheme: profileRef.current.uiTheme,
      llmModel: cfg.llmModel,
      runMode: cfg.runMode,
      appVersion: '5.0.0',
    });
  }, []);

  useEffect(() => {
    if (!ready) return;
    return startTelemetrySessionTracker(() => {
      const cfg = getStandaloneConfig();
      return {
        stageLevel: effectiveStageRef.current,
        speciesId: profileRef.current.speciesId,
        uiTheme: profileRef.current.uiTheme,
        llmModel: cfg.llmModel,
        runMode: cfg.runMode,
        appVersion: '5.0.0',
      };
    });
  }, [ready]);

  // Apply selected warm/dark UI theme cleanly across document root
  useEffect(() => {
    const theme = profile.uiTheme || 'cream';
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-ui-theme', theme);
    }
  }, [profile.uiTheme]);

  // Strict 60-second preview countdown & automatic revert back to real unlocked evolution stage
  useEffect(() => {
    const expiresAt = evolution.previewExpiresAt;
    if (!evolution.previewStageOverride || !expiresAt) {
      setPreviewSecLeft(null);
      return;
    }
    const tick = () => {
      const remain = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      setPreviewSecLeft(remain);
      if (remain <= 0) {
        setEvolution((prev) => ({
          ...prev,
          previewStageOverride: null,
          previewExpiresAt: null,
        }));
        void setServerEvolutionPreview(null).catch(() => {});
        triggerOverheadToast({
          type: 'achievement',
          primary: `1 分钟预览结束 · 已回到 Lv.${evolution.stageLevel}`,
          secondary: '继续陪伴养成解锁吧',
        });
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [evolution.previewStageOverride, evolution.previewExpiresAt, evolution.stageLevel]);

  // V4.0: Unified Floating-Pet Session Sync (deviceId + serverUrl + accessToken)
  useEffect(() => {
    void syncFloatingDeviceId(activeDeviceId, {
      serverUrl: effectiveServerUrl,
      accessToken: remoteConfig.accessToken,
    }).catch(() => {});
  }, [activeDeviceId, effectiveServerUrl, remoteConfig.accessToken, serverEpoch]);

  // V4.0: Refresh Android Phone Control Accessibility status on mount & visibilitychange
  const refreshPhoneControlStatus = useCallback(async () => {
    try {
      const st = await getPhoneControlStatus();
      setPhoneControlEnabled(Boolean(st.enabled));
      if (st.enabled) {
        setShowAccessibilityPrompt(false);
      }
    } catch {
      // ignore on Web
    }
  }, []);

  useEffect(() => {
    void refreshPhoneControlStatus();
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void refreshPhoneControlStatus();
      }
    };
    const handleFocus = () => {
      void refreshPhoneControlStatus();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleFocus);
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleFocus);
      }
    };
  }, [refreshPhoneControlStatus]);

  // Keep Android desktop floating pet & mini voice window 100% synced with live Voo config
  useEffect(() => {
    if (!ready || !profile.onboarded || !isNativeAndroid()) return;
    const remote = getRemoteConfig();
    const cfg = {
      petName: profile.name || '小V',
      species: profile.speciesId || 'poop_cool',
      stageLevel: effectiveStageLevel,
      uiTheme: profile.uiTheme || 'cream',
      voiceInputMode: profile.voiceInputMode === 'ptt' ? 'ptt' : 'auto',
      wakeWordEnabled: profile.wakeWordEnabled === true,
      cardOpenMode: profile.cardOpenMode || 'ask',
      serverUrl: getActiveApiBase() || 'https://v.aimj.xin',
      accessToken: remote.accessToken || '',
      deviceId: getOrCreateDeviceId(),
    };
    void nativePhoneBridge.updateFloatingPetConfig(cfg).catch(() => {});
  }, [
    ready,
    profile.onboarded,
    profile.name,
    profile.speciesId,
    profile.uiTheme,
    profile.voiceInputMode,
    profile.wakeWordEnabled,
    profile.cardOpenMode,
    effectiveStageLevel,
  ]);

  // Fetch initial state from light-cloud server
  useEffect(() => {
    fetchServerState()
      .then((data) => {
        const nextEvo = data.evolution || createInitialEvolutionState(data.profile?.speciesId || 'poop_cool');
        setEvolution(nextEvo);
        setProfile({
          ...DEFAULT_PROFILE,
          ...data.profile,
          uiTheme: data.profile?.uiTheme || 'cream',
          voiceInputMode: data.profile?.voiceInputMode === 'ptt' ? 'ptt' : 'auto',
          bargeInMode: data.profile?.bargeInMode || 'safe',
          speciesId: data.profile?.speciesId || nextEvo.speciesId || 'poop_cool',
          voiceprint: { ...DEFAULT_PROFILE.voiceprint, ...(data.profile?.voiceprint || {}) },
          permissions: normalizePermissions(data.profile?.permissions),
          evolution: nextEvo,
          voiceOutput: data.profile?.voiceOutput !== false,
        });
        setTasks(data.tasks || []);
        if (data.pendingConfirmations) setPendingConfirmations(data.pendingConfirmations);
        if (data.voices?.length) setVoices(data.voices);
        if (data.speciesCatalog) setSpeciesCatalog(data.speciesCatalog);
        if (data.quota) setQuota(data.quota);
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, [serverEpoch]);

  // Check cloud server for newer APK release cleanly on startup
  useEffect(() => {
    if (!ready) return;
    fetchServerVersion()
      .then((info) => {
        if (info && info.versionCode > CURRENT_APP_VERSION_CODE) {
          setRemoteVersion(info);
        }
      })
      .catch(() => {});
  }, [ready, serverEpoch]);

  // Load stage manifest via unified asset loader (ready for cloud encrypted delivery)
  useEffect(() => {
    if (!ready) return;
    const remote = getRemoteConfig();
    loadStageAssetManifest(
      profile.speciesId || 'poop_cool',
      effectiveStageLevel,
      getActiveApiBase(),
      remote.accessToken
    )
      .then((manifest) => {
        if (manifest.customGlbUrl && !customGlbUrl) {
          setCustomGlbUrl(manifest.customGlbUrl);
        }
      })
      .catch(() => {});
  }, [ready, profile.speciesId, effectiveStageLevel, customGlbUrl]);

  // Poll live device status (battery / charging) for low-battery melt easter egg
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const poll = () => {
      nativePhoneBridge
        .getDeviceStatus()
        .then((st) => {
          if (!alive) return;
          setBatteryInfo({
            battery: typeof st.battery === 'number' ? st.battery : undefined,
            charging: typeof st.charging === 'boolean' ? st.charging : undefined,
          });
          const isLow = typeof st.battery === 'number' && st.battery <= 20 && !st.charging;
          setLowBattery(isLow);
        })
        .catch(() => {});
    };
    poll();
    const timer = window.setInterval(poll, 45_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [ready]);

  // Mirror output audio level cleanly into sandbox signal at ~15Hz while speaking
  useEffect(() => {
    if (!activeSandbox) return;
    const timer = window.setInterval(() => {
      if (!isStreamingSpeakingRef.current) {
        setOutAudioLevel(getLiveOutputAudioLevel());
      }
    }, 66);
    return () => window.clearInterval(timer);
  }, [activeSandbox]);

  const updateProfile = useCallback((next: MossProfile) => {
    setProfile(next);
    saveServerProfile(next).catch(() => {});
  }, []);

  const scheduleIdleReturn = useCallback((delayMs = 2400) => {
    if (resetMoodTimerRef.current) window.clearTimeout(resetMoodTimerRef.current);
    resetMoodTimerRef.current = window.setTimeout(() => {
      setMood('idle');
    }, delayMs);
  }, []);

  const showTransientSubtitle = useCallback((text: string, badge = '', holdMs = 7000) => {
    setSubtitle(text);
    setActionBadge(badge);
    if (subtitleTimerRef.current) window.clearTimeout(subtitleTimerRef.current);
    subtitleTimerRef.current = window.setTimeout(() => {
      setSubtitle('');
      setActionBadge('');
    }, holdMs);
  }, []);

  // V4.0: Gapless First-Sentence Streaming Audio Queue wired to mood, live subtitle, 3D lip-sync & VAD barge-in
  useEffect(() => {
    let lastEmittedVol = -1;
    const queue = new StreamingAudioQueue({
      onChunkStart: (chunk) => {
        isStreamingSpeakingRef.current = true;
        continuousRef.current?.pauseForTts();
        setThinkingStatus('');
        setMood((prev) => (prev === 'celebrate' ? prev : 'speaking'));
        if (chunk.text) {
          showTransientSubtitle(
            chunk.text,
            streamingBadgeRef.current,
            Math.max(9000, chunk.text.length * 420)
          );
        }
      },
      onVolume: (rms) => {
        if (rms === 0 && lastEmittedVol === 0) return;
        lastEmittedVol = rms;
        setOutAudioLevel(rms);
      },
      onQueueDrained: () => {
        isStreamingSpeakingRef.current = false;
        lastEmittedVol = 0;
        setOutAudioLevel(0);
        setMood((prev) => (prev === 'speaking' || prev === 'celebrate' ? 'idle' : prev));
        continuousRef.current?.resumeAfterTts();
      },
    });
    streamingQueueRef.current = queue;
    return () => {
      queue.dispose();
      if (streamingQueueRef.current === queue) {
        streamingQueueRef.current = null;
      }
    };
  }, [showTransientSubtitle]);

  // Speaks any proactive reminder / life moment aloud with the active stage voice (zero overlap!)
  const speakProactiveLine = useCallback(
    async (
      text: string,
      targetMood: MossMood,
      badge: string,
      actionId?: string | null,
      opts?: { force?: boolean }
    ) => {
      const cleanText = stripStageDirections(text).trim();
      if (!cleanText) return;
      if (
        !opts?.force &&
        (turnBusyRef.current ||
          isStreamingSpeakingRef.current ||
          streamingQueueRef.current?.isPlaying())
      ) {
        return;
      }

      const myProactiveGen = ++proactiveGenRef.current;
      setMood(targetMood);
      if (actionId) setActionOverride(actionId);
      showTransientSubtitle(cleanText, badge, Math.max(7600, cleanText.length * 340));
      if (!profileRef.current.voiceOutput) {
        scheduleIdleReturn(4200);
        return;
      }

      const genBeforeSynth = getGlobalAudioGeneration();
      let audioDataUrl: string | null = null;
      try {
        const stageSpec = getStageSpec(effectiveStageRef.current);
        const res = await synthesizeVoiceLine(
          cleanText,
          stageSpec.fixedVoice || profileRef.current.voice
        );
        audioDataUrl = res.audioDataUrl;
      } catch {
        audioDataUrl = null;
      }

      // Abort cleanly if superseded by another voice line, active user turn, or global audio reset
      if (
        myProactiveGen !== proactiveGenRef.current ||
        getGlobalAudioGeneration() !== genBeforeSynth ||
        (!opts?.force &&
          (turnBusyRef.current ||
            isStreamingSpeakingRef.current ||
            streamingQueueRef.current?.isPlaying()))
      ) {
        return;
      }

      continuousRef.current?.pauseForTts();
      streamingQueueRef.current?.interrupt();
      stopAllVoiceOutput();
      playQwen3Audio(audioDataUrl, cleanText, {
        onEnd: () => {
          scheduleIdleReturn(1800);
          continuousRef.current?.resumeAfterTts();
        },
      });
    },
    [scheduleIdleReturn, showTransientSubtitle]
  );

  // Execute cloud UiCommands (native overlay browser, interactive card, or HTML sandbox)
  const executeUiCommands = useCallback(
    async (commands?: UiCommand[]) => {
      if (!commands || commands.length === 0) return;
      for (const cmd of commands) {
        if (cmd.type === 'open_browser') {
          if (!profileRef.current.permissions.webBrowserOverlay) continue;
          if (isNativeAndroid()) {
            const res = await nativeOverlayBrowser.open({
              url: cmd.url,
              title: cmd.title,
              heightRatio: 0.68,
            });
            if (res.nativeHandled && res.opened) {
              activeBrowserSummaryRef.current = {
                url: cmd.url,
                title: cmd.title,
                text: (cmd.summaryCards || []).map((c) => `${c.title}: ${c.snippet}`).join('\n').slice(0, 2400),
              };
              continue;
            }
          }
          // Web or fallback interactive sheet
          setSheetState({
            visible: true,
            mode: 'browser_fallback',
            title: cmd.title || '实时资讯',
            url: cmd.url,
            summaryCards: cmd.summaryCards,
          });
        } else if (cmd.type === 'open_card' || cmd.type === 'show_card') {
          setSheetState({
            visible: true,
            mode: 'card',
            title: cmd.title || '互动卡片',
            html: cmd.html,
          });
        } else if (cmd.type === 'start_focus_timer') {
          const mins = Math.max(1, Math.min(180, Number(cmd.minutes) || 25));
          setFocusTimer({
            active: true,
            label: cmd.label || '深度专注',
            totalSeconds: Math.round(mins * 60),
          });
        } else if (cmd.type === 'apply_sandbox') {
          const snap = saveSandboxSnapshot({
            prompt: cmd.prompt || 'HTML 改造',
            mode: cmd.mode || 'overlay_html',
            htmlCode: cmd.htmlCode,
          });
          setSandboxSnapshots(loadSandboxSnapshots());
          setActiveSandbox(snap);
          setSandboxFault(false);
          setLastSandboxError(null);
        }
      }
    },
    []
  );

  const presentAgentResponse = useCallback(
    (resp: AgentTurnResponse, opts?: { streamedChunkCount?: number }) => {
      proactiveGenRef.current += 1;
      if (resp.tasks) setTasks(resp.tasks);
      if (resp.pendingConfirmations) setPendingConfirmations(resp.pendingConfirmations);
      if (resp.evolution) {
        setEvolution(resp.evolution);
      }

      // Trigger 3.5s fullscreen Evolution Ceremony if leveled up!
      const nextStage: EvolutionStageLevel = resp.evolution
        ? getEffectiveStageLevel(resp.evolution)
        : effectiveStageRef.current;

      if (resp.evolutionEvent?.evolved) {
        setEvolvingTrigger(Date.now());
      }

      const nextMood = resp.mood || 'speaking';
      const streamedCount = opts?.streamedChunkCount ?? 0;

      // Build stage-appropriate multi-beat ground choreography combo!
      const combo = buildStageSpeechCombo(nextStage, {
        text: resp.text || '',
        userText: lastUserTextRef.current,
        mood: nextMood,
        toolTrace: resp.toolTrace,
      });
      setActionOverride(null);
      if (combo.length > 0) {
        setActionQueue(combo);
      }

      // Execute any floating browser / interactive card / HTML sandbox commands
      if (resp.uiCommands?.length) {
        void executeUiCommands(resp.uiCommands);
      }

      const badge = resp.evolutionEvent?.evolved
        ? `✨ 进化成功 · Lv.${resp.evolutionEvent.toLevel} ${resp.evolutionEvent.newTitle}`
        : resp.actionBadge || '';

      streamingBadgeRef.current = badge;
      setThinkingStatus('');

      // Case 1: Audio chunks were already streamed & queued during the NDJSON stream — DO NOT double-play!
      if (streamedCount > 0 && streamingQueueRef.current) {
        if (nextMood === 'celebrate') {
          setMood('celebrate');
        } else if (streamingQueueRef.current.isPlaying()) {
          setMood((prev) => (prev === 'celebrate' ? prev : 'speaking'));
        } else {
          setMood(nextMood);
        }
        if (streamingQueueRef.current.isPlaying()) {
          if (badge) setActionBadge(badge);
        } else if (resp.text) {
          showTransientSubtitle(resp.text, badge, Math.max(9000, resp.text.length * 360));
        }
        streamingQueueRef.current.markStreamDone();
        return;
      }

      // Case 2: Non-streamed final response carries `audioChunks` (e.g. resumed client-tool or interaction turn)
      if (
        profileRef.current.voiceOutput &&
        Array.isArray(resp.audioChunks) &&
        resp.audioChunks.length > 0 &&
        streamingQueueRef.current
      ) {
        setMood(nextMood);
        if (resp.text) {
          showTransientSubtitle(resp.text, badge, Math.max(9000, resp.text.length * 360));
        }
        continuousRef.current?.pauseForTts();
        for (const chunk of resp.audioChunks) {
          streamingQueueRef.current.enqueue(chunk);
        }
        streamingQueueRef.current.markStreamDone();
        return;
      }

      // Case 3: Classic single `audioDataUrl` or silent fallback
      setMood(nextMood);
      if (resp.text) {
        showTransientSubtitle(resp.text, badge, Math.max(9000, resp.text.length * 360));
      }

      continuousRef.current?.pauseForTts();

      if (profileRef.current.voiceOutput) {
        playQwen3Audio(resp.audioDataUrl, resp.text, {
          onEnd: () => {
            scheduleIdleReturn(1800);
            continuousRef.current?.resumeAfterTts();
          },
        });
      } else {
        scheduleIdleReturn(3600);
        window.setTimeout(() => continuousRef.current?.resumeAfterTts(), 1200);
      }
    },
    [executeUiCommands, scheduleIdleReturn, showTransientSubtitle]
  );

  const triggerOverheadToast = useCallback((toast: Omit<OverheadToastItem, 'id'>, durationMs = 2250) => {
    setOverheadToast({ ...toast, id: Date.now() });
    if (overheadToastTimerRef.current) window.clearTimeout(overheadToastTimerRef.current);
    overheadToastTimerRef.current = window.setTimeout(() => {
      setOverheadToast(null);
    }, durationMs);
  }, []);

  const abortInFlightTurn = useCallback(() => {
    proactiveGenRef.current += 1;
    streamingQueueRef.current?.interrupt();
    isStreamingSpeakingRef.current = false;
    setOutAudioLevel(0);
    stopAllVoiceOutput();

    const wasInFlight = Boolean(
      activeTurnAbortRef.current || streamInFlightRef.current || turnBusyRef.current
    );
    if (activeTurnAbortRef.current) {
      try {
        activeTurnAbortRef.current.abort();
      } catch {
        // ignore
      }
      activeTurnAbortRef.current = null;
    }
    if (wasInFlight) {
      streamInFlightRef.current = false;
      turnBusyRef.current = false;
      void abortActiveChat().catch(() => {});
    }
  }, []);

  // Unified V4.0 response pipeline: Phone Control + Native Client-Tool Loop -> Structured Interaction -> Final Audio
  const processTurnResponse = useCallback(
    async (
      initialReply: AgentTurnResponse,
      opts: {
        abortSignal?: AbortSignal;
        streamedCommands?: Set<string>;
        streamedChunkCount?: number;
      } = {}
    ) => {
      let reply = initialReply;
      let chunkCount = opts.streamedChunkCount ?? 0;
      let usedPhoneControl = false;
      let accessibilityMissing = false;

      try {
        let safetySteps = 0;
        while (
          reply.status === 'needs_client_tool' &&
          reply.turnId &&
          Array.isArray(reply.toolCalls) &&
          reply.toolCalls.length > 0 &&
          safetySteps < 15
        ) {
          if (opts.abortSignal?.aborted) return;
          safetySteps += 1;
          if (reply.partialUiCommands?.length) {
            void executeUiCommands(reply.partialUiCommands);
          }

          const results: ClientToolResult[] = [];
          for (const tc of reply.toolCalls) {
            if (opts.abortSignal?.aborted) return;
            if (isPhoneControlToolName(tc.name)) {
              if (!usedPhoneControl) {
                trackFeatureUse('phone_control');
              }
              usedPhoneControl = true;
              const phoneRes = await executePhoneControlClientTool(tc, {
                onStatus: (msg) => setThinkingStatus(msg),
              });
              if (phoneRes.code === 'ACCESSIBILITY_NOT_ENABLED') {
                accessibilityMissing = true;
                setPhoneControlEnabled(false);
              }
              results.push({
                callId: phoneRes.callId,
                name: phoneRes.name,
                ok: phoneRes.ok,
                ...(phoneRes.data && typeof phoneRes.data === 'object'
                  ? { data: phoneRes.data as Record<string, unknown> }
                  : phoneRes.data !== undefined
                    ? { data: { value: phoneRes.data } }
                    : {}),
                ...(phoneRes.error ? { error: phoneRes.error } : {}),
                ...(phoneRes.code ? { code: phoneRes.code } : {}),
                ...(phoneRes.actionBadge ? { actionBadge: phoneRes.actionBadge } : {}),
              });
            } else {
              setThinkingStatus('正在调用手机原生能力…');
              const nativeRes = await executeClientToolCall(tc, profileRef.current.permissions);
              results.push(nativeRes);
            }
          }

          if (opts.abortSignal?.aborted) return;
          // Resumed client-tool response is non-streamed; allow its audioChunks / audioDataUrl to play
          chunkCount = 0;
          reply = await submitClientToolResults(reply.turnId, results);
        }

        if (opts.abortSignal?.aborted) return;

        if (accessibilityMissing) {
          setShowAccessibilityPrompt(true);
        }

        if (reply.status === 'expired') {
          setThinkingStatus('');
          setMood('idle');
          continuousRef.current?.resumeAfterTts();
          showTransientSubtitle(
            reply.text || '刚才的请示已超时，请再告诉我一次吧',
            '请求已超时',
            4200
          );
          return;
        }

        if (reply.status === 'needs_interaction') {
          const normalized = normalizePendingInteraction(reply);
          if (reply.tasks) setTasks(reply.tasks);
          if (reply.pendingConfirmations) setPendingConfirmations(reply.pendingConfirmations);
          if (reply.evolution) setEvolution(reply.evolution);
          if (reply.partialUiCommands?.length) void executeUiCommands(reply.partialUiCommands);
          if (reply.uiCommands?.length) void executeUiCommands(reply.uiCommands);

          setThinkingStatus('');
          if (normalized) {
            setPendingInteraction(normalized);
          }

          const promptText = (reply.text || normalized?.detail || normalized?.title || '').trim();
          const promptBadge =
            reply.actionBadge ||
            (normalized?.interactionType === 'approval' ? '等待主人确认' : '等你选一下');
          streamingBadgeRef.current = promptBadge;

          if (promptText) {
            showTransientSubtitle(promptText, promptBadge, 12000);
          }

          if (chunkCount > 0 && streamingQueueRef.current) {
            streamingQueueRef.current.markStreamDone();
          } else if (
            profileRef.current.voiceOutput &&
            Array.isArray(reply.audioChunks) &&
            reply.audioChunks.length > 0 &&
            streamingQueueRef.current
          ) {
            continuousRef.current?.pauseForTts();
            for (const ch of reply.audioChunks) {
              streamingQueueRef.current.enqueue(ch);
            }
            streamingQueueRef.current.markStreamDone();
          } else if (profileRef.current.voiceOutput && reply.audioDataUrl) {
            setMood('speaking');
            continuousRef.current?.pauseForTts();
            playQwen3Audio(reply.audioDataUrl, promptText, {
              onEnd: () => {
                setMood('idle');
                continuousRef.current?.resumeAfterTts();
              },
            });
          } else if (profileRef.current.voiceOutput && promptText) {
            void speakProactiveLine(promptText, 'speaking', promptBadge, null, { force: true });
          } else {
            setMood('idle');
            continuousRef.current?.resumeAfterTts();
          }
          return;
        }

        if (reply.uiCommands?.length && opts.streamedCommands && opts.streamedCommands.size > 0) {
          const seen = opts.streamedCommands;
          reply = {
            ...reply,
            uiCommands: reply.uiCommands.filter((c) => {
              const sig = `${c.type}:${'title' in c ? c.title : ''}`;
              return !seen.has(sig);
            }),
          };
        }

        if (reply.text) {
          setHistory((prev) => [
            ...prev,
            { role: 'assistant', content: reply.text, mood: reply.mood, timestamp: Date.now() },
          ]);
        }
        presentAgentResponse(reply, { streamedChunkCount: chunkCount });
      } finally {
        if (usedPhoneControl) {
          void hideOperatorOverlay().catch(() => {});
        }
      }
    },
    [executeUiCommands, presentAgentResponse, showTransientSubtitle, speakProactiveLine, trackFeatureUse]
  );

  const handleResolveInteraction = useCallback(
    async (choice: InteractionChoice) => {
      const current = pendingInteractionRef.current;
      if (!current || interactionBusy) return;

      streamingQueueRef.current?.interrupt();
      isStreamingSpeakingRef.current = false;
      setOutAudioLevel(0);
      stopSpeaking();

      setPendingInteraction(null);
      setInteractionBusy(true);
      turnBusyRef.current = true;
      setMood('thinking');
      setThinkingStatus(
        current.interactionType === 'approval'
          ? choice.approved
            ? '收到授权，正在执行…'
            : '已取消该操作，正在汇报…'
          : `已选择「${choice.label}」，继续推进…`
      );
      continuousRef.current?.pauseForTts();

      try {
        const resumed = await submitInteractionResponse({
          turnId: current.turnId,
          ...(typeof choice.approved === 'boolean'
            ? { decision: choice.approved ? 'approve' : 'reject', approved: choice.approved }
            : {}),
          optionId: choice.optionId,
          label: choice.label,
          ...(choice.customText ? { customText: choice.customText } : {}),
        });
        await processTurnResponse(resumed, {});
      } catch (err) {
        setThinkingStatus('');
        setMood('idle');
        continuousRef.current?.resumeAfterTts();
        showTransientSubtitle(
          `继续执行失败：${err instanceof Error ? err.message : '网络异常'}`,
          '交互提示',
          4500
        );
      } finally {
        setInteractionBusy(false);
        turnBusyRef.current = false;
      }
    },
    [interactionBusy, processTurnResponse, showTransientSubtitle]
  );

  const handleResolveInteractionRef = useRef(handleResolveInteraction);
  handleResolveInteractionRef.current = handleResolveInteraction;

  const handleUserMessage = useCallback(
    async (
      rawInput: string,
      fromVoice = false,
      extraContext?: {
        activeBrowserSummary?: ActiveBrowserSummary | null;
        sandboxCrash?: { brokenHtml: string; errorMessage: string; prompt: string } | null;
      }
    ) => {
      const content = rawInput.trim();
      if (!content) return;

      // Owner Voiceprint Speaker Gate (untouched per user instruction)
      const vp = profileRef.current.voiceprint;
      if (fromVoice && vp.enabled && !vp.guestAllowed && vp.ownerVector && vpGateRef.current) {
        const check = vpGateRef.current.verifyRecentSpeaker(vp.threshold || 0.84);
        if (!check.accepted) {
          setInterimText('');
          setStrangerFlash(true);
          window.setTimeout(() => setStrangerFlash(false), 1200);
          showTransientSubtitle(
            `已过滤非主人声音（声纹匹配 ${Math.round(check.score * 100)}%）`,
            '声纹锁守护中',
            2600
          );
          return;
        }
      }

      // V4.0: Voice Option Selection / Approval Resolution when an InteractionPromptCard is open
      if (pendingInteractionRef.current) {
        const matchedChoice = matchVoiceInteractionChoice(content, pendingInteractionRef.current);
        if (matchedChoice) {
          setInterimText('');
          void handleResolveInteractionRef.current(matchedChoice);
          return;
        }
      }

      // V4.0: Mid-turn Voice / Text Steering when agent is actively thinking or running tools
      if (turnBusyRef.current && !pendingInteractionRef.current) {
        try {
          const steerRes = await steerActiveChat(content);
          if (steerRes?.ok && steerRes.active) {
            setInterimText('');
            showTransientSubtitle(`收到，已中途转向：${content}`, '中途转向', 4000);
            return;
          }
        } catch {
          // Fall through to start a fresh turn if steer endpoint is unavailable
        }
      }

      if (pendingInteractionRef.current) {
        setPendingInteraction(null);
      }

      abortInFlightTurn();
      const abortCtrl = new AbortController();
      activeTurnAbortRef.current = abortCtrl;
      turnBusyRef.current = true;
      streamInFlightRef.current = true;

      lastUserTextRef.current = content;
      streamingBadgeRef.current = '';
      setInterimText('');
      setSubtitle('');
      setActionBadge('');
      setMood('thinking');
      setThinkingStatus('正在整理思路…');
      continuousRef.current?.pauseForTts();

      const userTurn: ChatTurn = { role: 'user', content, timestamp: Date.now() };
      const nextHistory = [...history, userTurn];
      setHistory(nextHistory);
      trackFeatureUse(fromVoice ? 'voice_chat' : 'text_chat');

      try {
        const devStatus = await nativePhoneBridge.getDeviceStatus().catch(() => null);
        if (abortCtrl.signal.aborted) return;

        const lastFault = getLastSandboxFault();
        const wantsRepair = /修好|修复|写坏|报错|沙盒|bug/i.test(content);
        const sandboxCrashPayload =
          extraContext?.sandboxCrash ||
          (wantsRepair && lastFault
            ? {
                brokenHtml: lastFault.snapshot.htmlCode,
                errorMessage: lastFault.error,
                prompt: lastFault.snapshot.prompt,
              }
            : null);

        const streamedCommands = new Set<string>();
        let streamedChunkCount = 0;

        const reply = await sendAgentMessageStream(
          content,
          nextHistory,
          {
            clientCapabilities: {
              platform: isNativeAndroid() ? 'android' : 'web',
              permissions: profileRef.current.permissions,
            },
            deviceContext: {
              battery: devStatus?.battery ?? null,
              charging: devStatus?.charging ?? false,
              localHour: devStatus?.localHour ?? new Date().getHours(),
              networkType: devStatus?.networkType ?? 'wifi',
              activeBrowserSummary: extraContext?.activeBrowserSummary ?? activeBrowserSummaryRef.current,
              sandboxCrash: sandboxCrashPayload,
            },
          },
          {
            onProgress: (ev) => {
              if (abortCtrl.signal.aborted) return;
              if (ev.text || ev.badge) {
                setThinkingStatus(ev.text || ev.badge || '正在推进下一步…');
              }
            },
            onUiCommand: (cmd) => {
              if (abortCtrl.signal.aborted) return;
              const sig = `${cmd.type}:${'title' in cmd ? cmd.title : ''}`;
              streamedCommands.add(sig);
              void executeUiCommands([cmd]);
            },
            onAudioChunk: (chunk: ChatAudioChunk) => {
              if (abortCtrl.signal.aborted) return;
              if (!profileRef.current.voiceOutput) return;
              streamedChunkCount += 1;
              streamingQueueRef.current?.enqueue(chunk);
            },
          },
          abortCtrl.signal
        );

        streamInFlightRef.current = false;
        if (abortCtrl.signal.aborted) return;

        await processTurnResponse(reply, {
          abortSignal: abortCtrl.signal,
          streamedCommands,
          streamedChunkCount,
        });
      } catch (err) {
        setThinkingStatus('');
        if ((err as Error)?.name === 'AbortError' || abortCtrl.signal.aborted) {
          return;
        }
        setMood('idle');
        continuousRef.current?.resumeAfterTts();
        showTransientSubtitle(`连接云端大脑失败：${(err as Error).message}`, '网络提示', 5000);
      } finally {
        if (activeTurnAbortRef.current === abortCtrl) {
          activeTurnAbortRef.current = null;
          streamInFlightRef.current = false;
          turnBusyRef.current = false;
        }
      }
    },
    [abortInFlightTurn, executeUiCommands, history, processTurnResponse, showTransientSubtitle, trackFeatureUse]
  );

  // Smart Turn-End Continuation Aggregator: waits patiently if user paused mid-thought so Moss NEVER interrupts!
  const enqueueVoiceSegment = useCallback(
    (segmentText: string, mode: 'auto' | 'ptt') => {
      const cleaned = segmentText.trim();
      if (!cleaned) return;
      if (utteranceCommitTimerRef.current) {
        window.clearTimeout(utteranceCommitTimerRef.current);
        utteranceCommitTimerRef.current = null;
      }
      const combined = pendingUtteranceRef.current
        ? `${pendingUtteranceRef.current} ${cleaned}`
        : cleaned;
      pendingUtteranceRef.current = combined;

      const incomplete = looksIncompleteChineseTurn(combined);
      const graceMs = incomplete ? 1450 : mode === 'ptt' ? 220 : 120;
      if (incomplete) {
        setInterimText(`${combined}（继续说，我在听…）`);
      }

      utteranceCommitTimerRef.current = window.setTimeout(() => {
        utteranceCommitTimerRef.current = null;
        const full = pendingUtteranceRef.current.trim();
        pendingUtteranceRef.current = '';
        if (full) {
          void handleUserMessageRef.current(full, true);
        }
      }, graceMs);
    },
    []
  );

  const handleUserMessageRef = useRef(handleUserMessage);
  handleUserMessageRef.current = handleUserMessage;

  // Listen to native Android overlay browser events ("问问 Moss" companion bubble!)
  useEffect(() => {
    if (!isNativeAndroid()) return;
    let alive = true;
    const handles: Array<{ remove: () => Promise<void> }> = [];
    (async () => {
      const hAsk = await nativeOverlayBrowser.addListener('onAskMossClicked', (payload) => {
        if (!alive) return;
        const summary: ActiveBrowserSummary = {
          url: payload.url || '',
          title: payload.title || '当前网页',
          text: payload.text || '',
        };
        activeBrowserSummaryRef.current = summary;
        void nativeOverlayBrowser.close();
        void handleUserMessageRef.current(
          `帮我用两三句话总结一下刚才看的这篇《${summary.title}》核心讲了什么`,
          false,
          { activeBrowserSummary: summary }
        );
      });
      const hClosed = await nativeOverlayBrowser.addListener('onClosed', () => {
        if (!alive) return;
        activeBrowserSummaryRef.current = null;
      });
      handles.push(hAsk, hClosed);
    })();
    return () => {
      alive = false;
      handles.forEach((h) => h.remove().catch(() => {}));
    };
  }, []);

  const voiceInputMode = profile.voiceInputMode === 'ptt' ? 'ptt' : 'auto';

  // Manage Hands-Free Always-On Listening (Auto-VAD) vs Push-To-Talk (PTT)
  useEffect(() => {
    const micAllowed = profile.permissions.micAccess !== false;
    if (!ready || !profile.onboarded || voiceInputMode !== 'auto' || !profile.alwaysOnVoice || !micAllowed) {
      continuousRef.current?.stop();
      continuousRef.current = null;
      vpGateRef.current?.stop();
      vpGateRef.current = null;
      setIsListening(false);
      setMicLevel(0);
      return;
    }

    let gate: LiveVoiceprintGate | null = null;
    if (profile.voiceprint.enabled === true && Boolean(profile.voiceprint.ownerVector)) {
      gate = new LiveVoiceprintGate();
      gate.setOwnerVector(profile.voiceprint.ownerVector);
      vpGateRef.current = gate;
      gate.start().catch(() => {});
    } else {
      vpGateRef.current?.stop();
      vpGateRef.current = null;
    }

    const handle = startContinuousVoice({
      bargeInMode: profile.bargeInMode || 'safe',
      onListeningChange: (active) => {
        setIsListening(active);
      },
      onBargeIn: () => {
        const isSpeakingNow =
          isStreamingSpeakingRef.current ||
          Boolean(streamingQueueRef.current?.isPlaying()) ||
          moodRef.current === 'speaking';
        // Always interrupt TTS audio immediately
        streamingQueueRef.current?.interrupt();
        isStreamingSpeakingRef.current = false;
        setOutAudioLevel(0);
        stopSpeaking();

        // If user cuts in while Voo is speaking (or no active mid-turn steering window), abort active stream too
        if (isSpeakingNow || !turnBusyRef.current || pendingInteractionRef.current) {
          abortInFlightTurn();
          setThinkingStatus('');
        }
        if (utteranceCommitTimerRef.current) {
          window.clearTimeout(utteranceCommitTimerRef.current);
          utteranceCommitTimerRef.current = null;
        }
        setMood('listening');
        setActionBadge(
          turnBusyRef.current && !isSpeakingNow ? '听你说 · 可中途转向' : '已打断 · 倾听中'
        );
      },
      onInterim: (txt) => {
        if (utteranceCommitTimerRef.current) {
          window.clearTimeout(utteranceCommitTimerRef.current);
          utteranceCommitTimerRef.current = null;
        }
        setInterimText(txt);
        setMood('listening');
      },
      onFinal: (txt) => {
        enqueueVoiceSegment(txt, 'auto');
      },
      onError: (msg) => {
        showTransientSubtitle(msg, '提示', 4200);
      },
    });
    continuousRef.current = handle;

    return () => {
      handle?.stop();
      gate?.stop();
      continuousRef.current = null;
      vpGateRef.current = null;
    };
  }, [
    ready,
    profile.onboarded,
    profile.alwaysOnVoice,
    voiceInputMode,
    profile.bargeInMode,
    profile.permissions.micAccess,
    profile.voiceprint.enabled,
    profile.voiceprint.ownerVector,
    showTransientSubtitle,
  ]);

  // Manage Push-To-Talk (按住说话) controller when in PTT mode
  useEffect(() => {
    if (!ready || !profile.onboarded || voiceInputMode !== 'ptt') {
      pttRef.current?.dispose();
      pttRef.current = null;
      setIsPttHolding(false);
      return;
    }
    const ctrl = createPushToTalkController({
      onRecordingChange: (recording) => {
        setIsPttHolding(recording);
        setIsListening(recording);
        if (recording) setMood('listening');
      },
      onInterim: (txt) => {
        setInterimText(txt);
        if (txt) setMood('listening');
      },
      onFinal: (txt) => {
        enqueueVoiceSegment(txt, 'ptt');
      },
      onError: (msg) => {
        showTransientSubtitle(msg, '提示', 3600);
      },
    });
    pttRef.current = ctrl;
    return () => {
      ctrl.dispose();
      pttRef.current = null;
      setIsPttHolding(false);
    };
  }, [ready, profile.onboarded, voiceInputMode, showTransientSubtitle]);

  const handleToggleVoiceInputMode = useCallback(() => {
    const nextMode = voiceInputMode === 'auto' ? 'ptt' : 'auto';
    streamingQueueRef.current?.interrupt();
    isStreamingSpeakingRef.current = false;
    setOutAudioLevel(0);
    stopSpeaking();
    updateProfile({
      ...profileRef.current,
      voiceInputMode: nextMode,
      alwaysOnVoice: nextMode === 'auto' ? true : profileRef.current.alwaysOnVoice,
    });
    showTransientSubtitle(
      nextMode === 'ptt'
        ? '已切到「按住说话」模式，嘈杂环境零误触，按住中间按钮即可开口'
        : '已切回「自动收音」模式，免动手直接开口就能聊',
      nextMode === 'ptt' ? '按住说话' : '自动收音',
      3200
    );
  }, [voiceInputMode, updateProfile, showTransientSubtitle]);

  useEffect(() => {
    vpGateRef.current?.setOwnerVector(profile.voiceprint.ownerVector);
  }, [profile.voiceprint.ownerVector]);

  useEffect(() => {
    if (!profile.onboarded) return;

    // Hydrate watch jobs + pick up any unread alerts that fired while app was closed/backgrounded
    fetchWatches()
      .then((res) => {
        if (res.watches) setWatches(res.watches);
      })
      .catch(() => {});

    fetchPendingAlerts()
      .then((res) => {
        const list = res.alerts || [];
        if (list.length === 0) return;
        const latest = list[0];
        void nativePhoneBridge.showNotification({
          title: latest.badge || latest.title || '小V 监控新动态',
          body: latest.summary,
        });
        void speakProactiveLine(latest.summary, 'celebrate', latest.badge || '离线监控动态');
        void ackAlerts(list.map((a) => a.id)).catch(() => {});
      })
      .catch(() => {});

    return subscribeProactiveEvents(
      (payload) => {
        if (
          turnBusyRef.current ||
          isStreamingSpeakingRef.current ||
          streamingQueueRef.current?.isPlaying()
        ) {
          return;
        }
        presentAgentResponse(payload);
      },
      (alert: WatchAlert) => {
        setInteractionEffect({ type: 'checkin', seq: Date.now() });
        void nativePhoneBridge.showNotification({
          title: alert.badge || alert.title || 'Moss 持续盯盘汇报',
          body: alert.summary,
        });
        fetchWatches()
          .then((res) => {
            if (res.watches) setWatches(res.watches);
          })
          .catch(() => {});
        if (alert.id) {
          void ackAlerts([alert.id]).catch(() => {});
        }
        if (
          turnBusyRef.current ||
          isStreamingSpeakingRef.current ||
          streamingQueueRef.current?.isPlaying()
        ) {
          triggerOverheadToast({
            type: 'checkin',
            primary: alert.title || alert.badge || '定时提醒',
            secondary: (alert.text || alert.summary || '').slice(0, 32),
          });
          return;
        }
        presentAgentResponse({
          text: alert.text || alert.summary,
          mood: (alert.mood as MossMood) || 'celebrate',
          actionBadge: alert.badge || `监控动态 · ${alert.title}`,
          audioDataUrl: alert.audioDataUrl || null,
        });
      }
    );
  }, [profile.onboarded, serverEpoch, presentAgentResponse, showTransientSubtitle, triggerOverheadToast]);

  // Sync local schedules & voice settings to Android AlarmManager on startup and config changes
  useEffect(() => {
    if (!ready || !profile.onboarded) return;
    void syncAllSchedulesToNative().catch(() => {});
  }, [
    ready,
    profile.onboarded,
    profile.voice,
    profile.voiceOutput,
    profile.speciesId,
    effectiveStageLevel,
    serverEpoch,
  ]);

  // Receive Android native schedule fire events so JS marks them fired & shows subtitle without double-speaking
  useEffect(() => {
    if (!ready || !profile.onboarded) return;
    let disposed = false;
    let unsubscribe: (() => void) | null = null;
    const bridge = nativePhoneBridge as typeof nativePhoneBridge & {
      onNativeScheduleFired?: (
        cb: (ev: { id: string; title: string; message: string; firedAt: number }) => void
      ) => Promise<() => void>;
    };
    void bridge
      .onNativeScheduleFired?.((ev) => {
        if (disposed || !ev?.id) return;
        markNativeFiredLocalSchedules([{ id: ev.id, firedAt: ev.firedAt || Date.now() }]);
        const msg = stripStageDirections(ev.message || ev.title || '定时提醒到点啦').trim();
        triggerOverheadToast({
          type: 'checkin',
          primary: ev.title || '定时提醒',
          secondary: msg.slice(0, 32),
        });
        if (
          !turnBusyRef.current &&
          !isStreamingSpeakingRef.current &&
          !streamingQueueRef.current?.isPlaying()
        ) {
          showTransientSubtitle(msg, `定时提醒 · ${ev.title || '准点到达'}`, 7500);
        }
      })
      .then((fn) => {
        if (disposed) {
          fn?.();
        } else {
          unsubscribe = fn ?? null;
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [ready, profile.onboarded, showTransientSubtitle, triggerOverheadToast]);

  // System Share-To-Moss Receiver (WeChat / Xiaohongshu / Douyin / Browser -> Moss summary + memory)
  const processSharedContent = useCallback(
    (shared: SharedContentPayload | null | undefined) => {
      if (!shared || (!shared.text && !shared.url)) return;
      triggerOverheadToast({
        type: 'achievement',
        primary: '收到外部分享 · 正在精读总结',
      });
      const prompt = shared.url
        ? `我刚从手机其他应用分享给你一篇内容${shared.subject ? `《${shared.subject}》` : ''}，链接：${shared.url}${shared.text ? `，附带文案：${shared.text.slice(0, 360)}` : ''}。请你先用 fetch_and_read_url 精读网页正文，然后用 2~3 句大白话朗读总结核心观点，并用 remember_fact 把最关键的一条结论存进我的长期记忆！`
        : `我刚从手机其他应用分享给你一段内容${shared.subject ? `（标题：${shared.subject}）` : ''}：\n${shared.text.slice(0, 1200)}\n请你帮我用 2~3 句精炼总结核心要点，并用 remember_fact 把最值得记住的关键信息存进我的长期记忆！`;
      void handleUserMessageRef.current(prompt, false);
    },
    [triggerOverheadToast]
  );

  useEffect(() => {
    if (!ready || !profile.onboarded) return;
    // Cold-start shared content pickup
    void nativePhoneBridge
      .consumeSharedContent()
      .then((shared) => {
        if (shared) processSharedContent(shared);
      })
      .catch(() => {});

    // Warm-start shared content listener
    const onShared = (ev: Event) => {
      const detail = (ev as CustomEvent<SharedContentPayload>).detail;
      if (detail) processSharedContent(detail);
    };
    window.addEventListener('moss:shared-content', onShared);
    return () => window.removeEventListener('moss:shared-content', onShared);
  }, [ready, profile.onboarded, processSharedContent]);

  // Pick up any cards/webpages handed off from the desktop Mini Voice Window ("打开主 App")
  useEffect(() => {
    if (!ready || !profile.onboarded || !isNativeAndroid()) return;
    void nativePhoneBridge
      .consumePendingDesktopUiCommands()
      .then((cmds) => {
        if (Array.isArray(cmds) && cmds.length > 0) {
          void executeUiCommands(cmds as UiCommand[]);
        }
      })
      .catch(() => {});

    const onDesktopUi = (ev: Event) => {
      const detail = (ev as CustomEvent<{ commands?: UiCommand[] } | UiCommand[]>).detail;
      const list = Array.isArray(detail) ? detail : detail?.commands;
      if (Array.isArray(list) && list.length > 0) {
        void executeUiCommands(list);
      }
    };
    window.addEventListener('moss:desktop-ui-commands', onDesktopUi);
    return () => window.removeEventListener('moss:desktop-ui-commands', onDesktopUi);
  }, [ready, profile.onboarded, executeUiCommands]);

  const handleCreateWatch = useCallback(
    async (input: { title: string; kind: WatchJobKind; query: string; intervalMinutes: number }) => {
      const res = await createWatch(input);
      if (res.watches) setWatches(res.watches);
      triggerOverheadToast({
        type: 'checkin',
        primary: `已开启盯盘 · ${input.title}`,
        secondary: `每 ${input.intervalMinutes} 分钟巡检`,
      });
    },
    [triggerOverheadToast]
  );

  const handleDeleteWatch = useCallback(async (id: string) => {
    const res = await deleteWatch(id);
    if (res.watches) setWatches(res.watches);
  }, []);

  const handleRunWatchNow = useCallback(
    async (id: string) => {
      setWatchBusyId(id);
      try {
        const res = await runWatchNow(id);
        if (res.watches) setWatches(res.watches);
        if (res.alert) {
          setShowTasks(false);
          presentAgentResponse({
            text: res.alert.summary,
            mood: 'celebrate',
            actionBadge: res.alert.badge || `立即巡检 · ${res.alert.title}`,
            audioDataUrl: res.audioDataUrl || null,
          });
        }
      } finally {
        setWatchBusyId(null);
      }
    },
    [presentAgentResponse]
  );

  const triggerProactiveCheckIn = useCallback(async () => {
    setMood('thinking');
    showTransientSubtitle('正在看看你的待办和日程…', '主动冒泡', 8000);
    try {
      const reply = await requestProactiveCheckIn();
      presentAgentResponse(reply);
    } catch {
      setMood('idle');
    }
  }, [presentAgentResponse, showTransientSubtitle]);

  const handleVoiceOrbPress = async () => {
    // Protect against accidental single brush tap while Voo is speaking:
    // require a second tap within 1.8s to interrupt speech cleanly.
    if (mood === 'speaking' || isStreamingSpeakingRef.current || streamingQueueRef.current?.isPlaying()) {
      const now = Date.now();
      if (now - lastSpeakOrbTapAtRef.current > 1800) {
        lastSpeakOrbTapAtRef.current = now;
        triggerOverheadToast(
          { type: 'achievement', primary: '再点一下打断播报' },
          1800
        );
        return;
      }
      lastSpeakOrbTapAtRef.current = 0;
      abortInFlightTurn();
      setMood('listening');
      playGentleReadyChime();
      continuousRef.current?.resumeAfterTts();
      showTransientSubtitle('在听呢，请说…', '正在倾听', 2200);
      return;
    }

    // If user is mid-sentence in VAD recording mode, tapping finishes & transcribes immediately!
    if (profile.alwaysOnVoice && interimText && continuousRef.current?.flushUtterance) {
      continuousRef.current.flushUtterance();
      return;
    }

    stopSpeaking();
    const next = !profile.alwaysOnVoice;
    if (next) {
      const perm = await requestMicrophonePermission();
      if (!perm.granted) {
        showTransientSubtitle(perm.error || '请在手机系统设置中允许 Moss 使用麦克风', '需要麦克风权限', 4500);
        return;
      }
    }
    updateProfile({
      ...profile,
      alwaysOnVoice: next,
      permissions: {
        ...profile.permissions,
        micAccess: next ? true : profile.permissions.micAccess,
      },
    });
    if (!next) {
      setMood('idle');
      showTransientSubtitle('已暂停收音，轻点中间语音球随时恢复', '已静音', 2400);
    } else {
      showTransientSubtitle('麦克风已就绪，直接开口说话就行！', '正在收音', 2600);
    }
  };

  // Sync Android Home Screen Widget with live Moss state & handle widget voice-launch deep-link
  useEffect(() => {
    if (!ready || !profile.onboarded || !isNativeAndroid()) return;
    const spec = getStageSpec(effectiveStageLevel);
    const openTasks = tasks.filter((t) => !t.done);
    const statusLine =
      openTasks.length > 0
        ? `今天还有 ${openTasks.length} 条待办 · 连续陪伴 ${evolution.streakDays ?? 1} 天`
        : `亲密度 ${evolution.affection ?? 35}% · 点我随时开聊`;
    const accentBySpecies: Record<string, string> = {
      poop_cool: '#38E8FF',
      cyber_cat: '#C084FC',
      storm_cloud: '#FBBF24',
    };
    void nativePhoneBridge.updateWidgetState({
      petName: profile.name || 'Moss',
      stageLevel: effectiveStageLevel,
      stageLabel: `Lv.${effectiveStageLevel} ${spec.title}`,
      statusLine,
      nextTask: openTasks[0]?.title || '',
      streakDays: evolution.streakDays ?? 1,
      accentColor: accentBySpecies[profile.speciesId || 'poop_cool'] || '#38E8FF',
      species: profile.speciesId || 'poop_cool',
    });
  }, [ready, profile.onboarded, profile.name, profile.speciesId, effectiveStageLevel, tasks, evolution.streakDays, evolution.affection]);

  useEffect(() => {
    const onWidgetLaunch = () => {
      if (!profileRef.current.onboarded) return;
      if (profileRef.current.voiceInputMode === 'ptt') {
        showTransientSubtitle('来啦！按住下方中间按钮直接对我说就行', '桌面小组件唤醒', 3400);
      } else if (!profileRef.current.alwaysOnVoice) {
        updateProfile({ ...profileRef.current, alwaysOnVoice: true });
        showTransientSubtitle('来啦！我已经打开耳朵，直接说吧', '桌面小组件唤醒', 3200);
      } else {
        setMood('listening');
        showTransientSubtitle('在呢在呢，直接开口说话就行！', '桌面小组件唤醒', 3000);
      }
    };
    window.addEventListener('moss:launch-mode', onWidgetLaunch);
    return () => window.removeEventListener('moss:launch-mode', onWidgetLaunch);
  }, [showTransientSubtitle, updateProfile]);

  // Proactive Life-Rhythm Companion (Morning / Low Battery / Late Night / Stretch Break)
  useEffect(() => {
    if (!ready || !profile.onboarded || !profile.permissions.proactiveReminders) return;
    const checkMoment = () => {
      if (
        mood === 'speaking' ||
        mood === 'thinking' ||
        showGuidedIntro ||
        turnBusyRef.current ||
        isStreamingSpeakingRef.current ||
        streamingQueueRef.current?.isPlaying()
      ) {
        return;
      }
      const openTasks = tasks.filter((t) => !t.done);
      const sessionMinutes = (Date.now() - sessionStartMsRef.current) / 60_000;
      const moment = evaluateProactiveMoment({
        petName: profileRef.current.name || 'Moss',
        stageLevel: effectiveStageRef.current,
        battery: batteryInfo.battery,
        charging: batteryInfo.charging,
        pendingTaskCount: openTasks.length,
        topTaskTitle: openTasks[0]?.title,
        sessionMinutes,
      });
      if (!moment) return;
      void speakProactiveLine(moment.text, moment.mood, moment.badge, moment.actionId);
    };
    const firstTimer = window.setTimeout(checkMoment, 4500);
    const interval = window.setInterval(checkMoment, 60_000);
    return () => {
      window.clearTimeout(firstTimer);
      window.clearInterval(interval);
    };
  }, [
    ready,
    profile.onboarded,
    profile.permissions.proactiveReminders,
    batteryInfo.battery,
    batteryInfo.charging,
    tasks,
    mood,
    showGuidedIntro,
    showTransientSubtitle,
    scheduleIdleReturn,
  ]);

  const handleCareInteract = useCallback(
    async (type: CareInteractionType) => {
      if (careBusy) return;
      const isSpeakingNow = () =>
        moodRef.current === 'speaking' ||
        isStreamingSpeakingRef.current ||
        Boolean(streamingQueueRef.current?.isPlaying());
      setCareBusy(true);
      setInteractionEffect({ type, seq: Date.now() });
      trackFeatureUse('care_interact');
      if (!isSpeakingNow()) {
        setMood(type === 'checkin' ? 'celebrate' : 'idle');
      }
      try {
        const res = await interactServerCare(type);
        if (res.state) {
          setEvolution(res.state);
        }
        const achTitle = res.newlyUnlockedAchievements?.[0]?.title;
        if (achTitle) {
          triggerOverheadToast(
            {
              type: 'achievement',
              primary: `解锁成就 · ${achTitle}`,
              secondary: res.xpGained > 0 ? `+${res.xpGained} XP` : undefined,
            },
            2600
          );
        } else if (type === 'pet') {
          triggerOverheadToast({
            type: 'pet',
            primary: '好感度 +3',
            secondary: res.xpGained > 0 ? `+${res.xpGained} XP` : '很享受你的摸摸',
          });
        } else if (type === 'feed') {
          triggerOverheadToast({
            type: 'feed',
            primary: '饱食度 +18 · 好感 +4',
            secondary: res.xpGained > 0 ? `+${res.xpGained} XP` : '好吃！',
          });
        } else {
          triggerOverheadToast({
            type: 'checkin',
            primary: res.cooldownActive ? '今日已打卡' : `连签第 ${res.state?.streakDays ?? 1} 天`,
            secondary: res.xpGained > 0 ? `+${res.xpGained} XP` : undefined,
          });
        }
        if (res.evolutionEvent?.evolved) {
          setEvolvingTrigger(Date.now());
          showTransientSubtitle(
            res.evolutionEvent.celebrationLine,
            `✨ 进化成功 · Lv.${res.evolutionEvent.toLevel} ${res.evolutionEvent.newTitle}`,
            6500
          );
        }
        if (!isSpeakingNow()) {
          scheduleIdleReturn(1800);
        }
      } catch {
        triggerOverheadToast({
          type,
          primary: type === 'pet' ? '好感度 +3' : type === 'feed' ? '饱食度 +18' : '打卡成功',
        });
        if (!isSpeakingNow()) {
          scheduleIdleReturn(1400);
        }
      } finally {
        setCareBusy(false);
      }
    },
    [careBusy, showTransientSubtitle, scheduleIdleReturn, triggerOverheadToast, trackFeatureUse]
  );

  const handleOpenHistory = useCallback(async () => {
    setShowEvolutionDrawer(false);
    setShowHistorySheet(true);
    setHistoryLoading(true);
    try {
      const [hRes, mRes] = await Promise.all([
        fetchChatHistory().catch(() => ({ ok: false, history: [] as PersistedChatTurn[] })),
        fetchMemories().catch(() => ({ ok: false, memories: [] as MemoryFact[] })),
      ]);
      setPersistedHistory(hRes.history || []);
      setMemories(mRes.memories || []);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const handleSelectSpecies = useCallback(
    (speciesId: SpeciesId) => {
      updateProfile({ ...profileRef.current, speciesId });
      setEvolution((prev) => ({ ...prev, speciesId }));
      setInteractionEffect({ type: 'checkin', seq: Date.now() });
      const label =
        speciesId === 'cyber_cat'
          ? '赛博折耳猫'
          : speciesId === 'storm_cloud'
            ? '暴躁小雷云'
            : '酷拽便便';
      triggerOverheadToast({
        type: 'achievement',
        primary: `已切换形态 · ${label}`,
      });
    },
    [updateProfile, triggerOverheadToast]
  );

  const handlePoke = () => {
    if (!profile.onboarded) return;
    setPokeCount((c) => c + 1);
    void handleCareInteract('pet');
  };

  const startGuidedSelfIntro = useCallback(
    async (targetProfile: MossProfile) => {
      setShowGuidedIntro(true);
      setGuideStep(0);
      setMood('thinking');
      try {
        const reply = await sendAgentMessage(
          `我刚把你孵化出来，给你起名叫${targetProfile.name}！请你以 Lv.1 萌芽小便便软萌可爱的口吻，用 3~4 句活泼自然的话做个完整自我介绍并引导我上手：1. 介绍自己现在是刚破壳的 Lv.1 小萌娃，多聊天办实事攒经验可以一路进化成 Lv.5 酷拽完全体；2. 告诉我可以点下面中间话筒直接跟你说话、左边看待办、右边打字、左上角小胶囊看进化图鉴；3. 举例你能帮我查热点新闻弹浮窗、设闹钟、记日历，邀请我马上开口或点下面示例试试！`,
          [],
          {
            clientCapabilities: {
              platform: isNativeAndroid() ? 'android' : 'web',
              permissions: targetProfile.permissions,
            },
          }
        );
        presentAgentResponse({
          ...reply,
          actionBadge: `Lv.1 ${targetProfile.name} 已破壳`,
        });
      } catch {
        setMood('idle');
      }
    },
    [presentAgentResponse]
  );

  const handleCompleteOnboarding = async (next: MossProfile) => {
    setIntroSpeaking(false);
    setIntroAudioLevel(0);
    setExternalOutputAudioLevel(0);
    setActionQueue(null);
    setActionOverride(null);

    const freshEvo = createInitialEvolutionState(next.speciesId || 'poop_cool');
    setEvolution(freshEvo);
    setHatchTrigger(Date.now());
    const merged: MossProfile = {
      ...next,
      onboarded: true,
      evolution: freshEvo,
      voice: 'Bella',
    };
    updateProfile(merged);
    await resetServerEvolution(merged.speciesId || 'poop_cool').catch(() => {});
    // Pre-request microphone permission cleanly right on hatch so voice works immediately
    void requestMicrophonePermission().catch(() => {});

    const standaloneCfg = getStandaloneConfig();
    trackTelemetryEvent('feature_use', {
      feature: 'onboarding_done',
      stageLevel: 1,
      speciesId: merged.speciesId || 'poop_cool',
      uiTheme: merged.uiTheme || 'cream',
      llmModel: standaloneCfg.llmModel,
      runMode: standaloneCfg.runMode,
      appVersion: '5.0.0',
    });

    if (standaloneCfg.runMode !== 'server') {
      const welcomeLine = '破壳啦！主人你好呀，我现在是 Lv.1 小萌娃，直接对我说话就行！';
      setMood('celebrate');
      showTransientSubtitle(welcomeLine, `Lv.1 ${merged.name} 已破壳`, 7800);
      if (merged.voiceOutput) {
        continuousRef.current?.pauseForTts();
        try {
          const tts = await synthesizeBailianTts(welcomeLine, 'Bella', 'Momo');
          setMood('speaking');
          playQwen3Audio(tts?.audioDataUrl, welcomeLine, {
            onEnd: () => {
              scheduleIdleReturn(1400);
              continuousRef.current?.resumeAfterTts();
            },
          });
        } catch {
          playQwen3Audio(null, welcomeLine, {
            onEnd: () => {
              scheduleIdleReturn(1400);
              continuousRef.current?.resumeAfterTts();
            },
          });
        }
      } else {
        scheduleIdleReturn(2600);
      }
      return;
    }

    await startGuidedSelfIntro(merged);
  };

  const handlePreviewStage = async (level: EvolutionStageLevel | null) => {
    try {
      const res = await setServerEvolutionPreview(level);
      setEvolution(res.evolution);
      const spec = getStageSpec(getEffectiveStageLevel(res.evolution));
      showTransientSubtitle(
        level ? `已切换预览 Lv.${level} ${spec.title}（音色：${spec.fixedVoice}）` : `已恢复真实成长等级 Lv.${res.evolution.stageLevel}`,
        level ? `预览 Lv.${level}` : '真实等级',
        3200
      );
    } catch {
      setEvolution((prev) => ({ ...prev, previewStageOverride: level }));
    }
  };

  const handleTriggerEvolutionDemo = async (targetLevel: EvolutionStageLevel) => {
    setShowEvolutionDrawer(false);
    setEvolvingTrigger(Date.now());
    await handlePreviewStage(targetLevel);
    const spec = getStageSpec(targetLevel);
    showTransientSubtitle(
      `哇！进化成 Lv.${targetLevel}「${spec.title}」啦！快开口跟我聊聊听听我的新声音！`,
      `✨ 进化演示 · Lv.${targetLevel}`,
      5200
    );
  };

  const handleSandboxCrash = useCallback(
    (snap: SandboxSnapshot, errorMsg: string) => {
      markSandboxUnhealthy(snap.versionId, errorMsg);
      setSandboxSnapshots(loadSandboxSnapshots());
      setActiveSandbox(null);
      setSandboxFault(true);
      setLastSandboxError(errorMsg);
      setMood('tsundere');
      setActionOverride('lv5_bug_bandaid');
      showTransientSubtitle(
        `哎呀糟糕，我把自己刚才加的挂件代码写歪了（${errorMsg.slice(0, 48)}），你可以回滚，或者直接说“把刚才写坏的修好”！`,
        '🩹 沙盒已熔断保护',
        7500
      );
    },
    [showTransientSubtitle]
  );

  const handleTestSandboxCrash = () => {
    setShowEvolutionDrawer(false);
    const broken = saveSandboxSnapshot({
      prompt: '测试故障注入：旋转皇冠脚本异常',
      mode: 'overlay_html',
      htmlCode:
        '<div style="color:#ff6b7a;padding:12px">Loading crown...</div><script>setTimeout(function(){ throw new Error("ReferenceError: crownRadius is not defined"); }, 220);</script>',
    });
    setSandboxSnapshots(loadSandboxSnapshots());
    setActiveSandbox(broken);
    setSandboxFault(false);
  };

  const handleRequestSandboxRepair = () => {
    setShowEvolutionDrawer(false);
    const fault = getLastSandboxFault();
    void handleUserMessage(
      '把刚才写坏的 HTML 挂件代码正儿八经修好再重新装上',
      false,
      fault
        ? {
            sandboxCrash: {
              brokenHtml: fault.snapshot.htmlCode,
              errorMessage: fault.error,
              prompt: fault.snapshot.prompt,
            },
          }
        : undefined
    );
  };

  const handleRollbackSandbox = () => {
    const prev = rollbackSandboxToHealthy();
    setSandboxSnapshots(loadSandboxSnapshots());
    setActiveSandbox(prev);
    setSandboxFault(false);
    setLastSandboxError(null);
    showTransientSubtitle(
      prev ? `已回滚到健康快照：${prev.prompt}` : '已卸下异常沙盒，恢复清爽原装形态',
      '↺ 已回滚',
      3000
    );
  };

  const handleResetHatch = async () => {
    setShowEvolutionDrawer(false);
    setIntroSpeaking(false);
    setIntroAudioLevel(0);
    setExternalOutputAudioLevel(0);
    await resetServerEvolution('poop_cool').catch(() => {});
    const fresh = createInitialEvolutionState('poop_cool');
    setEvolution(fresh);
    setActiveSandbox(null);
    setSandboxFault(false);
    updateProfile({
      ...profile,
      onboarded: false,
      speciesId: 'poop_cool',
      voice: 'Bella',
      evolution: fresh,
    });
  };

  const handleToggleTask = async (id: string) => {
    try {
      const updated = await toggleServerTask(id);
      setTasks(updated);
      const xpRes = await addServerEvolutionXp(25, 'task_toggle').catch(() => null);
      if (xpRes?.evolution) {
        setEvolution(xpRes.evolution);
        if (xpRes.evolutionEvent?.evolved) setEvolvingTrigger(Date.now());
      }
    } catch {
      // ignore
    }
  };

  const handleVisionImage = useCallback(
    async (imageDataUrl: string) => {
      const prompt = textDraft.trim();
      setTextDraft('');
      setShowKeyboard(false);
      abortInFlightTurn();
      setInterimText('');
      setSubtitle('');
      setActionBadge('');
      setMood('thinking');
      setThinkingStatus('正在识图并精准检索…');
      continuousRef.current?.pauseForTts();
      trackFeatureUse('vision_search');
      try {
        const reply = await sendVisionSearch(imageDataUrl, prompt);
        setHistory((prev) => [
          ...prev,
          { role: 'user', content: prompt ? `[识图] ${prompt}` : '[拍照识图搜索]', timestamp: Date.now() },
          { role: 'assistant', content: reply.text, mood: reply.mood, timestamp: Date.now() },
        ]);
        presentAgentResponse(reply);
      } catch (err) {
        setThinkingStatus('');
        setMood('idle');
        continuousRef.current?.resumeAfterTts();
        showTransientSubtitle(`识图搜索失败：${(err as Error).message}`, '识图提示', 4500);
      }
    },
    [abortInFlightTurn, presentAgentResponse, showTransientSubtitle, textDraft, trackFeatureUse]
  );

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textDraft.trim()) return;
    const msg = textDraft;
    setTextDraft('');
    setShowKeyboard(false);
    void handleUserMessage(msg, false);
  };

  const handleResolveConfirm = async (id: string, approved: boolean) => {
    try {
      const res = await resolveServerConfirmation(id, approved);
      setPendingConfirmations(res.pending || []);
      showTransientSubtitle(
        approved ? '已按你的授权执行高危操作' : '已拦截并取消该高危操作',
        res.result?.actionBadge || (approved ? '已放行' : '已拒绝'),
        3500
      );
    } catch {
      // ignore
    }
  };

  const handleEmergencyStop = async () => {
    abortInFlightTurn();
    void hideOperatorOverlay().catch(() => {});
    try {
      const res = await triggerEmergencyStop();
      setMood('idle');
      showTransientSubtitle('已触发急停锁定！', res.actionBadge || '急停已生效', 3800);
    } catch {
      // ignore
    }
  };

  const pendingCount = tasks.filter((t) => !t.done).length;
  const vpActive = Boolean(
    profile.voiceprint.enabled && !profile.voiceprint.guestAllowed && profile.voiceprint.ownerVector
  );
  const moodShort = MOOD_SHORT_LABELS[mood];
  const stageDisplayLevel: EvolutionStageLevel = !profile.onboarded ? 5 : effectiveStageLevel;
  const stageDisplayMood: MossMood = !profile.onboarded
    ? introSpeaking
      ? 'speaking'
      : 'idle'
    : mood;
  const stageDisplayAudioLevel = !profile.onboarded
    ? introSpeaking
      ? introAudioLevel
      : 0
    : micLevel;

  return (
    <div className="viewport-shell" data-ui-theme={profile.uiTheme || 'cream'}>
      <main className="phone-frame">
        {/* Zone 2: 100% Unobstructed 5-Stage Multi-Species True 3D Live Stage */}
        <Moss3DStage
          speciesId={profile.speciesId}
          stageLevel={stageDisplayLevel}
          evolvingTrigger={evolvingTrigger}
          hatchTrigger={hatchTrigger}
          sandboxFault={sandboxFault}
          lowBattery={lowBattery}
          mood={stageDisplayMood}
          micLevel={stageDisplayAudioLevel}
          strangerFlash={strangerFlash}
          actionOverride={actionOverride}
          actionQueue={actionQueue}
          interactionEffect={interactionEffect}
          customGlbUrl={customGlbUrl}
          onActiveActionChange={(_id, label) => setActiveActionLabel(label)}
          onActionDone={() => setActionOverride(null)}
          onPoke={handlePoke}
        />

        {/* Isolated HTML Self-Evolution Sandbox Overlay (zero allow-same-origin + crash watchdog) */}
        {ready && profile.onboarded && activeSandbox && (
          <AvatarSandboxLayer
            snapshot={activeSandbox}
            mood={mood}
            audioLevel={outAudioLevel}
            stageLevel={effectiveStageLevel}
            pokeCount={pokeCount}
            onCrash={handleSandboxCrash}
          />
        )}

        {/* Zone 1: Ultra-Minimal Top-Left Mini Capsule (<= 30px height, ALL drawers tucked inside!) */}
        {ready && profile.onboarded && (
          <header className="top-header minimal-v2">
            <button
              type="button"
              className="mini-life-capsule"
              onClick={() => setShowEvolutionDrawer(true)}
              aria-label="打开生命中枢"
            >
              <span className={`live-dot ${mood}`} />
              <span className="mini-capsule-name">{profile.name}</span>
              {moodShort && <span className="mini-capsule-state">· {moodShort}</span>}
              <span className="mini-capsule-lv">
                {previewSecLeft !== null && previewSecLeft > 0
                  ? `预览 Lv.${effectiveStageLevel} · ${previewSecLeft}s`
                  : `Lv.${effectiveStageLevel}`}
              </span>
              {vpActive && (
                <span className="vp-mini-badge" title="主人声纹锁已开启">
                  <ShieldCheck size={11} />
                </span>
              )}
            </button>

            <button
              type="button"
              className={`mini-voice-mode-pill ${voiceInputMode === 'ptt' ? 'is-ptt' : ''}`}
              onClick={handleToggleVoiceInputMode}
              aria-label="切换收音模式"
              title="点击切换自动收音或按住说话"
            >
              {voiceInputMode === 'ptt' ? (
                <>
                  <Hand size={12} strokeWidth={2} />
                  <span>按住说</span>
                </>
              ) : (
                <>
                  <Radio size={12} strokeWidth={2} />
                  <span>自动听</span>
                </>
              )}
            </button>
          </header>
        )}

        {/* Overhead Floating Care Toast (renders right above Moss's head, never hijacks dialogue box!) */}
        {ready && profile.onboarded && <OverheadCareToast item={overheadToast} />}

        {/* Floating Focus Pomodoro Pill */}
        {ready && profile.onboarded && (
          <FocusTimerPill
            active={focusTimer.active}
            label={focusTimer.label}
            totalSeconds={focusTimer.totalSeconds}
            onComplete={(lbl) => {
              setFocusTimer((prev) => ({ ...prev, active: false }));
              setInteractionEffect({ type: 'checkin', seq: Date.now() });
              triggerOverheadToast({ type: 'achievement', primary: `专注完成 · ${lbl}` }, 3000);
              void speakProactiveLine(
                `太棒啦！「${lbl}」专注倒计时圆满完成，起来活动一下喝口水吧！`,
                'celebrate',
                '专注达成'
              );
            }}
            onClose={() => setFocusTimer((prev) => ({ ...prev, active: false }))}
          />
        )}

        {/* In-App OTA Update Banner (only shown when cloud versionCode > local) */}
        {ready && profile.onboarded && remoteVersion && !updateDismissed && (
          <UpdateBanner
            remoteVersion={remoteVersion}
            onUpdate={() => {
              const targetUrl = remoteVersion.apkUrl.startsWith('http')
                ? remoteVersion.apkUrl
                : getApkDownloadUrl();
              void nativePhoneBridge.openDownloadUrl(targetUrl);
            }}
            onDismiss={() => setUpdateDismissed(true)}
          />
        )}

        {/* High-Risk Confirmation Card (only shown when PC companion bridge queues an action) */}
        {ready && profile.onboarded && pendingConfirmations.length > 0 && (
          <div className="confirm-banner">
            <div className="confirm-title">⚠ 高危操作待确认</div>
            <div className="confirm-desc">{pendingConfirmations[0].summary}</div>
            <div className="confirm-actions">
              <button
                className="confirm-btn reject"
                onClick={() => handleResolveConfirm(pendingConfirmations[0].id, false)}
              >
                拒绝
              </button>
              <button
                className="confirm-btn approve"
                onClick={() => handleResolveConfirm(pendingConfirmations[0].id, true)}
              >
                批准执行
              </button>
            </div>
          </div>
        )}

        {/* Interactive Non-Blocking Self-Intro & Capability Guide Overlay */}
        {ready && profile.onboarded && (
          <GuidedIntroOverlay
            visible={showGuidedIntro}
            step={guideStep}
            petName={profile.name}
            onStepChange={setGuideStep}
            onTryPrompt={(prompt) => {
              setShowGuidedIntro(false);
              void handleUserMessage(prompt, false);
            }}
            onDismiss={() => setShowGuidedIntro(false)}
          />
        )}

        {/* V4.0: 1-Tap Phone Control Accessibility Guide Hint (shown when tool hits ACCESSIBILITY_NOT_ENABLED) */}
        {ready && profile.onboarded && showAccessibilityPrompt && !phoneControlEnabled && !pendingInteraction && (
          <div
            style={{
              position: 'absolute',
              left: 14,
              right: 14,
              bottom: 142,
              zIndex: 20,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '10px 13px',
              borderRadius: 16,
              background: 'var(--moss-sheet-bg, var(--moss-surface, rgba(255, 250, 243, 0.94)))',
              border: '1px solid var(--moss-accent, #ff6b6b)',
              boxShadow: '0 10px 28px rgba(0, 0, 0, 0.16)',
              backdropFilter: 'blur(18px)',
              WebkitBackdropFilter: 'blur(18px)',
              color: 'var(--moss-text-primary, var(--moss-ink, #2b241f))',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <Smartphone size={17} style={{ color: 'var(--moss-accent, #ff6b6b)', flexShrink: 0 }} />
              <div style={{ fontSize: 12.5, lineHeight: 1.4 }}>
                <div style={{ fontWeight: 700 }}>需要开启无障碍权限</div>
                <div style={{ fontSize: 11.5, opacity: 0.78 }}>
                  开启「小V 手机助手」后即可帮你操控手机 App
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => {
                  setShowAccessibilityPrompt(false);
                  setPhoneControlGuideOpen(true);
                }}
                style={{
                  border: 'none',
                  borderRadius: 10,
                  padding: '6px 11px',
                  background: 'var(--moss-accent, #ff6b6b)',
                  color: '#ffffff',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                去开启
              </button>
              <button
                type="button"
                onClick={() => setShowAccessibilityPrompt(false)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--moss-text-secondary, rgba(43, 36, 31, 0.65))',
                  fontSize: 12,
                  padding: '4px 5px',
                  cursor: 'pointer',
                }}
              >
                稍后
              </button>
            </div>
          </div>
        )}

        {/* V4.0: Structured Interaction / Risk-Gate Approval Prompt Card above bottom dock */}
        {ready && profile.onboarded && pendingInteraction && (
          <div
            style={{
              position: 'absolute',
              left: 14,
              right: 14,
              bottom: 132,
              zIndex: 22,
            }}
          >
            <InteractionPromptCard
              interaction={pendingInteraction}
              busy={interactionBusy}
              onSelect={(choice) => void handleResolveInteraction(choice)}
              onDismiss={() => setPendingInteraction(null)}
            />
          </div>
        )}

        {/* Strict 1~2 Line Audio-Synced Rolling Subtitle + Restrained Thinking Dots */}
        {ready && profile.onboarded && (
          <LiveSubtitle
            text={subtitle}
            interimText={interimText}
            actionBadge={actionBadge}
            isSpeaking={mood === 'speaking'}
            isThinking={mood === 'thinking'}
            thinkingStatus={thinkingStatus}
            onFinished={() => {
              if (subtitleTimerRef.current) window.clearTimeout(subtitleTimerRef.current);
              subtitleTimerRef.current = window.setTimeout(() => {
                setSubtitle('');
                setActionBadge('');
              }, 2200);
            }}
          />
        )}

        {/* Zone 3: Wanyiwan-Style Liquid/Cracked-Glass 3-Button Dock (Left: 待办 | Center: 音频 | Right: 输入) */}
        {ready && profile.onboarded && (
          <LiquidBottomDock
            alwaysOnVoice={profile.alwaysOnVoice}
            voiceInputMode={voiceInputMode}
            isListening={isListening}
            isSpeaking={mood === 'speaking'}
            isPttHolding={isPttHolding}
            micLevel={micLevel}
            pendingTaskCount={pendingCount}
            showTasks={showTasks}
            showKeyboard={showKeyboard}
            textDraft={textDraft}
            petName={profile.name}
            highlightSlot={showGuidedIntro && guideStep === 1 ? 'voice' : null}
            onToggleTasks={() => {
              setShowKeyboard(false);
              setShowTasks(true);
            }}
            onVoicePress={() => {
              void handleVoiceOrbPress();
            }}
            onPttStart={() => {
              abortInFlightTurn();
              if (utteranceCommitTimerRef.current) {
                window.clearTimeout(utteranceCommitTimerRef.current);
                utteranceCommitTimerRef.current = null;
              }
              void pttRef.current?.startHold();
            }}
            onPttEnd={(cancelled) => {
              pttRef.current?.endHold(cancelled);
            }}
            onToggleKeyboard={() => setShowKeyboard((v) => !v)}
            onChangeText={setTextDraft}
            onSubmitText={handleSendText}
            onPickImage={(imgUrl) => void handleVisionImage(imgUrl)}
          />
        )}

        {/* In-App Floating Interactive Card / Browser Fallback Sheet + Corner Companion Bubble */}
        <FloatingStageSheet
          visible={sheetState.visible}
          mode={sheetState.mode}
          title={sheetState.title}
          html={sheetState.html}
          url={sheetState.url}
          summaryCards={sheetState.summaryCards}
          stageLevel={effectiveStageLevel}
          petName={profile.name}
          onClose={() => setSheetState((s) => ({ ...s, visible: false }))}
          onAskMoss={(ctx) => {
            setSheetState((s) => ({ ...s, visible: false }));
            const summary: ActiveBrowserSummary = {
              url: ctx.url || '',
              title: ctx.title,
              text: ctx.text,
            };
            activeBrowserSummaryRef.current = summary;
            void handleUserMessage(
              `帮我用两三句话总结一下《${ctx.title}》的重点`,
              false,
              { activeBrowserSummary: summary }
            );
          }}
        />

        {/* V5.0 Lv.5 Cool Mascot Showcase -> API Key Gate -> Lv.1 Hatching Onboarding */}
        {ready && !profile.onboarded && (
          <OnboardingFlow
            initialProfile={profile}
            voices={voices}
            onIntroSpeakingChange={(speaking, act) => {
              setIntroSpeaking(speaking);
              if (speaking) {
                if (act === 1) {
                  setActionOverride(null);
                  setActionQueue(['lv5_alarm_snap', 'lv5_summon_browser', 'lv5_coffee_toast']);
                } else if (act === 2) {
                  setActionOverride('lv5_summon_browser');
                } else if (act === 3) {
                  setActionOverride('lv5_coffee_toast');
                }
              } else {
                setActionQueue(null);
                setActionOverride(null);
              }
            }}
            onIntroAudioLevel={(rms) => {
              setIntroAudioLevel(rms);
              setExternalOutputAudioLevel(rms);
            }}
            onVerifyBailianKey={(apiKey, model) => verifyBailianApiKey(apiKey, model)}
            onSaveStandaloneConfig={(cfg) => {
              saveStandaloneConfig(cfg);
              setServerEpoch((e) => e + 1);
            }}
            onRequestCorePermissions={async () => {
              await nativePhoneBridge.requestAllCorePermissions().catch(() => {});
            }}
            onComplete={handleCompleteOnboarding}
          />
        )}

        {/* All-in-One Life Hub Drawer (Evolution / Actions / HTML Sandbox / Quick Settings) */}
        {showEvolutionDrawer && (
          <EvolutionDrawer
            profile={profile}
            evolution={evolution}
            effectiveStageLevel={effectiveStageLevel}
            voices={voices}
            stageActions={stageActions}
            activeActionLabel={activeActionLabel}
            sandboxSnapshots={sandboxSnapshots}
            activeSandboxId={activeSandbox?.versionId ?? null}
            lastSandboxError={lastSandboxError}
            customGlbUrl={customGlbUrl}
            speciesCatalog={speciesCatalog}
            quota={quota}
            careBusy={careBusy}
            onCareInteract={handleCareInteract}
            onSelectSpecies={handleSelectSpecies}
            onOpenHistory={() => void handleOpenHistory()}
            onStartQuickFocus={() => {
              setShowEvolutionDrawer(false);
              setFocusTimer({ active: true, label: '25分钟深度专注', totalSeconds: 1500 });
            }}
            onClose={() => setShowEvolutionDrawer(false)}
            onChangeProfile={updateProfile}
            onPreviewStage={handlePreviewStage}
            onTriggerEvolutionDemo={handleTriggerEvolutionDemo}
            onPlayAction={(actionId) => {
              setShowEvolutionDrawer(false);
              setActionQueue(null);
              setActionOverride(actionId);
            }}
            onPlayRandomCombo={() => {
              setShowEvolutionDrawer(false);
              setActionOverride(null);
              setActionQueue(buildStageShowcaseCombo(effectiveStageLevel, 6));
            }}
            onSelectSandbox={(versionId) => {
              const selected = selectSandboxVersion(versionId);
              setSandboxSnapshots(loadSandboxSnapshots());
              setActiveSandbox(selected);
              setSandboxFault(false);
            }}
            onRollbackSandbox={handleRollbackSandbox}
            onRequestSandboxRepair={handleRequestSandboxRepair}
            onTestSandboxCrash={handleTestSandboxCrash}
            onOpenFullSettings={() => {
              setShowEvolutionDrawer(false);
              setShowSettings(true);
            }}
            onReplayGuide={() => {
              setShowEvolutionDrawer(false);
              void startGuidedSelfIntro(profile);
            }}
            onResetHatch={handleResetHatch}
          />
        )}

        {/* Full Phone-First Settings & Hidden PC Extension */}
        {showSettings && (
          <SettingsSheet
            profile={profile}
            voices={voices}
            onChange={updateProfile}
            onClose={() => setShowSettings(false)}
            onTestProactive={triggerProactiveCheckIn}
            onEmergencyStop={handleEmergencyStop}
            customGlbUrl={customGlbUrl}
            onSelectGlbUrl={setCustomGlbUrl}
            onReconnectServer={() => setServerEpoch((v) => v + 1)}
            phoneControlEnabled={phoneControlEnabled}
            onOpenPhoneControlGuide={() => {
              setShowSettings(false);
              setPhoneControlGuideOpen(true);
            }}
            onOpenConnectorHub={() => {
              setShowSettings(false);
              setConnectorHubOpen(true);
            }}
          />
        )}

        {/* Persistent Chat History & Structured Long-Term Memory Sheet */}
        {showHistorySheet && (
          <ChatHistorySheet
            history={persistedHistory}
            memories={memories}
            loading={historyLoading}
            petName={profile.name}
            onClose={() => setShowHistorySheet(false)}
            onClearHistory={async () => {
              await clearChatHistory().catch(() => {});
              setPersistedHistory([]);
              setHistory([]);
            }}
            onReplayVoice={async (text) => {
              abortInFlightTurn();
              const res = await synthesizeVoiceLine(text, profile.voice);
              playQwen3Audio(res.audioDataUrl, text, {});
            }}
            onAddMemory={async (content, category) => {
              const res = await addMemoryFact(content, category);
              if (res.memories) setMemories(res.memories);
            }}
            onDeleteMemory={async (id) => {
              const res = await deleteMemoryFact(id);
              if (res.memories) setMemories(res.memories);
            }}
          />
        )}

        {/* Tasks & Continuous Watch Monitor Drawer */}
        {showTasks && (
          <TasksSheet
            petName={profile.name}
            tasks={tasks}
            watches={watches}
            watchBusyId={watchBusyId}
            onToggleTask={handleToggleTask}
            onTriggerProactive={triggerProactiveCheckIn}
            onCreateWatch={handleCreateWatch}
            onDeleteWatch={handleDeleteWatch}
            onRunWatchNow={handleRunWatchNow}
            onClose={() => setShowTasks(false)}
            serverUrl={effectiveServerUrl}
            accessToken={remoteConfig.accessToken}
            deviceId={activeDeviceId}
            onToast={(msg) => showTransientSubtitle(msg, '提示', 3200)}
          />
        )}

        {/* V4.0: 3-Step Android Phone Control Accessibility Guide & Authorization Presets */}
        <PhoneControlGuideSheet
          open={phoneControlGuideOpen}
          onClose={() => setPhoneControlGuideOpen(false)}
          authPreset={profile.authPreset || 'smart'}
          onChangeAuthPreset={(preset) =>
            updateProfile({ ...profileRef.current, authPreset: preset })
          }
          onStatusChanged={(enabled) => {
            setPhoneControlEnabled(enabled);
            if (enabled) setShowAccessibilityPrompt(false);
          }}
        />

        {/* V4.0: Zero-Config Connector, Skills & Deliverable Hub */}
        <ConnectorHubSheet
          open={connectorHubOpen}
          onClose={() => setConnectorHubOpen(false)}
          serverUrl={effectiveServerUrl}
          accessToken={remoteConfig.accessToken}
          deviceId={activeDeviceId}
          phoneControlEnabled={phoneControlEnabled}
          onOpenPhoneControlGuide={() => {
            setConnectorHubOpen(false);
            setPhoneControlGuideOpen(true);
          }}
          onToast={(msg) => showTransientSubtitle(msg, '提示', 3200)}
        />
      </main>
    </div>
  );
};

export default App;
