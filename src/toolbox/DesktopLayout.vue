<script lang="ts" setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { invoke } from '@tauri-apps/api/core'
import { pinyin } from 'pinyin-pro'
import { isDark, toggleTheme } from '../host/theme'
import { closeAction } from '../host/closeAction'
import { backgroundOpacity, backgroundUrl } from '../host/background'
import { prettyAccelerator, toggleShortcut } from '../host/shortcuts'
import { categories, type Tool } from './tools'
import { useFavorites } from './favorites'

const props = defineProps<{
  /** 已打开的工具标签（按打开顺序） */
  tabs: Tool[]
  /** 当前激活的工具 code，空串表示显示首页 */
  activeCode: string
}>()

const emit = defineEmits<{
  select: [code: string]
  close: [code: string]
  'close-all': []
  'close-others': [code: string]
  'close-left': [code: string]
  'close-right': [code: string]
  'open-settings': []
}>()

/**
 * 当前窗口句柄。桌面版没有宿主代劳，最小化/最大化/关闭都要前端主动调。
 * 这些方法最终通过 IPC 让 Rust 侧操作原生窗口，需要 capabilities 里声明对应权限。
 */
const win = getCurrentWindow()

const keyword = ref('')
const searchRef = ref<HTMLInputElement | null>(null)

/** 搜索索引：中文名 / code / 拼音全拼 / 拼音首字母。工具是静态清单，一次建好 */
const searchIndex = categories.flatMap((cat) => cat.tools).map((tool) => {
  const full = pinyin(tool.explain, { toneType: 'none', type: 'string' }).replace(/\s/g, '')
  const first = pinyin(tool.explain, { pattern: 'first', toneType: 'none', type: 'string' }).replace(/\s/g, '')
  return { tool, hay: `${tool.explain}\n${tool.code}\n${full}\n${first}`.toLowerCase() }
})

/** 有关键字时切换成扁平搜索结果，为空时走分类列表 */
const searchResults = computed<Tool[] | null>(() => {
  const kw = keyword.value.trim().toLowerCase()
  if (!kw) return null
  return searchIndex.filter((row) => row.hay.includes(kw)).map((row) => row.tool)
})

function isActive(tool: Tool): boolean {
  return tool.code === props.activeCode
}

/** Enter 直接打开第一个匹配项——只在输入框里敲关键字，比鼠标点更快 */
function openFirstMatch() {
  const first = searchResults.value?.[0]
  if (first) {
    emit('select', first.code)
    keyword.value = ''
  }
}

function minimize() {
  void win.minimize()
}

function toggleMaximize() {
  void win.toggleMaximize()
}

/** 关闭按钮：Rust 侧拦截 CloseRequested，按关闭动作设置分流（收进托盘 / 直接退出） */
function closeWindow() {
  void win.close()
}

function focusSearch() {
  searchRef.value?.focus()
  searchRef.value?.select()
}

defineExpose({ focusSearch })

// ---------- 窗口位置/大小记忆 ----------
// Rust 侧只负责读写配置目录里的 JSON；前端在移动/缩放后防抖上报。
// 最大化时不能用全屏几何覆盖：上报「最后一次正常几何 + maximized 标记」。
const lastNormal = ref<{ x: number; y: number; width: number; height: number } | null>(null)
let saveTimer: number | undefined
const winUnlisteners: (() => void)[] = []

async function captureNormal() {
  const scale = await win.scaleFactor()
  const pos = (await win.outerPosition()).toLogical(scale)
  const size = (await win.innerSize()).toLogical(scale)
  lastNormal.value = {
    x: Math.round(pos.x),
    y: Math.round(pos.y),
    width: size.width,
    height: size.height,
  }
}

async function reportWindowState() {
  const maximized = await win.isMaximized()
  if (!maximized) await captureNormal()
  const geom = lastNormal.value
  if (!geom) return
  void invoke('save_window_state', { state: { ...geom, maximized } })
}

function scheduleSaveWindowState() {
  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => void reportWindowState(), 400)
}

