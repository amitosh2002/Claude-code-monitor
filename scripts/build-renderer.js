'use strict';

const fs = require('fs');
const path = require('path');
const sass = require('sass');
const esbuild = require('esbuild');

const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist-renderer');

async function build() {
  fs.mkdirSync(outDir, { recursive: true });

  // 1. Compile SCSS -> dist-renderer/styles.css
  const scssResult = sass.compile(path.join(rootDir, 'src', 'renderer', 'styles', 'main.scss'), {
    style: 'compressed'
  });
  fs.writeFileSync(path.join(outDir, 'styles.css'), scssResult.css, 'utf8');

  // 2. Bundle React JSX (ignoring .scss import since we compile it above) -> dist-renderer/bundle.js
  await esbuild.build({
    entryPoints: [path.join(rootDir, 'src', 'renderer', 'main.jsx')],
    bundle: true,
    minify: true,
    platform: 'browser',
    target: ['chrome132'],
    outfile: path.join(outDir, 'bundle.js'),
    define: {
      __APP_VERSION__: JSON.stringify(require(path.join(rootDir, 'package.json')).version)
    },
    loader: { '.jsx': 'jsx', '.js': 'jsx' },
    plugins: [
      {
        name: 'ignore-scss',
        setup(buildApi) {
          buildApi.onResolve({ filter: /\.scss$/ }, (args) => ({
            path: args.path,
            namespace: 'ignore-scss'
          }));
          buildApi.onLoad({ filter: /.*/, namespace: 'ignore-scss' }, () => ({
            contents: '',
            loader: 'js'
          }));
        }
      }
    ]
  });

  // 3. Write dist-renderer/index.html
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:;"
    />
    <title>Claude Code Monitor</title>
    <link rel="stylesheet" href="./styles.css" />
  </head>
  <body>
    <div id="root"></div>
    <script src="./bundle.js"></script>
  </body>
</html>
`;
  fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
  console.log('Built dist-renderer/ successfully');
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
