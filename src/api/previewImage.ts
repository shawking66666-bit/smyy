import { http } from '@/api/http'
import type { OutsourcedCase } from '@/api/outsourcedCases'

/** Generate a case cover through the SMYY business backend. */
export function generatePreviewImage(caseId: string): Promise<OutsourcedCase> {
  return http.post<OutsourcedCase>(
    `/api/smyy/admin/cases/${encodeURIComponent(caseId)}/cover/generate`,
    {},
    { timeoutMs: 300_000 },
  )
}

export function fetchPreviewImageAvailability(): Promise<{ available: boolean; hint: string }> {
  return http.get('/api/smyy/admin/cover-available', undefined, { timeoutMs: 10_000 })
}
