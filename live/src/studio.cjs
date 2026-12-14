'use strict';
// Web Audio equivalents of the recitation studio settings. No desktop
// loopback, microphone duplication, or network audio service.
module.exports=function studio(source){
  function edit(from,to){
    if(source.split(from).length!==2)throw Error('Review studio integration '+from.slice(0,50));
    source=source.replace(from,()=>to);
  }
  edit('engine=new soundContext({latencyHint:"interactive"});',`
      try{engine=new soundContext({latencyHint:"interactive",sampleRate:48000})}
      catch{engine=new soundContext({latencyHint:"interactive"})}`);
  edit('output.channelCount=1;',`// WebRTC can downmix when the other end negotiates mono.
      try{output.channelCount=2}catch{}`);
  edit('high.frequency.value=74','high.frequency.value=80');
  edit('tone.type="highshelf";tone.frequency.value=4900;',`
  function filter(type,hz,db,q=1){
    const node=engine.createBiquadFilter();
    node.type=type;node.frequency.value=hz;node.Q.value=q;node.gain.value=db;
    return node;
  }
  const warmth=filter("lowshelf",180,1.5),mud=filter("peaking",350,-2);
  const presence=filter("peaking",3500,1.5,.9),air=filter("highshelf",9000,1.5);
  tone.type="highshelf";tone.frequency.value=4900;`);
  edit('source.connect(high).connect(tone)', 'source.connect(high).connect(warmth).connect(mud).connect(presence).connect(air).connect(tone)');
  edit('level.threshold.value=-21;level.knee.value=13;level.ratio.value=2.6;', 'level.threshold.value=-20;level.knee.value=12;level.ratio.value=2.5;');
  edit('level.attack.value=.009;level.release.value=.20;', 'level.attack.value=.008;level.release.value=.12;');
  edit('limiter.release.value=.085;', 'limiter.release.value=.1;');
  edit('impulse=engine.createBuffer(1,Math.ceil(rate*.96),rate);\n      const data=impulse.getChannelData(0);\n      let energy=0,noise=0,seed=23;',`impulse=engine.createBuffer(2,Math.ceil(rate*.96),rate);
      for(let side=0;side<2;side++){
      const data=impulse.getChannelData(side);
      let energy=0,noise=0,seed=23+side*481;`);
  edit('data[Math.round(seconds*rate)]=gain;', 'data[Math.round((seconds+side*.0016)*rate)]=gain;\n      }');
  // A teacher tracks their own input before routing to the outgoing mix.
  // The student's remote track must stay free of extra echoes for following.
  edit('const active=soundMode===2&&mic.enabled;',`
    const active=soundMode===2&&mic.enabled&&(a||!g());`);
  edit('يُطبّق عند بثّك. التسجيل والتتبّع بالصوت الأصلي.', 'يُطبّق عند بدء البث. يتوقّف الصدى خلال دور الطالب للقراءة.');
  edit('"تخفيف الضجيج والحدّة وضبط المستوى تلقائيًا. التسجيل والتتبّع بالصوت الأصلي."',
     '(!a&&g()&&soundMode===2?"الاستوديو يعمل. يتوقّف الصدى خلال دورك ليصل صوتك بوضوح للمعلّم.":"توازن تلقائي للصوت مع تخفيف الضجيج والحدّة.")');
  edit('function Et(){if(cleanRoom', 'function Et(){studio?.sync();if(cleanRoom');
  return source;
};
