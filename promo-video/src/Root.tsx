import React from 'react';
import { Composition } from 'remotion';
import { Main } from './Main';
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
import { AllayPreview } from './scenes/AllayPreview';
import { DragonTurntable } from './scenes/DragonTurntable';
import { DragonShowcase } from './scenes/DragonShowcase';
import { DragonLegCheck } from './scenes/DragonLegCheck';
import { DragonNeckTailCheck } from './scenes/DragonNeckTailCheck';
import { MoonwoodProbe } from './scenes/MoonwoodProbe';
import { FPS, DURATION_SECONDS, WIDTH, HEIGHT } from './constants';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="ModCraftingPromo"
        component={Main}
        durationInFrames={Math.round(DURATION_SECONDS * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="ForestPreview"
        component={ForestScene}
        durationInFrames={Math.round(10 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="TunnelPreview"
        component={TunnelScene}
        durationInFrames={Math.round(6 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="WorkbenchPreview"
        component={WorkbenchScene}
        durationInFrames={Math.round(9 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="CottagePreview"
        component={CottageScene}
        durationInFrames={Math.round(15 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="ModelPreview"
        component={ModelScene}
        durationInFrames={Math.round(10 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="MontagePreview"
        component={MontageScene}
        durationInFrames={Math.round(8 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="DragonPreview"
        component={DragonScene}
        durationInFrames={Math.round(29 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="ForgePreview"
        component={ForgeScene}
        durationInFrames={Math.round(10 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="BuildPreview"
        component={BuildScene}
        durationInFrames={Math.round(7 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="NightPreview"
        component={NightScene}
        durationInFrames={Math.round(7 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="EndPreview"
        component={EndScene}
        durationInFrames={Math.round(6 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="PostPreview"
        component={PostScene}
        durationInFrames={Math.round(3 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="AllayPreview"
        component={AllayPreview}
        durationInFrames={Math.round(6 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="DragonTurntable"
        component={DragonTurntable}
        durationInFrames={Math.round(8 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="DragonShowcase"
        component={DragonShowcase}
        durationInFrames={Math.round(12 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="DragonLegCheck"
        component={DragonLegCheck}
        durationInFrames={Math.round(6 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="DragonNeckTailCheck"
        component={DragonNeckTailCheck}
        durationInFrames={Math.round(8 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
      <Composition
        id="MoonwoodProbe"
        component={MoonwoodProbe}
        durationInFrames={Math.round(8 * FPS)}
        fps={FPS}
        width={WIDTH}
        height={HEIGHT}
      />
    </>
  );
};
