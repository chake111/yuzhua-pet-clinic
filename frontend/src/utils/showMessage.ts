import { h } from 'vue'
import { ElButton, ElMessage } from 'element-plus'
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/button/style/css'
import type { ToastEntry } from './toast.ts'

export function showMessage(entry: ToastEntry) {
  const options = {
    type: entry.type,
    role: entry.role,
    duration: 0,
    offset: document.querySelector('.pc-offline-bar') ? 48 : 20,
    onMouseenter: entry.pause,
    onMouseleave: entry.resume,
    onFocusin: entry.pause,
    onFocusout: entry.resume,
    onClose: entry.close,
    message: () => h('span', { class: 'pc-toast' }, [
      entry.text,
      h(ElButton, { text: true, 'aria-label': '关闭提示', onClick: entry.close }, () => '×')
    ])
  }
  return ElMessage(options)
}
