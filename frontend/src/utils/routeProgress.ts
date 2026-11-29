import { ref, type Ref } from 'vue'
import { isNavigationFailure, NavigationFailureType } from 'vue-router'

export const routeProgressActive: Ref<boolean> = ref(false)

export function startRouteProgress(): void {
  routeProgressActive.value = true
}

export function finishRouteProgress(): void {
  routeProgressActive.value = false
}

export function handleRouteAfterEach(failure: unknown): void {
  if (isNavigationFailure(failure, NavigationFailureType.cancelled)) return
  finishRouteProgress()
}
