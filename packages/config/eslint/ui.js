// ESLint flat-config blocks for the web app: the UI library protection (ui-rules.js), React hooks
// rules and accessibility rules for JSX.
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import { uiPlugin } from './ui-rules.js';

const WEB_SOURCE = ['apps/web/src/**/*.{ts,tsx}'];

/**
 * @returns {import('eslint').Linter.Config[]}
 */
export function uiConfig() {
  return [
    {
      files: WEB_SOURCE,
      plugins: { 'billjack-ui': uiPlugin },
      rules: {
        'billjack-ui/no-raw-colors': 'error',
        'billjack-ui/no-arbitrary-values': 'error',
        'billjack-ui/no-important': 'error',
        'billjack-ui/no-dark-variant': 'error',
        'billjack-ui/spacing-scale': 'error',
        'billjack-ui/no-foreign-theme': 'error',
        'billjack-ui/no-inline-style': 'error',
      },
    },
    {
      // Feature modules only compose library building blocks.
      files: ['apps/web/src/modules/**/*.{ts,tsx}'],
      rules: { 'billjack-ui/no-native-controls': 'error' },
    },
    {
      files: WEB_SOURCE,
      ...reactHooks.configs.flat.recommended,
    },
    {
      files: WEB_SOURCE,
      ...jsxA11y.flatConfigs.recommended,
    },
  ];
}
