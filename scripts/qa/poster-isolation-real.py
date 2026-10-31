"""两张同源物体遮挡案例；不覆盖旧批次，不修改源工作流。"""
from pathlib import Path
from importlib.util import spec_from_file_location,module_from_spec
spec=spec_from_file_location('poster_qa_run',Path(__file__).with_name('poster-tripartite-run.py'));run=module_from_spec(spec);spec.loader.exec_module(run)
for case in ['02','11']:
    folder=run.ROOT/'.codex/poster-repair-20260926'/('isolation-'+case)
    try:
        result=run.execute(run.read(folder/'request.json'),folder,'isolation')
        print(case,'运行完成',result.get('seconds'),'秒；需要逐层目视检查，不能用任务成功代替分离合格',flush=True)
    except Exception as error:
        run.save(folder/'failure.json',{'error':str(error)});raise
