import assert from 'node:assert/strict';
import { lookalike } from './count.mjs';
const real = '0x55d398326f99059ff775485246999027b3197955';
assert.equal(lookalike('0x55d3aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa7955', real), true);
assert.equal(lookalike(real, real), false);
assert.equal(lookalike('0x55d3aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa7956', real), false);
assert.equal(lookalike('0x55d4aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa7955', real), false);
console.log('lookalike tests passed');
