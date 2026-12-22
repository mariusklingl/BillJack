// Lint rules that protect the UI library (docs/conventions.md §UI).
//
// The theme (apps/web/src/ui/tokens.css) is the only source of colours, sizes and spacing. These
// rules keep every other file – components, gallery, feature modules – on the theme's classes:
//
//   billjack-ui/no-raw-colors        no hex / rgb() / hsl() colour in any string
//   billjack-ui/no-arbitrary-values  no `p-[13px]`, `bg-[#fff]` (a bracket in the utility part)
//   billjack-ui/no-important         no `!important`, no `!p-2` / `p-2!`
//   billjack-ui/no-dark-variant      no `dark:` – dark mode is the tokens' job
//   billjack-ui/spacing-scale        spacing/size steps only from the design's scale
//   billjack-ui/no-foreign-theme     no Tailwind default theme classes (`bg-red-500`, `text-lg`,
//                                    `rounded-lg`, `shadow-md`) and no `text-text-…`
//   billjack-ui/no-inline-style      no `style` for looks (only CSS custom properties are allowed)
//   billjack-ui/no-native-controls   feature modules use the library, not `<button>` & co.
//
// "Class context" = a `className` attribute, or an argument of cn() / cva() / clsx() / twMerge().

/** The spacing scale of the design (list at the end of tokens.css). */
export const SPACING_SCALE = new Set([
  '0.5',
  '1',
  '1.5',
  '2',
  '2.5',
  '3',
  '3.5',
  '4',
  '4.5',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  '12',
  '14',
  '16',
]);

const CLASS_FUNCTIONS = new Set(['cn', 'cva', 'clsx', 'twMerge', 'classNames']);

// ── helpers ─────────────────────────────────────────────────────────────────────────────────

/** Splits a class string at whitespace, keeping brackets together (`[&>svg]:size-4`). */
function tokens(text) {
  return text.split(/\s+/).filter(Boolean);
}

/** Splits `hover:data-[state=open]:bg-accent` into variants and the utility, bracket-aware. */
export function splitVariants(token) {
  let depth = 0;
  let last = -1;
  for (let i = 0; i < token.length; i += 1) {
    const char = token[i];
    if (char === '[' || char === '(') depth += 1;
    else if (char === ']' || char === ')') depth -= 1;
    else if (char === ':' && depth === 0) last = i;
  }
  return {
    variants: last === -1 ? [] : splitTopLevel(token.slice(0, last)),
    utility: token.slice(last + 1),
  };
}

function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const char of text) {
    if (char === '[' || char === '(') depth += 1;
    if (char === ']' || char === ')') depth -= 1;
    if (char === ':' && depth === 0) {
      parts.push(current);
      current = '';
    } else current += char;
  }
  parts.push(current);
  return parts;
}

const SPACING_PREFIXES =
  'p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y|inset|inset-x|inset-y|top|right|bottom|left|start|end|w|h|size|min-w|max-w|min-h|max-h|basis|scroll-m|scroll-p';
const NUMERIC_UTILITY = new RegExp(`^-?(?:${SPACING_PREFIXES})-(\\d+(?:\\.\\d+)?)$`);
const BORDER_WIDTH_NUMBER = /^border(?:-[trblxyse])?-(\d+)$/;

const COLOR_UTILITIES =
  'bg|text|border|ring|outline|fill|stroke|divide|from|via|to|decoration|accent|caret|shadow';
const DEFAULT_PALETTE =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const DEFAULT_COLOR = new RegExp(
  `^(?:${COLOR_UTILITIES})-(?:(?:${DEFAULT_PALETTE})-\\d{2,3}|white|black|gray)(?:/\\d+)?$`,
);
const DEFAULT_TEXT_SIZE = /^text-(?:xs|sm|base|lg|xl|[2-9]xl)$/;
const DEFAULT_RADIUS = /^rounded(?:-[trbl]{1,2}|-[se]{1,2})?-(?:xs|sm|md|lg|xl|2xl|3xl|4xl|full)$/;
const DEFAULT_SHADOW = /^shadow-(?:2xs|xs|sm|md|lg|xl|2xl|inner)$/;

const HEX_COLOR =
  /(?<![\w&])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![\w-])/;
