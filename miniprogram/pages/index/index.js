const { createGame } = require('./game.js');

Page({
  data: {},

  onReady() {
    // 真机外放偏小：别让系统静音开关/听筒路由把声音压掉（老基础库不支持就忽略）
    try {
      if (wx.setInnerAudioOption) {
        wx.setInnerAudioOption({ obeyMuteSwitch: false, mixWithOther: true });
      }
    } catch (e) {}
    this.initGame();
  },

  onShow() {
    if (this.game && this._inited) {
      this.game.resumeAudio();
      this.game.startFrame();
    }
  },

  onHide() {
    if (this.game) this.game.stopFrame();
  },

  onUnload() {
    if (this.game) this.game.stopFrame();
  },

  initGame() {
    if (this._inited) return;
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    const dpr = info.pixelRatio || 2;
    wx.createSelectorQuery()
      .select('#gameCanvas')
      .fields({ node: true, size: true, rect: true })
      .exec((res) => {
        const r = res && res[0];
        if (!r || !r.node) return;
        const canvas = r.node;
        const ctx = canvas.getContext('2d');
        this.canvasLeft = r.left || 0;
        this.canvasTop = r.top || 0;
        // 界面全部画在 canvas 上，onHud 只留一个空回调占位
        try {
          const game = createGame({ canvas: canvas, ctx: ctx, onHud: function () {} });
          this.game = game;
          this._inited = true;
          game.resize(r.width, r.height, dpr);
          game.startFrame();
        } catch (err) {
          // 初始化失败时把错误画在画布上，便于定位
          try {
            if (ctx.setTransform) ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.fillStyle = '#2a0d12';
            ctx.fillRect(0, 0, canvas.width || 400, canvas.height || 700);
            ctx.fillStyle = '#ffb3b3';
            ctx.font = 'bold 16px sans-serif';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText('初始化出错：', 12, 40);
            const msg = String((err && (err.stack || err.message)) || err);
            (msg.match(/.{1,26}/g) || [msg]).slice(0, 24).forEach((ln, i) => ctx.fillText(ln, 12, 70 + i * 22));
          } catch (e2) {}
        }
      });
  },

  // 触点 -> canvas 内坐标（canvas 从导航栏下方开始，要减掉 left/top）
  _point(e) {
    const t = e.touches && e.touches[0];
    if (!t) return null;
    return { x: t.clientX - (this.canvasLeft || 0), y: t.clientY - (this.canvasTop || 0) };
  },

  onTouchStart(e) {
    if (!this.game) return;
    const p = this._point(e);
    if (p) this.game.pointerDown(p.x, p.y);
  },

  onTouchMove(e) {
    if (!this.game) return;
    const p = this._point(e);
    if (p) this.game.pointerMove(p.x, p.y);
  },

  onTouchEnd(e) {
    if (this.game) this.game.pointerUp(0, 0);
  },
});
