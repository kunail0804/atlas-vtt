import { expect, it } from 'vitest';
import { salvageJson } from '../../../src/app/utils/jsonSalvage';

const WHOLE = JSON.stringify({ a: 1, list: [1, 2, { b: 'x,}]"' }, 4], c: { d: true, e: 'f' } });

it('reads a text cut off halfway through a write up to its last whole values', () => {
  expect(salvageJson(WHOLE.slice(0, WHOLE.indexOf('4]') + 1))).toEqual({ a: 1, list: [1, 2, { b: 'x,}]"' }] });
  expect(salvageJson(WHOLE.slice(0, -4))).toEqual({ a: 1, list: [1, 2, { b: 'x,}]"' }, 4], c: { d: true } });
});

it('keeps nothing of a text no beginning of which parses', () => {
  expect(salvageJson('garbage')).toBeNull();
  expect(salvageJson('')).toBeNull();
  expect(salvageJson('{"a": ')).toBeNull();
});
