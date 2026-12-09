/** 局部生成详情入口，保留旧全量生成器无法重建的其余功能。 */
export function updateDetailNavigation(source) {
  source = source.replace(/\r\n/g, '\n')
  const motionImport = "import { transitionCaseDetail } from '@/utils/siteMotion'"
  source = source.replace(motionImport + '\n', '')
  source = source.replace('// @ts-nocheck\n', '// @ts-nocheck\n' + motionImport + '\n')
  source = source.replace(
    "import { getAnalysisHooks, guardDetail, guardWork } from './hooks'",
    "import { currentNavigationKey, getAnalysisHooks, guardDetail, guardWork } from './hooks'",
  )
  source = source.replace(/var detailGateId='';(?:\nvar detailGateHost=null, detailGateNavigation='';)?/, "var detailGateId='';\nvar detailGateHost=null, detailGateNavigation='';")
  const start = source.indexOf('export function openDetail(')
  const end = source.indexOf('\nfunction renderDetail(', start)
  if (start < 0 || end < 0) throw new Error('找不到详情入口生成边界')
  return source.slice(0, start) + `export function openDetail(id){
  var pid=String(id||'');
  var navigation=currentNavigationKey(), host=$('view-detail');
  if(!pid || (detailGateId===pid && detailGateHost===host && detailGateNavigation===navigation)) return;
  /* 上一次请求（可能是另一道题）不再需要：立刻取消，缓存里的在飞请求也会让位给新请求。 */
  abortPendingDetail();
  detailGateId=pid;
  detailGateHost=host;
  detailGateNavigation=navigation;
  watchDetailNavigation();
  // 请求完成时用户可能已经离开详情，不能再写旧页面或跳回旧题。
  var isCurrent=function(){
    return detailGateId===pid && currentNavigationKey()===navigation && $('view-detail')===host;
  };
  var controller=new AbortController();
  detailRequestState.abort=controller;
  detailRequestState.navigation=navigation;
  detailRequestState.timer=setTimeout(function(){ abortPendingDetail(); },18000);
  return guardDetail(pid).then(async function(ok){
    if(!ok || !isCurrent()){ if(!isCurrent()) abortPendingDetail(); return; }
    /* 浏览计数走独立写接口，成功后再记；不 await，不能让它拖住正文渲染。 */
    recordCaseView(pid).then(function(views){
      if(views>0 && isCurrent()) setProblemViews(pid, views);
    });
    await ensureCaseDetail(pid,controller.signal);
    if(!isCurrent()) return;
    await transitionCaseDetail(pid,function(){ if(isCurrent()) renderDetail(pid); });
  }).catch(function(error){
    if(isCurrent()) toast('案例内容读取失败：'+(error instanceof Error ? error.message : '请稍后重试'));
  }).finally(function(){
    if(detailRequestState.abort===controller) abortPendingDetail();
    if(isCurrent()) detailGateId='';
  });
}
` + source.slice(end)
}
