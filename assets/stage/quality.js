// ============================================================================
// assets/stage/quality.js — 舞台三档参数
// high：桌面主力，全效果；mid：集显/移动高配；low：低端机。
// 第 6 步会在此基础上加帧时间看门狗与自动降档。
// ============================================================================

const PROFILES = {
  high: {
    dpr: 2,
    ribbon: 90000,      // 螺旋光带点数（三条合计）
    dust: 120000,        // 锥体金尘
    galaxy: 60000,       // 星系盘（同心环 + 双旋臂 + 弥散）
    stars: 2600,         // 背景星场
    meteors: 3,          // 流星并发数
    starSize: 1,
    rotate: 0.045       // 整体自转角速度（rad/s）
  },
  mid: {
    dpr: 1.75,
    ribbon: 36000,
    dust: 48000,
    galaxy: 24000,
    stars: 1200,
    meteors: 2,
    starSize: 0.8,
    rotate: 0.04
  },
  low: {
    dpr: 1.5,
    ribbon: 12000,
    dust: 16000,
    galaxy: 8000,
    stars: 600,
    meteors: 1,
    starSize: 0.6,
    rotate: 0.03
  }
};

export function getProfile(name) {
  return PROFILES[name] || PROFILES.mid;
}

const ORDER = ["high", "mid", "low"];

// 降档：high → mid → low → null（null 表示回落到 SVG 场景）
export function nextQuality(name) {
  const i = ORDER.indexOf(name);
  if (i < 0 || i >= ORDER.length - 1) return null;
  return ORDER[i + 1];
}

export function particleCount(p) {
  return p.ribbon + p.dust + p.galaxy + p.stars;
}

export { PROFILES };
