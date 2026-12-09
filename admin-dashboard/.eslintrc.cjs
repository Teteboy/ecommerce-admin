/* eslint-env node */
require('@rushstack/eslint-patch/modern-module-resolution')

module.exports = {
  root: true,
  extends: ['plugin:vue/vue3-recommended', 'eslint:recommended', '@vue/eslint-config-typescript', '@vue/eslint-config-prettier/skip-formatting'],
  parserOptions: { ecmaVersion: 'latest' },
  ignorePatterns: ['dist/', 'node_modules/'],
  rules: {
    // Debug logging leaked tokens in the original code (SEC-09).
    'no-console': 'error',
    'vue/multi-word-component-names': 'off',
    'vue/valid-v-slot': ['error', { allowModifiers: true }],
    '@typescript-eslint/no-explicit-any': 'off',
  },
}