onMounted(async () => {
  // 先记一次初始几何，否则启动即最大化时没有正常几何可上报
  if (!(await win.isMaximized())) await captureNormal()
  winUnlisteners.push(
    await win.onMoved(scheduleSaveWindowState),
    await win.onResized(scheduleSaveWindowState)
  )
})

onUnmounted(() => {
  window.clearTimeout(saveTimer)
  winUnlisteners.forEach((off) => off())
})

// ---------- 标签右键菜单 ----------
/** 当前弹出的菜单：坐标 + 目标标签 code，null 表示未弹出 */
const ctxMenu = ref<{ x: number; y: number; code: string } | null>(null)
const ctxMenuRef = ref<HTMLElement | null>(null)

function openTabMenu(event: MouseEvent, code: string) {
  ctxMenu.value = { x: event.clientX, y: event.clientY, code }
  // 贴近右/下边缘右键时菜单会出屏被裁：渲染后按实际尺寸收回视口内
  nextTick(() => {
    const el = ctxMenuRef.value
    const menu = ctxMenu.value
    if (!el || !menu) return
    if (menu.x + el.offsetWidth > window.innerWidth) {
      menu.x = Math.max(4, window.innerWidth - el.offsetWidth - 4)
    }
    if (menu.y + el.offsetHeight > window.innerHeight) {
      menu.y = Math.max(4, window.innerHeight - el.offsetHeight - 4)
    }
  })
}

/** 菜单项点击；点空白处由遮罩层直接关掉菜单 */
function runCtx(action: 'close' | 'close-others' | 'close-left' | 'close-right' | 'close-all') {
  const menu = ctxMenu.value
  ctxMenu.value = null
  if (!menu) return
  if (action === 'close') emit('close', menu.code)
  else if (action === 'close-others') emit('close-others', menu.code)
  else if (action === 'close-left') emit('close-left', menu.code)
  else if (action === 'close-right') emit('close-right', menu.code)
  else emit('close-all')
}

/** 中键关标签：在同一标签上抬起才关（与浏览器手感一致），按住或拖走不触发 */
const middlePress = ref<string | null>(null)

function onTabMiddleUp(code: string) {
  if (middlePress.value === code) emit('close', code)
  middlePress.value = null
}

/** 该标签左边/右边还有别的标签时，「关闭左侧/右侧」才有意义 */function hasTabsLeftOf(code: string): boolean {
  const idx = props.tabs.findIndex((tab) => tab.code === code)
  return idx > 0
}

function hasTabsRightOf(code: string): boolean {
  const idx = props.tabs.findIndex((tab) => tab.code === code)
  return idx !== -1 && idx < props.tabs.length - 1
}

// ---------- 状态栏 / 关闭按钮文案 ----------
// 快捷键和关闭行为都可自定义，写死文案会在用户改设置后失真，统一读响应式配置

const toggleHint = computed(() =>
  toggleShortcut.value ? `${prettyAccelerator(toggleShortcut.value)} 唤起 / 隐藏` : '未设置唤起快捷键'
)

const closeHint = computed(() =>
  closeAction.value === 'tray' ? '关闭窗口后驻留托盘' : '关闭窗口后直接退出'
)

const closeBtnTitle = computed(() => (closeAction.value === 'tray' ? '隐藏到托盘' : '退出'))

// ---------- 标签条横向滚动 ----------

const tabbarRef = ref<HTMLElement | null>(null)

/** 标签条只有横向溢出，竖向滚轮量转成横向滚动，否则滚轮在标签条上无任何效果 */
function onTabbarWheel(event: WheelEvent) {
  const el = tabbarRef.value
  if (!el || !event.deltaY) return
  event.preventDefault()
  el.scrollLeft += event.deltaY
}

/** 切换 / 新开标签后把激活标签滚进视区，标签多时否则看不见当前在哪一页。
 * 不用 smooth：快捷键唤起窗口的瞬间页面可能仍处于隐藏态，平滑动画会被暂停而滚不到位 */
