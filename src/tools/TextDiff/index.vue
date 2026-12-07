<script lang="ts" setup>
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { copyToClipboard } from '../../host'
import { useToolSettings } from '../../toolbox/toolSettings'
import { diffText, type CharSegment } from '../../toolbox/textDiff'

const settings = useToolSettings('textdiff')
const leftText = ref('')
const rightText = ref('')

/** 行数按「行结束符」数，末行没有换行也要算一行 */
function countLines(text: string): number {
  if (!text) return 0
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  return text.endsWith('\n') ? lines.length - 1 : lines.length
}

const leftLines = computed(() => countLines(leftText.value))
const rightLines = computed(() => countLines(rightText.value))
const hasInput = computed(() => !!leftText.value.trim() || !!rightText.value.trim())

// 实时对比：算法内部对超长文本做了降级，输入即算，省掉「点一下才出结果」的等待
const result = computed(() => diffText(leftText.value, rightText.value, settings))
const hasDiff = computed(() => result.value.rows.some((row) => row.kind !== 'equal'))

// 渲染上限：几千行 DOM 会让滚动变卡，复制用的差异文本仍是完整的
const MAX_RENDER_ROWS = 2000
const visibleRows = computed(() => result.value.rows.slice(0, MAX_RENDER_ROWS))
const truncated = computed(() => result.value.rows.length > MAX_RENDER_ROWS)

interface UniRow {
  kind: 'equal' | 'add' | 'del' | 'mod'
  noLeft?: number
  noRight?: number
  sign: string
  segs: CharSegment[]
}

/** 合并视图把一行修改拆成 -/+ 两行，用 mod 标记保留「修改」的配色 */
const unifiedRows = computed<UniRow[]>(() => {
  const out: UniRow[] = []
  for (const row of result.value.rows) {
    if (row.kind === 'mod') {
      out.push({ kind: 'mod', noLeft: row.leftNo, sign: '-', segs: row.leftSegs })
      out.push({ kind: 'mod', noRight: row.rightNo, sign: '+', segs: row.rightSegs })
    } else if (row.kind === 'del') {
      out.push({ kind: 'del', noLeft: row.leftNo, sign: '-', segs: row.leftSegs })
    } else if (row.kind === 'add') {
      out.push({ kind: 'add', noRight: row.rightNo, sign: '+', segs: row.rightSegs })
    } else {
      out.push({ kind: 'equal', noLeft: row.leftNo, noRight: row.rightNo, sign: ' ', segs: row.leftSegs })
    }
  }
  return out
})

/** 单元格底色：纯新增绿、纯删除红、修改橙、单侧缺失用浅灰 */
function cellClass(kind: 'equal' | 'add' | 'del' | 'mod', side: 'left' | 'right'): string {
  if (kind === 'equal') return 'cell-equal'
  if (kind === 'mod') return 'cell-mod'
  if (kind === 'del') return side === 'left' ? 'cell-del' : 'cell-empty'
  return side === 'right' ? 'cell-add' : 'cell-empty'
}

function segClass(seg: CharSegment): string {
  if (seg.type === 'add') return 'seg-add'
  if (seg.type === 'del') return 'seg-del'
  return 'seg-eq'
}

function swapSides() {
  const temp = leftText.value
  leftText.value = rightText.value
  rightText.value = temp
}

function clearAll() {
  leftText.value = ''
  rightText.value = ''
}

function copyDiff() {
  const text = result.value.unifiedText
  if (!text) return
  copyToClipboard(text)
    .then(() => ElMessage.success({ message: '差异已复制到剪贴板', duration: 800 }))
    .catch(() => ElMessage.error({ message: '复制失败', duration: 1000 }))
}
</script>

