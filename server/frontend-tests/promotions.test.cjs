const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const serverRoot = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(serverRoot, 'client.html'), 'utf8');
const source = fs.readFileSync(path.join(serverRoot, 'public/js/promotions.js'), 'utf8');

function harness() {
  const elements = new Map();
  function element() {
    const events = new Map();
    return {
      hidden: false, style: {}, textContent: '', children: [], focused: false,
      classList: { contains: name => ['active', 'home-active'].includes(name) },
      addEventListener: (name, callback) => events.set(name, callback),
      dispatch: (name, event = {}) => events.get(name)?.(event),
      append(child) { this.children.push(child); },
      remove() { this.removed = true; },
      focus() { this.focused = true; }
    };
  }
  for (const id of ['studio-trailer-open', 'studio-video', 'studio-trailer-close',
    'studio-video-status', 'screen-menu', 'game-list-view']) elements.set(id, element());
  const frames = [];
  const errors = [];
  const warnings = [];
  const timers = new Map();
  let observer;
  const document = {
    getElementById: id => elements.get(id) || null,
    createElement: tag => {
      assert.equal(tag, 'iframe');
      const iframe = element();
      frames.push(iframe);
      return iframe;
    }
  };
  const context = vm.createContext({
    document,
    console: { error: (...args) => errors.push(args), warn: (...args) => warnings.push(args) },
    setTimeout: (callback, delay) => {
      const id = timers.size + 1;
      timers.set(id, { callback, delay });
      return id;
    },
    clearTimeout: id => timers.delete(id),
    MutationObserver: class {
      constructor(callback) { observer = callback; }
      observe() {}
    }
  });
  vm.runInContext(source, context);
  const click = (id, modifiers = {}) => {
    const event = { button: 0, prevented: false, preventDefault() { this.prevented = true; }, ...modifiers };
    elements.get(id).dispatch('click', event);
    return event;
  };
  return { elements, frames, errors, warnings, timers, click, observe: () => observer() };
}

test('Studio promotion is below games, has a local lazy poster and native store/video links, and no initial iframe', () => {
  const promotion = html.match(/<section class="home-studio"[\s\S]*?<\/section>/)[0];
  assert.ok(html.indexOf('id="home-studio"') > html.indexOf('id="home-game-list"'));
  assert.ok(html.indexOf('id="home-studio"') < html.indexOf('id="home-how"'));
  assert.match(promotion, /aria-labelledby="home-studio-title"/);
  const header = html.match(/<header class="home-header">([\s\S]*?)<\/header>/)[1];
  assert.ok(header.includes('<a href="#home-studio">Hobby Studio</a>'));
  assert.match(promotion, /href="https:\/\/play\.google\.com\/store\/apps\/details\?id=premium\.godot\.scoundrel"/);
  assert.match(promotion, /href="https:\/\/www\.youtube\.com\/watch\?v=5glgiBddF-k"/);
  assert.match(promotion, /src="\/icons\/scoundrel-trailer\.jpg" width="1280" height="720" loading="lazy"/);
  assert.ok(fs.existsSync(path.join(serverRoot, 'public/icons/scoundrel-trailer.jpg')));
  assert.doesNotMatch(promotion, /<iframe|src="https:\/\//);
  assert.match(promotion, /Opening the player connects to YouTube/);
  assert.match(html, /<script src="\/js\/promotions.js" defer onerror=/);
  assert.doesNotMatch(html, /<script src="\/js\/promotions.js" data-app-module/);
  assert.doesNotMatch(source, /\bfetch\s*\(|new WebSocket|localStorage|sessionStorage/);
  assert.match(fs.readFileSync(path.join(serverRoot, 'public/css/home.css'), 'utf8'), /aspect-ratio: 16 \/ 9/);
});

test('No YouTube request or timer before activation; click loads one privacy-enhanced player without autoplay', () => {
  const app = harness();
  assert.equal(app.frames.length, 0);
  assert.equal(app.timers.size, 0);
  assert.equal(app.click('studio-trailer-open').prevented, true);
  const frame = app.frames[0];
  assert.equal(frame.src, 'https://www.youtube-nocookie.com/embed/5glgiBddF-k?autoplay=0');
  assert.equal(frame.referrerPolicy, 'strict-origin-when-cross-origin');
  assert.equal(frame.allow, 'encrypted-media; picture-in-picture');
  assert.equal(frame.allowFullscreen, true);
  assert.equal(frame.focused, true);
  assert.match(frame.title, /Scoundrel/);
  assert.equal(app.elements.get('studio-trailer-open').hidden, true);
  assert.equal(app.elements.get('studio-trailer-close').hidden, false);
  app.click('studio-trailer-open');
  assert.equal(app.frames.length, 1);
  frame.dispatch('load');
  assert.equal(app.timers.size, 0);
  assert.match(app.elements.get('studio-video-status').textContent, /if playback is unavailable/);
});

test('Modified clicks keep the external YouTube link rather than injecting a player', () => {
  const app = harness();
  for (const modifier of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
    assert.equal(app.click('studio-trailer-open', modifier).prevented, false);
  }
  assert.equal(app.frames.length, 0);
});

test('Closing stops the player, restores the poster and focus, and ignores stale iframe events', () => {
  const app = harness();
  app.click('studio-trailer-open');
  const first = app.frames[0];
  assert.equal(app.click('studio-trailer-close').prevented, true);
  assert.equal(first.removed, true);
  assert.equal(app.timers.size, 0);
  assert.equal(app.elements.get('studio-trailer-open').hidden, false);
  assert.equal(app.elements.get('studio-trailer-open').focused, true);
  assert.equal(app.elements.get('studio-trailer-close').hidden, true);
  assert.equal(app.elements.get('studio-video-status').textContent, '');
  app.click('studio-trailer-open');
  first.dispatch('error');
  first.dispatch('load');
  assert.equal(app.errors.length, 0);
  assert.match(app.elements.get('studio-video-status').textContent, /Opening/);
  assert.equal(app.frames.length, 2);
});

test('Player errors and slow loads are explicit and preserve the external fallback', () => {
  const app = harness();
  app.click('studio-trailer-open');
  const timer = [...app.timers.values()][0];
  assert.equal(timer.delay, 15000);
  timer.callback();
  assert.equal(app.warnings.length, 1);
  assert.match(app.elements.get('studio-video-status').textContent, /taking longer/);
  app.frames[0].dispatch('error');
  assert.equal(app.errors.length, 1);
  assert.match(app.elements.get('studio-video-status').textContent, /could not load/);
  assert.equal(app.elements.get('studio-trailer-close').hidden, false);
});

test('Opening a setup or leaving the menu removes the hidden player; changing theme does not', () => {
  for (const leave of ['setup', 'gameplay']) {
    const app = harness();
    app.click('studio-trailer-open');
    app.observe();
    assert.notEqual(app.frames[0].removed, true);
    if (leave === 'setup') app.elements.get('game-list-view').style.display = 'none';
    else app.elements.get('screen-menu').classList.contains = () => false;
    app.observe();
    assert.equal(app.frames[0].removed, true);
    assert.equal(app.elements.get('studio-trailer-open').hidden, false);
  }
});
