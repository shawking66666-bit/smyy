export function updateMineLibrary(source) {
  if (!source.includes("import MineLibrary from '@/components/MineLibrary.vue'")) {
    source = source.replace("import UserMenu from '@/components/UserMenu.vue'", "import MineLibrary from '@/components/MineLibrary.vue'\nimport UserMenu from '@/components/UserMenu.vue'")
  }
  const start = source.indexOf('<section id="view-mine"')
  const end = source.indexOf('</section>', start)
  if (start < 0 || end < 0) throw new Error('我的成果区块缺失')
  return source.slice(0, start) + `<section id="view-mine" class="view" :class="{ on: route.name === 'mine' }">
  <MineLibrary v-if="route.name === 'mine'" />
  <div id="mine-list" hidden aria-hidden="true"></div>
</section>` + source.slice(end + '</section>'.length)
}
