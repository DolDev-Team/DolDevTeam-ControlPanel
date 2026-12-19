/** File names can hold spaces, and route folders hold brackets and parentheses */
const quoted = (filenames) => filenames.map((name) => `"${name}"`).join(' ')

module.exports = {
  // Run type-check on changes to TypeScript files
  '**/*.ts?(x)': () => 'bun run type-check',
  // Lint & Prettify TS and JS files
  '**/*.(ts|tsx|js)': (filenames) => [
    `bunx eslint --no-warn-ignored ${quoted(filenames)}`,
    `bunx prettier --write ${quoted(filenames)}`,
  ],
}
