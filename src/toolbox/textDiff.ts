/**
 * 文本对比算法（行级 + 行内字符级）。
 *
 * 没引第三方 diff 库：需求只要「逐行 + 行内到字符」两级差异，用 LCS 几十行就能覆盖，
 * 少一个依赖、少一份包体积。两处 DP 都带了单元格上限，超限时退化成「删除整段 + 新增整段」，
 * 上层再按位置配对成修改行——界面依然可读，也不会让 O(n*m) 把输入卡住。
 */

export interface DiffOptions {
  /** 比较时忽略大小写 */
  ignoreCase: boolean
  /** 比较时忽略所有空白字符（空行差异也因此一并忽略） */
  ignoreWhitespace: boolean
  /** 比较时丢弃空行 */
  ignoreBlankLines: boolean
}

export interface CharSegment {
  type: 'equal' | 'add' | 'del'
  text: string
}

/** 一行对比结果。equal/add/del/mod 四态，两侧的 segs 已填好，模板直接渲染 */
export interface DiffRow {
  kind: 'equal' | 'add' | 'del' | 'mod'
  leftNo?: number
  rightNo?: number
  left: string
  right: string
  leftSegs: CharSegment[]
  rightSegs: CharSegment[]
}

export interface DiffStats {
  addedLines: number
  addedChars: number
  deletedLines: number
  deletedChars: number
  modifiedLines: number
  modifiedChars: number
}

export interface DiffResult {
  rows: DiffRow[]
  stats: DiffStats
  /** 供复制用的统一差异文本：空格 / - / + 前缀 */
  unifiedText: string
}

/** 行级 DP 的单元格上限（约 1000×1000 行）；再大就降级，避免每次敲键盘都算上百毫秒 */
const MAX_LINE_CELLS = 1_000_000
/** 行内字符级 DP 的上限；一行的差异通常很短，超长行直接按整段改动处理 */
const MAX_CHAR_CELLS = 200_000

interface Op {
  type: 'equal' | 'del' | 'ins'
  /** 在 a 中的下标（equal / del） */
  ai?: number
  /** 在 b 中的下标（equal / ins） */
  bi?: number
}

/** 按码点切分，避免把 emoji 之类的代理对拆成半个字符 */
function toChars(text: string): string[] {
  return Array.from(text)
}

function splitLines(text: string): string[] {
  if (!text) return []
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  // 结尾换行只是行结束符，不额外算一行
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

/** 参与比较的行：no 是原始行号（忽略空行时仍显示真实行号），key 是归一化后的比较键 */
interface Line {
  no: number
  text: string
  key: string
}

function normalize(text: string, options: DiffOptions): string {
  let s = text
  if (options.ignoreWhitespace) s = s.replace(/\s+/g, '')
  if (options.ignoreCase) s = s.toLowerCase()
  return s
}

function prepareLines(text: string, options: DiffOptions): Line[] {
  const out: Line[] = []
  splitLines(text).forEach((line, index) => {
    if (options.ignoreBlankLines && line.trim() === '') return
    out.push({ no: index + 1, text: line, key: normalize(line, options) })
  })
  return out
}

/**
 * 求 a、b 的差异操作序列。先剥掉公共前后缀再在中间段做 LCS：
 * 真实文本的差异往往集中在少数几行，剥掉首尾后中间通常很小，DP 规模直接降一个量级。
 */
function diffIndices(
  a: string[],
  b: string[],
  maxCells: number,
  eq: (x: string, y: string) => boolean = (x, y) => x === y
): Op[] {
  const ops: Op[] = []
  let start = 0
  const minLen = Math.min(a.length, b.length)
  while (start < minLen && eq(a[start], b[start])) start++

  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && eq(a[endA - 1], b[endB - 1])) {
    endA--
    endB--
  }

  for (let k = 0; k < start; k++) ops.push({ type: 'equal', ai: k, bi: k })

  const n = endA - start
  const m = endB - start
  if (n === 0 || m === 0 || n * m > maxCells) {
    // 降级：整体记为「先删后增」，上层再按位置配对成修改行
    for (let i = 0; i < n; i++) ops.push({ type: 'del', ai: start + i })
    for (let j = 0; j < m; j++) ops.push({ type: 'ins', bi: start + j })
  } else {
    // dp[i][j] = a[i..] 与 b[j..] 的最长公共子序列长度；一维数组省内存
    const w = m + 1
    const dp = new Uint32Array((n + 1) * w)
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * w + j] = eq(a[start + i], b[start + j])
          ? dp[(i + 1) * w + j + 1] + 1
          : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1])
      }
    }
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (eq(a[start + i], b[start + j])) {
        ops.push({ type: 'equal', ai: start + i, bi: start + j })
        i++
        j++
      } else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) {
        ops.push({ type: 'del', ai: start + i })
        i++
      } else {
        ops.push({ type: 'ins', bi: start + j })
        j++
      }
    }
    while (i < n) ops.push({ type: 'del', ai: start + i++ })
    while (j < m) ops.push({ type: 'ins', bi: start + j++ })
  }

  for (let k = 0; k < a.length - endA; k++) {
    ops.push({ type: 'equal', ai: endA + k, bi: endB + k })
  }
  return ops
}

