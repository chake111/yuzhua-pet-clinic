/// <reference types="vite/client" />
/// <reference types="element-plus/global" />

import type { Directive } from 'vue'

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, never>, Record<string, never>, unknown>
  export default component
}

declare module 'vue' {
  export interface GlobalDirectives {
    vLoading: Directive<HTMLElement, boolean>
  }
}

export interface HomePrefetchRecord {
  ts: number
  promise: Promise<unknown>
}

declare global {
  interface Window {
    __YUZHUA_HOME_PREFETCH__?: HomePrefetchRecord
  }
}
