  /* 外链直达 -----------------------------------------------------------------
   * 站点把帖子里的外链写成 /jump?to=<编码后的网址>，点击后先进「跳转提醒」页。
   * 指针移上、按下、聚焦或点击时换回真实网址，状态栏预览、右键复制和中键打开也随之正确。
   * 按需逐条处理，不扫描整页，续页和自动更新插入的新楼层同样生效。 */
  function directLinkTarget(link) {
    if (!link || !/^https?:$/.test(link.protocol) || !/^\/jump\/?$/.test(link.pathname)) return '';
    if (link.origin !== location.origin && !['nodeseek.com', 'www.nodeseek.com'].includes(link.hostname)) return '';
    try {
      const target = new URL(new URLSearchParams(link.search).get('to') || '');
      // 只放行网页地址；javascript: 等其它协议仍交给站点的提醒页
      return /^https?:$/.test(target.protocol) ? target.href : '';
    } catch (_) { return ''; }
  }

  function installDirectLinks() {
    const restore = event => {
      const link = event.target?.closest?.('a[href*="/jump"]');
      const target = link && featureEnabled('directLinks') ? directLinkTarget(link) : '';
      if (!target) return;
      link.href = target;
      if (!link.target) link.target = '_blank';
      // 站点原来经由跳转页打开，目标网站看不到来自哪个帖子，这里保持一致
      link.rel = 'noopener noreferrer';
    };
    for (const type of ['pointerover', 'pointerdown', 'focusin', 'click']) window.addEventListener(type, restore, { capture: true, passive: true });
  }
