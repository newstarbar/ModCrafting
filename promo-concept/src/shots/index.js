// 6 幕零重复电影分镜注册表（总长 92 拍 = 46.000s @ 120 BPM）。

import { s0 } from './s0-prompt.js';
import { s1 } from './s1-strike.js';
import { s2 } from './s2-features.js';
import { s3 } from './s3-tools.js';
import { s4 } from './s4-warp.js';
import { s5 } from './s5-truth.js';

export function buildShots() {
  return [s0, s1, s2, s3, s4, s5];
}
