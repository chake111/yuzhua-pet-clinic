import { useRoute, useRouter } from 'vue-router'
import { readFilters, writeFilters } from '../domain/adminFilters.ts'

export function useRouteQuerySync<T extends object>(filters: T) {
  const router = useRouter()
  const route = useRoute()
  const defaults = { ...filters }
  Object.assign(filters, readFilters(filters, route.query))
  function sync(extra: Record<string, string | undefined> = {}) {
    const query = { ...writeFilters(filters), ...extra }
    const target = { path: route.path, query }
    if (router.resolve(target).fullPath !== route.fullPath) void router.replace(target)
  }
  return { sync, reset: () => Object.assign(filters, defaults) }
}