watch(
  () => props.activeCode,
  () => {
    nextTick(() => {
      tabbarRef.value
        ?.querySelector('.tab.active')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  }
)

// ---------- 侧边栏收藏 ----------
// 星标按钮点一下即收藏（收藏 = 提到侧边栏最上方的「收藏」分组，原分类里隐藏）。
// 状态在 favorites.ts 里维护：主页的收藏栏要和这里共用同一份。

const { favoriteTools, isFavorite, toggleFavorite } = useFavorites()
</script>

<template>
  <div
    class="app-root"
    :class="{ 'has-bg': !!backgroundUrl }"
    :style="{ '--bg-veil': `${100 - backgroundOpacity}%` }"
  >
    <!-- 全局背景层：自身不透明，透出程度统一由壳面的 --bg-veil 罩控制 -->
    <div v-if="backgroundUrl" class="bg-layer" :style="{ backgroundImage: `url('${backgroundUrl}')` }"></div>
    <!-- data-tauri-drag-region 标记可拖拽区域：按住这里能移动无边框窗口，双击最大化 -->
    <header class="titlebar" data-tauri-drag-region>
      <div class="brand" data-tauri-drag-region>
        <span class="brand-mark"></span>
        <span class="brand-name" data-tauri-drag-region>开发百宝箱</span>
      </div>

      <!-- 搜索框两侧的空白行也标记为可拖拽；输入框本身不带标记，不影响聚焦输入 -->
      <div class="search-wrap" data-tauri-drag-region>
        <input
          ref="searchRef"
          v-model="keyword"
          class="search-input"
          type="text"
          placeholder="搜索工具，Enter 打开"
          spellcheck="false"
          @keydown.enter.prevent="openFirstMatch"
          @keydown.esc="keyword = ''"
        />
      </div>

      <div class="win-controls">
        <button class="win-btn" :title="isDark ? '切换到浅色' : '切换到深色'" @click="toggleTheme">
          <svg v-if="isDark" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <circle cx="6" cy="6" r="2.6" fill="currentColor" />
            <path
              d="M6 .8v1.4M6 9.8v1.4M.8 6h1.4M9.8 6h1.4M2.3 2.3l1 1M8.7 8.7l1 1M9.7 2.3l-1 1M3.3 8.7l-1 1"
              stroke="currentColor"
              stroke-width="1.1"
              stroke-linecap="round"
            />
          </svg>
          <svg v-else width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path
              d="M9.8 7.4A4.2 4.2 0 0 1 4.6 2.2a4.4 4.4 0 1 0 5.2 5.2z"
              fill="currentColor"
            />
          </svg>
        </button>
        <button class="win-btn" title="设置（Ctrl+,）" @click="emit('open-settings')">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path
              d="M1 3.5h10M1 8.5h10"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
            />
            <circle cx="4" cy="3.5" r="1.5" fill="currentColor" />
            <circle cx="8" cy="8.5" r="1.5" fill="currentColor" />
          </svg>
        </button>
        <button class="win-btn" title="最小化" @click="minimize">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M2 5h6" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
          </svg>
        </button>
        <button class="win-btn" title="最大化 / 还原" @click="toggleMaximize">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <rect
              x="2.2"
              y="2.2"
              width="5.6"
              height="5.6"
              rx="1"
              fill="none"
              stroke="currentColor"
              stroke-width="1.2"
            />
          </svg>
        </button>
        <button class="win-btn win-btn-close" :title="closeBtnTitle" @click="closeWindow">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path
              d="M2.5 2.5l5 5M7.5 2.5l-5 5"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>
    </header>

    <div class="body">
      <aside class="sidebar">
        <template v-if="searchResults">
          <div class="cat-title">搜索结果 {{ searchResults.length }}</div>
          <div
            v-for="tool in searchResults"
            :key="tool.code"
            class="tool-item"
            :class="{ active: isActive(tool) }"
            @click="emit('select', tool.code)"
          >
            <span class="tool-name">{{ tool.explain }}</span>
            <span
              class="star-btn"
              :class="{ on: isFavorite(tool.code) }"
              :title="isFavorite(tool.code) ? '取消收藏' : '收藏'"
              @click.stop="toggleFavorite(tool.code)"
            >
              <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
                <path
                  d="M8 1.6l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.4l-3.8 2 .7-4.3-3.1-3 4.3-.6z"
                />
              </svg>
            </span>
          </div>
          <div v-if="!searchResults.length" class="sidebar-empty">没有匹配的工具</div>
        </template>

        <template v-else>
          <!-- 收藏区：点星标收藏，收藏的工具从原分类隐藏 -->
          <template v-if="favoriteTools.length">
            <div class="cat-title">收藏</div>
            <div
              v-for="tool in favoriteTools"
              :key="tool.code"
              class="tool-item"
              :class="{ active: isActive(tool) }"
              @click="emit('select', tool.code)"
            >
              <span class="tool-name">{{ tool.explain }}</span>
              <span class="star-btn on" title="取消收藏" @click.stop="toggleFavorite(tool.code)">
                <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
                  <path
                    d="M8 1.6l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.4l-3.8 2 .7-4.3-3.1-3 4.3-.6z"
                  />
                </svg>
              </span>
            </div>
          </template>

          <div v-for="cat in categories" :key="cat.code" class="cat-block">
            <div class="cat-title">{{ cat.name }}</div>
            <div
              v-for="tool in cat.tools"
              :key="tool.code"
              class="tool-item"
              :class="{ active: isActive(tool) }"
              @click="emit('select', tool.code)"
            >
              <span class="tool-name">{{ tool.explain }}</span>
              <span
                class="star-btn"
                :class="{ on: isFavorite(tool.code) }"
                :title="isFavorite(tool.code) ? '取消收藏' : '收藏'"
                @click.stop="toggleFavorite(tool.code)"
              >
                <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true">
                  <path
                    d="M8 1.6l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.4l-3.8 2 .7-4.3-3.1-3 4.3-.6z"
                  />
                </svg>
              </span>
            </div>
          </div>
        </template>
      </aside>

      <main class="content">
        <!-- 主页 tab 常驻，不允许关闭；activeCode 为空串时激活 -->
        <div ref="tabbarRef" class="tabbar" @wheel="onTabbarWheel">
          <div class="tab home-tab" :class="{ active: activeCode === '' }" @click="emit('select', '')">
            <span class="tab-name">主页</span>
          </div>
          <div
            v-for="tab in tabs"
            :key="tab.code"
            class="tab"
            :class="{ active: tab.code === activeCode }"
            @click="emit('select', tab.code)"
            @mousedown.middle.prevent="middlePress = tab.code"
            @mouseup.middle.prevent="onTabMiddleUp(tab.code)"
            @contextmenu.prevent="openTabMenu($event, tab.code)"
          >
            <span class="tab-name">{{ tab.explain }}</span>
            <span class="tab-close" title="关闭" @click.stop="emit('close', tab.code)">×</span>
          </div>
        </div>

        <div class="pane">
          <slot />
        </div>
      </main>
    </div>

    <footer class="statusbar">
      <span class="hint">{{ toggleHint }}</span>
      <span class="spacer"></span>
      <span class="hint">{{ closeHint }}</span>
    </footer>

    <!-- 标签右键菜单：透明遮罩负责点空白关闭，菜单本体浮在遮罩之上 -->
    <div v-if="ctxMenu" class="ctx-overlay" @mousedown="ctxMenu = null">
      <div
        ref="ctxMenuRef"
        class="ctx-menu"
        :style="{ left: ctxMenu.x + 'px', top: ctxMenu.y + 'px' }"
        @mousedown.stop
      >
        <div class="ctx-item" @click="runCtx('close')">关闭标签</div>
        <div class="ctx-item" @click="runCtx('close-others')">关闭其他</div>
        <div class="ctx-item" :class="{ disabled: !hasTabsLeftOf(ctxMenu.code) }" @click="runCtx('close-left')">
          关闭左侧
        </div>
        <div class="ctx-item" :class="{ disabled: !hasTabsRightOf(ctxMenu.code) }" @click="runCtx('close-right')">
          关闭右侧
        </div>
        <div class="ctx-sep"></div>
        <div class="ctx-item" @click="runCtx('close-all')">关闭全部</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.app-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--app-bg);
  color: var(--app-text);
}

