'use strict';

const http = require('http');

/**
 * Perform a lightweight, non-intrusive HTTP HEAD probe on a localhost port.
 * Returns { healthStatus: 'healthy', httpStatusCode } or { healthStatus: 'unverified', httpStatusCode: null }.
 */
function probeHostFor(localAddress) {
  const addr = String(localAddress || '').replace(/[[\]]/g, '');
  return addr === '::1' ? '::1' : '127.0.0.1';
}

function probeLocalHttp(port, timeoutMs = 600, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: host,
        port,
        path: '/',
        method: 'HEAD',
        timeout: timeoutMs
      },
      (res) => {
        res.resume();
        resolve({
          healthStatus: 'healthy',
          httpStatusCode: res.statusCode || 200
        });
      }
    );

    req.on('error', () => resolve({ healthStatus: 'unverified', httpStatusCode: null }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ healthStatus: 'unverified', httpStatusCode: null });
    });
    req.end();
  });
}

module.exports = { probeLocalHttp, probeHostFor };
