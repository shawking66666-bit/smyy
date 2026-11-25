<template>
  <Transition name="invite-reward" mode="out-in" appear>
    <span :key="hint">{{ hint }}</span>
  </Transition>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { memberApi, type InviteRewards } from '@/api/member'

const rewards = ref<InviteRewards | null>(null)
const hint = computed(() => {
  if (!rewards.value) return '填写邀请码并完成注册，奖励以后台规则为准'
  const { inviter, invitee } = rewards.value
  return inviter === invitee
    ? `填写邀请码并完成注册，双方各得 ${inviter} 积分`
    : `填写邀请码并完成注册，邀请人得 ${inviter} 积分，新用户得 ${invitee} 积分`
})

onMounted(async () => {
  try {
    rewards.value = await memberApi.inviteRewards()
  } catch {
    // 奖励说明加载失败不影响注册，也不承诺固定金额。
  }
})
</script>

<style scoped>
.invite-reward-enter-active,.invite-reward-leave-active{transition:opacity .16s ease}
.invite-reward-enter-from,.invite-reward-leave-to{opacity:0}
@media(prefers-reduced-motion:reduce){.invite-reward-enter-active,.invite-reward-leave-active{transition:none}}
</style>