const FUNCTION_COLOR = /\b(?:rgb|rgba|hsl|hsla|hwb|oklch|oklab|lab|lch)\(/i;

/** Calls `visit(stringValue, node)` for every string inside a class expression. */
function walkClassStrings(node, visit) {
  if (!node) return;
  switch (node.type) {
    case 'Literal':
      if (typeof node.value === 'string') visit(node.value, node);
      break;
    case 'TemplateLiteral':
      for (const quasi of node.quasis) visit(quasi.value.cooked ?? quasi.value.raw, quasi);
      for (const expression of node.expressions) walkClassStrings(expression, visit);
      break;
    case 'JSXExpressionContainer':
      walkClassStrings(node.expression, visit);
      break;
    case 'ConditionalExpression':
      walkClassStrings(node.consequent, visit);
      walkClassStrings(node.alternate, visit);
      break;
    case 'LogicalExpression':
    case 'BinaryExpression':
      walkClassStrings(node.left, visit);
      walkClassStrings(node.right, visit);
      break;
    case 'ArrayExpression':
      for (const element of node.elements) walkClassStrings(element, visit);
      break;
    case 'ObjectExpression':
      for (const property of node.properties) {
        if (property.type === 'Property') {
          if (property.computed) walkClassStrings(property.key, visit);
          // `{ 'bg-accent': isActive }` – clsx style: the key is the class
          if (property.key.type === 'Literal' && typeof property.key.value === 'string') {
            visit(property.key.value, property.key);
          }
          walkClassStrings(property.value, visit);
        } else if (property.type === 'SpreadElement') walkClassStrings(property.argument, visit);
      }
      break;
    case 'CallExpression':
      if (isClassFunction(node))
        for (const argument of node.arguments) walkClassStrings(argument, visit);
      break;
    case 'SpreadElement':
      walkClassStrings(node.argument, visit);
      break;
    default:
      break;
  }
}

function isClassFunction(call) {
  return call.callee.type === 'Identifier' && CLASS_FUNCTIONS.has(call.callee.name);
}

/**
 * Builds a rule that checks every class token in a class context.
 * `check(token, report)` gets the raw token; `report(message)` flags it.
 */
function classTokenRule({ description, messages, check }) {
  return {
    meta: { type: 'problem', docs: { description }, schema: [], messages },
    create(context) {
      const seen = new WeakSet();
      function visitString(text, node) {
        if (seen.has(node)) return;
        seen.add(node);
        for (const token of tokens(text)) {
          check(token, (messageId, data) =>
            context.report({ node, messageId, data: { token, ...data } }),
          );
        }
      }
      return {
        JSXAttribute(node) {
          if (node.name.type === 'JSXIdentifier' && node.name.name === 'className' && node.value) {
            walkClassStrings(node.value, visitString);
          }
        },
        CallExpression(node) {
          if (isClassFunction(node)) {
            for (const argument of node.arguments) walkClassStrings(argument, visitString);
          }
        },
      };
    },
  };
}

// ── rules ───────────────────────────────────────────────────────────────────────────────────

const noRawColors = {
  meta: {
    type: 'problem',
    docs: { description: 'Colours come from the theme tokens, never from hex/rgb/hsl values.' },
    schema: [],
    messages: {
      raw: 'Raw colour value "{{value}}". Use a theme class such as bg-surface-raised or text-muted (ui/tokens.css).',
    },
  },
  create(context) {
    function check(text, node) {
      const match = HEX_COLOR.exec(text) ?? FUNCTION_COLOR.exec(text);
      if (match) context.report({ node, messageId: 'raw', data: { value: match[0] } });
    }
    return {
      Literal(node) {
        if (typeof node.value === 'string') check(node.value, node);
      },
      TemplateElement(node) {
        check(node.value.cooked ?? node.value.raw, node);
      },
    };
  },
};

const noArbitraryValues = classTokenRule({
  description: 'No arbitrary Tailwind values in square brackets (p-[13px], bg-[#fff]).',
  messages: {
    arbitrary:
      'Arbitrary value in "{{token}}". Use a theme class; if the theme lacks a value, mark it `// THEME-GAP: …` and report it.',
  },
  check(token, report) {
    const { utility } = splitVariants(token);
    // Variants may use brackets (data-[state=open]:, [&>svg]:) – only the utility part counts.
    if (/\[.*\]/.test(utility)) report('arbitrary');
  },
});

const noImportant = classTokenRule({
  description: 'No !important.',
  messages: {
    important: '"{{token}}" uses !important. Fix the cause instead (class order, variant).',
  },
  check(token, report) {
    const { utility } = splitVariants(token);
    if (/^!./.test(utility) || /[^!]!$/.test(utility) || /!important/.test(token))
      report('important');
  },
});

const noDarkVariant = classTokenRule({
  description: 'No dark: variant; dark mode is a swap of the token variables.',
  messages: { dark: '"{{token}}" uses dark:. Dark mode comes from the tokens only (data-theme).' },
  check(token, report) {
    const { variants } = splitVariants(token);
    if (variants.includes('dark')) report('dark');
  },
});

const spacingScale = classTokenRule({
  description: 'Spacing and size steps only from the design scale.',
  messages: {
    scale:
      '"{{token}}": step {{step}} is not on the spacing scale (0.5 1 1.5 2 2.5 3 3.5 4 4.5 5 6 7 8 9 10 12 14 16). Use a step from the scale or a named size (h-control, w-sidebar).',
    border: '"{{token}}": use border-hairline (1 px) or border-tab (2 px), not a number.',
  },
  check(token, report) {
    const { utility } = splitVariants(token);
    const bare = utility.replace(/^-/, '');
    const match = NUMERIC_UTILITY.exec(utility) ?? NUMERIC_UTILITY.exec(`-${bare}`);
    if (match) {
      const step = match[1];
      if (step !== '0' && !SPACING_SCALE.has(step)) report('scale', { step });
      return;
    }
    const border = BORDER_WIDTH_NUMBER.exec(utility);
    if (border && border[1] !== '0') report('border');
  },
});

const noForeignTheme = classTokenRule({
  description: 'No Tailwind default theme classes; the theme replaces them.',
  messages: {
    foreign: '"{{token}}" does not exist in this theme. Use a token class (see ui/tokens.css).',
    doubled:
      '"{{token}}": the text colours are text-default, text-muted, text-hint, text-disabled, text-on-accent (never text-text-…).',
  },
  check(token, report) {
    const { utility } = splitVariants(token);
    if (/^text-text-/.test(utility)) report('doubled');
    else if (
      DEFAULT_COLOR.test(utility) ||
      DEFAULT_TEXT_SIZE.test(utility) ||
      DEFAULT_RADIUS.test(utility) ||
      DEFAULT_SHADOW.test(utility)
    ) {
      report('foreign');
    }
  },
});

const noInlineStyle = {
  meta: {
    type: 'problem',
    docs: { description: 'No style attribute for looks; CSS custom properties for data are fine.' },
    schema: [],
    messages: {
      style:
        'No inline style for looks. Use theme classes. (A style object with only --custom-properties is allowed for data-driven values.)',
    },
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (node.name.type !== 'JSXIdentifier' || node.name.name !== 'style') return;
        const expression =
          node.value?.type === 'JSXExpressionContainer' ? node.value.expression : null;
        if (expression?.type === 'ObjectExpression' && expression.properties.length > 0) {
          const onlyCustomProperties = expression.properties.every(
            (property) =>
              property.type === 'Property' &&
              !property.computed &&
              ((property.key.type === 'Literal' && String(property.key.value).startsWith('--')) ||
                (property.key.type === 'Identifier' && property.key.name.startsWith('--'))),
          );
          if (onlyCustomProperties) return;
        }
        context.report({ node, messageId: 'style' });
      },
    };
  },
};

const NATIVE_CONTROLS = new Set(['button', 'input', 'select', 'textarea', 'table', 'dialog']);

const noNativeControls = {
  meta: {
    type: 'problem',
    docs: { description: 'Feature modules render library building blocks, not native controls.' },
    schema: [],
    messages: {
      native:
        'Do not render a native <{{name}}> in a module. Use the building block from apps/web/src/ui (or mark `// UI-CANDIDATE: …` and report it).',
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type === 'JSXIdentifier' && NATIVE_CONTROLS.has(node.name.name)) {
          context.report({ node, messageId: 'native', data: { name: node.name.name } });
        }
      },
    };
  },
};

export const uiPlugin = {
  meta: { name: 'billjack-ui' },
  rules: {
    'no-raw-colors': noRawColors,
    'no-arbitrary-values': noArbitraryValues,
    'no-important': noImportant,
    'no-dark-variant': noDarkVariant,
    'spacing-scale': spacingScale,
    'no-foreign-theme': noForeignTheme,
    'no-inline-style': noInlineStyle,
    'no-native-controls': noNativeControls,
  },
};
