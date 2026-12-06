/** Same-origin controls follow the live studio palette. Renderers keep their own scene lights and materials. */
export function followStudioAppearance(frame: HTMLIFrameElement) {
  const shell=frame.closest('.director-studio');
  const sync=()=>{
    const target=frame.contentDocument?.documentElement;
    if(!target||!shell)return;
    const tokens=getComputedStyle(frame);
    const theme=document.documentElement.dataset.theme??'dark';
    target.dataset.theme=theme;
    target.style.colorScheme=theme==='light'?'light':'dark';
    for(const name of tokens){
      if(name.startsWith('--studio-')||name.startsWith('--font-')||name.startsWith('--fs-')||
        ['--warn','--danger','--panel-shadow','--r-sm','--r-md','--bg-app'].includes(name)){
        target.style.setProperty(name,tokens.getPropertyValue(name));
      }
    }
    frame.contentDocument?.dispatchEvent(new Event('momo-studio-appearance'));
  };
  const observer=new MutationObserver(sync);
  observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','class','style']});
  observer.observe(shell??frame,{attributes:true,attributeFilter:['class','style']});
  frame.addEventListener('load',sync);
  sync();
  return ()=>{frame.removeEventListener('load',sync);observer.disconnect();};
}
