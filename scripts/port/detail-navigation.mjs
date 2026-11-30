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
  detailGateId=pid;
  detailGateHost=host;
  detailGateNavigation=navigation;
  // 请求完成时用户可能已经离开详情，不能再写旧页面或跳回旧题。
  var isCurrent=function(){
    return detailGateId===pid && currentNavigationKey()===navigation && $('view-detail')===host;
  };
  recordCaseView(pid).then(function(views){
    if(views>0) setProblemViews(pid, views);
  });
  return guardDetail(pid).then(async function(ok){
    if(!ok || !isCurrent()) return;
    await ensureCaseDetail(pid);
    if(isCurrent()) await transitionCaseDetail(pid, function(){ if(isCurrent()) renderDetail(pid); });
  }).catch(function(error){
    if(isCurrent()) toast('案例内容读取失败：'+(error instanceof Error ? error.message : '请稍后重试'));
  }).finally(function(){
    if(isCurrent()) detailGateId='';
  });
}
` + source.slice(end)
}
