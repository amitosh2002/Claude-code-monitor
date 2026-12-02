'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowedLocalUrl } = require('../../electron/ipc/ipcHandlers');

test('isAllowedLocalUrl permits only localhost http/https URLs', () => {
  assert.equal(isAllowedLocalUrl('http://localhost:5179'), true);
  assert.equal(isAllowedLocalUrl('http://127.0.0.1:3000/health'), true);
  assert.equal(isAllowedLocalUrl('https://localhost:8443'), true);
  assert.equal(isAllowedLocalUrl('https://example.com'), false);
  assert.equal(isAllowedLocalUrl('file:///C:/Windows/System32/calc.exe'), false);
  assert.equal(isAllowedLocalUrl('javascript:alert(1)'), false);
  assert.equal(isAllowedLocalUrl('not-a-url'), false);
});
