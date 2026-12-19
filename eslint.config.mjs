import nextCoreWebVitals from 'eslint-config-next/core-web-vitals'
import prettierConfig from 'eslint-config-prettier'
import prettierPlugin from 'eslint-plugin-prettier'

const eslintConfig = [
  {
    ignores: [
      '.next/**',
      '.data/**',
      'node_modules/**',
      'next-env.d.ts',
      'public/**',
    ],
  },
  ...nextCoreWebVitals,
  prettierConfig,
  {
    plugins: { prettier: prettierPlugin },
    rules: {
      'prettier/prettier': 'error',
      'no-console': 'warn',
      // Functions that call each other have no order that would satisfy it
      'no-use-before-define': ['error', { functions: false }],
      'no-unused-vars': 'off',
      // Secrets stay out of rendered pages only if env reads stay in one place
      'no-restricted-properties': [
        'error',
        {
          object: 'process',
          property: 'env',
          message: 'Read process.env only in src/server/env.ts.',
        },
      ],
    },
  },
  {
    files: ['src/server/env.ts', 'next.config.js', 'scripts/**', 'tests/**'],
    rules: { 'no-restricted-properties': 'off' },
  },
]

export default eslintConfig
