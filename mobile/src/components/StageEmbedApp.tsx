import React, { useCallback, useEffect, useState } from 'react';
import { Moss3DStage, type MossActionOverride } from './Moss3DStage';
import type { EvolutionStageLevel } from '../core/evolutionTypes';
import type { StageSpeciesId } from './stages/speciesRegistry';
import type { MossMood } from '../types';

function parseInitialParams(): {
  species: StageSpeciesId;
  level: EvolutionStageLevel;
} {
  const qs = new URLSearchParams(window.location.search);
  const rawSpecies = qs.get('species') || 'poop_cool';
  const species: StageSpeciesId =
    rawSpecies === 'cyber_cat' || rawSpecies === 'storm_cloud' ? rawSpecies : 'poop_cool';
  const rawLevel = Number(qs.get('level') || '5');
  const clamped = Math.min(5, Math.max(1, Number.isFinite(rawLevel) ? Math.round(rawLevel) : 5));
  return { species, level: clamped as EvolutionStageLevel };
}

export default function StageEmbedApp() {
  const initial = parseInitialParams();
  const [speciesId, setSpeciesId] = useState<StageSpeciesId>(initial.species);
  const [stageLevel, setStageLevel] = useState<EvolutionStageLevel>(initial.level);
  const [mood, setMood] = useState<MossMood>('idle');
  const [actionOverride, setActionOverride] = useState<MossActionOverride>('wave');
  const [evolvingTrigger, setEvolvingTrigger] = useState(0);
  const [interactionEffect, setInteractionEffect] = useState<{
    type: 'pet' | 'feed' | 'checkin';
    seq: number;
  } | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-ui-theme', 'obsidian');
    document.body.style.margin = '0';
    document.body.style.padding = '0';
    document.body.style.background = '#080a0f';
    document.body.style.overflow = 'hidden';

    const onMessage = (ev: MessageEvent) => {
      const msg = ev.data;
      if (!msg || typeof msg !== 'object' || msg.source !== 'voo-website') return;
      if (msg.type === 'set_character') {
        const nextSpecies =
          msg.species === 'cyber_cat' || msg.species === 'storm_cloud' ? msg.species : 'poop_cool';
        const nextLevel = Math.min(5, Math.max(1, Number(msg.level || 5))) as EvolutionStageLevel;
        setSpeciesId(nextSpecies);
        setStageLevel(nextLevel);
        if (msg.evolveFx) {
          setEvolvingTrigger((n) => n + 1);
        } else {
          setActionOverride(nextLevel >= 4 ? 'cool' : 'wave');
        }
      } else if (msg.type === 'play_action') {
        const act = String(msg.action || 'wave');
        if (act === 'evolve') {
          setEvolvingTrigger((n) => n + 1);
        } else if (act === 'pet') {
          setInteractionEffect((prev) => ({ type: 'pet', seq: (prev?.seq || 0) + 1 }));
          setActionOverride('jump');
        } else {
          setActionOverride(act as MossActionOverride);
        }
      } else if (msg.type === 'set_mood') {
        setMood((msg.mood as MossMood) || 'idle');
      }
    };

    window.addEventListener('message', onMessage);
    try {
      window.parent?.postMessage({ source: 'voo-stage', type: 'ready' }, '*');
    } catch {
      // ignore cross-origin parent
    }
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const handlePoke = useCallback(() => {
    setInteractionEffect((prev) => ({ type: 'pet', seq: (prev?.seq || 0) + 1 }));
    setActionOverride((prev) => (prev === 'jump' ? 'spin' : 'jump'));
    try {
      window.parent?.postMessage({ source: 'voo-stage', type: 'poked' }, '*');
    } catch {
      // ignore
    }
  }, []);

  const handleActionDone = useCallback(() => {
    setActionOverride(null);
  }, []);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        background: '#080a0f',
      }}
    >
      <Moss3DStage
        mood={mood}
        micLevel={0}
        strangerFlash={false}
        actionOverride={actionOverride}
        onActionDone={handleActionDone}
        onPoke={handlePoke}
        speciesId={speciesId}
        stageLevel={stageLevel}
        evolvingTrigger={evolvingTrigger}
        interactionEffect={interactionEffect}
      />
    </div>
  );
}
