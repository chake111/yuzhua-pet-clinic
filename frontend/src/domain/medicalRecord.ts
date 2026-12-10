export interface MedicalRecordFields {
  chiefComplaint?: string | null
  physicalExam?: string | null
  diagnosis?: string | null
  prescription?: string | null
  treatment?: string | null
  advice?: string | null
}

export interface MedicalRecordBlock {
  readonly label: string
  readonly value: string
  readonly strong?: boolean
}

export function medicalRecordBlocks(record: MedicalRecordFields | null | undefined): MedicalRecordBlock[] {
  if (!record) return []
  const candidates: Array<{ label: string; value: string | null | undefined; strong?: boolean }> = [
    { label: '主诉', value: record.chiefComplaint },
    { label: '体格检查', value: record.physicalExam },
    { label: '诊断结论', value: record.diagnosis, strong: true },
    { label: '处方 / 用药建议', value: record.prescription },
    { label: '处置措施', value: record.treatment },
    { label: '医嘱', value: record.advice }
  ]
  return candidates.filter((b): b is MedicalRecordBlock => Boolean(b.value))
}
