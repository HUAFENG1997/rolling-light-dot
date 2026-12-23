// 滚动的光点 · 小程序核心引擎（由 web/index.html 同步移植）
// 包含：程序合成音乐（wx.createWebAudioContext）、10 套音频驱动场景背景、玩法与特效。
// 不直接操作界面，界面状态放在 hud 对象里，由页面通过 onHud 回调同步到 WXML。
'use strict';

function createGame(opts) {
  opts = opts || {};
  var canvas = opts.canvas;
  var ctx = opts.ctx;
  var onHud = opts.onHud || function () {};

  // ===================== 基础工具 =====================
  function hexRgb(h) {
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  }
  function css(c, a) {
    if (!c) return '#fff';
    return 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + (a == null ? 1 : a) + ')';
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  // ===================== 编曲系统（Web Audio 合成，无需音频文件） =====================
  // 10 套场景各配一首专属曲子，曲长 = 场景持续的等级数（多数 2 级，深渊 3 级）：
  //   第一级"陈述" -> 第二级"变奏"（加/减乐器、换鼓型、换钩子乐器），背景一换歌就换
  // 全部在 A 小调（C 大调音列）里、同一套音色家族（方波/锯齿/三角/正弦），
  // 靠节奏型和配器区分性格，不再靠"越放越快"
  var CH = {
    Am:    { root: 33, notes: [57, 60, 64, 69] },
    F:     { root: 29, notes: [53, 57, 60, 65] },
    Fmaj7: { root: 29, notes: [53, 57, 60, 64] },
    C:     { root: 36, notes: [55, 60, 64, 67] },
    G:     { root: 31, notes: [55, 59, 62, 67] },
    Em:    { root: 28, notes: [52, 55, 59, 64] },
    Dm:    { root: 38, notes: [50, 53, 57, 62] },
    Am7:   { root: 33, notes: [57, 60, 64, 67] }
  };
  var THEME_TRACKS = {
    // 星夜：第一轮 LV1-3 走经典起手式（见 scheduleStep 里的 legacy 分支）；这里供 LV21+ 第二轮起使用
    star: {
      name: '星夜', bpm: [100], prog: ['Am', 'F', 'C', 'G'],
      stages: [
        { name: '星夜', desc: '铺底 + 轻踩镲',
          padVol: 0.034, padCut: 800, bass: null, kick: [], kickVol: 0, snare: [], snareVol: 0,
          hat: '8', hatVol: 0.03, open: [], openVol: 0, arp: null, lead: null, hooks: [] }
      ]
    },
    // 霓虹：经典起手式（LV2 低音+底鼓，LV3 琶音+军鼓+十六分踩镲），第二轮起复用同一套
    neon: {
      name: '霓虹', bpm: [108, 116], prog: ['Am', 'F', 'C', 'G'],
      stages: [
        { name: '霓虹初现', desc: '低音与底鼓进入',
          padVol: 0.038, padCut: 1220,
          bass: { pat: [0, 3, 6, 8, 11, 14], dur: 0.2, vol: 0.244, cut: 970 },
          kick: [0, 8], kickVol: 0.56, snare: [], snareVol: 0,
          hat: '8', hatVol: 0.042, open: [], openVol: 0, arp: null, lead: null, hooks: [] },
        { name: '霓虹加速', desc: '琶音、军鼓、十六分踩镲进入',
          padVol: 0.042, padCut: 1650,
          bass: { pat: [0, 3, 6, 8, 11, 14], dur: 0.2, vol: 0.266, cut: 1130, jumpStep: 11 },
          kick: [0, 6, 8], kickVol: 0.59, snare: [4, 12], snareVol: 0.2,
          hat: '16', hatVol: 0.041, open: [], openVol: 0,
          arp: { pat: [0, 1, 2, 3, 2, 1], div: 1, oct: 12, wave: 'square', vol: 0.045, cut: 3050, q: 1.6 },
          lead: null, hooks: [] }
      ]
    },
    // 熔岩：热、推土感，八分低音 + 四拍底鼓 + 低音鼓过门
    lava: {
      name: '熔岩', bpm: [118, 124], prog: ['Am', 'G', 'F', 'G'],
      stages: [
        { name: '熔岩涌动', desc: '八分低音 + 四拍底鼓 + 低音鼓过门',
          pad: false,
          bass: { pat: [0, 2, 4, 6, 8, 10, 12, 14], dur: 0.18, vol: 0.24, cut: 1150 },
          kick: [0, 4, 8, 12], kickVol: 0.6, snare: [4, 12], snareVol: 0.22,
          hat: '16', hatVol: 0.04, open: [6, 14], openVol: 0.04,
          arp: { pat: [3, 2, 1, 0, 1, 2, 3, 2], div: 1, oct: 12, wave: 'square', vol: 0.04, cut: 2600, q: 1.6 },
          lead: null,
          hooks: [{ type: 'tom', steps: [[13, 0], [14, -1], [15, -2]], vol: 0.22 }] },
        { name: '熔岩奔流', desc: '主旋律进入 + 低音八度跳 + 切分重音',
          pad: false,
          bass: { pat: [0, 2, 3, 4, 6, 8, 10, 11, 12, 14], dur: 0.18, vol: 0.26, cut: 1250, jumpStep: 14 },
          kick: [0, 4, 8, 12], kickVol: 0.63, snare: [4, 12], snareVol: 0.23,
          hat: '16', hatVol: 0.042, open: [2, 6, 10, 14], openVol: 0.045,
          arp: { pat: [0, 1, 2, 3, 2, 1], div: 1, oct: 12, wave: 'square', vol: 0.046, cut: 2900, q: 1.6 },
          lead: { phrases: [0, 4], vol: 0.05, dur: 0.3 },
          hooks: [{ type: 'tom', steps: [[13, 0], [14, -1], [15, -2]], vol: 0.22 },
                  { type: 'stab', steps: [6, 14], vol: 0.018 }] }
      ]
    },
    // 极光：轻盈空灵。第一级铺底+半速呼吸律动+铃音（留白但不空），第二级铺底退场，鼓组与主旋律逐步加满
    aurora: {
      name: '极光', bpm: [112, 118], prog: ['Am', 'Em', 'F', 'C'],
      stages: [
        { name: '极光流转', desc: '呼吸拍 · 长音低音 + 八分琶音 + 铃音',
          padVol: 0.05, padCut: 1500,
          bass: { pat: [0, 6, 8], dur: 0.36, vol: 0.21, cut: 760, q: 0.9 },
          kick: [0, 8], kickVol: 0.46, snare: [12], snareVol: 0.11,
          hat: '8', hatVol: 0.03, open: [], openVol: 0,
          arp: { pat: [0, 1, 2, 3], div: 2, oct: 12, wave: 'square', vol: 0.026, cut: 2000, q: 1.3 },
          lead: null,
          hooks: [{ type: 'padhi', vol: 0.02 },
                  { type: 'bell', seq: [[0, 3], [4, 2], [6, 1], [10, 2], [12, 3]], oct: 24, vol: 0.052, dur: 0.9 }] },
        { name: '极光盛放', desc: '铺底退场 · 鼓组与主旋律加入 · 铃音延续',
          pad: false,
          bass: { pat: [0, 3, 6, 8, 11, 14], dur: 0.2, vol: 0.23, cut: 1050, jumpStep: 11 },
          kick: [0, 4, 8, 12], kickVol: 0.55, snare: [4, 12], snareVol: 0.19,
          hat: '16', hatVol: 0.038, open: [6, 14], openVol: 0.034,
          arp: { pat: [0, 1, 2, 3, 2, 1], div: 1, oct: 12, wave: 'square', vol: 0.04, cut: 2600, q: 1.6 },
          lead: { phrases: [5, 2], vol: 0.046, dur: 0.3 },
          hooks: [{ type: 'padhi', vol: 0.014 },
                  { type: 'bell', seq: [[0, 3], [4, 2], [8, 1], [12, 2]], oct: 24, vol: 0.042, dur: 0.8 }] }
      ]
    },
    // 晶棱：清脆的玻璃点音 + 反拍开镲
    crystal: {
      name: '晶棱', bpm: [124, 130], prog: ['C', 'G', 'Am', 'F'],
      stages: [
        { name: '晶棱初鸣', desc: '环形琶音 + 玻璃点音 + 反拍开镲',
          pad: false,
          bass: { pat: [0, 3, 6, 8, 11, 14], dur: 0.2, vol: 0.25, cut: 1150, jumpStep: 11 },
          kick: [0, 4, 8, 12], kickVol: 0.6, snare: [4, 12], snareVol: 0.22,
          hat: '16', hatVol: 0.042, open: [2, 10], openVol: 0.045,
          arp: { pat: [0, 2, 1, 3, 2, 1], div: 1, oct: 12, wave: 'square', vol: 0.044, cut: 2800, q: 1.6 },
          lead: null,
          hooks: [{ type: 'ping', steps: [2, 6, 10, 14], deg: 3, oct: 24, vol: 0.034, dur: 0.18 }] },
        { name: '晶棱炽亮', desc: '主旋律 + 高八度叠音 + 切分重音',
          pad: false,
          bass: { pat: [0, 3, 6, 8, 11, 14], dur: 0.2, vol: 0.26, cut: 1250, jumpStep: 11 },
          kick: [0, 4, 8, 12], kickVol: 0.62, snare: [4, 12], snareVol: 0.23,
          hat: '16', hatVol: 0.044, open: [2, 6, 10, 14], openVol: 0.046,
          arp: { pat: [0, 1, 2, 3, 2, 1], div: 1, oct: 12, wave: 'square', vol: 0.048, cut: 3050, q: 1.6 },
          lead: { phrases: [1, 6], vol: 0.05, dur: 0.3 },
          hooks: [{ type: 'ping', steps: [2, 6, 10, 14], deg: 3, oct: 24, vol: 0.036, dur: 0.18 },
                  { type: 'top', vol: 0.014 },
                  { type: 'stab', steps: [6, 14], vol: 0.018 }] }
      ]
    },
    // 潮汐：半拍军鼓的摇摆感 + 水滴拨弦
    tide: {
      name: '潮汐', bpm: [126, 132], prog: ['Am', 'Fmaj7', 'C', 'Em'],
      stages: [
        { name: '潮汐律动', desc: '半拍军鼓 + 水滴拨弦（摇摆感）',
          padVol: 0.044, padCut: 1900,
          bass: { pat: [0, 6, 10], dur: 0.42, vol: 0.22, cut: 750, q: 0.9 },
          kick: [0, 10], kickVol: 0.56, snare: [8], snareVol: 0.22,
          hat: '8', hatVol: 0.028, open: [], openVol: 0, arp: null, lead: null,
          hooks: [{ type: 'padhi', vol: 0.016 },
                  { type: 'pluck', pat: [0, 2, 1, 3, 2, 3, 1, 2], div: 2, oct: 12, vol: 0.055, dur: 0.16 }] },
        { name: '潮汐涌动', desc: '铺底退场 · 全乐队回归 + 主旋律 + 水滴拨弦',
          pad: false,
          bass: { pat: [0, 3, 6, 8, 10, 11, 14], dur: 0.22, vol: 0.25, cut: 1100 },
          kick: [0, 4, 8, 12], kickVol: 0.58, snare: [4, 12], snareVol: 0.22,
          hat: '16', hatVol: 0.04, open: [6, 14], openVol: 0.04,
          arp: { pat: [0, 1, 2, 3, 2, 1], div: 1, oct: 12, wave: 'square', vol: 0.046, cut: 2750, q: 1.6 },
          lead: { phrases: [3, 7], vol: 0.05, dur: 0.3 },
          hooks: [{ type: 'padhi', vol: 0.016 },
                  { type: 'pluck', pat: [0, 2, 1, 3, 2, 3, 1, 2], div: 2, oct: 12, vol: 0.042, dur: 0.15 }] }
      ]
    },
    // 花岚：音乐盒式的拨弦和铃音，轻鼓；第二级鼓组与琶音才加入
    bloom: {
      name: '花岚', bpm: [130, 136], prog: ['F', 'C', 'G', 'Am'],
      stages: [
        { name: '花岚轻舞', desc: '音乐盒拨弦 + 飘落铃音 · 轻鼓',
          padVol: 0.046, padCut: 1900,
          bass: { pat: [0, 8], dur: 0.42, vol: 0.2, cut: 700, q: 0.9 },
          kick: [0, 8], kickVol: 0.44, snare: [], snareVol: 0,
          hat: '8', hatVol: 0.026, open: [], openVol: 0, arp: null, lead: null,
          hooks: [{ type: 'pluck', pat: [0, 1, 2, 3, 1, 2, 0, 1], div: 2, oct: 12, vol: 0.06, dur: 0.14 },
                  { type: 'bell', seq: [[4, 3], [12, 1]], oct: 24, vol: 0.04, dur: 0.8 }] },
        { name: '花岚漫天', desc: '铺底退场 · 鼓组与琶音加入 + 主旋律 + 铃音',
          pad: false,
          bass: { pat: [0, 3, 6, 8, 11, 14], dur: 0.2, vol: 0.24, cut: 1100 },
          kick: [0, 4, 8, 12], kickVol: 0.58, snare: [4, 12], snareVol: 0.22,
          hat: '16', hatVol: 0.04, open: [6, 14], openVol: 0.04,
          arp: { pat: [0, 1, 2, 3, 2, 1], div: 1, oct: 12, wave: 'square', vol: 0.044, cut: 2700, q: 1.6 },
          lead: { phrases: [6, 4], vol: 0.05, dur: 0.3 },
          hooks: [{ type: 'pluck', pat: [0, 1, 2, 3, 1, 2, 0, 1], div: 2, oct: 12, vol: 0.04, dur: 0.13 },
                  { type: 'bell', seq: [[0, 3], [8, 2]], oct: 24, vol: 0.036, dur: 0.8 },
                  { type: 'top', vol: 0.012 }] }
      ]
    },
    // 炽日：最烈的一首，全速鼓组 + 切分强奏 + 低音鼓连击；第二级主旋律和铃音才上
    sun: {
      name: '炽日', bpm: [138, 143], prog: ['C', 'F', 'G', 'C'],
      stages: [
        { name: '炽日升起', desc: '全速鼓组 + 切分强奏 + 低音鼓连击',
          pad: false,
          bass: { pat: [0, 2, 4, 6, 8, 10, 12, 14], dur: 0.17, vol: 0.26, cut: 1350 },
          kick: [0, 4, 8, 12], kickVol: 0.64, snare: [4, 12], snareVol: 0.24,
          hat: '16', hatVol: 0.044, open: [2, 6, 10, 14], openVol: 0.05,
          arp: { pat: [0, 1, 2, 3, 2, 3, 2, 1], div: 1, oct: 12, wave: 'square', vol: 0.044, cut: 3000, q: 1.6 },
          lead: null,
          hooks: [{ type: 'tom', steps: [[11, 1], [13, 0], [14, -1], [15, -2]], vol: 0.24 },
                  { type: 'stab', steps: [6, 14], vol: 0.02 }] },
        { name: '烈日当空', desc: '主旋律 + 高八度叠音 + 铃音闪耀',
          pad: false,
          bass: { pat: [0, 2, 4, 6, 8, 10, 12, 14], dur: 0.17, vol: 0.28, cut: 1400, jumpStep: 14 },
          kick: [0, 4, 8, 12], kickVol: 0.66, snare: [4, 12], snareVol: 0.25,
          hat: '16', hatVol: 0.046, open: [2, 6, 10, 14], openVol: 0.052,
          arp: { pat: [0, 1, 2, 3, 2, 3, 2, 1], div: 1, oct: 12, wave: 'square', vol: 0.048, cut: 3200, q: 1.6 },
          lead: { phrases: [2, 5], vol: 0.052, dur: 0.3 },
          hooks: [{ type: 'tom', steps: [[11, 1], [13, 0], [14, -1], [15, -2]], vol: 0.24 },
                  { type: 'stab', steps: [6, 14], vol: 0.02 },
                  { type: 'top', vol: 0.014 },
                  { type: 'bell', seq: [[0, 3], [8, 3]], oct: 24, vol: 0.036, dur: 0.7 }] }
      ]
    },
    // 星环：16 步旋转琶音，像绕着轨道转圈
    orbit: {
      name: '星环', bpm: [142, 146], prog: ['Am', 'F', 'C', 'Em'],
      stages: [
        { name: '星环运转', desc: '旋转琶音 + 空灵铃音',
          pad: false,
          bass: { pat: [0, 3, 6, 8, 11, 14], dur: 0.2, vol: 0.24, cut: 1100, jumpStep: 11 },
          kick: [0, 4, 8, 12], kickVol: 0.58, snare: [4, 12], snareVol: 0.21,
          hat: '16', hatVol: 0.04, open: [6, 14], openVol: 0.038,
          arp: { pat: [0, 1, 2, 3, 1, 2, 3, 2, 2, 3, 2, 1, 3, 2, 1, 0], div: 1, oct: 12, wave: 'square', vol: 0.044, cut: 2700, q: 1.6 },
          lead: null,
          hooks: [{ type: 'padhi', vol: 0.016 },
                  { type: 'bell', seq: [[0, 3], [8, 2]], oct: 24, vol: 0.036, dur: 0.85 }] },
        { name: '星河飞驰', desc: '主旋律 + 切分重音 + 高八度叠音',
          pad: false,
          bass: { pat: [0, 3, 6, 8, 11, 14], dur: 0.2, vol: 0.26, cut: 1200, jumpStep: 11 },
          kick: [0, 4, 8, 12], kickVol: 0.61, snare: [4, 12], snareVol: 0.22,
          hat: '16', hatVol: 0.042, open: [2, 6, 10, 14], openVol: 0.044,
          arp: { pat: [0, 1, 2, 3, 1, 2, 3, 2, 2, 3, 2, 1, 3, 2, 1, 0], div: 1, oct: 12, wave: 'square', vol: 0.048, cut: 2900, q: 1.6 },
          lead: { phrases: [7, 0], vol: 0.05, dur: 0.3 },
          hooks: [{ type: 'padhi', vol: 0.016 },
                  { type: 'bell', seq: [[0, 3], [4, 2], [8, 3], [12, 2]], oct: 24, vol: 0.04, dur: 0.8 },
                  { type: 'top', vol: 0.014 },
                  { type: 'stab', steps: [6, 14], vol: 0.018 }] }
      ]
    },
    // 深渊：压轴三乐章——三级都保持高速推进，靠层次逐级加码（18 暗流驱动 → 19 怒涛加主旋律 → 20 终章全体齐奏）
    abyss: {
      name: '深渊', bpm: [144, 147, 150], prog: ['Dm', 'Am', 'F', 'G'],
      stages: [
        { name: '深渊凝视', desc: '疾速暗流 · 八分低音 + 四拍底鼓 + 十六分琶音 + 低音鼓过门',
          pad: false,
          bass: { pat: [0, 2, 4, 6, 8, 10, 12, 14], dur: 0.17, vol: 0.26, cut: 1100 },
          kick: [0, 4, 8, 12], kickVol: 0.62, snare: [4, 12], snareVol: 0.21,
          hat: '16', hatVol: 0.036, open: [10], openVol: 0.03,
          arp: { pat: [0, 2, 1, 2, 3, 2, 1, 2], div: 1, oct: 12, wave: 'square', vol: 0.038, cut: 2000, q: 1.5 },
          lead: null,
          hooks: [{ type: 'sub', pat: [0, 8], oct: 0, vol: 0.24, dur: 0.35 },
                  { type: 'tom', steps: [[11, 1], [13, 0], [14, -1], [15, -2]], vol: 0.2 },
                  { type: 'bell', seq: [[0, 2], [8, 2]], oct: 12, vol: 0.036, dur: 0.5 }] },
        { name: '深渊怒涛', desc: '重音推进 · 八分低音切分 + 开镲 + 主旋律进入 + 双过门',
          pad: false,
          bass: { pat: [0, 2, 3, 4, 6, 8, 10, 11, 12, 14], dur: 0.16, vol: 0.28, cut: 1250, jumpStep: 14 },
          kick: [0, 4, 8, 12], kickVol: 0.65, snare: [4, 12], snareVol: 0.23,
          hat: '16', hatVol: 0.04, open: [2, 6, 10, 14], openVol: 0.045,
          arp: { pat: [0, 1, 2, 3, 2, 1, 2, 3], div: 1, oct: 12, wave: 'square', vol: 0.043, cut: 2700, q: 1.6 },
          lead: { phrases: [3, 7], vol: 0.048, dur: 0.28 },
          hooks: [{ type: 'sub', pat: [0, 8], oct: 0, vol: 0.2, dur: 0.35 },
                  { type: 'tom', steps: [[9, 1], [11, 0], [13, -1], [15, -2]], vol: 0.24 },
                  { type: 'stab', steps: [6, 14], vol: 0.018 }] },
        { name: '终章·星渊', desc: '主旋律 + 高八度叠音 + 切分重音 + 鸣钟（全员齐奏）',
          pad: false,
          bass: { pat: [0, 2, 3, 4, 6, 8, 10, 11, 12, 14], dur: 0.16, vol: 0.3, cut: 1350, jumpStep: 14 },
          kick: [0, 4, 8, 12], kickVol: 0.68, snare: [4, 12], snareVol: 0.24,
          hat: '16', hatVol: 0.042, open: [2, 6, 10, 14], openVol: 0.048,
          arp: { pat: [0, 1, 2, 3, 2, 3, 2, 1], div: 1, oct: 12, wave: 'square', vol: 0.048, cut: 3000, q: 1.6 },
          lead: { phrases: [4, 1], vol: 0.052, dur: 0.3 },
          hooks: [{ type: 'sub', pat: [0, 8], oct: 0, vol: 0.18, dur: 0.4 },
                  { type: 'tom', steps: [[11, 1], [13, 0], [14, -1], [15, -2]], vol: 0.24 },
                  { type: 'stab', steps: [6, 14], vol: 0.02 },
                  { type: 'top', vol: 0.014 },
                  { type: 'bell', seq: [[0, 3], [8, 3]], oct: 24, vol: 0.036, dur: 0.55 }] }
      ]
    }
  };
  var LEAD_PHRASES = [
    [
      76, null, null, 79, null, null, 76, null, 74, null, 72, null, 74, null, 76, null,
      72, null, null, 69, null, null, 72, null, 74, null, null, null, 76, null, 72, null
    ],
    [
      81, null, 79, null, 76, null, null, 74, 76, null, 79, null, 81, null, null, null,
      84, null, 81, null, 79, null, null, 76, 74, null, 76, null, 72, null, null, null
    ],
    [
      79, null, null, null, 76, null, 74, null, 72, null, null, 74, null, 76, null, null,
      79, null, 81, null, 79, null, null, 76, null, 74, null, null, null, 72, null, 74
    ],
    [
      72, null, 74, null, 76, null, null, 79, 76, null, 74, null, 72, null, null, null,
      69, null, 72, null, 74, null, null, 76, 74, null, 72, null, 69, null, null, null
    ],
    [
      79, null, 76, null, 72, null, null, 74, 76, null, null, 79, null, 81, null, null,
      79, null, 76, null, 74, null, 72, null, null, 74, null, 76, null, null, null, null
    ],
    [
      84, null, 81, null, 79, null, null, 81, 84, null, 86, null, 84, null, 79, null,
      76, null, 79, null, 81, null, 81, null, 79, null, null, 76, null, 74, null, 72
    ],
    [
      76, null, 79, null, 81, null, null, 79, 76, null, 74, null, 76, null, 79, null,
      81, null, 84, null, 81, null, null, 79, 76, null, null, 74, null, 72, null, null
    ],
    [
      84, null, null, 81, null, 79, null, null, 76, null, 79, null, 81, null, 84, null,
      81, null, 79, null, 76, null, 74, null, 72, null, 74, null, 76, null, null, null
    ]
  ];
  var ARP_SEQ = [0, 1, 2, 3, 2, 1];

  var Music = {
    ctx: null,
    master: null,
    musicBus: null,
    sfxBus: null,
    noise: null,
    playing: false,
    level: 1,
    combo: 0,
    overdrive: false,
    theme: 'star',
    bpm: 96,
    step: 0,
    nextTime: 0,

    mtof: function (m) { return 440 * Math.pow(2, (m - 69) / 12); },
    // ---- 视觉音频信号：记录最近发出的击打事件，按音频时钟衰减成包络（给背景/画面卡点用） ----
    _ev: [],
    _viz: { kick: 0, snare: 0, hat: 0, arp: 0, lead: 0, bell: 0, tom: 0, bass: 0, pulse: 0, beat: 0, phase: 0, step: -1, bar: 0, energy: 0, over: 0 },
    _mark: function (kind, t, amp) {
      var ev = this._ev;
      ev.push({ k: kind, t: t, a: amp == null ? 1 : amp });
      if (ev.length > 180) ev.splice(0, 80);
    },
    viz: function () {
      var o = this._viz;
      o.kick = 0; o.snare = 0; o.hat = 0; o.arp = 0; o.lead = 0; o.bell = 0; o.tom = 0; o.bass = 0;
      o.pulse = 0; o.beat = 0; o.phase = 0; o.step = -1; o.bar = 0; o.energy = 0; o.over = 0;
      if (!this.playing || !this.ctx) return o;
      try {
        var now = this.ctx.currentTime;
        var bpm = this.bpm * (this.overdrive ? 1.05 : 1);
        var spb = 60 / bpm / 4;
        var cur = this.step - (this.nextTime - now) / spb;
        o.step = Math.floor(cur);
        o.bar = Math.floor(cur / 16);
        o.phase = cur - Math.floor(cur);
        var q = (((cur % 4) + 4) % 4) / 4;
        o.beat = Math.pow(1 - q, 2.2);
        o.pulse = o.beat;
        o.over = this.overdrive ? 1 : 0;
        var ev = this._ev;
        for (var i = 0; i < ev.length; i++) {
          var e = ev[i];
          var d = now - e.t;
          if (d < 0 || d > 2.4) continue;
          var a = e.a;
          if (e.k === 'kick') o.kick += a * Math.exp(-d / 0.17);
          else if (e.k === 'snare') o.snare += a * Math.exp(-d / 0.12);
          else if (e.k === 'hat') o.hat += a * Math.exp(-d / 0.05);
          else if (e.k === 'arp') o.arp += a * Math.exp(-d / 0.085);
          else if (e.k === 'lead') o.lead += a * Math.exp(-d / 0.3);
          else if (e.k === 'bell') o.bell += a * Math.exp(-d / 0.55);
          else if (e.k === 'tom') o.tom += a * Math.exp(-d / 0.16);
          else if (e.k === 'bass') o.bass += a * Math.exp(-d / 0.13);
        }
        o.energy = Math.max(0, Math.min(1,
          Math.min(1.2, o.kick) * 0.34 + Math.min(1.2, o.snare) * 0.16 + Math.min(1, o.arp) * 0.1 +
          Math.min(1, o.hat) * 0.08 + Math.min(1, o.lead) * 0.08 + Math.min(1, o.bass) * 0.18 +
          Math.min(1, o.bell) * 0.06 + o.beat * 0.12));
        if (ev.length && ev[0].t < now - 2.6) ev.splice(0, 40);
      } catch (err) {}
      return o;
    },

    init: function () {
      if (this.ctx) return true;
      try {
        if (typeof wx === 'undefined' || !wx.createWebAudioContext) return false;
        var c = wx.createWebAudioContext();
        if (!c) return false;
        this.ctx = c;
        this.master = c.createGain();
        this.master.gain.value = 1.0;
        // 真机外放明显比电脑小：总增益推大 + 过一层限幅器防破音；限幅器建不起来就直接连输出
        var lifted = false;
        try {
          var comp = c.createDynamicsCompressor();
          comp.threshold.value = -12;
          comp.knee.value = 14;
          comp.ratio.value = 10;
          comp.attack.value = 0.003;
          comp.release.value = 0.16;
          this.master.gain.value = 1.55;
          this.master.connect(comp);
          comp.connect(c.destination);
          lifted = true;
        } catch (e0) { lifted = false; }
        if (!lifted) {
          this.master.gain.value = 1.55;
          this.master.connect(c.destination);
        }
        this.musicBus = c.createGain();
        this.musicBus.gain.value = 0.0001;
        this.musicBus.connect(this.master);
        this.sfxBus = c.createGain();
        this.sfxBus.gain.value = 0.9;
        this.sfxBus.connect(this.master);
        var len = Math.floor(c.sampleRate * 0.6);
        var buf = c.createBuffer(1, len, c.sampleRate);
        if (!buf || !buf.getChannelData) throw new Error('no buffer');
        var d = buf.getChannelData(0);
        for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noise = buf;
        return true;
      } catch (e) {
        this.ctx = null;
        return false;
      }
    },

    resume: function () {
      if (this.ctx && this.ctx.state === 'suspended') {
        try { this.ctx.resume().catch(function () {}); } catch (e) {}
      }
    },

    bpmFor: function (lv) {
      var tr = trackFor(lv);
      var st = stageIndexFor(lv);
      var cyc = Math.floor((Math.max(1, lv) - 1) / CYCLE_LEN);
      return Math.min(152, tr.bpm[Math.min(st, tr.bpm.length - 1)] + cyc * 3);
    },

    songFor: function (lv) {
      return themeIndexFor(lv) - 1;
    },

    // 视觉跟拍：返回 0~1 的"当前拍子强度"（每拍起头为 1，衰减到 0），让背景随鼓点呼吸
    pulse: function () {
      if (!this.playing || !this.ctx) return 0;
      try {
        var bpm = this.bpm * (this.overdrive ? 1.05 : 1);
        var spb = 60 / bpm / 4;
        var cur = this.step - (this.nextTime - this.ctx.currentTime) / spb;
        var q = (((cur % 4) + 4) % 4) / 4;
        return Math.pow(1 - q, 2.2);
      } catch (e) { return 0; }
    },

    setLevel: function (lv) {
      this.level = lv;
      this.bpm = this.bpmFor(lv);
    },

    // 连击热度：不改变等级，只让音乐在当前等级上实时变得更亮、更满
    setCombo: function (c) {
      this.combo = c || 0;
    },

    // 过载：直接推到最满编制并提速
    setOverdrive: function (on) {
      this.overdrive = !!on;
    },

    // 主题：切换乐器音色
    setTheme: function (k) {
      this.theme = k || 'star';
    },

    start: function (lv) {
      if (!this.init()) return;
      this.resume();
      this.playing = true;
      this.level = lv;
      this.combo = 0;
      this.overdrive = false;
      this.theme = 'star';
      this.bpm = this.bpmFor(lv);
      this.step = 0;
      this._ev.length = 0;
      this.nextTime = this.ctx.currentTime + 0.08;
      var now = this.ctx.currentTime;
      var g = this.musicBus.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(0.0001, now);
      g.exponentialRampToValueAtTime(1.0, now + 0.35);
    },

    stop: function () {
      if (!this.ctx) { this.playing = false; return; }
      this.playing = false;
      var now = this.ctx.currentTime;
      var g = this.musicBus.gain;
      try {
        g.cancelScheduledValues(now);
        g.setValueAtTime(Math.max(g.value, 0.0001), now);
        g.exponentialRampToValueAtTime(0.0001, now + 0.4);
      } catch (e) {}
    },

    tick: function () {
      if (!this.ctx || !this.playing) return;
      var c = this.ctx;
      var ahead = c.currentTime + 0.15;
      var guard = 0;
      while (this.nextTime < ahead && guard < 16) {
        try { this.scheduleStep(this.step, this.nextTime); } catch (e) {}
        var curBpm = this.bpm * (this.overdrive ? 1.05 : 1);
        this.nextTime += (60 / curBpm) / 4;
        this.step++;
        guard++;
      }
      if (this.nextTime < c.currentTime - 0.5) this.nextTime = c.currentTime + 0.05;
    },

    tone: function (bus, freq, t, dur, type, vol, opts) {
      opts = opts || {};
      var c = this.ctx;
      var o = c.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (opts.to) o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t + dur);
      var g = c.createGain();
      var atk = opts.attack != null ? opts.attack : 0.006;
      var peak = Math.max(0.0003, vol);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      var tail = g;
      if (opts.cutoff) {
        var f = c.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(opts.cutoff, t);
        if (opts.cutoffTo) f.frequency.exponentialRampToValueAtTime(opts.cutoffTo, t + dur);
        f.Q.value = opts.q || 0.8;
        g.connect(f);
        tail = f;
      }
      o.connect(g);
      tail.connect(bus);
      o.start(t);
      o.stop(t + dur + 0.03);
    },

    nz: function (bus, t, dur, vol, filtType, freq, q) {
      var c = this.ctx;
      var s = c.createBufferSource();
      s.buffer = this.noise;
      var f = c.createBiquadFilter();
      f.type = filtType || 'highpass';
      f.frequency.setValueAtTime(freq, t);
      if (this.playing && bus === this.musicBus && filtType === 'highpass') this._mark('hat', t, 0.8);
      f.Q.value = q || 1;
      var g = c.createGain();
      var peak = Math.max(0.0003, vol);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f);
      f.connect(g);
      g.connect(bus);
      try { s.start(t, Math.random() * 0.25, dur + 0.05); } catch (e) { try { s.start(t); } catch (e2) {} }
    },

    kick: function (bus, t, vol) {
      var c = this.ctx;
      var o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(158, t);
      o.frequency.exponentialRampToValueAtTime(44, t + 0.11);
      this._mark('kick', t, Math.min(1, vol * 1.5));
      var g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0003, vol), t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g);
      g.connect(bus);
      o.start(t);
      o.stop(t + 0.24);
    },

    snare: function (bus, t, vol) {
      this._mark('snare', t, Math.min(1, 0.6 + vol * 1.5));
      this.nz(bus, t, 0.14, vol, 'bandpass', 1900, 0.9);
      this.tone(bus, 190, t, 0.09, 'triangle', vol * 0.6, { to: 120 });
    },

    scheduleStep: function (step, t) {
      var bus = this.musicBus;
      var od = this.overdrive;
      var lv = Math.max(1, this.level);
      var heat = Math.min(this.combo || 0, 12);
      var tempo = this.bpm * (od ? 1.05 : 1);
      var beat = (60 / tempo) * 4;
      var bar = Math.floor(step / 16) % 4;
      var s = step % 16;

      if (lv <= 3) {
        // ===== 经典起手式（LV1-3，保持原样：一级一级把乐器加进来）=====
        var L = lv;
        if (od) { if (L < 3) L = 3; if (heat < 5) heat = 5; }
        var chords0 = chordsFor(lv);
        var ch0 = chords0[bar];

        // ---- 氛围铺底（一直在） ----
        if (s === 0) {
          var cut = 360 + L * 430 + heat * 55;
          for (var i = 0; i < ch0.notes.length; i++) {
            this.tone(bus, this.mtof(ch0.notes[i] - 12), t, beat * 1.04, 'square', 0.03 + L * 0.004, {
              attack: 0.32, cutoff: cut, q: 0.7
            });
          }
        }
        // ---- 低音（LV2 起） ----
        var bassSteps = [0, 3, 6, 8, 11, 14];
        if (L >= 2 && bassSteps.indexOf(s) >= 0) {
          var octUp = (L >= 3 && s === 11) ? 12 : 0;
          this._mark('bass', t, 0.9);
          this.tone(bus, this.mtof(ch0.root + octUp), t, 0.2, 'sawtooth', 0.2 + L * 0.022, {
            cutoff: 650 + L * 160 + heat * 45, q: 1.1
          });
          this.tone(bus, this.mtof(ch0.root), t, 0.2, 'sawtooth', 0.06 + L * 0.008, {
            cutoff: 480, q: 1
          });
        }
        // ---- 底鼓 ----
        var kickSteps = L >= 3 ? [0, 6, 8] : (L >= 2 ? [0, 8] : []);
        if (kickSteps.indexOf(s) >= 0) {
          this.kick(bus, t, 0.5 + L * 0.03);
        }
        // ---- 踩镲 ----
        if (s % 2 === 0) {
          this.nz(bus, t, 0.035, 0.028 + L * 0.007, 'highpass', 8500, 0.8);
        }
        if (L >= 3 && s % 2 === 1) {
          this.nz(bus, t, 0.028, 0.022 + L * 0.006, 'highpass', 9500, 0.8);
        }
        // 连击热度够高时提前补上 16 分踩镲（哪怕等级还低）
        if (L < 3 && heat >= 4 && s % 2 === 1) {
          this.nz(bus, t, 0.028, 0.02 + heat * 0.002, 'highpass', 9800, 0.8);
        }
        // ---- 军鼓 ----
        if ((L >= 3 || heat >= 6) && (s === 4 || s === 12)) {
          this.snare(bus, t, 0.2 + (L - 3) * 0.022 + heat * 0.003);
        }
        // ---- 琶音（LV3 或连击 2 起） ----
        var idx0 = ARP_SEQ[step % 6];
        if (L >= 3 || heat >= 2) {
          var an0 = ch0.notes[idx0] + 12;
          this._mark('arp', t, 0.9);
          this.tone(bus, this.mtof(an0), t, 0.1, 'square', 0.042 + Math.max(0, L - 3) * 0.011 + heat * 0.004, {
            cutoff: 1700 + L * 450 + heat * 80, q: 1.6
          });
        }
        // ---- 连击闪光层（连击 5 起）：高八度亮音，像一路往上爬 ----
        if (heat >= 5 && s % 2 === 0) {
          var sn0 = ch0.notes[(idx0 + 2) % 4] + 24;
          this.tone(bus, this.mtof(sn0), t, 0.12, 'sine', 0.014 + heat * 0.002);
        }
        // ---- 过载：金色和声点缀 ----
        if (od && s % 4 === 0) {
          this.tone(bus, this.mtof(ch0.notes[3] + 24), t, 0.24, 'sine', 0.03, { cutoff: 3600 });
          this.tone(bus, this.mtof(ch0.notes[3] + 12), t, 0.24, 'triangle', 0.026, { cutoff: 2600 });
        }
      } else {
        // ===== 编曲模式（LV4 起）：按场景专属曲子 + 当前处在该曲的"陈述/变奏"段来配器 =====
        var chords = chordsFor(lv);
        var ch = chords[bar];
        var cfg = stageFor(lv);
        var padOn = cfg.pad !== false;
        var padCut = (cfg.padCut || 1200) + heat * 45 + (od ? 260 : 0);
        var padVol = (cfg.padVol || 0.04) + heat * 0.0006;

        // ---- 氛围铺底（只在留白/空灵的曲子里出现，不再是每首都有） ----
        if (padOn && s === 0) {
          for (var pi = 0; pi < ch.notes.length; pi++) {
            this.tone(bus, this.mtof(ch.notes[pi] - 12), t, beat * 1.04, 'square', padVol, { attack: 0.3, cutoff: padCut, q: 0.7 });
          }
        }
        // ---- 低音 ----
        if (cfg.bass && cfg.bass.pat.indexOf(s) >= 0) {
          var b = cfg.bass;
          var bUp = (b.jumpStep === s) ? 12 : 0;
          this._mark('bass', t, 0.9);
          this.tone(bus, this.mtof(ch.root + bUp), t, b.dur || 0.2, 'sawtooth', (b.vol || 0.24) + heat * 0.002, {
            cutoff: (b.cut || 1000) + heat * 40, q: b.q || 1.1
          });
          this.tone(bus, this.mtof(ch.root), t, b.dur || 0.2, 'sawtooth', 0.06, { cutoff: 480, q: 1 });
        }
        // ---- 底鼓 ----
        if (cfg.kick && cfg.kick.indexOf(s) >= 0) {
          this.kick(bus, t, (cfg.kickVol || 0.55) + heat * 0.004);
        }
        // ---- 踩镲 / 开镲 ----
        if (cfg.hat === '16') {
          this.nz(bus, t, s % 2 === 0 ? 0.035 : 0.028, (cfg.hatVol || 0.038) * (s % 2 === 0 ? 1 : 0.8), 'highpass', s % 2 === 0 ? 8500 : 9500, 0.8);
        } else if (cfg.hat === '8' && s % 2 === 0) {
          this.nz(bus, t, 0.035, cfg.hatVol || 0.03, 'highpass', 8500, 0.8);
        }
        if (cfg.open && cfg.open.indexOf(s) >= 0) {
          this.nz(bus, t, 0.08, cfg.openVol || 0.042, 'highpass', 7800, 0.9);
        }
        // ---- 军鼓 ----
        if (cfg.snare && cfg.snare.indexOf(s) >= 0) {
          this.snare(bus, t, (cfg.snareVol || 0.22) + heat * 0.003);
        }
        // ---- 琶音 ----
        var ap = cfg.arp;
        var arpIdx = ARP_SEQ[step % 6];
        if (ap) {
          var adv = ap.div || 1;
          if (step % adv === 0) {
            arpIdx = ap.pat[Math.floor(step / adv) % ap.pat.length];
            var an = ch.notes[arpIdx] + (ap.oct != null ? ap.oct : 12);
            this._mark('arp', t, 0.9);
            this.tone(bus, this.mtof(an), t, 0.1, ap.wave || 'square', (ap.vol || 0.044) + heat * 0.003, {
              cutoff: (ap.cut || 2600) + heat * 70, q: ap.q || 1.6
            });
          }
        }
        // ---- 主旋律（柔和三角波，每首曲子固定两句轮换） ----
        if (cfg.lead) {
          var ld = cfg.lead;
          var ph = LEAD_PHRASES[ld.phrases[Math.floor(step / 32) % ld.phrases.length] % LEAD_PHRASES.length];
          var ln = ph[step % 32];
          if (ln != null) this._mark('lead', t, 0.9);
          if (ln != null) {
            this.tone(bus, this.mtof(ln), t, ld.dur || 0.3, 'triangle', (ld.vol || 0.05) + heat * 0.0015, {
              attack: 0.02, cutoff: 2300 + heat * 40, q: 0.7
            });
          }
        }
        // ---- 每首曲子的特色钩子乐器 ----
        if (cfg.hooks) {
          for (var hi = 0; hi < cfg.hooks.length; hi++) {
            var hk = cfg.hooks[hi];
            if (hk.type === 'bell') {
              for (var bi = 0; bi < hk.seq.length; bi++) {
                if (hk.seq[bi][0] === s) {
                  var bn = ch.notes[hk.seq[bi][1]] + (hk.oct || 24);
                  var bv = (hk.vol || 0.045) + heat * 0.001;
                  this._mark('bell', t, 0.9);
                  this.tone(bus, this.mtof(bn), t, hk.dur || 0.9, 'sine', bv, { attack: 0.012, cutoff: 4200, q: 0.6 });
                  this.tone(bus, this.mtof(bn + 12), t, (hk.dur || 0.9) * 0.6, 'sine', bv * 0.28, { attack: 0.01, cutoff: 5200, q: 0.6 });
                }
              }
            } else if (hk.type === 'pluck') {
              var pd = hk.div || 2;
              if (step % pd === 0) {
                var pidx = hk.pat[Math.floor(step / pd) % hk.pat.length];
                this._mark('arp', t, 0.8);
                this.tone(bus, this.mtof(ch.notes[pidx] + (hk.oct || 0)), t, hk.dur || 0.14, 'triangle', (hk.vol || 0.05) + heat * 0.0015, {
                  cutoff: 2600, q: 1.2
                });
              }
            } else if (hk.type === 'ping') {
              if (hk.steps.indexOf(s) >= 0) {
                this._mark('arp', t, 0.8);
                this.tone(bus, this.mtof(ch.notes[hk.deg != null ? hk.deg : 3] + (hk.oct || 24)), t, hk.dur || 0.18, 'triangle', hk.vol || 0.034, {
                  cutoff: 5200, q: 1
                });
              }
            } else if (hk.type === 'tom') {
              for (var ti = 0; ti < hk.steps.length; ti++) {
                if (hk.steps[ti][0] === s) this.tom(bus, t, hk.vol || 0.22, hk.steps[ti][1]);
              }
            } else if (hk.type === 'stab') {
              if (hk.steps.indexOf(s) >= 0) {
                this._mark('arp', t, 0.7);
                this.tone(bus, this.mtof(ch.notes[2] + 12), t, 0.16, 'triangle', (hk.vol || 0.018) + heat * 0.0008, { cutoff: 2200, q: 0.8 });
              }
            } else if (hk.type === 'top') {
              if (ap && step % (ap.div || 1) === 0) {
                var topN = ch.notes[arpIdx] + (ap.oct != null ? ap.oct : 12) + 12;
                this.tone(bus, this.mtof(topN), t, 0.07, 'sine', hk.vol || 0.014, { cutoff: 3200, q: 1.2 });
              }
            } else if (hk.type === 'sub') {
              if (hk.pat.indexOf(s) >= 0) {
                this._mark('bass', t, 0.8);
                this.tone(bus, this.mtof(ch.root + (hk.oct || 0)), t, hk.dur || 0.5, 'sine', hk.vol || 0.26, { attack: 0.02, cutoff: 320, q: 0.8 });
              }
            } else if (hk.type === 'padhi') {
              if (s === 0) {
                for (var pj = 0; pj < ch.notes.length; pj++) {
                  this.tone(bus, this.mtof(ch.notes[pj]), t, beat * 0.96, 'triangle', hk.vol || 0.018, { attack: 0.32, cutoff: 2400, q: 0.7 });
                }
              }
            }
          }
        }
        // ---- 连击热度：高连击时叠一层极轻的高八度亮音，不改编曲 ----
        if (heat >= 5 && s % 2 === 0) {
          this.tone(bus, this.mtof(ch.notes[(arpIdx + 2) % 4] + 24), t, 0.12, 'sine', 0.012 + heat * 0.0018);
        }
        // ---- 过载：金色和声点缀（跟随当前和弦，不换音色、不炸耳） ----
        if (od && s % 4 === 0) {
          this.tone(bus, this.mtof(ch.notes[3] + 24), t, 0.24, 'sine', 0.03, { cutoff: 3600 });
          this.tone(bus, this.mtof(ch.notes[3] + 12), t, 0.24, 'triangle', 0.026, { cutoff: 2600 });
        }
      }
    },

    // 低音鼓 / 通鼓（过门用）：音高按 delta 上下移动
    tom: function (bus, t, vol, delta) {
      var c = this.ctx;
      var o = c.createOscillator();
      o.type = 'sine';
      var base = 132 + (delta || 0) * 22;
      o.frequency.setValueAtTime(base, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(45, base * 0.55), t + 0.16);
      this._mark('tom', t, 0.9);
      var g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0003, vol), t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g);
      g.connect(bus);
      o.start(t);
      o.stop(t + 0.26);
    },

    sfx: function (kind, param) {
      if (!this.init()) return;
      this.resume();
      var t = this.ctx.currentTime + 0.01;
      var bus = this.sfxBus;
      if (kind === 'levelup') {
        var lv = clamp((param || 2) - 2, 0, 6);
        var base = 69 + lv * 2;
        var seq = [0, 4, 7, 12];
        for (var i = 0; i < seq.length; i++) {
          this.tone(bus, this.mtof(base + seq[i]), t + i * 0.065, 0.34, 'triangle', 0.24, { cutoff: 3200, q: 1 });
        }
        this.nz(bus, t, 0.32, 0.11, 'highpass', 3200, 0.8);
      } else if (kind === 'explode') {
        this.nz(bus, t, 0.5, 0.48, 'lowpass', 900, 1.2);
        this.nz(bus, t, 0.22, 0.28, 'highpass', 2600, 1);
        this.tone(bus, 190, t, 0.5, 'sawtooth', 0.28, { to: 42, cutoff: 900 });
      } else if (kind === 'start') {
        this.nz(bus, t, 0.22, 0.1, 'bandpass', 800, 1.2);
        this.tone(bus, this.mtof(69), t, 0.22, 'sine', 0.12, { to: this.mtof(81) });
      } else if (kind === 'near') {
        // 五声音阶阶梯：连击越高音越亮，像顺着音阶往上爬
        var scale = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24, 27, 29, 31];
        var ci = clamp((param || 1) - 1, 0, scale.length - 1);
        var nf = this.mtof(72 + scale[ci]);
        this.tone(bus, nf, t, 0.13, 'sine', 0.085);
        this.tone(bus, nf * 2, t, 0.09, 'triangle', 0.032);
      } else if (kind === 'overdrive') {
        // 柔和的上行五声扫弦，取代原来的高频噪声 + 锯齿尖啸
        var odNotes = [69, 72, 76, 79, 84];
        for (var k = 0; k < odNotes.length; k++) {
          this.tone(bus, this.mtof(odNotes[k]), t + k * 0.055, 0.5, 'triangle', 0.09, { attack: 0.015, cutoff: 2800 });
          this.tone(bus, this.mtof(odNotes[k] + 12), t + k * 0.055, 0.4, 'sine', 0.04);
        }
        this.nz(bus, t, 0.35, 0.045, 'bandpass', 2600, 0.9);
      }
    }
  };

  // ===================== 画面状态 =====================
  // 界面状态：页面通过 onHud 回调同步到 WXML（游戏内核不碰 DOM）
  var hud = {
    score: 0, best: 0, level: 1, state: 'ready',
    combo: 0, comboOn: false, comboHot: false, comboTick: 0,
    boostCls: 'off', boostSub: '点击爆发',
    bannerTitle: '', bannerSub: '', bannerTick: 0,
    overScore: 0, overTag: '', overLine: ''
  };
  var hudDirty = true;
  function hudChanged() { hudDirty = true; }


  var W = 0, H = 0, dpr = 1;
  var rawRatio = 1, perfAcc = 0, perfN = 0; // 掉帧自适应用：设备原始像素比 + 帧耗时统计
  var state = 'ready';
  var score = 0, best = 0, isNewBest = false, level = 1;
  var rafId = 0;
  var time = 0, elapsed = 0, last = 0;

  var player = { x: 0, y: 0, tx: 0, r: 11, alive: true };
  var obstacles = [];
  var particles = [];
  var stars = [];
  var streaks = [];
  var rings = [];
  var trail = [];
  // ---- 小球特效 / 格子落地特效 ----
  var ORB_STYLES = ['流光', '焰尾', '星芒'];
  var orbStyle = 0;
  try {
    if (typeof wx !== 'undefined' && wx.getStorageSync) {
      var _orbSv = parseInt(wx.getStorageSync('rolling_light_orb_style'), 10);
      if (_orbSv >= 0 && _orbSv <= 2) orbStyle = _orbSv;
    } else if (typeof localStorage !== 'undefined') {
      var _orbSv2 = parseInt(localStorage.getItem('rolling_light_orb_style'), 10);
      if (_orbSv2 >= 0 && _orbSv2 <= 2) orbStyle = _orbSv2;
    }
  } catch (e0) {}
  var sparks = [], splashes = [], orbRings = [];
  var orbKickPrev = 0, orbKickCd = 0, orbEmitAcc = 0, orbKickSm = 0, orbSnareSm = 0;
  function setOrbStyle(i) {
    i = i | 0;
    if (i < 0 || i > 2) return;
    orbStyle = i;
    try {
      if (typeof wx !== 'undefined' && wx.setStorageSync) wx.setStorageSync('rolling_light_orb_style', i);
      else if (typeof localStorage !== 'undefined') localStorage.setItem('rolling_light_orb_style', String(i));
    } catch (e1) {}
    if (typeof refreshOrbPicker === 'function') refreshOrbPicker();
    if (typeof hudChanged === 'function') hudChanged();
  }
  var spawnTimer = 0;
  var speed = 0;
  var shake = 0;
  var flash = 0;
  var flashReal = 0, flashDur = 0.34; // flashReal：闪白开始时的真实时间，低帧率下也按真实时间衰减，不会拖长
  var nearSoundTime = -1;
  var combo = 0;
  var comboTimer = 0;
  var maxCombo = 0;
  var bonusScore = 0;
  var popups = [];
  var energy = 0;
  var overdriveTime = 0;
  var diffTime = 0;
  var baseAcc = 0;
  var embers = [];
  var emberAcc = 0;
  var boostUiState = '';

  // ===================== 分级色调与场景主题 =====================
  // LV1-20 共十套场景：星夜 / 霓虹 / 熔岩 / 极光 / 晶棱 / 潮汐 / 花岚 / 炽日 / 星环 / 深渊
  // 1-2 星夜、2-3 霓虹 ... 18-20 深渊；20 级以上按 20 级一循环，每轮整体转一次色相
  // def 顺序：[顶部背景, 底部背景, 普通方块色, 特殊方块色, 星色]
  var THEME_CYCLE = [
    null,
    { key: 'star',    def: ['#141433', '#0d0d1f', '#8f7dff', '#ff6b6b', '#b9c4ff'] }, // 1 星夜
    { key: 'neon',    def: ['#17103a', '#090a1c', '#00d9ff', '#ff4fd8', '#9df3ff'] }, // 2 霓虹
    { key: 'neon',    def: ['#1d0f3e', '#0c0820', '#4dd2ff', '#ff3da6', '#b8f6ff'] }, // 3 霓虹（炽）
    { key: 'lava',    def: ['#2a1010', '#150606', '#ff8a3c', '#ff3b30', '#ffd0a0'] }, // 4 熔岩
    { key: 'lava',    def: ['#34110c', '#190505', '#ffb347', '#ff4d2e', '#ffe0b0'] }, // 5 熔岩（炽）
    { key: 'aurora',  def: ['#0c2438', '#07131f', '#3dffc8', '#b06bff', '#a8ffe6'] }, // 6 极光
    { key: 'aurora',  def: ['#10203a', '#060e1c', '#66ffb2', '#ff8fe0', '#c9ffe8'] }, // 7 极光（霞）
    { key: 'crystal', def: ['#0e2240', '#07101f', '#7cf2ff', '#c48bff', '#d6f6ff'] }, // 8 晶棱
    { key: 'crystal', def: ['#1a1640', '#0a0a1f', '#9fd8ff', '#ff9ee8', '#e8e4ff'] }, // 9 晶棱（紫）
    { key: 'tide',    def: ['#0a1b3a', '#050c1e', '#4aa8ff', '#ff7ac8', '#cfe6ff'] }, // 10 潮汐
    { key: 'tide',    def: ['#081f30', '#040d16', '#2fd6c8', '#ffb454', '#b8fff2'] }, // 11 潮汐（碧）
    { key: 'bloom',   def: ['#2a1230', '#150a1e', '#ff8fc8', '#ffd166', '#ffe0ef'] }, // 12 花岚
    { key: 'bloom',   def: ['#33142c', '#190b1a', '#ff9bb8', '#b48bff', '#ffe3ee'] }, // 13 花岚（紫）
    { key: 'sun',     def: ['#3a1a08', '#1c0a04', '#ffb84d', '#ff5a36', '#fff0c8'] }, // 14 炽日
    { key: 'sun',     def: ['#42200a', '#200d05', '#ffd06b', '#ff7a3c', '#fff4d6'] }, // 15 炽日（烈）
    { key: 'orbit',   def: ['#0b1636', '#060a1c', '#8ad8ff', '#ffd36b', '#dfeeff'] }, // 16 星环
    { key: 'orbit',   def: ['#121436', '#07081c', '#9ab6ff', '#ff8fd0', '#e6e9ff'] }, // 17 星环（紫）
    { key: 'abyss',   def: ['#1a0a2e', '#080414', '#9d7bff', '#3de0d0', '#d9ccff'] }, // 18 深渊
    { key: 'abyss',   def: ['#200a2a', '#0a0414', '#c07bff', '#4dd6ff', '#e4d6ff'] }, // 19 深渊（紫）
    { key: 'abyss',   def: ['#280c24', '#0c0410', '#ff8ad0', '#7c7cff', '#ffe0f4'] }  // 20 深渊（终）
  ];
  var CYCLE_LEN = 20;
  var THEME_NAMES = { star: '星夜', neon: '霓虹', lava: '熔岩', aurora: '极光', crystal: '晶棱', tide: '潮汐', bloom: '花岚', sun: '炽日', orbit: '星环', abyss: '深渊' };
  function themeIndexFor(lv) { return ((Math.max(1, lv) - 1) % CYCLE_LEN) + 1; }
  function themeFor(lv) { return THEME_CYCLE[themeIndexFor(lv)].key; }
  var themeKey = 'star';
  // 每个场景内部处在第几段（1 星夜 / 2-3 霓虹 / 4-5 熔岩 / ... / 18-20 深渊）
  var STAGE_BY_IDX = [0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 2];
  function stageIndexFor(lv) { return STAGE_BY_IDX[themeIndexFor(lv)]; }
  function trackFor(lv) { return THEME_TRACKS[themeFor(lv)] || THEME_TRACKS.star; }
  function stageFor(lv) {
    var tr = trackFor(lv);
    return tr.stages[Math.min(stageIndexFor(lv), tr.stages.length - 1)];
  }
  function chordsFor(lv) {
    var p = trackFor(lv).prog, out = [];
    for (var i = 0; i < p.length; i++) out.push(CH[p[i]]);
    return out;
  }
  function rotateHue(hex, deg) {
    var r = parseInt(hex.slice(1, 3), 16) / 255;
    var g = parseInt(hex.slice(3, 5), 16) / 255;
    var b = parseInt(hex.slice(5, 7), 16) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    var h = 0, s = 0, l = (mx + mn) / 2;
    if (mx !== mn) {
      var dd = mx - mn;
      s = l > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn);
      if (mx === r) h = (g - b) / dd + (g < b ? 6 : 0);
      else if (mx === g) h = (b - r) / dd + 2;
      else h = (r - g) / dd + 4;
      h /= 6;
    }
    h = (h + deg / 360) % 1;
    function hue2rgb(p, q, tt) {
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return p + (q - p) * 6 * tt;
      if (tt < 1 / 2) return q;
      if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
      return p;
    }
    var r2, g2, b2;
    if (s === 0) { r2 = g2 = b2 = l; }
    else {
      var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      var p = 2 * l - q;
      r2 = hue2rgb(p, q, h + 1 / 3); g2 = hue2rgb(p, q, h); b2 = hue2rgb(p, q, h - 1 / 3);
    }
    function hx(v) { var n = Math.round(clamp(v, 0, 1) * 255).toString(16); return n.length < 2 ? '0' + n : n; }
    return '#' + hx(r2) + hx(g2) + hx(b2);
  }
  function makePal(def) {
    return {
      top: hexRgb(def[0]), bot: hexRgb(def[1]),
      obsA: hexRgb(def[2]), obsB: hexRgb(def[3]), star: hexRgb(def[4])
    };
  }
  function paletteFor(lv) {
    var idx = themeIndexFor(lv);
    var cycle = Math.floor((Math.max(1, lv) - 1) / CYCLE_LEN);
    var def = THEME_CYCLE[idx].def;
    if (cycle > 0) {
      var shift = (cycle * 53) % 360;
      def = [rotateHue(def[0], shift), rotateHue(def[1], shift), rotateHue(def[2], shift), rotateHue(def[3], shift), rotateHue(def[4], shift)];
    }
    return makePal(def);
  }
  function clonePal(p) {
    return { top: p.top.slice(), bot: p.bot.slice(), obsA: p.obsA.slice(), obsB: p.obsB.slice(), star: p.star.slice() };
  }
  var pal = clonePal(paletteFor(1));
  var palTarget = paletteFor(1);
  function blendPalette(dt) {
    var k = 1 - Math.exp(-dt * 2.6);
    var keys = ['top', 'bot', 'obsA', 'obsB', 'star'];
    for (var i = 0; i < keys.length; i++) {
      var a = pal[keys[i]], b = palTarget[keys[i]];
      for (var j = 0; j < 3; j++) a[j] += (b[j] - a[j]) * k;
    }
  }

  try { best = Number(wx.getStorageSync('rolling_light_best') || 0) || 0; } catch (e) { best = 0; }
  hud.best = best;

  // ===================== 尺寸与初始化 =====================
  function applyDpr(d) {
    dpr = d;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    if (ctx.setTransform) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    else ctx.scale(dpr, dpr);
  }
  function resize(w, h, ratio) {
    W = w; H = h;
    rawRatio = ratio || 1;
    // 清晰优先：上限从 1.5 提到 2（真机 3 倍屏下 1.5 会明显发糊）
    // 如果游玩中持续掉帧，frame() 会自动把 dpr 降档
    applyDpr(Math.min(rawRatio, 2));
    perfAcc = 0; perfN = 0;
    player.y = H * 0.8;
    if (state !== 'playing') { player.x = W / 2; player.tx = W / 2; }
    buildStars();
    buildStreaks();
    draw(0.016);
  }

  function buildStars() {
    stars = [];
    for (var i = 0; i < 46; i++) {
      stars.push({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.4 + 0.4, a: Math.random() * 0.5 + 0.15, s: Math.random() * 0.4 + 0.15 });
    }
  }

  function buildStreaks() {
    streaks = [];
    for (var i = 0; i < 14; i++) {
      streaks.push({ x: Math.random() * W, y: Math.random() * H, len: 50 + Math.random() * 90, sp: 420 + Math.random() * 360, a: 0.05 + Math.random() * 0.07 });
    }
  }

  function reset() {
    score = 0; elapsed = 0; spawnTimer = 0; speed = 150; shake = 0; flash = 0;
    level = 1; nearSoundTime = -1; themeKey = 'star';
    combo = 0; comboTimer = 0; maxCombo = 0; bonusScore = 0; popups = [];
    energy = 0; overdriveTime = 0; diffTime = 0; baseAcc = 0; embers = []; emberAcc = 0;
    boostUiState = '';
    Music.setOverdrive(false);
    Music.setTheme('star');
    obstacles = []; particles = []; rings = []; trail = [];
    sparks = []; splashes = []; orbRings = []; orbKickPrev = 0; orbKickCd = 0; orbEmitAcc = 0;
    isNewBest = false;
    overPanel = false;
    uiBoostRect = null; uiBtnRect = null;
    player.x = W / 2; player.tx = W / 2; player.alive = true;
    pal = clonePal(paletteFor(1));
    palTarget = paletteFor(1);
    hud.score = 0; hud.level = 1;
    updateComboUi();
    updateBoostUi();
    hudChanged();
  }

  // 选关：从第 n 关直接开局（分数/配色/音效/速度都按"正常打到这一关"的状态给）
  function jumpToLevel(n) {
    n = Math.max(1, Math.min(20, n | 0));
    level = n;
    themeKey = themeFor(n);
    pal = clonePal(paletteFor(n));
    palTarget = paletteFor(n);
    diffTime = 30;                      // 下落速度按已打满 30 秒算，与正常到达该关一致
    baseAcc = scoreForLevel(n);
    bonusScore = 0;
    score = Math.floor(baseAcc);
    hud.score = score;
    hud.level = n;
    hudDirty = true;
  }

  // ===================== 流程控制 =====================
  // 本局是从哪一关开的（选关试玩时记下来；「再来一次」重玩同一关，而不是打回第一关）
  var runFrom = 1;
  function start(lv) {
    if (state === 'playing') return;
    var from = Math.max(1, Math.min(20, (lv | 0) || 1));
    runFrom = from;
    selectOpen = false;
    reset();
    if (from > 1) jumpToLevel(from);
    state = 'playing';
    hud.state = 'playing';
    last = 0;
    // 音频单独兜底：音频出任何异常都不能挡住重开
    try {
      Music.start(from);
      if (from > 1) { Music.setTheme(themeKey); Music.setLevel(from); }
      Music.sfx('start');
    } catch (e) {}
    hudChanged();
  }

  function gameOver() {
    state = 'over';
    player.alive = false;
    shake = 13;
    Music.stop();
    Music.sfx('explode');
    burst(player.x, player.y, 34, 240);
    isNewBest = score > best;
    if (isNewBest) {
      best = score;
      try { wx.setStorageSync('rolling_light_best', best); } catch (e) {}
    }
    hud.best = best;
    updateBoostUi();
    setTimeout(function () {
      if (state !== 'over') return;
      showOver();
    }, 560);
  }

  function showOver() {
    overPanel = true;
    uiPanelT = 0;
    hud.state = 'over';
    hud.overScore = score;
    hud.overTag = isNewBest ? '新纪录！' : '最高 ' + best;
    hud.overLine = '到达 LEVEL ' + level + (maxCombo >= 2 ? ' · 最高连击 ×' + maxCombo : '');
    hudDirty = true;
  }


  // ===================== 升级 =====================
  // 升级所需分数逐级变多：L2=100, L3=220, L4=360 ... L20=5320（每级比上一级多 20 分起点）
  // 这样每首歌（4 级）能撑足够久，不会一首歌听两句就切走
  function scoreForLevel(lv) {
    var n = Math.max(0, lv - 1);
    return 100 * n + 10 * n * (n - 1);
  }
  var LEVEL_SUBS = [
    '', '星夜启程', '霓虹初现', '霓虹加速', '熔岩涌动', '熔岩奔流',
    '极光流转', '极光盛放', '晶棱初鸣', '晶棱炽亮', '潮汐律动',
    '潮汐涌动', '花岚轻舞', '花岚漫天', '炽日升起', '烈日当空',
    '星环运转', '星河飞驰', '深渊凝视', '深渊怒涛', '终章·星渊'
  ];
  function showBanner(n) {
    var tag = '';
    if (n > 1 && themeFor(n) !== themeFor(n - 1)) tag = '新歌 · ';
    else if (n > 1) tag = '变奏 · ';
    var sub = LEVEL_SUBS[n] || '无尽轮回';
    hud.bannerTitle = 'LEVEL ' + n;
    hud.bannerSub = tag + sub + ' · ' + (THEME_NAMES[themeKey] || '星夜');
    hud.bannerTick++;
    hudDirty = true;
  }

  function showBannerText(title, sub) {
    hud.bannerTitle = title;
    hud.bannerSub = sub;
    hud.bannerTick++;
    hudDirty = true;
  }

  function burst(x, y, n, sp) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var v = Math.random() * sp + 40;
      particles.push({
        x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        life: Math.random() * 0.5 + 0.25, max: 0.75,
        r: Math.random() * 2.6 + 1,
        color: i % 2 ? '#ffd166' : css(pal.obsA)
      });
    }
  }

  function updateComboUi() {
    if (combo >= 2) {
      hud.combo = combo;
      hud.comboOn = true;
      hud.comboHot = combo >= 6;
      hud.comboTick++;
    } else {
      hud.combo = 0;
      hud.comboOn = false;
      hud.comboHot = false;
    }
    hudDirty = true;
  }

  function onNearMiss() {
    combo += 1;
    if (combo > maxCombo) maxCombo = combo;
    comboTimer = 3.6;
    var gain = 4 * Math.min(combo, 25);
    bonusScore += gain;
    energy = Math.min(100, energy + 8 + Math.min(combo, 6));
    Music.setCombo(combo);
    if (time - nearSoundTime > 0.05) {
      nearSoundTime = time;
      Music.sfx('near', combo);
    }
    updateComboUi();
    popups.push({ x: player.x, y: player.y - 26, text: '+' + gain, life: 0.65, max: 0.65, hot: combo >= 6 });
    var n = 8 + Math.min(combo, 6);
    for (var q = 0; q < n; q++) {
      var ang = Math.random() * Math.PI * 2;
      var sp = 60 + Math.random() * 110;
      particles.push({
        x: player.x + (Math.random() - 0.5) * 16, y: player.y - 8,
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 40,
        life: 0.32, max: 0.32, r: Math.random() * 2 + 1,
        color: combo >= 6 ? '#ffb347' : '#fff3c4'
      });
    }
  }

  function levelUp(n) {
    level = n;
    themeKey = themeFor(n);
    Music.setTheme(themeKey);
    hud.level = n;
    hudDirty = true;
    Music.setLevel(n);
    Music.sfx('levelup', n);
    flash = 0.55; flashReal = Date.now(); flashDur = 0.34;
    shake = Math.max(shake, 9);
    rings.push({ max: Math.max(W, H) * 0.95, life: 0.8, maxLife: 0.8 });
    burst(player.x, player.y, 16 + Math.min(n, 6) * 3, 170 + Math.min(n, 6) * 40);
    palTarget = paletteFor(n);
    // 升级瞬间把场上方块全部"点亮"：闪白 + 弹一下 + 光晕放大，随新配色再回落
    for (var oi = 0; oi < obstacles.length; oi++) obstacles[oi].lit = 1;
    showBanner(n);
  }

  // ===================== 过载模式 =====================
  function activateOverdrive() {
    if (state !== 'playing' || overdriveTime > 0 || energy < 100) return;
    energy = 0;
    overdriveTime = 5.0;
    Music.setOverdrive(true);
    Music.sfx('overdrive');
    flash = 0.55; flashReal = Date.now(); flashDur = 0.34;
    shake = Math.max(shake, 11);
    rings.push({ max: Math.max(W, H) * 0.95, life: 0.8, maxLife: 0.8 });
    burst(player.x, player.y, 30, 280);
    showBannerText('OVERDRIVE', '过载 · 子弹时间 · 双倍得分');
    updateBoostUi();
  }

  function updateBoostUi() {
    var cls = 'off', sub = '点击爆发';
    if (state === 'playing' && overdriveTime > 0) {
      cls = 'active';
      sub = overdriveTime.toFixed(1) + 's';
    } else if (state === 'playing' && energy >= 100) {
      cls = 'on';
    }
    if (hud.boostCls !== cls || hud.boostSub !== sub) {
      hud.boostCls = cls;
      hud.boostSub = sub;
      hudDirty = true;
    }
  }

  // ===================== 输入（页面把触点的 canvas 内坐标传进来） =====================
  function setTouchX(x) {
    if (state !== 'playing') return;
    player.tx = clamp(x, 24, W - 24);
  }
  function hitBoost(x, y) {
    if (!uiBoostRect) return false;
    var dx = x - uiBoostRect.x, dy = y - uiBoostRect.y;
    return dx * dx + dy * dy <= uiBoostRect.r * uiBoostRect.r;
  }
  function pointerDown(x, y) {
    tapInfo = { x: x, y: y, t: Date.now(), moved: false, ui: false };
    if (state === 'ready' && selectOpen) { tapInfo.ui = true; return; } // 选关面板打开：不控球
    if (state === 'playing') {
      // 点过载按钮时不能把球拖过去：先标记为"点在按钮上"，手指真的拖动了才恢复控球
      if (hitBoost(x, y)) { tapInfo.ui = true; return; }
      setTouchX(x);
    }
  }
  function pointerMove(x, y) {
    if (tapInfo) {
      if (Math.abs(x - tapInfo.x) + Math.abs(y - tapInfo.y) > 14) tapInfo.moved = true;
      if (state === 'playing' && tapInfo.ui && !tapInfo.moved) return;
    }
    if (state === 'playing') setTouchX(x);
  }
  function pointerUp(x, y) {
    var tp = tapInfo; tapInfo = null;
    if (!tp || tp.moved) return;
    // 以按下点做命中判断（轻点时抬起点与按下点几乎重合）
    x = tp.x; y = tp.y;
    if (state === 'ready' && selectOpen) {
      for (var si = 0; si < uiCellRects.length; si++) {
        var sc2 = uiCellRects[si];
        if (x >= sc2.x && x <= sc2.x + sc2.w && y >= sc2.y && y <= sc2.y + sc2.h) {
          Music.resume();
          start(sc2.n);
          return;
        }
      }
      var bk = uiBackRect;
      if (bk && x >= bk.x && x <= bk.x + bk.w && y >= bk.y && y <= bk.y + bk.h) selectOpen = false;
      return;
    }
    if (state === 'playing') {
      // 轻点过载按钮（能量满时）
      if (hitBoost(x, y) && energy >= 100 && overdriveTime <= 0) activateOverdrive();
      return;
    }
    // 不再按“面板出现多久”挡点击：只要按钮已经画出来（rect 存在）就认，避免刚出面板点太快没反应
    var onReady = state === 'ready';
    var onOver = overPanel;
    if (onReady || onOver) {
      // 小球特效风格选项
      for (var osi = 0; osi < uiStyleRects.length; osi++) {
        var osr = uiStyleRects[osi];
        if (x >= osr.x && x <= osr.x + osr.w && y >= osr.y && y <= osr.y + osr.h) {
          setOrbStyle(osr.i);
          return;
        }
      }
      // ready 面板上的「选关试玩」次级按钮
      if (onReady && uiSelectRect && x >= uiSelectRect.x && x <= uiSelectRect.x + uiSelectRect.w && y >= uiSelectRect.y && y <= uiSelectRect.y + uiSelectRect.h) {
        selectOpen = true;
        return;
      }
      var b = uiBtnRect;
      if (b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
        Music.resume();
        start(onOver ? runFrom : 1); // 结算面板「再来一次」重玩本局所开的关；开始面板从第 1 关
      }
    }
  }

  // 主循环（游玩 / 待机共用一套帧循环，定义在文件末尾）
  function updateFx(dt) {
    // 粒子
    for (var p = particles.length - 1; p >= 0; p--) {
      var pt = particles[p];
      pt.x += pt.vx * dt; pt.y += pt.vy * dt;
      pt.vy += 260 * dt; pt.life -= dt;
      if (pt.life <= 0) particles.splice(p, 1);
    }
    // 扩散环
    for (var r = rings.length - 1; r >= 0; r--) {
      rings[r].life -= dt;
      if (rings[r].life <= 0) rings.splice(r, 1);
    }
    // 拖尾
    for (var t = trail.length - 1; t >= 0; t--) {
      trail[t].life -= dt;
      if (trail[t].life <= 0) trail.splice(t, 1);
    }
    // 连击飘字
    for (var u = popups.length - 1; u >= 0; u--) {
      var pu = popups[u];
      pu.y -= 38 * dt;
      pu.life -= dt;
      if (pu.life <= 0) popups.splice(u, 1);
    }
    // 熔岩主题：火星从底部升起
    if (themeKey === 'lava' && state === 'playing') {
      emberAcc += dt;
      while (emberAcc > 0.07) {
        emberAcc -= 0.07;
        if (embers.length < 46) {
          embers.push({
            x: Math.random() * W, y: H + 6,
            vx: (Math.random() - 0.5) * 16, vy: -(34 + Math.random() * 70),
            r: 1 + Math.random() * 1.9, life: 1.6 + Math.random() * 1.4, max: 3
          });
        }
      }
    } else if (emberAcc > 0) {
      emberAcc = 0;
    }
    for (var e = embers.length - 1; e >= 0; e--) {
      var em = embers[e];
      em.x += em.vx * dt; em.y += em.vy * dt; em.life -= dt;
      if (em.life <= 0 || em.y < -10) embers.splice(e, 1);
    }
    // 速度线：跟当前实际速度走，后期越来越密
    for (var s = 0; s < streaks.length; s++) {
      var st = streaks[s];
      st.y += st.sp * dt * (0.55 + Math.max(speed, 150) * 0.0022);
      if (st.y > H + st.len) { st.y = -st.len; st.x = Math.random() * W; }
    }
    // ---- 小球特效：节拍包络、鼓点光环、尾迹粒子 ----
    var vzO = state === 'playing' ? Music.viz() : null;
    var kickO = vzO ? Math.min(1.25, vzO.kick || 0) : 0;
    var snareO = vzO ? Math.min(1.25, vzO.snare || 0) : 0;
    orbKickSm += (kickO - orbKickSm) * Math.min(1, dt * 18);
    orbSnareSm += (snareO - orbSnareSm) * Math.min(1, dt * 18);
    if (orbKickCd > 0) orbKickCd -= dt;
    var kickNow = state === 'playing' && kickO > 0.55 && orbKickPrev <= 0.55 && orbKickCd <= 0;
    orbKickPrev = kickO;
    if (kickNow) {
      orbKickCd = 0.1;
      var cb0 = Math.min(1, combo / 12);
      orbRings.push({ r: player.r * (1.5 + cb0 * 0.3), max: player.r * (4.2 + cb0 * 1.6 + (overdriveTime > 0 ? 1.6 : 0)), life: 0.34, maxLife: 0.34 });
      if (orbRings.length > 6) orbRings.shift();
      if (player.alive && orbStyle !== 0) {
        // 焰尾 / 星芒：鼓点上多喷一圈火花
        var nb = 5 + (overdriveTime > 0 ? 3 : 0);
        for (var kb = 0; kb < nb; kb++) {
          var ka = Math.random() * Math.PI * 2;
          var kv = 50 + Math.random() * 110;
          sparks.push({
            x: player.x + Math.cos(ka) * player.r * 0.6, y: player.y + Math.sin(ka) * player.r * 0.6,
            vx: Math.cos(ka) * kv, vy: Math.sin(ka) * kv - (orbStyle === 1 ? 50 : 0),
            life: 0.32 + Math.random() * 0.22, max: 0.54, r: 1.4 + Math.random() * 1.8,
            color: orbStyle === 1 ? (kb % 2 ? '#ffd166' : '#ff9f43') : (kb % 2 ? '#fff6d8' : '#ffd166'),
            drag: 2.2, shrink: true
          });
        }
      }
    }
    for (var orr = orbRings.length - 1; orr >= 0; orr--) {
      orbRings[orr].life -= dt;
      if (orbRings[orr].life <= 0) orbRings.splice(orr, 1);
    }
    // 尾迹粒子：按当前风格持续喷出（越玩连击越高越密）
    if (state === 'playing' && player.alive) {
      var mvx = player.vx || 0;
      orbEmitAcc += dt;
      var emitInt = orbStyle === 0 ? 0.03 : (orbStyle === 1 ? 0.013 : 0.035);
      var guard = 0;
      while (orbEmitAcc >= emitInt && guard < 6) {
        orbEmitAcc -= emitInt;
        guard++;
        if (sparks.length > 68) break;
        if (orbStyle === 0) {
          // 流光：碎金星尘向后上方飘
          sparks.push({
            x: player.x + (Math.random() - 0.5) * 12, y: player.y + (Math.random() - 0.5) * 10,
            vx: -mvx * 0.22 + (Math.random() - 0.5) * 36, vy: -14 - Math.random() * 46,
            life: 0.34 + Math.random() * 0.34, max: 0.68, r: 1 + Math.random() * 1.7,
            color: Math.random() < 0.5 ? '#fff3c4' : '#ffd166', drag: 1.4, shrink: true
          });
        } else if (orbStyle === 1) {
          // 焰尾：从球后拖出的火焰团（向上飘、越飘越淡越小）
          var fl = Math.random();
          sparks.push({
            x: player.x + (Math.random() - 0.5) * 9, y: player.y + player.r * 0.15 + (Math.random() - 0.5) * 8,
            vx: -mvx * 0.3 + (Math.random() - 0.5) * 28, vy: -46 - Math.random() * 86,
            life: 0.3 + Math.random() * 0.3, max: 0.6,
            r: 3.4 + Math.random() * 4.2,
            color: fl < 0.18 ? '#ffe9a8' : (fl < 0.5 ? '#ffc04d' : (fl < 0.8 ? '#ff8a3c' : '#ff5c42')),
            drag: 2.6, shrink: true
          });
        } else {
          // 星芒：四散游走的星尘
          var sa0 = Math.random() * Math.PI * 2;
          sparks.push({
            x: player.x + Math.cos(sa0) * player.r * 1.5, y: player.y + Math.sin(sa0) * player.r * 1.5,
            vx: -mvx * 0.12 + Math.cos(sa0) * 18, vy: Math.sin(sa0) * 18 - 20,
            life: 0.4 + Math.random() * 0.3, max: 0.7, r: 1.2 + Math.random() * 1.4,
            color: Math.random() < 0.5 ? '#ffffff' : '#ffd166', drag: 0.8, shrink: true
          });
        }
      }
    }
    for (var sk = sparks.length - 1; sk >= 0; sk--) {
      var spk = sparks[sk];
      spk.x += spk.vx * dt; spk.y += spk.vy * dt;
      if (spk.grav) spk.vy += spk.grav * dt;
      if (spk.drag) { var dr = Math.max(0, 1 - spk.drag * dt); spk.vx *= dr; spk.vy *= dr; }
      spk.life -= dt;
      if (spk.life <= 0) sparks.splice(sk, 1);
    }
    for (var sl = splashes.length - 1; sl >= 0; sl--) {
      splashes[sl].life -= dt;
      if (splashes[sl].life <= 0) splashes.splice(sl, 1);
    }
    if (shake > 0) shake = Math.max(0, shake - dt * 42);
    if (flash > 0) flash = Math.max(0, flash - dt * 2.3);
    blendPalette(dt);
  }

  function update(dt) {
    time += dt;
    elapsed += dt;

    // 过载计时
    var od = overdriveTime > 0;
    if (od) {
      overdriveTime -= dt;
      if (overdriveTime <= 0) {
        overdriveTime = 0;
        od = false;
        Music.setOverdrive(false);
        flash = Math.max(flash, 0.22); flashReal = Date.now(); flashDur = 0.16;
      }
    }
    if (!od) diffTime += dt;
    baseAcc += dt * 10 * (od ? 2 : 1);
    if (!od) energy = Math.min(100, energy + dt * (2.5 + Math.min(Math.max(level - 1, 0), 20) * 0.06));
    // 速度：随时间涨到一定程度后，改由等级继续往上推（后期不会停滞）
    speed = 150 + Math.min(diffTime * 7, 190) + Math.min(Math.max(level - 1, 0), 24) * 20;
    if (speed > 720) speed = 720;

    // 光点跟随（同时记下横向速度给尾迹特效用）
    var k = 1 - Math.exp(-dt * 14);
    var pxOld = player.x;
    player.x += (player.tx - player.x) * k;
    player.vx = dt > 0 ? (player.x - pxOld) / dt : 0;

    // 拖尾
    trail.push({ x: player.x, y: player.y, life: 0.3, max: 0.3 });
    if (trail.length > 28) trail.shift();

    // 障碍下落（过载时子弹时间，速度降到 55%）
    for (var i = obstacles.length - 1; i >= 0; i--) {
      var ob = obstacles[i];
      ob.y += speed * dt * (od ? 0.55 : 1);
      if (ob.lit > 0) ob.lit = Math.max(0, ob.lit - dt * 2.2);
      // 格子落到底边：触发撞底碎裂 + 冲击波（每块只触发一次）
      if (!ob.ended && ob.y + ob.h * 0.5 >= H - 6) {
        ob.ended = true;
        onObstacleExit(ob);
      }
      if (ob.y > H + 40) obstacles.splice(i, 1);
    }

    // 生成（过载时放慢）
    spawnTimer -= dt * (od ? 0.35 : 1);
    var interval = Math.max(0.2, 0.8 - Math.min(diffTime, 30) * 0.012 - Math.min(Math.max(level - 1, 0), 20) * 0.018);
    if (spawnTimer <= 0) {
      spawnTimer = interval * (0.82 + Math.random() * 0.36);
      var w = Math.min(110, W * 0.26) * (0.85 + Math.random() * 0.35);
      var h = 38 * (0.85 + Math.random() * 0.3);
      var marginX = w / 2 + 12;
      var x = marginX + Math.random() * (W - marginX * 2);
      obstacles.push({ x: x, y: -h, w: w, h: h, hue: Math.random() < 0.3 ? 2 : 1, passed: false, lit: 0 });
    }

    // 碰撞 + 擦过判定
    var margin = 4;
    for (var j = 0; j < obstacles.length; j++) {
      var o = obstacles[j];
      var cx = clamp(player.x, o.x - o.w / 2, o.x + o.w / 2);
      var cy = clamp(player.y, o.y - o.h / 2, o.y + o.h / 2);
      var ddx = player.x - cx, ddy = player.y - cy;
      var d2 = ddx * ddx + ddy * ddy;
      if (od) {
        // 过载：直接撞碎方块
        if (d2 < (player.r + 6) * (player.r + 6)) {
          burst(o.x, o.y, 16, 200);
          bonusScore += 10;
          popups.push({ x: o.x, y: o.y, text: '+10', life: 0.55, max: 0.55, hot: true });
          obstacles.splice(j, 1);
          j--;
          continue;
        }
      } else if (d2 < (player.r - margin) * (player.r - margin)) {
        gameOver();
        return;
      }
      if (!o.passed && o.y - o.h / 2 > player.y + player.r) {
        o.passed = true;
        if (Math.abs(o.x - player.x) < o.w / 2 + 32) {
          onNearMiss();
        }
      }
    }

    // 连击超时清零
    if (combo > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) {
        combo = 0;
        Music.setCombo(0);
        updateComboUi();
      }
    }

    // 计分（基础 + 连击奖励）+ 升级
    var total = Math.floor(baseAcc) + bonusScore;
    if (total !== score) {
      score = total;
      hud.score = score;
      hudDirty = true;
      while (level < 99 && score >= scoreForLevel(level + 1)) {
        levelUp(level + 1);
      }
    }

    updateFx(dt);
    updateBoostUi();
  }

  // ===================== 场景背景引擎（游戏与试听室共用，全程序绘制） =====================
  // v3 音频驱动：
  //   Music.viz() 按音频时钟实时输出各声部的包络（底鼓 kick / 军鼓 snare / 踩镲 hat / 琶音 arp /
  //   主旋律 lead / 铃音 bell / 低音 bass / 能量 energy / 过载 over），背景不再只是"随拍呼吸"，
  //   而是每一套场景的主体结构都跟着对应声部联动：底鼓向外扩冲击波、低频抬泛光、高频点亮星芒、
  //   军鼓打闪、每小节一道扫光、底部一排频谱条。所有运动都走指数包络 + 由音乐能量驱动的流动时间 ft，
  //   歌越满越燃，背景里的光流就流得越顺越快。
  //   颜色全部取当前调色板（pal），跨场景转色、升级点亮方块都保持连贯。
  var __bgFlowT = 0;
  // 潮汐波浪的性能缓存：6 层的采样点数组 + 渐变对象（按颜色缓存，避免每帧新建 6 个渐变）
  var wvPts = [[], [], [], [], [], []];
  var tideGrad = null, tideGradKey = ['', '', '', '', '', ''], tideGradW = 0, tideGradH = 0;
  var tideMoonG = null, tideMoonKey = '';
  var tideKickSm = 0, tideSnareSm = 0, tideLiftSm = 0;
  var tideHist = null, tideHead = 0, tideAcc = 0;
  var wvSh = [[], [], [], []];
  var tideSp = [0, 0, 0, 0], tideBeat = 0, aurSp = 0;
  var aurKickSm = 0, aurBassSm = 0;
  var bgCache = { key: '' };
  // 暗角位图缓存：把径向渐变预先画到离屏画布一次，之后每帧只 drawImage 贴图；建不起来就返回 null 走渐变兜底
  var vigBmp = null, vigBmpW = 0, vigBmpH = 0, vigBmpOk = true;
  function vigBitmap(w, h, pw, ph) {
    if (!vigBmpOk) return null;
    if (vigBmp && vigBmpW === pw && vigBmpH === ph) return vigBmp;
    try {
      var oc = null;
      if (typeof wx !== 'undefined' && wx.createOffscreenCanvas) {
        oc = wx.createOffscreenCanvas({ type: '2d', width: pw, height: ph });
      } else if (typeof document !== 'undefined' && document.createElement) {
        oc = document.createElement('canvas');
        oc.width = pw; oc.height = ph;
      }
      if (!oc || !oc.getContext) { vigBmpOk = false; return null; }
      var g = oc.getContext('2d');
      if (!g) { vigBmpOk = false; return null; }
      g.setTransform(pw / w, 0, 0, ph / h, 0, 0);
      var mn2 = Math.min(w, h), mx2 = Math.max(w, h);
      var vg2 = g.createRadialGradient(w / 2, h * 0.46, mn2 * 0.34, w / 2, h * 0.5, mx2 * 0.78);
      vg2.addColorStop(0, 'rgba(0,0,0,0)');
      vg2.addColorStop(0.68, 'rgba(0,0,0,0.1)');
      vg2.addColorStop(1, 'rgba(0,0,0,0.4)');
      g.fillStyle = vg2;
      g.fillRect(0, 0, w, h);
      vigBmp = oc; vigBmpW = pw; vigBmpH = ph;
      return oc;
    } catch (e) { vigBmpOk = false; return null; }
  }
  function drawBackdrop(c, w, h, th, pal, t, beat, dt, viz) {
    var TAU = Math.PI * 2;
    var mn = Math.min(w, h), mx = Math.max(w, h);
    var sdt = (dt > 0 && dt < 0.1) ? dt : 0.016;
    var vz = viz || null;
    var kk = vz ? Math.min(1.15, vz.kick || 0) : beat * 0.55;
    var sk = vz ? Math.min(1.15, vz.snare || 0) : 0;
    var hk = vz ? Math.min(1, vz.hat || 0) : 0;
    var ak = vz ? Math.min(1, vz.arp || 0) : beat * 0.4;
    var lk = vz ? Math.min(1, vz.lead || 0) : 0;
    var bk = vz ? Math.min(1, vz.bell || 0) : 0;
    var bs = vz ? Math.min(1, vz.bass || 0) : beat * 0.4;
    var ek = vz ? Math.min(1, Math.max(0, vz.energy || 0)) : beat * 0.3;
    var odo = (vz && vz.over) ? 1 : 0;
    var k1 = Math.min(1, kk);
    __bgFlowT += sdt * (0.62 + ek * 1.25 + k1 * 0.28 + odo * 0.55);
    var ft = __bgFlowT;

    function rnd(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
    function mkLG(x0, y0, x1, y1, stops) {
      var g = c.createLinearGradient(x0, y0, x1, y1);
      for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
      return g;
    }
    function soft(x, y, r, col, a) {
      if (a <= 0.003 || r <= 0) return;
      var g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, css(col, Math.min(1, a)));
      g.addColorStop(0.42, css(col, Math.min(1, a * 0.46)));
      g.addColorStop(1, css(col, 0));
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.fill();
    }
    function skyBase() {
      c.fillStyle = bgCache.sky;
      c.fillRect(0, 0, w, h);
    }
    function stars(count, yMax, alphaMul, seed, boost) {
      for (var i = 0; i < count; i++) {
        var sx = rnd(i * 3.13 + seed) * w;
        var sy = rnd(i * 7.71 + seed + 5) * h * yMax;
        var tw = 0.55 + 0.45 * Math.sin(t * (0.7 + rnd(i + seed) * 1.9) + rnd(i * 2.3 + seed) * 6.28);
        var a = (0.22 + rnd(i * 5.7 + seed) * 0.55) * (0.35 + 0.65 * tw + boost * 0.75) * alphaMul;
        var r = 0.45 + rnd(i * 9.1 + seed) * 1.35 + boost * (i % 5 === 0 ? 0.8 : 0.15);
        c.fillStyle = css(pal.star, Math.min(1, a));
        c.beginPath();
        c.arc(sx, sy, r, 0, TAU);
        c.fill();
        if (i % 11 === 0 || (boost > 0.22 && i % 5 === 0)) {
          var fx = r * (3.2 + boost * 3.8);
          c.strokeStyle = css(pal.star, Math.min(1, a * 0.7));
          c.lineWidth = 1;
          c.beginPath();
          c.moveTo(sx - fx, sy); c.lineTo(sx + fx, sy);
          c.moveTo(sx, sy - fx); c.lineTo(sx, sy + fx);
          c.stroke();
        }
      }
    }
    function sparkle(x, y, size, col, a) {
      if (a <= 0.01 || size <= 0) return;
      c.strokeStyle = css(col, Math.min(1, a));
      c.lineWidth = 1.1;
      c.beginPath();
      c.moveTo(x - size, y); c.lineTo(x + size, y);
      c.moveTo(x, y - size); c.lineTo(x, y + size);
      c.stroke();
      c.fillStyle = css(col, Math.min(1, a * 0.9));
      c.beginPath();
      c.arc(x, y, size * 0.3, 0, TAU);
      c.fill();
    }
    function ridge(baseY, amp, seed, fill, wob) {
      c.fillStyle = fill;
      c.beginPath();
      c.moveTo(0, h);
      for (var x = 0; x <= w + 12; x += 12) {
        var y = baseY + Math.sin(x * 0.011 + seed + (wob || 0)) * amp + Math.sin(x * 0.026 + seed * 2.1) * amp * 0.45;
        c.lineTo(x, y);
      }
      c.lineTo(w, h);
      c.closePath();
      c.fill();
    }

    // 渐变缓存：底色 / 音乐叠加层（军鼓闪、扫光、低频泛光）/ 空气光 / 暗角 只依赖调色板与画布尺寸，换色或换尺寸才重建
    var gkey = css(pal.top, 1) + '|' + css(pal.bot, 1) + '|' + css(pal.star, 1) + '|' + css(pal.obsA, 1) + '|' + css(pal.obsB, 1) + '|' + Math.round(w) + ',' + Math.round(h);
    if (bgCache.key !== gkey) {
      bgCache.key = gkey;
      var gSky = c.createLinearGradient(0, 0, 0, h);
      gSky.addColorStop(0, css(pal.top, 1));
      gSky.addColorStop(1, css(pal.bot, 1));
      bgCache.sky = gSky;
      var gSnT = c.createLinearGradient(0, 0, 0, h * 0.16);
      gSnT.addColorStop(0, css(pal.star, 1));
      gSnT.addColorStop(1, css(pal.star, 0));
      bgCache.snareT = gSnT;
      var gSnB = c.createLinearGradient(0, h, 0, h * 0.84);
      gSnB.addColorStop(0, css(pal.obsB, 1));
      gSnB.addColorStop(1, css(pal.obsB, 0));
      bgCache.snareB = gSnB;
      var gSw = c.createLinearGradient(0, 0, w * 0.24, 0);
      gSw.addColorStop(0, css(pal.star, 0));
      gSw.addColorStop(0.5, css(pal.star, 1));
      gSw.addColorStop(1, css(pal.star, 0));
      bgCache.sweep = gSw;
      var gBs = c.createLinearGradient(0, h, 0, h * 0.72);
      gBs.addColorStop(0, css(pal.obsA, 1));
      gBs.addColorStop(1, css(pal.obsA, 0));
      bgCache.bass = gBs;
      var gVg = c.createRadialGradient(w / 2, h * 0.46, mn * 0.34, w / 2, h * 0.5, mx * 0.78);
      gVg.addColorStop(0, 'rgba(0,0,0,0)');
      gVg.addColorStop(0.68, 'rgba(0,0,0,0.1)');
      gVg.addColorStop(1, 'rgba(0,0,0,0.4)');
      bgCache.vign = gVg;
    }

    // ---- 全局音乐层：每个场景都叠这一层，负责"爽快"的卡点反馈 ----
    function musicOverlay() {
      // 1) 底部频谱条：中间低频、两边高频，随音乐能量起伏
      if (vz && (ek > 0.02 || k1 > 0.02 || ak > 0.02 || hk > 0.02 || sk > 0.02)) {
        var n = 24;
        var lows = Math.min(1, k1 * 0.75 + bs * 0.55);
        var mids = Math.min(1, ak * 0.6 + sk * 0.45 + lk * 0.3);
        var highs = Math.min(1, hk * 0.85 + bk * 0.35);
        var cw = w / n;
        c.save();
        c.globalCompositeOperation = 'lighter';
        for (var i = 0; i < n; i++) {
          var p = Math.abs((i + 0.5) / n * 2 - 1);
          var wob = 0.55 + 0.45 * Math.sin(ft * 5.2 + i * 1.31 + i * i * 0.37);
          var band = (1 - p) * (lows * 0.92 + mids * 0.35) + p * (highs * 0.78 + mids * 0.42);
          var hgt = (2 + band * wob * 32 + ek * 9 * wob) * (0.7 + 0.5 * rnd(i * 3.7));
          if (hgt > h * 0.22) hgt = h * 0.22;
          var bw = Math.max(2, cw - 2.4);
          var bx = i * cw + (cw - bw) / 2;
          c.fillStyle = css(pal.obsA, 0.12 + band * 0.16);
          c.fillRect(bx, h - hgt, bw, hgt);
          c.fillStyle = css(pal.star, 0.2 + band * 0.4);
          c.fillRect(bx, h - hgt, bw, 2.2);
        }
        c.restore();
      }
      // 2) 底鼓冲击波：一圈从画面中心向外扩的细环
      if (k1 > 0.03) {
        c.save();
        c.globalCompositeOperation = 'lighter';
        var rr = mn * (0.16 + (1 - k1) * 0.72);
        c.strokeStyle = css(pal.star, k1 * k1 * 0.15);
        c.lineWidth = 1.5 + k1 * 3.5;
        c.beginPath();
        c.ellipse(w / 2, h * 0.52, rr * 0.86, rr, 0, 0, TAU);
        c.stroke();
        var rr2 = mn * (0.1 + (1 - k1) * 0.42);
        c.strokeStyle = css(pal.obsB, k1 * k1 * 0.085);
        c.lineWidth = 1.2 + k1 * 2;
        c.beginPath();
        c.ellipse(w / 2, h * 0.52, rr2 * 0.86, rr2, 0, 0, TAU);
        c.stroke();
        c.restore();
      }
      // 3) 军鼓：上下边缘的短促打闪
      if (sk > 0.04) {
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = sk * 0.13;
        c.fillStyle = bgCache.snareT;
        c.fillRect(0, 0, w, h * 0.16);
        c.globalAlpha = sk * 0.12;
        c.fillStyle = bgCache.snareB;
        c.fillRect(0, h * 0.84, w, h * 0.16);
        c.restore();
      }
      // 4) 小节扫光：每小节一道斜向柔光从左扫到右
      if (vz && vz.step >= 0) {
        var bp = (((vz.step % 16) + (vz.phase || 0)) / 16);
        var sx = -w * 0.4 + bp * w * 1.8;
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.translate(sx, h * 0.5);
        c.rotate(0.32);
        c.globalAlpha = 0.045 + ek * 0.05;
        c.fillStyle = bgCache.sweep;
        c.fillRect(-w * 0.12, -h, w * 0.24, h * 2);
        c.restore();
      }
      // 5) 低音：底部低频泛光
      if (bs > 0.03) {
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = Math.min(0.4, bs * 0.14 + ek * 0.04);
        c.fillStyle = bgCache.bass;
        c.fillRect(0, h * 0.72, w, h * 0.28);
        c.restore();
      }
    }

    skyBase();

    if (th === 'neon') {
      // ---- 霓虹：合成波地平线 + 发光透视网格 + 两侧霓虹光柱（去掉了中间挡视线的大圆日轮，中间留空） ----
      var hz = h * 0.64;
      var cx = w / 2;
      stars(22, 0.5, 0.65, 11, hk * 0.6);
      // 地平线后的霓虹光条：一根根细横线，随琶音/推进逐条亮起
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (var nl2 = 0; nl2 < 7; nl2++) {
        var nly = hz - 14 - nl2 * 13 - Math.sin(t * 0.8 + nl2) * 2;
        var nlw = w * (0.34 + nl2 * 0.09 + 0.04 * Math.sin(ft * 0.5 + nl2 * 1.3));
        var nla = 0.06 + 0.12 * Math.abs(Math.sin(ft * 1.4 + nl2 * 1.1)) + ak * 0.15 + k1 * 0.06;
        c.fillStyle = mkLG(cx - nlw / 2, 0, cx + nlw / 2, 0, [
          [0, css(pal.obsB, 0)],
          [0.5, css(nl2 % 2 ? pal.obsA : pal.obsB, Math.min(0.55, nla))],
          [1, css(pal.obsB, 0)]
        ]);
        c.fillRect(cx - nlw / 2, nly, nlw, 2.2 + (nl2 % 2) * 1.2);
      }
      c.restore();
      // 地平线雾气
      c.fillStyle = mkLG(0, hz - 64, 0, hz + 46, [
        [0, css(pal.obsA, 0)],
        [0.5, css(pal.obsA, 0.14 + bs * 0.1 + k1 * 0.08)],
        [1, css(pal.obsA, 0)]
      ]);
      c.fillRect(0, hz - 64, w, 110);
      // 两侧霓虹光柱：只在左右边缘，底鼓时变粗变亮
      c.save();
      c.globalCompositeOperation = 'lighter';
      var pil = [0.045, 0.115, 0.885, 0.955];
      for (var pp = 0; pp < 4; pp++) {
        var px = pil[pp] * w, pw = (pp % 2 ? 8 : 4.5) + k1 * 4;
        var pa = (0.12 + k1 * 0.2 + ak * 0.08) * (0.75 + 0.25 * Math.sin(ft * 2.1 + pp * 1.7));
        c.fillStyle = mkLG(px - pw * 2.4, 0, px + pw * 2.4, 0, [
          [0, css(pal.obsB, 0)],
          [0.5, css(pal.obsB, Math.min(0.5, pa * 0.35))],
          [1, css(pal.obsB, 0)]
        ]);
        c.fillRect(px - pw * 2.4, hz - h * 0.5, pw * 4.8, h * 0.5);
        c.fillStyle = css(pp % 2 ? pal.star : pal.obsA, Math.min(0.85, pa * 1.5));
        c.fillRect(px - pw / 2, hz - h * 0.48, pw, h * 0.48);
      }
      c.restore();
      // 地平亮线
      c.fillStyle = mkLG(0, 0, w, 0, [
        [0, css(pal.obsA, 0)],
        [0.5, css(pal.star, 0.62 + bs * 0.2 + k1 * 0.14)],
        [1, css(pal.obsA, 0)]
      ]);
      c.fillRect(0, hz - 1, w, 2.2);
      // 透视网格：向下滚动的速度由音乐能量驱动
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.lineCap = 'round';
      for (var pass = 0; pass < 2; pass++) {
        c.lineWidth = pass === 0 ? 5 : 1.2;
        c.strokeStyle = css(pal.obsA, pass === 0 ? 0.055 + k1 * 0.05 : 0.22 + bs * 0.12 + k1 * 0.14);
        c.beginPath();
        for (var ng = -8; ng <= 8; ng++) {
          c.moveTo(cx + ng * w * 0.035, hz);
          c.lineTo(cx + ng * w * 0.36, h + 20);
        }
        c.stroke();
        var ph = (ft * 0.5) % 1;
        c.beginPath();
        for (var nh = 0; nh < 11; nh++) {
          var q = (nh + ph) / 11;
          var gy = hz + q * q * (h - hz + 46);
          c.moveTo(0, gy);
          c.lineTo(w, gy);
        }
        c.stroke();
      }
      // 沿网格冲向观众的跑动光点：底鼓时更亮更大
      for (var gr = 0; gr < 9; gr++) {
        var gout = (ft * 0.62 + rnd(gr * 3.7)) % 1;
        var gcol = gr % 2 ? pal.obsB : pal.star;
        var gx2 = cx + (rnd(gr * 5.1) * 2 - 1) * w * 0.34 * gout;
        var gy2 = hz + gout * gout * (h - hz + 30);
        c.fillStyle = css(gcol, Math.min(0.9, (0.22 + k1 * 0.5) * gout));
        c.beginPath();
        c.arc(gx2, gy2, 1.2 + gout * 3 + k1 * 1.2, 0, TAU);
        c.fill();
      }
      c.restore();
      // 边缘霓虹雨丝：只落在左右两侧，中间不挡
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (var nr = 0; nr < 10; nr++) {
        var side = nr % 2 ? 1 : 0;
        var nrx = side ? w - (0.02 + rnd(nr * 2.9) * 0.14) * w : (0.02 + rnd(nr * 2.9) * 0.14) * w;
        var nsp = 0.35 + rnd(nr * 4.1) * 0.4;
        var nyy = ((ft * nsp + rnd(nr * 6.7)) % 1);
        var nlen = h * (0.06 + rnd(nr * 3.3) * 0.08);
        var na = 0.14 + ak * 0.24 + hk * 0.12;
        c.fillStyle = css(side ? pal.obsB : pal.obsA, na * 0.55);
        c.fillRect(nrx, nyy * h, 1.8, nlen);
        c.fillStyle = css(pal.star, Math.min(0.8, na * 1.5));
        c.fillRect(nrx, nyy * h, 2.4, 7);
      }
      c.restore();

    } else if (th === 'lava') {
      // ---- 熔岩：地底岩浆光 + 火山剪影 + 熔岩河与裂缝 + 上升火星（底鼓时火星猛蹿） ----
      c.save();
      c.globalCompositeOperation = 'lighter';
      soft(w / 2, h * 1.02, w * 0.95, pal.obsB, 0.22 + k1 * 0.14 + bs * 0.06);
      soft(w * 0.2, h * 0.94, w * 0.55, pal.obsA, 0.1 + k1 * 0.08);
      soft(w * 0.82, h * 0.9, w * 0.5, pal.obsB, 0.09 + ak * 0.05);
      for (var lb = 0; lb < 4; lb++) {
        var lx = w * (0.15 + 0.7 * rnd(lb * 3.3)) + Math.sin(t * 0.35 + lb * 2.1) * 22;
        var ly = h * (0.72 + 0.14 * rnd(lb * 5.1));
        soft(lx, ly, w * (0.34 + bs * 0.05), lb % 2 ? pal.obsA : pal.obsB, 0.05 + 0.03 * Math.sin(t * 1.1 + lb) + bs * 0.04);
      }
      c.restore();
      // 远处烟尘
      c.save();
      for (var sm = 0; sm < 3; sm++) {
        soft(w * (0.2 + 0.3 * sm) + Math.sin(t * 0.12 + sm) * 26, h * 0.34, w * 0.42, [18, 6, 6], 0.24);
      }
      c.restore();
      // 岩浆河
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = mkLG(0, h * 0.74, 0, h * 0.96, [
        [0, css(pal.obsB, 0)],
        [0.42, css(pal.obsB, 0.16 + k1 * 0.16 + bs * 0.06)],
        [0.74, css(pal.obsA, 0.12 + k1 * 0.1)],
        [1, css(pal.bot, 0)]
      ]);
      c.fillRect(0, h * 0.74, w, h * 0.22);
      for (var lr = 0; lr < 3; lr++) {
        var lry = h * (0.84 + lr * 0.028);
        c.beginPath();
        for (var lrx = -10; lrx <= w + 10; lrx += 14) {
          var lky = lry + Math.sin(lrx * 0.04 + ft * (0.75 + lr * 0.32) + lr * 2.1) * (5 + k1 * 2.5);
          if (lrx === -10) c.moveTo(lrx, lky); else c.lineTo(lrx, lky);
        }
        c.lineWidth = 2;
        c.strokeStyle = css(lr % 2 ? pal.star : pal.obsA, 0.16 + k1 * 0.24 + bs * 0.1);
        c.stroke();
      }
      // 岩浆气泡：踩镲/琶音的点上冒泡
      for (var bb = 0; bb < 9; bb++) {
        var bprog = (ft * (0.5 + rnd(bb * 3.1) * 0.5) + rnd(bb * 7.3)) % 1;
        var bbx = w * (0.08 + 0.84 * rnd(bb * 5.7));
        var bby = h * (0.9 + 0.04 * rnd(bb * 2.3)) - Math.sin(bprog * Math.PI) * 10;
        var bba = Math.sin(bprog * Math.PI) * (0.28 + hk * 0.4 + ak * 0.2);
        c.strokeStyle = css(bb % 2 ? pal.star : pal.obsA, Math.min(0.8, bba));
        c.lineWidth = 1.4;
        c.beginPath();
        c.arc(bbx, bby, 1.5 + bprog * 3.2, 0, TAU);
        c.stroke();
      }
      c.restore();
      // 远处火山剪影
      c.fillStyle = 'rgba(20,7,6,0.72)';
      c.beginPath();
      c.moveTo(-10, h); c.lineTo(-10, h * 0.72); c.lineTo(w * 0.12, h * 0.6); c.lineTo(w * 0.2, h * 0.5); c.lineTo(w * 0.28, h * 0.61); c.lineTo(w * 0.4, h * 0.78); c.lineTo(w * 0.46, h); c.closePath(); c.fill();
      c.beginPath();
      c.moveTo(w + 10, h); c.lineTo(w + 10, h * 0.68); c.lineTo(w * 0.86, h * 0.56); c.lineTo(w * 0.78, h * 0.63); c.lineTo(w * 0.66, h * 0.8); c.lineTo(w * 0.6, h); c.closePath(); c.fill();
      // 岩脊
      ridge(h * 0.855, 12, 1.3, 'rgba(22,8,8,0.72)', ft * 0.05);
      ridge(h * 0.905, 9, 4.1, 'rgba(12,4,4,0.9)', -ft * 0.07);
      // 熔岩裂缝：低音越重越亮
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.lineJoin = 'round';
      for (var lc = 0; lc < 3; lc++) {
        var ly0 = h * (0.9 + lc * 0.028);
        c.beginPath();
        for (var kx = -10; kx <= w + 10; kx += 16) {
          var ky = ly0 + Math.sin(kx * 0.05 + lc * 2.3) * (5 + lc * 2) + Math.sin(kx * 0.17 + lc) * 2.5;
          if (kx === -10) c.moveTo(kx, ky); else c.lineTo(kx, ky);
        }
        c.lineCap = 'round';
        c.lineWidth = 7 + bs * 4;
        c.strokeStyle = css(lc % 2 ? pal.obsA : pal.obsB, 0.08 + bs * 0.1 + k1 * 0.04);
        c.stroke();
        c.lineWidth = 1.6 + k1 * 0.8;
        c.strokeStyle = css(lc % 2 ? pal.star : pal.obsA, Math.min(1, 0.42 + k1 * 0.34 + bs * 0.2));
        c.stroke();
      }
      c.restore();
      // 火星与拖尾：底鼓时炸得更快、更大、更亮
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (var em = 0; em < 46; em++) {
        var sp = 0.045 + rnd(em * 2.9) * 0.075;
        var prog = (ft * sp + rnd(em * 7.3)) % 1;
        var ex = rnd(em * 4.7) * w + Math.sin(t * (0.8 + rnd(em) * 1.3) + em * 1.7) * (8 + rnd(em * 3.1) * 16);
        var ey = h + 10 - prog * (h + 20);
        var ea = Math.sin(prog * Math.PI) * (0.5 + 0.3 * Math.sin(t * 2.2 + em) + k1 * 0.5);
        var er = (1 + rnd(em * 8.3) * 2.2) * (1 + k1 * 0.55);
        var eCol = em % 3 === 0 ? pal.star : pal.obsA;
        c.strokeStyle = css(eCol, Math.max(0, ea * 0.32));
        c.lineWidth = er * 0.9;
        c.beginPath();
        c.moveTo(ex, ey);
        c.lineTo(ex - Math.sin(t * 0.8 + em) * 3, ey + (8 + rnd(em * 5.5) * 9) * (1 + k1 * 0.8));
        c.stroke();
        c.fillStyle = css(eCol, Math.max(0, Math.min(1, ea * 0.22)));
        c.beginPath(); c.arc(ex, ey, er * 3.1, 0, TAU); c.fill();
        c.fillStyle = css(eCol, Math.max(0, Math.min(1, ea * 0.9)));
        c.beginPath(); c.arc(ex, ey, er, 0, TAU); c.fill();
      }
      c.restore();

    } else if (th === 'aurora') {
      // ---- 极光 v6：一整条会呼吸的极光丝带（柔光团铺出光晕 + 一条忽粗忽细的丝带立住轮廓，无硬边拼缝）----
      // 律动：整条带子跟着底鼓"快起缓落"地抬升变亮（aurSp 弹性包络），亮团跟着主旋律/琶音沿带子来回游走
      // 自然：带子中线由三条不同频率/方向的慢波叠成，柔光团各自轻微摆动呼吸，重叠处自然融成一片极光
      stars(38, 0.6, 0.85, 31, hk * 0.7);
      var aRate = k1 > aurSp ? 15 : 4.4;
      aurSp += (k1 - aurSp) * Math.min(1, sdt * aRate);
      var aB = aurSp;
      var aLift = aB * h * 0.026; // 鼓点上整条光带轻轻上提，随后缓沉
      var coreY = function (x) {
        return h * 0.30 - aLift + Math.sin(x * 0.0082 + ft * 0.22) * h * 0.045
          + Math.sin(x * 0.0175 - ft * 0.3 + 1.3) * h * 0.03 * (0.7 + 0.3 * Math.sin(ft * 0.13))
          + Math.sin(x * 0.034 + ft * 0.46) * h * 0.01;
      };
      // 天空底色随呼吸变亮（极光把整片夜空烘亮）
      soft(w * 0.42, h * 0.25, w * 0.82, pal.obsA, 0.09 + aB * 0.1 + bs * 0.04);
      soft(w * 0.7, h * 0.17, w * 0.55, pal.obsB, 0.06 + aB * 0.06);
      c.save();
      c.globalCompositeOperation = 'lighter';
      // 1) 青绿主带：8 个柔光团沿中线铺开，底鼓时更亮更大
      var nMain = 8;
      for (var i = 0; i < nMain; i++) {
        var mx = ((i + 0.3 + 0.4 * rnd(i * 3.7)) / nMain) * w + Math.sin(ft * 0.3 + i * 1.9) * 14;
        var my = coreY(mx) + Math.sin(ft * 0.41 + i * 2.3) * h * 0.008;
        var mr2 = mn * (0.17 + 0.05 * rnd(i * 5.1)) * (1 + aB * 0.16 + 0.06 * Math.sin(ft * 0.5 + i * 1.7));
        soft(mx, my, mr2, i % 3 === 2 ? pal.star : pal.obsA, 0.16 + aB * 0.14 + bs * 0.05 + 0.03 * Math.sin(ft * 0.7 + i * 1.3));
      }
      // 2) 上方紫晕：6 个更散的柔光团，位置更高，和主带融在一起
      for (var j = 0; j < 6; j++) {
        var px2 = ((j + 0.2 + 0.6 * rnd(j * 4.3 + 9)) / 6) * w + Math.sin(ft * 0.24 + j * 2.1) * 22;
        var py2 = coreY(px2) - h * (0.075 + 0.04 * rnd(j * 2.9)) + Math.sin(ft * 0.33 + j * 1.4) * h * 0.012;
        var pr2 = mn * (0.15 + 0.06 * rnd(j * 6.7)) * (1 + aB * 0.12);
        soft(px2, py2, pr2, pal.obsB, 0.1 + aB * 0.09 + ak * 0.05 + 0.025 * Math.sin(ft * 0.6 + j * 1.9));
      }
      // 3) 淡白亮芯：5 个小而亮的柔光团贴着中线
      for (var kk2 = 0; kk2 < 5; kk2++) {
        var kx = ((kk2 + 0.5) / 5) * w + Math.sin(ft * 0.37 + kk2 * 2.6) * 18;
        var ky2 = coreY(kx) + Math.sin(ft * 0.5 + kk2 * 1.5) * h * 0.006;
        soft(kx, ky2, mn * (0.085 + 0.03 * rnd(kk2 * 3.3)) * (1 + aB * 0.2), pal.star, 0.15 + aB * 0.12 + lk * 0.08 + ak * 0.06);
      }
      // 4) 主丝带：一条顺着中线的柔光带（内窄外宽四层叠出柔边），褶子沿线起伏（两条波相乘做出忽粗忽细的收腰），
      //    底鼓时整条带子变厚变亮 —— 极光有了清晰的"带子"轮廓，又和上面的柔光融成一体
      var ribTh = h * (0.028 + 0.012 * Math.sin(ft * 0.19)) * (1 + aB * 0.35);
      var xsR = [];
      var foldAt = function (x) {
        var f = 0.55 + 0.45 * Math.sin(x * 0.0092 - ft * 0.26 + 0.7) * Math.sin(x * 0.0047 + ft * 0.12 + 1.4);
        return f < 0.1 ? 0.1 : f;
      };
      var fillBand = function (mul, alpha, col) {
        var i2, x, yy, tt;
        xsR.length = 0;
        for (x = -16; x < w + 16; x += 16) xsR.push(x);
        xsR.push(w + 16);
        c.beginPath();
        for (i2 = 0; i2 < xsR.length; i2++) {
          x = xsR[i2]; tt = ribTh * foldAt(x) * mul; yy = coreY(x);
          if (i2 === 0) c.moveTo(x, yy - tt); else c.lineTo(x, yy - tt);
        }
        for (i2 = xsR.length - 1; i2 >= 0; i2--) {
          x = xsR[i2]; tt = ribTh * foldAt(x) * mul;
          c.lineTo(x, coreY(x) + tt);
        }
        c.closePath();
        c.fillStyle = css(col, Math.min(0.9, alpha));
        c.fill();
      };
      fillBand(4.2, 0.035 + aB * 0.03, pal.obsA);
      fillBand(2.9, 0.05 + aB * 0.04, pal.obsA);
      fillBand(1.8, 0.07 + aB * 0.05, pal.star);
      fillBand(0.8, 0.1 + aB * 0.09 + lk * 0.04, pal.star);
      // 5) 游走亮团：跟着主旋律/琶音在带子上来回扫（往复摆动 + 强弱呼吸，不硬跳）
      var hx1 = w * (0.5 + 0.4 * Math.sin(ft * 0.19 + 0.6));
      var hx2 = w * (0.5 - 0.34 * Math.sin(ft * 0.15 + 2.2));
      soft(hx1, coreY(hx1) - h * 0.01, mn * 0.22, pal.star, (0.14 + lk * 0.16 + aB * 0.1) * (0.6 + 0.4 * Math.sin(ft * 0.11 + 1.2)));
      soft(hx2, coreY(hx2) - h * 0.03, mn * 0.17, pal.obsA, (0.12 + ak * 0.14 + aB * 0.08) * (0.6 + 0.4 * Math.sin(ft * 0.13 + 3.1)));
      // 6) 极淡竖光丝：从带子向下拖出的宽柔光柱（梯形 + 低透明，补足极光的竖向纹理）
      for (var rj = 0; rj < 9; rj++) {
        var rx0 = ((rj + 0.2 + 0.6 * rnd(rj * 2.7)) / 9) * w + Math.sin(ft * 0.21 + rj * 1.7) * 12;
        var ry0 = coreY(rx0);
        var resp = 0.5 + 0.5 * Math.sin(ft * (0.45 + 0.4 * rnd(rj * 3.3)) + rj * 2.1);
        var rlen = h * (0.05 + 0.09 * rnd(rj * 5.1)) * (0.7 + 0.4 * resp + aB * 0.22);
        var rw = (7 + 12 * rnd(rj * 4.7)) * (1 + aB * 0.22);
        var rsk = Math.sin(ft * 0.3 + rj * 1.9) * 8;
        c.fillStyle = css(rj % 4 === 0 ? pal.obsB : pal.obsA, 0.014 + 0.022 * rnd(rj * 6.1) + resp * 0.014 + aB * 0.014);
        c.beginPath();
        c.moveTo(rx0 - rw * 0.5, ry0);
        c.lineTo(rx0 + rw * 0.5, ry0);
        c.lineTo(rx0 + rw * 0.16 + rsk, ry0 + rlen);
        c.lineTo(rx0 - rw * 0.16 + rsk, ry0 + rlen);
        c.closePath();
        c.fill();
      }
      c.restore();
      // 雪尘（琶音点亮，底鼓时更亮）
      for (var sd = 0; sd < 26; sd++) {
        var sdx = rnd(sd * 4.1) * w + Math.sin(t * 0.35 + sd) * 18;
        var sdy = (((ft * (6 + rnd(sd * 2.2) * 11) + rnd(sd * 9.3) * h) % (h + 20)) + (h + 20)) % (h + 20) - 10;
        c.fillStyle = css(pal.star, Math.min(1, 0.14 + 0.1 * Math.sin(t * 1.2 + sd) + ak * 0.35 + aB * 0.25));
        c.beginPath();
        c.arc(sdx, sdy, 1.2 + rnd(sd * 3.7) * 2 + ak * 0.8, 0, TAU);
        c.fill();
      }
      // 地面反光：跟着同一个呼吸包络亮暗，把天和地连起来
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = mkLG(0, h * 0.82, 0, h, [
        [0, css(pal.obsA, 0)],
        [0.7, css(pal.obsA, 0.08 + aB * 0.14 + bs * 0.05)],
        [1, css(pal.obsA, 0)]
      ]);
      c.fillRect(0, h * 0.82, w, h * 0.18);
      c.restore();
      ridge(h * 0.9, 13, 2.2, 'rgba(4,14,22,0.72)', ft * 0.06);
      ridge(h * 0.945, 8, 5.4, 'rgba(2,8,14,0.9)', -ft * 0.08);

    } else if (th === 'crystal') {
      // ---- 晶棱：悬浮晶体碎片 + 中央旋转晶环 + 棱光束与星芒（琶音/高频点亮） ----
      var ccx = w / 2, ccy = h * 0.44;
      c.save();
      c.globalCompositeOperation = 'lighter';
      soft(ccx, ccy, mn * (0.72 + k1 * 0.08), pal.obsA, 0.11 + k1 * 0.1);
      soft(ccx, ccy, mn * 0.34, pal.star, 0.09 + kk * 0.08 + ak * 0.04);
      // 斜向棱光束
      for (var cb = 0; cb < 3; cb++) {
        var bx = ((ft * (22 + cb * 9) + cb * w * 0.42) % (w * 1.7)) - w * 0.35;
        c.save();
        c.translate(bx, h * 0.1);
        c.rotate(0.42);
        c.fillStyle = mkLG(0, 0, mn * 0.18, 0, [
          [0, css(pal.star, 0)],
          [0.5, css(pal.star, 0.05 + ak * 0.08 + k1 * 0.05)],
          [1, css(pal.star, 0)]
        ]);
        c.fillRect(0, -h * 0.4, mn * 0.18, h * 1.6);
        c.restore();
      }
      c.restore();
      // 悬浮晶体碎片：军鼓一推就胀一下
      c.globalCompositeOperation = 'source-over';
      for (var sh = 0; sh < 9; sh++) {
        var shx = w * (0.08 + 0.84 * rnd(sh * 3.7)) + Math.sin(t * 0.3 + sh * 1.9) * 9;
        var shy = h * (0.1 + 0.72 * rnd(sh * 5.3)) + Math.cos(t * 0.24 + sh) * 12;
        var shl = mn * (0.09 + 0.19 * rnd(sh * 7.1)) * (1 + sk * 0.16);
        var shw = shl * (0.22 + 0.14 * rnd(sh * 2.3));
        var sha = ft * (0.07 + 0.05 * rnd(sh)) * (sh % 2 ? -1 : 1) + rnd(sh * 4.4) * 6.28;
        c.save();
        c.translate(shx, shy);
        c.rotate(sha);
        c.fillStyle = mkLG(-shw, -shl, shw, shl, [
          [0, css(pal.star, 0.2 + ak * 0.14)],
          [0.5, css(sh % 2 ? pal.obsB : pal.obsA, 0.1 + hk * 0.08)],
          [1, css(pal.obsA, 0.03)]
        ]);
        c.strokeStyle = css(sh % 2 ? pal.obsB : pal.obsA, Math.min(1, 0.24 + ak * 0.2 + k1 * 0.14));
        c.lineWidth = 1.1;
        c.beginPath();
        c.moveTo(0, -shl / 2);
        c.lineTo(shw / 2, 0);
        c.lineTo(0, shl / 2);
        c.lineTo(-shw / 2, 0);
        c.closePath();
        c.fill();
        c.stroke();
        c.strokeStyle = css(pal.star, 0.14 + hk * 0.2);
        c.beginPath();
        c.moveTo(0, -shl / 2);
        c.lineTo(0, shl / 2);
        c.stroke();
        c.restore();
      }
      // 中央晶环（底鼓扩圈）
      c.save();
      c.translate(ccx, ccy);
      c.globalCompositeOperation = 'lighter';
      for (var cr = 0; cr < 4; cr++) {
        var cph = (ft * 0.16 + cr * 0.25) % 1;
        var csz = mx * 0.72 * (0.16 + cph * 0.95);
        var rot = Math.PI / 4 + ft * (0.06 + cr * 0.025) * (cr % 2 ? -1 : 1);
        c.save();
        c.rotate(rot);
        for (var cp = 0; cp < 2; cp++) {
          c.strokeStyle = css(cr % 2 ? pal.obsB : pal.obsA, Math.min(0.9, (1 - cph) * (cp ? 0.32 : 0.09) + k1 * 0.14 + ak * 0.06));
          c.lineWidth = cp ? 1.5 + k1 * 0.8 : 7;
          c.strokeRect(-csz / 2, -csz / 2, csz, csz);
        }
        c.restore();
      }
      // 星芒（琶音/高频点亮）
      for (var gl = 0; gl < 14; gl++) {
        var glx = w * rnd(gl * 9.3 + 2), gly = h * (0.08 + 0.76 * rnd(gl * 4.1 + 7));
        var pul = Math.pow(0.5 + 0.5 * Math.sin(ft * (1.5 + rnd(gl) * 1.2) + gl * 2.1), 3);
        var gr = (3.5 + rnd(gl * 2.2) * 6) * (1 + ak * 0.9 + hk * 0.4);
        sparkle(glx, gly, gr, pal.star, 0.14 + pul * 0.55 + ak * 0.25);
      }
      c.restore();

    } else if (th === 'tide') {
      // ---- 潮汐 v3：会跟着鼓点呼吸的海：底鼓一来整片海快起缓落，涌浪从月光那头往左滚 ----
      // 律动：每层浪一个"快起慢落"的弹性包络 tideSp（远近层错开 45ms 依次起伏）；月亮光晕、海平线辉光、
      //       月光倒影、浪尖碎光共用同一个呼吸包络 tideBeat —— 天和海一起吸、一起呼，不再各动各的
      // 自然：浪形 = 1+2+3 次谐波（浪峰略尖）+ 沿线浪组大小包络 + 历史缓冲做的涌浪传播
      // 统一：四层海共用一套竖向渐变（浪顶偏青亮、往海底沉入夜色），不再一层一块平涂
      var tSm = Math.min(1, sdt * 10);
      tideKickSm += (k1 - tideKickSm) * tSm;
      tideSnareSm += (sk - tideSnareSm) * tSm;
      var k1s = Math.min(1, tideKickSm), sks = Math.min(1, tideSnareSm);
      tideBeat += (k1 - tideBeat) * Math.min(1, sdt * (k1 > tideBeat ? 14 : 4.2));
      if (!tideHist) { tideHist = []; for (var thi = 0; thi < 48; thi++) tideHist[thi] = 0; tideHead = 0; tideAcc = 0; }
      tideAcc += sdt;
      while (tideAcc >= 0.033) {
        tideAcc -= 0.033;
        tideHead = (tideHead + 1) % 48;
        tideHist[tideHead] = k1;
      }
      var tStep = 1 / 0.033;
      // 取 delay 秒前的底鼓包络（线性插值，抹掉 30Hz 台阶感）
      var histAt = function (delay) {
        var lag = delay * tStep;
        var i0 = Math.floor(lag), fr = lag - i0;
        var a0 = tideHist[(tideHead - i0 + 96) % 48];
        var a1 = tideHist[(tideHead - i0 - 1 + 96) % 48];
        return a0 + (a1 - a0) * fr;
      };
      var mx2 = w * 0.68, my2 = h * 0.17, mr = mn * 0.078;
      // 海平线辉光 + 四层海水竖向渐变缓存（按调色板与尺寸，换关才重建）
      var tkey = css(pal.obsA, 1) + css(pal.bot, 1) + Math.round(w) + ',' + Math.round(h);
      if (bgCache.tideKey !== tkey) {
        bgCache.tideKey = tkey;
        var hzG = c.createLinearGradient(0, h * 0.36, 0, h * 0.64);
        hzG.addColorStop(0, css(pal.obsA, 0));
        hzG.addColorStop(0.55, css(pal.obsA, 0.3));
        hzG.addColorStop(1, css(pal.obsA, 0));
        bgCache.tideHaze = hzG;
        bgCache.tideG = [];
        for (var tg = 0; tg < 4; tg++) {
          var ty0 = h * (0.50 + tg * 0.116);
          var lg = c.createLinearGradient(0, ty0 - 34, 0, h);
          if (tg === 0) { lg.addColorStop(0, css(pal.obsA, 0.26)); lg.addColorStop(0.45, css(pal.obsA, 0.1)); lg.addColorStop(1, css(pal.bot, 0.42)); }
          else if (tg === 1) { lg.addColorStop(0, css(pal.obsA, 0.3)); lg.addColorStop(0.42, css(pal.obsA, 0.13)); lg.addColorStop(1, css(pal.bot, 0.62)); }
          else if (tg === 2) { lg.addColorStop(0, css(pal.obsA, 0.34)); lg.addColorStop(0.38, css(pal.bot, 0.42)); lg.addColorStop(1, css(pal.bot, 0.82)); }
          else { lg.addColorStop(0, css(pal.obsA, 0.24)); lg.addColorStop(0.3, css(pal.bot, 0.72)); lg.addColorStop(1, css(pal.bot, 0.96)); }
          bgCache.tideG.push(lg);
        }
      }
      // 月亮：柔光随同一个呼吸包络一张一合
      c.save();
      c.globalCompositeOperation = 'lighter';
      soft(mx2, my2, mr * (3.4 + tideBeat * 0.8), pal.star, 0.16 + tideBeat * 0.18 + bk * 0.08);
      c.restore();
      // 月面涟漪：跟着底鼓往外扩
      if (tideBeat > 0.06) {
        c.strokeStyle = css(pal.star, tideBeat * 0.22);
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(mx2, my2, mr * (1.15 + (1 - tideBeat) * 1.35), 0, TAU);
        c.stroke();
      }
      var mkey = css(pal.star, 1) + css(pal.obsA, 1) + Math.round(mr * 10) + ',' + Math.round(w) + ',' + Math.round(h);
      if (!tideMoonG || tideMoonKey !== mkey) {
        tideMoonG = c.createRadialGradient(mx2 - mr * 0.35, my2 - mr * 0.35, 0, mx2, my2, mr);
        tideMoonG.addColorStop(0, 'rgba(255,255,255,0.98)');
        tideMoonG.addColorStop(0.6, css(pal.star, 0.9));
        tideMoonG.addColorStop(1, css(pal.obsA, 0.42));
        tideMoonKey = mkey;
      }
      c.fillStyle = tideMoonG;
      c.beginPath();
      c.arc(mx2, my2, mr, 0, TAU);
      c.fill();
      stars(18, 0.4, 0.6, 51, hk * 0.6);
      // 海平线辉光：整片海的上沿随呼吸亮起，把天和海连成一体
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = Math.min(1, 0.4 + tideBeat * 0.55 + bs * 0.12);
      c.fillStyle = bgCache.tideHaze;
      c.fillRect(0, h * 0.36, w, h * 0.28);
      c.restore();
      // 波浪层（后 → 前）：每层一条弹性包络，底鼓上快起缓落，远近层依次错开
      var wline = [pal.star, pal.obsB, pal.obsA, pal.star];
      for (var wv = 0; wv < 4; wv++) {
        var spTgt = histAt(0.21 + wv * 0.045);
        var spR = spTgt > tideSp[wv] ? 16 : 4.4;
        tideSp[wv] += (spTgt - tideSp[wv]) * Math.min(1, sdt * spR);
        var spV = tideSp[wv];
        var wy0 = h * (0.50 + wv * 0.116);
        var baseAmp = 7 + wv * 4.6;
        var wkx = 0.021 - wv * 0.0028, wkph = ft * (0.5 + wv * 0.11) + wv * 1.7;
        var wpts = wvPts[wv], wsh = wvSh[wv];
        var wk = 0;
        var envPh = ft * 0.17 + wv * 1.9;
        var tOff = wv * 0.045; // 远层到得稍晚，形成纵深
        c.beginPath();
        var firstP = true;
        for (var wx = -8; wx <= w + 8; wx += 14) {
          var th0 = wx * wkx + wkph;
          var shape = Math.sin(th0) + 0.22 * Math.sin(2 * th0 + 0.9 + wv) + 0.09 * Math.sin(3 * th0 + 2.1);
          var env = 0.74 + 0.26 * Math.sin(wx * 0.0052 + envPh);
          // 涌浪从右（月光那头）往左滚 + 本层弹性起伏
          var travel = histAt((1 - wx / w) * 0.45 + 0.03 + tOff);
          var idle = 0.5 + 0.5 * Math.sin(wx * 0.007 + ft * 0.36 + wv * 1.6);
          var hL = Math.min(1.3, spV * 0.62 + travel * 0.42 + idle * 0.16);
          var amp = baseAmp * env * (1 + hL * 0.62);
          var wy = wy0 - hL * (8 + wv * 4.2) + shape * amp;
          wpts[wk] = wx; wpts[wk + 1] = wy; wsh[wk >> 1] = shape;
          wk += 2;
          if (firstP) { c.moveTo(wx, wy); firstP = false; } else c.lineTo(wx, wy);
        }
        c.lineTo(w + 8, h);
        c.lineTo(-8, h);
        c.closePath();
        c.fillStyle = bgCache.tideG[wv];
        c.fill();
        // 浪脊细亮线：随本层包络明暗
        c.strokeStyle = css(wline[wv], Math.min(0.85, 0.22 + spV * 0.26 + sks * 0.1));
        c.lineWidth = 1.2 + spV * 0.5 + sks * 0.35;
        c.lineJoin = 'round';
        c.beginPath();
        c.moveTo(wpts[0], wpts[1]);
        for (var wq = 2; wq < wk; wq += 2) c.lineTo(wpts[wq], wpts[wq + 1]);
        c.stroke();
        // 浪尖碎光：只在浪峰附近零散亮起，月光柱那片更亮，军鼓/踩镲时闪，底鼓时随浪头一起爆亮
        var glBase = 0.08 + spV * 0.3 + sks * 0.16 + hk * 0.08;
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.lineCap = 'round';
        c.lineWidth = 1.3 + wv * 0.15;
        for (var gi = 0, gn = wk >> 1; gi < gn; gi++) {
          if (wsh[gi] < 0.74) continue;
          var gseed = rnd(gi * 4.7 + wv * 19.3);
          if (gseed < 0.42) continue;
          var gx = wpts[gi * 2], gy = wpts[gi * 2 + 1];
          var gm = 1 - Math.abs(gx - mx2) / (w * 0.34);
          if (gm < 0) gm = 0;
          var ga = (glBase + gm * 0.34) * (0.45 + gseed);
          if (ga < 0.04) continue;
          c.strokeStyle = css(pal.star, Math.min(0.9, ga));
          c.beginPath();
          c.moveTo(gx - 5, gy + 1.6);
          c.lineTo(gx + 5, gy + 1.6);
          c.stroke();
        }
        c.restore();
      }
      // 月光在海面的倒影：三列碎光随浪轻摆，底鼓时向两边铺开变亮
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (var rf = 0; rf < 7; rf++) {
        var rfy = h * (0.465 + rf * 0.054);
        var rowW = mr * (2.0 - rf * 0.15) * (1 + tideBeat * 0.42);
        for (var rd = 0; rd < 3; rd++) {
          var rsp = Math.sin(ft * (0.9 + rf * 0.13) + rf * 1.7 + rd * 2.1);
          var dashX = mx2 + (rd - 1) * rowW * 0.52 + rsp * mr * (0.3 + tideBeat * 0.22);
          var dashW = rowW * (0.26 + 0.22 * rnd(rf * 3.1 + rd * 7.3)) * (0.72 + 0.36 * Math.abs(rsp));
          if (dashW < 1.2) continue;
          c.strokeStyle = css(pal.star, Math.min(0.85, 0.2 - rf * 0.018 + tideBeat * 0.24 + hk * 0.12 + rd * 0.03));
          c.lineWidth = 1.6 + (rf % 2) * 0.8;
          c.beginPath();
          c.moveTo(dashX - dashW, rfy);
          c.lineTo(dashX + dashW, rfy);
          c.stroke();
        }
      }
      c.restore();
      // 波光碎片：琶音时在浪尖亮起
      for (var wz = 0; wz < 8; wz++) {
        var wzx = rnd(wz * 3.9 + 4) * w;
        var wzy = h * (0.5 + rnd(wz * 5.3) * 0.42) + Math.sin(wzx * 0.03 + ft * 0.8 + wz) * 5;
        sparkle(wzx, wzy, 2.5 + (ak + tideBeat * 0.4) * 4.2, pal.star, 0.06 + ak * 0.38 + tideBeat * 0.16 + hk * 0.14);
      }
      // 气泡
      for (var tb = 0; tb < 10; tb++) {
        var bbx2 = rnd(tb * 3.7) * w + Math.sin(t * 0.8 + tb) * 12;
        var bprog2 = (ft * (0.04 + rnd(tb * 2.3) * 0.06) + rnd(tb * 7.9)) % 1;
        var bby2 = h + 10 - bprog2 * (h * 0.6);
        var brr = 1.5 + rnd(tb * 4.3) * 3.2 + hk * 0.8;
        c.strokeStyle = css(pal.star, Math.min(0.7, 0.28 * Math.sin(bprog2 * Math.PI) + hk * 0.12));
        c.lineWidth = 1.1;
        c.beginPath();
        c.arc(bbx2, bby2, brr, 0, TAU);
        c.stroke();
        c.fillStyle = css(pal.star, 0.42 * Math.sin(bprog2 * Math.PI));
        c.beginPath();
        c.arc(bbx2 - brr * 0.32, bby2 - brr * 0.32, brr * 0.22, 0, TAU);
        c.fill();
      }

    } else if (th === 'bloom') {
      // ---- 花岚：暖光虚焦 + 风带 + 飘落花瓣（贝塞尔花瓣形）+ 花尘 ----
      var bgx = w * 0.5, bgy = h * 0.26;
      c.save();
      c.globalCompositeOperation = 'lighter';
      soft(bgx, bgy, w * (0.72 + bs * 0.05), pal.obsA, 0.14 + k1 * 0.1 + bs * 0.05);
      soft(w * 0.2, h * 0.58, w * 0.4, pal.obsB, 0.07 + ak * 0.05);
      c.restore();
      // 顶部放射柔光：琶音时更亮，随 ft 轻摆
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (var brf = 0; brf < 6; brf++) {
        var ba2 = 0.72 + brf * 0.28 + Math.sin(t * 0.25 + brf) * 0.035 + Math.sin(ft * 0.5 + brf) * 0.02;
        c.fillStyle = css(pal.star, 0.026 + k1 * 0.02 + ak * 0.028);
        c.beginPath();
        c.moveTo(bgx, -10);
        c.lineTo(bgx + Math.cos(ba2) * w * 1.2 - 22, h);
        c.lineTo(bgx + Math.cos(ba2) * w * 1.2 + 24, h);
        c.closePath();
        c.fill();
      }
      c.restore();
      // 虚焦光斑：底鼓/低音时更亮
      for (var bk2 = 0; bk2 < 9; bk2++) {
        var bkx = rnd(bk2 * 3.3) * w + Math.sin(t * (0.12 + rnd(bk2) * 0.14) + bk2 * 2.1) * 22;
        var bky = rnd(bk2 * 6.1) * h * 0.78 + Math.cos(t * 0.16 + bk2) * 14;
        var bkr = mn * (0.1 + 0.16 * rnd(bk2 * 4.9)) * (1 + k1 * 0.08);
        soft(bkx, bky, bkr, bk2 % 2 ? pal.obsB : pal.star, 0.085 + 0.04 * Math.sin(t * 0.7 + bk2 * 1.9) + k1 * 0.07);
        c.strokeStyle = css(pal.star, 0.09 + k1 * 0.1 + ak * 0.06);
        c.lineWidth = 1;
        c.beginPath();
        c.arc(bkx, bky, bkr * 0.72, 0, TAU);
        c.stroke();
      }
      // 风带：几条流动的柔光曲线，让画面有"丝滑"的走向
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.lineCap = 'round';
      for (var wb = 0; wb < 3; wb++) {
        var wyb = h * (0.3 + wb * 0.19);
        c.beginPath();
        for (var wx2 = -10; wx2 <= w + 10; wx2 += 16) {
          var wyy = wyb + Math.sin(wx2 * 0.006 + ft * (0.5 + wb * 0.18) + wb * 2.1) * 26 + Math.sin(wx2 * 0.017 - ft * 0.4 + wb) * 9;
          if (wx2 === -10) c.moveTo(wx2, wyy); else c.lineTo(wx2, wyy);
        }
        c.lineWidth = 10;
        c.strokeStyle = css(wb % 2 ? pal.obsB : pal.star, 0.035 + bs * 0.035 + lk * 0.03);
        c.stroke();
        c.lineWidth = 1.4;
        c.strokeStyle = css(pal.star, 0.08 + lk * 0.12 + bk * 0.1);
        c.stroke();
      }
      c.restore();
      // 远山剪影
      ridge(h * 0.88, 15, 2.7, 'rgba(28,10,24,0.45)', ft * 0.04);
      // 花瓣：落速跟能量，军鼓时轻颤发亮
      for (var bp2 = 0; bp2 < 30; bp2++) {
        var bsz = mn * (0.015 + 0.021 * rnd(bp2 * 2.9)) * (1 + sk * 0.12);
        var bpx = rnd(bp2 * 5.3) * w + Math.sin(t * (0.45 + rnd(bp2) * 0.4) + bp2 * 1.7) * (18 + rnd(bp2 * 3.1) * 22);
        bpx = ((bpx % w) + w) % w;
        var bsp = 0.03 + rnd(bp2 * 3.3) * 0.055;
        var bpy = ((ft * bsp * h + rnd(bp2 * 7.7) * h) % (h + 70)) - 35;
        var fcol = bp2 % 3 === 0 ? pal.star : (bp2 % 3 === 1 ? pal.obsA : pal.obsB);
        c.save();
        c.translate(bpx, bpy);
        c.rotate(ft * (0.5 + rnd(bp2 * 4.4) * 0.8) * (bp2 % 2 ? 1 : -1) + bp2);
        c.scale(0.65 + 0.35 * Math.abs(Math.sin(t * 0.8 + bp2 * 1.3)), 1);
        c.fillStyle = css(fcol, Math.min(1, 0.4 + 0.12 * rnd(bp2 * 6.3) + sk * 0.2 + ak * 0.08));
        c.beginPath();
        c.moveTo(0, -bsz * 1.35);
        c.bezierCurveTo(bsz * 1.2, -bsz * 0.65, bsz * 1.05, bsz * 0.65, 0, bsz * 1.25);
        c.bezierCurveTo(-bsz * 1.05, bsz * 0.65, -bsz * 1.2, -bsz * 0.65, 0, -bsz * 1.35);
        c.fill();
        c.strokeStyle = css(pal.star, 0.2 + sk * 0.2);
        c.lineWidth = 0.8;
        c.beginPath();
        c.moveTo(0, -bsz * 1.05);
        c.lineTo(0, bsz * 0.95);
        c.stroke();
        c.restore();
      }
      // 花尘
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (var sp2 = 0; sp2 < 20; sp2++) {
        var spx = rnd(sp2 * 2.3 + 9) * w + Math.sin(t * 0.5 + sp2) * 14;
        var spy = (((ft * (8 + rnd(sp2 * 3.1) * 10) + rnd(sp2 * 5.7) * h) % (h + 20)) + (h + 20)) % (h + 20) - 10;
        c.fillStyle = css(pal.star, Math.min(1, 0.22 + 0.14 * Math.sin(t * 1.5 + sp2) + ak * 0.35));
        c.beginPath();
        c.arc(spx, spy, 1.4 + rnd(sp2 * 4.1) * 2 + ak * 0.8, 0, TAU);
        c.fill();
      }
      c.restore();

    } else if (th === 'sun') {
      // ---- 炽日：巨大日轮 + 旋转体积光芒（底鼓炸亮）+ 镜头光斑 + 云带剪影 + 热浪尘 ----
      var hy = h * 0.7;
      var scx = w / 2, scy = hy - mn * 0.17, sR = mn * 0.215;
      c.save();
      c.globalCompositeOperation = 'lighter';
      soft(scx, scy, sR * (3.4 + k1 * 0.7), pal.obsB, 0.2 + k1 * 0.15 + bs * 0.05);
      soft(scx, scy, sR * 1.8, pal.star, 0.15 + kk * 0.1 + lk * 0.05);
      c.restore();
      // 旋转的宽光芒：转速跟能量走，底鼓更亮更粗
      c.save();
      c.translate(scx, scy);
      c.globalCompositeOperation = 'lighter';
      var beamL = mx * 1.15;
      for (var rb = 0; rb < 14; rb++) {
        var ba = (rb / 14) * TAU + ft * (0.07 + ek * 0.05);
        var bw = 0.05 + 0.028 * Math.sin(t * 0.8 + rb * 1.7) + k1 * 0.02;
        c.fillStyle = css(rb % 2 ? pal.obsA : pal.star, 0.04 + k1 * 0.09 + ak * 0.04 + (rb % 3 === 0 ? 0.02 : 0));
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(Math.cos(ba) * beamL, Math.sin(ba) * beamL);
        c.lineTo(Math.cos(ba + bw) * beamL, Math.sin(ba + bw) * beamL);
        c.closePath();
        c.fill();
      }
      // 外层光晕圆环：军鼓时外扩一圈
      for (var hr = 0; hr < 3; hr++) {
        var hrr = sR * (1.22 + hr * 0.22) + Math.sin(t * 1.2 + hr) * 2 + sk * 5;
        c.strokeStyle = css(hr === 1 ? pal.obsB : pal.obsA, Math.min(0.8, 0.1 + k1 * 0.16 - hr * 0.02 + sk * 0.1));
        c.lineWidth = 1.4;
        c.beginPath();
        c.arc(scx, scy, hrr, 0, TAU);
        c.stroke();
      }
      if (sk > 0.06) {
        c.strokeStyle = css(pal.star, sk * 0.3);
        c.lineWidth = 2;
        c.beginPath();
        c.arc(scx, scy, sR * (1.35 + (1 - sk) * 1.5), 0, TAU);
        c.stroke();
      }
      c.restore();
      // 日轮本体：底鼓时微微胀大，横纹随流动时间滚动
      var sunR = sR * (1 + k1 * 0.035);
      c.save();
      c.beginPath();
      c.arc(scx, scy, sunR, 0, TAU);
      c.clip();
      var sunBody = c.createRadialGradient(scx - sunR * 0.12, scy - sunR * 0.18, 0, scx, scy, sunR * 1.05);
      sunBody.addColorStop(0, 'rgba(255,252,238,0.98)');
      sunBody.addColorStop(0.45, css(pal.star, 0.95));
      sunBody.addColorStop(0.8, css(pal.obsA, 0.92));
      sunBody.addColorStop(1, css(pal.obsB, 0.8));
      c.fillStyle = sunBody;
      c.fillRect(scx - sunR, scy - sunR, sunR * 2, sunR * 2);
      for (var sl = 0; sl < 5; sl++) {
        var sly = scy + sunR * (0.16 + sl * 0.14) + Math.sin(ft * 0.9 + sl) * 2.5;
        c.fillStyle = css(pal.bot, 0.72);
        c.fillRect(scx - sunR, sly, sunR * 2, 2 + sl * 1.5);
      }
      c.restore();
      // 镜头光斑：沿太阳到左下角一串小圆，底鼓时亮起
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (var fl = 0; fl < 4; fl++) {
        var fq = 0.55 + fl * 0.42;
        var fxx = scx + (w * 0.12 - scx) * fq, fyy = scy + (h * 0.95 - scy) * fq;
        var frr = sR * (0.09 + fl * 0.045) * (1 + k1 * 0.35);
        c.fillStyle = css(fl % 2 ? pal.obsB : pal.star, 0.05 + k1 * 0.09 + ak * 0.04);
        c.beginPath();
        c.arc(fxx, fyy, frr, 0, TAU);
        c.fill();
        c.strokeStyle = css(pal.star, 0.08 + k1 * 0.1);
        c.lineWidth = 1;
        c.beginPath();
        c.arc(fxx, fyy, frr * 1.05, 0, TAU);
        c.stroke();
      }
      c.restore();
      // 地平线暮光
      c.fillStyle = mkLG(0, hy - 70, 0, hy + 70, [
        [0, css(pal.obsB, 0)],
        [0.55, css(pal.obsB, 0.22 + k1 * 0.14 + bs * 0.06)],
        [1, css(pal.bot, 0.1)]
      ]);
      c.fillRect(0, hy - 70, w, 140);
      // 云带
      c.save();
      for (var cl = 0; cl < 5; cl++) {
        var clx = w * rnd(cl * 4.3 + 3) + Math.sin(t * 0.18 + cl * 2.2) * 26;
        var cly = hy - h * (0.03 + rnd(cl * 2.7) * 0.11);
        var clw = w * (0.16 + rnd(cl * 6.1) * 0.2);
        soft(clx, cly, clw, pal.obsB, 0.14 + 0.04 * Math.sin(t * 0.9 + cl) + ak * 0.04);
        soft(clx - clw * 0.2, cly - 2, clw * 0.45, pal.obsA, 0.09);
      }
      c.restore();
      // 地平亮线
      c.fillStyle = mkLG(0, 0, w, 0, [
        [0, css(pal.obsA, 0)],
        [0.5, css(pal.star, 0.66 + k1 * 0.26 + bs * 0.1)],
        [1, css(pal.obsA, 0)]
      ]);
      c.fillRect(0, hy - 1, w, 2);
      // 热浪尘：琶音点亮，随能量上升更快
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (var dm = 0; dm < 22; dm++) {
        var dmx = rnd(dm * 3.7) * w + Math.sin(t * 0.6 + dm * 1.4) * 16;
        var dmy = (((h + 20 - (ft * (10 + rnd(dm * 2.1) * 14) + rnd(dm * 8.3) * h) % (h + 20)) % (h + 20)) + (h + 20)) % (h + 20) - 10;
        var dCol = dm % 3 === 0 ? pal.star : pal.obsA;
        var dA = Math.min(1, 0.2 + 0.1 * Math.sin(t * 1.7 + dm) + ak * 0.3 + k1 * 0.15);
        c.fillStyle = css(dCol, dA * 0.35);
        c.beginPath(); c.arc(dmx, dmy, 3 + rnd(dm * 4.7) * 3 + ak * 1.6, 0, TAU); c.fill();
        c.fillStyle = css(dCol, dA);
        c.beginPath(); c.arc(dmx, dmy, 1.1 + rnd(dm * 4.1) * 1.3, 0, TAU); c.fill();
      }
      c.restore();

    } else if (th === 'orbit') {
      // ---- 星环：气态行星 + 环绕轨道（跟能量转更快，底鼓点亮行星）+ 星尘 ----
      var ocx = w / 2, ocy = h * 0.42;
      var base = Math.min(w * 0.92, h * 0.62);
      // 星云底
      c.save();
      c.globalCompositeOperation = 'lighter';
      soft(w * 0.25, h * 0.26, w * 0.6, pal.obsA, 0.08 + bs * 0.06);
      soft(w * 0.8, h * 0.62, w * 0.55, pal.obsB, 0.06 + ak * 0.05);
      c.restore();
      stars(46, 0.95, 0.9, 71, Math.max(hk, bk * 0.8));
      // 外层轨道 + 行星
      for (var oo = 4; oo >= 1; oo--) {
        var orx = base * (0.2 + oo * 0.115);
        var ory = orx * (0.3 + (oo % 2) * 0.12);
        var otilt = -0.45 + (oo % 3) * 0.42;
        c.save();
        c.translate(ocx, ocy);
        c.rotate(otilt + Math.sin(t * 0.25 + oo) * 0.05);
        c.strokeStyle = css(oo % 2 ? pal.obsB : pal.obsA, Math.min(0.9, 0.16 + k1 * 0.16 + ak * 0.06));
        c.lineWidth = 1.2 + k1 * 0.6;
        c.beginPath();
        c.ellipse(0, 0, orx, ory, 0, 0, TAU);
        c.stroke();
        var oa2 = ft * (0.42 + oo * 0.13) * (oo % 2 ? -1 : 1) + oo * 1.9;
        // 拖尾
        for (var tl = 6; tl >= 1; tl--) {
          var oa3 = oa2 - tl * 0.065 * (oo % 2 ? -1 : 1);
          c.fillStyle = css(oo % 2 ? pal.obsB : pal.star, Math.min(1, (0.28 + k1 * 0.16) * (1 - tl / 7)));
          c.beginPath();
          c.arc(Math.cos(oa3) * orx, Math.sin(oa3) * ory, (2.6 + (oo % 3) * 1.2) * (1 - tl * 0.09), 0, TAU);
          c.fill();
        }
        // 行星本体
        var plx = Math.cos(oa2) * orx, ply = Math.sin(oa2) * ory;
        c.save();
        c.globalCompositeOperation = 'lighter';
        soft(plx, ply, 16 + oo * 2 + k1 * 8, oo % 2 ? pal.obsB : pal.star, 0.3 + k1 * 0.25 + ak * 0.1);
        c.restore();
        c.fillStyle = css(oo % 2 ? pal.obsB : pal.star, 0.95);
        c.beginPath();
        c.arc(plx, ply, (2.8 + (oo % 3) * 1.2) * (1 + k1 * 0.25), 0, TAU);
        c.fill();
        c.restore();
      }
      // 中央行星
      var pR = mn * 0.125 * (1 + k1 * 0.035);
      c.save();
      c.translate(ocx, ocy);
      c.globalCompositeOperation = 'lighter';
      soft(0, 0, pR * (2.4 + k1 * 0.5), pal.obsA, 0.2 + k1 * 0.18 + bs * 0.06);
      c.restore();
      // 行星后环
      c.save();
      c.translate(ocx, ocy);
      c.rotate(-0.36);
      c.strokeStyle = css(pal.star, 0.3 + k1 * 0.2);
      c.lineWidth = 2;
      c.beginPath();
      c.ellipse(0, 0, pR * 1.95, pR * 0.52, 0, Math.PI, TAU);
      c.stroke();
      c.restore();
      // 行星球体
      c.save();
      c.translate(ocx, ocy);
      c.beginPath();
      c.arc(0, 0, pR, 0, TAU);
      c.clip();
      var pgr = c.createRadialGradient(-pR * 0.38, -pR * 0.4, pR * 0.08, 0, 0, pR * 1.1);
      pgr.addColorStop(0, css(pal.star, 0.98));
      pgr.addColorStop(0.42, css(pal.obsA, 0.9));
      pgr.addColorStop(0.85, css(pal.obsB, 0.42));
      pgr.addColorStop(1, css(pal.bot, 0.92));
      c.fillStyle = pgr;
      c.fillRect(-pR, -pR, pR * 2, pR * 2);
      // 气态行星条纹：随流动时间滚动
      c.rotate(-0.36);
      for (var pb = 0; pb < 4; pb++) {
        var pby = -pR * 0.62 + pb * pR * 0.42 + Math.sin(ft * 0.9 + pb) * 3;
        c.strokeStyle = css(pb % 2 ? pal.obsB : pal.star, 0.16 + (pb % 2) * 0.05 + ak * 0.08);
        c.lineWidth = pR * (0.1 + (pb % 2) * 0.05);
        c.beginPath();
        c.ellipse(0, pby, pR * 1.05, pR * 0.13, 0, 0, TAU);
        c.stroke();
      }
      c.restore();
      // 行星前环
      c.save();
      c.translate(ocx, ocy);
      c.rotate(-0.36);
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.strokeStyle = css(pal.star, 0.14 + k1 * 0.14 + ak * 0.08);
      c.lineWidth = 5 + k1 * 2;
      c.beginPath();
      c.ellipse(0, 0, pR * 1.95, pR * 0.52, 0, 0, Math.PI);
      c.stroke();
      c.restore();
      c.strokeStyle = css(pal.star, 0.68 + k1 * 0.2);
      c.lineWidth = 1.6;
      c.beginPath();
      c.ellipse(0, 0, pR * 1.95, pR * 0.52, 0, 0, Math.PI);
      c.stroke();
      c.restore();
      // 星尘粒子
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (var od2 = 0; od2 < 24; od2++) {
        var oang = ft * (0.12 + rnd(od2 * 2.1) * 0.16) * (od2 % 2 ? -1 : 1) + rnd(od2 * 5.3) * TAU;
        var oR = base * (0.12 + rnd(od2 * 3.3) * 0.44);
        var odx = ocx + Math.cos(oang) * oR;
        var ody = ocy + Math.sin(oang) * oR * 0.52;
        c.fillStyle = css(od2 % 3 ? pal.star : pal.obsB, Math.min(1, 0.2 + 0.16 * Math.sin(t * 1.4 + od2) + ak * 0.35));
        c.beginPath();
        c.arc(odx, ody, 1.4 + rnd(od2 * 4.7) * 1.8 + ak * 0.7, 0, TAU);
        c.fill();
      }
      c.restore();

    } else if (th === 'abyss') {
      // ---- 深渊：黑域巨眼 + 旋涡光弧（跟能量转更快）+ 竖向幽光脉 + 漂浮微粒 ----
      var acx = w / 2, acy = h * 0.44;
      c.save();
      c.globalCompositeOperation = 'lighter';
      soft(acx, acy, mx * (0.74 + k1 * 0.06), pal.obsA, 0.09 + k1 * 0.1 + bs * 0.05);
      c.restore();
      // 竖向幽光脉：低音/琶音驱动亮度
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (var av = 0; av < 7; av++) {
        var avx = (av + 0.5) * w / 7 + Math.sin(t * 0.5 + av * 1.9) * 16;
        var avw = 3 + (av % 3) * 2.4 + k1 * 1.4;
        var acol = av % 2 ? pal.obsB : pal.obsA;
        var blink = 0.5 + 0.42 * Math.sin(ft * (0.8 + (av % 3) * 0.3) + av * 2.3) + ak * 0.35;
        c.fillStyle = mkLG(avx - avw, 0, avx + avw, 0, [
          [0, css(acol, 0)],
          [0.5, css(acol, Math.min(0.7, (0.11 + k1 * 0.12 + bs * 0.08) * blink))],
          [1, css(acol, 0)]
        ]);
        c.fillRect(avx - avw, 0, avw * 2, h);
        c.fillStyle = mkLG(avx - avw * 2.8, 0, avx + avw * 2.8, 0, [
          [0, css(acol, 0)],
          [0.5, css(acol, 0.04 * blink)],
          [1, css(acol, 0)]
        ]);
        c.fillRect(avx - avw * 2.8, 0, avw * 5.6, h);
      }
      c.restore();
      // 旋涡光弧（双描边发光）
      c.save();
      c.translate(acx, acy);
      c.globalCompositeOperation = 'lighter';
      c.lineCap = 'round';
      for (var ar = 0; ar < 6; ar++) {
        var arR = mn * (0.15 + ar * 0.105) * (1 + k1 * 0.03);
        for (var ak2 = 0; ak2 < 2; ak2++) {
          var a0 = ft * (0.4 + ar * 0.09) * (ar % 2 ? -1 : 1) + ak2 * Math.PI + ar * 1.1;
          var span = 0.9 + 0.28 * Math.sin(ar * 1.7) + sk * 0.16;
          c.strokeStyle = css(ar % 2 ? pal.obsB : pal.obsA, 0.06 + k1 * 0.08);
          c.lineWidth = 8 - ar * 0.6 + k1 * 2;
          c.beginPath();
          c.arc(0, 0, arR, a0, a0 + span);
          c.stroke();
          c.strokeStyle = css(ar % 2 ? pal.obsB : pal.obsA, Math.min(1, 0.3 - ar * 0.03 + k1 * 0.36 + ak * 0.16));
          c.lineWidth = Math.max(1, 2.2 - ar * 0.16 + k1 * 0.8);
          c.beginPath();
          c.arc(0, 0, arR, a0, a0 + span);
          c.stroke();
        }
      }
      // 裂纹：军鼓时闪亮
      for (var ck = 0; ck < 7; ck++) {
        var ca = ck * 0.9 + 0.3 + Math.sin(t * 0.2 + ck) * 0.08;
        c.strokeStyle = css(pal.obsB, Math.min(0.8, 0.07 + 0.05 * Math.sin(t * 1.4 + ck) + sk * 0.22));
        c.lineWidth = 1 + sk * 0.8;
        c.beginPath();
        c.moveTo(Math.cos(ca) * mn * 0.08, Math.sin(ca) * mn * 0.08);
        c.lineTo(Math.cos(ca + 0.07) * mn * 0.24, Math.sin(ca + 0.07) * mn * 0.24);
        c.lineTo(Math.cos(ca - 0.04) * mn * 0.4, Math.sin(ca - 0.04) * mn * 0.4);
        c.stroke();
      }
      // 黑域巨眼：底鼓时瞳孔一缩，过载时睁大
      var eyeR = mn * (0.105 - k1 * 0.009 + sk * 0.008 + odo * 0.012);
      soft(0, 0, eyeR * (4.4 + k1 * 0.6), pal.obsB, 0.18 + k1 * 0.2 + odo * 0.1);
      var eg = c.createRadialGradient(0, 0, eyeR * 0.1, 0, 0, eyeR * 1.5);
      eg.addColorStop(0, 'rgba(4,2,10,0.98)');
      eg.addColorStop(0.52, 'rgba(8,3,18,0.86)');
      eg.addColorStop(0.72, css(pal.obsA, 0.32 + k1 * 0.26));
      eg.addColorStop(1, css(pal.obsA, 0));
      c.fillStyle = eg;
      c.beginPath();
      c.arc(0, 0, eyeR * 1.5, 0, TAU);
      c.fill();
      c.save();
      c.rotate(Math.sin(t * 0.3) * 0.25);
      c.strokeStyle = css(pal.star, 0.42 + k1 * 0.36 + ak * 0.1);
      c.lineWidth = 1.5 + k1 * 0.8;
      c.beginPath();
      c.ellipse(0, 0, eyeR * 1.28, eyeR * 0.34, 0, 0, TAU);
      c.stroke();
      c.strokeStyle = css(pal.obsB, 0.22 + k1 * 0.24);
      c.lineWidth = 6;
      c.beginPath();
      c.ellipse(0, 0, eyeR * 1.28, eyeR * 0.34, 0, 0, TAU);
      c.stroke();
      c.fillStyle = 'rgba(2,1,6,0.96)';
      c.beginPath();
      c.ellipse(0, 0, eyeR * 0.92, eyeR * 0.22, 0, 0, TAU);
      c.fill();
      c.restore();
      c.restore();
      // 漂浮微粒
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (var am = 0; am < 26; am++) {
        var amx = rnd(am * 3.1) * w + Math.sin(t * 0.4 + am * 1.3) * 18;
        var amprog = (ft * (0.025 + rnd(am * 2.7) * 0.04) + rnd(am * 7.9)) % 1;
        var amy = h + 10 - amprog * (h * 0.9);
        c.fillStyle = css(am % 3 === 0 ? pal.star : pal.obsA, Math.sin(amprog * Math.PI) * Math.min(1, 0.28 + 0.14 * Math.sin(t * 1.8 + am) + ak * 0.35));
        c.beginPath();
        c.arc(amx, amy, 1.3 + rnd(am * 4.3) * 1.7 + ak * 0.6, 0, TAU);
        c.fill();
      }
      c.restore();

    } else {
      // ---- 星夜（默认）：星云 + 银河 + 明月（底鼓涟漪）+ 流星 + 漂浮星尘 + 层叠远山 ----
      c.save();
      c.globalCompositeOperation = 'lighter';
      soft(w * (0.25 + Math.sin(t * 0.06) * 0.04), h * 0.3, w * (0.66 + bs * 0.04), pal.obsA, 0.13 + bs * 0.07);
      soft(w * 0.82, h * 0.24 + Math.cos(t * 0.05) * 16, w * 0.56, pal.obsB, 0.075 + ak * 0.05);
      soft(w * 0.5, h * 0.68, w * 0.72, pal.obsA, 0.06 + k1 * 0.04);
      c.restore();
      // 银河光带
      c.save();
      c.translate(w * 0.5, h * 0.46);
      c.rotate(-0.62);
      c.fillStyle = mkLG(0, -w * 0.22, 0, w * 0.22, [
        [0, css(pal.obsA, 0)],
        [0.42, css(pal.obsA, 0.08 + bs * 0.06)],
        [0.56, css(pal.star, 0.06 + ak * 0.06)],
        [1, css(pal.obsA, 0)]
      ]);
      c.fillRect(-w, -w * 0.22, w * 2, w * 0.44);
      c.restore();
      stars(64, 0.9, 1, 3, Math.max(hk, ak * 0.7));
      // 明月
      var mmx = w * 0.76, mmy = h * 0.19, mmr = mn * 0.082;
      c.save();
      c.globalCompositeOperation = 'lighter';
      soft(mmx, mmy, mmr * (3.6 + k1 * 0.5), pal.star, 0.17 + k1 * 0.16 + bk * 0.08);
      // 月面涟漪：底鼓震出细环
      if (k1 > 0.06) {
        c.strokeStyle = css(pal.star, k1 * 0.22);
        c.lineWidth = 1.4;
        c.beginPath();
        c.arc(mmx, mmy, mmr * (1.15 + (1 - k1) * 1.2), 0, TAU);
        c.stroke();
      }
      c.restore();
      var mmg = c.createRadialGradient(mmx - mmr * 0.35, mmy - mmr * 0.3, mmr * 0.05, mmx, mmy, mmr);
      mmg.addColorStop(0, 'rgba(255,255,255,0.98)');
      mmg.addColorStop(0.55, css(pal.star, 0.95));
      mmg.addColorStop(1, css(pal.obsA, 0.45));
      c.fillStyle = mmg;
      c.beginPath();
      c.arc(mmx, mmy, mmr, 0, TAU);
      c.fill();
      c.save();
      c.beginPath();
      c.arc(mmx, mmy, mmr, 0, TAU);
      c.clip();
      c.fillStyle = 'rgba(110,130,220,0.16)';
      c.beginPath(); c.arc(mmx - mmr * 0.28, mmy - mmr * 0.12, mmr * 0.26, 0, TAU); c.fill();
      c.beginPath(); c.arc(mmx + mmr * 0.22, mmy + mmr * 0.3, mmr * 0.18, 0, TAU); c.fill();
      c.beginPath(); c.arc(mmx + mmr * 0.06, mmy - mmr * 0.44, mmr * 0.12, 0, TAU); c.fill();
      c.restore();
      // 月晕弧
      c.strokeStyle = css(pal.star, 0.14 + k1 * 0.14 + lk * 0.1);
      c.lineWidth = 1;
      c.beginPath();
      c.arc(mmx, mmy, mmr * 1.75, -0.6 + Math.sin(t * 0.3) * 0.2 + ft * 0.08, 0.9 + Math.sin(t * 0.3) * 0.2 + ft * 0.08);
      c.stroke();
      // 流星（每 4.6 秒一颗，越燃越短促）
      var mc = (ft * 0.28) % 1;
      if (mc < 0.12) {
        var mp = mc / 0.12;
        var msx = w * (0.12 + mp * 0.72), msy = h * (0.07 + mp * 0.24);
        var mgrad = mkLG(msx, msy, msx - 50, msy - 19, [
          [0, css(pal.star, 0.9 * (1 - mp * 0.5))],
          [1, css(pal.star, 0)]
        ]);
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.strokeStyle = mgrad;
        c.lineWidth = 2;
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(msx, msy);
        c.lineTo(msx - 50, msy - 19);
        c.stroke();
        soft(msx, msy, 6, pal.star, 0.8 * (1 - mp * 0.4));
        c.restore();
      }
      // 星尘：从山谷向上飘，随琶音点亮
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (var sd2 = 0; sd2 < 16; sd2++) {
        var sdx2 = rnd(sd2 * 4.3 + 1) * w + Math.sin(t * 0.4 + sd2) * 14;
        var sprog = (ft * (0.03 + rnd(sd2 * 2.1) * 0.05) + rnd(sd2 * 7.3)) % 1;
        var sdy2 = h - sprog * h * 0.7;
        var sa = Math.sin(sprog * Math.PI) * Math.min(1, 0.18 + ak * 0.4 + hk * 0.1);
        c.fillStyle = css(sd2 % 3 === 0 ? pal.star : pal.obsA, sa);
        c.beginPath();
        c.arc(sdx2, sdy2, 1 + rnd(sd2 * 3.3) * 1.6 + ak * 0.6, 0, TAU);
        c.fill();
      }
      c.restore();
      // 远山
      ridge(h * 0.865, 14, 0.8, 'rgba(10,10,32,0.55)', ft * 0.12);
      ridge(h * 0.915, 10, 3.7, 'rgba(5,5,18,0.82)', -ft * 0.16);
    }

    // 每个场景共用的一层：频谱条、底鼓冲击波、军鼓打闪、小节扫光、低音泛光
    musicOverlay();

    // 四周暗角：离屏位图缓存（每帧只贴一次图；离屏画布建不起来时退回直接画径向渐变）
    // 注：原来那层全屏"空气感"柔光（macos/手机上都占 ~20% 背景耗时）已去掉，肉眼几乎看不出差别
    var vigCv = c.canvas;
    var vigPw = (vigCv && vigCv.width) ? vigCv.width : 0, vigPh = (vigCv && vigCv.height) ? vigCv.height : 0;
    var vigImg = (vigPw && vigPh) ? vigBitmap(w, h, vigPw, vigPh) : null;
    if (vigImg) {
      c.drawImage(vigImg, 0, 0, w, h);
    } else {
      c.fillStyle = bgCache.vign;
      c.fillRect(0, 0, w, h);
    }
  }

  // ===================== 小球与格子特效 =====================
  function rndS(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  // 格子落到底边：炸成同色碎片 + 底边冲击波
  function onObstacleExit(ob) {
    var col = ob.hue === 2 ? pal.obsB : pal.obsA;
    var lvN = Math.min(level, 12);
    var n = 10 + lvN;
    for (var i = 0; i < n; i++) {
      var a = -Math.PI / 2 + (Math.random() - 0.5) * 2.1;
      var sp = 60 + Math.random() * (150 + lvN * 9);
      particles.push({
        x: ob.x + (Math.random() - 0.5) * ob.w * 0.75, y: H - 4,
        vx: Math.cos(a) * sp * 1.15, vy: Math.sin(a) * sp - 30,
        life: 0.3 + Math.random() * 0.3, max: 0.6,
        r: 1.4 + Math.random() * 2.4,
        color: i % 3 === 0 ? '#fff3c4' : (i % 3 === 1 ? '#ffd166' : col)
      });
    }
    splashes.push({ x: ob.x, y: H, w: ob.w, life: 0.38, maxLife: 0.38, col: col });
    if (splashes.length > 10) splashes.shift();
  }

  // 格子撞底的冲击波（横向扩散的椭圆光波 + 底边亮一道）
  function drawSplashes() {
    for (var i = 0; i < splashes.length; i++) {
      var spl = splashes[i];
      var prog = 1 - spl.life / spl.maxLife;
      var sa = spl.life / spl.maxLife;
      var rad = spl.w * 0.45 + prog * (70 + spl.w * 0.55);
      ctx.save();
      ctx.translate(spl.x, H - 1);
      ctx.scale(1, 0.26);
      ctx.strokeStyle = css(spl.col, sa * 0.9);
      ctx.lineWidth = 4 + sa * 7;
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      var bw2 = spl.w * (0.6 + prog * 0.5);
      ctx.fillStyle = css(spl.col, sa * sa * 0.7);
      ctx.fillRect(spl.x - bw2 / 2, H - 4, bw2, 4);
      ctx.fillStyle = 'rgba(255,244,220,' + (sa * sa * 0.5) + ')';
      ctx.fillRect(spl.x - bw2 * 0.25, H - 2, bw2 * 0.5, 2);
    }
  }

  // 障碍：下落光尾 + 节拍呼吸 + 到底压扁淡出
  function drawObstacles(viz, beatP) {
    var kickO = viz ? Math.min(1, viz.kick || 0) : 0;
    for (var j = 0; j < obstacles.length; j++) {
      var ob = obstacles[j];
      var lit = ob.lit || 0;
      var col = ob.hue === 2 ? pal.obsB : pal.obsA;
      var exitP = 0;
      if (ob.ended) {
        exitP = clamp((ob.y - (H - ob.h * 0.5)) / 30, 0, 1);
        if (exitP >= 1) continue; // 已经沉出屏幕
      }
      var lsc = 1 + lit * 0.1 + kickO * 0.022;
      var bw = ob.w * lsc, bh = ob.h * lsc;
      var ox = ob.x - bw / 2, oy = ob.y - bh / 2;
      if (exitP > 0) {
        ctx.save();
        ctx.globalAlpha = 1 - exitP;
        ctx.translate(ob.x, H);
        ctx.scale(1 + exitP * 0.24, 1 - exitP * 0.84);
        ctx.translate(-ob.x, -H);
      }
      // 下落光尾：越往下越快越明显，像方块拖着一条光
      var tailF = 0.55 + Math.min(speed, 720) / 1000;
      for (var tl = 0; tl < 3; tl++) {
        ctx.fillStyle = css(col, 0.13 - tl * 0.035);
        roundRect(ox + 3 + tl * 3, oy - (6 + tl * 7) * tailF, bw - 6 - tl * 6, bh, 10);
        ctx.fill();
      }
      // 辉光：用两层半透明外扩圆角代替 shadowBlur（真机上阴影模糊极慢，是掉帧主因）
      var glA = 0.16 + lit * 0.26 + beatP * 0.05 + kickO * 0.06;
      ctx.fillStyle = css(col, Math.min(1, glA * 0.55));
      roundRect(ox - 7, oy - 7, bw + 14, bh + 14, 15);
      ctx.fill();
      ctx.fillStyle = css(col, Math.min(1, glA));
      roundRect(ox - 3, oy - 3, bw + 6, bh + 6, 12);
      ctx.fill();
      ctx.fillStyle = css(col);
      roundRect(ox, oy, bw, bh, 10);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.18)';
      roundRect(ox + 4, oy + 4, bw - 8, bh * 0.35, 6);
      ctx.fill();
      // 高等级给方块加一道高光边
      if (level >= 4) {
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.12 + Math.min(level, 10) * 0.03) + ')';
        ctx.lineWidth = 1.5;
        roundRect(ox, oy, bw, bh, 10);
        ctx.stroke();
      }
      // 升级点亮：整块闪白，像被光扫亮
      if (lit > 0.02) {
        ctx.fillStyle = 'rgba(255,255,255,' + (lit * lit * 0.85) + ')';
        roundRect(ox, oy, bw, bh, 10);
        ctx.fill();
      }
      if (exitP > 0) ctx.restore();
    }
  }

  // 光点拖尾 + 尾迹粒子（按风格不同画法）
  function drawTrailAndSparks(viz, od, beatP) {
    var kick = viz ? Math.min(1.25, viz.kick || 0) : 0;
    var cb = Math.min(1, combo / 12);
    var tn = trail.length;
    if (tn >= 2 && orbStyle === 0) {
      // 流光：一条从球心往后渐细的光带（外层橙金 + 内层亮白）
      var wid = 1.35 + cb * 0.4 + kick * 0.3 + (od ? 0.3 : 0);
      for (var pass = 0; pass < 2; pass++) {
        var wMul = pass === 0 ? 1.0 : 0.48;
        ctx.beginPath();
        for (var ti = 0; ti < tn; ti++) {
          var tp = trail[tn - 1 - ti];
          var tt = tp.life / tp.max;
          var hw = player.r * wMul * wid * Math.pow(tt, 1.4);
          if (ti === 0) ctx.moveTo(tp.x, tp.y - hw); else ctx.lineTo(tp.x, tp.y - hw);
        }
        for (var ti2 = tn - 1; ti2 >= 0; ti2--) {
          var tp2 = trail[tn - 1 - ti2];
          var tt2 = tp2.life / tp2.max;
          var hw2 = player.r * wMul * wid * Math.pow(tt2, 1.4);
          ctx.lineTo(tp2.x, tp2.y + hw2);
        }
        ctx.closePath();
        ctx.fillStyle = pass === 0
          ? (od ? 'rgba(255,196,110,0.42)' : 'rgba(255,170,70,' + (0.34 + cb * 0.14) + ')')
          : (od ? 'rgba(255,248,220,0.8)' : 'rgba(255,246,214,' + (0.58 + kick * 0.2 + cb * 0.12) + ')');
        ctx.fill();
      }
    } else if (tn >= 2) {
      // 焰尾 / 星芒：保留一层淡淡的光点残影
      var trailCol = od ? 'rgba(255,236,180,' : 'rgba(255,209,102,';
      var tmul = orbStyle === 1 ? 0.2 : 0.26;
      for (var t = 0; t < tn; t++) {
        var tr = trail[t];
        var ta = tr.life / tr.max;
        ctx.fillStyle = trailCol + (ta * ta * tmul) + ')';
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, player.r * (0.35 + ta * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // 尾迹粒子：焰尾是橙边+亮芯的火团，星芒用加色混合更闪
    if (sparks.length) {
      var useAdd = orbStyle === 2;
      if (useAdd) ctx.globalCompositeOperation = 'lighter';
      for (var s = 0; s < sparks.length; s++) {
        var spk = sparks[s];
        var sa = Math.max(0, spk.life / spk.max);
        if (orbStyle === 1) {
          ctx.globalAlpha = 0.24 + sa * 0.4;
          ctx.fillStyle = spk.color;
          ctx.beginPath();
          ctx.arc(spk.x, spk.y, spk.r * (0.35 + sa * 0.95), 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 0.3 + sa * 0.5;
          ctx.fillStyle = '#fff1c2';
          ctx.beginPath();
          ctx.arc(spk.x, spk.y, spk.r * (0.18 + sa * 0.45), 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.globalAlpha = useAdd ? (0.5 + sa * 0.5) : sa;
          ctx.fillStyle = spk.color;
          ctx.beginPath();
          ctx.arc(spk.x, spk.y, spk.r * (spk.shrink ? (0.3 + sa * 0.7) : 1), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      if (useAdd) ctx.globalCompositeOperation = 'source-over';
    }
  }

  // 小球本体：三种特效风格（流光脉冲 / 焰尾爆裂 / 星芒电光），都跟鼓点脉冲、连击越高越亮
  function drawOrb(viz, od, beatP) {
    if (!player.alive) return;
    var px = player.x, py = player.y, r0 = player.r;
    var L = Math.min(level, 10);
    var kick = viz ? Math.min(1.25, viz.kick || 0) : beatP * 0.45;
    var snare = viz ? Math.min(1.25, viz.snare || 0) : 0;
    var arp = viz ? Math.min(1, viz.arp || 0) : 0;
    var cb = Math.min(1, combo / 12);
    var st = orbStyle;
    var pr = r0 * (1 + (od ? 0.12 : 0) + kick * 0.13 + cb * 0.05);

    // ---- 风格专属背光（画在球体后面） ----
    if (st === 0) {
      // 流光：更大的外晕
      var hR = pr * (2.6 + kick * 0.9 + cb * 0.5 + (od ? 0.6 : 0));
      var hg = ctx.createRadialGradient(px, py, pr * 0.4, px, py, hR);
      hg.addColorStop(0, od ? 'rgba(255,232,170,0.5)' : 'rgba(255,214,120,0.42)');
      hg.addColorStop(0.5, 'rgba(255,170,70,0.16)');
      hg.addColorStop(1, 'rgba(255,140,60,0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(px, py, hR, 0, Math.PI * 2);
      ctx.fill();
    } else if (st === 1) {
      // 焰尾：橙红火光在球体周围跳动
      var fR = pr * (2.9 + kick * 1.1 + cb * 0.5 + (od ? 0.7 : 0));
      var fg = ctx.createRadialGradient(px, py, pr * 0.3, px, py, fR);
      fg.addColorStop(0, 'rgba(255,170,70,0.42)');
      fg.addColorStop(0.45, 'rgba(255,96,50,0.2)');
      fg.addColorStop(1, 'rgba(255,60,30,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(px, py, fR, 0, Math.PI * 2);
      ctx.fill();
      // 几簇跳动的火舌（位置随时间和底鼓轻摆）
      ctx.fillStyle = 'rgba(255,140,60,' + (0.34 + kick * 0.22) + ')';
      for (var fi = 0; fi < 3; fi++) {
        var fph = time * (6.5 + fi * 1.7) + fi * 2.1;
        var fx = px + Math.sin(fph) * pr * 0.55;
        var fy = py - pr * (1.05 + 0.55 * Math.abs(Math.sin(fph * 1.3 + 0.7))) - kick * pr * 0.5;
        ctx.beginPath();
        ctx.arc(fx, fy, pr * (0.7 + 0.22 * fi + kick * 0.3), 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // 星芒：十字/斜向星芒在球后旋转，鼓点一来猛地拉长
      var ray = pr * (4.2 + kick * 2.8 + cb * 1.3 + (od ? 1.4 : 0));
      var rot = time * 0.45 + (od ? time * 0.8 : 0);
      var flk = 0.8 + 0.2 * Math.sin(time * 27 + 1.3);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(px, py);
      ctx.rotate(rot);
      for (var ri = 0; ri < 8; ri++) {
        var longRay = (ri % 2 === 0);
        var rl = (longRay ? ray : ray * 0.5) * ((ri === 0 || ri === 4) ? 1 : 0.8);
        var rw = pr * (longRay ? 0.5 : 0.3);
        ctx.fillStyle = longRay
          ? 'rgba(255,236,170,' + ((0.62 + kick * 0.3) * flk) + ')'
          : 'rgba(255,209,102,' + ((0.4 + snare * 0.3) * flk) + ')';
        ctx.beginPath();
        ctx.moveTo(pr * 0.5, 0);
        ctx.lineTo(rl, 0);
        ctx.lineTo(pr * 0.9, -rw);
        ctx.lineTo(pr * 0.9, rw);
        ctx.closePath();
        ctx.fill();
        ctx.rotate(Math.PI / 4);
      }
      ctx.restore();
    }

    // ---- 球体本体 ----
    ctx.globalCompositeOperation = 'source-over';
    var glowR = r0 * (2.4 + L * 0.05 + (od ? 0.7 : 0) + beatP * 0.2 + kick * 0.35 + cb * 0.25);
    var glow = ctx.createRadialGradient(px, py, pr * 0.55, px, py, glowR);
    glow.addColorStop(0, od ? 'rgba(255,226,150,0.95)' : 'rgba(255,209,102,0.9)');
    glow.addColorStop(0.45, 'rgba(255,190,80,0.5)');
    glow.addColorStop(1, 'rgba(255,170,60,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(px, py, glowR, 0, Math.PI * 2);
    ctx.fill();
    // 深金描边托底：任何背景上都看得出是同一颗金色小球
    ctx.fillStyle = 'rgba(120,64,8,0.55)';
    ctx.beginPath();
    ctx.arc(px, py, pr + 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = od ? '#ffe17a' : '#ffd166';
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
    // 球体内部亮环 + 高光：更像一颗会发光的能量球
    ctx.fillStyle = 'rgba(255,255,255,' + (0.1 + snare * 0.16) + ')';
    ctx.beginPath();
    ctx.arc(px, py, pr * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.84)';
    ctx.beginPath();
    ctx.arc(px - pr * 0.3, py - pr * 0.32, pr * 0.3, 0, Math.PI * 2);
    ctx.fill();

    // ---- 风格专属前景（画在球体前面） ----
    if (st === 0) {
      // 环绕能量弧：连击越高弧越多，顺/逆时针交错
      var arcN = 1 + (combo >= 3 ? 1 : 0) + (combo >= 8 ? 1 : 0) + (od ? 1 : 0);
      ctx.lineCap = 'round';
      for (var ai = 0; ai < arcN; ai++) {
        var dirA = ai % 2 === 0 ? 1 : -1;
        var rad = pr + 8 + ai * 4.5 + kick * 3.5;
        var spA = 2.4 + ai * 0.9 + cb * 1.6 + arp * 2.4;
        var a0 = time * spA * dirA + ai * 2.2;
        var alen = 0.62 + arp * 0.55 + cb * 0.4;
        ctx.strokeStyle = ai === 0
          ? 'rgba(255,232,160,' + (0.72 + kick * 0.25 + cb * 0.15) + ')'
          : 'rgba(255,209,102,' + (0.42 + arp * 0.3 + cb * 0.18) + ')';
        ctx.lineWidth = 2.2 + (ai === 0 ? kick * 1.3 : 0) + cb * 0.6;
        ctx.beginPath();
        ctx.arc(px, py, rad, a0, a0 + alen);
        ctx.stroke();
      }
    } else if (st === 1) {
      // 焰尾：球心泛白光，底鼓时亮一档
      ctx.fillStyle = 'rgba(255,244,214,' + (0.16 + kick * 0.22 + snare * 0.1) + ')';
      ctx.beginPath();
      ctx.arc(px, py, pr * 0.62, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // 星芒：带毛刺的电弧绕着球转（按时间分桶抖动，产生闪电感）
      var arcN2 = 2 + (combo >= 6 ? 1 : 0) + (od ? 1 : 0);
      var bucket = Math.floor(time * 24);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (var li = 0; li < arcN2; li++) {
        var aA = time * (2.2 + li * 0.7) * (li % 2 ? -1 : 1) + li * 2.4;
        var span = 1.05 + snare * 0.4;
        var rr = pr + 13 + li * 3;
        ctx.strokeStyle = li === 0 ? 'rgba(255,244,214,' + (0.78 + kick * 0.22) + ')' : 'rgba(255,209,102,' + (0.52 + snare * 0.3) + ')';
        ctx.lineWidth = 1.8 + snare * 0.8;
        ctx.beginPath();
        for (var sg = 0; sg <= 8; sg++) {
          var u = sg / 8;
          var ang = aA + span * u;
          var jt = (sg === 0 || sg === 8) ? 0 : (rndS(bucket * 13 + li * 97 + sg * 7) - 0.5) * 12;
          var qx = px + Math.cos(ang) * (rr + jt);
          var qy = py + Math.sin(ang) * (rr + jt);
          if (sg === 0) ctx.moveTo(qx, qy); else ctx.lineTo(qx, qy);
        }
        ctx.stroke();
      }
      // 绕球转的小星芒
      var spn2 = 3 + (combo >= 6 ? 1 : 0);
      for (var ssi = 0; ssi < spn2; ssi++) {
        var sAng = -time * 1.5 + ssi * (Math.PI * 2 / spn2);
        var sx2 = px + Math.cos(sAng) * (pr + 6 + kick * 3);
        var sy2 = py + Math.sin(sAng) * (pr + 6 + kick * 3);
        var sr2 = pr * (0.42 + 0.12 * Math.sin(time * 9 + ssi * 1.7));
        ctx.strokeStyle = 'rgba(255,248,220,' + (0.6 + kick * 0.3) + ')';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(sx2 - sr2, sy2); ctx.lineTo(sx2 + sr2, sy2);
        ctx.moveTo(sx2, sy2 - sr2); ctx.lineTo(sx2, sy2 + sr2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // ---- 鼓点脉冲光环 ----
    for (var ori = 0; ori < orbRings.length; ori++) {
      var orr = orbRings[ori];
      var oprog = 1 - orr.life / orr.maxLife;
      var orad = orr.r + (orr.max - orr.r) * (1 - Math.pow(1 - oprog, 2.1));
      var oal = orr.life / orr.maxLife;
      ctx.strokeStyle = od ? 'rgba(255,242,206,' + (oal * 0.8) + ')' : 'rgba(255,224,140,' + (oal * 0.72) + ')';
      ctx.lineWidth = 1.4 + oal * 1.8;
      ctx.beginPath();
      ctx.arc(px, py, orad, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 连击光环：连击越高越亮，顺着拍点转
    if (combo >= 2) {
      ctx.strokeStyle = 'rgba(255,209,102,' + (0.2 + Math.min(combo, 10) * 0.055) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, r0 + 10 + Math.min(combo, 12) * 0.8, time * 2.4, time * 2.4 + Math.PI * (0.45 + Math.min(combo, 10) * 0.09));
      ctx.stroke();
    }
    // 过载倒计时环
    if (od) {
      ctx.strokeStyle = 'rgba(255,209,102,0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(px, py, r0 + 13, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (overdriveTime / 5));
      ctx.stroke();
    }
  }

  // ===================== 绘制 =====================
  function draw(dt) {
    if (!W || !H) return;
    var L = Math.min(level, 10);
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

    var od = overdriveTime > 0;
    // 跟随当前播放拍点的呼吸强度（0~1）：背景元素随鼓点一亮一暗
    var beatP = state === 'playing' ? Music.pulse() : 0;
    var viz = state === 'playing' ? Music.viz() : null;
    drawBackdrop(ctx, W, H, themeKey, pal, time, beatP, dt, viz);

    // 过载：全屏金色光晕
    if (od) {
      var opulse = 0.5 + 0.5 * Math.sin(time * 12);
      var og = ctx.createRadialGradient(player.x, player.y, 0, player.x, player.y, W * 0.9);
      og.addColorStop(0, 'rgba(255,200,80,' + (0.16 + opulse * 0.08) + ')');
      og.addColorStop(0.55, 'rgba(255,140,60,0.06)');
      og.addColorStop(1, 'rgba(255,140,60,0)');
      ctx.fillStyle = og;
      ctx.fillRect(-20, -20, W + 40, H + 40);
    }

    // 速度线（LV2 起，强度跟实际速度走）
    if (level >= 2) {
      var la = clamp((speed - 180) / 360, 0.15, 1);
      ctx.lineCap = 'round';
      for (var s = 0; s < streaks.length; s++) {
        var st = streaks[s];
        ctx.strokeStyle = css(pal.star, st.a * la * 1.6);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(st.x, st.y);
        ctx.lineTo(st.x, st.y + st.len);
        ctx.stroke();
      }
    }


    // 障碍（带下落光尾、到底碎裂淡出）
    drawObstacles(viz, beatP);

    // 格子撞底冲击波
    drawSplashes();

    // 光点拖尾 / 尾迹粒子
    drawTrailAndSparks(viz, od, beatP);

    // 光点本体（三种特效风格）
    drawOrb(viz, od, beatP);

    // 粒子
    for (var p = 0; p < particles.length; p++) {
      var pt = particles[p];
      ctx.globalAlpha = Math.max(0, pt.life / pt.max);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 连击飘字
    if (popups.length) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (var u = 0; u < popups.length; u++) {
        var pu = popups[u];
        var pa = Math.min(1, pu.life / (pu.max * 0.55));
        ctx.globalAlpha = pa;
        ctx.font = '800 19px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.fillStyle = pu.hot ? '#ffb347' : '#ffe08a';
        ctx.fillText(pu.text, pu.x, pu.y);
      }
      ctx.globalAlpha = 1;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }

    // 升级扩散环
    for (var r = 0; r < rings.length; r++) {
      var rg = rings[r];
      var prog = 1 - rg.life / rg.maxLife;
      var rad = rg.max * (1 - Math.pow(1 - prog, 2.2));
      var alpha = rg.life / rg.maxLife;
      ctx.strokeStyle = css(pal.obsA, alpha * 0.65);
      ctx.lineWidth = 2 + alpha * 5;
      ctx.beginPath();
      ctx.arc(player.x, player.y, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 升级白闪
    if (flash > 0) {
      var fa = flashReal ? Math.max(0, 1 - (Date.now() - flashReal) / ((flashDur || 0.34) * 1000)) : flash;
      fa = fa * fa;
      if (fa > 0.004) {
        ctx.fillStyle = 'rgba(255,244,225,' + (fa * 0.5) + ')';
        ctx.fillRect(-20, -20, W + 40, H + 40);
      } else if (flashReal) { flashReal = 0; flash = 0; }
    }

    // 底部进度条：当前等级进度（最底）+ 过载能量
    if (state === 'playing') {
      var lvA = scoreForLevel(level), lvB = scoreForLevel(level + 1);
      var prog2 = clamp((score - lvA) / Math.max(1, lvB - lvA), 0, 1);
      ctx.fillStyle = 'rgba(255,255,255,.08)';
      ctx.fillRect(0, H - 5, W, 5);
      ctx.fillStyle = css(pal.obsB, 0.9);
      ctx.fillRect(0, H - 5, W * prog2, 5);

      ctx.fillStyle = 'rgba(255,255,255,.07)';
      ctx.fillRect(0, H - 11, W, 4);
      if (od) {
        ctx.fillStyle = 'rgba(255,236,180,0.95)';
        ctx.fillRect(0, H - 11, W * (overdriveTime / 5), 4);
      } else {
        var ecol = energy >= 100
          ? 'rgba(255,209,102,' + (0.7 + 0.3 * Math.sin(time * 12)) + ')'
          : css(pal.star, 0.75);
        ctx.fillStyle = ecol;
        ctx.fillRect(0, H - 11, W * (energy / 100), 4);
      }
    }

    ctx.restore();
    drawUI(dt);
  }

  function roundRect(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }


  // ===================== 画面内 UI（HUD / 面板 / 按钮全部画在 canvas 上） =====================
  // 小程序的 canvas 在开发者工具模拟器里会盖在普通 view 上面（z-index 管不了原生层），
  // 所以界面不靠 WXML，统一用 canvas 绘制：模拟器和真机表现一致。
  // 点击由页面把触点转成 canvas 内坐标，交给 pointerDown / pointerMove / pointerUp 做命中判断。
  var uiT = 0, uiBanner = 0, uiComboPop = 0, uiPanel = 0, uiPanelT = 0;
  var uiBoostRect = null, uiBtnRect = null;
  var selectOpen = false, uiSelectRect = null, uiCellRects = [], uiBackRect = null; // 选关面板
  var uiStyleRects = []; // 小球特效风格选项（ready / 结算面板）
  var uiLastComboTick = -1, uiLastBannerTick = 0, uiLastState = '';
  var overPanel = false;
  var tapInfo = null;
  var UI_FONT = ' -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';

  function uiFont(weight, px) {
    return (weight >= 700 ? 'bold ' : 'normal ') + (Math.round(px * 100) / 100) + 'px' + UI_FONT;
  }
  function uiSpacedWidth(str, sp) {
    var w = 0;
    for (var i = 0; i < str.length; i++) w += ctx.measureText(str[i]).width + (i < str.length - 1 ? sp : 0);
    return w;
  }
  function uiSpaced(str, cx, y, sp) {
    var old = ctx.textAlign;
    ctx.textAlign = 'center';
    var x = cx - uiSpacedWidth(str, sp) / 2;
    for (var i = 0; i < str.length; i++) {
      var cw = ctx.measureText(str[i]).width;
      ctx.fillText(str[i], x + cw / 2, y);
      x += cw + sp;
    }
    ctx.textAlign = old;
  }
  function uiChip(x, y, w, h, r, bg, border, lw) {
    roundRect(x, y, w, h, r);
    ctx.fillStyle = bg;
    ctx.fill();
    if (border) {
      ctx.strokeStyle = border;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
  }
  // 渐变圆角按钮（开始 / 再来一次），同时记录可点区域
  function uiButton(cx, top, w, h, text, K) {
    var x = cx - w / 2;
    ctx.save();
    ctx.shadowColor = 'rgba(108,99,255,0.45)';
    ctx.shadowBlur = 22 * K;
    ctx.shadowOffsetY = 8 * K;
    var g = ctx.createLinearGradient(x, top, x + w, top + h);
    g.addColorStop(0, '#6c63ff');
    g.addColorStop(1, '#8f7dff');
    roundRect(x, top, w, h, h / 2);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = uiFont(700, 34 * K);
    uiSpaced(text, cx, top + h / 2 + 2 * K, 4 * K);
    ctx.restore();
    uiBtnRect = { x: x - 18 * K, y: top - 18 * K, w: w + 36 * K, h: h + 36 * K };
  }

  // 小球特效风格选择（ready / 结算面板通用；画在 canvas 上，同时记录可点区域）
  function drawOrbPicker(y, K, cardX, pw) {
    var lx = cardX + 34 * K;
    var gap = 10 * K;
    var ch = 60 * K;
    var cx0 = lx + 82 * K;
    var cw = (cardX + pw - 34 * K - cx0 - gap * 2) / 3;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = uiFont(400, 22 * K);
    ctx.fillStyle = '#7c7fa8';
    ctx.fillText('球特效', lx, y + ch / 2 + 1 * K);
    for (var i = 0; i < 3; i++) {
      var x0 = cx0 + i * (cw + gap);
      var sel = orbStyle === i;
      uiChip(x0, y, cw, ch, ch / 2, sel ? 'rgba(255,209,102,0.22)' : 'rgba(255,255,255,0.05)', sel ? 'rgba(255,209,102,0.9)' : 'rgba(255,255,255,0.14)', 2 * K);
      ctx.textAlign = 'center';
      ctx.fillStyle = sel ? '#ffd166' : '#a3a6c9';
      ctx.font = uiFont(sel ? 700 : 500, 24 * K);
      ctx.fillText(ORB_STYLES[i], x0 + cw / 2, y + ch / 2 + 1 * K);
      uiStyleRects.push({ x: x0 - 5 * K, y: y - 8 * K, w: cw + 10 * K, h: ch + 16 * K, i: i });
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
  }

  function drawUI(dt) {
    if (!W || !H) return;
    dt = Math.min(dt || 0.016, 0.05);
    uiT += dt;
    if (uiBanner > 0) uiBanner = Math.max(0, uiBanner - dt);
    if (uiComboPop > 0) uiComboPop = Math.max(0, uiComboPop - dt);
    if (hud.bannerTick !== uiLastBannerTick) { uiLastBannerTick = hud.bannerTick; uiBanner = 1.6; }
    if (hud.comboTick !== uiLastComboTick) { uiLastComboTick = hud.comboTick; if (hud.comboOn) uiComboPop = 0.22; }
    var sk = overPanel ? 'over' : (state === 'over' ? 'dead' : state);
    if (sk !== uiLastState) { uiLastState = sk; uiPanelT = 0; }
    uiPanelT += dt;
    uiPanel = Math.min(1, uiPanelT / 0.26);

    var K = W / 750;
    uiBoostRect = null;
    uiBtnRect = null;
    uiSelectRect = null;
    uiCellRects = [];
    uiBackRect = null;
    uiStyleRects = [];
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.shadowColor = 'rgba(0,0,0,0)';

    // ---------- 顶部 HUD ----------
    if (state === 'playing' || state === 'over') {
      ctx.textBaseline = 'alphabetic';
      ctx.font = uiFont(400, 24 * K);
      ctx.fillStyle = '#7c7fa8';
      ctx.textAlign = 'left';
      ctx.fillText('分数', 40 * K, 36 * K + 24 * K);
      ctx.textAlign = 'right';
      ctx.fillText('最高', W - 40 * K, 36 * K + 24 * K);
      var valY = 36 * K + 24 * K + 12 * K + 58 * K;
      ctx.font = uiFont(700, 60 * K);
      ctx.fillStyle = '#e6e6ff';
      ctx.textAlign = 'left';
      ctx.fillText(String(score), 40 * K, valY);
      ctx.textAlign = 'right';
      ctx.fillText(String(best), W - 40 * K, valY);

      // LV 徽章
      var lvTxt = 'LV ' + level;
      ctx.font = uiFont(700, 26 * K);
      var lvSp = 4 * K;
      var lvW = uiSpacedWidth(lvTxt, lvSp) + 56 * K;
      var lvH = 50 * K, lvY = 40 * K;
      uiChip(W / 2 - lvW / 2, lvY, lvW, lvH, 28 * K, 'rgba(255,255,255,0.07)', 'rgba(255,255,255,0.12)', 2 * K);
      ctx.fillStyle = '#ffd166';
      ctx.textBaseline = 'middle';
      uiSpaced(lvTxt, W / 2, lvY + lvH / 2 + 1 * K, lvSp);
      ctx.textBaseline = 'alphabetic';

      // 连击角标
      if (state === 'playing' && hud.comboOn && combo >= 2) {
        var hot = combo >= 6;
        var cTxt = '连击 ×' + combo;
        ctx.font = uiFont(700, 26 * K);
        var cSp = 2 * K;
        var cW = uiSpacedWidth(cTxt, cSp) + 48 * K;
        var cH = 46 * K, cY = 112 * K;
        var pop = uiComboPop > 0 ? 1 + 0.75 * (uiComboPop / 0.22) : 1;
        ctx.save();
        ctx.translate(W / 2, cY + cH / 2);
        ctx.scale(pop, pop);
        ctx.translate(-W / 2, -(cY + cH / 2));
        uiChip(W / 2 - cW / 2, cY, cW, cH, 26 * K,
          hot ? 'rgba(255,107,107,0.14)' : 'rgba(255,209,102,0.1)',
          hot ? 'rgba(255,107,107,0.65)' : 'rgba(255,209,102,0.35)', 2 * K);
        ctx.fillStyle = hot ? '#ff8a5c' : '#ffd166';
        ctx.textBaseline = 'middle';
        uiSpaced(cTxt, W / 2, cY + cH / 2 + 1 * K, cSp);
        ctx.restore();
      }
    }

    // ---------- 过载按钮 ----------
    if (state === 'playing' && (energy >= 100 || overdriveTime > 0)) {
      var br = 76 * K;
      var bx = W / 2, by = H - 56 * K - br;
      var active = overdriveTime > 0;
      ctx.textBaseline = 'middle';
      if (!active) {
        var pp = 0.5 + 0.5 * Math.sin(uiT * 6.4);
        ctx.beginPath();
        ctx.arc(bx, by, br + 8 * K + 16 * K * pp, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,209,102,' + (0.45 * (1 - pp)) + ')';
        ctx.lineWidth = 3 * K;
        ctx.stroke();
        ctx.save();
        ctx.shadowColor = 'rgba(255,120,60,0.55)';
        ctx.shadowBlur = 22 * K;
        var bg = ctx.createRadialGradient(bx - br * 0.32, by - br * 0.38, br * 0.05, bx, by, br);
        bg.addColorStop(0, '#ffe08a');
        bg.addColorStop(0.55, '#ff9f43');
        bg.addColorStop(1, '#ff5c5c');
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.restore();
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,209,102,0.9)';
        ctx.lineWidth = 4 * K;
        ctx.stroke();
        ctx.fillStyle = '#2a1206';
      } else {
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fillStyle = '#2c1f12';
        ctx.fill();
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 4 * K;
        ctx.stroke();
        ctx.fillStyle = '#ffd166';
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = uiFont(900, 32 * K);
      ctx.fillText('过载', bx, by - 10 * K);
      ctx.globalAlpha = 0.82;
      ctx.font = uiFont(700, 19 * K);
      ctx.fillText(active ? overdriveTime.toFixed(1) + 's' : '点击爆发', bx, by + 24 * K);
      ctx.globalAlpha = 1;
      uiBoostRect = { x: bx, y: by, r: br + 14 * K };
    }

    // ---------- 升级横幅 ----------
    if (uiBanner > 0 && hud.bannerTitle && state === 'playing') {
      var p = 1 - uiBanner / 1.6;
      var al, sc, dy;
      if (p < 0.12) { al = p / 0.12; sc = 0.55 + 0.57 * (p / 0.12); }
      else if (p < 0.22) { al = 1; sc = 1.12 - 0.12 * ((p - 0.12) / 0.10); }
      else if (p < 0.70) { al = 1; sc = 1; }
      else { al = Math.max(0, 1 - (p - 0.70) / 0.30); sc = 1; }
      dy = p > 0.70 ? -52 * K * ((p - 0.70) / 0.30) : 0;
      ctx.save();
      ctx.globalAlpha = al;
      ctx.translate(W / 2, H * 0.27 + dy);
      ctx.scale(sc, sc);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = uiFont(900, 92 * K);
      ctx.shadowColor = 'rgba(255,209,102,0.95)';
      ctx.shadowBlur = 10 * K;
      ctx.fillStyle = '#ffffff';
      uiSpaced(hud.bannerTitle, 0, 0, 10 * K);
      ctx.shadowColor = 'rgba(255,107,107,0.65)';
      ctx.shadowBlur = 14 * K;
      ctx.font = uiFont(700, 30 * K);
      ctx.fillStyle = '#ffd166';
      uiSpaced(hud.bannerSub, 0, 54 * K, 8 * K);
      ctx.restore();
    }

    // ---------- 开始 / 结算面板 ----------
    if (state === 'ready' || overPanel) {
      var ease = 1 - Math.pow(1 - uiPanel, 3);
      ctx.fillStyle = 'rgba(8,8,22,' + (0.78 * ease) + ')';
      ctx.fillRect(0, 0, W, H);

      var pw = Math.min(W * 0.82, 680 * K);
      var lineH = 47.6 * K;
      var tips = ['建议戴耳机或开声音', '撑得越久，落得越快'];
      var cardH;
      if (state === 'ready') {
        cardH = 72 * K + 68 * K + 36 * K + lineH * 2 + 16 * K + lineH * 2 + 52 * K + 100 * K + 36 * K + 68 * K + 22 * K + 38.4 * K * 2 + 72 * K + 76 * K;
      } else {
        cardH = 72 * K + 68 * K + 36 * K + 16 * K + 144 * K + 4 * K + 36 * K + 12 * K + 8 * K + 34 * K + 52 * K + 100 * K + 72 * K + 30 * K;
      }
      var cardX = W / 2 - pw / 2, cardY = (H - cardH) / 2;

      ctx.save();
      ctx.globalAlpha = ease;
      ctx.translate(W / 2, H / 2);
      ctx.scale(0.92 + 0.08 * ease, 0.92 + 0.08 * ease);
      ctx.translate(-W / 2, -H / 2);

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 30 * K;
      ctx.shadowOffsetY = 12 * K;
      roundRect(cardX, cardY, pw, cardH, 48 * K);
      ctx.fillStyle = '#1f1f42';
      ctx.fill();
      ctx.restore();
      roundRect(cardX, cardY, pw, cardH, 48 * K);
      ctx.strokeStyle = '#31316a';
      ctx.lineWidth = 2 * K;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      var y = cardY + 72 * K;
      if (state === 'ready') {
        ctx.font = uiFont(800, 56 * K);
        ctx.fillStyle = '#ffffff';
        uiSpaced('滚动的光点', W / 2, y + 34 * K, 4 * K);
        y += 68 * K + 36 * K;
        ctx.font = uiFont(400, 28 * K);
        ctx.fillStyle = '#a3a6c9';
        var l1 = ['按住屏幕左右滑动，', '带着光点躲开落下的方块。', '贴着方块擦身而过能攒连击，', '连击越高分数越多、音乐越燃。'];
        for (var i = 0; i < l1.length; i++) {
          if (i === 2) y += 16 * K;
          ctx.fillText(l1[i], W / 2, y + lineH / 2);
          y += lineH;
        }
        y += 52 * K;
        ctx.font = uiFont(700, 34 * K);
        var bw = Math.max(uiSpacedWidth('开始', 4 * K) + 168 * K, 240 * K);
        uiButton(W / 2, y, bw, 100 * K, '开始', K);
        y += 100 * K + 36 * K;
        // 选关试玩（次级按钮）
        var selTxt = '选关试玩';
        var selW = Math.max(uiSpacedWidth(selTxt, 4 * K) + 96 * K, 200 * K);
        var selH = 68 * K;
        uiChip(W / 2 - selW / 2, y, selW, selH, selH / 2, 'rgba(255,255,255,0.07)', 'rgba(255,255,255,0.18)', 2 * K);
        ctx.fillStyle = '#b9bdf0';
        ctx.font = uiFont(600, 28 * K);
        uiSpaced(selTxt, W / 2, y + selH / 2 + 1 * K, 4 * K);
        uiSelectRect = { x: W / 2 - selW / 2 - 16 * K, y: y - 16 * K, w: selW + 32 * K, h: selH + 32 * K };
        y += selH + 22 * K;
        y += 6 * K;
        drawOrbPicker(y, K, cardX, pw);
        y += 60 * K + 10 * K;
        ctx.font = uiFont(400, 24 * K);
        ctx.fillStyle = '#6b6e94';
        for (var j = 0; j < tips.length; j++) {
          ctx.fillText(tips[j], W / 2, y + 38.4 * K / 2);
          y += 38.4 * K;
        }
      } else {
        ctx.font = uiFont(800, 56 * K);
        ctx.fillStyle = '#ffffff';
        uiSpaced('撞到了', W / 2, y + 34 * K, 4 * K);
        y += 68 * K + 36 * K;
        y += 16 * K;
        ctx.font = uiFont(800, 120 * K);
        ctx.fillStyle = '#ffd166';
        ctx.fillText(String(hud.overScore), W / 2, y + 72 * K);
        y += 144 * K + 4 * K;
        ctx.font = uiFont(400, 26 * K);
        ctx.fillStyle = '#7ef0c0';
        ctx.fillText(hud.overTag || '', W / 2, y + 18 * K);
        y += 36 * K + 12 * K;
        y += 8 * K;
        ctx.font = uiFont(400, 24 * K);
        ctx.fillStyle = '#8d90bb';
        ctx.fillText(hud.overLine || '', W / 2, y + 17 * K);
        y += 34 * K;
        y += 52 * K;
        ctx.font = uiFont(700, 34 * K);
        var bw2 = Math.max(uiSpacedWidth('再来一次', 4 * K) + 168 * K, 260 * K);
        uiButton(W / 2, y, bw2, 100 * K, '再来一次', K);
        y += 100 * K + 12 * K;
        drawOrbPicker(y, K, cardX, pw);
      }
      ctx.restore();
    }

    // ---------- 选关面板（ready 界面点「选关试玩」打开；20 关直接点开就玩） ----------
    if (selectOpen && state === 'ready') {
      ctx.fillStyle = 'rgba(8,8,22,0.92)';
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = uiFont(800, 52 * K);
      ctx.fillStyle = '#ffffff';
      uiSpaced('选择关卡', W / 2, H * 0.095, 4 * K);
      ctx.font = uiFont(400, 24 * K);
      ctx.fillStyle = '#8d90bb';
      ctx.fillText('点哪关就从哪关直接开始（LV 1 - 20）', W / 2, H * 0.095 + 48 * K);

      var spad = 26 * K, sgap = 14 * K, cols = 4, rows = 5;
      var cellW = (W - spad * 2 - sgap * (cols - 1)) / cols;
      var backH = 76 * K;
      var backY = H - backH - 44 * K;
      var gridAvailTop = H * 0.095 + 96 * K;
      var gridAvailBot = backY - 34 * K;
      var cellH = Math.min(116 * K, ((gridAvailBot - gridAvailTop) - sgap * (rows - 1)) / rows);
      if (cellH < 44 * K) cellH = 44 * K;
      var gridH = cellH * rows + sgap * (rows - 1);
      var gridTop = gridAvailTop + Math.max(0, (gridAvailBot - gridAvailTop - gridH) / 2);
      for (var ci = 0; ci < 20; ci++) {
        var ccol = ci % cols, crow = Math.floor(ci / cols);
        var cx0 = spad + ccol * (cellW + sgap);
        var cy0 = gridTop + crow * (cellH + sgap);
        uiChip(cx0, cy0, cellW, cellH, 18 * K, 'rgba(255,255,255,0.07)', 'rgba(255,209,102,0.35)', 2 * K);
        ctx.fillStyle = '#ffd166';
        ctx.font = uiFont(800, 34 * K);
        ctx.fillText('LV' + (ci + 1), cx0 + cellW / 2, cy0 + cellH * 0.36);
        ctx.fillStyle = '#a3a6c9';
        ctx.font = uiFont(400, 21 * K);
        ctx.fillText(THEME_NAMES[themeFor(ci + 1)] || '', cx0 + cellW / 2, cy0 + cellH * 0.72);
        uiCellRects.push({ x: cx0, y: cy0, w: cellW, h: cellH, n: ci + 1 });
      }
      // 返回按钮
      var backTxt = '返回';
      var backW = Math.max(uiSpacedWidth(backTxt, 4 * K) + 120 * K, 200 * K);
      ctx.font = uiFont(600, 28 * K);
      uiChip(W / 2 - backW / 2, backY, backW, backH, backH / 2, 'rgba(255,255,255,0.08)', 'rgba(255,255,255,0.2)', 2 * K);
      ctx.fillStyle = '#e6e6ff';
      uiSpaced(backTxt, W / 2, backY + backH / 2 + 1 * K, 4 * K);
      uiBackRect = { x: W / 2 - backW / 2 - 16 * K, y: backY - 16 * K, w: backW + 32 * K, h: backH + 32 * K };
    }

    ctx.restore();
  }


  // ===================== 帧循环与对外接口 =====================
  var running = false, frameId = 0, idleLast = 0, runToken = 0;

  function raf(cb) {
    if (canvas && canvas.requestAnimationFrame) return canvas.requestAnimationFrame(cb);
    return setTimeout(cb, 16);
  }
  function cancelRaf(id) {
    if (canvas && canvas.cancelAnimationFrame) canvas.cancelAnimationFrame(id);
    else clearTimeout(id);
  }
  // 运行出错时把错误直接画在画布上（模拟器/真机都能看到，不用翻控制台）
  function showFatal(err) {
    try {
      running = false;
      var msg = String((err && (err.stack || err.message)) || err || 'unknown error');
      var c = canvas, g = ctx;
      if (g.setTransform) { try { g.setTransform(1, 0, 0, 1, 0, 0); } catch (e2) {} }
      g.fillStyle = '#2a0d12';
      g.fillRect(0, 0, c.width || 400, c.height || 700);
      g.fillStyle = '#ffb3b3';
      g.font = 'bold 16px sans-serif';
      g.textAlign = 'left';
      g.textBaseline = 'top';
      g.fillText('运行出错：', 12, 40);
      var lines = msg.match(/.{1,26}/g) || [msg];
      for (var i = 0; i < Math.min(lines.length, 24); i++) g.fillText(lines[i], 12, 70 + i * 22);
    } catch (e3) {}
  }
  function frame(tok) {
    if (!running || tok !== runToken) return;
    try {
      var now = Date.now();
      if (state === 'playing') {
        if (!last) last = now;
        var rawDt = now - last;
        var dt = Math.min(rawDt / 1000, 0.05);
        last = now;
        // 掉帧自适应：每 45 帧算一次平均帧间隔，平均慢于 24ms（<42fps）就降一档分辨率
        if (rawDt < 150) {
          perfAcc += rawDt; perfN++;
          if (perfN >= 45) {
            var avgMs = perfAcc / perfN;
            perfAcc = 0; perfN = 0;
            if (avgMs > 24 && dpr > 1.26) applyDpr(Math.max(1.1, dpr - 0.35));
          }
        } else { perfAcc = 0; perfN = 0; }
        Music.tick();
        update(dt);
        draw(dt);
      } else {
        var idt = idleLast ? Math.min((now - idleLast) / 1000, 0.05) : 0.016;
        idleLast = now;
        updateFx(idt);
        draw(idt);
      }
      if (hudDirty) { hudDirty = false; onHud(hud); }
    } catch (err) {
      showFatal(err);
      return;
    }
    if (running && tok === runToken) frameId = raf(function () { frame(tok); });
  }

  return {
    showFatal: showFatal,
    resize: resize,
    start: start,
    startFrame: function () {
      if (running) return;
      running = true;
      runToken++;
      last = 0;
      idleLast = 0;
      frame(runToken);
    },
    stopFrame: function () {
      running = false;
      runToken++;
      if (frameId) { try { cancelRaf(frameId); } catch (e) {} frameId = 0; }
    },
    setTouchX: setTouchX,
    pointerDown: pointerDown,
    pointerMove: pointerMove,
    pointerUp: pointerUp,
    activateOverdrive: activateOverdrive,
    resumeAudio: function () { Music.resume(); },
    getHud: function () { return hud; },
    // 调试 / 校验用
    debug: {
      Music: Music,
      themeFor: themeFor,
      stageFor: stageFor,
      paletteFor: paletteFor,
      levelUp: levelUp,
      onNearMiss: onNearMiss,
      state: function () { return state; },
      level: function () { return level; },
      score: function () { return score; },
      energy: function () { return energy; },
      obstacles: function () { return obstacles; },
      player: function () { return player; },
      activateOverdrive: activateOverdrive,
      setOrbStyle: setOrbStyle,
      orbStyle: function () { return orbStyle; },
      sparks: function () { return sparks.length; },
      splashes: function () { return splashes.length; },
      ui: function () {
        return { selectOpen: selectOpen, uiSelectRect: uiSelectRect, uiCellRects: uiCellRects, uiBackRect: uiBackRect, uiBtnRect: uiBtnRect, uiStyleRects: uiStyleRects, orbStyle: orbStyle, themeKey: themeKey };
      }
    }
  };
}

module.exports = { createGame: createGame };
