import { useRouter } from 'vue-router'

export function useSafeBack(fallback: string) {
  const router = useRouter()
  return () => {
    const path: unknown = (history.state as { back?: unknown } | null)?.back
    if (typeof path === 'string' && /^\/(?![/\\])/.test(path) &&
      path.startsWith('/admin/') === fallback.startsWith('/admin/') &&
      !/^\/(admin\/)?(login|register)([/?#]|$)/.test(path) && router.resolve(path).matched.length) {
      router.back()
    } else void router.replace(fallback)
  }
}
