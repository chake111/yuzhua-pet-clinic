// 原因: 明确取消与关闭弹窗分开处理，只有明确放弃才能删除草稿。
export const confirmation = {
  async ask(message: string, title: string, confirmButtonText = '确定', cancelButtonText = '取消') {
    const { ElMessageBox } = await import('./messageBox.ts')
    try {
      await ElMessageBox.confirm(message, title, {
        confirmButtonText, cancelButtonText, distinguishCancelAndClose: true, closeOnClickModal: false
      })
      return true
    } catch (action) {
      if (action === 'cancel') return false
      if (action === 'close') return undefined
      throw action
    }
  }
}
