// node tools/test_paved.mjs : checks the paving lookup used for the walker's feet
import { readFileSync } from 'node:fs';
import assert from 'node:assert';
const src = readFileSync(new URL('../src/world.js', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('export function pavedIndex'), src.indexOf('function buildFields(')).replace('export ', '');
const q = new Function(`${body}; return pavedIndex();`)();
q.add([-10, 0, -10, 10, 2, -10, -10, 0, 10]);       // slopes up to the east, spans many cells and negative coordinates
q.add([-9, 5, -9, -8, 5, -9, -9, 5, -8]);           // a higher patch on top
assert.ok(Math.abs(q.at(-5, -5) - 0.5) < 1e-9); assert.ok(Math.abs(q.at(0, -9.9) - 1) < 1e-9);
assert.equal(q.at(-8.8, -8.8), 5); assert.equal(q.at(5, 5), -Infinity); assert.equal(q.at(500, 500), -Infinity);
console.log('paved lookup ok');
