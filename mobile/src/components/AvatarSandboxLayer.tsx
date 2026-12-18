import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { MossMood } from '../types';
import type { EvolutionStageLevel, SandboxSnapshot } from '../core/evolutionTypes';

export interface AvatarSandboxLayerProps {
  snapshot: SandboxSnapshot | null;
  mood: MossMood;
  audioLevel: number;
  stageLevel: EvolutionStageLevel;
  pokeCount: number;
  onCrash: (snapshot: SandboxSnapshot, errorMessage: string) => void;
}

const HEARTBEAT_TIMEOUT_MS = 2200;
const WATCHDOG_POLL_MS = 250;

function buildWrappedSandboxHtml(snapshot: SandboxSnapshot): string {
  const versionLiteral = JSON.stringify(snapshot.versionId);
  const resetCss =
    'html,body{margin:0;padding:0;width:100%;height:100%;background:transparent!important;overflow:hidden;}';

  // Compact 15-line Crash Watchdog & Signal Receiver injected before user HTML
  const watchdogScript = `<script>
(function(){
  var V=${versionLiteral};
  var P=function(t,m){try{parent.postMessage({type:t,versionId:V,message:m||''},'*');}catch(_){}};
  window.onerror=function(msg,_s,line,col,err){
    P('moss_sandbox_error',String((err&&err.message)||msg||'Runtime error')+(line?' (L'+line+':'+col+')':''));
    return true;
  };
  window.onunhandledrejection=function(e){
    var r=e&&e.reason;P('moss_sandbox_error','Promise: '+String((r&&r.message)||r||'Rejected'));
  };
  window.__MOSS_SIGNAL__={mood:'idle',audioLevel:0,stageLevel:1,pokeCount:0};
  window.addEventListener('message',function(ev){
    var d=ev&&ev.data;if(!d||d.type!=='moss_signal')return;
    window.__MOSS_SIGNAL__={mood:d.mood,audioLevel:d.audioLevel,stageLevel:d.stageLevel,pokeCount:d.pokeCount};
    try{window.dispatchEvent(new CustomEvent('moss-signal',{detail:window.__MOSS_SIGNAL__}));}catch(_){}
  });
  P('moss_sandbox_heartbeat');setInterval(function(){P('moss_sandbox_heartbeat');},700);
})();
</script>`;

  const raw = snapshot.htmlCode || '';
  const hasHeadOpen = /<head(\s[^>]*)?>/i.test(raw);
  if (hasHeadOpen) {
    return raw.replace(
      /<head(\s[^>]*)?>/i,
      (match) => `${match}<meta charset="utf-8"><style>${resetCss}</style>${watchdogScript}`
    );
  }

  const hasHtmlOpen = /<html(\s[^>]*)?>/i.test(raw);
  if (hasHtmlOpen) {
    return raw.replace(
      /<html(\s[^>]*)?>/i,
      (match) => `${match}<head><meta charset="utf-8"><style>${resetCss}</style>${watchdogScript}</head>`
    );
  }

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${resetCss}</style>${watchdogScript}</head><body>${raw}</body></html>`;
}

export const AvatarSandboxLayer: React.FC<AvatarSandboxLayerProps> = ({
  snapshot,
  mood,
  audioLevel,
  stageLevel,
  pokeCount,
  onCrash,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const onCrashRef = useRef(onCrash);
  onCrashRef.current = onCrash;

  const signalRef = useRef({ mood, audioLevel, stageLevel, pokeCount });
  signalRef.current = { mood, audioLevel, stageLevel, pokeCount };

  const [crashedVersionId, setCrashedVersionId] = useState<string | null>(null);
  const trippedRef = useRef(false);
  const lastHeartbeatRef = useRef<number>(0);

  const versionId = snapshot?.versionId ?? null;

  const wrappedHtml = useMemo(() => {
    if (!snapshot) return '';
    return buildWrappedSandboxHtml(snapshot);
  }, [snapshot]);

  const postLiveSignal = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    const s = signalRef.current;
    try {
      win.postMessage(
        {
          type: 'moss_signal',
          mood: s.mood,
          audioLevel: s.audioLevel,
          stageLevel: s.stageLevel,
          pokeCount: s.pokeCount,
        },
        '*'
      );
    } catch {
      // Ignore transient iframe unload errors
    }
  };

  // Watchdog lifecycle per snapshot version
  useEffect(() => {
    if (!snapshot) {
      trippedRef.current = false;
      setCrashedVersionId(null);
      return;
    }

    trippedRef.current = false;
    setCrashedVersionId((prev) => (prev === snapshot.versionId ? null : prev));
    lastHeartbeatRef.current = performance.now();

    const activeSnapshot = snapshot;

    const tripFault = (errorMessage: string) => {
      if (trippedRef.current) return;
      trippedRef.current = true;
      setCrashedVersionId(activeSnapshot.versionId);
      onCrashRef.current(activeSnapshot, errorMessage);
    };

    const handleMessage = (event: MessageEvent) => {
      const iframeWin = iframeRef.current?.contentWindow;
      if (!iframeWin || event.source !== iframeWin) return;
      const data = event.data as
        | { type?: string; versionId?: string; message?: string }
        | null
        | undefined;
      if (!data || typeof data !== 'object') return;
      if (data.versionId !== activeSnapshot.versionId) return;

      if (data.type === 'moss_sandbox_heartbeat') {
        lastHeartbeatRef.current = performance.now();
        return;
      }

      if (data.type === 'moss_sandbox_error') {
        const msg =
          typeof data.message === 'string' && data.message.trim()
            ? data.message.trim()
            : '沙盒脚本运行异常';
        tripFault(msg);
      }
    };

    window.addEventListener('message', handleMessage);

    const timer = window.setInterval(() => {
      if (trippedRef.current) return;
      const elapsed = performance.now() - lastHeartbeatRef.current;
      if (elapsed > HEARTBEAT_TIMEOUT_MS) {
        tripFault('沙盒心跳超时（超过 2.2 秒无响应，疑似死循环或主线程卡死）');
      }
    }, WATCHDOG_POLL_MS);

    return () => {
      window.removeEventListener('message', handleMessage);
      window.clearInterval(timer);
    };
  }, [snapshot]);

  // Push live Moss mood / voice / stage / poke signals into the sandbox
  useEffect(() => {
    if (!versionId || crashedVersionId === versionId) return;
    postLiveSignal();
  }, [versionId, crashedVersionId, mood, audioLevel, stageLevel, pokeCount]);

  if (!snapshot || crashedVersionId === snapshot.versionId) {
    return null;
  }

  const isOverlay = snapshot.mode === 'overlay_html';

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        background: 'transparent',
        pointerEvents: isOverlay ? 'none' : 'auto',
        zIndex: isOverlay ? 6 : 5,
      }}
      aria-label="Moss HTML 沙盒层"
    >
      <iframe
        key={snapshot.versionId}
        ref={iframeRef}
        title={`Moss Sandbox ${snapshot.versionId}`}
        sandbox="allow-scripts"
        srcDoc={wrappedHtml}
        onLoad={postLiveSignal}
        style={{
          width: '100%',
          height: '100%',
          border: 'none',
          display: 'block',
          background: 'transparent',
          pointerEvents: isOverlay ? 'none' : 'auto',
        }}
      />
    </div>
  );
};
