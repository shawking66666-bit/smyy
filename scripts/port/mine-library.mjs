const staticImport = "import MineLibrary from '@/components/MineLibrary.vue'"
const asyncComponent = `const MineLibrary = defineAsyncComponent({
  loader: () => import('@/components/MineLibrary.vue'),
  delay: 0,
  loadingComponent: () => h('p', { class: 'mine mine-sub', role: 'status' }, '正在加载我的成果'),
  errorComponent: () => h('div', { class: 'mine', role: 'alert' }, [
    h('p', { class: 'mine-sub' }, '我的成果加载失败'),
    h('button', { class: 'btn-ghost', type: 'button', onClick: () => window.location.reload() }, '重新加载页面'),
  ]),
})`

export function updateMineLibrary(source) {
  source = source.replace(/(loader: \(\) => import\('@\/components\/MineLibrary.vue'\),)\n(?!  delay:)/, '$1\n  delay: 0,\n')
  if (!source.includes('const MineLibrary = defineAsyncComponent(')) {
    const vueImport = "import { onMounted, onUnmounted, computed, ref, watch } from 'vue'"
    const routeAnchor = 'const route = useRoute()'
    if (!source.includes(vueImport) || !source.includes(routeAnchor)) {
      throw new Error('找不到我的成果异步加载的生成锚点')
    }
    source = source
      .replace(vueImport, "import { onMounted, onUnmounted, computed, defineAsyncComponent, h, ref, watch } from 'vue'")
      .replace(`${staticImport}\r\n`, '')
      .replace(`${staticImport}\n`, '')
      .replace(routeAnchor, `${asyncComponent}\n\n${routeAnchor}`)
  }
  const start = source.indexOf('<section id="view-mine"')
  const end = source.indexOf('</section>', start)
  if (start < 0 || end < 0) throw new Error('我的成果区块缺失')
  return source.slice(0, start) + `<section id="view-mine" class="view" :class="{ on: route.name === 'mine' }">
  <MineLibrary v-if="route.name === 'mine'" :delete-task="dropWorkTask" />
  <div id="mine-list" hidden aria-hidden="true"></div>
</section>` + source.slice(end + '</section>'.length)
}
