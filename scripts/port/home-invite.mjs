import fs from 'node:fs'
import path from 'node:path'

export function updateHomeInvite(source) {
  if (source.includes('<HomeInvitePrompt') && source.includes("import HomeInvitePrompt from '") && source.includes('const homeInvitePrompt = ref<') && source.includes('<SiteNav @invite=')) return source
  const changes = [
    ['<SiteNav />', '<SiteNav @invite="homeInvitePrompt?.open()" />'],
    ["import SiteNav from '@/components/site/SiteNav.vue'", "import SiteNav from '@/components/site/SiteNav.vue'\nimport HomeInvitePrompt from '@/components/site/HomeInvitePrompt.vue'"],
    ['const route = useRoute()', 'const homeInvitePrompt = ref<InstanceType<typeof HomeInvitePrompt> | null>(null)\nconst route = useRoute()'],
    [
      '      </div>\n    </div>\n  </div>\n\n  <div class="section"',
      '      </div>\n      <HomeInvitePrompt v-if="route.name === \'home\' && userStore.isLogged" :key="userStore.user?.userId || userStore.user?.username" ref="homeInvitePrompt" />\n    </div>\n  </div>\n\n  <div class="section"',
    ],
  ]
  let updated = source.replace(/\r\n/g, '\n')
  for (const [before, after] of changes) {
    if (updated.includes(after) || (after.includes('<HomeInvitePrompt') && updated.includes('<HomeInvitePrompt'))) continue
    if (updated.split(before).length !== 2) throw new Error('首页邀请接入锚点发生变化：' + before)
    updated = updated.replace(before, after)
  }
  return updated.replace(/\n/g, source.includes('\r\n') ? '\r\n' : '\n')
}

export function generateHomeInvite(root) {
  const file = path.join(root, 'src/views/PrototypeShell.vue')
  const source = fs.readFileSync(file, 'utf8')
  const updated = updateHomeInvite(source)
  if (source !== updated) fs.writeFileSync(file, updated)
}
