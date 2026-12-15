// Adapt the shared classroom at build time, keeping its default pause policy
// on the web and whenever Android hasn't confirmed a running foreground service.
module.exports=function background(source){
  function edit(from,to){
    if(source.split(from).length!==2)throw Error('Review room audio adapter: '+from);
    source=source.replace(from,()=>to);
  }
  edit('function Et(){studio?.sync();',`function roomAudioMode(){
    if(!o?.connected)return '';
    if(s&&ownBroadcasts.has(s)&&canTalk()&&ownLive()&&
        s.getAudioTracks().some(track=>track.enabled&&track.readyState==="live"))return 'mic';
    if(o.group)return [...o.feeds.values()].some(item=>item.id!==o.me&&item.stream)?'listen':'';
    return s&&!canTalk()?'listen':'';
  }
  function Et(){studio?.sync();tilawaAudio?.sync(roomAudioMode(),o?.connected||o?.reconnecting);`);
  edit('function Ot(){resetVoice(true);stopExample();It();Ee.pause();',`function Ot(){
    resetVoice(true);stopExample();
    if(tilawaAudio?.keepMic()&&roomAudioMode()==='mic'){
      jt();
      if(ht.active())ht.stop();
      if(s.getVideoTracks().length){
        // switchSender closes both the real camera and the composited track
        // synchronously, before awaiting WebRTC sender replacement.
        const stream=s,api=i,ticket=l;
        const valid=()=>api===i&&s===stream&&l===ticket&&canTalk();
        api.switchSender(stream,null,valid,()=>{}).then(()=>{
          if(valid()){api.status(false);Et()}
        }).catch(()=>{if(valid())It()});
        if(stream.getVideoTracks().length)It();
      }
    }else It();
    Ee.pause();`);
  edit('function Bt(){\n    for(const picture', 'function Bt(){\n    tilawaAudio?.reset();\n    for(const picture');
  return source;
};