/* ---------- 全局背景 ---------- */
/* 背景层 z 轴 0：压在 body 的普通流背景之上；三块壳面抬到 z 轴 1 并半透明透出图片。
   不能用负 z 轴——html/body 都设了不透明背景，负 z 层会被 body 背景盖住 */
.bg-layer {
  position: fixed;
  inset: 0;
  z-index: 0;
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;
  pointer-events: none;
}

.has-bg > .titlebar,
.has-bg > .body,
.has-bg > .statusbar {
  position: relative;
  z-index: 1;
}

/* 透出程度统一由 --bg-veil（= 100 - 透明度设置）控制，壳面与内容区同一比例，
   不会出现菜单和主页面透明度不一致；右键菜单等浮层不在此列，保持不透明 */
.has-bg .titlebar,
.has-bg .statusbar {
  background: color-mix(in srgb, var(--app-titlebar) var(--bg-veil), transparent);
}

.has-bg .sidebar,
.has-bg .tabbar {
  background: color-mix(in srgb, var(--app-bg-soft) var(--bg-veil), transparent);
}

.has-bg .pane {
  background: color-mix(in srgb, var(--app-bg) var(--bg-veil), transparent);
}

/* 卡片/按钮/表格等元素表面跟随同一透明度：--bg-* 换半透明版本，
   Element Plus 表面变量映射到同色系，否则按钮表格不透明会挡住背景；
   弹窗/消息等浮层挂在 body 下不受影响，保持不透明 */
