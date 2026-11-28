// ESLint flat config for regex-visual-tester (QA-001).
// TypeScript template/type checking is handled by `ng build` / `ng test`;
// this config lints the TypeScript sources with typescript-eslint recommended rules.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'coverage/**', '.angular/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // TypeScript already checks undefined identifiers (incl. DOM lib types);
      // typescript-eslint recommends disabling no-undef for TS files.
      'no-undef': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
);
