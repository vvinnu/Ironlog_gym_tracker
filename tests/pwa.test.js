import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import config from "../vite.config.js";

const manifest = JSON.parse(readFileSync("public/manifest.webmanifest","utf8"));
test("development and Pages manifest launch within the same origin and base", () => {
  for (const origin of ["http://localhost:5173","https://example.github.io"]) {
    const root = new URL(config.base,origin);
    const file = new URL("manifest.webmanifest", root);
    for (const key of ["scope","start_url","id"]) assert.equal(new URL(manifest[key],file).href,root.href);
    for (const icon of manifest.icons) assert.ok(new URL(icon.src,file).href.startsWith(root.href));
  }
  assert.deepEqual(manifest.icons.map(icon=>icon.sizes),["192x192","512x512"]);
  for (const size of [180,192,512]) {
    const png = readFileSync("public/icon-" + size + ".png");
    assert.equal(png.toString("ascii",1,4),"PNG");
    assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[size,size]);
  }
});

test("worker activates with scoped assets and removes only retired IronLog caches", async () => {
  const listeners = {}, removed = [], assets = [];
  const scope = "https://example.github.io" + config.base;
  const self = {registration:{scope}, clients:{claim(){}},
    addEventListener(name,cb){ listeners[name]=cb; }};
  const caches = {async keys(){return ["other","ironlog-v2","ironlog-drafts","ironlog-v3"];},
    async open(){return { addAll(urls){assets.push(...urls);} };},
    delete(key){removed.push(key);}};
  runInNewContext(readFileSync("public/sw.js","utf8"), {self,caches});
  for (const name of ["install","activate"]) {
    let done;
    listeners[name]({waitUntil(value){done=value;}});
    await done;
  }
  assert.equal(assets[0],scope);
  assert.ok(assets.every(url=>url.startsWith(scope)));
  assert.deepEqual(removed,["ironlog-v2"]);
});
