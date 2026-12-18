import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BatteryCharging,
  Bell,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Cpu,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Hand,
  KeyRound,
  Laptop,
  Layers,
  MapPin,
  MessageSquare,
  Mic,
  PhoneCall,
  Plug,
  RotateCcw,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Upload,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {
  RECOMMENDED_DEFAULT_PERMISSIONS,
  normalizePermissions,
  type CardOpenMode,
  type MossProfile,
  type PermissionsConfig,
  type PersonaId,
  type VoiceOption,
} from '../types';
import {
  DEFAULT_CLOUD_SERVER_URL,
  generateFreshDeviceId,
  getActiveApiBase,
  getOrCreateDeviceId,
  getRemoteConfig,
  pingServerConnection,
  setDeviceId,
  setRemoteConfig,
} from '../core/apiClient';
import { enrollOwnerVoiceprint } from '../core/voiceprint';
import { getEffectiveStageLevel, getStageSpec } from '../core/evolutionTypes';
import {
  isNativeAndroid,
  nativePhoneBridge,
  type FloatingPetStartOptions,
  type SingleSystemPermission,
  type SystemPermissionsSnapshot,
} from '../core/nativeBridge';
import {
  openAccessibilitySettings,
  openAppDetailsSettings,
} from '../core/phoneControlBridge';
import {
  exportLocalBackupJson,
  getStandaloneConfig,
  importLocalBackupJson,
  saveStandaloneConfig,
  type RunMode,
} from '../core/localBrainStore';
import { verifyBailianApiKey } from '../core/dashscopeDirect';
import { isTelemetryEnabled, setTelemetryEnabled } from '../core/telemetryClient';

type SettingsTabId = 'basic' | 'permissions' | 'advanced';
type UiThemeId = 'cream' | 'mint' | 'blush' | 'obsidian';
type AuthPresetId = 'conservative' | 'smart' | 'autonomous';
type BargeInMode = 'safe' | 'sensitive' | 'manual';

type ExtendedProfile = MossProfile & {
  uiTheme?: UiThemeId;
  authPreset?: AuthPresetId;
  bargeInMode?: BargeInMode;
};

export interface SettingsSheetProps {
  profile: MossProfile;
  voices: VoiceOption[];
  onChange: (next: MossProfile) => void;
  onClose: () => void;
  onTestProactive: () => void;
  onEmergencyStop?: () => void;
  customGlbUrl?: string | null;
  onSelectGlbUrl?: (url: string | null) => void;
  onReconnectServer?: () => void;
  phoneControlEnabled?: boolean;
  onOpenPhoneControlGuide?: () => void;
  onOpenConnectorHub?: () => void;
}

const EMPTY_SYS_PERMS: SystemPermissionsSnapshot = {
  microphone: false,
  notifications: false,
  overlay: false,
  batteryOptimization: false,
  accessibility: false,
  location: false,
  calendar: false,
  contacts: false,
  callLog: false,
  sms: false,
  camera: false,
  writeSettings: false,
  floatingPetRunning: false,
};

const PERSONAS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'demon_prince', label: '傲娇小魔王' },
  { id: 'strict_boss', label: '高冷极客' },
  { id: 'hype_bro', label: '热血搭子' },
  { id: 'warm_buddy', label: '暖心搭子' },
];

const UI_THEMES: ReadonlyArray<{
  id: UiThemeId;
  name: string;
  swatch: string;
  ring: string;
  check: string;
}> = [
  { id: 'cream', name: '奶油白', swatch: '#fff8ee', ring: '#e4c79c', check: '#5c4028' },
  { id: 'mint', name: '薄荷绿', swatch: '#dff9ec', ring: '#8fdcb7', check: '#15543b' },
  { id: 'blush', name: '樱花粉', swatch: '#ffe5ee', ring: '#f2b1c7', check: '#7a2847' },
  { id: 'obsidian', name: '暗夜黑', swatch: '#141926', ring: '#3d4d6d', check: '#f8fafc' },
];

const BARGE_IN_OPTIONS: ReadonlyArray<{ id: BargeInMode; label: string; hint: string }> = [
  { id: 'safe', label: '防误触（推荐）', hint: '不怕回声和轻碰误打断' },
  { id: 'sensitive', label: '灵敏', hint: '随时开口即刻切话' },
  { id: 'manual', label: '仅手动', hint: '播完自动听，绝不误打断' },
];

const CARD_OPEN_MODES: ReadonlyArray<{ id: CardOpenMode; label: string }> = [
  { id: 'ask', label: '每次询问' },
  { id: 'app', label: '直接进App' },
  { id: 'overlay', label: '桌面悬浮' },
];

const AUTH_PRESETS: ReadonlyArray<{ id: AuthPresetId; label: string }> = [
  { id: 'conservative', label: '保守模式' },
  { id: 'smart', label: '智能托管（推荐）' },
  { id: 'autonomous', label: '全托管' },
];

interface PermissionMeta {
  key: SingleSystemPermission;
  label: string;
  desc: string;
}

const VOICE_RESIDENT_PERMS: ReadonlyArray<PermissionMeta> = [
  { key: 'microphone', label: '麦克风', desc: '语音对话与唤醒' },
  { key: 'notifications', label: '通知栏提醒', desc: '定时播报与盯盘通知' },
  { key: 'overlay', label: '桌面悬浮窗', desc: '桌面小V与急停条' },
  { key: 'batteryOptimization', label: '后台保活白名单', desc: '防系统退后台杀掉小V' },
];

const PERSONAL_DATA_PERMS: ReadonlyArray<PermissionMeta> = [
  { key: 'location', label: '精准定位', desc: '自动感知城市天气与附近推荐' },
  { key: 'calendar', label: '日历与闹钟', desc: '语音查/记日程与设闹钟' },
  { key: 'contacts', label: '通讯录', desc: '喊人名自动查号填短信/拨号' },
  { key: 'callLog', label: '通话记录', desc: '查询最近通话与未接来电' },
  { key: 'sms', label: '快递与账单短信', desc: '验证码/密码底层硬拦截' },
  { key: 'camera', label: '相机与相册', desc: '拍照识图与图片识别' },
  { key: 'writeSettings', label: '系统快捷控制', desc: '语音调亮度/音量/手电筒' },
];

const ALL_12_PERM_KEYS: ReadonlyArray<SingleSystemPermission> = [
  'microphone',
  'notifications',
  'overlay',
  'batteryOptimization',
  'accessibility',
  'location',
  'calendar',
  'contacts',
  'callLog',
  'sms',
  'camera',
  'writeSettings',
];

const S: Record<string, React.CSSProperties> = {
  card: {
    background: 'var(--moss-card-bg, rgba(255,255,255,0.05))',
    border: '0.5px solid var(--moss-card-border, rgba(255,255,255,0.1))',
    borderRadius: 16,
    overflow: 'hidden',
  },
  secTitle: {
    fontSize: 11.5,
    fontWeight: 600,
    letterSpacing: '0.02em',
    color: 'var(--moss-text-muted, rgba(203,213,225,0.56))',
    padding: '0 4px 6px',
    marginTop: 16,
  },
  row: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: 11,
    padding: '11px 14px',
    background: 'transparent',
    border: 'none',
    textAlign: 'left',
    color: 'var(--moss-text-primary, #f1f5f9)',
  },
  title: {
    fontSize: 13.5,
    fontWeight: 550,
    color: 'var(--moss-text-primary, #f1f5f9)',
    lineHeight: 1.3,
  },
  sub: {
    fontSize: 11.5,
    color: 'var(--moss-text-muted, rgba(203,213,225,0.56))',
    lineHeight: 1.35,
    marginTop: 2,
  },
  pillBtn: {
    height: 28,
    padding: '0 11px',
    borderRadius: 999,
    cursor: 'pointer',
    flexShrink: 0,
    whiteSpace: 'nowrap',
    border: '0.5px solid var(--moss-btn-border, rgba(255,255,255,0.14))',
    background: 'var(--moss-btn-bg, rgba(255,255,255,0.08))',
    color: 'var(--moss-text-primary, #f1f5f9)',
    fontSize: 11.5,
    fontWeight: 550,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  input: {
    width: '100%',
    height: 35,
    padding: '0 11px',
    borderRadius: 10,
    fontSize: 12.5,
    outline: 'none',
    border: '0.5px solid var(--moss-card-border, rgba(255,255,255,0.1))',
    background: 'var(--moss-input-bg, rgba(255,255,255,0.06))',
    color: 'var(--moss-text-primary, #f1f5f9)',
  },
};

