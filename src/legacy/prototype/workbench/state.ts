/* eslint-disable */
// @ts-nocheck
/* 工作台流程状态与消息序号；这里也是唯一重置流程状态的地方。 */
import { PHASE_LABEL, STEPS } from '../data/ui'
import { $, esc } from '../shared/dom'
import { runtime } from '../shared/state'

export let INTRO_NODE ={step:0} as any;

export let PAPER_CHIPS =[] as any[];

export let qi =0, phase='intro', pickRound=1, pendingPick=null, pickedMap={}, SEQ=0, CUR_ACTS=null;

export let FLOW_GATE =null, FLOW_HISTORY=[], FLOW_PREFS={}, FLOW_PAUSED=false, FLOW_PAUSE_PHASE=null, SELECTED_PICK=null;

export function setPhase(p){
  phase=p;
  /* 顶栏阶段徽章已下掉（2026-10-27）：节点不在时只记状态，不再写 DOM */
  var el=$('w-stage');
  if(!el) return;
  var done=(p==='done');
  el.className='stag'+(done?' done':'');
  el.innerHTML='<i></i>'+esc(PHASE_LABEL[p]||'');
}

export function mkey(){ SEQ++; return 'm'+SEQ; }

export function scrollBottom(){ var st=$('stream'); if(st) st.scrollTop=st.scrollHeight; }

export function renderSteps(cur){
  runtime.curStep=cur;
  var el=$('w-steps'); if(!el) return;
  /* 后端步骤序号仍是旧六步（0..5，5=论文）；显示层在论文前插了「代码」，
     后端走到论文步时映射到 index+1，「代码」随之落成 done —— 一次 run 覆盖全流程 */
  var dc = cur>=5 ? cur+1 : cur;
  el.innerHTML=STEPS.map(function(s,i){
    var cls = i<dc?'done':(i===dc?'now':'');
    var can = i<=dc;
    return (i?'<span class="step-line'+(i<=dc?' done':'')+'"></span>':'')+
      '<span class="step '+cls+(can?' clickable':'')+'">'+
      '<span class="n">'+(i<dc?'✓':(i+1))+'</span>'+s+'</span>';
  }).join('');
}

export function resetFlow(){
  qi=0; phase='intro'; pickRound=1; pendingPick=null; pickedMap={}; SEQ=0; CUR_ACTS=null;
  FLOW_GATE=null; FLOW_HISTORY=[]; FLOW_PREFS={}; FLOW_PAUSED=false; FLOW_PAUSE_PHASE=null; SELECTED_PICK=null;
}

