import js from '@eslint/js'
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments/configs'
import jsdoc from 'eslint-plugin-jsdoc'
import pluginVue from 'eslint-plugin-vue'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import vueParser from 'vue-eslint-parser'
import commentGuard from './tools/eslint-plugin-comment-guard.mjs'

// 禁止全量导入 Element Plus / 图标库，防止首屏关键路径包体回退。
// 在 ESLint no-restricted-imports 中限制 importNames: ['default'] 会同时阻断默认导入与 `import * as` 命名空间导入。
const BASE_PATHS = [
  {
    name: 'axios',
    message: '全站已改为原生 fetch，禁止引入 axios'
  },
  {
    name: 'element-plus',
    importNames: ['default'],
    message: '禁止全量或命名空间导入 element-plus，请由 unplugin-vue-components 按需解析或按需具名导入'
  },
  {
    name: 'element-plus/dist/index.css',
    message: '禁止全量导入 element-plus/dist/index.css，组件样式由按需解析自动引入'
  },
  {
    name: '@element-plus/icons-vue',
    importNames: ['default'],
    message: '禁止全量或命名空间导入 @element-plus/icons-vue，请按需具名导入所需图标'
  }
]

const MSGBOX_PATH = {
  name: 'element-plus',
  importNames: ['ElMessageBox'],
  message: '请从 @/utils/messageBox 导入 ElMessageBox，确保样式按需加载与中文按钮默认文案生效'
}

const ENTRY_CRITICAL_PATHS = [
  {
    name: 'element-plus',
    message: '首屏关键路径禁止导入 element-plus（提示请用 @/utils/toast，控件请用原生 HTML + entry-el.css）'
  },
  {
    name: '@element-plus/icons-vue',
    message: '首屏关键路径禁止导入 @element-plus/icons-vue（请用 @/components/EntryIcon.vue）'
  },
  {
    name: 'echarts',
    message: '首屏关键路径禁止导入 echarts，图表须随异步路由懒加载'
  },
  {
    name: 'axios',
    message: 'src/api/http 已改为原生 fetch，禁止重新引入 axios'
  }
]

const ENTRY_CRITICAL_PATTERNS = [
  {
    group: ['element-plus/*', 'echarts/*'],
    message: '首屏关键路径禁止导入 element-plus 或 echarts 子模块'
  }
]

const HTTP_PATTERNS = [
  {
    group: ['@/api/http*', '**/api/http*'],
    message: '禁止绕过强类型 API 封装层直连底层请求模块'
  }
]

const CLIENT_ISOLATION_PATTERNS = [
  {
    group: [
      '@/views/admin/**',
      '**/views/admin/**',
      '@/stores/admin*',
      '**/stores/admin*',
      '@/api/admin*',
      '**/api/admin*',
      '@/layouts/AdminLayout*',
      '**/layouts/AdminLayout*'
    ],
    message: '宠主端页面禁止导入管理后台模块'
  }
]

const ADMIN_ISOLATION_PATTERNS = [
  {
    group: [
      '@/views/client/**',
      '**/views/client/**',
      '@/stores/client*',
      '**/stores/client*',
      '@/api/user*',
      '**/api/user*',
      '@/layouts/ClientLayout*',
      '**/layouts/ClientLayout*'
    ],
    message: '管理后台页面禁止导入宠主端模块'
  }
]

const COMPONENT_PATTERNS = [
  {
    group: [
      '@/views/**',
      '**/views/**',
      '@/layouts/**',
      '**/layouts/**',
      '@/api/http*',
      '**/api/http*',
      '@/api/user*',
      '**/api/user*',
      '@/api/admin*',
      '**/api/admin*'
    ],
    message: '通用组件禁止反向依赖页面或端专属 API（请用 props 注入或 @/api/common）'
  }
]