function pushSegment(list: CharSegment[], type: CharSegment['type'], text: string) {
  if (!text) return
  const last = list[list.length - 1]
  // 相邻同类型片段合并，减少模板里的 span 数量
  if (last && last.type === type) last.text += text
  else list.push({ type, text })
}

/** 行内字符级差异：返回左右两侧各自的片段序列 */
function diffChars(left: string, right: string, ignoreCase: boolean): { left: CharSegment[]; right: CharSegment[] } {
  const a = toChars(left)
  const b = toChars(right)
  const eq = ignoreCase ? (x: string, y: string) => x.toLowerCase() === y.toLowerCase() : undefined
  const ops = diffIndices(a, b, MAX_CHAR_CELLS, eq)

  const leftSegs: CharSegment[] = []
  const rightSegs: CharSegment[] = []
  for (const op of ops) {
    if (op.type === 'equal') {
      const ch = a[op.ai as number]
      pushSegment(leftSegs, 'equal', ch)
      pushSegment(rightSegs, 'equal', ch)
    } else if (op.type === 'del') {
      pushSegment(leftSegs, 'del', a[op.ai as number])
    } else {
      pushSegment(rightSegs, 'add', b[op.bi as number])
    }
  }
  return { left: leftSegs, right: rightSegs }
}

function changedChars(segs: CharSegment[]): number {
  let count = 0
  for (const seg of segs) {
    if (seg.type !== 'equal') count += seg.text.length
  }
  return count
}

function sameSegments(text: string): CharSegment[] {
  return text ? [{ type: 'equal', text }] : []
}

export function diffText(leftText: string, rightText: string, options: DiffOptions): DiffResult {
  const left = prepareLines(leftText, options)
  const right = prepareLines(rightText, options)
  const ops = diffIndices(
    left.map((line) => line.key),
    right.map((line) => line.key),
    MAX_LINE_CELLS
  )

  const rows: DiffRow[] = []
  const stats: DiffStats = {
    addedLines: 0,
    addedChars: 0,
    deletedLines: 0,
    deletedChars: 0,
    modifiedLines: 0,
    modifiedChars: 0,
  }

  let i = 0
  while (i < ops.length) {
    const op = ops[i]
    if (op.type === 'equal') {
      const l = left[op.ai as number]
      const r = right[op.bi as number]
      rows.push({
        kind: 'equal',
        leftNo: l.no,
        rightNo: r.no,
        left: l.text,
        right: r.text,
        leftSegs: sameSegments(l.text),
        rightSegs: sameSegments(r.text),
      })
      i++
      continue
    }

    // 收集一段连续的「非相同」操作：LCS 回溯产出的是删除/新增混排，按类型分开后再配对
    const dels: number[] = []
    const adds: number[] = []
    while (i < ops.length && ops[i].type !== 'equal') {
      if (ops[i].type === 'del') dels.push(ops[i].ai as number)
      else adds.push(ops[i].bi as number)
      i++
    }

    // 删除与新增按位置一对一配对成「修改」，多出来的部分才是纯删除 / 纯新增
    const pairs = Math.min(dels.length, adds.length)
    for (let k = 0; k < pairs; k++) {
      const l = left[dels[k]]
      const r = right[adds[k]]
      const segs = diffChars(l.text, r.text, options.ignoreCase)
      rows.push({
        kind: 'mod',
        leftNo: l.no,
        rightNo: r.no,
        left: l.text,
        right: r.text,
        leftSegs: segs.left,
        rightSegs: segs.right,
      })
      stats.modifiedLines++
      stats.modifiedChars += changedChars(segs.left) + changedChars(segs.right)
    }
    for (let k = pairs; k < dels.length; k++) {
      const l = left[dels[k]]
      rows.push({ kind: 'del', leftNo: l.no, left: l.text, right: '', leftSegs: sameSegments(l.text), rightSegs: [] })
      stats.deletedLines++
      stats.deletedChars += l.text.length
    }
    for (let k = pairs; k < adds.length; k++) {
      const r = right[adds[k]]
      rows.push({ kind: 'add', rightNo: r.no, left: '', right: r.text, leftSegs: [], rightSegs: sameSegments(r.text) })
      stats.addedLines++
      stats.addedChars += r.text.length
    }
  }

  return { rows, stats, unifiedText: buildUnifiedText(rows) }
}

function buildUnifiedText(rows: DiffRow[]): string {
  const out: string[] = []
  for (const row of rows) {
    if (row.kind === 'equal') out.push(' ' + row.left)
    else if (row.kind === 'mod') {
      out.push('-' + row.left)
      out.push('+' + row.right)
    } else if (row.kind === 'del') out.push('-' + row.left)
    else out.push('+' + row.right)
  }
  return out.join('\n')
}