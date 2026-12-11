import type { ReplayResourceKind, ReplayResource } from './replaySandbox'
import '../styles/replayPaper.scss'

export async function performReplayPaperAction(kind: ReplayResourceKind, resource: ReplayResource){
  if(kind==='paper-preview'){
    if(!resource.pdf) throw new Error('未上传PDF');
    const reader=await import('../legacy/prototype/detail/casePdfReader');
    reader.registerCasePdfReader();
    const dialog=document.createElement('dialog');
    dialog.setAttribute('aria-label','论文 PDF');
    dialog.className='replay-paper-dialog';
    const header=document.createElement('header');
    header.className='replay-paper-dialog__header';
    const title=document.createElement('h1');
    title.textContent='论文阅读';
    const close=document.createElement('button');
    close.type='button';close.className='btn-ghost';close.textContent='关闭论文';
    close.addEventListener('click',()=>dialog.close());
    const pdf=document.createElement('case-pdf-reader');
    pdf.setAttribute('src',resource.pdf);pdf.setAttribute('file-name','论文.pdf');
    pdf.setAttribute('contained','');
    header.append(title,close);
    dialog.append(header,pdf);document.body.append(dialog);
    dialog.addEventListener('close',()=>setTimeout(()=>dialog.remove(),180),{once:true});
    dialog.showModal();
    return;
  }
  const url=kind==='paper-pdf-download'?resource.pdf:resource.texUrl;
  const filename=kind==='paper-pdf-download'?'论文.pdf':'main.tex';
  if(!url){
    if(kind==='paper-tex-download'&&resource.tex){ downloadReplayBlob(new Blob([resource.tex],{type:'text/plain;charset=utf-8'}),filename);return; }
    throw new Error('未上传对应文件');
  }
  const response=await fetch(url,{credentials:'same-origin'});
  if(!response.ok) throw new Error('下载失败');
  downloadReplayBlob(await response.blob(),filename);
}

function downloadReplayBlob(blob: Blob, filename: string){
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
