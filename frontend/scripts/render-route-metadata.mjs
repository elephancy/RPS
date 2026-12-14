import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { accountPaths, pages } from '../src/seoMetadata.mjs';
import { renderNginxRouteMap } from './nginx-route-map.mjs';

const shell = await readFile('build/index.html', 'utf8');
const title = /<title>[^<]*<\/title>/g;
const description = /<meta name="description" content="[^"]*"\s*\/?>/g;
if ([...shell.matchAll(title)].length !== 1 || [...shell.matchAll(description)].length !== 1) {
  throw new Error('Expected one title and description in the built shell');
}
if (/<link\b[^>]*rel="canonical"|<meta\b[^>]*name="robots"/i.test(shell)) {
  throw new Error('Built shell unexpectedly contains canonical or robots metadata');
}

const escape = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
await mkdir('build/_seo', { recursive: true });
// React replaces this small, navigable overview when it mounts.
const navigation = Object.entries(pages).map(([path, [label]]) =>
  `<a href="${path}">${escape(label.split(' | ')[0])}</a>`).join(' · ');
await writeFile('build/_seo/private.html', shell.replace('</head>', '<meta name="robots" content="noindex,follow" /></head>'));
for (const path of [...Object.keys(pages), ...accountPaths]) {
  const [pageTitle, pageDescription] = pages[path] ?? pages['/'];
  const directive = pages[path]
    ? `<link rel="canonical" href="https://rps.elfeel.me${path}" />`
    : '<meta name="robots" content="noindex,follow" />';
  const html = shell.replace(title, `<title>${escape(pageTitle)}</title>`)
    .replace(description, `<meta name="description" content="${escape(pageDescription)}" />\n    ${directive}`);
  const initial = pages[path] ? html.replace('<div id="root"></div>',
    `<div id="root"><main><h1>${escape(pageTitle.split(' | ')[0])}</h1><p>${escape(pageDescription)}</p><nav aria-label="Public pages">${navigation}</nav></main></div>`) : html;
  await writeFile(`build/_seo/${path === '/' ? 'home' : path.slice(1)}.html`, initial);
}
await writeFile('build/_seo/not-found.html', shell
  .replace(title, '<title>Page not found | RPS Arcade</title>')
  .replace(description, '<meta name="description" content="This RPS page could not be found." />\n    <meta name="robots" content="noindex,follow" />'));
await writeFile('build/_seo/nginx-routes.map', renderNginxRouteMap());
