'use strict';

const fs = require('fs');

if (process.platform === 'win32') {
  const origWriteFile = fs.writeFile;
  fs.writeFile = function (p, data) {
    const cb = arguments[arguments.length - 1];
    if (typeof p === 'string' && typeof cb === 'function' && /[\\/]esbuild-[0-9a-f]{64}$/.test(p)) {
      return setImmediate(() => cb(new Error('esbuild temp bridge disabled by esbuild-tmp-shim')));
    }
    return origWriteFile.apply(fs, arguments);
  };
}
