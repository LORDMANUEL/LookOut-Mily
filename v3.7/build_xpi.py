
import argparse,hashlib,json,re
from pathlib import Path
from zipfile import ZipFile,ZipInfo,ZIP_DEFLATED
v=Path(__file__).resolve().parent
parser=argparse.ArgumentParser()
parser.add_argument("--channel",choices=("github","atn"),default="github")
args=parser.parse_args()
src=v/'extension'
out=v.parent/('lookout-mily-3.7.0-atn.xpi' if args.channel=='atn' else 'lookout-mily-3.7.0.xpi')
files={p.relative_to(src).as_posix():p.read_bytes() for p in sorted(src.rglob('*')) if p.is_file()}
if args.channel=='atn':
    m=json.loads(files['manifest.json'])
    m['browser_specific_settings']['gecko'].pop('update_url',None)
    m['background']['scripts'].remove('updates/background.js')
    m['permissions']=[x for x in m['permissions'] if x not in ('alarms','https://raw.githubusercontent.com/*')]
    files['manifest.json']=(json.dumps(m,ensure_ascii=False,indent=2)+'\n').encode('utf-8')
    del files['updates/background.js'];del files['ui/updates.js']
    for n in ('popup/popup.html','options/options.html'):
        t=files[n].decode('utf-8')
        t=re.sub(r'<section class="lm-update"[^>]*>.*?</section>','',t,flags=re.S)
        t=t.replace('<script src="../ui/updates.js"></script>','')
        files[n]=t.encode('utf-8')
with ZipFile(out,'w',compression=ZIP_DEFLATED,compresslevel=9) as z:
    for name,content in sorted(files.items()):
        info=ZipInfo(name,date_time=(2026,1,1,0,0,0))
        info.compress_type=ZIP_DEFLATED;info.external_attr=0o100644<<16;info.create_system=3
        z.writestr(info,content,compress_type=ZIP_DEFLATED,compresslevel=9)
with ZipFile(out) as z:
    assert z.testzip() is None
    assert json.loads(z.read('manifest.json'))['version']=='3.7.0'
print(out.name,hashlib.sha256(out.read_bytes()).hexdigest(),out.stat().st_size)

