import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  // apps/web/ios and android hold Capacitor's copies of the built web app.
  { ignores: ['**/dist', '**/.astro', 'functions/lib', '**/node_modules', 'docs', '.emulator-data', 'apps/web/ios', 'apps/web/android'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['apps/web/**/*.{ts,tsx}', 'apps/ops/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: ['functions/**/*.ts', 'packages/shared/**/*.ts', 'scripts/**/*.ts', 'tests/**/*.ts', '*.js'],
    languageOptions: { globals: globals.node },
  },
);
