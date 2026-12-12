// 镜头注册表：按时间顺序排列，engine 会选 from <= 当前拍 的最后一个。

import { s0 } from './s0-prompt.js';
import { s1 } from './s1-strike.js';
import { s2 } from './s2-features.js';
import { s3 } from './s3-tools.js';
import { s4 } from './s4-warp.js';
import { s5 } from './s5-truth.js';
import { s6 } from './s6-world.js';
import { s7 } from './s7-hosts.js';
import { s8 } from './s8-finale.js';

export function buildShots() {
  return [s0, s1, s2, s3, s4, s5, s6, s7, s8];
}
