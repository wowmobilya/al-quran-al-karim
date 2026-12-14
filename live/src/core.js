const siteRoot='https://wowmobilya.github.io/al-quran-al-karim/live/';
const bundled=location.origin==='https://appassets.androidplatform.net';
const $=id=>document.getElementById(id),one=selector=>document.querySelector(selector);
function el(name,cls,label){
  const node=document.createElement(name);
  if(cls)node.className=cls;
  if(label!=null)node.textContent=label;
  return node;
}
let draftPhoto='',resetDraft;
const fmt=new Intl.NumberFormat('ar'),num=n=>fmt.format(n);
const main=$('mainContent'),feed=$('tlFeed'),settings=$('tlSettings'),initialHash=location.hash;
const storePref=(key,value)=>{try{localStorage.setItem('tilawa.live.'+key,value)}catch{}};
const pref=key=>{try{return localStorage.getItem('tilawa.live.'+key)}catch{return null}};
function message(text){
  const banner=$('tlNotice');banner.textContent=text;banner.hidden=false;
  clearTimeout(message.timer);message.timer=setTimeout(()=>banner.hidden=true,4000);
}
async function sha(bytes){
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
await Promise.all(Object.entries(checks).map(async ([id,sum])=>{
  if(await sha(new TextEncoder().encode($(id).textContent))!==sum)throw Error('Quran integrity: '+id);
}));
const Q=JSON.parse($('quran-data').textContent).surahs;
// QPC V2 differs from the reader's default edition at some page boundaries.
const verseToPage=[];let sheet=1;
const refs=Array.from({length:605},()=>[]),starts=[0];
let index=0;
for(const surah of Q){
  starts[surah.id]=index;
  surah.ayahs.forEach((_,i)=>{
    const next=madinah[sheet];
    if(next&&next[0]===surah.id&&next[1]===i+1)sheet++;
    verseToPage[index++]=sheet;
    refs[sheet].push({surah:surah.id,ayah:i+1});
  });
}
if(index!==6236||Q.length!==114||refs.slice(1).some(v=>!v.length))throw Error('Quran page mapping');
const H={
  scope:'tilawa.live.v1',
  pageFor:(s,a)=>verseToPage[starts[s]+a-1]||1,
  pageVerses:p=>refs[p]||[],
  getPreferences:()=>({follow:true,autoTurn:true,autoScroll:true}),
  getLastRead:()=>null,pauseAllLearningAudio(){},
  micConstraints(){
    const c={echoCancellation:true,noiseSuppression:true,autoGainControl:{ideal:false},channelCount:{ideal:1}};
    if(navigator.mediaDevices?.getSupportedConstraints?.().voiceIsolation)c.voiceIsolation={ideal:true};
    return c;
  }
};
const A={getState:()=>({view:feed.hidden?'live':'feed'}),setView:view=>view==='live'?openForm():showFeed(),message};
window.QuranLearningCore=Object.freeze({parts,variants,equalWord,validateTimings});
// Only use an unambiguous contiguous recited phrase to find a new starting verse.
// Keep initial paint and room joins free of the cost of building a word index.
const openIdentifier=(()=>{
  let building;
  async function prepare(){
    const words=[],byWord=new Map(),locations=[];
    for(const surah of Q){
      for(let i=0;i<surah.ayahs.length;i++){
        const loc={s:surah.id,a:i+1};
        for(const part of parts(surah.ayahs[i],surah.id,i+1)){
          if(!part.word||!part.ayah)continue;
          const value=normalize(part.text);
          if(!byWord.has(value))byWord.set(value,[]);
          byWord.get(value).push(words.length);words.push(value);locations.push(loc);
        }
        if(!(i%96))await new Promise(resolve=>setTimeout(resolve,0));
      }
    }
    return {words,locations,byWord};
  }
  return {async match(text){
    const q=text.trim().split(/\s+/).map(normalize).filter(Boolean).slice(-16);
    if(q.length<4)return null;
    const {words,locations,byWord}=await (building||=prepare());
    for(let offset=0;offset<=q.length-4;offset++){
      let hit=null;
      for(const start of byWord.get(q[offset])||[]){
        if(!q.slice(offset).every((w,i)=>words[start+i]===w&&locations[start+i].s===locations[start].s))continue;
        if(hit)return null;
        hit=locations[start];
      }
      if(hit)return hit;
    }
    return null;
  }};
})();

const openingVerse=parts(Q[95].ayahs[0],96,1).filter(p=>p.word&&p.ayah===1).map(p=>p.text);
if(openingVerse.length!==5||normalize(openingVerse.join(' '))!==normalize('اقرأ باسم ربك الذي خلق'))throw Error('Verse integrity');
// The artwork contains the typeset verse. Expose the same wording to screen readers once.
function createEmblem(decorative=false){
  const img=el('img');
  img.src='./icon-512.png';
  img.width=img.height=512;
  img.alt=decorative?'':'مصحف مفتوح، سورة العلق، الآية الأولى. '+openingVerse.join(' ');
  return img;
}