const UTILS_PATTERNS = [
  {
    group: [
      '@/views/**',
      '**/src/views/**',
      '../views/**',
      '../../views/**',
      '@/layouts/**',
      '**/src/layouts/**',
      '../layouts/**',
      '../../layouts/**',
      '@/stores/**',
      '**/src/stores/**',
      '../stores/**',
      '../../stores/**',
      '@/components/**',
      '**/src/components/**',
      '../components/**',
      '../../components/**'
    ],
    message: '工具层禁止反向依赖上层页面、布局、状态或组件模块'
  }
]

function restrictImports(paths, patterns = []) {
  return ['error', patterns.length ? { paths, patterns } : { paths }]
}

const ENTRY_CLIENT_VIEWS = ['src/views/client/Home.vue', 'src/views/client/Login.vue']
const ENTRY_ADMIN_VIEWS = ['src/views/admin/Login.vue']
const ENTRY_COMPONENTS = [
  'src/components/LoginForm.vue',
  'src/components/LoginScene.vue',
  'src/components/DoctorCard.vue',
  'src/components/DoctorCardSkeleton.vue',
  'src/components/LoadFailure.vue',
  'src/components/DeptIcon.vue',
  'src/components/StatusChip.vue',
  'src/components/EntryIcon.vue',
  'src/components/RouteProgressBar.vue'
]
const ENTRY_OTHER = [
  'src/main.ts',
  'src/App.vue',
  'src/router/index.ts',
  'src/api/http.ts',
  'src/layouts/ClientLayout.vue'
]

const TS_MIGRATED_VUE_FILES = ['src/**/*.vue']
const TS_MIGRATED_FILES = ['src/**/*.ts', 'vite.config.ts', ...TS_MIGRATED_VUE_FILES]

