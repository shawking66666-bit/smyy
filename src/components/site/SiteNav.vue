<!--
  站点顶部导航（原型 .nav 的独立版本）。

  为什么单独做一份：原型那套 .nav 样式随 PrototypeShell 按需挂载/卸载，
  会员中心 / 团队管理这些独立路由页拿不到那份 CSS，也没有入口逻辑。
  这里把「品牌 + 主入口 + 充值/积分/用户/退出」按原型外观重画一遍，
  颜色写死不依赖 --blue-* 变量，进任何页面都不会掉样式。

  版式：position:fixed + 66px 高，与原型一致；各会员页已预留 96px 顶部内边距。
-->
<template>
  <header class="site-nav">
    <div class="nav-inner">
      <RouterLink class="brand" :to="{ name: 'home' }" title="返回首页">
        <span class="brand-mark">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round">
            <path d="M4 19V6M4 19h16M8 19v-6M12 19V9M16 19v-8M20 19v-4" />
          </svg>
        </span>
        <span class="brand-txt">
          <span class="brand-name">数模演易</span>
          <span class="brand-sub">MathModeling Studio</span>
        </span>
      </RouterLink>

      <nav class="nav-links">
        <RouterLink
          v-for="item in links"
          :key="item.name"
          :to="{ name: item.name }"
          class="nav-link"
          :class="{ on: activeName === item.name }"
        >
          {{ item.label }}
        </RouterLink>
      </nav>

      <div class="nav-right">
        <button class="nav-charge" title="去积分中心充值" @click="goMember">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M13 2L4.5 13.5H11l-1 8.5 8.5-11.5H12l1-8.5z" />
          </svg>
          充值
        </button>
        <button class="nav-pts" title="打开积分中心" @click="goMember">{{ memberStore.balance }} 积分</button>
        <!-- 平台管理员的会员管理入口：原型放在右侧，且每个页面都要有，
             否则从首页点进团队/案例管理之后就没有回去的路 -->
        <RouterLink
          v-if="isAdmin"
          class="nav-admin"
          :class="{ on: activeName === 'member-admin' }"
          :to="{ name: 'member-admin' }"
        >
          会员管理
        </RouterLink>
        <span v-if="userStore.isLogged" class="nav-user" :title="userStore.displayName">
          {{ userStore.displayName }}
        </span>
        <button v-if="userStore.isLogged" class="nav-quit" @click="onLogout">退出</button>
        <button v-else class="nav-quit" @click="goLogin">登录</button>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'

import { useMemberStore } from '@/stores/member'
import { useUserStore } from '@/stores/user'

const props = defineProps<{
  /** 当前页标识；不传就按路由名判断高亮 */
  active?: string
}>()

const route = useRoute()
const router = useRouter()
const memberStore = useMemberStore()
const userStore = useUserStore()

const isAdmin = computed(
  () =>
    (userStore.user?.role ?? '').toLowerCase().includes('admin') ||
    (userStore.user?.permissions ?? []).includes('admin:access'),
)

/** 主入口：与原型一致，案例管理只给管理员 */
const links = computed(() => {
  const list: { name: string; label: string }[] = [
    { name: 'home', label: '首页' },
    { name: 'mine', label: '我的成果' },
    { name: 'member-team', label: '团队管理' },
  ]
  if (isAdmin.value) list.push({ name: 'case-admin', label: '案例管理' })
  return list
})

/** 高亮项：显式传入优先，否则取路由名 */
const activeName = computed(() => props.active || String(route.name ?? ''))

function goMember(): void {
  void router.push({ name: 'member-center' })
}

function goLogin(): void {
  void router.push({ name: 'login' })
}

async function onLogout(): Promise<void> {
  await userStore.logout()
  void router.push({ name: 'home' })
}

onMounted(() => {
  /* 余额是导航上常驻的数字，进页面就拉一次；已缓存则为空操作 */
  void memberStore.ensureLoaded()
})
</script>

<style scoped>
.site-nav {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 60;
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: saturate(180%) blur(12px);
  border-bottom: 1px solid #dcedee;
}
.nav-inner {
  width: 100%;
  max-width: 1680px;
  margin: 0 auto;
  padding: 0 40px;
  height: 66px;
  display: flex;
  align-items: center;
  gap: 32px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-shrink: 0;
  text-decoration: none;
}
.brand-mark {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: linear-gradient(120deg, #12a594 0%, #1e9fc4 100%);
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 6px 16px rgba(11, 110, 104, 0.28);
}
.brand-txt {
  display: flex;
  flex-direction: column;
  line-height: 1.15;
}
.brand-name {
  font-size: 19px;
  font-weight: 800;
  letter-spacing: 0.5px;
  color: #0b6e68;
}
.brand-sub {
  font-size: 11px;
  letter-spacing: 0.6px;
  color: #a9bec2;
  margin-top: -1px;
}
.nav-links {
  display: flex;
  gap: 8px;
  margin-left: 28px;
  flex-shrink: 0;
}
.nav-link {
  padding: 7px 14px;
  border-radius: 9px;
  color: #3d6570;
  font-weight: 600;
  font-size: 14px;
  text-decoration: none;
  transition: 0.18s;
  white-space: nowrap;
}
.nav-link:hover {
  background: #effaf8;
  color: #12a594;
}
.nav-link.on {
  background: #dff4f1;
  color: #0e8f84;
}
.nav-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
}
.nav-charge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 14px;
  border: 1px solid #cdeee8;
  border-radius: 999px;
  background: #fff;
  color: #0b6e68;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: 0.16s;
}
.nav-charge:hover {
  background: #effaf8;
  border-color: #92ded5;
}
.nav-pts {
  display: inline-flex;
  align-items: center;
  padding: 6px 12px;
  border: none;
  border-radius: 999px;
  background: #effaf8;
  color: #0b6e68;
  font-size: 12.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: background 0.16s ease;
}
.nav-pts:hover {
  background: #d9f3ef;
}
.nav-admin {
  padding: 6px 12px;
  border-radius: 9px;
  color: #3d6570;
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
  transition: 0.16s;
}
.nav-admin:hover {
  background: #effaf8;
  color: #12a594;
}
.nav-admin.on {
  background: #dff4f1;
  color: #0e8f84;
}
.nav-user {
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
  color: #0b6e68;
}
.nav-quit {
  padding: 6px 12px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: #7c99a1;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: 0.16s;
}
.nav-quit:hover {
  background: #f3fafa;
  color: #0b6e68;
}

@media (max-width: 820px) {
  .nav-inner {
    height: 60px;
    gap: 8px;
    padding: 0 12px;
  }
  .brand-txt {
    display: none;
  }
  .nav-links {
    margin-left: 0;
    gap: 2px;
    min-width: 0;
    flex: 1 1 auto;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .nav-link {
    padding: 8px 9px;
    font-size: 12.5px;
  }
  .nav-right {
    gap: 6px;
  }
  .nav-charge,
  .nav-user {
    display: none;
  }
  .nav-admin {
    padding: 6px 9px;
    font-size: 12.5px;
  }
}
</style>
