const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const jump=url=>`/jump?to=${encodeURIComponent(url)}`;

async function setup(t,file,flags={}) {
  const dom=new JSDOM('<html><head></head><body><article class="post-content"></article></body></html>',{url:'https://www.nodeseek.com/post-1-1',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,d=w.document,observers=[],NativeObserver=w.MutationObserver;
  w.MutationObserver=class extends NativeObserver{constructor(callback){super(callback);observers.push(this);}};
  t.after(()=>{w.__nodeSeekAuthorInfo__?.disconnect();observers.forEach(o=>o.disconnect());w.close();});
  w.GM_getValue=(key,fallback)=>key==='nsit-auto-settings-v1'?{dailyCheckin:false}:fallback;
  w.GM_setValue=()=>{};w.GM_registerMenuCommand=()=>{};w.GM_addStyle=()=>{};w.GM_xmlhttpRequest=()=>({abort(){}});
  w.fetch=async()=>({ok:false,status:503,json:async()=>({}),text:async()=>''});
  w.scrollTo=()=>{};w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  w.localStorage.setItem('nsit-feature-flags-v1',JSON.stringify(flags));
  w.eval(fs.readFileSync(path.join(__dirname,'..',file),'utf8'));
  await pause(100);
  // 返回事件冒泡到页面时链接的最终状态，即浏览器将要打开的地址
  return (href,type='click',attrs='target="_blank"')=>{
    d.querySelector('.post-content').innerHTML=`<p><a href="${href.replace(/&/g,'&amp;')}" ${attrs}><b>x</b></a></p>`;
    const link=d.querySelector('.post-content a');let seen;
    d.addEventListener(type,event=>{seen=link.getAttribute('href');event.preventDefault();},{once:true});
    link.firstChild.dispatchEvent(new w.MouseEvent(type,{bubbles:true,cancelable:true}));
    return {href:seen,target:link.target,rel:link.rel};
  };
}

for(const file of ['NodeSeek Issue Templates.user.js','NodeSeek Issue Templates.min.user.js']) {
  test(`${file}: external links skip the jump page for click, hover, press and keyboard focus`,async t=>{
    const visit=await setup(t,file);
    const url='https://www.uhdnow.com/a%20b?x=1&next=https%3A%2F%2Fe.com#top';
    for(const type of ['click','pointerover','pointerdown','focusin']) assert.deepEqual(visit(jump(url),type),{href:url,target:'_blank',rel:'noopener noreferrer'},type);
    assert.equal(visit(jump('https://a.com/'),'click','').target,'_blank','never replaces the forum page');
    assert.equal(visit('https://www.nodeseek.com'+jump('http://a.com/')).href,'http://a.com/');
  });

  test(`${file}: unsafe or unrelated links and the disabled flag are left alone`,async t=>{
    const visit=await setup(t,file);
    for(const href of [jump('javascript:alert(1)'),jump('data:text/html,x'),jump('not a url'),'/jump','https://evil.example'+jump('https://a.com/'),'/post-2-1?x=/jump']) assert.equal(visit(href).href,href);
    const off=await setup(t,file,{directLinks:false});
    assert.equal(off(jump('https://a.com/')).href,jump('https://a.com/'));
  });
}
