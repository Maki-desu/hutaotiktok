"use strict";

const fs = require("node:fs");
const fsPromises = require("node:fs/promises");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableError(err) {
  return Boolean(
    err &&
      (err.code === "EBUSY" ||
        err.code === "EPERM" ||
        err.code === "EACCES" ||
        err.code === "ENOTEMPTY"),
  );
}

function wrapAsyncPromiseMethod(obj, methodName, maxAttempts = 25) {
  const orig = obj[methodName]?.bind(obj);
  if (!orig) return;
  obj[methodName] = async function patchedFsPromiseMethod(...args) {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await orig(...args);
      } catch (err) {
        if (!isRetryableError(err) || attempt === maxAttempts) {
          throw err;
        }
        await sleep(350);
      }
    }
  };
}

for (const method of ["open", "writeFile", "rename", "unlink", "rm", "rmdir", "copyFile"]) {
  wrapAsyncPromiseMethod(fsPromises, method, 25);
}
if (fs.promises && fs.promises !== fsPromises) {
  for (const method of ["open", "writeFile", "rename", "unlink", "rm", "rmdir", "copyFile"]) {
    wrapAsyncPromiseMethod(fs.promises, method, 25);
  }
}
