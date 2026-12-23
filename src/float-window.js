  /* 悬浮窗 -------------------------------------------------------------------
   * 点击帖子标题、个人统计栏的条目或设置入口，窗口从点击处放大到页面正中；点窗口外面缩回原处。
   * - 站点页面（帖子、通知、收藏……）放进同源 iframe；
   * - 脚本自己的设置弹窗（过滤、自动化、外观、抽奖、中奖）沿用原 DOM，只接管位置、大小和动画。
   * 动画只改 transform / opacity，由合成线程执行，框内页面加载时也不掉帧。 */
  const FLOAT_SIZE_KEY = 'nsit-float-size-v1';
  const FLOAT_MIN_WIDTH = 320;
  const FLOAT_MIN_HEIGHT = 220;
  const FLOAT_EDGE = 8;
  // 窄屏上窗口几乎占满屏幕，没有「外面」可点，页面链接保持原来的跳转方式
  const FLOAT_PAGE_MIN_VIEWPORT = 700;
  const FLOAT_OPEN_MS = 460;
  const FLOAT_CLOSE_MS = 360;
  const floatRecords = new Map();
  let floatLastTrigger = null;
  let floatPressedPanel = null;
  let floatStylesReady = false;

  function ensureFloatStyles() {
    if (floatStylesReady) return;
    floatStylesReady = true;
    injectBaseStyles();
    injectStyles(`
      .nsit-float-panel{position:fixed!important;inset:0!important;margin:auto!important;height:fit-content;transform-origin:50% 50%}
      .nsit-float-host{background:transparent!important}
      .nsit-float-host.is-closing,.nsit-float-host.is-closing *{pointer-events:none!important}
      .nsit-float-scrim{position:fixed;inset:0;background:rgba(0,0,0,.32)}
      .nsit-float-host>.nsit-float-scrim{pointer-events:none}
      .nsit-float-scrim.is-closing{pointer-events:none}
      .nsit-float-grips{position:fixed;z-index:2147483647;pointer-events:none}
      .nsit-float-grips[hidden]{display:none}
      .nsit-float-grips>i{position:absolute;pointer-events:auto;touch-action:none}
      .nsit-float-grips>[data-edge="n"],.nsit-float-grips>[data-edge="s"]{left:10px;right:10px;height:8px;cursor:ns-resize}
      .nsit-float-grips>[data-edge="e"],.nsit-float-grips>[data-edge="w"]{top:10px;bottom:10px;width:8px;cursor:ew-resize}
      .nsit-float-grips>[data-edge*="n"]{top:-6px}.nsit-float-grips>[data-edge*="s"]{bottom:-6px}
      .nsit-float-grips>[data-edge*="w"]{left:-6px}.nsit-float-grips>[data-edge*="e"]{right:-6px}
      .nsit-float-grips>[data-edge="n"],.nsit-float-grips>[data-edge="s"]{left:10px;right:10px}
      .nsit-float-grips>[data-edge="nw"],.nsit-float-grips>[data-edge="se"],.nsit-float-grips>[data-edge="ne"],.nsit-float-grips>[data-edge="sw"]{width:16px;height:16px}
      .nsit-float-grips>[data-edge="nw"],.nsit-float-grips>[data-edge="se"]{cursor:nwse-resize}
      .nsit-float-grips>[data-edge="ne"],.nsit-float-grips>[data-edge="sw"]{cursor:nesw-resize}
      .nsit-float-bar,.nsit-float-panel>:is(header,.nsit-lucky-head,.nsit-filter-panel-head){touch-action:none;user-select:none;-webkit-user-select:none}
      .nsit-float-page{position:fixed;z-index:2147482000;inset:0}
      .nsit-float-page[hidden]{display:none}
      .nsit-float-window{box-sizing:border-box;display:flex;flex-direction:column;width:min(1000px,calc(100vw - 64px));height:86vh;height:86dvh;overflow:hidden;border:1px solid var(--nsit-line-strong);border-radius:12px;outline:0;background:var(--nsit-surface);color:var(--nsit-ink);font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-shadow:0 24px 70px rgba(0,0,0,.42)}
      .nsit-float-bar{display:flex;flex:none;align-items:center;gap:8px;height:38px;padding:0 12px;border-bottom:1px solid var(--nsit-line);background:var(--nsit-sunken)}
      .nsit-float-bar button{display:grid;place-items:center;flex:none;width:13px;height:13px;margin:0;padding:0;border:0;border-radius:50%;color:transparent;font:700 10px/1 -apple-system,"Segoe UI",sans-serif;cursor:pointer}
      .nsit-float-bar:hover button,.nsit-float-bar button:focus-visible{color:rgba(0,0,0,.6)}
      .nsit-float-bar [data-nsit-float-close]{background:#ff5f57}
      .nsit-float-bar [data-nsit-float-zoom]{background:#28c840}
      .nsit-float-bar strong{flex:1;min-width:0;overflow:hidden;color:var(--nsit-ink);font-weight:600;text-align:center;text-overflow:ellipsis;white-space:nowrap}
      .nsit-float-bar a{flex:none;color:var(--nsit-muted);font-size:12px;text-decoration:none}
      .nsit-float-bar a:hover{color:var(--nsit-ink);text-decoration:underline}
      .nsit-float-body{position:relative;flex:1;min-height:0}
      .nsit-float-body iframe{position:absolute;inset:0;width:100%;height:100%;border:0;background:transparent;opacity:0;transition:opacity .18s}
      .nsit-float-body.is-ready iframe{opacity:1}
      .nsit-float-body::before{content:"";position:absolute;top:calc(50% - 13px);left:calc(50% - 13px);width:26px;height:26px;box-sizing:border-box;border:3px solid var(--nsit-line-strong);border-top-color:var(--nsit-accent);border-radius:50%;animation:nsit-float-spin .8s linear infinite}
      .nsit-float-body.is-ready::before{display:none}
      .nsit-float-gesture iframe{pointer-events:none!important}
      .nsit-float-gesture body,.nsit-float-grips{user-select:none!important;-webkit-user-select:none!important}
      @keyframes nsit-float-spin{to{transform:rotate(1turn)}}
    `);
  }

  // 位置与大小 ---------------------------------------------------------------

  function floatSizes() {
    const saved = autoTaskRead(FLOAT_SIZE_KEY, {});
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  }

  function floatSetStyle(panel, values) {
    for (const [name, value] of Object.entries(values)) {
      if (value === null) panel.style.removeProperty(name);
      else panel.style.setProperty(name, value, 'important');
    }
  }

  function floatClampSize(width, height) {
    return {
      width: Math.max(Math.min(FLOAT_MIN_WIDTH, innerWidth - FLOAT_EDGE * 2), Math.min(width, innerWidth - FLOAT_EDGE * 2)),
      height: Math.max(Math.min(FLOAT_MIN_HEIGHT, innerHeight - FLOAT_EDGE * 2), Math.min(height, innerHeight - FLOAT_EDGE * 2)),
    };
  }

  // 居中靠 inset:0 + margin:auto，内容增减或浏览器窗口变化时自动保持在正中；
  // 只有用户拖过之后才改用明确的坐标。
  function floatCenter(panel, key) {
    const size = floatSizes()[key];
    floatSetStyle(panel, { inset: null, margin: null });
    if (Number(size?.width) > 0 && Number(size?.height) > 0) {
      const { width, height } = floatClampSize(Number(size.width), Number(size.height));
      floatSetStyle(panel, { width: `${width}px`, height: `${height}px`, 'max-width': 'none', 'max-height': 'none' });
    } else floatSetStyle(panel, { width: null, height: null, 'max-width': null, 'max-height': null });
  }

  function floatPlace(panel, rect) {
    floatSetStyle(panel, {
      inset: `${Math.round(rect.top)}px auto auto ${Math.round(rect.left)}px`, margin: '0',
      width: `${Math.round(rect.width)}px`, height: `${Math.round(rect.height)}px`, 'max-width': 'none', 'max-height': 'none',
    });
  }

  function syncFloatGrips(record) {
    if (!record.grips || record.grips.hidden) return;
    const box = record.panel.getBoundingClientRect();
    Object.assign(record.grips.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  }

  function floatResizeRect(start, edge, dx, dy) {
    const rect = { ...start };
    if (edge === 'move') {
      // 标题栏至少留一截在屏幕里，免得拖丢
      rect.left = Math.min(innerWidth - 80, Math.max(80 - start.width, start.left + dx));
      rect.top = Math.min(innerHeight - 40, Math.max(0, start.top + dy));
      return rect;
    }
    const minWidth = Math.min(FLOAT_MIN_WIDTH, start.width), minHeight = Math.min(FLOAT_MIN_HEIGHT, start.height);
    const right = start.left + start.width, bottom = start.top + start.height;
    if (edge.includes('e')) rect.width = Math.max(minWidth, Math.min(start.width + dx, innerWidth - start.left));
    if (edge.includes('s')) rect.height = Math.max(minHeight, Math.min(start.height + dy, innerHeight - start.top));
    if (edge.includes('w')) { rect.left = Math.min(right - minWidth, Math.max(0, start.left + dx)); rect.width = right - rect.left; }
    if (edge.includes('n')) { rect.top = Math.min(bottom - minHeight, Math.max(0, start.top + dy)); rect.height = bottom - rect.top; }
    return rect;
  }

  function startFloatGesture(record, edge, event) {
    if (event.button || record.closing) return;
    event.preventDefault();
    stopFloatAnimation(record);
    const handle = event.currentTarget, box = record.panel.getBoundingClientRect();
    const start = { left: box.left, top: box.top, width: box.width, height: box.height };
    const x = event.clientX, y = event.clientY;
    let next = null, frame = 0;
    const apply = () => { frame = 0; floatPlace(record.panel, next); syncFloatGrips(record); };
    const move = moveEvent => {
      if (moveEvent.pointerId !== event.pointerId) return;
      const dx = moveEvent.clientX - x, dy = moveEvent.clientY - y;
      if (!next && !dx && !dy) return;
      next = floatResizeRect(start, edge, dx, dy);
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const end = endEvent => {
      if (endEvent.pointerId !== event.pointerId) return;
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      document.documentElement.classList.remove('nsit-float-gesture');
      if (!next) return;
      cancelAnimationFrame(frame); apply();
      record.zoomed = null;
      if (edge !== 'move') {
        try { autoTaskWrite(FLOAT_SIZE_KEY, { ...floatSizes(), [record.key]: { width: Math.round(next.width), height: Math.round(next.height) } }); } catch (_) { /* 存储不可用时仅本次生效 */ }
      }
    };
    // iframe 会吞掉鼠标事件，拖动期间关掉它的命中
    document.documentElement.classList.add('nsit-float-gesture');
    handle.setPointerCapture?.(event.pointerId);
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  // 动画 ---------------------------------------------------------------------

  function floatMotionAllowed(panel) {
    return typeof panel.animate === 'function' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  // 临界阻尼弹簧：起步柔和、收尾绵长、不回弹，和 macOS 窗口动画的手感一致
  function floatSpring(t, stiffness = 8.5) {
    const at = value => 1 - (1 + stiffness * value) * Math.exp(-stiffness * value);
    return at(t) / at(1);
  }

  // 弹簧曲线采样成关键帧，横向略快于纵向，轨迹带一点弧度
  function floatKeyframes(from, to, closing) {
    const frames = [], steps = 36, mix = (a, b, p) => a + (b - a) * p;
    for (let index = 0; index <= steps; index += 1) {
      const t = index / steps, p = floatSpring(t), across = floatSpring(t, 10.5);
      const fade = closing ? Math.max(0, (p - .45) / .55) : Math.min(1, p / .4);
      frames.push({
        offset: t,
        transform: `translate(${mix(from.x, to.x, across).toFixed(2)}px,${mix(from.y, to.y, p).toFixed(2)}px) scale(${mix(from.scale, to.scale, p).toFixed(4)})`,
        opacity: Number(mix(from.opacity, to.opacity, fade).toFixed(3)),
      });
    }
    return frames;
  }

  // 正在播放的动画停在哪一帧，就从哪一帧接着反向，快速点开又关掉不会跳
  function currentFloatState(record) {
    const style = getComputedStyle(record.panel);
    const state = { x: 0, y: 0, scale: 1, opacity: Number(style.opacity) };
    if (style.transform && style.transform !== 'none' && typeof DOMMatrixReadOnly === 'function') {
      const matrix = new DOMMatrixReadOnly(style.transform);
      Object.assign(state, { x: matrix.e, y: matrix.f, scale: matrix.a });
    }
    return state;
  }

  function stopFloatAnimation(record) {
    clearTimeout(record.timer);
    record.animation?.cancel(); record.animation = null;
    record.scrimAnimation?.cancel(); record.scrimAnimation = null;
  }

  // 起点 / 终点：被点击的那一行。滚动过、被重新渲染或已移出屏幕时，改为原地淡出。
  function floatOriginState(record) {
    const panel = record.panel.getBoundingClientRect();
    const element = record.origin;
    const box = element?.isConnected ? element.getBoundingClientRect() : null;
    if (!box || !box.width || box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth) return { x: 0, y: 0, scale: .9, opacity: 0 };
    return {
      x: box.left + box.width / 2 - (panel.left + panel.width / 2),
      y: box.top + box.height / 2 - (panel.top + panel.height / 2),
      scale: Math.min(.4, Math.max(.05, box.width / panel.width)),
      opacity: 0,
    };
  }

  function playFloat(record, from, to, closing, done) {
    const duration = closing ? FLOAT_CLOSE_MS : FLOAT_OPEN_MS;
    const scrimFrom = record.scrimOpacity ?? (closing ? 1 : 0);
    record.animation = record.panel.animate(floatKeyframes(from, to, closing), { duration, easing: 'linear', fill: 'both' });
    record.scrimAnimation = record.scrim.animate([{ opacity: scrimFrom }, { opacity: closing ? 0 : 1 }], { duration: duration * .8, easing: 'ease-out', fill: 'both' });
    const animation = record.animation;
    let finished = false;
    const finish = () => {
      if (finished || record.animation !== animation) return;
      finished = true;
      done();
      stopFloatAnimation(record);
    };
    animation.onfinish = finish;
    // 页签在后台时 onfinish 可能一直不来
    record.timer = setTimeout(finish, duration + 200);
  }

  // 打开与关闭 ---------------------------------------------------------------

  function floatTrigger() {
    const recent = floatLastTrigger && Date.now() - floatLastTrigger.at < 1500 ? floatLastTrigger.element : null;
    return recent?.isConnected ? recent : null;
  }

  function createFloatRecord(panel, { key, close, handle }) {
    ensureFloatStyles();
    installFloatInput();
    // 弹窗自带全屏遮罩层时用它；过滤面板没有，单独补一层
    const host = panel.parentElement === document.body ? null : panel.parentElement;
    const scrim = document.createElement('div'); scrim.className = 'nsit-float-scrim';
    const grips = document.createElement('div'); grips.className = 'nsit-float-grips'; grips.hidden = true;
    grips.innerHTML = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'].map(edge => `<i data-edge="${edge}"></i>`).join('');
    const record = { panel, key, close, host, scrim, grips, open: false, closing: false, origin: null, animation: null };
    panel.classList.add('nsit-float-panel');
    if (host) { host.classList.add('nsit-float-host'); host.prepend(scrim); host.append(grips); }
    else { scrim.style.zIndex = '2147483646'; scrim.addEventListener('click', () => record.close()); }
    grips.querySelectorAll('i').forEach(grip => grip.addEventListener('pointerdown', event => startFloatGesture(record, grip.dataset.edge, event)));
    // 过滤面板每次操作都会重画标题栏，所以委托在面板上
    panel.addEventListener('pointerdown', event => {
      if (event.target.closest(handle) && !event.target.closest('button,a,input,select,textarea')) startFloatGesture(record, 'move', event);
    });
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (record.open) syncFloatGrips(record); }).observe(panel);
    floatRecords.set(panel, record);
    return record;
  }

  // 调用前面板必须已经显示。close 是面板自己的关闭函数，点遮罩或按 Esc 时用。
  function floatOpen(panel, options) {
    let record = floatRecords.get(panel);
    if (!record) record = createFloatRecord(panel, options);
    if (record.open && !record.closing) return;
    const resumed = record.closing ? currentFloatState(record) : null;
    record.scrimOpacity = record.closing ? Number(getComputedStyle(record.scrim).opacity) : 0;
    stopFloatAnimation(record);
    record.open = true; record.closing = false;
    record.host?.classList.remove('is-closing'); record.scrim.classList.remove('is-closing');
    if (!record.host) { panel.before(record.scrim); panel.after(record.grips); }
    if (!resumed) { record.origin = options.origin || floatTrigger(); record.zoomed = null; floatCenter(panel, record.key); }
    const settle = () => { record.grips.hidden = false; syncFloatGrips(record); };
    if (!floatMotionAllowed(panel)) { settle(); return; }
    record.grips.hidden = true;
    playFloat(record, resumed || floatOriginState(record), { x: 0, y: 0, scale: 1, opacity: 1 }, false, settle);
  }

  // hide 是真正的隐藏动作，动画播完才执行；不支持动画或用户要求减少动态效果时立即执行。
  function floatClose(panel, hide) {
    const record = floatRecords.get(panel);
    if (!record?.open) { hide(); return; }
    if (record.closing) return;
    const from = record.animation ? currentFloatState(record) : { x: 0, y: 0, scale: 1, opacity: 1 };
    record.scrimOpacity = record.animation ? Number(getComputedStyle(record.scrim).opacity) : 1;
    stopFloatAnimation(record);
    record.closing = true; record.grips.hidden = true;
    record.host?.classList.add('is-closing'); record.scrim.classList.add('is-closing');
    const done = () => {
      record.open = false; record.closing = false;
      hide();
      record.host?.classList.remove('is-closing'); record.scrim.classList.remove('is-closing');
      if (!record.host) { record.scrim.remove(); record.grips.remove(); }
    };
    if (!floatMotionAllowed(panel)) { done(); return; }
    playFloat(record, from, floatOriginState(record), true, done);
  }

  function installFloatInput() {
    const root = document.documentElement;
    if (root.dataset.nsitFloatInput) return;
    root.dataset.nsitFloatInput = '';
    const panelOf = target => target?.closest?.('.nsit-float-panel,.nsit-float-grips') || null;
    window.addEventListener('pointerdown', event => { floatPressedPanel = panelOf(event.target); }, true);
    // 在窗口里按下、拖到外面才松手（选中文字、调整大小）不算点击外面
    window.addEventListener('click', event => {
      const pressed = floatPressedPanel; floatPressedPanel = null;
      if (pressed && !panelOf(event.target)) { event.stopPropagation(); event.preventDefault(); }
    }, true);
    window.addEventListener('resize', () => {
      for (const record of floatRecords.values()) {
        if (!record.open || record.closing) continue;
        const box = record.panel.getBoundingClientRect();
        if (box.right > innerWidth || box.bottom > innerHeight) floatCenter(record.panel, record.key);
        syncFloatGrips(record);
      }
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // 自带遮罩层的设置弹窗自己处理 Esc
      const record = [...floatRecords.values()].filter(item => item.open && !item.closing).at(-1);
      if (record && (!record.host || record.host.matches('.nsit-float-page'))) { event.preventDefault(); record.close(); }
    });
  }

  // 站点页面窗口 -------------------------------------------------------------

  // 当前页面是不是显示在悬浮窗的 iframe 里
  function insideFloatWindow() {
    try { return Boolean(window.frameElement?.hasAttribute('data-nsit-float-frame')); } catch (_) { return false; }
  }

  // 框内只留正文：顶栏、分类栏、个人栏和页脚外层已经有了
  function embedFloatPage(doc) {
    if (!doc?.documentElement || doc.documentElement.dataset.nsitEmbedded !== undefined) return;
    doc.documentElement.dataset.nsitEmbedded = '';
    const style = doc.createElement('style');
    style.textContent = `
      html[data-nsit-embedded]{overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:rgba(128,128,128,.55) transparent}
      html[data-nsit-embedded] :is(body>header,body>footer,#nsk-left-panel-container,#nsk-right-panel-container,#fast-nav-button-group){display:none!important}
      html[data-nsit-embedded] #nsk-frame{margin-top:0!important}
      html[data-nsit-embedded] #nsk-body{width:auto!important;max-width:none!important;margin:0!important;padding:18px 22px!important;border-radius:0!important;min-height:100vh;box-sizing:border-box}
      html[data-nsit-embedded] #nsk-body-left{min-width:0;padding:0!important}`;
    (doc.head || doc.documentElement).append(style);
    // 站外链接大多禁止内嵌，统一开新标签页
    doc.addEventListener('click', event => {
      const link = event.target.closest?.('a[href]');
      if (!link || !/^https?:$/.test(link.protocol)) return;
      if (link.origin !== location.origin || /^\/jump\b/.test(link.pathname)) { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
    }, true);
    doc.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.target.closest?.('input,textarea,select,[contenteditable],.CodeMirror')) return;
      if ([...doc.querySelectorAll('[role="dialog"],[popover]')].some(node => node.getClientRects().length)) return;
      const frame = doc.defaultView?.frameElement;
      frame?.dispatchEvent(new CustomEvent('nsit:float-escape', { bubbles: true }));
    });
  }

  // 关掉窗口时还有没发出去的内容，就把窗口藏起来而不是销毁，再点同一条时原样恢复
  function floatFrameHasDraft(frame) {
    try {
      const doc = frame.contentDocument;
      if (!/^\/(?:post-|notification|new-discussion)/.test(frame.contentWindow.location.pathname)) return false;
      if ([...doc.querySelectorAll('.CodeMirror')].some(node => String(node.CodeMirror?.getValue?.() || '').trim())) return true;
      return [...doc.querySelectorAll('.message-input textarea,.md-editor textarea,.md-editor input[type="text"],#mde-title')].some(node => !node.closest('.CodeMirror') && node.value.trim());
    } catch (_) { return false; }
  }

  // 在窗口里看过通知后，把框内已更新的未读数带回外层，不额外请求接口
  function syncFloatUnread(frame) {
    try {
      const inner = frame.contentWindow.wrappedJSObject || frame.contentWindow;
      const isNotification = /^\/notification/.test(inner.location.pathname);
      const counts = (isNotification ? inner.__config__?.user : inner.meCard?.user || inner.__config__?.user)?.unViewedCount;
      const user = (typeof unsafeWindow === 'undefined' ? window : unsafeWindow).meCard?.user;
      if (counts && user && JSON.stringify(counts) !== JSON.stringify(user.unViewedCount)) user.unViewedCount = JSON.parse(JSON.stringify(counts));
    } catch (_) { /* 框内页面没加载完或不可读时保持原样 */ }
  }

  function toggleFloatZoom(record) {
    if (record.closing) return;
    stopFloatAnimation(record);
    const before = record.panel.getBoundingClientRect();
    if (record.zoomed) { const rect = record.zoomed; record.zoomed = null; floatPlace(record.panel, rect); }
    else {
      record.zoomed = { left: before.left, top: before.top, width: before.width, height: before.height };
      floatPlace(record.panel, { left: FLOAT_EDGE, top: FLOAT_EDGE, width: innerWidth - FLOAT_EDGE * 2, height: innerHeight - FLOAT_EDGE * 2 });
    }
    record.grips.hidden = false; syncFloatGrips(record);
    if (!floatMotionAllowed(record.panel)) return;
    const after = record.panel.getBoundingClientRect();
    record.animation = record.panel.animate([
      { transform: `translate(${before.left + before.width / 2 - after.left - after.width / 2}px,${before.top + before.height / 2 - after.top - after.height / 2}px) scale(${before.width / after.width},${before.height / after.height})` },
      { transform: 'none' },
    ], { duration: 320, easing: 'cubic-bezier(.32,.72,0,1)' });
  }

  function openFloatPage(href, origin, title) {
    const url = new URL(href, location.href).href;
    let host = [...document.querySelectorAll('[data-nsit-float-page]')].find(node => node.dataset.nsitFloatPage === url);
    if (host) {
      host.hidden = false;
      floatOpen(host.querySelector('.nsit-float-window'), { origin });
      return;
    }
    ensureFloatStyles();
    host = document.createElement('div'); host.className = 'nsit-float-page'; host.dataset.nsitFloatPage = url;
    host.innerHTML = '<section class="nsit-float-window" role="dialog" aria-modal="true" tabindex="-1"><header class="nsit-float-bar"><button type="button" data-nsit-float-close aria-label="关闭窗口" title="关闭">×</button><button type="button" data-nsit-float-zoom aria-label="放大或还原窗口" title="放大 / 还原">+</button><strong></strong><a>在页面中打开</a></header><div class="nsit-float-body"><iframe data-nsit-float-frame></iframe></div></section>';
    const panel = host.querySelector('section'), body = host.querySelector('.nsit-float-body'), frame = host.querySelector('iframe');
    const label = host.querySelector('strong'), full = host.querySelector('.nsit-float-bar a');
    const setTitle = text => { label.textContent = text; panel.setAttribute('aria-label', text); frame.title = text; };
    setTitle(title || '正在打开…'); full.href = url;
    let poll = 0;
    // 不等图片等资源：框内 DOM 一就绪就精简布局并显示
    const watch = () => {
      clearInterval(poll);
      poll = setInterval(() => {
        if (!host.isConnected) { clearInterval(poll); return; }
        let doc = null;
        try { doc = frame.contentDocument; } catch (_) { /* 跳到了站外 */ }
        if (doc && doc.body && doc.URL !== 'about:blank' && doc.readyState !== 'loading') ready(doc);
      }, 50);
    };
    const ready = doc => {
      clearInterval(poll);
      if (doc) {
        embedFloatPage(doc);
        const text = doc.title.trim(); if (text) setTitle(text);
        full.href = doc.URL;
        doc.defaultView?.addEventListener('pagehide', () => { body.classList.remove('is-ready'); watch(); }, { once: true });
      }
      body.classList.add('is-ready');
    };
    frame.addEventListener('load', () => {
      let doc = null;
      try { doc = frame.contentDocument; } catch (_) { /* 跳到了站外 */ }
      if (doc?.URL === 'about:blank') return;
      if (!body.classList.contains('is-ready')) ready(doc);
    });
    // 单页路由（通知页切标签）不会触发 load，打开前再取一次当前地址
    full.addEventListener('click', () => { try { full.href = frame.contentWindow.location.href; } catch (_) { /* 用上次的地址 */ } });
    const close = () => {
      syncFloatUnread(frame);
      floatClose(panel, () => {
        const keep = floatFrameHasDraft(frame);
        host.hidden = true;
        if (!keep) { clearInterval(poll); floatRecords.delete(panel); host.remove(); }
        renderRepliedPostLabels();
      });
    };
    host.addEventListener('click', event => {
      if (event.target === host || event.target.closest('[data-nsit-float-close]')) close();
      else if (event.target.closest('[data-nsit-float-zoom]')) toggleFloatZoom(floatRecords.get(panel));
    });
    host.addEventListener('nsit:float-escape', close);
    host.querySelector('.nsit-float-bar').addEventListener('dblclick', event => { if (!event.target.closest('button,a')) toggleFloatZoom(floatRecords.get(panel)); });
    document.body.append(host);
    floatOpen(panel, { key: 'page', close, handle: '.nsit-float-bar', origin });
    panel.focus({ preventScroll: true });
    // 创建内嵌页会占住主线程几十毫秒：先让窗口动起来再加载，起步才不会顿
    const load = () => { if (host.isConnected) { frame.src = url; watch(); } };
    if (floatMotionAllowed(panel)) requestAnimationFrame(() => setTimeout(load, 60)); else load();
  }

  // 哪些链接用窗口打开：帖子列表里的帖子和用户名、个人栏里的条目、设置、签到和发帖。
  // 头像保留站点自己的用户名片，转账、登出等操作按钮不接管。
  function floatPageLink(target) {
    const link = target.closest?.('a[href]');
    if (link) {
      if (link.target === '_blank' || link.hasAttribute('download') || link.origin !== location.origin || link.getAttribute('href').startsWith('#')) return null;
      const inList = link.closest('.post-list .post-list-item') && !target.closest('.avatar-normal') && /^\/(?:post-\d|space\/\d)/.test(link.pathname);
      const sidebar = link.closest('#nsk-right-panel-container,.nsk-right-panel-container');
      const inCard = sidebar && link.closest('.user-card') && !link.pathname.startsWith('/api/');
      const newPost = sidebar && (link.pathname.startsWith('/new-discussion') || link.textContent.trim() === '发帖');
      return inList || inCard || newPost ? { href: link.href, origin: link, title: link.textContent.trim() || link.title } : null;
    }
    const checkin = target.closest?.('.user-card .user-head [title="签到"]');
    return checkin ? { href: '/board', origin: checkin, title: '签到' } : null;
  }

  function installFloatWindows() {
    if (insideFloatWindow()) { embedFloatPage(document); return; }
    try { if (window.top !== window.self) return; } catch (_) { return; }
    document.addEventListener('click', event => {
      const element = event.target.closest?.('a,button,[role="button"]');
      if (element && !element.closest('.nsit-float-panel')) floatLastTrigger = { element, at: Date.now() };
      if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
      if (!featureEnabled('floatWindow') || innerWidth < FLOAT_PAGE_MIN_VIEWPORT) return;
      const page = floatPageLink(event.target);
      if (!page) return;
      event.preventDefault();
      // 链接只需取消跳转，其它脚本的点击处理照常执行；签到图标是站点自己绑的跳转，要拦下来
      if (page.origin.localName !== 'a') event.stopPropagation();
      openFloatPage(page.href, page.origin, page.title);
    }, true);
  }