<template>
  <div class="text-diff">
    <h2>文本对比</h2>
    <p class="desc">左右两段文本逐行对比，行内差异精确到字符；支持并排 / 合并视图与忽略大小写、空白、空行</p>

    <div class="toolbar">
      <span class="opt-label">视图</span>
      <el-radio-group v-model="settings.viewMode" size="small">
        <el-radio-button value="split">并排</el-radio-button>
        <el-radio-button value="unified">合并</el-radio-button>
      </el-radio-group>
      <el-checkbox v-model="settings.ignoreCase" size="small">忽略大小写</el-checkbox>
      <el-checkbox v-model="settings.ignoreWhitespace" size="small">忽略空白字符</el-checkbox>
      <el-checkbox v-model="settings.ignoreBlankLines" size="small">忽略空行</el-checkbox>
      <span class="spacer" />
      <el-button link size="small" :disabled="!leftText && !rightText" @click="swapSides">交换左右</el-button>
      <el-button link size="small" :disabled="!leftText && !rightText" @click="clearAll">清空</el-button>
      <el-button size="small" type="primary" :disabled="!hasDiff" @click="copyDiff">复制差异</el-button>
    </div>

    <div class="panels">
      <div class="panel">
        <div class="panel-head">
          <span class="panel-title">原始文本</span>
          <span class="panel-stat">{{ leftLines }} 行 · {{ leftText.length }} 字符</span>
        </div>
        <el-input
          v-model="leftText"
          type="textarea"
          resize="none"
          class="input-box"
          placeholder="在此粘贴或输入原始文本…"
        />
      </div>
      <div class="panel">
        <div class="panel-head">
          <span class="panel-title">目标文本</span>
          <span class="panel-stat">{{ rightLines }} 行 · {{ rightText.length }} 字符</span>
        </div>
        <el-input
          v-model="rightText"
          type="textarea"
          resize="none"
          class="input-box"
          placeholder="在此粘贴或输入目标文本…"
        />
      </div>
    </div>

    <div v-if="hasInput" class="stats-bar">
      <span class="stat stat-add">新增 <strong>{{ result.stats.addedLines }}</strong> 行 · <strong>{{ result.stats.addedChars }}</strong> 字符</span>
      <span class="stat stat-del">删除 <strong>{{ result.stats.deletedLines }}</strong> 行 · <strong>{{ result.stats.deletedChars }}</strong> 字符</span>
      <span class="stat stat-mod">修改 <strong>{{ result.stats.modifiedLines }}</strong> 行 · <strong>{{ result.stats.modifiedChars }}</strong> 字符</span>
      <span v-if="!hasDiff" class="stat stat-same">两段文本一致</span>
    </div>

    <div class="diff-panel">
      <div class="diff-head">
        <span class="diff-title">对比结果</span>
        <span v-if="truncated" class="panel-stat">内容较多，仅显示前 {{ MAX_RENDER_ROWS }} 行，复制的差异为完整内容</span>
      </div>

      <div v-if="!hasInput" class="diff-empty">粘贴两段文本后，差异会实时显示在这里</div>
      <div v-else-if="!hasDiff" class="diff-empty">两段文本没有差异</div>

      <div v-else-if="settings.viewMode === 'split'" class="diff-scroll">
        <div class="split-row split-head">
          <span class="col-no">行</span>
          <span class="col-line">原始文本</span>
          <span class="col-no">行</span>
          <span class="col-line">目标文本</span>
        </div>
        <div v-for="(row, index) in visibleRows" :key="index" class="split-row">
          <span class="col-no">{{ row.leftNo ?? '' }}</span>
          <span class="col-line line" :class="cellClass(row.kind, 'left')">
            <span v-for="(seg, si) in row.leftSegs" :key="si" :class="segClass(seg)">{{ seg.text }}</span>
          </span>
          <span class="col-no">{{ row.rightNo ?? '' }}</span>
          <span class="col-line line" :class="cellClass(row.kind, 'right')">
            <span v-for="(seg, si) in row.rightSegs" :key="si" :class="segClass(seg)">{{ seg.text }}</span>
          </span>
        </div>
      </div>

      <div v-else class="diff-scroll">
        <div v-for="(row, index) in unifiedRows" :key="index" class="uni-row">
          <span class="col-no">{{ row.noLeft ?? '' }}</span>
          <span class="col-no">{{ row.noRight ?? '' }}</span>
          <span class="sign" :class="'sign-' + row.kind">{{ row.sign }}</span>
          <span class="line uni-line" :class="cellClass(row.kind, row.sign === '+' ? 'right' : 'left')">
            <span v-for="(seg, si) in row.segs" :key="si" :class="segClass(seg)">{{ seg.text }}</span>
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.text-diff { padding: 0; max-width: 100%; margin: 0 auto; font-size: 13px; }
h2 { margin: 0 0 4px; font-size: 20px; font-weight: 600; }
.desc { color: var(--text-secondary); margin: 0 0 12px; font-size: 13px; }

