/**
 * 全局背景：图片由 Rust 复制进数据目录（源文件移动/删除不影响），前端拿 data URL 当 CSS 背景；
 * 透明度持久化在 localStorage。url 为空串表示未设置背景。
 */
import { ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { storage } from './index'

const KEY = 'devbox.background'
const DEFAULT_OPACITY = 20

export const backgroundUrl = ref('')
export const backgroundOpacity = ref(loadOpacity())

function loadOpacity(): number {
  try {
    const raw = storage.get(KEY)
    const opacity = raw ? (JSON.parse(raw) as { opacity?: unknown }).opacity : undefined
    if (typeof opacity === 'number' && opacity >= 5 && opacity <= 100) return opacity
  } catch {
    // 存储损坏时回落默认值
  }
  return DEFAULT_OPACITY
}

export function setOpacity(value: number) {
  backgroundOpacity.value = value
  storage.set(KEY, JSON.stringify({ opacity: value }))
}

/** 从 Rust 拉当前背景图；失败按无背景处理 */
export async function loadBackground() {
  try {
    backgroundUrl.value = (await invoke<string | null>('get_background')) ?? ''
  } catch {
    backgroundUrl.value = ''
  }
}

/** 选图并落盘到数据目录；取消选择时不动现有背景 */
export async function chooseBackground() {
  const picked = await invoke<string | null>('pick_image')
  if (!picked) return
  await invoke('set_background', { path: picked })
  await loadBackground()
}

export async function clearBackground() {
  await invoke('set_background', { path: null })
  backgroundUrl.value = ''
}
