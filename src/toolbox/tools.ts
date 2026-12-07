import { defineAsyncComponent, type Component } from 'vue'

// 工具组件按需加载：codemirror/qrcode 等重依赖不进首包，打开对应标签时才拉chunk
const lazy = (loader: () => Promise<Component | { default: Component }>) =>
  defineAsyncComponent(loader)

export interface Tool {
  code: string
  explain: string
  icon: string
  component: Component
}

export interface Category {
  name: string
  code: string
  tools: Tool[]
}

export const categories: Category[] = [
  {
    name: '随机生成',
    code: 'random',
    tools: [
      {
        code: 'identity',
        explain: '随机身份',
        icon: '',
        component: lazy(() => import('../tools/Identity/index.vue')),
      },
      {
        code: 'password',
        explain: '随机密码',
        icon: '',
        component: lazy(() => import('../tools/RandomPassword/index.vue')),
      },
      {
        code: 'number',
        explain: '随机数字',
        icon: '',
        component: lazy(() => import('../tools/RandomNumber/index.vue')),
      },
      {
        code: 'uuid',
        explain: 'UUID生成',
        icon: '',
        component: lazy(() => import('../tools/UUID/index.vue')),
      },
      {
        code: 'color',
        explain: '随机颜色',
        icon: '',
        component: lazy(() => import('../tools/RandomColor/index.vue')),
      },
      {
        code: 'randomtext',
        explain: '随机文案',
        icon: '',
        component: lazy(() => import('../tools/RandomText/index.vue')),
      },
    ],
  },
  {
    name: '编码转换',
    code: 'convert',
    tools: [
      {
        code: 'signature',
        explain: '加密签名',
        icon: '',
        component: lazy(() => import('../tools/Signature/index.vue')),
      },
      {
        code: 'base64',
        explain: 'Base64 编解码',
        icon: '',
        component: lazy(() => import('../tools/Base64/index.vue')),
      },
      {
        code: 'urlcodec',
        explain: 'URL 编解码',
        icon: '',
        component: lazy(() => import('../tools/UrlCodec/index.vue')),
      },
      {
        code: 'pinyin',
        explain: '中文转拼音',
        icon: '',
        component: lazy(() => import('../tools/Pinyin/index.vue')),
      },
      {
        code: 'qrcode',
        explain: '二维码',
        icon: '',
        component: lazy(() => import('../tools/Qrcode/index.vue')),
      },
      {
        code: 'timeconvert',
        explain: '时间转换',
        icon: '',
        component: lazy(() => import('../tools/TimeConvert/index.vue')),
      },
    ],
  },
  {
    name: '开发工具',
    code: 'dev',
    tools: [
      {
        code: 'htmlpreview',
        explain: 'HTML预览',
        icon: '',
        component: lazy(() => import('../tools/HTMLPreview/index.vue')),
      },
      {
        code: 'textcompress',
        explain: '压缩文本',
        icon: '',
        component: lazy(() => import('../tools/TextCompress/index.vue')),
      },
      {
        code: 'texttransform',
        explain: '文本转换',
        icon: '',
        component: lazy(() => import('../tools/TextTransform/index.vue')),
      },
      {
        code: 'jsontool',
        explain: 'JSON工具',
        icon: '',
        component: lazy(() => import('../tools/JsonTool/index.vue')),
      },
      {
        code: 'textdiff',
        explain: '文本对比',
        icon: '',
        component: lazy(() => import('../tools/TextDiff/index.vue')),
      },
    ],
  },
]

// code -> tool 映射，用于快速查找
export const toolMap = new Map<string, Tool>()
for (const cat of categories) {
  for (const tool of cat.tools) {
    toolMap.set(tool.code, tool)
  }
}