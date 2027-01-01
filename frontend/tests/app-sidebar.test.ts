import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const assets = registerHooks({
  load(url, context, nextLoad) {
    return url.endsWith('.svg')
      ? {
          format: 'module',
          shortCircuit: true,
          source: 'export default "asset.svg";',
        }
      : nextLoad(url, context);
  },
});
const { AppSidebar } = await import('@/components/layout/app-sidebar');
const { TooltipProvider } = await import('@/components/ui/tooltip');
assets.deregister();

function sidebarLinks(path: string) {
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: [path] },
      createElement(TooltipProvider, null, createElement(AppSidebar)),
    ),
  );
  return [...html.matchAll(/<a [^>]*>/g)].map(([tag]) => ({
    href: /href="([^"]*)"/.exec(tag)?.[1],
    className: /class="([^"]*)"/.exec(tag)?.[1] ?? '',
    current: tag.includes('aria-current="page"'),
  }));
}

test('the sidebar marks only the current page', () => {
  for (const path of ['/', '/calendario', '/despesas', '/patrimonio']) {
    assert.deepEqual(
      sidebarLinks(path)
        .filter((link) => link.current)
        .map((link) => link.href),
      [path],
    );
  }
});

// TooltipTrigger's Slot joins classNames as text, so a NavLink className
// function would be printed into the attribute instead of being called.
test('sidebar links get real classes, including the active style', () => {
  const links = sidebarLinks('/despesas');
  assert.ok(links.length > 0);
  for (const { className } of links) {
    assert.doesNotMatch(className, /isActive|=&gt;|=>/);
    assert.match(className, /(^| )relative( |$)/);
    assert.match(className, /aria-\[current=page\]:bg-accent/);
  }
});
