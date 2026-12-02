/* eslint-disable */
// @ts-nocheck
/* 详情页「代码」面板与页内运行。 */
import { $, hl, toast } from '../shared/dom'
import { runtime, state } from '../shared/state'
import { ICON } from '../data/ui'

export function renderCodePanel(){
  return '<div class="card" style="margin-bottom:16px"><div class="card-h">'+
      ICON.code+'<h3>建模主程序 main.py</h3><div class="grow"></div>'+
      '<button class="btn-ghost" data-code-idx="-1" onclick="copyCaseCode(this)">复制代码</button>'+
      '<button class="btn-ghost" onclick="toast(\'下载为演示功能\')">下载 .py</button>'+
      '<button class="btn-ghost" data-code-idx="-1" onclick="openCaseCodeSandbox(this)">在沙箱上运行</button>'+
    '</div><div class="card-b" style="padding:0">'+
      '<div class="code-box">'+
        '<div class="code-top"><span class="f">main.py · Python 3.10</span><div class="grow"></div>'+
          '<button data-code-idx="-1" onclick="copyCaseCode(this)">复制</button>'+
          '<button onclick="runCode(this)">运行</button></div>'+
        '<pre class="code">'+hl(runtime.pyCodeCur)+'</pre>'+
        '<div class="run-out"><span class="lbl">RUN OUTPUT</span><span id="run-txt">$</span></div>'+
      '</div>'+
    '</div></div>'+
    '<div class="card"><div class="card-h"><h3>依赖与运行说明</h3></div><div class="card-b">'+
      '<p style="font-size:13.5px;color:#4A5A70;line-height:1.9">'+(state.detailId==='p5'
        ? '依赖：<span class="mono">pandas</span>、<span class="mono">numpy</span>、<span class="mono">scipy</span>（CVaR 求解）。数据文件请放在 <span class="mono" style="background:#EAF5F5;padding:2px 6px;border-radius:5px">data/</span> 目录，结果输出至 <span class="mono" style="background:#EAF5F5;padding:2px 6px;border-radius:5px">result1.xlsx</span>。问题二至问题四在同一骨架上增加分类 / 再分配 / CVaR 模块即可。代码可以在「工作台」里直接运行，结果会即时展现在对话中。'
        : (state.detailId==='p1'
          ? '依赖：<span class="mono">numpy</span>（有限体积法双场求解，纯标准库即可离线运行）。问题二至问题四在同一骨架上增加热湿耦合 / 时长搜索 / 动边界模块即可。代码可以在「工作台」里直接运行，结果会即时展现在对话中。'
          : '依赖：<span class="mono">pandas</span>、<span class="mono">pulp</span>（自带 CBC 求解器，无需商业授权）。数据文件请放在 <span class="mono" style="background:#EAF5F5;padding:2px 6px;border-radius:5px">data/</span> 目录，结果输出至 <span class="mono" style="background:#EAF5F5;padding:2px 6px;border-radius:5px">result1.xlsx</span>。问题二至问题四在同一骨架上增加预测模块与滚动循环即可。代码可以在「工作台」里直接运行，结果会即时展现在对话中。'))+'</p>'+
    '</div></div>';
}

export function runCode(btn){
  var out=$('run-txt'); if(!out) return;
  if(btn) btn.textContent='运行中...';
  out.textContent='$ ';
  var lines=runtime.runOutCur.split('\n'), i=0;
  (function tick(){
    if(i<lines.length){
      out.textContent+=lines[i]+'\n';
      i++; setTimeout(tick,110);
    }else{ if(btn) btn.textContent='运行'; toast('运行完成，结果已同步'); }
  })();
}
