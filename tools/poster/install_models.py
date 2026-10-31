"""显式安装命令：固定上游文件地址，下载后校验，运行时不联网。"""
import hashlib,json,sys,urllib.request
from pathlib import Path
root=Path(sys.argv[1])/'models';root.mkdir(parents=True,exist_ok=True)
lock=json.loads(Path(__file__).with_name('runtime-lock.json').read_text(encoding='utf8'))
for item in lock['files']:
    if item.get('optional')=='lama' and sys.argv[2]!='lama':continue
    path=root/item['path'];path.parent.mkdir(parents=True,exist_ok=True)
    if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest()==item['sha256']:continue
    tmp=path.with_suffix(path.suffix+'.download')
    print('下载',item['path'],flush=True)
    urllib.request.urlretrieve(item['url'],tmp)
    if hashlib.sha256(tmp.read_bytes()).hexdigest()!=item['sha256']:
        tmp.unlink();raise RuntimeError('模型指纹不匹配，未采用 '+item['path'])
    tmp.replace(path)
