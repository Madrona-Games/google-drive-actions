import { describe, expect, it } from 'vitest';
import { getInputAsArray, getInputAsBool, getInputAsInt } from './action-utils';
import { setInputs } from '../test-support/inputs';

describe('getInputAsArray', () => {
  it('splits a multi-line input, dropping blank lines and surrounding spaces', () => {
    setInputs({ 'restore-keys': 'Library-Linux-\n\n  Library-  \n' });

    expect(getInputAsArray('restore-keys')).toEqual(['Library-Linux-', 'Library-']);
  });

  it('removes the space after a leading "!" so the line stays an exclusion pattern', () => {
    setInputs({ path: 'Library\n!  Library/Temp' });

    expect(getInputAsArray('path')).toEqual(['Library', '!Library/Temp']);
  });

  it('returns an empty list when the input is not set', () => {
    expect(getInputAsArray('restore-keys')).toEqual([]);
  });
});

describe('getInputAsInt', () => {
  it.each([
    ['7', 7],
    ['0', 0],
    ['abc', undefined],
    ['-1', undefined],
    ['0.5', undefined],
    ['7days', undefined],
    ['1e3', undefined],
    ['', undefined],
  ])('reads %j as %j', (raw, expected) => {
    setInputs({ 'max-cache-age': raw });

    expect(getInputAsInt('max-cache-age')).toBe(expected);
  });
});

describe('getInputAsBool', () => {
  it.each([
    ['true', true],
    ['TRUE', true],
    ['false', false],
    ['yes', false],
    ['', false],
  ])('reads %j as %j', (raw, expected) => {
    setInputs({ 'lookup-only': raw });

    expect(getInputAsBool('lookup-only')).toBe(expected);
  });
});
