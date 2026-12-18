import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  RotateCcw,
  Sparkles,
  Volume2,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  RECOMMENDED_DEFAULT_PERMISSIONS,
  type MossProfile,
  type UiThemeId,
  type VoiceOption,
} from '../types';
import { createInitialEvolutionState, type SpeciesId } from '../core/evolutionTypes';

export interface OnboardingFlowProps {
  /** V5.0 preferred profile prop */
  initialProfile?: MossProfile;
  /** Backward-compatible profile prop for existing callers */
  profile?: MossProfile;
  /** Backward-compatible optional voices list */
  voices?: VoiceOption[];
  onComplete: (nextProfile: MossProfile) => void;
  /** Backward-compatible optional core permission hook */
  onRequestCorePermissions?: () => Promise<void>;
  /** Live audio RMS callback (0..1) + speaking state so App.tsx drives Lv.5 3D mouth lip-sync & cool choreography! */
  onIntroSpeakingChange?: (speaking: boolean, act: 1 | 2 | 3) => void;
  onIntroAudioLevel?: (rms: number) => void;
  /** Optional custom verifier; defaults to direct Bailian verify call inside OnboardingFlow */
  onVerifyBailianKey?: (
    apiKey: string,
    model: string
  ) => Promise<{ ok: boolean; error?: string; latencyMs?: number }>;
  /** Saves verified standalone Bailian config */
  onSaveStandaloneConfig?: (cfg: {
    bailianApiKey: string;
    llmModel: string;
    runMode: 'standalone' | 'server';
  }) => void;
}

type ActNumber = 1 | 2 | 3;
type BailianModelId = 'qwen-flash' | 'qwen-plus';
type HatchSpeciesChoice = Extract<SpeciesId, 'poop_cool' | 'cyber_cat' | 'storm_cloud'>;

interface VerifyState {
  status: 'idle' | 'verifying' | 'ok' | 'error';
  message: string;
  latencyMs?: number;
}

const BAILIAN_CONSOLE_URL = 'https://bailian.console.aliyun.com';
const BAILIAN_ENDPOINT =
  'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
const BAILIAN_SEARCH_KEYWORD = '阿里云百炼 API Key';

const ACT_AUDIO_SRC: Record<ActNumber, string> = {
  1: './audio/lv5_intro_1.wav',
  2: './audio/lv5_intro_2_key.wav',
  3: './audio/lv5_intro_3_play.wav',
};

const ACT_SUBTITLES: Record<ActNumber, string> = {
  1: '“哟，总算等到你了！我叫小V，这就是我满级 Lv.5 酷拽完全体的样子。以后聊天解闷、搜热点、管待办、定日程，甚至直接帮你操作手机，全包在我身上！”',
  2: '“去浏览器搜「阿里云百炼」，注册领免费额度或充几块钱，拿到 sk- 开头的 API Key 贴进来验证通过就行！”',
  3: '“我这副 Lv.5 只是提前亮个相，等下会变回 Lv.1 小萌娃！多聊天、办实事、摸摸喂喂我，就能一路升级变回完全体～”',
};

const MODEL_OPTIONS: Array<{
  id: BailianModelId;
  name: string;
  tag: string;
  desc: string;
}> = [
  {
    id: 'qwen-flash',
    name: 'qwen-flash',
    tag: '最省钱 · 推荐',
    desc: '几毛/百万字',
  },
  {
    id: 'qwen-plus',
    name: 'qwen-plus',
    tag: '更聪明',
    desc: '均衡主力',
  },
];

const SPECIES_PILLS: Array<{
  id: HatchSpeciesChoice;
  emoji: string;
  label: string;
}> = [
  { id: 'poop_cool', emoji: '🍦', label: '酷拽便便' },
  { id: 'cyber_cat', emoji: '🐱', label: '赛博折耳猫' },
  { id: 'storm_cloud', emoji: '⛈️', label: '暴躁小雷云' },
];

const FALLBACK_PROFILE: MossProfile = {
  onboarded: false,
  name: '小V',
  speciesId: 'poop_cool',
  persona: 'demon_prince',
  voice: 'Bella',
  cyberTheme: 'pearl',
  uiTheme: 'cream',
  alwaysOnVoice: true,
  voiceOutput: true,
  voiceprint: {
    enabled: false,
    guestAllowed: false,
    threshold: 0.84,
    ownerVector: null,
    enrolledAt: null,
  },
  permissions: { ...RECOMMENDED_DEFAULT_PERMISSIONS },
  evolution: createInitialEvolutionState('poop_cool'),
};

