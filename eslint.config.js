const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const prettierRecommended = require('eslint-plugin-prettier/recommended');
const globals = require('globals');

// Style values must come from src/theme.
const STYLE_GUARD = [
  {
    selector: 'Literal[value=/^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/]',
    message: 'Hard-coded color. Read colors from the theme (useAppTheme).',
  },
  {
    selector: 'Literal[value=/^(rgb|rgba|hsl|hsla)\\(/]',
    message: 'Hard-coded color. Read colors from the theme (useAppTheme).',
  },
  {
    selector:
      'Property[key.name=/^(fontSize|lineHeight|fontWeight|letterSpacing|fontFamily)$/] > Literal',
    message: 'Hard-coded type style. Use a typography token from the theme.',
  },
  {
    selector:
      'Property[key.name=/^(padding|margin|gap|rowGap|columnGap|borderRadius|top|bottom|left|right|width|height|minWidth|minHeight|maxWidth|maxHeight)/] > Literal[raw=/^([1-9]|0\\.)/]',
    message: 'Hard-coded size. Use theme.spacing, theme.radius or theme.sizes.',
  },
];

module.exports = defineConfig([
  globalIgnores(['dist/*', 'android/*', 'ios/*', '.expo/*', 'coverage/*', 'src/db/migrations/*']),
  expoConfig,
  prettierRecommended,
  {
    files: ['scripts/**/*.js', 'plugins/**/*.js', '*.config.js', '*.config.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    ignores: ['src/theme/**', 'src/**/*.test.ts', 'src/**/*.test.tsx'],
    rules: {
      'no-restricted-syntax': ['error', ...STYLE_GUARD],
    },
  },
]);
