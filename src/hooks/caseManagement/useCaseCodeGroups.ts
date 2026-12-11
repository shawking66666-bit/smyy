import { ref, type Ref } from 'vue'
import type { OutsourcedCase } from '@/api/outsourcedCases'
import type { UploadFile, CodeGroup } from '@/types/caseManagement'
import { caseCodeGroupLabel, groupCaseCodeFiles } from '@/utils/caseCodeGroups'

export function useCaseCodeGroups(formError: Ref<string>, readAsUploadFiles: (files: File[]) => Promise<UploadFile[]>) {

  const codeGroups = ref<CodeGroup[]>([])

  let nextCodeGroupId = 1
  return { codeGroups, createCodeGroup, restoreCodeGroups, addCodeGroup, removeCodeGroup, moveCodeGroup, addCodeFiles, dropCodeFiles, removeCodeFile, moveCodeFileToGroup, moveCodeFile, flattenCodeFiles }

  /** 代码分组候选题号；与 animationSegments 的 key 口径一致。 */
  function codeStepOf(index: number): string {
    return index === 0 ? 'global' : `problem${index}`
  }

  function createCodeGroup(index: number): CodeGroup {
    return {
      id: nextCodeGroupId++,
      step: codeStepOf(index),
      label: caseCodeGroupLabel(codeStepOf(index)),
      files: [],
    }
  }

  /* ── 代码：按题分组 ────────────────────────────────────────────── */

  /**
   * 编辑态还原代码分组。
   *
   * 老数据没有 step 字段（全部平铺在 code/ 下），统一归到「全局 / 预处理」；
   * 新数据按 step 建组，按 order 恢复分组和组内顺序。
   */
  function restoreCodeGroups(item?: OutsourcedCase) {
    codeGroups.value = []
    const raw = item?.codeFilesJson
    let parsed: UploadFile[] = []
    if (raw) {
      try {
        const json = JSON.parse(raw)
        if (Array.isArray(json)) parsed = json.filter((file) => file?.name)
      } catch {
        parsed = []
      }
    }
    if (!parsed.length && item?.codeText) {
      parsed = [
        {
          name: item.codeFileName?.split('/').pop() || 'main.py',
          text: item.codeText,
          size: item.codeText.length,
        },
      ]
    }
    if (!parsed.length) {
      codeGroups.value = [createCodeGroup(0)]
      return
    }
    for (const { step, label, files } of groupCaseCodeFiles(parsed)) {
      codeGroups.value.push({ id: nextCodeGroupId++, step, label, files })
    }
  }

  function addCodeGroup() {
    for (let index = 1; index <= 9; index++) {
      if (!codeGroups.value.some(group => group.step === codeStepOf(index))) {
        codeGroups.value.push(createCodeGroup(index))
        return
      }
    }
    formError.value = '最多可以添加九个问题章节'
  }

  function removeCodeGroup(id: number) {
    if (codeGroups.value.length <= 1) return
    codeGroups.value = codeGroups.value.filter((group) => group.id !== id)
  }

  function moveCodeGroup(id: number, delta: number) {
    const index = codeGroups.value.findIndex((group) => group.id === id)
    const target = index + delta
    if (index < 0 || target < 0 || target >= codeGroups.value.length) return
    const [moved] = codeGroups.value.splice(index, 1)
    codeGroups.value.splice(target, 0, moved)
  }

  async function addCodeFiles(event: Event, groupId: number) {
    const input = event.target as HTMLInputElement
    const selected = Array.from(input.files || [])
    input.value = ''
    const group = codeGroups.value.find((item) => item.id === groupId)
    if (!group) return
    try {
      group.files.push(...(await readAsUploadFiles(selected)))
    } catch (e) {
      formError.value = e instanceof Error ? e.message : '文件读取失败'
    }
  }

  async function dropCodeFiles(event: DragEvent, groupId: number) {
    const group = codeGroups.value.find((item) => item.id === groupId)
    if (!group) return
    try {
      group.files.push(...(await readAsUploadFiles(Array.from(event.dataTransfer?.files || []))))
    } catch (e) {
      formError.value = e instanceof Error ? e.message : '文件读取失败'
    }
  }

  function removeCodeFile(groupId: number, index: number) {
    const group = codeGroups.value.find((item) => item.id === groupId)
    group?.files.splice(index, 1)
  }

  function moveCodeFileToGroup(source: CodeGroup, index: number, event: Event) {
    const select = event.target as HTMLSelectElement
    const target = codeGroups.value.find(group => group.id === Number(select.value))
    select.value = ''
    if (!target) return
    const file = source.files[index]
    if (target.files.some(item => item.name === file.name)) {
      formError.value = '目标分组已包含同名文件'
      return
    }
    source.files.splice(index, 1)
    target.files.push(file)
  }

  function moveCodeFile(groupId: number, index: number, delta: number) {
    const group = codeGroups.value.find((item) => item.id === groupId)
    if (!group) return
    const target = index + delta
    if (target < 0 || target >= group.files.length) return
    const [moved] = group.files.splice(index, 1)
    group.files.splice(target, 0, moved)
  }

  /** 分组里的文件铺平成提交用的 codeFiles，每条带 step + order。 */
  function flattenCodeFiles(): UploadFile[] {
    const out: UploadFile[] = []
    codeGroups.value.forEach((group) => {
      group.files.forEach((file) => {
        out.push({ ...file, step: group.step, groupLabel: group.label.trim(), order: out.length + 1 })
      })
    })
    return out
  }
}
