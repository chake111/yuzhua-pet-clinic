/// <reference types="vite/client" />
/// <reference types="element-plus/global" />

import type { Directive } from 'vue'
import type { HomeVo } from './api/types.ts'

declare module 'vue' {
  export interface GlobalDirectives {
    vLoading: Directive<HTMLElement, boolean>
  }
}

export interface HomePrefetchRecord {
  ts: number
  promise: Promise<HomeVo | null>
}

declare global {
  interface Window {
    __YUZHUA_HOME_PREFETCH__?: HomePrefetchRecord
  }
}
