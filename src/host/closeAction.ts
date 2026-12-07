/**
 * 关闭动作：'tray' = 点 ✕ 收进托盘；'exit' = 直接退出。
 * 值持久化在 localStorage；Rust 侧只是内存态、重启即失，所以启动时和修改时都要下发。
 */
import { ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { storage } from './index'

const KEY = 'devbox.closeAction'

export type CloseAction = 'tray' | 'exit'

export const closeAction = ref<CloseAction>(storage.get(KEY) === 'exit' ? 'exit' : 'tray')

/** 修改并持久化关闭动作，同时下发给 Rust */
export function setCloseAction(value: CloseAction) {
  closeAction.value = value
  storage.set(KEY, value)
  void syncCloseAction()
}

/** 把持久化的值下发给 Rust（Rust 内存态重启即失，启动时需补一次） */
export function syncCloseAction() {
  return invoke('set_close_action', { action: closeAction.value })
}
