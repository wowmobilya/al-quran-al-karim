"""Regenerate src/madinah.json with two local QUL archives. No font or verse text is copied."""
from pathlib import Path
import hashlib, json, sqlite3, sys, zipfile

ROOT = Path(__file__).resolve().parent
# https://github.com/manaf/KFGQPC-Madinah-Mushaf/tree/dad9cf67588ab66c914c155924d8a3699704a03d/qul-data
def source(key, expected):
    archive = Path(sys.argv[1]) / (key + '.db.zip')
    if hashlib.sha256(archive.read_bytes()).hexdigest() != expected:
        raise ValueError('Unrecognised QUL archive ' + key)
    with zipfile.ZipFile(archive) as z:
        db = sqlite3.connect(':memory:')
        db.deserialize(z.read(key + '.db'))
    db.execute('PRAGMA trusted_schema=OFF')
    return db

def export():
    tokens = source('qpc-hafs-word-by-word','64b59c7ae3dae32f3650c534cb5a40c91089e0a6319372ded9500181a3cc6a47')
    pages = source('qpc-v2-15-lines','697cbc7f16db1f56b6d95c4d11a9eea074ad4759babd2d75abcad5738e2fdf96')
    words = tokens.execute('select surah,ayah,word from words order by id').fetchall()
    # The app tokenises the two words of إِلْ يَاسِينَ separately, QUL counts
    # one glyph cell. Retain both tap positions on the same printed line.
    split = words.index((37,130,3))+1
    out = []
    cursor = 0
    for page in range(1,605):
        rows = pages.execute('select line_type,is_centered,first_word_id,last_word_id,surah_number from pages where page_number=? order by line_number',(page,))
        if words[cursor][2]!=1:
            raise ValueError('Verse straddles pages')
        first = words[cursor][:2]
        lengths = []
        for kind,center,a,b,s in rows:
            if kind=='surah_name':
                assert words[cursor]==(s,1,1)
                lengths.append('s'+str(s))
            elif kind=='basmallah':
                assert words[cursor][0] not in (1,9) and words[cursor][1:]==(1,1)
                lengths.append('b')
            else:
                assert kind=='ayah' and a==cursor+1
                count = b-a+1+int(a<=split<=b)
                lengths.append(-count if center else count)
                cursor=b
        assert len(lengths)==(8 if page<=2 else 15)
        out.append([*first,*lengths])
    assert cursor==len(words)
    (ROOT/'src/madinah.json').write_text('[\n'+',\n'.join(json.dumps(item,separators=(',',':')) for item in out)+'\n]\n',encoding='utf-8',newline='\n')
if __name__=='__main__':
    export()
