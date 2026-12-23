import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
  globalIgnores(['dist', 'playwright-report', 'test-results', '.stryker-tmp*', 'reports/mutation']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2023,
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      'react-refresh/only-export-components': 'off',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.*', 'src/setupTests.ts'],
    rules: {
      'no-restricted-syntax': ['error',
        {
          selector: 'JSXText[value=/[a-zA-Z]/]:not([value=/^\\s*(DeepBlock|ActivityWatch|English|Español)\\s*$/])',
          message: 'Use a translated message for visible text.',
        },
        {
          selector: 'JSXAttribute[name.name=/^(aria-label|aria-description|aria-valuetext|title|placeholder|alt|description|label|emptyLabel)$/] > Literal[value=/[a-zA-Z]/]',
          message: 'Translate visible attributes and accessible names.',
        },
        {
          selector: 'JSXExpressionContainer > Literal[value=/[a-zA-Z]/], CallExpression[callee.object.name="toast"] > Literal, NewExpression[callee.name="Error"] > Literal',
          message: 'Use a translation key for UI messages.',
        },
      ],
    },
  },
]);
