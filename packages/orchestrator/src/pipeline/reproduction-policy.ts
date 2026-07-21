import ts from 'typescript'

const MAX_MODEL_TEST_BYTES = 16 * 1024
const PRODUCT_IMPORT_PATTERN = /^\.\.\/src\/[A-Za-z0-9._/-]+\.ts$/
const BLOCKED_IDENTIFIERS = new Set([
  'Bun',
  'Deno',
  'Function',
  'WebSocket',
  '__dirname',
  '__filename',
  'eval',
  'fetch',
  'global',
  'globalThis',
  'process',
  'require',
])
const BLOCKED_PROPERTIES = new Set(['__proto__', 'constructor', 'prototype'])

export function assertSafeModelTest(
  content: string,
  options: { readonly requiredProductImport?: string } = {},
): void {
  if (Buffer.byteLength(content, 'utf8') > MAX_MODEL_TEST_BYTES) {
    throw new Error(`Model reproduction exceeds ${MAX_MODEL_TEST_BYTES} bytes`)
  }

  const source = ts.createSourceFile(
    'model-reproduction.test.ts',
    content,
    ts.ScriptTarget.ESNext,
    true,
    ts.ScriptKind.TS,
  )
  const diagnostics = ts.transpileModule(content, {
    compilerOptions: { target: ts.ScriptTarget.ESNext },
    reportDiagnostics: true,
  }).diagnostics ?? []
  if (diagnostics.some((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)) {
    throw new Error('Model reproduction contains invalid TypeScript syntax')
  }

  let hasVitestImport = false
  let hasProductImport = false
  const productImports = new Set<string>()
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      const moduleName = ts.isStringLiteral(node.moduleSpecifier)
        ? node.moduleSpecifier.text
        : ''
      if (moduleName === 'vitest') {
        hasVitestImport = true
      } else if (PRODUCT_IMPORT_PATTERN.test(moduleName) && !moduleName.includes('..', 3)) {
        hasProductImport = true
        productImports.add(moduleName)
      } else {
        throw new Error(`Model reproduction imports a disallowed module: ${moduleName || '<dynamic>'}`)
      }
    }

    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      throw new Error('Model reproduction may not use dynamic imports')
    }
    if (ts.isNewExpression(node)) {
      throw new Error('Model reproduction may not construct runtime objects')
    }
    if (ts.isElementAccessExpression(node)) {
      throw new Error('Model reproduction may not use computed property access')
    }
    if (ts.isIdentifier(node) && BLOCKED_IDENTIFIERS.has(node.text)) {
      throw new Error(`Model reproduction uses a blocked runtime identifier: ${node.text}`)
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      BLOCKED_PROPERTIES.has(node.name.text)
    ) {
      throw new Error(`Model reproduction uses a blocked runtime property: ${node.name.text}`)
    }

    ts.forEachChild(node, visit)
  }
  visit(source)

  if (!hasVitestImport || !hasProductImport) {
    throw new Error('Model reproduction must import Vitest and repository product code')
  }
  if (
    options.requiredProductImport !== undefined &&
    !productImports.has(options.requiredProductImport)
  ) {
    throw new Error(`Model reproduction must import ${options.requiredProductImport}`)
  }
}
