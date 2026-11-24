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
const BASE_RESTRICTED_IMPORTS = [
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

const COMPONENT_RESTRICTED_PATTERNS = [
  {
    group: ['@/views/**', '@/layouts/**', '@/api/http*', '@/api/user*', '@/api/admin*'],
    message: '通用组件禁止反向依赖页面或端专属 API（请用 props 注入或 @/api/common）'
  }
]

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
    name: 'axios',
    message: 'src/api/http.js 已改为原生 fetch，禁止重新引入 axios'
  }
]

const ENTRY_CRITICAL_PATTERNS = [
  {
    group: ['element-plus/*'],
    message: '首屏关键路径禁止导入 element-plus 子模块'
  }
]

const TS_MIGRATED_FILES = ['src/**/*.ts']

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
      'no-restricted-imports': [
        'error',
        {
          paths: [
            ...BASE_RESTRICTED_IMPORTS,
            {
              name: 'element-plus',
              importNames: ['ElMessageBox'],
              message: '请从 @/utils/messageBox 导入 ElMessageBox，确保样式按需加载与中文按钮默认文案生效'
            }
          ]
        }
      ]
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
        extraFileExtensions: ['.vue'],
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
    // 封装模块自身允许从 element-plus 导入原始 ElMessageBox，其余全量导入限制照旧生效
    files: ['src/utils/messageBox.js'],
    rules: {
      'no-restricted-imports': ['error', { paths: BASE_RESTRICTED_IMPORTS }]
    }
  },
  {
    files: ['src/components/**/*.{js,ts,vue}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            ...BASE_RESTRICTED_IMPORTS,
            {
              name: 'element-plus',
              importNames: ['ElMessageBox'],
              message: '请从 @/utils/messageBox 导入 ElMessageBox，确保样式按需加载与中文按钮默认文案生效'
            }
          ],
          patterns: COMPONENT_RESTRICTED_PATTERNS
        }
      ]
    }
  },
  {
    // 首屏关键路径（/、/login、/admin/login 及其直连依赖）严禁静态导入 element-plus、图标桶或 axios，
    // 防止 100+ KB 组件库运行时或第三方 HTTP 库重新混入首屏入口 chunk。
    files: [
      'src/main.js',
      'src/App.vue',
      'src/router/index.js',
      'src/api/http.js',
      'src/layouts/ClientLayout.vue',
      'src/views/client/Home.vue',
      'src/views/client/Login.vue',
      'src/views/admin/Login.vue',
      'src/utils/toast.js'
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: ENTRY_CRITICAL_PATHS,
          patterns: ENTRY_CRITICAL_PATTERNS
        }
      ]
    }
  },
  {
    // 原因: 首屏与通用组件交集文件须同时受首屏体积禁导与组件跨端边界约束
    files: [
      'src/components/LoginForm.vue',
      'src/components/LoginScene.vue',
      'src/components/DoctorCard.vue',
      'src/components/LoadFailure.vue',
      'src/components/DeptIcon.vue',
      'src/components/StatusChip.vue',
      'src/components/EntryIcon.vue'
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: ENTRY_CRITICAL_PATHS,
          patterns: [...ENTRY_CRITICAL_PATTERNS, ...COMPONENT_RESTRICTED_PATTERNS]
        }
      ]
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
    files: ['tools/**/*.mjs', 'tests/**/*.mjs', 'eslint.config.js'],
    languageOptions: { globals: { ...globals.node } }
  }
]
