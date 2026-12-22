import type { MarkdownRenderer } from 'vitepress';
import { PLACEHOLDERS } from './site';

const PATTERN = new RegExp(Object.keys(PLACEHOLDERS).join('|'), 'g');

function replace(value: string): string {
  return value.replace(PATTERN, (key) => PLACEHOLDERS[key] ?? key);
}

interface Token {
  type: string;
  content: string;
  attrs: [string, string][] | null;
  children: Token[] | null;
}

function visit(tokens: Token[]): void {
  for (const token of tokens) {
    if (token.content) token.content = replace(token.content);
    if (token.attrs) {
      for (const attr of token.attrs) attr[1] = replace(attr[1]);
    }
    if (token.children) visit(token.children);
  }
}

/**
 * Replaces the placeholders of site.ts (`__REPO_URL__`, `__REPO__`, `__SITE_URL__`, `%IMPRINT_…%`)
 * in text, links and code blocks, so the repository address is set in exactly one place. Runs as a core
 * rule – before rendering, so the dead-link check sees the final addresses.
 */
export function placeholderPlugin(md: MarkdownRenderer): void {
  md.core.ruler.push('billjack_placeholders', (state) => {
    visit(state.tokens);
  });
}