.app-root.has-bg {
  --bg-card: color-mix(in srgb, var(--solid-card) var(--bg-veil), transparent);
  --bg-title: color-mix(in srgb, var(--solid-title) var(--bg-veil), transparent);
  --bg-hover: color-mix(in srgb, var(--solid-hover) var(--bg-veil), transparent);
  --bg-main: color-mix(in srgb, var(--solid-main) var(--bg-veil), transparent);
  --el-bg-color: var(--bg-card);
  --el-bg-color-overlay: var(--bg-card);
  --el-fill-color-blank: var(--bg-card);
  --el-fill-color-light: var(--bg-hover);
  --el-fill-color-lighter: var(--bg-card);
}

/* ---------- 标题栏 ---------- */
.titlebar {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 40px;
  flex-shrink: 0;
  padding: 0 0 0 14px;
  background: var(--app-titlebar);
  border-bottom: 1px solid var(--app-border);
}

.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.brand-mark {
  width: 12px;
  height: 12px;
  border-radius: 3px;
  background: var(--app-accent);
}

.brand-name {
  font-size: 13px;
  font-weight: 500;
}

.search-wrap {
  flex: 1;
  display: flex;
  justify-content: center;
  min-width: 0;
}

.search-input {
  width: 100%;
  max-width: 420px;
  height: 26px;
  padding: 0 10px;
  font-size: 12px;
  color: var(--app-text);
  background: var(--app-bg);
  border: 1px solid var(--app-border);
  border-radius: 6px;
  outline: none;
}

.search-input::placeholder {
  color: var(--app-text-soft);
}

.search-input:focus {
  border-color: var(--app-accent);
}

.win-controls {
  display: flex;
  flex-shrink: 0;
  height: 100%;
}

.win-btn {
  width: 44px;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  color: var(--app-text-soft);
  cursor: pointer;
  transition: background 0.12s, color 0.12s;
}

.win-btn:hover {
  background: var(--app-hover);
  color: var(--app-text);
}

.win-btn-close:hover {
  background: #e5484d;
  color: #fff;
}

/* ---------- 主体 ---------- */
.body {
  flex: 1;
  display: flex;
  min-height: 0;
}

.sidebar {
  width: 208px;
  flex-shrink: 0;
  padding: 8px 0 14px;
  overflow-y: auto;
  background: var(--app-bg-soft);
  border-right: 1px solid var(--app-border);
}

.cat-block {
  margin-bottom: 6px;
}

