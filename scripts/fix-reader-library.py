"""Apply the reader library UI fix without changing any embedded data."""
import base64
import hashlib
import json
import re
from pathlib import Path

path = Path("quran.html")
manifest_path = Path("RELEASE-CHECKSUMS.json")
raw = path.read_bytes()
manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
assert manifest["files"]["quran.html"] == {
    "bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()
}, "Input release checksum mismatch"
html = raw.decode("utf-8")
if "/* Direct reader library access */" in html:
    old = "    if(!$('reciterList').childElementCount)renderReaders();"
    new = """    // Opening the full library always starts with all readers.
    if($('reciterSearch').value || $('reciterCapabilityFilter').value!=='all' || favoritesOnly || !$('reciterList').childElementCount)resetReaderFilters();"""
    updated = html
    if new not in updated:
        assert updated.count(old) == 1, "Reader library reset patch target missing"
        updated = updated.replace(old, new, 1)
    # Keep the full list at its beginning on re-entry and clear mobile overlays
    # when the responsive breakpoint changes.
    changes = [
        ("    const mobile=matchMedia('(max-width: 900px)').matches;\n    document.body.classList.toggle('reciters-open',mobile);",
         "    $('reciterList').scrollTop=0;\n    const mobile=matchMedia('(max-width: 900px)').matches;\n    document.body.classList.toggle('reciters-open',mobile);"),
        ("  function safeJSON(value){",
         """  matchMedia('(max-width: 900px)').addEventListener('change',event=>{
    if(!event.matches && document.body.classList.contains('reciters-open')){
      document.body.classList.remove('reciters-open');
      $('reciterOverlay').hidden=true;
    }
    if(event.matches)closeReaders();
  });
  function safeJSON(value){"""),
    ]
    for before_text, after_text in changes:
        if after_text in updated:
            continue
        assert updated.count(before_text) == 1, "Responsive library patch target missing"
        updated = updated.replace(before_text, after_text, 1)
    if updated == html:
        print("Reader library improvements already applied")
        raise SystemExit(0)
    pattern = re.compile(r"<script\b([^>]*)>([\s\S]*?)</script>", re.I)
    before = pattern.findall(html)
    after = pattern.findall(updated)
    assert len(before) == len(after)
    assert [(a,b) for a,b in before if a] == [(a,b) for a,b in after if a], "Embedded data changed"
    old_js, = [b for a,b in before if not a]
    new_js, = [b for a,b in after if not a]
    def hash_script(js):
        return base64.b64encode(hashlib.sha256(js.replace("\r\n", "\n").replace("\r", "\n").encode("utf-8")).digest()).decode("ascii")
    old_csp = "sha256-" + hash_script(old_js)
    assert updated.count(old_csp) == 1, "CSP hash missing"
    updated = updated.replace(old_csp, "sha256-" + hash_script(new_js), 1)
    result = updated.encode("utf-8")
    manifest["files"]["quran.html"] = {"bytes": len(result), "sha256": hashlib.sha256(result).hexdigest()}
    path.write_bytes(result)
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Reader library reopens with all readers; embedded data unchanged.")
    raise SystemExit(0)

def replace(old, new):
    global html
    assert html.count(old) == 1, "Patch target missing or ambiguous: " + old[:100]
    html = html.replace(old, new, 1)

replace("""  function toggleReaders(){const open=!document.body.classList.contains('reciters-open');document.body.classList.toggle('reciters-open',open);$('reciterOverlay').hidden=!open;document.querySelectorAll('[data-action="reciters"][aria-controls]').forEach(b=>b.setAttribute('aria-expanded',String(open)));if(open)$('reciterSearch').focus();}""", """  function openReaderLibrary(){
    if(view!=='listen')setView('listen');
    if(!$('reciterList').childElementCount)renderReaders();
    const mobile=matchMedia('(max-width: 900px)').matches;
    document.body.classList.toggle('reciters-open',mobile);
    $('reciterOverlay').hidden=!mobile;
    document.querySelectorAll('[data-action="reciters"][aria-controls]').forEach(b=>b.setAttribute('aria-expanded','true'));
    const panel=$('reciterPanel');panel.tabIndex=-1;panel.focus({preventScroll:true});
  }
  function toggleReaders(){if(matchMedia('(max-width: 900px)').matches&&document.body.classList.contains('reciters-open'))closeReaders();else openReaderLibrary();}""")
