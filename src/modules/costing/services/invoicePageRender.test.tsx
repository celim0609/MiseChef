import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { renderToStaticMarkup } from 'react-dom/server';
import { WorkspaceRegionProvider } from '../../../regions';
import * as presentation from './invoicePresentation';
import * as feedback from '../components/InvoiceFeedback';
const require = createRequire(import.meta.url);
const code = ts.transpileModule(readFileSync(new URL('../pages/Invoices/index.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports: Record<string, any> = {};
// Only I/O is isolated: render the actual page with its real region provider, model and dialog hook.
new Function('require', 'exports', code)((name: string) => {
  if (name === '../../../../../functions/invoiceVerification.js') return require('../../../../functions/invoiceVerification.js');
  if (name === '../../components/invoiceFinancialDraft') return require('../components/invoiceFinancialDraft');
  if (name === '../../services') return {};
  if (name === '../../../../regions') return { useWorkspaceRegion: require('../../../regions/WorkspaceRegionProvider').useWorkspaceRegion };
  if (name === '../../services/invoicePresentation') return presentation;
  if (name === '../../components/InvoiceFeedback') return feedback;
  if (name === '../../../../utils/customerErrorMessages') return { getCustomerFriendlyErrorMessage: () => '' };
  return require(name);
}, exports);
const Page = exports.default;
test('actual Invoice page renders with the real Malaysia and Singapore region provider', () => {
  const previous = globalThis.window;
  globalThis.window = { location: { search: '' } } as Window & typeof globalThis;
  try {
    for (const country of ['MY', 'SG'] as const) {
      const html = renderToStaticMarkup(<WorkspaceRegionProvider workspace={{country}}><Page onOpenInvoice={() => {}} /></WorkspaceRegionProvider>);
      assert.ok(html.includes('Invoices &amp; purchases'));
      assert.ok(html.includes('Invoice dashboard'));
      assert.ok(html.includes('Needs Review'));
      assert.ok(html.includes('Recorded'));
      assert.ok(!html.includes('OCR status'));
      assert.ok(!html.includes('Record Expense Only'));
      assert.ok(html.includes('No invoices match this view.'));
    }
  } finally { if (previous) globalThis.window = previous; else delete (globalThis as any).window; }
});
