import { onMounted, onUnmounted, ref } from 'vue'

export function useNetworkStatus() {
  const online = ref(typeof navigator === 'undefined' || navigator.onLine !== false)
  const sync = () => { online.value = navigator.onLine }
  onMounted(() => {
    sync()
    window.addEventListener('online', sync)
    window.addEventListener('offline', sync)
  })
  onUnmounted(() => {
    window.removeEventListener('online', sync)
    window.removeEventListener('offline', sync)
  })
  return online
}
