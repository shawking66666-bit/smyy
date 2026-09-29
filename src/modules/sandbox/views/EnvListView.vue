<template>
  <div class="env-list">
    <div class="head">
      <h1>沙箱环境</h1>
      <p class="lead">
        一道赛题对应一个沙箱环境。环境与会话绑定：同一道题里的所有问题共用一个环境，
        问题一写的文件问题二、问题四都能直接读。
      </p>
    </div>

    <div v-if="isMock" class="mock-note">
      <span class="mock-flag">MOCK 演示数据</span>
      <span>当前是本地演示模式（VITE_SANDBOX_MODE=mock）：界面与交互完整，但不连后端、数据是假的。要看真实环境，把 .env.local 里这一项切成 real。</span>
    </div>

    <!-- 代码台入口：不经智能体就能跑，是当前唯一可立即验证的通道 -->
    <div class="bench-entry" @click="router.push('/sandbox/bench')">
      <div class="be-left">
        <div class="be-title">代码台</div>
        <div class="be-desc">
          两条来源：已备好的 {{ snippetCount }} 段 2026 C 题解题代码，
          以及会话产物目录里的文件（智能体生成的那份）。
          打开后可以直接改、就地跑、再存回产物目录 —— 不经智能体，点一下就看结果。
        </div>
      </div>
      <button class="btn primary">打开代码台</button>
    </div>

    <div class="cards">
      <div v-for="p in problems" :key="p.id" class="card">
        <div class="card-top">
          <span class="year">{{ p.year }}</span>
          <span v-if="p.note" class="note">{{ p.note }}</span>
        </div>

        <h2>{{ p.title }}</h2>

        <div class="qs">
          <span v-for="q in p.questions" :key="q" class="q">{{ q }}</span>
        </div>

        <div class="card-foot">
          <div class="env-state">
            <span class="state-dot" />
            <span>环境按会话创建</span>
          </div>
          <button class="btn primary" @click="enter(p.id)">进入工作台</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'
import { PROBLEMS } from '@/modules/sandbox/data/problems'
import { BUILTIN_SNIPPETS } from '@/modules/sandbox/data/builtinCode'
import { useProblemSessionStore } from '@/modules/sandbox/stores/problemSession'
import { IS_MOCK } from '@/modules/sandbox/config'

const router = useRouter()
const ps = useProblemSessionStore()
const problems = PROBLEMS
const isMock = IS_MOCK
const snippetCount = BUILTIN_SNIPPETS.length

/** 进入某题：先把「一题一会话」的映射建好（幂等），再跳工作台 */
function enter(problemId: string): void {
  ps.enterProblem(problemId)
  void router.push(`/sandbox/work/${problemId}`)
}
</script>

<style scoped lang="scss">
.env-list {
  height: 100%;
  overflow: auto;
  padding: 28px 32px 40px;
}

.head {
  max-width: 760px;

  h1 {
    margin: 0 0 8px;
    font-size: 22px;
    color: var(--c-ink);
  }

  .lead {
    margin: 0;
    color: var(--c-muted);
    font-size: 13px;
    line-height: 1.8;
  }
}

.mock-note {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 18px 0 4px;
  padding: 10px 14px;
  background: #fdf6e9;
  border: 1px solid #f0dcc0;
  border-radius: var(--radius);
  color: var(--c-warn-ink);
  font-size: 13px;
}

.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
  gap: 16px;
  margin-top: 22px;
}

.bench-entry {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: 18px;
  padding: 14px 18px;
  background: var(--c-primary-soft);
  border: 1px solid var(--c-primary);
  border-radius: var(--radius);
  cursor: pointer;
  transition: box-shadow 0.15s ease;

  &:hover { box-shadow: var(--shadow-md); }

  .be-left { flex: 1; }

  .be-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--c-primary-ink);
    margin-bottom: 4px;
  }

  .be-desc {
    font-size: 12px;
    color: var(--c-ink-2);
    line-height: 1.7;
  }
}

.card {
  display: flex;
  flex-direction: column;
  padding: 16px 18px;
  background: var(--c-surface);
  border: 1px solid var(--c-line);
  border-radius: var(--radius);
  box-shadow: var(--shadow-sm);
  transition: box-shadow 0.15s ease, border-color 0.15s ease;

  &:hover {
    border-color: var(--c-line-strong);
    box-shadow: var(--shadow-md);
  }

  h2 {
    margin: 10px 0 12px;
    font-size: 15px;
    line-height: 1.5;
    color: var(--c-ink);
    font-weight: 600;
  }
}

.card-top {
  display: flex;
  align-items: center;
  gap: 8px;

  .year {
    padding: 1px 8px;
    border-radius: var(--radius-sm);
    background: var(--c-primary-soft);
    color: var(--c-primary-ink);
    font-size: 12px;
    font-weight: 600;
  }

  .note {
    color: var(--c-muted);
    font-size: 12px;
  }
}

.qs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 16px;

  .q {
    padding: 2px 8px;
    border: 1px solid var(--c-line);
    border-radius: 999px;
    color: var(--c-ink-2);
    font-size: 12px;
  }
}

.card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px dashed var(--c-line);
}

.env-state {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--c-muted);
  font-size: 12px;

  .state-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--c-primary);
  }
}
</style>
