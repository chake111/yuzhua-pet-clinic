declare module '*.vue' {
  const component: import('vue').DefineComponent<Record<string, never>, Record<string, never>, unknown>
  export default component
}

declare module '@/components/PetPicker.vue' {
  const component: import('vue').DefineComponent<Record<string, never>, Record<string, never>, unknown>
  export function pickAfterLoad(
    list: readonly import('./api/types.ts').PetVo[],
    currentId: number | null | undefined,
    keep?: boolean
  ): number | null
  export default component
}
