const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const row=(href,text,extra='')=>`<div data-v-native><a data-v-native href="${href}"><svg data-v-native class="iconpark-icon"></svg> <span data-v-native>${text}</span>${extra}</a></div>`;

async function setup(t,file,{flags={},notice=true,counts={all:3,atMe:2,reply:0,message:1}}={}) {
  const left=row('/progress','等级 Lv 6')+(notice?row('/notification','通知 ',`<span data-v-native class="notify-count">${counts.all}</span>`):'');
  const dom=new JSDOM(`<html><head></head><body><aside id="nsk-right-panel-container"><div class="user-card"><div class="user-stat"><div class="stat-block">${left}</div><div class="stat-block">${row('/space/7#discussions','主题帖 181')}${row('/collection','收藏 63')}</div></div></div></aside></body></html>`,{url:'https://www.nodeseek.com/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,d=w.document,observers=[],requests=[],NativeObserver=w.MutationObserver;
  w.MutationObserver=class extends NativeObserver{constructor(callback){super(callback);observers.push(this);}};
  t.after(()=>{w.__nodeSeekAuthorInfo__?.disconnect();observers.forEach(o=>o.disconnect());w.close();});
  const storage=new Map([['nsit-auto-settings-v1',{dailyCheckin:false}]]);
  w.GM_getValue=(key,fallback)=>storage.has(key)?storage.get(key):fallback;
  w.GM_setValue=(key,value)=>storage.set(key,value);
  w.GM_registerMenuCommand=()=>{};
  w.GM_addStyle=css=>{const s=d.createElement('style');s.textContent=css;d.head.append(s);return s;};
  w.GM_xmlhttpRequest=options=>{queueMicrotask(()=>options.onerror?.({status:503}));return {abort(){}};};
  w.fetch=async url=>{requests.push(String(url));return {ok:false,status:503,json:async()=>({})};};
  w.scrollTo=()=>{};w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  w.__config__={user:{member_id:7,unViewedCount:counts}};
  w.localStorage.setItem('nsit-feature-flags-v1',JSON.stringify(flags));
  w.eval(fs.readFileSync(path.join(__dirname,'..',file),'utf8'));
  await pause(150);
  const entry=key=>d.querySelector(`[data-nsit-notify-entry="${key}"]`);
  return {w,d,requests,entry,badge:key=>entry(key).querySelector('[data-nsit-notify-count]')};
}

for(const file of ['NodeSeek Issue Templates.user.js','NodeSeek Issue Templates.min.user.js']) {
  test(`${file}: notification shortcuts link to the three tabs with native styling and unread counts`,async t=>{
    const {d,entry,badge,requests}=await setup(t,file);
    const expected={atMe:['@我 2','/notification#/atMe'],reply:['回复主题 0','/notification#/reply'],message:['私信 1','/notification#/message?mode=list']};
    for(const [key,[text,href]] of Object.entries(expected)) {
      const link=entry(key).querySelector('a');
      assert.equal(link.textContent.trim().replace(/\s+/g,' '),text);
      assert.equal(link.getAttribute('href'),href);
      assert.equal(link.hasAttribute('role'),false,'a plain link, so middle click opens a new tab');
      assert.ok(link.hasAttribute('data-v-native')&&badge(key).hasAttribute('data-v-native'),'inherits the scoped site styles');
      assert.ok(link.querySelector('svg.iconpark-icon path'));
    }
    assert.ok(badge('atMe').classList.contains('notify-count'));
    assert.equal(badge('reply').classList.contains('notify-count'),false);
    const labels=[...d.querySelectorAll('.stat-block')].map(block=>[...block.children].map(node=>node.textContent.trim().replace(/[\s\d]+$/,'')));
    assert.deepEqual(labels,[['等级 Lv','通知','抽奖','过滤','外观','回复主题'],['主题帖','收藏','中奖','自动化','@我','私信']]);
    assert.equal(requests.some(url=>url.includes('/api/notification')),false,'no extra requests');
  });

  test(`${file}: notification shortcuts follow the site's own count and settle without a render loop`,async t=>{
    const {w,d,badge}=await setup(t,file);
    w.meCard={user:{unViewedCount:{all:2,atMe:1,reply:0,message:1}}};
    d.querySelector('a[href="/notification"] .notify-count').firstChild.data='2';
    await pause(50);
    assert.equal(badge('atMe').textContent,'1');
    let changes=0;
    const watcher=new w.MutationObserver(records=>{changes+=records.length;});
    watcher.observe(d.querySelector('.user-stat'),{childList:true,subtree:true,attributes:true,characterData:true});
    d.body.append(d.createElement('i'));
    await pause(300);
    assert.equal(changes,0);
  });

  test(`${file}: notification shortcuts stay off other users' cards and obey the feature flag`,async t=>{
    assert.equal((await setup(t,file,{notice:false})).d.querySelector('[data-nsit-notify-entry]'),null);
    assert.equal((await setup(t,file,{flags:{notifyShortcuts:false}})).d.querySelector('[data-nsit-notify-entry]'),null);
  });
}