const Divider: React.FC<{ inset?: number }> = ({ inset = 14 }) => (
  <div
    style={{
      height: 0.5,
      marginLeft: inset,
      background: 'var(--moss-divider, rgba(255,255,255,0.08))',
    }}
  />
);

const IconBadge: React.FC<{ bg?: string; color?: string; children: React.ReactNode }> = ({
  bg = 'var(--moss-accent-soft, rgba(103,232,249,0.14))',
  color = 'var(--moss-accent, #67e8f9)',
  children,
}) => (
  <div
    style={{
      width: 30,
      height: 30,
      borderRadius: 9,
      background: bg,
      color,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    }}
  >
    {children}
  </div>
);

const SwitchBtn: React.FC<{
  checked: boolean;
  disabled?: boolean;
  ariaLabel: string;
  onClick: () => void;
}> = ({ checked, disabled, ariaLabel, onClick }) => (
  <button
    type="button"
    disabled={disabled}
    className={`switch ${checked ? 'on' : ''}`}
    aria-label={ariaLabel}
    onClick={onClick}
    style={{
      background: checked ? '#30d158' : 'var(--moss-btn-border, rgba(255,255,255,0.16))',
      opacity: disabled ? 0.55 : 1,
      flexShrink: 0,
    }}
  />
);

const ToggleItem: React.FC<{
  icon: React.ReactNode;
  bg?: string;
  color?: string;
  title: string;
  sub: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}> = ({ icon, bg, color, title, sub, checked, disabled, onToggle }) => (
  <div style={S.row}>
    <IconBadge bg={bg} color={color}>
      {icon}
    </IconBadge>
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={S.title}>{title}</div>
      <div style={S.sub}>{sub}</div>
    </div>
    <SwitchBtn
      checked={checked}
      disabled={disabled}
      ariaLabel={`切换${title}`}
      onClick={onToggle}
    />
  </div>
);

const Segmented = <T extends string>({
  options,
  value,
  onSelect,
}: {
  options: ReadonlyArray<{ id: T; label: string }>;
  value: T;
  onSelect: (id: T) => void;
}) => (
  <div
    style={{
      display: 'grid',
      gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
      gap: 4,
      padding: 3,
      borderRadius: 11,
      background: 'var(--moss-input-bg, rgba(255,255,255,0.06))',
      border: '0.5px solid var(--moss-card-border, rgba(255,255,255,0.08))',
    }}
  >
    {options.map((opt) => {
      const active = opt.id === value;
      return (
        <button
          key={opt.id}
          type="button"
          onClick={() => onSelect(opt.id)}
          style={{
            padding: '7px 5px',
            borderRadius: 8.5,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            textAlign: 'center',
            fontSize: 11.5,
            fontWeight: active ? 600 : 500,
            border: active
              ? '0.5px solid var(--moss-accent, #67e8f9)'
              : '0.5px solid transparent',
            background: active ? 'var(--moss-accent-soft, rgba(103,232,249,0.16))' : 'transparent',
            color: active
              ? 'var(--moss-text-primary, #f1f5f9)'
              : 'var(--moss-text-secondary, rgba(203,213,225,0.68))',
          }}
        >
          {opt.label}
        </button>
      );
    })}
  </div>
);

function renderPermIcon(key: SingleSystemPermission): React.ReactNode {
  switch (key) {
    case 'microphone':
      return <Mic size={14} strokeWidth={1.9} />;
    case 'notifications':
      return <Bell size={14} strokeWidth={1.9} />;
    case 'overlay':
      return <Layers size={14} strokeWidth={1.9} />;
    case 'batteryOptimization':
      return <BatteryCharging size={14} strokeWidth={1.9} />;
    case 'accessibility':
      return <Hand size={14} strokeWidth={1.9} />;
    case 'location':
      return <MapPin size={14} strokeWidth={1.9} />;
    case 'calendar':
      return <Calendar size={14} strokeWidth={1.9} />;
    case 'contacts':
      return <Users size={14} strokeWidth={1.9} />;
    case 'callLog':
      return <PhoneCall size={14} strokeWidth={1.9} />;
    case 'sms':
      return <MessageSquare size={14} strokeWidth={1.9} />;
    case 'camera':
      return <Camera size={14} strokeWidth={1.9} />;
    case 'writeSettings':
      return <Sun size={14} strokeWidth={1.9} />;
  }
}

