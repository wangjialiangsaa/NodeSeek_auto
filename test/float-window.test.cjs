const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const row=(href,text)=>`<div><a href="${href}"><svg class="iconpark-icon"></svg> <span>${text}</span></a></div>`;
const page=`<ul class="post-list"><li class="post-list-item"><a href="/space/9"><img class="avatar-normal" data-uid="9"></a><div class="post-title"><a href="/post-77-1">出 香港 小鸡</a></div><a class="author" href="/space/9">Bob</a><a class="category" href="/categories/daily">日常</a></li></ul>
<div id="nsk-right-panel-container"><div class="user-card"><div class="user-head"><span title="签到"><svg></svg></span><a id="logout" href="/api/account/signOut">x</a><a id="transfer" href="javascript:void(0)">x</a></div><div class="user-stat"><div class="stat-block">${row('/progress','等级 Lv 6')}${row('/notification','通知 ')}</div><div class="stat-block">${row('/space/7#discussions','主题帖 181')}</div></div></div><a id="new" href="/new-discussion">发帖</a></div>`;

async function setup(t,file,{flags={},width=1200,motion=false,storage={}}={}) {
  const dom=new JSDOM(`<html><head></head><body>${page}</body></html>`,{url:'https://www.nodeseek.com/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,d=w.document,observers=[],NativeObserver=w.MutationObserver;
  w.innerWidth=width;w.innerHeight=900;
  w.MutationObserver=class extends NativeObserver{constructor(callback){super(callback);observers.push(this);}};
  t.after(()=>{w.__nodeSeekAuthorInfo__?.disconnect();observers.forEach(o=>o.disconnect());w.close();});
  const saved=new Map(Object.entries({'nsit-auto-settings-v1':{dailyCheckin:false},...storage}));
  w.GM_getValue=(key,fallback)=>saved.has(key)?saved.get(key):fallback;
  w.GM_setValue=(key,value)=>saved.set(key,value);
  w.GM_registerMenuCommand=()=>{};
  w.GM_addStyle=css=>{const s=d.createElement('style');s.textContent=css;d.head.append(s);return s;};
  w.GM_xmlhttpRequest=()=>({abort(){}});
  w.fetch=async()=>({ok:false,status:503,json:async()=>({})});
  w.scrollTo=()=>{};w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  w.PointerEvent=class extends w.MouseEvent{constructor(type,init){super(type,init);this.pointerId=init.pointerId||1;}};
  w.__config__={user:{member_id:7,unViewedCount:{all:0}}};
  w.localStorage.setItem('nsit-feature-flags-v1',JSON.stringify(flags));
  const animations=[];
  if(motion)w.Element.prototype.animate=function(frames){const a={target:this,frames,cancelled:false,cancel(){this.cancelled=true;}};animations.push(a);return a;};
  w.eval(fs.readFileSync(path.join(__dirname,'..',file),'utf8'));
  await pause(150);
  // 返回 true 表示脚本接管了点击（没有整页跳转）
  const click=(node,init={})=>{const event=new w.MouseEvent('click',{bubbles:true,cancelable:true,button:0,...init});d.addEventListener('click',e=>{click.taken=e.defaultPrevented;e.preventDefault();},{once:true});click.taken=null;node.dispatchEvent(event);return click.taken??event.defaultPrevented;};
  return {w,d,saved,animations,click,host:()=>d.querySelector('[data-nsit-float-page]'),pages:()=>[...d.querySelectorAll('[data-nsit-float-page]')].map(n=>new URL(n.dataset.nsitFloatPage).pathname)};
}

for(const file of ['NodeSeek Issue Templates.user.js','NodeSeek Issue Templates.min.user.js']) {
  test(`${file}: posts, stat rows, check-in and new post open in a floating window that closes on outside click`,async t=>{
    const {d,click,host,pages}=await setup(t,file);
    for(const [selector,target] of [['.post-title a','/post-77-1'],['.author','/space/9'],['.user-stat a[href="/progress"]','/progress'],['[data-nsit-notify-entry="message"] a','/notification'],['.user-head [title="签到"] svg','/board'],['#new','/new-discussion']]) {
      click(d.querySelector(selector));
      assert.deepEqual(pages(),[target],selector);
      assert.ok(host().querySelector('iframe').src.includes(target));
      host().querySelector('.nsit-float-bar strong').click();
      assert.ok(host(),'clicking inside keeps it open');
      host().click();
      assert.equal(host(),null,'clicking outside closes it');
    }
  });

  test(`${file}: other links, modified clicks, narrow screens and the disabled flag keep native navigation`,async t=>{
    const a=await setup(t,file);
    for(const selector of ['.category','.avatar-normal','#logout','#transfer']){a.click(a.d.querySelector(selector));assert.equal(a.host(),null,selector);}
    assert.equal(a.click(a.d.querySelector('.post-title a'),{ctrlKey:true}),false);assert.equal(a.host(),null);
    for(const options of [{width:390},{flags:{floatWindow:false}}]) {
      const b=await setup(t,file,options);
      assert.equal(b.click(b.d.querySelector('.post-title a')),false);assert.equal(b.host(),null);
    }
  });

  test(`${file}: an unsent draft survives closing the window`,async t=>{
    const {w,d,click,host}=await setup(t,file);
    const link=d.querySelector('.post-title a');click(link);
    const frame=host().querySelector('iframe');
    const inner=new JSDOM('<div class="message-input"><textarea></textarea></div>',{url:'https://www.nodeseek.com/post-77-1'});
    Object.defineProperty(frame,'contentDocument',{get:()=>inner.window.document});
    Object.defineProperty(frame,'contentWindow',{get:()=>inner.window});
    inner.window.document.querySelector('textarea').value='写了一半';
    host().click();
    assert.equal(host().hidden,true);
    click(link);
    assert.equal(host().hidden,false);assert.equal(host().querySelector('iframe'),frame);
    inner.window.document.querySelector('textarea').value='';
    host().click();
    assert.equal(host(),null);
    void w;
  });

  test(`${file}: dragging an edge resizes, is remembered, and releasing outside does not close`,async t=>{
    const {w,d,saved,click,host}=await setup(t,file);
    click(d.querySelector('.post-title a'));
    const panel=host().querySelector('.nsit-float-window');
    panel.getBoundingClientRect=()=>({left:100,top:50,width:800,height:600,right:900,bottom:650});
    const grip=host().querySelector('[data-edge="se"]');
    const pointer=(type,x,y)=>grip.dispatchEvent(new w.PointerEvent(type,{bubbles:true,cancelable:true,button:0,clientX:x,clientY:y}));
    pointer('pointerdown',900,650);pointer('pointermove',1000,700);pointer('pointerup',1000,700);
    host().click();
    assert.ok(host(),'the click produced by the drag is ignored');
    assert.equal(panel.style.width,'900px');assert.equal(panel.style.height,'650px');
    assert.deepEqual(JSON.parse(JSON.stringify(saved.get('nsit-float-size-v1'))),{page:{width:900,height:650}});
    host().click();click(d.querySelector('.post-title a'));
    const again=host().querySelector('.nsit-float-window');
    assert.equal(again.style.width,'900px');assert.equal(again.style.margin,'','a reopened window is centred again');
  });

  test(`${file}: opening zooms from the clicked element, closing returns to it and can be reversed`,async t=>{
    const {d,click,host,animations}=await setup(t,file,{motion:true});
    const link=d.querySelector('.post-title a');
    link.getBoundingClientRect=()=>({left:100,top:200,width:200,height:20,right:300,bottom:220});
    click(link);
    const opening=animations.find(a=>a.target.matches('.nsit-float-window'));
    assert.match(opening.frames[0].transform,/^translate\(200\.00px,210\.00px\)/);
    assert.equal(opening.frames.at(-1).transform,'translate(0.00px,0.00px) scale(1.0000)');
    assert.equal(host().querySelector('.nsit-float-grips').hidden,true);
    opening.onfinish();
    assert.equal(host().querySelector('.nsit-float-grips').hidden,false);
    host().click();
    const closing=animations.filter(a=>a.target.matches('.nsit-float-window')).at(-1);
    assert.match(closing.frames.at(-1).transform,/^translate\(200\.00px,210\.00px\)/);
    assert.ok(host()&&!host().hidden,'stays until the animation ends');
    closing.onfinish();
    assert.equal(host(),null);
  });

  test(`${file}: settings panels share the window behaviour`,async t=>{
    const {d,click,animations}=await setup(t,file,{motion:true});
    const finish=()=>animations.splice(0).forEach(a=>{if(!a.cancelled)a.onfinish?.();});
    const cases=[
      ['[data-nsit-post-filter-trigger]',()=>d.querySelector('[data-nsit-post-filter-panel]'),n=>n.classList.contains('is-open'),()=>d.querySelector('body>.nsit-float-scrim')],
      ['[data-nsit-automation-trigger]',()=>d.querySelector('[data-nsit-auto-dialog]'),n=>!n.hidden,n=>n],
      ['[data-nsit-background-trigger]',()=>d.querySelector('[data-nsit-background-dialog]'),n=>!n.hidden,n=>n],
    ];
    for(const [trigger,node,open,outside] of cases) {
      for(let round=0;round<2;round++) {
        click(d.querySelector(trigger));
        assert.ok(open(node()),trigger);assert.ok(animations.length);finish();
        outside(node()).click();
        assert.ok(open(node()),'visible while shrinking');finish();
        assert.equal(open(node()),false,trigger);
      }
      assert.equal(d.querySelectorAll('body>.nsit-float-scrim,body>.nsit-float-grips').length,0);
    }
  });
}