.cat-title {
  padding: 10px 16px 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--app-text-soft);
  letter-spacing: 0.5px;
}

/* 菜单项做成圆角悬浮块：比通栏左划线更现代，点击热区也更大 */
.tool-item {
  margin: 0 8px;
  padding: 8px 12px;
  font-size: 13.5px;
  line-height: 1.4;
  cursor: pointer;
  border-radius: 8px;
  transition: background 0.12s, color 0.12s;
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.tool-item:hover {
  background: var(--app-hover);
}

.tool-item.active {
  background: var(--app-active);
  color: var(--app-accent);
  font-weight: 600;
}

.tool-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 收藏星标：默认隐藏，悬停行浮现；已收藏的常亮强调色 */
.star-btn {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--app-text-soft);
  opacity: 0;
  transition: opacity 0.12s, color 0.12s;
  cursor: pointer;
  border-radius: 4px;
}

.tool-item:hover .star-btn {
  opacity: 0.7;
}

.star-btn:hover {
  opacity: 1;
  color: var(--app-accent);
}

.star-btn.on {
  opacity: 1;
  color: var(--app-accent);
}

.star-btn svg {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.2;
  stroke-linejoin: round;
}

.star-btn.on svg,
.star-btn:hover svg {
  fill: currentColor;
}

.sidebar-empty {
  padding: 12px 14px;
  font-size: 12px;
  color: var(--app-text-soft);
}

.content {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

/* ---------- 标签条 ---------- */
.tabbar {
  display: flex;
  align-items: stretch;
  gap: 2px;
  height: 32px;
  flex-shrink: 0;
  padding: 0 6px;
  overflow-x: auto;
  background: var(--app-bg-soft);
  border-bottom: 1px solid var(--app-border);
}

/* 溢出时露出细滚动条：既能拖，也是「后面还有标签」的视觉提示 */
.tabbar::-webkit-scrollbar {
  height: 5px;
}

.tabbar::-webkit-scrollbar-track {
  background: transparent;
}

.tabbar::-webkit-scrollbar-thumb {
  background: var(--app-border);
  border-radius: 3px;
}

.tabbar::-webkit-scrollbar-thumb:hover {
  background: var(--app-text-soft);
}

.tab {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  font-size: 12px;
  color: var(--app-text-soft);
  cursor: pointer;
  border-bottom: 2px solid transparent;
  white-space: nowrap;
}

.tab:hover {
  color: var(--app-text);
}

.tab.active {
  color: var(--app-accent);
  border-bottom-color: var(--app-accent);
}

/* 常驻主页 tab：无关闭按钮，稍加一点区分度 */
.home-tab {
  font-weight: 500;
}

.tab-close {
  width: 14px;
  height: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  line-height: 1;
  border-radius: 50%;
  color: inherit;
}

.tab-close:hover {
  background: var(--app-border);
}

/* ---------- 标签右键菜单 ---------- */
.ctx-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
}

.ctx-menu {
  position: fixed;
  min-width: 128px;
  padding: 4px;
  background: var(--app-bg);
  border: 1px solid var(--app-border);
  border-radius: 8px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
  z-index: 1001;
}

.ctx-item {
  padding: 7px 14px;
  font-size: 12.5px;
  border-radius: 6px;
  cursor: pointer;
  color: var(--app-text);
  transition: background 0.1s;
}

.ctx-item:hover {
  background: var(--app-hover);
}

.ctx-item.disabled {
  color: var(--app-text-soft);
  opacity: 0.5;
  pointer-events: none;
}

.ctx-sep {
  height: 1px;
  margin: 4px 6px;
  background: var(--app-border);
}

.pane {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 16px 20px 20px;
  box-sizing: border-box;
}

/* ---------- 状态栏 ---------- */
.statusbar {
  display: flex;
  align-items: center;
  height: 22px;
  flex-shrink: 0;
  padding: 0 12px;
  font-size: 11px;
  color: var(--app-text-soft);
  background: var(--app-titlebar);
  border-top: 1px solid var(--app-border);
}

.spacer {
  flex: 1;
}

.hint {
  white-space: nowrap;
}
</style>