export const SettingsSheet: React.FC<SettingsSheetProps> = ({
  profile,
  voices,
  onChange,
  onClose,
  onReconnectServer,
  phoneControlEnabled = false,
  onOpenPhoneControlGuide,
  onOpenConnectorHub,
}) => {
  const ext = profile as ExtendedProfile;
  const perms = normalizePermissions(profile.permissions);
  const stageLevel = getEffectiveStageLevel(profile.evolution);
  const stageSpec = getStageSpec(stageLevel);
  const voiceName = voices.find((v) => v.id === profile.voice)?.name || stageSpec.fixedVoice;

  const uiTheme: UiThemeId = ext.uiTheme || 'cream';
  const isDark = uiTheme === 'obsidian';
  const voiceMode = profile.voiceInputMode === 'ptt' ? 'ptt' : 'auto';
  const bargeInMode: BargeInMode =
    ext.bargeInMode === 'sensitive' || ext.bargeInMode === 'manual' ? ext.bargeInMode : 'safe';
  const cardOpenMode: CardOpenMode =
    profile.cardOpenMode === 'app' || profile.cardOpenMode === 'overlay'
      ? profile.cardOpenMode
      : 'ask';
  const wakeWordEnabled = profile.wakeWordEnabled !== false;
  const authPreset: AuthPresetId =
    ext.authPreset === 'conservative' || ext.authPreset === 'autonomous'
      ? ext.authPreset
      : 'smart';

  const [activeTab, setActiveTab] = useState<SettingsTabId>('basic');
  const [cloudExpanded, setCloudExpanded] = useState(false);

  // V5.0 Standalone AI Brain, Bailian Key, Telemetry & Local Backup state
  const initStandalone = getStandaloneConfig();
  const [runMode, setRunMode] = useState<RunMode>(initStandalone.runMode);
  const [bailianKeyDraft, setBailianKeyDraft] = useState(initStandalone.bailianApiKey);
  const [showBailianKey, setShowBailianKey] = useState(false);
  const [llmModelDraft, setLlmModelDraft] = useState(initStandalone.llmModel || 'qwen-flash');
  const [customBaseUrlDraft, setCustomBaseUrlDraft] = useState(initStandalone.customBaseUrl || '');
  const [customEndpointOpen, setCustomEndpointOpen] = useState(Boolean(initStandalone.customBaseUrl));
  const [verifyingKey, setVerifyingKey] = useState(false);
  const [keyVerifyNotice, setKeyVerifyNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [telemetryOn, setTelemetryOn] = useState<boolean>(() => isTelemetryEnabled());
  const [backupNotice, setBackupNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  const [sysPerms, setSysPerms] = useState<SystemPermissionsSnapshot>(EMPTY_SYS_PERMS);
  const [permBusyKey, setPermBusyKey] = useState<string | null>(null);
  const [permNotice, setPermNotice] = useState('');

  const [floatingBusy, setFloatingBusy] = useState(false);
  const [floatingNotice, setFloatingNotice] = useState('');

  const [enrolling, setEnrolling] = useState(false);
  const [enrollPct, setEnrollPct] = useState(0);
  const [enrollErr, setEnrollErr] = useState('');

  const [deviceId, setDeviceIdState] = useState(() => getOrCreateDeviceId());
  const [deviceDraft, setDeviceDraft] = useState(() => getOrCreateDeviceId());
  const [deviceNotice, setDeviceNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const initRemote = getRemoteConfig();
  const [remoteUrl, setRemoteUrl] = useState(initRemote.serverUrl);
  const [remoteToken, setRemoteToken] = useState(initRemote.accessToken);
  const [pinging, setPinging] = useState(false);
  const [pingResult, setPingResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [resetNotice, setResetNotice] = useState(false);

  const buildFloatingConfig = useCallback(
    (overrides: Partial<FloatingPetStartOptions> = {}): FloatingPetStartOptions => {
      const remote = getRemoteConfig();
      return {
        petName: profile.name || '小V',
        species: profile.speciesId || 'poop_cool',
        stageLevel,
        uiTheme,
        voiceInputMode: voiceMode,
        wakeWordEnabled,
        cardOpenMode,
        serverUrl: getActiveApiBase() || remote.serverUrl || DEFAULT_CLOUD_SERVER_URL,
        accessToken: remote.accessToken,
        deviceId: getOrCreateDeviceId(),
        ...overrides,
      };
    },
    [cardOpenMode, profile.name, profile.speciesId, stageLevel, uiTheme, voiceMode, wakeWordEnabled]
  );

  const refreshSystemPermissions = useCallback(async () => {
    try {
      setSysPerms(await nativePhoneBridge.checkSystemPermissions());
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void refreshSystemPermissions();
    const onResume = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void refreshSystemPermissions();
      }
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [refreshSystemPermissions]);

  useEffect(() => {
    let active = true;
    void nativePhoneBridge
      .getFloatingPetConfig()
      .then((cfg) => {
        if (!active || !isNativeAndroid()) return;
        const nextMode: CardOpenMode =
          cfg.cardOpenMode === 'app' || cfg.cardOpenMode === 'overlay' ? cfg.cardOpenMode : 'ask';
        if (nextMode !== cardOpenMode || cfg.wakeWordEnabled !== wakeWordEnabled) {
          onChange({ ...profile, wakeWordEnabled: cfg.wakeWordEnabled, cardOpenMode: nextMode });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patchProfile = (patch: Partial<ExtendedProfile>) =>
    onChange({ ...ext, ...patch } as MossProfile);
  const patchPerms = (patch: Partial<PermissionsConfig>) =>
    onChange({ ...profile, permissions: { ...perms, ...patch } });
  const syncFloating = (overrides: Partial<FloatingPetStartOptions>) => {
    if (sysPerms.floatingPetRunning) {
      void nativePhoneBridge.updateFloatingPetConfig(buildFloatingConfig(overrides));
    }
  };

  const isPermGranted = (key: SingleSystemPermission): boolean => {
    if (key === 'accessibility') {
      return Boolean(sysPerms.accessibility || phoneControlEnabled);
    }
    return Boolean(sysPerms[key]);
  };

  const grantedCount = ALL_12_PERM_KEYS.filter((k) => isPermGranted(k)).length;
  const hasMissingCorePerm =
    !isPermGranted('microphone') ||
    !isPermGranted('notifications') ||
    !isPermGranted('overlay') ||
    !isPermGranted('batteryOptimization') ||
    !isPermGranted('accessibility');

  const handleToggleFloatingPet = async () => {
    if (floatingBusy) return;
    setFloatingBusy(true);
    setFloatingNotice('');
    try {
      if (sysPerms.floatingPetRunning) {
        const res = await nativePhoneBridge.stopFloatingPet();
        setSysPerms((prev) => ({ ...prev, floatingPetRunning: Boolean(res.running) }));
        setFloatingNotice('已收起桌面悬浮小V');
      } else {
        const res = await nativePhoneBridge.startFloatingPet(buildFloatingConfig());
        if (res.needsOverlayPermission) {
          setFloatingNotice('需先授予「桌面悬浮窗」权限，正在打开系统页');
          await nativePhoneBridge.requestSinglePermission('overlay');
        } else if (res.ok && res.running !== false) {
          setSysPerms((prev) => ({ ...prev, floatingPetRunning: true, overlay: true }));
          setFloatingNotice('小V已悬浮到手机桌面，返回桌面即可贴边陪伴');
        } else {
          setFloatingNotice(
            isNativeAndroid()
              ? '启动未成功，请先检查桌面悬浮窗权限'
              : '桌面悬浮小V需在 Android 客户端使用'
          );
        }
        await refreshSystemPermissions();
      }
    } finally {
      setFloatingBusy(false);
    }
  };

  const handleRequestAllPerms = async () => {
    if (permBusyKey !== null) return;
    setPermBusyKey('all');
    setPermNotice('');
    try {
      await nativePhoneBridge.requestAllCorePermissions();
      await refreshSystemPermissions();
      setPermNotice(
        isNativeAndroid()
          ? '已发起一键补齐，请在系统弹窗中点允许'
          : '完整手机系统权限需在 Android 客户端内授权'
      );
    } finally {
      setPermBusyKey(null);
    }
  };

  const handleRequestSinglePerm = async (permission: SingleSystemPermission) => {
    if (permBusyKey !== null) return;
    setPermBusyKey(permission);
    setPermNotice('');
    try {
      if (permission === 'accessibility') {
        const res = await openAccessibilitySettings();
        setPermNotice(
          res.ok
            ? '已打开系统无障碍页，开启「小V 手机助手」后返回即可'
            : res.error || '请在 Android 手机端开启无障碍服务'
        );
        await refreshSystemPermissions();
        return;
      }
      const res = await nativePhoneBridge.requestSinglePermission(permission);
      if (permission === 'sms' && res.granted && !perms.smsDigestRead) {
        patchPerms({ smsDigestRead: true });
      }
      await refreshSystemPermissions();
      setPermNotice(
        res.granted
          ? '权限已开启'
          : res.openedSettings
            ? '已打开系统授权页，开启后返回即可生效'
            : isNativeAndroid()
              ? '暂未授予，可点底部「打开系统应用详情页」手动开启'
              : '此权限需在 Android 客户端授权'
      );
    } finally {
      setPermBusyKey(null);
    }
  };

  const handleOpenAppDetails = async () => {
    const res = await openAppDetailsSettings();
    if (!res.ok) {
      await nativePhoneBridge.openAppSettings();
    }
    if (!isNativeAndroid()) {
      setPermNotice('网页预览模式无系统应用详情页，请在 Android 客户端操作');
    }
  };

  const handleOpenAccessibilityDirect = async () => {
    const res = await openAccessibilitySettings();
    setPermNotice(
      res.ok
        ? '已跳转到系统无障碍页，找到「小V 手机助手」并开启'
        : res.error || '请在 Android 手机端开启无障碍服务'
    );
  };

  const handleEnrollVoiceprint = async () => {
    setEnrollErr('');
    setEnrolling(true);
    setEnrollPct(0);
    try {
      const vec = await enrollOwnerVoiceprint((pct) => setEnrollPct(pct));
      onChange({
        ...profile,
        permissions: { ...perms, micAccess: true },
        voiceprint: {
          ...profile.voiceprint,
          enabled: true,
          ownerVector: vec,
          enrolledAt: Date.now(),
        },
      });
    } catch (e) {
      setEnrollErr((e as Error).message || '声纹录制失败');
    } finally {
      setEnrolling(false);
    }
  };

  const handleApplyDeviceId = (targetId: string) => {
    const res = setDeviceId(targetId);
    if (!res.ok) return setDeviceNotice({ ok: false, text: res.error || '同步码格式不正确' });
    setDeviceIdState(res.deviceId);
    setDeviceDraft(res.deviceId);
    setDeviceNotice({
      ok: true,
      text: res.deviceId === 'default' ? '已切回云端默认档案' : `已切换至 ${res.deviceId}`,
    });
    onReconnectServer?.();
  };

  const handleSaveServer = async (overrideUrl?: string) => {
    const saved = setRemoteConfig({
      serverUrl: (overrideUrl ?? remoteUrl).trim(),
      accessToken: overrideUrl ? '' : remoteToken.trim(),
    });
    setRemoteUrl(saved.serverUrl);
    setRemoteToken(saved.accessToken);
    setPinging(true);
    setPingResult(null);
    try {
      const res = await pingServerConnection(saved.serverUrl, saved.accessToken);
      setPingResult(
        res.ok
          ? { ok: true, text: `已连通 · ${res.latencyMs}ms` }
          : { ok: false, text: res.error || '连接失败' }
      );
      if (res.ok) onReconnectServer?.();
    } finally {
      setPinging(false);
    }
  };

  const handleResetDefaults = () => {
    patchProfile({
      alwaysOnVoice: true,
      voiceOutput: true,
      voiceInputMode: 'auto',
      bargeInMode: 'safe',
      authPreset: 'smart',
      permissions: { ...RECOMMENDED_DEFAULT_PERMISSIONS },
    });
    setResetNotice(true);
    window.setTimeout(() => setResetNotice(false), 2400);
  };

  const handleSwitchRunMode = (nextMode: RunMode) => {
    setRunMode(nextMode);
    saveStandaloneConfig({ runMode: nextMode });
    if (nextMode === 'server') {
      setCloudExpanded(true);
    }
    setKeyVerifyNotice(null);
    onReconnectServer?.();
  };

  const handleSelectStandaloneModel = (modelId: 'qwen-flash' | 'qwen-plus') => {
    setLlmModelDraft(modelId);
    saveStandaloneConfig({ llmModel: modelId });
    setKeyVerifyNotice(null);
  };

  const handleVerifyAndSaveBailian = async () => {
    if (verifyingKey) return;
    const cleanKey = bailianKeyDraft.trim().replace(/^["']|["']$/g, '');
    const cleanModel = llmModelDraft.trim() || 'qwen-flash';
    const cleanBaseUrl = customBaseUrlDraft.trim().replace(/\/+$/, '');

    setVerifyingKey(true);
    setKeyVerifyNotice(null);
    try {
      const res = await verifyBailianApiKey(cleanKey, cleanModel, cleanBaseUrl);
      if (res.ok) {
        const saved = saveStandaloneConfig({
          runMode: 'standalone',
          bailianApiKey: cleanKey,
          llmModel: cleanModel,
          customBaseUrl: cleanBaseUrl,
        });
        setRunMode(saved.runMode);
        setBailianKeyDraft(saved.bailianApiKey);
        setLlmModelDraft(saved.llmModel);
        setCustomBaseUrlDraft(saved.customBaseUrl);
        setKeyVerifyNotice({
          ok: true,
          text:
            typeof res.latencyMs === 'number'
              ? `✓ 已验证并保存 · 延迟 ${res.latencyMs}ms（${res.model || cleanModel}）`
              : `✓ 已验证并保存（${res.model || cleanModel}）`,
        });
        onReconnectServer?.();
      } else {
        setKeyVerifyNotice({
          ok: false,
          text: res.error || '验证失败，请检查 API Key、模型或网络状态',
        });
      }
    } catch (err) {
      setKeyVerifyNotice({
        ok: false,
        text: err instanceof Error ? err.message : '网络异常，验证失败',
      });
    } finally {
      setVerifyingKey(false);
    }
  };

  const handleToggleTelemetry = () => {
    const next = !telemetryOn;
    setTelemetryOn(next);
    setTelemetryEnabled(next);
    saveStandaloneConfig({ telemetryEnabled: next });
  };

  const handleExportLocalBackup = async () => {
    try {
      const json = exportLocalBackupJson({ includeApiKey: false });
      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const filename = `voo-backup-${dateStr}.json`;

      let downloaded = false;
      try {
        const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        downloaded = true;
      } catch {
        downloaded = false;
      }

      let copied = false;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(json);
          copied = true;
        }
      } catch {
        copied = false;
      }

      setBackupNotice({
        ok: true,
        text: downloaded
          ? `已导出 ${filename}${copied ? '（同时已复制到剪贴板，不含 API Key）' : '（已自动排除 API Key）'}`
          : copied
            ? '已复制本地备份 JSON 到剪贴板（不含 API Key）'
            : '已生成本地备份',
      });
    } catch (err) {
      setBackupNotice({
        ok: false,
        text: `导出失败：${err instanceof Error ? err.message : '未知错误'}`,
      });
    }
  };

  const handleImportLocalBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = importLocalBackupJson(text);
      if (!res.ok) {
        setBackupNotice({ ok: false, text: res.error || '备份文件格式无效' });
        return;
      }
      const refreshed = getStandaloneConfig();
      setRunMode(refreshed.runMode);
      setBailianKeyDraft(refreshed.bailianApiKey);
      setLlmModelDraft(refreshed.llmModel);
      setCustomBaseUrlDraft(refreshed.customBaseUrl);
      setTelemetryOn(isTelemetryEnabled());
      setBackupNotice({
        ok: true,
        text: `已成功恢复 ${res.restoredSections?.length || 1} 项本地数据`,
      });
      onReconnectServer?.();
    } catch (err) {
      setBackupNotice({
        ok: false,
        text: `导入失败：${err instanceof Error ? err.message : '读取文件出错'}`,
      });
    }
  };

  const bargeHint = BARGE_IN_OPTIONS.find((item) => item.id === bargeInMode)?.hint || '';
  const accessibilityGranted = isPermGranted('accessibility');
  const progressPct = Math.round((grantedCount / ALL_12_PERM_KEYS.length) * 100);

  const renderPermissionRow = (item: PermissionMeta, index: number) => {
    const granted = isPermGranted(item.key);
    const busy = permBusyKey === item.key;
    return (
      <React.Fragment key={item.key}>
        {index > 0 && <Divider inset={55} />}
        <div style={S.row}>
          <IconBadge
            bg={granted ? 'rgba(16,185,129,0.14)' : 'var(--moss-btn-bg, rgba(255,255,255,0.07))'}
            color={granted ? '#10b981' : 'var(--moss-text-secondary, rgba(203,213,225,0.72))'}
          >
            {renderPermIcon(item.key)}
          </IconBadge>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={S.title}>{item.label}</div>
            <div style={S.sub}>{item.desc}</div>
          </div>
          <button
            type="button"
            disabled={permBusyKey !== null}
            onClick={() => void handleRequestSinglePerm(item.key)}
            style={{
              ...S.pillBtn,
              height: 27,
              padding: '0 11px',
              fontSize: 11.5,
              opacity: permBusyKey !== null && !busy ? 0.55 : 1,
              ...(granted
                ? {
                    background: 'rgba(16,185,129,0.13)',
                    border: '0.5px solid rgba(16,185,129,0.34)',
                    color: '#10b981',
                  }
                : {
                    background: 'rgba(245,158,11,0.15)',
                    border: '0.5px solid rgba(245,158,11,0.4)',
                    color: isDark ? '#fbbf24' : '#b45309',
                  }),
            }}
          >
            {busy ? '授权中…' : granted ? '✓ 已开启' : '去授权'}
          </button>
        </div>
      </React.Fragment>
    );
  };

  const TABS: ReadonlyArray<{ id: SettingsTabId; label: string; dot?: boolean }> = [
    { id: 'basic', label: '基础与对话' },
    { id: 'permissions', label: '手机权限', dot: hasMissingCorePerm },
    { id: 'advanced', label: '连接与高级' },
  ];

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet-panel"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxHeight: '89%',
          display: 'flex',
          flexDirection: 'column',
          padding: '10px 0 0',
          background: 'var(--moss-sheet-bg, rgba(13,16,23,0.95))',
          borderTop: '0.5px solid var(--moss-sheet-border, rgba(255,255,255,0.12))',
          color: 'var(--moss-text-primary, #f1f5f9)',
          backdropFilter: 'blur(28px)',
          overflow: 'hidden',
        }}
      >
        {/* 顶部拖拽条 */}
        <div
          style={{
            width: 36,
            height: 4,
            borderRadius: 999,
            background: 'var(--moss-btn-border, rgba(255,255,255,0.2))',
            margin: '0 auto 10px',
            flexShrink: 0,
          }}
        />

        {/* 固定头部：标题 + 3-Tab 分段导航 */}
        <div
          style={{
            padding: '0 16px 12px',
            borderBottom: '0.5px solid var(--moss-divider)',
            flexShrink: 0,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 12,
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: 17.5, fontWeight: 650, letterSpacing: '-0.01em' }}>
                设置
              </h3>
              <div style={S.sub}>
                Lv.{stageLevel} {stageSpec.title} · 声线 {voiceName}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭设置"
              style={{
                width: 30,
                height: 30,
                borderRadius: '50%',
                cursor: 'pointer',
                border: '0.5px solid var(--moss-btn-border)',
                background: 'var(--moss-btn-bg)',
                color: 'var(--moss-text-secondary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={15} strokeWidth={1.85} />
            </button>
          </div>

          {/* 3-Tab 顶部分段器 */}
          <div
            role="tablist"
            aria-label="设置分类"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 4,
              padding: 3,
              borderRadius: 12,
              background: 'var(--moss-input-bg, rgba(255,255,255,0.06))',
              border: '0.5px solid var(--moss-card-border, rgba(255,255,255,0.08))',
            }}
          >
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  style={{
                    height: 33,
                    borderRadius: 9,
                    cursor: 'pointer',
                    border: active
                      ? '0.5px solid var(--moss-card-border, rgba(255,255,255,0.14))'
                      : '0.5px solid transparent',
                    background: active
                      ? isDark
                        ? 'rgba(255,255,255,0.12)'
                        : '#ffffff'
                      : 'transparent',
                    boxShadow: active ? '0 1px 4px rgba(0,0,0,0.08)' : 'none',
                    color: active
                      ? 'var(--moss-text-primary, #f1f5f9)'
                      : 'var(--moss-text-secondary, rgba(203,213,225,0.68))',
                    fontSize: 12.5,
                    fontWeight: active ? 650 : 500,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 5,
                    transition: 'all 0.16s ease',
                  }}
                >
                  <span>{tab.label}</span>
                  {tab.dot && (
                    <span
                      aria-label="有未开启的核心权限"
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: '#f59e0b',
                        flexShrink: 0,
                      }}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* 可滚动内容区：严格按当前 Tab 渲染，零超长瀑布流 */}
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '12px 16px 22px' }}>
          {/* ==================== TAB 1 · 基础与对话 ==================== */}
          {activeTab === 'basic' && (
            <>
              <div style={{ ...S.secTitle, marginTop: 2 }}>小V 形象</div>
              <div style={S.card}>
                <div style={S.row}>
                  <span style={{ ...S.title, flexShrink: 0 }}>昵称</span>
                  <input
                    value={profile.name}
                    maxLength={16}
                    placeholder="给它起个名字"
                    onChange={(e) => onChange({ ...profile, name: e.target.value })}
                    onBlur={() => syncFloating({ petName: profile.name || '小V' })}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      background: 'transparent',
                      border: 'none',
                      outline: 'none',
                      textAlign: 'right',
                      color: 'var(--moss-text-primary)',
                      fontSize: 13.5,
                      fontWeight: 550,
                    }}
                  />
                </div>

                <Divider />
                <div style={{ padding: '11px 14px' }}>
                  <div style={{ ...S.title, marginBottom: 8 }}>性格风格</div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                      gap: 6,
                    }}
                  >
                    {PERSONAS.map((p) => {
                      const active = (profile.persona as string) === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => onChange({ ...profile, persona: p.id as PersonaId })}
                          style={{
                            padding: '7px 4px',
                            borderRadius: 999,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            fontSize: 11.5,
                            fontWeight: active ? 600 : 500,
                            border: active
                              ? '1px solid var(--moss-accent)'
                              : '0.5px solid var(--moss-card-border)',
                            background: active ? 'var(--moss-accent-soft)' : 'var(--moss-input-bg)',
                            color: active
                              ? 'var(--moss-text-primary)'
                              : 'var(--moss-text-secondary)',
                          }}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <Divider />
                <div
                  style={{
                    padding: '11px 14px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <span style={{ ...S.title, flexShrink: 0 }}>界面主题</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
                    {UI_THEMES.map((t) => {
                      const active = uiTheme === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            patchProfile({ uiTheme: t.id });
                            syncFloating({ uiTheme: t.id });
                          }}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: 4,
                            background: 'transparent',
                            border: 'none',
                            padding: 0,
                            cursor: 'pointer',
                          }}
                        >
                          <span
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: '50%',
                              background: t.swatch,
                              color: t.check,
                              border: active
                                ? '2px solid var(--moss-accent)'
                                : `1.5px solid ${t.ring}`,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              boxShadow: active ? '0 2px 8px rgba(0,0,0,0.16)' : 'none',
                            }}
                          >
                            {active && <Check size={13} strokeWidth={2.6} />}
                          </span>
                          <span
                            style={{
                              fontSize: 10.5,
                              fontWeight: active ? 600 : 500,
                              color: active
                                ? 'var(--moss-text-primary)'
                                : 'var(--moss-text-muted)',
                            }}
                          >
                            {t.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div style={S.secTitle}>语音对话</div>
              <div style={S.card}>
                <div style={{ padding: '11px 14px' }}>
                  <div style={{ ...S.title, marginBottom: 8 }}>对话方式</div>
                  <Segmented
                    value={voiceMode}
                    options={[
                      { id: 'auto', label: '自动对话（车载丝滑）' },
                      { id: 'ptt', label: '按住说话' },
                    ]}
                    onSelect={(mode) => {
                      onChange({
                        ...profile,
                        voiceInputMode: mode,
                        alwaysOnVoice: mode === 'auto' ? true : profile.alwaysOnVoice,
                      });
                      syncFloating({ voiceInputMode: mode });
                    }}
                  />
                </div>

                <Divider />
                <ToggleItem
                  icon={<Volume2 size={15} strokeWidth={1.85} />}
                  title="语音播报"
                  sub="回复时同步自然语音开口说"
                  checked={profile.voiceOutput}
                  onToggle={() => onChange({ ...profile, voiceOutput: !profile.voiceOutput })}
                />

                <Divider />
                <div style={{ padding: '11px 14px 13px' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'baseline',
                      justifyContent: 'space-between',
                      marginBottom: 8,
                      gap: 8,
                    }}
                  >
                    <span style={S.title}>说话打断防误触</span>
                    <span style={{ fontSize: 11, color: 'var(--moss-text-muted)' }}>
                      {bargeHint}
                    </span>
                  </div>
                  <Segmented
                    value={bargeInMode}
                    options={BARGE_IN_OPTIONS.map(({ id, label }) => ({ id, label }))}
                    onSelect={(mode) => patchProfile({ bargeInMode: mode })}
                  />
                </div>
              </div>

              <div style={S.secTitle}>桌面陪伴</div>
              <div style={S.card}>
                <ToggleItem
                  icon={<Smartphone size={15} strokeWidth={1.85} />}
                  bg="rgba(244,63,94,0.12)"
                  color="#f43f5e"
                  title="桌面悬浮小V"
                  sub={floatingNotice || '退到桌面也能贴边陪伴、随时呼出对话'}
                  checked={sysPerms.floatingPetRunning}
                  disabled={floatingBusy}
                  onToggle={() => void handleToggleFloatingPet()}
                />

                <Divider inset={55} />
                <ToggleItem
                  icon={<Mic size={15} strokeWidth={1.85} />}
                  bg="rgba(59,130,246,0.13)"
                  color="#3b82f6"
                  title="桌面喊名字唤醒"
                  sub={`桌面直接喊「${profile.name || '小V'}」弹出快捷对话窗`}
                  checked={wakeWordEnabled}
                  onToggle={() => {
                    const next = !wakeWordEnabled;
                    onChange({ ...profile, wakeWordEnabled: next });
                    void nativePhoneBridge.updateFloatingPetConfig(
                      buildFloatingConfig({ wakeWordEnabled: next })
                    );
                  }}
                />

                <Divider />
                <div style={{ padding: '11px 14px 13px' }}>
                  <div style={{ ...S.title, marginBottom: 8 }}>桌面卡片打开方式</div>
                  <Segmented
                    value={cardOpenMode}
                    options={CARD_OPEN_MODES}
                    onSelect={(mode) => {
                      onChange({ ...profile, cardOpenMode: mode });
                      void nativePhoneBridge.updateFloatingPetConfig(
                        buildFloatingConfig({ cardOpenMode: mode })
                      );
                    }}
                  />
                </div>
              </div>
            </>
          )}

          {/* ==================== TAB 2 · 手机权限 ==================== */}
          {activeTab === 'permissions' && (
            <>
              {/* 顶部总览卡 */}
              <div style={{ ...S.card, padding: '14px' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <ShieldCheck
                      size={16}
                      strokeWidth={2}
                      color={grantedCount === 12 ? '#10b981' : 'var(--moss-accent, #67e8f9)'}
                    />
                    <span style={{ fontSize: 14, fontWeight: 650 }}>手机权限就绪度</span>
                  </div>
                  <span
                    style={{
                      fontSize: 13.5,
                      fontWeight: 700,
                      fontVariantNumeric: 'tabular-nums',
                      color: grantedCount === 12 ? '#10b981' : 'var(--moss-text-primary)',
                    }}
                  >
                    {grantedCount} / 12
                  </span>
                </div>

                {/* 简洁进度条 */}
                <div
                  style={{
                    height: 6,
                    borderRadius: 999,
                    background: 'var(--moss-input-bg, rgba(255,255,255,0.08))',
                    overflow: 'hidden',
                    marginBottom: 12,
                  }}
                >
                  <div
                    style={{
                      height: '100%',
                      width: `${progressPct}%`,
                      borderRadius: 999,
                      background:
                        grantedCount === 12
                          ? '#10b981'
                          : 'var(--moss-accent, #67e8f9)',
                      transition: 'width 0.28s ease',
                    }}
                  />
                </div>

                {/* 一键补齐主按钮 */}
                <button
                  type="button"
                  disabled={permBusyKey !== null}
                  onClick={() => void handleRequestAllPerms()}
                  style={{
                    width: '100%',
                    height: 38,
                    borderRadius: 11,
                    border:
                      grantedCount === 12
                        ? '0.5px solid rgba(16,185,129,0.34)'
                        : 'none',
                    cursor: 'pointer',
                    opacity: permBusyKey !== null ? 0.65 : 1,
                    background:
                      grantedCount === 12
                        ? 'rgba(16,185,129,0.13)'
                        : 'var(--moss-accent, #67e8f9)',
                    color:
                      grantedCount === 12
                        ? '#10b981'
                        : isDark
                          ? '#081018'
                          : '#ffffff',
                    fontSize: 13,
                    fontWeight: 650,
                  }}
                >
                  {permBusyKey === 'all'
                    ? '正在发起系统授权…'
                    : grantedCount === 12
                      ? '✓ 全部 12 项权限已就绪'
                      : '一键补齐权限'}
                </button>

                {permNotice && (
                  <div
                    style={{
                      marginTop: 8,
                      fontSize: 11.5,
                      color: 'var(--moss-text-secondary)',
                      lineHeight: 1.4,
                    }}
                  >
                    {permNotice}
                  </div>
                )}

                {/* 代驾安全档位 3 选 1 */}
                <div
                  style={{
                    marginTop: 12,
                    paddingTop: 11,
                    borderTop: '0.5px solid var(--moss-divider)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'baseline',
                      justifyContent: 'space-between',
                      marginBottom: 8,
                    }}
                  >
                    <span style={{ fontSize: 12.5, fontWeight: 600 }}>代驾安全档位</span>
                    <span style={{ fontSize: 11, color: 'var(--moss-text-muted)' }}>
                      {authPreset === 'conservative'
                        ? '每次跨App动作都先询问'
                        : authPreset === 'autonomous'
                          ? '全自动执行 · 仅拦截支付密码'
                          : '常规自动 · 发消息/下单先确认'}
                    </span>
                  </div>
                  <Segmented
                    value={authPreset}
                    options={AUTH_PRESETS}
                    onSelect={(preset) => patchProfile({ authPreset: preset })}
                  />
                </div>
              </div>

              {/* 分组 A · 语音与常驻（4 项） */}
              <div style={S.secTitle}>语音与常驻（4 项）</div>
              <div style={S.card}>
                {VOICE_RESIDENT_PERMS.map((item, idx) => renderPermissionRow(item, idx))}
              </div>

              {/* 分组 B · 跨 App 手机代驾（1 项，内嵌 2 步直达，零弹窗套娃） */}
              <div style={S.secTitle}>跨 App 手机代驾（1 项）</div>
              <div style={S.card}>
                <div style={S.row}>
                  <IconBadge
                    bg={
                      accessibilityGranted
                        ? 'rgba(16,185,129,0.14)'
                        : 'rgba(245,158,11,0.15)'
                    }
                    color={accessibilityGranted ? '#10b981' : '#d97706'}
                  >
                    <Hand size={15} strokeWidth={1.9} />
                  </IconBadge>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={S.title}>无障碍手机代驾</div>
                    <div style={S.sub}>
                      跨 App 打开、搜索、点按、读屏 · 支付密码底层硬拦截
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={permBusyKey !== null}
                    onClick={() => void handleOpenAccessibilityDirect()}
                    style={{
                      ...S.pillBtn,
                      height: 27,
                      padding: '0 11px',
                      fontSize: 11.5,
                      ...(accessibilityGranted
                        ? {
                            background: 'rgba(16,185,129,0.13)',
                            border: '0.5px solid rgba(16,185,129,0.34)',
                            color: '#10b981',
                          }
                        : {
                            background: 'rgba(245,158,11,0.15)',
                            border: '0.5px solid rgba(245,158,11,0.4)',
                            color: isDark ? '#fbbf24' : '#b45309',
                          }),
                    }}
                  >
                    {accessibilityGranted ? '✓ 已开启' : '去授权'}
                  </button>
                </div>

                {!accessibilityGranted && (
                  <div
                    style={{
                      padding: '0 14px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                        gap: 8,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => void handleOpenAppDetails()}
                        style={{
                          ...S.pillBtn,
                          height: 32,
                          borderRadius: 10,
                          width: '100%',
                          fontSize: 11.5,
                        }}
                      >
                        ① 允许受限制设置
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleOpenAccessibilityDirect()}
                        style={{
                          ...S.pillBtn,
                          height: 32,
                          borderRadius: 10,
                          width: '100%',
                          fontSize: 11.5,
                          background: 'var(--moss-accent-soft)',
                          border: '0.5px solid var(--moss-accent)',
                        }}
                      >
                        ② 去开无障碍开关
                      </button>
                    </div>

                    {onOpenPhoneControlGuide && (
                      <button
                        type="button"
                        onClick={() => onOpenPhoneControlGuide()}
                        style={{
                          alignSelf: 'flex-start',
                          background: 'transparent',
                          border: 'none',
                          padding: '2px 2px 0',
                          cursor: 'pointer',
                          fontSize: 11.5,
                          color: 'var(--moss-text-muted)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <span>查看完整图文引导</span>
                        <ChevronRight size={12} strokeWidth={1.9} />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* 分组 C · 个人数据与快捷控制（7 项） */}
              <div style={S.secTitle}>个人数据与快捷控制（7 项）</div>
              <div style={S.card}>
                {PERSONAL_DATA_PERMS.map((item, idx) => renderPermissionRow(item, idx))}
              </div>

              {/* 底部轻量入口 */}
              <button
                type="button"
                onClick={() => void handleOpenAppDetails()}
                style={{
                  width: '100%',
                  marginTop: 14,
                  height: 38,
                  borderRadius: 12,
                  border: '0.5px solid var(--moss-card-border)',
                  background: 'transparent',
                  color: 'var(--moss-text-secondary)',
                  fontSize: 12.5,
                  fontWeight: 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <ExternalLink size={13} strokeWidth={1.85} />
                <span>打开系统应用详情页</span>
              </button>
            </>
          )}

          {/* ==================== TAB 3 · 连接与高级 ==================== */}
          {activeTab === 'advanced' && (
            <>
              {/* V5.0 AI 大脑与阿里云百炼 Key */}
              <div style={{ ...S.secTitle, marginTop: 2 }}>AI 大脑与阿里云百炼 Key</div>
              <div style={S.card}>
                <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <IconBadge bg="rgba(16,185,129,0.14)" color="#10b981">
                      <Cpu size={15} strokeWidth={1.9} />
                    </IconBadge>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={S.title}>运行模式与模型直连</div>
                      <div style={S.sub}>
                        {runMode === 'standalone'
                          ? 'Key 仅保存在本机 · 0 服务器直连阿里云百炼'
                          : '通过自建后端服务器转发对话与工具'}
                      </div>
                    </div>
                  </div>

                  <Segmented<RunMode>
                    options={[
                      { id: 'standalone', label: '0 服务器直连百炼（推荐）' },
                      { id: 'server', label: '自定义自建服务器' },
                    ]}
                    value={runMode}
                    onSelect={handleSwitchRunMode}
                  />

                  {runMode === 'standalone' ? (
                    <>
                      {/* API Key 输入框（带显示/隐藏眼睛切换） */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                          <input
                            type={showBailianKey ? 'text' : 'password'}
                            value={bailianKeyDraft}
                            onChange={(e) => {
                              setBailianKeyDraft(e.target.value);
                              if (keyVerifyNotice) setKeyVerifyNotice(null);
                            }}
                            placeholder="sk-xxxxxxxxxxxxxxxx（阿里云百炼 API Key）"
                            autoComplete="off"
                            spellCheck={false}
                            style={{
                              ...S.input,
                              paddingRight: 34,
                              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                            }}
                          />
                          <button
                            type="button"
                            aria-label={showBailianKey ? '隐藏 API Key' : '显示 API Key'}
                            onClick={() => setShowBailianKey((v) => !v)}
                            style={{
                              position: 'absolute',
                              right: 6,
                              top: '50%',
                              transform: 'translateY(-50%)',
                              width: 24,
                              height: 24,
                              borderRadius: 7,
                              border: 'none',
                              background: 'transparent',
                              color: 'var(--moss-text-muted)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                            }}
                          >
                            {showBailianKey ? <EyeOff size={14} /> : <Eye size={14} />}
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={verifyingKey}
                          onClick={() => void handleVerifyAndSaveBailian()}
                          style={{
                            ...S.pillBtn,
                            height: 35,
                            padding: '0 12px',
                            borderRadius: 10,
                            background: 'var(--moss-accent-soft, rgba(103,232,249,0.16))',
                            border: '0.5px solid var(--moss-accent, #67e8f9)',
                            opacity: verifyingKey ? 0.65 : 1,
                          }}
                        >
                          {verifyingKey ? '验证中…' : '验证并保存'}
                        </button>
                      </div>

                      {keyVerifyNotice && (
                        <div
                          style={{
                            fontSize: 11.5,
                            lineHeight: 1.4,
                            color: keyVerifyNotice.ok ? '#10b981' : '#f43f5e',
                          }}
                        >
                          {keyVerifyNotice.text}
                        </div>
                      )}

                      {/* 主力模型 2-Pill 选择器 */}
                      <div style={{ display: 'flex', gap: 6 }}>
                        {(
                          [
                            { id: 'qwen-flash', label: 'qwen-flash（最省钱）' },
                            { id: 'qwen-plus', label: 'qwen-plus（更聪明）' },
                          ] as const
                        ).map((item) => {
                          const active = llmModelDraft === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => handleSelectStandaloneModel(item.id)}
                              style={{
                                ...S.pillBtn,
                                flex: 1,
                                height: 31,
                                borderRadius: 10,
                                fontSize: 11.5,
                                fontWeight: active ? 620 : 500,
                                border: active
                                  ? '0.5px solid var(--moss-accent, #67e8f9)'
                                  : '0.5px solid var(--moss-card-border, rgba(255,255,255,0.1))',
                                background: active
                                  ? 'var(--moss-accent-soft, rgba(103,232,249,0.16))'
                                  : 'var(--moss-input-bg, rgba(255,255,255,0.04))',
                                color: active
                                  ? 'var(--moss-text-primary, #f1f5f9)'
                                  : 'var(--moss-text-secondary, rgba(203,213,225,0.72))',
                              }}
                            >
                              {item.label}
                            </button>
                          );
                        })}
                      </div>

                      {/* 可折叠自定义 OpenAI 兼容接口（DeepSeek / Ollama） */}
                      <div
                        style={{
                          borderTop: '0.5px solid var(--moss-divider, rgba(255,255,255,0.08))',
                          paddingTop: 8,
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setCustomEndpointOpen((v) => !v)}
                          style={{
                            width: '100%',
                            padding: '2px 0',
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            color: 'var(--moss-text-secondary)',
                            fontSize: 11.5,
                            fontWeight: 550,
                          }}
                        >
                          <span>自定义 OpenAI 兼容接口（DeepSeek / Ollama）</span>
                          {customEndpointOpen ? (
                            <ChevronDown size={14} strokeWidth={1.85} />
                          ) : (
                            <ChevronRight size={14} strokeWidth={1.85} />
                          )}
                        </button>

                        {customEndpointOpen && (
                          <div
                            style={{
                              marginTop: 8,
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 7,
                            }}
                          >
                            <input
                              value={customBaseUrlDraft}
                              onChange={(e) => {
                                setCustomBaseUrlDraft(e.target.value);
                                if (keyVerifyNotice) setKeyVerifyNotice(null);
                              }}
                              placeholder="Base URL（留空默认百炼，如 https://api.deepseek.com/v1）"
                              style={{
                                ...S.input,
                                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                              }}
                            />
                            <input
                              value={llmModelDraft}
                              onChange={(e) => {
                                setLlmModelDraft(e.target.value);
                                if (keyVerifyNotice) setKeyVerifyNotice(null);
                              }}
                              placeholder="自定义模型名（如 deepseek-chat / qwen2.5:7b）"
                              style={{
                                ...S.input,
                                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                              }}
                            />
                            <div style={S.sub}>
                              留空 Base URL 即恢复阿里云百炼官方直连；改完后点上方「验证并保存」生效
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '8px 10px',
                        borderRadius: 10,
                        background: 'var(--moss-input-bg, rgba(255,255,255,0.05))',
                        border: '0.5px solid var(--moss-card-border)',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 550 }}>当前服务器地址</div>
                        <div
                          style={{
                            ...S.sub,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {remoteUrl.trim() || DEFAULT_CLOUD_SERVER_URL}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCloudExpanded(true)}
                        style={S.pillBtn}
                      >
                        去配置
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div style={S.secTitle}>外部连接与产出</div>
              <button
                type="button"
                onClick={() => onOpenConnectorHub?.()}
                style={{
                  width: '100%',
                  padding: '14px',
                  borderRadius: 16,
                  cursor: 'pointer',
                  textAlign: 'left',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  background:
                    'linear-gradient(135deg, var(--moss-accent-soft, rgba(103,232,249,0.14)), rgba(59,130,246,0.10))',
                  border: '0.5px solid var(--moss-accent, rgba(103,232,249,0.4))',
                  color: 'var(--moss-text-primary, #f1f5f9)',
                }}
              >
                <IconBadge bg="rgba(59,130,246,0.18)" color="#3b82f6">
                  <Plug size={16} strokeWidth={1.9} />
                </IconBadge>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 650, lineHeight: 1.3 }}>
                    连接、技能与产出文件
                  </div>
                  <div style={{ ...S.sub, marginTop: 3 }}>
                    飞书 · 钉钉 · Notion · MCP · 6 大技能 · Excel/Word 文件
                  </div>
                </div>
                <ChevronRight
                  size={16}
                  strokeWidth={1.9}
                  color="var(--moss-text-secondary)"
                  style={{ flexShrink: 0 }}
                />
              </button>

              <div style={S.secTitle}>隐私与数据</div>
              <div style={S.card}>
                <ToggleItem
                  icon={<Mic size={15} strokeWidth={1.85} />}
                  title="主人声纹锁"
                  sub={
                    profile.voiceprint.ownerVector
                      ? '已录声纹，开启后仅认主人声音'
                      : '录 3 秒声纹，过滤旁人与环境噪音'
                  }
                  checked={profile.voiceprint.enabled}
                  onToggle={() =>
                    onChange({
                      ...profile,
                      voiceprint: {
                        ...profile.voiceprint,
                        enabled: !profile.voiceprint.enabled,
                      },
                    })
                  }
                />
                <div style={{ padding: '0 14px 12px 55px' }}>
                  <button
                    type="button"
                    disabled={enrolling}
                    onClick={() => void handleEnrollVoiceprint()}
                    style={S.pillBtn}
                  >
                    {enrolling
                      ? `录制中 ${Math.round(enrollPct * 100)}%`
                      : profile.voiceprint.ownerVector
                        ? '重新录制声纹'
                        : '录制声纹'}
                  </button>
                  {enrolling && (
                    <div
                      style={{
                        marginTop: 7,
                        height: 3,
                        borderRadius: 999,
                        background: 'var(--moss-card-border)',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          height: '100%',
                          width: `${Math.round(enrollPct * 100)}%`,
                          background: 'var(--moss-accent)',
                          transition: 'width 0.08s linear',
                        }}
                      />
                    </div>
                  )}
                  {enrollErr && (
                    <div style={{ marginTop: 5, fontSize: 11, color: '#f43f5e' }}>{enrollErr}</div>
                  )}
                </div>

                <Divider inset={55} />
                <ToggleItem
                  icon={<BarChart3 size={15} strokeWidth={1.85} />}
                  bg="rgba(16,185,129,0.14)"
                  color="#10b981"
                  title="匿名使用统计"
                  sub="帮助开源作者统计活跃人数与时长，绝不上传聊天内容与 API Key"
                  checked={telemetryOn}
                  onToggle={handleToggleTelemetry}
                />

                <Divider inset={55} />
                <div style={S.row}>
                  <IconBadge bg="rgba(59,130,246,0.14)" color="#3b82f6">
                    <Database size={15} strokeWidth={1.85} />
                  </IconBadge>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={S.title}>本地数据备份</div>
                    <div style={S.sub}>进化、记忆、待办与对话（默认不含 API Key）</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      onClick={() => void handleExportLocalBackup()}
                      style={S.pillBtn}
                    >
                      <Download size={12} strokeWidth={1.9} />
                      <span>导出备份</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => backupFileInputRef.current?.click()}
                      style={S.pillBtn}
                    >
                      <Upload size={12} strokeWidth={1.9} />
                      <span>导入恢复</span>
                    </button>
                    <input
                      ref={backupFileInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={(e) => void handleImportLocalBackupFile(e)}
                      style={{ display: 'none' }}
                    />
                  </div>
                </div>
                {backupNotice && (
                  <div
                    style={{
                      padding: '0 14px 10px 55px',
                      fontSize: 11,
                      lineHeight: 1.4,
                      color: backupNotice.ok ? '#10b981' : '#f43f5e',
                    }}
                  >
                    {backupNotice.text}
                  </div>
                )}

                <Divider inset={55} />
                <ToggleItem
                  icon={<Code2 size={15} strokeWidth={1.85} />}
                  bg="rgba(245,158,11,0.14)"
                  color="#d97706"
                  title="HTML 自我造型沙盒"
                  sub="隔离沙盒安全运行，异常自动熔断恢复"
                  checked={perms.htmlSelfEvolution}
                  onToggle={() => patchPerms({ htmlSelfEvolution: !perms.htmlSelfEvolution })}
                />
              </div>

              <div style={S.secTitle}>云端与电脑扩展</div>
              <div style={S.card}>
                <button
                  type="button"
                  onClick={() => setCloudExpanded((v) => !v)}
                  style={{ ...S.row, cursor: 'pointer' }}
                >
                  <IconBadge
                    bg="var(--moss-btn-bg)"
                    color="var(--moss-text-secondary)"
                  >
                    <SlidersHorizontal size={15} strokeWidth={1.85} />
                  </IconBadge>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={S.title}>云端同步、服务器与电脑远控</div>
                    <div style={S.sub}>
                      {remoteUrl.trim() || DEFAULT_CLOUD_SERVER_URL} · 同步码 {deviceId}
                    </div>
                  </div>
                  {cloudExpanded ? (
                    <ChevronDown size={15} strokeWidth={1.85} color="var(--moss-text-muted)" />
                  ) : (
                    <ChevronRight size={15} strokeWidth={1.85} color="var(--moss-text-muted)" />
                  )}
                </button>

                {cloudExpanded && (
                  <>
                    {/* 云端档案同步码 */}
                    <Divider />
                    <div style={{ padding: '12px 14px' }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          marginBottom: 8,
                        }}
                      >
                        <IconBadge>
                          <KeyRound size={14} strokeWidth={1.85} />
                        </IconBadge>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ ...S.title, fontSize: 13 }}>云端档案同步码</div>
                          <div style={S.sub}>跨手机同步进化、记忆与待办</div>
                        </div>
                        <button
                          type="button"
                          style={S.pillBtn}
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(deviceId);
                              setDeviceNotice({ ok: true, text: '已复制同步码，可在新设备粘贴' });
                            } catch {
                              setDeviceNotice({ ok: true, text: `当前同步码：${deviceId}` });
                            }
                          }}
                        >
                          <Copy size={12} strokeWidth={1.85} />
                          <span>复制</span>
                        </button>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          value={deviceDraft}
                          onChange={(e) => setDeviceDraft(e.target.value)}
                          placeholder="输入同步码（如 moss-xxxx）"
                          style={{
                            ...S.input,
                            flex: 1,
                            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                          }}
                        />
                        <button
                          type="button"
                          style={{ ...S.pillBtn, height: 35, borderRadius: 10 }}
                          onClick={() => handleApplyDeviceId(deviceDraft)}
                        >
                          切换档案
                        </button>
                      </div>
                      <div style={{ display: 'flex', gap: 6, marginTop: 7 }}>
                        <button
                          type="button"
                          style={{ ...S.pillBtn, flex: 1, height: 28, fontSize: 11 }}
                          onClick={() => handleApplyDeviceId('default')}
                        >
                          切回默认档
                        </button>
                        <button
                          type="button"
                          style={{ ...S.pillBtn, flex: 1, height: 28, fontSize: 11 }}
                          onClick={() => {
                            const fresh = generateFreshDeviceId();
                            setDeviceIdState(fresh);
                            setDeviceDraft(fresh);
                            setDeviceNotice({ ok: true, text: `已新建档案 ${fresh}` });
                            onReconnectServer?.();
                          }}
                        >
                          新建档案
                        </button>
                      </div>
                      {deviceNotice && (
                        <div
                          style={{
                            marginTop: 6,
                            fontSize: 11,
                            color: deviceNotice.ok ? '#10b981' : '#f43f5e',
                          }}
                        >
                          {deviceNotice.text}
                        </div>
                      )}
                    </div>

                    {/* 服务器地址 */}
                    <Divider />
                    <div
                      style={{
                        padding: '12px 14px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <IconBadge bg="rgba(59,130,246,0.13)" color="#3b82f6">
                          <Server size={14} strokeWidth={1.85} />
                        </IconBadge>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ ...S.title, fontSize: 13 }}>服务器地址</div>
                          <div style={S.sub}>官方云端 {DEFAULT_CLOUD_SERVER_URL} 或自建地址</div>
                        </div>
                      </div>
                      <input
                        value={remoteUrl}
                        onChange={(e) => setRemoteUrl(e.target.value)}
                        placeholder={DEFAULT_CLOUD_SERVER_URL}
                        style={S.input}
                      />
                      <input
                        type="password"
                        value={remoteToken}
                        onChange={(e) => setRemoteToken(e.target.value)}
                        placeholder="Access Token（免密可留空）"
                        style={S.input}
                      />
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          disabled={pinging}
                          onClick={() => void handleSaveServer()}
                          style={{ ...S.pillBtn, flex: 1, height: 32, borderRadius: 10 }}
                        >
                          {pinging ? '测速中…' : '保存并测速'}
                        </button>
                        <button
                          type="button"
                          disabled={pinging}
                          onClick={() => void handleSaveServer(DEFAULT_CLOUD_SERVER_URL)}
                          style={{
                            ...S.pillBtn,
                            flex: 1,
                            height: 32,
                            borderRadius: 10,
                            background: 'var(--moss-accent-soft)',
                            border: '0.5px solid var(--moss-accent)',
                          }}
                        >
                          一键官方云端
                        </button>
                      </div>
                      {pingResult && (
                        <div
                          style={{
                            fontSize: 11,
                            color: pingResult.ok ? '#10b981' : '#f43f5e',
                          }}
                        >
                          {pingResult.text}
                        </div>
                      )}
                    </div>

                    {/* 家里电脑远控开关 */}
                    <Divider />
                    <ToggleItem
                      icon={<Laptop size={14} strokeWidth={1.85} />}
                      bg="rgba(99,102,241,0.14)"
                      color="#6366f1"
                      title="家里电脑远控"
                      sub="允许远程调用家中电脑协同桥扩展工具"
                      checked={perms.pcCompanionBridge}
                      onToggle={() =>
                        patchPerms({ pcCompanionBridge: !perms.pcCompanionBridge })
                      }
                    />

                    {/* 恢复默认设置 */}
                    <Divider />
                    <button
                      type="button"
                      onClick={handleResetDefaults}
                      style={{
                        ...S.row,
                        justifyContent: 'center',
                        gap: 6,
                        fontSize: 12.5,
                        fontWeight: 550,
                        cursor: 'pointer',
                        color: resetNotice ? '#10b981' : 'var(--moss-text-secondary)',
                      }}
                    >
                      {resetNotice ? (
                        <Check size={14} strokeWidth={2} />
                      ) : (
                        <RotateCcw size={13} strokeWidth={1.85} />
                      )}
                      <span>{resetNotice ? '已恢复默认设置' : '恢复默认设置'}</span>
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>

        {/* 固定底部收口：单个清爽全宽完成按钮 */}
        <div
          style={{
            padding: '10px 16px max(16px, env(safe-area-inset-bottom))',
            borderTop: '0.5px solid var(--moss-divider)',
            background: 'var(--moss-sheet-bg)',
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              width: '100%',
              height: 42,
              borderRadius: 13,
              border: 'none',
              cursor: 'pointer',
              background: 'var(--moss-accent, #67e8f9)',
              color: isDark ? '#081018' : '#ffffff',
              fontSize: 14,
              fontWeight: 650,
            }}
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
