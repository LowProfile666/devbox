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

/** 合并视图里「修改」拆成 -/+ 两行：底色跟方向走（删红 / 增绿），
 *  「这是一处修改」由左侧橙色标识条和橙色行号表达，不至于和纯新增/纯删除混淆 */
function uniCellClass(row: UniRow): string {
  if (row.kind === 'mod') return row.sign === '+' ? 'cell-add' : 'cell-del'
  return cellClass(row.kind, row.sign === '+' ? 'right' : 'left')
}

function uniSignClass(row: UniRow): string {
  if (row.kind === 'mod') return row.sign === '+' ? 'sign-add' : 'sign-del'
  return 'sign-' + row.kind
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
        <span class="legend">
          <span class="legend-item"><i class="legend-dot legend-add" />新增</span>
          <span class="legend-item"><i class="legend-dot legend-del" />删除</span>
          <span class="legend-item"><i class="legend-dot legend-mod" />修改</span>
        </span>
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
        <div
          v-for="(row, index) in visibleRows"
          :key="index"
          class="split-row"
          :class="'row-' + row.kind"
        >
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
        <div v-for="(row, index) in unifiedRows" :key="index" class="uni-row" :class="'row-' + row.kind">
          <span class="col-no">{{ row.noLeft ?? '' }}</span>
          <span class="col-no">{{ row.noRight ?? '' }}</span>
          <span class="sign" :class="uniSignClass(row)">{{ row.sign }}</span>
          <span class="line uni-line" :class="uniCellClass(row)">
            <span v-for="(seg, si) in row.segs" :key="si" :class="segClass(seg)">{{ seg.text }}</span>
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.text-diff {
  padding: 0;
  max-width: 100%;
  margin: 0 auto;
  font-size: 13px;

  /* 差异配色三件套：主色（左侧标识条 / 行号 / 统计）、行底色、字符级高亮。
     行底色只负责「这行变了」，字符级高亮才是真正要看清的地方，所以字符层明显更重 */
  --diff-add: #2da44e;
  --diff-del: #cf222e;
  --diff-mod: #bf8700;
  --diff-add-bg: rgba(45, 164, 78, 0.13);
  --diff-del-bg: rgba(207, 34, 46, 0.12);
  --diff-mod-bg: rgba(191, 135, 0, 0.14);
  --diff-add-seg: rgba(45, 164, 78, 0.42);
  --diff-del-seg: rgba(207, 34, 46, 0.32);
  --diff-empty-bg: rgba(134, 144, 156, 0.07);
}

/* 暗色下同一套色相提亮一档：浅色底上的绿红光在深底上会发灰，必须换更亮的色相 */
html.dark .text-diff {
  --diff-add: #3fb950;
  --diff-del: #f85149;
  --diff-mod: #d29922;
  --diff-add-bg: rgba(63, 185, 80, 0.17);
  --diff-del-bg: rgba(248, 81, 73, 0.16);
  --diff-mod-bg: rgba(210, 153, 34, 0.17);
  --diff-add-seg: rgba(63, 185, 80, 0.5);
  --diff-del-seg: rgba(248, 81, 73, 0.45);
  --diff-empty-bg: rgba(134, 144, 156, 0.06);
}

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
.stat-add { color: var(--diff-add); }
.stat-del { color: var(--diff-del); }
.stat-mod { color: var(--diff-mod); }
.stat-same { color: var(--text-secondary); }

.diff-panel { background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px; }
.diff-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 8px; }
.diff-title { font-size: 13px; font-weight: 500; color: var(--text-primary); }
.diff-empty { padding: 28px 12px; text-align: center; font-size: 12px; color: var(--text-secondary); background: var(--bg-main); border-radius: 6px; }

/* 图例：颜色含义直接标在结果区右上角，不用回头查说明 */
.legend { display: inline-flex; align-items: center; gap: 12px; margin-left: auto; margin-right: 4px; font-size: 11px; color: var(--text-secondary); white-space: nowrap; }
.legend-item { display: inline-flex; align-items: center; gap: 4px; }
.legend-dot { width: 8px; height: 8px; border-radius: 2px; }
.legend-add { background: var(--diff-add); }
.legend-del { background: var(--diff-del); }
.legend-mod { background: var(--diff-mod); }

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
.sign { text-align: center; user-select: none; color: var(--text-secondary); font-weight: 600; }
.sign-add { color: var(--diff-add); }
.sign-del { color: var(--diff-del); }
.sign-mod { color: var(--diff-mod); }

/* 左侧 3px 标识条：扫一眼就能看出这段是新增/删除/修改，不依赖颜色深浅去辨 */
.row-add { box-shadow: inset 3px 0 0 var(--diff-add); }
.row-del { box-shadow: inset 3px 0 0 var(--diff-del); }
.row-mod { box-shadow: inset 3px 0 0 var(--diff-mod); }

/* 行底色；行内再叠加字符级高亮 */
.cell-equal { background: transparent; }
.cell-add { background: var(--diff-add-bg); }
.cell-del { background: var(--diff-del-bg); }
.cell-mod { background: var(--diff-mod-bg); }
.cell-empty { background: var(--diff-empty-bg); }

/* 行号跟着行状态染色，配合左侧标识条定位 */
.row-add .col-no { color: var(--diff-add); }
.row-del .col-no { color: var(--diff-del); }
.row-mod .col-no { color: var(--diff-mod); }

/* 字符级：底色 + 1px 同色描边，避免差一两个字时只看到一小截浅色块 */
.seg-add { background: var(--diff-add-seg); box-shadow: 0 0 0 1px var(--diff-add-seg); border-radius: 2px; }
.seg-del { background: var(--diff-del-seg); box-shadow: 0 0 0 1px var(--diff-del-seg); border-radius: 2px; }
.seg-eq { background: transparent; }
</style>