function createSyntheticSpeechRms(currentTime: number): number {
  const t = Math.max(0, currentTime);
  const phraseGate = Math.sin(t * 2.15 + 0.4) > -0.72 ? 1 : 0.14;
  const syllable =
    0.46 +
    0.26 * Math.sin(t * 16.8) +
    0.16 * Math.sin(t * 27.4 + 1.15) +
    0.11 * Math.cos(t * 11.2 + 0.45);
  return Math.min(0.95, Math.max(0.05, syllable * phraseGate * 0.84));
}

async function defaultVerifyBailianKey(
  apiKey: string,
  model: string
): Promise<{ ok: boolean; error?: string; latencyMs?: number }> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(BAILIAN_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'hi' }],
        max_tokens: 10,
      }),
      signal: controller.signal,
    });

    const elapsed = Math.max(
      1,
      Math.round(
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt
      )
    );

    if (res.ok) {
      return { ok: true, latencyMs: elapsed };
    }

    let rawErr = '';
    try {
      const json = (await res.json()) as {
        error?: { message?: string; code?: string };
        message?: string;
        code?: string;
      };
      rawErr = `${json?.error?.code || json?.code || ''} ${json?.error?.message || json?.message || ''}`.trim();
    } catch {
      rawErr = await res.text().catch(() => '');
    }

    const lower = rawErr.toLowerCase();
    if (
      res.status === 401 ||
      res.status === 403 ||
      lower.includes('invalid') ||
      lower.includes('apikey') ||
      lower.includes('unauthorized')
    ) {
      return {
        ok: false,
        error: 'Key 无效或已失效，请检查是否完整复制了 sk- 开头的密钥',
        latencyMs: elapsed,
      };
    }
    if (
      res.status === 402 ||
      lower.includes('arrearage') ||
      lower.includes('quota') ||
      lower.includes('balance') ||
      lower.includes('insufficient')
    ) {
      return {
        ok: false,
        error: '账户余额不足或免费额度已用完，请前往百炼控制台充值后重试',
        latencyMs: elapsed,
      };
    }
    if (res.status === 404 || lower.includes('model')) {
      return {
        ok: false,
        error: '当前模型暂不可用，建议切换到 qwen-flash 再试一次',
        latencyMs: elapsed,
      };
    }
    if (res.status === 429) {
      return {
        ok: false,
        error: '请求触发限流，请稍等几秒再验证',
        latencyMs: elapsed,
      };
    }

    return {
      ok: false,
      error: `百炼返回错误（HTTP ${res.status}），请确认密钥与网络状态`,
      latencyMs: elapsed,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, error: '连接阿里云百炼超时，请检查手机网络后重试' };
    }
    return {
      ok: false,
      error: '网络异常，无法直连阿里云百炼，请检查网络连接后重试',
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({
  initialProfile,
  profile,
  onComplete,
  onRequestCorePermissions,
  onIntroSpeakingChange,
  onIntroAudioLevel,
  onVerifyBailianKey,
  onSaveStandaloneConfig,
}) => {
  const baseProfile = initialProfile ?? profile ?? FALLBACK_PROFILE;
  const uiTheme: UiThemeId = baseProfile.uiTheme || 'cream';
  const isObsidian = uiTheme === 'obsidian';

  const [act, setAct] = useState<ActNumber>(1);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [act1Finished, setAct1Finished] = useState(false);

  // Act 2: Bailian API Key Gate state
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [selectedModel, setSelectedModel] = useState<BailianModelId>('qwen-flash');
  const [guideOpen, setGuideOpen] = useState(false);
  const [copiedSearch, setCopiedSearch] = useState(false);
  const [verifyState, setVerifyState] = useState<VerifyState>({
    status: 'idle',
    message: '',
  });
  const [keyVerified, setKeyVerified] = useState(false);

  // Act 3: Nickname & starter species
  const [name, setName] = useState(() => {
    const raw = (baseProfile.name || '').trim();
    return !raw || raw === 'Moss' ? '小V' : raw;
  });
  const [speciesId, setSpeciesId] = useState<HatchSpeciesChoice>(
    baseProfile.speciesId === 'cyber_cat' || baseProfile.speciesId === 'storm_cloud'
      ? baseProfile.speciesId
      : 'poop_cool'
  );

  // Refs for stable callbacks & clean audio/timer lifecycle
  const onSpeakingRef = useRef(onIntroSpeakingChange);
  const onAudioLevelRef = useRef(onIntroAudioLevel);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const mediaSourceConnectedRef = useRef(false);
  const timeDomainBufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const rafRef = useRef<number | null>(null);
  const smoothedRmsRef = useRef(0);
  const playTokenRef = useRef(0);
  const activeActRef = useRef<ActNumber>(1);
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const copyToastTimerRef = useRef<number | null>(null);

  onSpeakingRef.current = onIntroSpeakingChange;
  onAudioLevelRef.current = onIntroAudioLevel;

  // Ensure document dataset matches current warm theme during onboarding
  useEffect(() => {
    if (typeof document !== 'undefined' && !document.documentElement.dataset.uiTheme) {
      document.documentElement.dataset.uiTheme = uiTheme;
    }
  }, [uiTheme]);

  const stopRmsLoop = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    smoothedRmsRef.current = 0;
    onAudioLevelRef.current?.(0);
  }, []);

  const stopAudio = useCallback(
    (emitStopForAct?: ActNumber) => {
      playTokenRef.current += 1;
      stopRmsLoop();
      const audio = audioRef.current;
      if (audio) {
        try {
          audio.onended = null;
          audio.onerror = null;
          audio.pause();
          audio.currentTime = 0;
        } catch {
          // Ignore pause errors
        }
      }
      setIsSpeaking(false);
      onSpeakingRef.current?.(false, emitStopForAct ?? activeActRef.current);
    },
    [stopRmsLoop]
  );

  const ensureAnalyserAttached = useCallback(async (audio: HTMLAudioElement) => {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      // Only route <audio> through WebAudio when context is actually running;
      // attaching to a suspended AudioContext would mute the <audio> element!
      if (ctx.state === 'running' && !mediaSourceConnectedRef.current) {
        const source = ctx.createMediaElementSource(audio);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.6;
        source.connect(analyser);
        analyser.connect(ctx.destination);
        analyserRef.current = analyser;
        timeDomainBufRef.current = new Uint8Array(new ArrayBuffer(analyser.fftSize));
        mediaSourceConnectedRef.current = true;
      }
    } catch {
      // Gracefully fall back to synthetic speech RMS envelope
    }
  }, []);

  const startRmsLoop = useCallback(
    (audio: HTMLAudioElement, token: number) => {
      stopRmsLoop();
      let silentFrames = 0;

      const tick = () => {
        if (playTokenRef.current !== token) return;
        if (audio.paused || audio.ended) {
          stopRmsLoop();
          return;
        }

        let targetRms = 0;
        const analyser = analyserRef.current;
        const buf = timeDomainBufRef.current;
        const ctxRunning = audioCtxRef.current?.state === 'running';

        if (analyser && buf && mediaSourceConnectedRef.current && ctxRunning) {
          analyser.getByteTimeDomainData(buf);
          let sumSq = 0;
          for (let i = 0; i < buf.length; i += 1) {
            const norm = (buf[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rawRms = Math.sqrt(sumSq / buf.length);
          if (rawRms > 0.0025) {
            silentFrames = 0;
            targetRms = Math.min(1, rawRms * 4.4);
          } else {
            silentFrames += 1;
            // If analyser reads flat zeros (e.g. WebView media pipeline restriction), gently synthesize
            targetRms = silentFrames > 18 ? createSyntheticSpeechRms(audio.currentTime) : 0.02;
          }
        } else {
          targetRms = createSyntheticSpeechRms(audio.currentTime);
        }

        const nextSmoothed = smoothedRmsRef.current * 0.42 + targetRms * 0.58;
        smoothedRmsRef.current = nextSmoothed;
        onAudioLevelRef.current?.(nextSmoothed);
        rafRef.current = window.requestAnimationFrame(tick);
      };

      rafRef.current = window.requestAnimationFrame(tick);
    },
    [stopRmsLoop]
  );

  const playActAudio = useCallback(
    async (targetAct: ActNumber, fromUserGesture = false) => {
      const token = playTokenRef.current + 1;
      playTokenRef.current = token;
      activeActRef.current = targetAct;
      stopRmsLoop();

      if (!audioRef.current) {
        const el = new Audio();
        el.preload = 'auto';
        el.crossOrigin = 'anonymous';
        audioRef.current = el;
      }

      const audio = audioRef.current;
      try {
        audio.pause();
      } catch {
        // Ignore
      }

      const nextSrc = ACT_AUDIO_SRC[targetAct];
      if (!audio.src || !audio.src.endsWith(nextSrc.replace(/^\.\//, ''))) {
        audio.src = nextSrc;
      }
      audio.currentTime = 0;

      if (fromUserGesture) {
        await ensureAnalyserAttached(audio);
      }

      audio.onended = () => {
        if (playTokenRef.current !== token) return;
        stopRmsLoop();
        setIsSpeaking(false);
        onSpeakingRef.current?.(false, targetAct);
        if (targetAct === 1) {
          setAct1Finished(true);
        }
      };

      audio.onerror = () => {
        if (playTokenRef.current !== token) return;
        stopRmsLoop();
        setIsSpeaking(false);
        setAutoplayBlocked(false);
        onSpeakingRef.current?.(false, targetAct);
        if (targetAct === 1) {
          setAct1Finished(true);
        }
      };

      try {
        await audio.play();
        if (playTokenRef.current !== token) {
          audio.pause();
          return;
        }
        setAutoplayBlocked(false);
        setIsSpeaking(true);
        onSpeakingRef.current?.(true, targetAct);

        if (!fromUserGesture) {
          void ensureAnalyserAttached(audio);
        }
        startRmsLoop(audio, token);
      } catch {
        if (playTokenRef.current !== token) return;
        setIsSpeaking(false);
        onSpeakingRef.current?.(false, targetAct);
        onAudioLevelRef.current?.(0);
        setAutoplayBlocked(true);
      }
    },
    [ensureAnalyserAttached, startRmsLoop, stopRmsLoop]
  );

  // Trigger pre-baked Lv.5 voice whenever act changes
  useEffect(() => {
    void playActAudio(act, act > 1);
    return () => {
      stopAudio(act);
    };
  }, [act, playActAudio, stopAudio]);

  // Final cleanup on unmount
  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current);
      }
      if (copyToastTimerRef.current !== null) {
        window.clearTimeout(copyToastTimerRef.current);
      }
      stopAudio(activeActRef.current);
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [stopAudio]);

  const cancelAutoAdvance = useCallback(() => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
  }, []);

  const handleGoAct2 = () => {
    cancelAutoAdvance();
    setAct(2);
  };

  const handleGoAct3 = () => {
    cancelAutoAdvance();
    setAct(3);
  };

  const handleApiKeyChange = (val: string) => {
    cancelAutoAdvance();
    setApiKey(val);
    if (keyVerified) {
      setKeyVerified(false);
    }
    if (verifyState.status !== 'idle') {
      setVerifyState({ status: 'idle', message: '' });
    }
  };

  const handleSelectModel = (model: BailianModelId) => {
    setSelectedModel(model);
    if (keyVerified) {
      const cleaned = apiKey.trim().replace(/^["']|["']$/g, '');
      onSaveStandaloneConfig?.({
        bailianApiKey: cleaned,
        llmModel: model,
        runMode: 'standalone',
      });
    }
  };

  const handleVerifyKey = async () => {
    if (verifyState.status === 'verifying') return;
    cancelAutoAdvance();

    const cleanedKey = apiKey.trim().replace(/^["']|["']$/g, '');
    if (!cleanedKey) {
      setKeyVerified(false);
      setVerifyState({
        status: 'error',
        message: '请先粘贴 sk- 开头的阿里云百炼 API Key',
      });
      return;
    }

    setVerifyState({
      status: 'verifying',
      message: '正在直连阿里云百炼验证密钥…',
    });

    const verifier = onVerifyBailianKey ?? defaultVerifyBailianKey;
    const result = await verifier(cleanedKey, selectedModel);

    if (result.ok) {
      const ms = typeof result.latencyMs === 'number' ? result.latencyMs : undefined;
      setKeyVerified(true);
      setVerifyState({
        status: 'ok',
        latencyMs: ms,
        message: ms
          ? `✓ 密钥有效！阿里云百炼已连通（延迟 ${ms}ms）`
          : '✓ 密钥有效！阿里云百炼已连通',
      });
      onSaveStandaloneConfig?.({
        bailianApiKey: cleanedKey,
        llmModel: selectedModel,
        runMode: 'standalone',
      });
      autoAdvanceTimerRef.current = window.setTimeout(() => {
        autoAdvanceTimerRef.current = null;
        setAct(3);
      }, 1150);
    } else {
      setKeyVerified(false);
      setVerifyState({
        status: 'error',
        message: result.error || 'Key 无效、余额不足或网络异常，请检查后重试',
      });
    }
  };

  const handleCopySearchTerm = async () => {
    await copyTextSafe(BAILIAN_SEARCH_KEYWORD);
    setCopiedSearch(true);
    if (copyToastTimerRef.current !== null) {
      window.clearTimeout(copyToastTimerRef.current);
    }
    copyToastTimerRef.current = window.setTimeout(() => {
      setCopiedSearch(false);
      copyToastTimerRef.current = null;
    }, 2000);
  };

  const handleOpenBailian = () => {
    try {
      window.open(BAILIAN_CONSOLE_URL, '_blank', 'noopener,noreferrer');
    } catch {
      // Ignore popup restrictions
    }
  };

  const handleUseSelfHostedServer = () => {
    cancelAutoAdvance();
    onSaveStandaloneConfig?.({
      bailianApiKey: '',
      llmModel: selectedModel,
      runMode: 'server',
    });
    setAct(3);
  };

  const handleHatch = () => {
    cancelAutoAdvance();
    stopAudio(3);
    void onRequestCorePermissions?.().catch(() => {});

    const cleanName = name.trim() || '小V';
    onComplete({
      ...baseProfile,
      onboarded: true,
      name: cleanName,
      speciesId,
      uiTheme,
      cyberTheme: isObsidian ? 'obsidian' : 'pearl',
      voice: 'Bella',
      alwaysOnVoice: true,
      voiceOutput: true,
      evolution: createInitialEvolutionState(speciesId),
      permissions: {
        ...RECOMMENDED_DEFAULT_PERMISSIONS,
        ...(baseProfile.permissions || {}),
      },
    });
  };

  const badgeLabel =
    act === 1
      ? 'Lv.5 酷拽完全体 · 提前亮相'
      : act === 2
        ? '第 2 步 · 激活 AI 大脑（0 服务器直连）'
        : '第 3 步 · 准备变回 Lv.1 破壳出发';

  return (
    <div
      className="onboard-overlay"
      data-ui-theme={uiTheme}
      style={{
        pointerEvents: 'none',
        padding: '12px 14px max(18px, env(safe-area-inset-bottom))',
        background: isObsidian
          ? 'linear-gradient(180deg, transparent 0%, transparent 48%, rgba(6, 9, 15, 0.24) 64%, rgba(6, 9, 15, 0.62) 100%)'
          : 'linear-gradient(180deg, transparent 0%, transparent 50%, rgba(36, 26, 18, 0.14) 68%, rgba(36, 26, 18, 0.34) 100%)',
      }}
    >
      <style>{`
        @keyframes mossIntroPulse {
          0%, 100% { transform: scale(1); box-shadow: 0 6px 20px rgba(255, 107, 107, 0.34); }
          50% { transform: scale(1.035); box-shadow: 0 8px 28px rgba(255, 107, 107, 0.54); }
        }
        @keyframes mossVoiceBar {
          0%, 100% { transform: scaleY(0.35); }
          50% { transform: scaleY(1); }
        }
        @keyframes mossIntroSpin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes mossActSlideUp {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes mossCtaReady {
          0%, 100% { box-shadow: 0 8px 22px rgba(255, 107, 107, 0.32); }
          50% { box-shadow: 0 10px 30px rgba(255, 107, 107, 0.58); }
        }
      `}</style>

      {/* Autoplay-blocked warm tap pill (floats just above the bottom card so top 55% stays open) */}
      {autoplayBlocked && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            marginBottom: 10,
            pointerEvents: 'auto',
          }}
        >
          <button
            type="button"
            onClick={() => void playActAudio(act, true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 7,
              padding: '8px 16px',
              borderRadius: 999,
              border: '1px solid rgba(255, 255, 255, 0.36)',
              background: 'var(--moss-accent)',
              color: isObsidian ? '#08121a' : '#ffffff',
              fontSize: 12.5,
              fontWeight: 700,
              cursor: 'pointer',
              animation: 'mossIntroPulse 1.6s ease-in-out infinite',
            }}
          >
            <Volume2 size={15} />
            <span>点击听小V开口说话</span>
          </button>
        </div>
      )}

      {/* Bottom Frosted Card — compact to keep upper 55% Lv.5 3D stage open & unobstructed */}
      <div
        className="onboard-card"
        key={`act-${act}`}
        style={{
          pointerEvents: 'auto',
          padding: '13px 14px 14px',
          borderRadius: 22,
          maxHeight: act === 2 && guideOpen ? '53vh' : '45vh',
          overflowY: 'auto',
          animation: 'mossActSlideUp 0.24s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {/* Top Meta Bar: Badge + Replay Speaker + Step Dots */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            marginBottom: 8,
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '3px 9px',
              borderRadius: 999,
              background: 'var(--moss-accent-soft)',
              border: '1px solid var(--moss-card-border)',
              color: 'var(--moss-accent)',
              fontSize: 10.5,
              fontWeight: 700,
              minWidth: 0,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            <Sparkles size={11} style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{badgeLabel}</span>
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => void playActAudio(act, true)}
              title="重听一遍"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '3px 8px',
                borderRadius: 999,
                border: '1px solid var(--moss-btn-border)',
                background: isSpeaking ? 'var(--moss-accent-soft)' : 'var(--moss-btn-bg)',
                color: isSpeaking ? 'var(--moss-accent)' : 'var(--moss-text-secondary)',
                fontSize: 10.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {isSpeaking ? (
                <span
                  aria-hidden="true"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'flex-end',
                    gap: 1.5,
                    height: 10,
                  }}
                >
                  {[0, 0.16, 0.32].map((delay, i) => (
                    <span
                      key={i}
                      style={{
                        width: 2,
                        height: 9,
                        borderRadius: 2,
                        background: 'var(--moss-accent)',
                        transformOrigin: 'bottom',
                        animation: `mossVoiceBar 0.65s ease-in-out ${delay}s infinite`,
                      }}
                    />
                  ))}
                </span>
              ) : (
                <RotateCcw size={10.5} />
              )}
              <span>重听一遍</span>
            </button>

            <span
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                color: 'var(--moss-text-muted)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {act} / 3
            </span>
          </div>
        </div>

        {/* Sleek 3-Step Dots */}
        <div
          className="onboard-step-dots"
          aria-label={`第 ${act} 步，共 3 步`}
          style={{ marginBottom: 9 }}
        >
          {([1, 2, 3] as ActNumber[]).map((idx) => (
            <div
              key={idx}
              className={`step-dot ${act >= idx ? 'active' : ''}`}
              style={{
                borderRadius: 999,
                background: act >= idx ? 'var(--moss-accent)' : 'var(--moss-divider)',
                transition: 'background 0.25s ease',
              }}
            />
          ))}
        </div>

        {/* Subtitle Bubble matching pre-baked Lv.5 Moon voice */}
        <div
          style={{
            padding: '8px 10px',
            borderRadius: 13,
            background: 'var(--moss-card-bg)',
            border: '1px solid var(--moss-card-border)',
            color: 'var(--moss-text-primary)',
            fontSize: act === 1 ? 13 : 12,
            lineHeight: 1.5,
            fontWeight: 500,
            marginBottom: 10,
          }}
        >
          {ACT_SUBTITLES[act]}
        </div>

        {/* ================= ACT 1 · Lv.5 酷拽完全体霸气登场 ================= */}
        {act === 1 && (
          <div>
            <button
              type="button"
              className="primary-cta"
              onClick={handleGoAct2}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: '11px 14px',
                fontSize: 14,
                animation: act1Finished ? 'mossCtaReady 1.8s ease-in-out infinite' : undefined,
                boxShadow: act1Finished
                  ? '0 8px 24px rgba(255, 107, 107, 0.42)'
                  : '0 4px 14px rgba(0, 0, 0, 0.12)',
                transition: 'box-shadow 0.25s ease, transform 0.14s ease',
              }}
            >
              <span>听完啦，下一步 →</span>
            </button>
          </div>
        )}

        {/* ================= ACT 2 · 喂大脑能量：百炼 API Key 严格门控 ================= */}
        {act === 2 && (
          <div>
            {/* Collapsible 3-step quick guide */}
            <div
              style={{
                borderRadius: 12,
                border: '1px solid var(--moss-card-border)',
                background: 'var(--moss-card-bg)',
                marginBottom: 9,
                overflow: 'hidden',
              }}
            >
              <button
                type="button"
                onClick={() => setGuideOpen((prev) => !prev)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '7px 10px',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--moss-text-primary)',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <KeyRound size={12.5} color="var(--moss-accent)" />
                  <span>怎么 1 分钟拿百炼 Key？</span>
                </span>
                {guideOpen ? (
                  <ChevronUp size={14} color="var(--moss-text-secondary)" />
                ) : (
                  <ChevronDown size={14} color="var(--moss-text-secondary)" />
                )}
              </button>

              {guideOpen && (
                <div
                  style={{
                    padding: '0 10px 9px',
                    borderTop: '1px solid var(--moss-divider)',
                  }}
                >
                  <ol
                    style={{
                      margin: '7px 0 8px 16px',
                      fontSize: 11,
                      lineHeight: 1.5,
                      color: 'var(--moss-text-secondary)',
                    }}
                  >
                    <li>打开阿里云百炼官网注册/登录（新号常带免费额度，或充几元能用很久）</li>
                    <li>点击右上角「API-KEY 管理」→「创建新的 API-KEY」</li>
                    <li>复制 sk- 开头的密钥，回到下方粘贴验证即可直连</li>
                  </ol>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      onClick={handleOpenBailian}
                      style={{
                        flex: 1,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 4,
                        padding: '6px 8px',
                        borderRadius: 9,
                        border: '1px solid var(--moss-accent)',
                        background: 'var(--moss-accent-soft)',
                        color: 'var(--moss-accent)',
                        fontSize: 11,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      <ExternalLink size={11.5} />
                      <span>打开阿里云百炼官网</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopySearchTerm()}
                      style={{
                        flex: 1,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 4,
                        padding: '6px 8px',
                        borderRadius: 9,
                        border: '1px solid var(--moss-btn-border)',
                        background: 'var(--moss-btn-bg)',
                        color: 'var(--moss-text-primary)',
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      <Copy size={11.5} />
                      <span>{copiedSearch ? '已复制 ✓' : '复制搜索词「阿里云百炼 API Key」'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* API Key Input with Show/Hide Eye Toggle */}
            <div style={{ position: 'relative', marginBottom: 8 }}>
              <input
                className="field-input"
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => handleApiKeyChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    void handleVerifyKey();
                  }
                }}
                placeholder="粘贴 sk- 开头的阿里云百炼 API Key"
                autoComplete="off"
                spellCheck={false}
                style={{
                  padding: '9px 38px 9px 11px',
                  fontSize: 12.5,
                  fontFamily:
                    'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                  borderColor:
                    verifyState.status === 'ok'
                      ? '#10b981'
                      : verifyState.status === 'error'
                        ? '#ef4444'
                        : undefined,
                }}
              />
              <button
                type="button"
                aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                onClick={() => setShowKey((prev) => !prev)}
                style={{
                  position: 'absolute',
                  right: 6,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  width: 28,
                  height: 28,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 8,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--moss-text-secondary)',
                  cursor: 'pointer',
                }}
              >
                {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>

            {/* Compact 2-Pill Model Selector */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 6,
                marginBottom: 8,
              }}
            >
              {MODEL_OPTIONS.map((m) => {
                const active = selectedModel === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelectModel(m.id)}
                    style={{
                      textAlign: 'left',
                      padding: '6px 9px',
                      borderRadius: 11,
                      border: active
                        ? '1.5px solid var(--moss-accent)'
                        : '1px solid var(--moss-card-border)',
                      background: active ? 'var(--moss-accent-soft)' : 'var(--moss-card-bg)',
                      color: 'var(--moss-text-primary)',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 4,
                      }}
                    >
                      <strong style={{ fontSize: 11.5 }}>{m.name}</strong>
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 700,
                          color: active ? 'var(--moss-accent)' : 'var(--moss-text-muted)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {m.tag}
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: 10,
                        color: 'var(--moss-text-secondary)',
                        marginTop: 1,
                      }}
                    >
                      {m.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Live Verification Status Banner */}
            {verifyState.status !== 'idle' && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 9px',
                  borderRadius: 10,
                  marginBottom: 8,
                  fontSize: 11,
                  fontWeight: 600,
                  lineHeight: 1.4,
                  background:
                    verifyState.status === 'ok'
                      ? 'rgba(16, 185, 129, 0.14)'
                      : verifyState.status === 'error'
                        ? 'rgba(239, 68, 68, 0.12)'
                        : 'var(--moss-card-bg)',
                  border:
                    verifyState.status === 'ok'
                      ? '1px solid rgba(16, 185, 129, 0.36)'
                      : verifyState.status === 'error'
                        ? '1px solid rgba(239, 68, 68, 0.34)'
                        : '1px solid var(--moss-card-border)',
                  color:
                    verifyState.status === 'ok'
                      ? isObsidian
                        ? '#34d399'
                        : '#047857'
                      : verifyState.status === 'error'
                        ? isObsidian
                          ? '#f87171'
                          : '#dc2626'
                        : 'var(--moss-text-secondary)',
                }}
              >
                {verifyState.status === 'verifying' && (
                  <Loader2
                    size={13}
                    style={{ flexShrink: 0, animation: 'mossIntroSpin 0.9s linear infinite' }}
                  />
                )}
                {verifyState.status === 'ok' && (
                  <CheckCircle2 size={13.5} style={{ flexShrink: 0 }} />
                )}
                {verifyState.status === 'error' && (
                  <XCircle size={13.5} style={{ flexShrink: 0 }} />
                )}
                <span>{verifyState.message}</span>
              </div>
            )}

            {/* Strict Gate Action Row: Verify + Gated Next */}
            <div style={{ display: 'flex', gap: 7 }}>
              <button
                type="button"
                className={keyVerified ? 'secondary-cta' : 'primary-cta'}
                onClick={() => void handleVerifyKey()}
                disabled={verifyState.status === 'verifying' || !apiKey.trim()}
                style={{
                  flex: 1.25,
                  marginTop: 0,
                  padding: '10px 10px',
                  fontSize: 12.5,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  opacity:
                    verifyState.status === 'verifying' || !apiKey.trim() ? 0.55 : 1,
                  cursor:
                    verifyState.status === 'verifying' || !apiKey.trim()
                      ? 'not-allowed'
                      : 'pointer',
                }}
              >
                {verifyState.status === 'verifying' ? (
                  <>
                    <Loader2
                      size={13.5}
                      style={{ animation: 'mossIntroSpin 0.9s linear infinite' }}
                    />
                    <span>验证中…</span>
                  </>
                ) : (
                  <>
                    <Zap size={13.5} />
                    <span>{keyVerified ? '重新验证' : '验证密钥并激活大脑'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                className="primary-cta"
                disabled={!keyVerified}
                onClick={handleGoAct3}
                style={{
                  flex: 0.95,
                  marginTop: 0,
                  padding: '10px 10px',
                  fontSize: 12.5,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  background: keyVerified ? 'var(--moss-accent)' : 'var(--moss-btn-bg)',
                  color: keyVerified
                    ? isObsidian
                      ? '#08121a'
                      : '#ffffff'
                    : 'var(--moss-text-muted)',
                  border: keyVerified ? 'none' : '1px solid var(--moss-card-border)',
                  opacity: keyVerified ? 1 : 0.72,
                  cursor: keyVerified ? 'pointer' : 'not-allowed',
                }}
              >
                {!keyVerified && <Lock size={12} />}
                <span>进入下一步 →</span>
              </button>
            </div>

            {/* Transparent Privacy Footer + Discreet Self-Hosted Server Link */}
            <div
              style={{
                marginTop: 8,
                fontSize: 10,
                lineHeight: 1.45,
                color: 'var(--moss-text-muted)',
                textAlign: 'center',
              }}
            >
              <span>
                开源免费 · 密钥仅保存在你手机本地 · 默认开启匿名活跃统计（绝不上传聊天与 Key，设置内可关）
              </span>
              <button
                type="button"
                onClick={handleUseSelfHostedServer}
                style={{
                  marginLeft: 6,
                  padding: 0,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--moss-text-secondary)',
                  fontSize: 10,
                  textDecoration: 'underline',
                  textUnderlineOffset: 2,
                  cursor: 'pointer',
                  opacity: 0.78,
                }}
              >
                改用自建服务器
              </button>
            </div>
          </div>
        )}

        {/* ================= ACT 3 · 玩法揭秘 & 变回 Lv.1 破壳出发 ================= */}
        {act === 3 && (
          <div>
            {/* Compact Nickname + 3 Starter Species Pills */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                marginBottom: 8,
              }}
            >
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: 'var(--moss-text-secondary)',
                  whiteSpace: 'nowrap',
                }}
              >
                起个名字
              </span>
              <input
                className="field-input"
                value={name}
                maxLength={16}
                placeholder="默认 小V"
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleHatch();
                }}
                style={{
                  flex: 1,
                  padding: '7px 11px',
                  fontSize: 13,
                }}
              />
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 6,
                marginBottom: 10,
              }}
            >
              {SPECIES_PILLS.map((sp) => {
                const selected = speciesId === sp.id;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => setSpeciesId(sp.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 4,
                      padding: '8px 6px',
                      borderRadius: 12,
                      border: selected
                        ? '1.5px solid var(--moss-accent)'
                        : '1px solid var(--moss-card-border)',
                      background: selected ? 'var(--moss-accent-soft)' : 'var(--moss-card-bg)',
                      color: selected ? 'var(--moss-accent)' : 'var(--moss-text-primary)',
                      fontSize: 11.5,
                      fontWeight: selected ? 700 : 600,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <span style={{ fontSize: 14 }}>{sp.emoji}</span>
                    <span>{sp.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="primary-cta"
              onClick={handleHatch}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: '11px 14px',
                fontSize: 14,
                animation: 'mossCtaReady 2s ease-in-out infinite',
              }}
            >
              <Sparkles size={15} />
              <span>开始破壳出发（从 Lv.1 养成）</span>
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