replace("    document.body.dataset.view=view;\n    if(view!=='read')", "    document.body.dataset.view=view;\n    if(view!=='listen')closeReaders();\n    if(view!=='read')")
replace("""const v=event.target.closest('[role="tab"][data-view]');if(v){setView(v.dataset.view);return;}""", """const v=event.target.closest('[role="tab"][data-view]');if(v){if(v.dataset.view==='listen')openReaderLibrary();else setView(v.dataset.view);return;}""")
replace("    save:save,refreshCatalog:refreshCatalog,exportHTML:exportHTML", "    save:save,refreshCatalog:refreshCatalog,exportHTML:exportHTML,openReaderLibrary:openReaderLibrary,readerCount:()=>catalog.reciters.length")
replace("      renderReaders();renderMoshaf();renderSelection();\n      $('catalogStatus').textContent=", "      renderReaders();renderMoshaf();renderSelection();emit('reader-library');\n      $('catalogStatus').textContent=")
replace("if (new Set(picks).size >= 4) break;", "if (new Set(picks).size >= 8) break;")
replace("return Array.from(new Set(picks)).slice(0, 4);", "return Array.from(new Set(picks)).slice(0, 8);")
replace("""  function openReaders() {
    openView('listen');
    if (matchMedia('(max-width: 900px)').matches && !body.classList.contains('reciters-open')) {
      header.querySelector('.mobile-reciters').click();
    } else byId('reciterSearch').focus();
  }""", "  function openReaders() { app.openReaderLibrary(); }")
replace("() => closeDrawer(() => openView(view))", "() => closeDrawer(() => view === 'listen' ? openReaders() : openView(view))")
replace("  readerHeading.append(el('h2', 'reference-title', 'مكتبة القرّاء'), allReaders);", """  const readerTotal = el('span', 'reader-total');
  readerTotal.setAttribute('aria-live','polite');
  readerHeading.append(el('h2', 'reference-title', 'مكتبة القرّاء'), readerTotal, allReaders);""")
replace("    const selected = app.getState();\n    for (const r of app.readerShelf()) {", "    const selected = app.getState();\n    readerTotal.textContent = numbers().format(app.readerCount());\n    for (const r of app.readerShelf()) {")
replace("  plans.after(readerSection);", "  hero.after(readerSection);")
# Keep the reader launcher visible on the home screen. The original :is()
# inherits ID specificity from #reciterOverlay, overriding later class rules.
replace('body[data-view="home"] :is(.reciter-panel,#reciterOverlay,.mobile-reciters,.listen-only,.screen-help-opener)', 'body[data-view="home"] :is(.reciter-panel,#reciterOverlay,.listen-only,.screen-help-opener)')
replace("</style>\n</head>", """/* Direct reader library access */
body.reference-interface .header-actions > .mobile-reciters {display:inline-flex;align-items:center;justify-content:center}
.reference-interface .reader-total {font-size:12px;color:var(--tone);background:var(--tint);border-radius:9px;padding:2px 7px;font-variant-numeric:tabular-nums}
.reference-interface .reader-shelf .shelf-heading {gap:6px;flex-wrap:wrap}
.reference-interface .reader-shelf .shelf-heading .text-button {margin-inline-start:auto;min-height:44px}
@media(max-width:900px){body.reference-interface.reciters-open[data-view="listen"] #reciterPanel {display:flex;visibility:visible;transform:none;z-index:80}body.reference-interface.reciters-open[data-view="listen"] #reciterOverlay:not([hidden]){display:block;z-index:79}}
</style>
</head>""")
pattern = re.compile(r"<script\b([^>]*)>([\s\S]*?)</script>", re.I)
old_scripts = pattern.findall(raw.decode("utf-8"))
new_scripts = pattern.findall(html)
assert len(old_scripts) == len(new_scripts)
assert [(a, b) for a, b in old_scripts if a] == [(a, b) for a, b in new_scripts if a], "Embedded data changed"
old_js, = [b for a, b in old_scripts if not a]
new_js, = [b for a, b in new_scripts if not a]
def csp_hash(js):
    return base64.b64encode(hashlib.sha256(js.replace("\r\n", "\n").replace("\r", "\n").encode("utf-8")).digest()).decode("ascii")
replace("sha256-" + csp_hash(old_js), "sha256-" + csp_hash(new_js))
result = html.encode("utf-8")
manifest["files"]["quran.html"] = {"bytes": len(result), "sha256": hashlib.sha256(result).hexdigest()}
manifest["protected_source_matches_updated_interface"] = False
path.write_bytes(result)
manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
catalog = json.loads(next(b for a, b in old_scripts if 'id="catalog-data"' in a))
print(f"Reader library fix applied: {len(catalog['reciters'])} embedded readers preserved; CSP updated.")
