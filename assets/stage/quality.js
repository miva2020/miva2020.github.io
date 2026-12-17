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
    starSize: 1,
    rotate: 0.045       // 整体自转角速度（rad/s）
  },
  mid: {
    dpr: 1.75,
    ribbon: 36000,
    dust: 48000,
    starSize: 0.8,
    rotate: 0.04
  },
  low: {
    dpr: 1.5,
    ribbon: 12000,
    dust: 16000,
    starSize: 0.6,
    rotate: 0.03
  }
};

export function getProfile(name) {
  return PROFILES[name] || PROFILES.mid;
}

export { PROFILES };
