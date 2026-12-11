import React from 'react';
import { AbsoluteFill, Audio, Sequence, staticFile } from 'remotion';
import { ForestScene } from './scenes/ForestScene';
import { TunnelScene } from './scenes/TunnelScene';
import { WorkbenchScene } from './scenes/WorkbenchScene';
import { CottageScene } from './scenes/CottageScene';
import { ModelScene } from './scenes/ModelScene';
import { MontageScene } from './scenes/MontageScene';
import { DragonScene } from './scenes/DragonScene';
import { ForgeScene } from './scenes/ForgeScene';
import { BuildScene } from './scenes/BuildScene';
import { NightScene } from './scenes/NightScene';
import { EndScene } from './scenes/EndScene';
import { PostScene } from './scenes/PostScene';
import { TIMELINE, sceneFrames, seconds } from './constants';

const scene = (timing: { start: number; end: number }) => ({
  from: seconds(timing.start),
  durationInFrames: sceneFrames(timing),
});

export const Main: React.FC = () => {
  return (
    <AbsoluteFill style={{ background: '#08111f' }}>
      <Audio src={staticFile('audio/score.wav')} />
      <Sequence {...scene(TIMELINE.forest)} name="Forest">
        <ForestScene />
      </Sequence>
      <Sequence {...scene(TIMELINE.tunnel)} name="Tunnel">
        <TunnelScene />
      </Sequence>
      <Sequence {...scene(TIMELINE.workbench)} name="Workbench">
        <WorkbenchScene />
      </Sequence>
      <Sequence {...scene(TIMELINE.cottage)} name="Cottage">
        <CottageScene />
      </Sequence>
      <Sequence {...scene(TIMELINE.model)} name="Model">
        <ModelScene />
      </Sequence>
      <Sequence {...scene(TIMELINE.montage)} name="Montage">
        <MontageScene />
      </Sequence>
      <Sequence {...scene(TIMELINE.dragon)} name="Dragon">
        <DragonScene />
      </Sequence>
      <Sequence {...scene(TIMELINE.forge)} name="Forge">
        <ForgeScene />
      </Sequence>
      <Sequence {...scene(TIMELINE.build)} name="Build-Exit">
        <BuildScene />
      </Sequence>
      <Sequence {...scene(TIMELINE.night)} name="Night">
        <NightScene />
      </Sequence>
      <Sequence {...scene(TIMELINE.endcard)} name="End-Card">
        <EndScene />
      </Sequence>
      <Sequence {...scene(TIMELINE.postcredits)} name="Post-Credits">
        <PostScene />
      </Sequence>
    </AbsoluteFill>
  );
};
