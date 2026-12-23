const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const KEY='nsit-lucky-records-v1';
const past=Date.now()-3600e3,future=Date.now()+3600e3;
const own={postId:'5',time:past,count:1,participated:false,winners:null,checkedAt:0};

// 开奖检查卡在「拉帖子正文」这一步，期间由 during 模拟别的标签页改记录，再放行。
async function check(t,file,during) {
  const dom=new JSDOM('<html><head></head><body></body></html>',{url:'https://www.nodeseek.com/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,d=w.document,observers=[],NativeObserver=w.MutationObserver;
  w.MutationObserver=class extends NativeObserver{constructor(callback){super(callback);observers.push(this);}};
  t.after(()=>{w.__nodeSeekAuthorInfo__?.disconnect();observers.forEach(o=>o.disconnect());w.close();});
  w.GM_getValue=(key,fallback)=>key==='nsit-auto-settings-v1'?{dailyCheckin:false}:fallback;
  w.GM_setValue=()=>{};w.GM_registerMenuCommand=()=>{};w.GM_addStyle=()=>{};
  w.GM_xmlhttpRequest=()=>({abort(){}});
  w.scrollTo=()=>{};w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  w.__config__={user:{member_id:7}};
  const lucky=new JSDOM('<div class="rank-row"><span class="member-name"><a href="/space/9">Bob</a></span><span class="coins">#3</span></div>').window.document;
  const createElement=d.createElement.bind(d);
  d.createElement=(name,...rest)=>{const node=createElement(name,...rest);if(name==='iframe')Object.defineProperty(node,'contentDocument',{get:()=>lucky});return node;};
  let release,requested;
  const reached=new Promise(resolve=>{requested=resolve;}),gate=new Promise(resolve=>{release=resolve;});
  w.fetch=async url=>{
    if(!String(url).startsWith('/post-5-1'))return {ok:false,status:503,json:async()=>({})};
    requested();await gate;
    return {ok:true,text:async()=>'<div class="content-item" id="0"><div class="post-content">@Bob</div></div>'};
  };
  const read=()=>JSON.parse(w.localStorage.getItem(KEY)),write=value=>w.localStorage.setItem(KEY,JSON.stringify(value));
  write({5:own});
  w.eval(fs.readFileSync(path.join(__dirname,'..',file),'utf8'));
  await reached;during(read,write);release();await pause(100);
  return read();
}

for(const file of ['NodeSeek Issue Templates.user.js','NodeSeek Issue Templates.min.user.js']) {
  test(`${file}: a draw joined while results are being checked is kept`,async t=>{
    const joined={postId:'6',time:future,participated:true};
    const records=await check(t,file,(read,write)=>write({...read(),6:joined}));
    assert.deepEqual(records['6'],joined);
    assert.deepEqual(records['5'].winners,[{id:'9',name:'Bob',floor:'3'}]);
    assert.equal(records['5'].announced,1);
  });
  test(`${file}: a record deleted while results are being checked stays deleted`,async t=>{
    assert.deepEqual(await check(t,file,(read,write)=>write({})),{});
  });
  test(`${file}: results of an outdated draw time are not written onto the updated record`,async t=>{
    const records=await check(t,file,(read,write)=>write({5:{...own,time:future}}));
    assert.equal(records['5'].winners,null);
    assert.equal(records['5'].time,future);
  });
}
