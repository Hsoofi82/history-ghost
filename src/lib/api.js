'use strict';
// One API namespace for every browser.
// Firefox exposes the promise-based `browser` object; Chromium only has `chrome`
// (promise-based from Chrome 99 on). Every file of this extension uses `HG.*`
// so the same code runs on Chrome, Edge, Brave, Opera, Vivaldi and Firefox.

const HG = (typeof globalThis.browser !== 'undefined' && globalThis.browser && globalThis.browser.runtime)
  ? globalThis.browser
  : globalThis.chrome;
