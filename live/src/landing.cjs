'use strict';
// The custom domain hosts this same single file. Generate both policies from
// the exact LF-normalized blocks the browser sees, including their newlines.
module.exports=function landing({read,digest,save}){
  const release=JSON.parse(read('src/release.json'));
  const manifest=JSON.parse(read('version.json'));
  const languages=JSON.parse(read('src/landing-languages.json'));
  const clean=s=>s.replace(/[ \t]+$/gm,'').trim();
  const styles='\n'+clean(read('src/landing.css')+'\n'+read('src/opening.css')+'\n'+read('src/landing-night.css'))+'\n';
  const data=JSON.stringify([languages,release]).replace(/</g,'\\u003c');
  const scripts='\n'+clean(read('src/opening.js').replace('@@COVER@@',Buffer.from(read('src/cover.svg')).toString('base64')))+'\n('+clean(read('src/landing.js'))+')(...'+data+');\n';
  new Function(scripts);
  const fields={styles,scripts,version:release.version,build:release.build,
    size:manifest.build===release.build?(manifest.bytes/1e6).toFixed(1):'—',
    styleHash:digest(styles,'base64'),scriptHash:digest(scripts,'base64')};
  const template=read('src/landing.html');
  for(const [,key] of template.matchAll(/data-en="([^"]+)"/g)){
    if(languages[key]?.length!==3)throw Error('Missing translation: '+key);
  }
  if(!/^\d+\.\d+\.\d+$/.test(release.version)||!Number.isSafeInteger(release.build))throw Error('Invalid release');
  const content=template.replace(/{{(\w+)}}/g,(_,key)=>{
    if(!Object.hasOwn(fields,key))throw Error('Unknown landing field '+key);
    return fields[key];
  });
  save('downloads/index.html',content);
};
