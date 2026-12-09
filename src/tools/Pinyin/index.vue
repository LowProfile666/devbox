<script lang="ts" setup>
import { ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Delete, CopyDocument } from '@element-plus/icons-vue'
import { pinyin } from 'pinyin-pro'
import { copyToClipboard } from '../../host'

/** 单个可复制结果；tag 为空表示该格式大小写固定、无需标注 */
interface FormatValue {
  text: string
  tag: string
}

/** 一种命名格式，可能包含小写/大写多个可复制结果 */
interface FormatItem {
  label: string
  values: FormatValue[]
}

/** 输入中单个汉字的拼音，大小写各一份，点击即可复制 */
interface CharItem {
  char: string
  lower: string
  upper: string
}

const HANZI = /[\u4e00-\u9fa5]/

const input = ref('')
const chars = ref<CharItem[]>([])
const formats = ref<FormatItem[]>([])
let debounceTimer: ReturnType<typeof setTimeout> | null = null

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function fv(text: string, tag = ''): FormatValue {
  return { text, tag }
}

function convert() {
  const text = input.value.trim()
  if (!text) {
    chars.value = []
    formats.value = []
    return
  }

  // 整串转换：pinyin-pro 返回与字符一一对应的数组，多音字按词组分词正确取音（如「重庆」-> chong qing）
  const arr: string[] = pinyin(text, { type: 'array', toneType: 'none' })
  const lower = arr.map(s => s.toLowerCase())
  const upper = lower.map(s => s.toUpperCase())

  formats.value = [
    { label: '全拼', values: [fv(lower.join(''), '小写'), fv(upper.join(''), '大写')] },
    { label: '空格分隔', values: [fv(lower.join(' '), '小写'), fv(upper.join(' '), '大写')] },
    { label: '下划线', values: [fv(lower.join('_'), '小写'), fv(upper.join('_'), '大写')] },
    { label: '短横线', values: [fv(lower.join('-'), '小写'), fv(upper.join('-'), '大写')] },
    // 驼峰本身大小写固定，不提供大小写切换
    { label: '小驼峰', values: [fv(lower.map((s, i) => (i === 0 ? s : capitalize(s))).join(''))] },
    { label: '大驼峰', values: [fv(lower.map(capitalize).join(''))] },
    { label: '首字母', values: [fv(lower.map(s => s.charAt(0)).join(''), '小写'), fv(lower.map(s => s.charAt(0).toUpperCase()).join(''), '大写')] },
  ]

  // 单字区：与整串数组按下标对齐，避免多音字单字取音与整串不一致
  const list: CharItem[] = []
  const codePoints = Array.from(text)
  for (let i = 0; i < codePoints.length; i++) {
    const ch = codePoints[i]
    const py = arr[i]
    if (HANZI.test(ch) && py && /^[a-z]+$/i.test(py)) {
      list.push({ char: ch, lower: py.toLowerCase(), upper: py.toUpperCase() })
    }
  }
  chars.value = list
}

function copyText(text: string) {
  copyToClipboard(text)
    .then(() => ElMessage.success({ message: '已复制到剪贴板', duration: 800 }))
    .catch(() => ElMessage.error({ message: '复制失败', duration: 1000 }))
}

function clear() {
  input.value = ''
  chars.value = []
  formats.value = []
}

watch(input, () => {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(convert, 200)
})
</script>

<template>
  <div class="pinyin-tool">
    <h2>中文转拼音</h2>
    <p class="desc">输入中文，实时生成单字拼音与全拼、空格、下划线、短横线、驼峰、首字母等命名格式，大小写均可点击复制</p>

    <div class="input-area">
      <el-input v-model="input" type="textarea" :rows="3" size="small" />
      <div class="input-actions" v-if="input">
        <el-button size="small" @click="clear">
          <el-icon><Delete /></el-icon>
          清空
        </el-button>
      </div>
    </div>

    <div class="char-section" v-if="chars.length">
      <div class="section-title">单字拼音</div>
      <div class="char-list">
        <div class="char-card" v-for="(c, i) in chars" :key="i">
          <span class="char-hanzi">{{ c.char }}</span>
          <span class="char-py" @click="copyText(c.lower)">{{ c.lower }}</span>
          <span class="char-py" @click="copyText(c.upper)">{{ c.upper }}</span>
        </div>
      </div>
    </div>

    <div class="format-section" v-if="formats.length">
      <div class="section-title">命名格式</div>
      <div class="format-list">
        <div class="format-item" v-for="item in formats" :key="item.label">
          <span class="format-label">{{ item.label }}</span>
          <div class="format-values">
            <div class="value-pill" v-for="(fv, vi) in item.values" :key="vi" @click="copyText(fv.text)">
              <span class="case-tag" v-if="fv.tag">{{ fv.tag }}</span>
              <span class="value-text">{{ fv.text }}</span>
              <el-icon class="value-copy"><CopyDocument /></el-icon>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pinyin-tool {
  padding: 0;
  max-width: 100%;
  margin: 0 auto;
  font-size: 13px;
}

h2 {
  margin: 0 0 4px;
  font-size: 20px;
  font-weight: 600;
  color: var(--text-primary);
}

.desc {
  color: var(--text-secondary);
  margin: 0 0 16px;
  font-size: 13px;
}

.input-area {
  margin-bottom: 16px;
}

.input-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 8px;
}

.section-title {
  color: var(--text-secondary);
  font-size: 12px;
  margin-bottom: 8px;
}

.char-section {
  margin-bottom: 16px;
}

.char-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.char-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-width: 64px;
  padding: 8px 10px;
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 6px;
}

.char-hanzi {
  font-size: 20px;
  font-weight: 600;
  color: var(--text-primary);
}

.char-py {
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 12px;
  color: var(--text-secondary);
  padding: 1px 6px;
  border-radius: 4px;
  cursor: pointer;
  transition: color 0.15s, background 0.15s;
}

.char-py:hover {
  color: var(--app-accent);
  background: var(--bg-hover);
}

.format-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.format-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 8px 12px;
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 6px;
}

.format-label {
  flex-shrink: 0;
  width: 64px;
  line-height: 26px;
  color: var(--text-secondary);
  font-size: 12px;
}

.format-values {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.value-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 3px 8px;
  background: var(--bg-main);
  border: 1px solid var(--border-color);
  border-radius: 5px;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}

.value-pill:hover {
  background: var(--bg-hover);
  border-color: var(--app-accent);
}

.case-tag {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-secondary);
}

.value-text {
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 14px;
  color: var(--text-primary);
  word-break: break-all;
  user-select: none;
}

.value-pill:hover .value-text {
  color: var(--app-accent);
}

.value-copy {
  flex-shrink: 0;
  font-size: 13px;
  color: var(--app-accent);
  opacity: 0;
  transition: opacity 0.15s;
}

.value-pill:hover .value-copy {
  opacity: 1;
}
</style>