.toolbar { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; flex-wrap: wrap; }
.spacer { flex: 1; }
.opt-label { font-size: 12px; color: var(--text-secondary); }
.toolbar :deep(.el-button.is-link) { color: var(--app-accent); padding: 4px 6px; height: auto; font-size: 13px; }
.toolbar :deep(.el-button.is-link.is-disabled) { color: var(--text-secondary); }

.panels { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.panel { display: flex; flex-direction: column; min-width: 0; }
.panel-head { display: flex; align-items: baseline; gap: 8px; margin-bottom: 6px; min-height: 22px; }
.panel-title { font-size: 13px; font-weight: 500; color: var(--text-primary); }
.panel-stat { font-size: 11px; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.input-box :deep(.el-textarea__inner) {
  height: 176px;
  box-sizing: border-box;
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 13px;
  line-height: 1.5;
}

.stats-bar { display: flex; gap: 16px; padding: 8px 12px; margin: 12px 0; background: var(--bg-card); border-radius: 6px; font-size: 12px; color: var(--text-primary); flex-wrap: wrap; }
.stat strong { color: var(--text-primary); }
.stat-add { color: #67c23a; }
.stat-del { color: #f56c6c; }
.stat-mod { color: #e6a23c; }
.stat-same { color: var(--text-secondary); }

.diff-panel { background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px; }
.diff-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 8px; }
.diff-title { font-size: 13px; font-weight: 500; color: var(--text-primary); }
.diff-empty { padding: 28px 12px; text-align: center; font-size: 12px; color: var(--text-secondary); background: var(--bg-main); border-radius: 6px; }

/* 滚动容器：行高固定，长文本只在容器内滚动，不把整页撑开 */
.diff-scroll { max-height: 460px; overflow: auto; background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 6px; font-family: 'Consolas', 'Courier New', monospace; font-size: 12.5px; line-height: 1.6; }

.split-row { display: grid; grid-template-columns: 44px minmax(0, 1fr) 44px minmax(0, 1fr); }
.split-head { position: sticky; top: 0; z-index: 1; background: var(--bg-title); border-bottom: 1px solid var(--border-color); font-family: inherit; font-size: 11px; color: var(--text-secondary); }
/* 左右两栏之间的分隔线：相同行两侧都是透明底，没有线会粘成一片 */
.split-row > :nth-child(2) { border-right: 1px solid var(--border-color); }
.col-no { padding: 0 6px; text-align: right; font-size: 11px; color: var(--text-secondary); user-select: none; white-space: nowrap; }
.split-head .col-no, .split-head .col-line { padding-top: 4px; padding-bottom: 4px; }
.col-line { padding: 0 8px; min-width: 0; }
.line { display: block; white-space: pre-wrap; word-break: break-all; min-height: 1.6em; }

.uni-row { display: grid; grid-template-columns: 40px 40px 16px minmax(0, 1fr); }
.uni-line { padding: 0 8px; }
.sign { text-align: center; user-select: none; color: var(--text-secondary); }
.sign-add { color: #67c23a; }
.sign-del { color: #f56c6c; }
.sign-mod { color: #e6a23c; }

/* 行底色区分四种状态；行内再叠加字符级高亮 */
.cell-equal { background: transparent; }
.cell-add { background: rgba(103, 194, 58, 0.12); }
.cell-del { background: rgba(245, 108, 108, 0.12); }
.cell-mod { background: rgba(230, 162, 60, 0.12); }
.cell-empty { background: rgba(134, 144, 156, 0.06); }

.seg-add { background: rgba(103, 194, 58, 0.4); border-radius: 2px; }
.seg-del { background: rgba(245, 108, 108, 0.4); border-radius: 2px; }
.seg-eq { background: transparent; }

html.dark h2 { color: var(--text-primary); }
html.dark .desc { color: var(--text-secondary); }
html.dark .opt-label { color: var(--text-secondary); }
html.dark .panel-stat { color: var(--text-secondary); }
html.dark .stats-bar { background: var(--bg-card); }
html.dark .diff-panel { background: var(--bg-card); border-color: var(--border-color); }
html.dark .diff-scroll { background: var(--bg-main); border-color: var(--border-color); }
html.dark .diff-title { color: var(--text-primary); }
html.dark .col-no { color: var(--text-secondary); }
</style>