export default [
  { ignores: ['dist/**', 'node_modules/**', '.oil-ui/**', 'src/api/schema.d.ts'] },
  js.configs.recommended,
  ...pluginVue.configs['flat/essential'],
  eslintComments.recommended,
  {
    files: ['**/*.{js,mjs,ts,vue}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser }
    },
    rules: {
      // 页面组件按业务命名（Home、Booking），不强制多词
      'vue/multi-word-component-names': 'off',
      // 允许为文档完整性保留未使用参数，但未使用变量仍是错误；
      // ignoreRestSiblings 让 `const { confirm, ...payload } = form` 这类"剔除字段"的写法不必改名
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      // 与本项目既有写法一致：单文件组件允许 <style scoped>
      'vue/valid-v-slot': 'error',
      'no-restricted-imports': restrictImports([...BASE_PATHS, MSGBOX_PATH])
    }
  },
  ...tseslint.configs.recommendedTypeChecked.map((cfg) => ({
    ...cfg,
    files: TS_MIGRATED_FILES
  })),
  {
    files: ['src/**/*.d.ts'],
    languageOptions: {
      parser: tseslint.parser
    }
  },
  {
    files: TS_MIGRATED_FILES,
    plugins: {
      jsdoc
    },
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        parser: tseslint.parser,
        projectService: true,
        tsconfigRootDir: import.meta.dirname
      }
    },
    rules: {
      'no-unused-vars': 'off',
      'jsdoc/no-types': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        {
          'ts-ignore': true,
          'ts-nocheck': true,
          'ts-expect-error': 'allow-with-description',
          minimumDescriptionLength: 10
        }
      ]
    }
  },
  {
    files: TS_MIGRATED_VUE_FILES,
    languageOptions: {
      parser: vueParser,
      parserOptions: {
        parser: tseslint.parser,
        projectService: true,
        extraFileExtensions: ['.vue'],
        tsconfigRootDir: import.meta.dirname
      }
    },
    rules: {
      'vue/block-lang': ['error', { script: { lang: 'ts' } }]
    }
  },
  {
    // 封装模块自身允许从 element-plus 导入原始 ElMessageBox，其余全量导入与工具层下沉限制照旧生效
    files: ['src/utils/messageBox.ts'],
    rules: {
      'no-restricted-imports': restrictImports(BASE_PATHS, UTILS_PATTERNS)
    }
  },
  {
    files: ['src/utils/toast.ts', 'src/utils/routeProgress.ts', 'src/utils/loadingPhase.ts'],
    rules: {
      'no-restricted-imports': restrictImports(ENTRY_CRITICAL_PATHS, [...ENTRY_CRITICAL_PATTERNS, ...UTILS_PATTERNS])
    }
  },
  {
    files: ['src/utils/**/*.{js,ts}'],
    ignores: ['src/utils/messageBox.ts', 'src/utils/toast.ts', 'src/utils/routeProgress.ts', 'src/utils/loadingPhase.ts'],
    rules: {
      'no-restricted-imports': restrictImports([...BASE_PATHS, MSGBOX_PATH], UTILS_PATTERNS)
    }
  },
  {
    files: ['src/stores/**/*.{js,ts}'],
    rules: {
      'no-restricted-imports': restrictImports([...BASE_PATHS, MSGBOX_PATH], HTTP_PATTERNS)
    }
  },
  {
    files: ['src/views/client/**/*.{js,ts,vue}'],
    ignores: ENTRY_CLIENT_VIEWS,
    rules: {
      'no-restricted-imports': restrictImports([...BASE_PATHS, MSGBOX_PATH], [...HTTP_PATTERNS, ...CLIENT_ISOLATION_PATTERNS])
    }
  },
  {
    files: ENTRY_CLIENT_VIEWS,
    rules: {
      'no-restricted-imports': restrictImports(
        ENTRY_CRITICAL_PATHS,
        [...ENTRY_CRITICAL_PATTERNS, ...HTTP_PATTERNS, ...CLIENT_ISOLATION_PATTERNS]
      )
    }
  },
  {
    files: ['src/views/admin/**/*.{js,ts,vue}'],
    ignores: ENTRY_ADMIN_VIEWS,
    rules: {
      'no-restricted-imports': restrictImports([...BASE_PATHS, MSGBOX_PATH], [...HTTP_PATTERNS, ...ADMIN_ISOLATION_PATTERNS])
    }
  },
  {
    files: ENTRY_ADMIN_VIEWS,
    rules: {
      'no-restricted-imports': restrictImports(
        ENTRY_CRITICAL_PATHS,
        [...ENTRY_CRITICAL_PATTERNS, ...HTTP_PATTERNS, ...ADMIN_ISOLATION_PATTERNS]
      )
    }
  },
  {
    files: ['src/components/**/*.{js,ts,vue}'],
    ignores: ENTRY_COMPONENTS,
    rules: {
      'no-restricted-imports': restrictImports([...BASE_PATHS, MSGBOX_PATH], COMPONENT_PATTERNS)
    }
  },
  {
    // 原因: 首屏与通用组件交集文件须同时受首屏体积禁导与组件跨端边界约束
    files: ENTRY_COMPONENTS,
    rules: {
      'no-restricted-imports': restrictImports(ENTRY_CRITICAL_PATHS, [...ENTRY_CRITICAL_PATTERNS, ...COMPONENT_PATTERNS])
    }
  },
  {
    files: ENTRY_OTHER,
    rules: {
      'no-restricted-imports': restrictImports(ENTRY_CRITICAL_PATHS, ENTRY_CRITICAL_PATTERNS)
    }
  },
  {
    files: ['src/**/*.{js,ts,vue}'],
    ignores: ['src/**/*.d.ts'],
    plugins: { 'comment-guard': commentGuard },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'comment-guard/src-comments': 'error',
      complexity: ['error', 15],
      'max-lines-per-function': ['error', { max: 60, skipBlankLines: true, skipComments: true }],
      'max-depth': ['error', 3],
      'max-params': ['error', 5]
    }
  },
  {
    files: ['tests/**/*.{js,mjs,ts}'],
    plugins: { 'comment-guard': commentGuard },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'comment-guard/test-guard': 'error'
    }
  },
  {
    // 工具脚本与测试跑在 Node 里，不是浏览器
    files: ['tools/**/*.mjs', 'tests/**/*.mjs', 'eslint.config.js', 'vite.config.ts'],
    languageOptions: { globals: { ...globals.node } }
  }
]
