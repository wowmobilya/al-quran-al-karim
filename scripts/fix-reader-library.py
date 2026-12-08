"""Place the full reader library in the listening page and refresh release hashes."""
from pathlib import Path
import re
import base64
import hashlib
import json

p = Path('quran.html')
m = Path('RELEASE-CHECKSUMS.json')
manifest = json.loads(m.read_text(encoding='utf-8'))
raw = p.read_bytes()
assert manifest['files']['quran.html'] == {
    'bytes': len(raw), 'sha256': hashlib.sha256(raw).hexdigest()
}, 'Input release checksum mismatch'
old = raw.decode('utf-8')
if 'class="reciter-panel listen-only"' in old:
    raise SystemExit(0)
s = old

def replace(a,b):
    global s
    assert s.count(a)==1, a[:100]
    s=s.replace(a,b,1)

start=s.index('<button type="button" id="reciterOverlay"')
end=s.index('  <main id="mainContent"',start)
block=s[start:end]
panel=block[block.index('  <aside'):]
panel=panel.replace('  <aside id="reciterPanel" class="reciter-panel"','  <section id="reciterPanel" class="reciter-panel listen-only" tabindex="-1"').replace('</aside>','</section>')
panel=re.sub(r'<button type="button" class="icon-button panel-close".*?</button>', '<a class="text-button reciter-surah-link" href="#surahIndexHeading">فهرس السور</a>',panel)
panel=panel.replace('id="reciterCount"','id="reciterCount" aria-live="polite"')
replace(block,'<div class="workspace">\n')
replace('    <div class="selection-bar listen-only">',''.join('  '+line+'\n' for line in panel.splitlines())+'    <div class="selection-bar listen-only">')
replace('<div class="section-heading listen-only"><h2>فهرس السور</h2>', '<div class="section-heading listen-only"><h2 id="surahIndexHeading" tabindex="-1">فهرس السور</h2>')
replace('aria-controls="reciterPanel" aria-expanded="false"','aria-controls="reciterPanel"')
replace('.header-action.mobile-reciters, .panel-close, .reciter-overlay { display: none; }','.header-action.mobile-reciters { display: none; }')
s=s.replace(',.panel-close','').replace(', .panel-close','').replace(',#reciterOverlay','')
css, rest=s.split('</head>',1)
css=re.sub(r'^.*(?:reciters-open|reciter-overlay|panel-close|@media\(min-width:1024px\).*data-view="listen"|@media\(max-width:900px\).*#reciterPanel).*\n','',css,flags=re.M)
css=re.sub(r'@media\(min-width: 1024px\) \{\n  \.reference-interface\[data-view="listen"\] \.workspace.*\n\}\n','',css)
css=re.sub(r'@media\(max-width:900px\) and \(prefers-reduced-motion:no-preference\) \{\n  \.reference-interface:not\(\.reduce-motion\) \.reciter-panel \{\n.*\n  \}\n\}\n','',css)
css=re.sub(r'^  \.reciter-panel \{ position: fixed.*\n','',css,flags=re.M)
css=css.replace('body.reference-interface:not([data-view="listen"]) .workspace { grid-template-columns: minmax(0,1fr); }','body.reference-interface .workspace { grid-template-columns: minmax(0,1fr); }')
css=css.replace('.reference-interface #reciterList {padding:4px 8px 8px}', '''.reference-interface #reciterList {
  display: grid;
  grid-template-columns: repeat(auto-fit,minmax(min(100%,250px),1fr));
  gap: 8px;
  overflow: visible;
  padding: 4px 10px 10px;
}
#reciterList .reciter-empty-state { grid-column: 1 / -1; }
.reference-interface #reciterPanel .panel-heading {justify-content:flex-start;flex-wrap:wrap}
.reference-interface #reciterPanel .panel-heading .number-pill {margin-inline-start:0}
.reciter-surah-link {margin-inline-start:auto;display:inline-flex;align-items:center;text-decoration:none}
.reciter-surah-link:focus-visible {outline:2px solid var(--tone);outline-offset:-2px}''')
css=css.replace('grid-template-columns: repeat(auto-fit,minmax(min(100%,250px),1fr));','grid-template-columns: repeat(auto-fill,minmax(min(100%,250px),1fr));')
s=css+'</head>'+rest
replace("    if(view!=='listen')closeReaders();\n",'')
replace("    if(previousView!==view)$('mainContent').scrollTop=0;", """    if(view==='listen'&&previousView!==view)resetReaderFilters();
    if(previousView!==view)$('mainContent').scrollTop=0;""")
start=s.index('  function closeReaders()')
end=s.index('  function safeJSON',start)
s=s[:start]+'''  function openReaderLibrary(){
    if(view!=='listen')setView('listen');
    else if($('reciterSearch').value || $('reciterCapabilityFilter').value!=='all' || favoritesOnly)resetReaderFilters();
    const panel=$('reciterPanel');
    panel.scrollIntoView({block:'start',behavior:'instant'});
    panel.focus({preventScroll:true});
  }
'''+s[end:]
replace('renderSelection();save();closeReaders();','renderSelection();save();')
replace("    if(e.key==='Escape')closeReaders();\n",'')
replace("      case 'reciters':toggleReaders();break;","      case 'reciters':openReaderLibrary();break;")
replace("    const scroll=$('reciterList').scrollTop;renderReaders();$('reciterList').scrollTop=scroll;","    renderReaders();")
replace("    const r=event.target.closest('[data-reciter]');if(r){chooseReader(r.dataset.reciter);return;}","""    const r=event.target.closest('[data-reciter]');
    if(r){
      if(r.dataset.reciter!==reciter.code){
        chooseReader(r.dataset.reciter);
        $('reciterList').querySelector('[aria-current="true"]')?.focus({preventScroll:true});
      }
      return;
    }""")
replace("'.main-content > .listen-only'", "'.main-content > .listen-only:not(#reciterPanel)'")
pattern=r'(<script\b[^>]*>)([\s\S]*?)(</script>)'
def digest(payload):
    return base64.b64encode(hashlib.sha256(payload.encode()).digest()).decode()
for before, after in zip(re.finditer(pattern,old),re.finditer(pattern,s),strict=True):
    if before[2]!=after[2]:
        replace("'sha256-"+digest(before[2])+"'", "'sha256-"+digest(after[2])+"'")
data=s.encode('utf-8')
p.write_bytes(data)
manifest['files']['quran.html']={'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()}
m.write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
