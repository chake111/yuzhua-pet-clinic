const NO_ALLERGY_VALUES = new Set(['无', '暂无', '无过敏', '无已知过敏'])
const EDGE_PUNCTUATION = /^[。.,，、!！;；\s]+|[。.,，、!！;；\s]+$/g

export function hasRealAllergy(raw: string | null | undefined): boolean {
  if (raw == null) return false
  const cleaned = raw.normalize('NFKC').trim().replace(EDGE_PUNCTUATION, '')
  return cleaned !== '' && !NO_ALLERGY_VALUES.has(cleaned)
}

export function formatPetHealthSummary(
  allergy: string | null | undefined,
  medicalHistory: string | null | undefined
): string {
  const allergyText = allergy?.trim() ?? ''
  const historyText = medicalHistory?.trim() ?? ''
  if (hasRealAllergy(allergyText)) {
    return historyText ? `${allergyText}；${historyText}` : allergyText
  }
  return historyText || allergyText || '—'
}
