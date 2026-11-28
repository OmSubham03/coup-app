const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const serverRoot = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(serverRoot, 'client.html'), 'utf8');
const source = html.match(/<script data-app-startup>([\s\S]*?)<\/script>/)[1];
const modules = [...html.matchAll(/<script src="([^"]+)" data-app-module/g)].map(([, src]) => ({
  src: 'https://timecrushers.pages.dev' + src,
  getAttribute: name => name === 'src' ? src : null
}));

function harness({ failInit = false } = {}) {
  const elements = new Map([
    ['app-controls', { disabled: true }],
    ['app-startup', { hidden: false }],
    ['app-startup-status', { textContent: '' }],
    ['app-startup-reload', { hidden: true }]
  ]);
  const events = new Map();
  const errors = [];
  const calls = [];
  const timers = new Map();
  let nextTimer = 1;
  const context = vm.createContext({
    document: {
      getElementById: id => {
        assert.ok(elements.has(id), id);
        return elements.get(id);
      },
      querySelectorAll: selector => {
        assert.equal(selector, 'script[data-app-module]');
        return modules;
      },
      addEventListener: (name, callback) => events.set('document:' + name, callback)
    },
    window: { addEventListener: (name, callback) => events.set('window:' + name, callback) },
    console: { error: (...args) => errors.push(args) },
    setTimeout: (callback, delay) => {
      const id = nextTimer++;
      timers.set(id, { callback, delay });
      return id;
    },
    clearTimeout: id => timers.delete(id),
    initializeApp: () => {
      calls.push('initialize');
      if (failInit) throw new Error('Storage unavailable');
    },
    resumeSavedSessionReconnect: () => calls.push('reconnect')
  });
  vm.runInContext(source, context);
  const run = text => vm.runInContext(text, context);
  const loaded = module => context.checkScriptsLoaded(module);
  const domReady = () => events.get('document:DOMContentLoaded')();
  return { context, elements, errors, calls, timers, events, run, loaded, domReady };
}

test('Homepage content and guide links exist without JavaScript; only game controls are gated', () => {
  assert.doesNotMatch(html, /app-loader|loaderStartTime|minLoaderTime/);
  assert.match(html, /<fieldset id="app-controls" class="container" aria-label="TimeCrusher games" disabled>/);
  assert.doesNotMatch(html, /class="container"[^>]*display\s*:\s*none/);
  assert.match(html, /Enable JavaScript to play/);
  const fallback = html.match(/<nav class="startup-guides"[^>]*>([\s\S]*?)<\/nav>/)[1];
  const links = [...fallback.matchAll(/href="([^"]+)"/g)].map(([, href]) => href);
  const guideDirs = fs.readdirSync(path.join(serverRoot, 'public/games'));
  assert.equal(links.length, guideDirs.length);
  assert.equal(new Set(links).size, links.length);
  for (const dir of guideDirs) assert.ok(links.includes('/games/' + dir + '/'));
  assert.ok(html.includes('class="home-hero-description">Time Crushers'));
  assert.equal((html.match(/data-app-module defer onload="checkScriptsLoaded\(this\)" onerror="appScriptFailed\(this\)"/g) || []).length, modules.length);
});

test('Startup initializes and reconnects once, only after DOM and all modules are ready', () => {
  const app = harness();
  for (const module of modules.slice(0, -1)) app.loaded(module);
  app.domReady();
  assert.deepEqual(app.calls, []);
  assert.equal(app.elements.get('app-controls').disabled, true);
  app.loaded(modules.at(-1));
  assert.deepEqual(app.calls, ['initialize', 'reconnect']);
  assert.equal(app.run('appReady'), true);
  assert.equal(app.elements.get('app-controls').disabled, false);
  assert.equal(app.elements.get('app-startup').hidden, true);
  assert.equal(app.timers.size, 0);
  app.loaded(modules.at(-1));
  app.domReady();
  assert.deepEqual(app.calls, ['initialize', 'reconnect']);
  assert.equal(app.run('scriptsLoaded'), modules.length);
});

test('All modules loading before DOM readiness does not initialize prematurely', () => {
  const app = harness();
  modules.forEach(app.loaded);
  assert.equal(app.run('scriptsLoaded'), modules.length);
  assert.deepEqual(app.calls, []);
  app.domReady();
  assert.deepEqual(app.calls, ['initialize', 'reconnect']);
});

test('A module load failure leaves the homepage available with explicit recovery and no initialization', () => {
  const app = harness();
  modules.slice(0, -1).forEach(app.loaded);
  app.context.appScriptFailed(modules.at(-1));
  app.domReady();
  assert.equal(app.run('appReady'), false);
  assert.equal(app.elements.get('app-controls').disabled, true);
  assert.equal(app.elements.get('app-startup').hidden, false);
  assert.equal(app.elements.get('app-startup-reload').hidden, false);
  assert.match(app.elements.get('app-startup-status').textContent, /could not load/);
  assert.deepEqual(app.calls, []);
  assert.equal(app.errors.length, 1);
  app.loaded(modules.at(-1));
  assert.deepEqual(app.calls, []);
});

test('Module execution errors fail startup even when the script load event fires', () => {
  const app = harness();
  const error = new Error('Module execution failed');
  app.events.get('window:error')({ filename: modules[3].src, error });
  modules.forEach(app.loaded);
  app.domReady();
  assert.deepEqual(app.calls, []);
  assert.equal(app.elements.get('app-controls').disabled, true);
  assert.equal(app.errors[0][2], error);
});

test('An initialization error is surfaced and never enables gameplay or reconnects', () => {
  const app = harness({ failInit: true });
  modules.forEach(app.loaded);
  app.domReady();
  assert.deepEqual(app.calls, ['initialize']);
  assert.equal(app.run('appReady'), false);
  assert.equal(app.elements.get('app-controls').disabled, true);
  assert.match(app.elements.get('app-startup-status').textContent, /could not load/);
  assert.equal(app.errors.length, 1);
});

test('A stalled script shows a timed recovery message and can still recover on a late load', () => {
  const app = harness();
  modules.slice(0, -1).forEach(app.loaded);
  const timer = [...app.timers.values()][0];
  assert.equal(timer.delay, 15000);
  timer.callback();
  assert.match(app.elements.get('app-startup-status').textContent, /taking longer/);
  assert.equal(app.elements.get('app-startup-reload').hidden, false);
  assert.equal(app.elements.get('app-controls').disabled, true);
  assert.deepEqual(app.calls, []);
  app.loaded(modules.at(-1));
  app.domReady();
  assert.equal(app.run('appReady'), true);
  assert.equal(app.elements.get('app-controls').disabled, false);
});
