import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forOtherPrograms } from './portable.ts';

test('export to other programs leaves out Kindred fields and keeps partnership facts and ordinary text', () => {
  const lines = [
    '0 HEAD', '1 _KINDRED_NAME A long name', '2 CONC second part', '0 @I1@ INDI', '1 _KINDRED_ID i1',
    '1 NAME Test /Example/', '1 NOTE _KINDRED_ID is a tag', '1 _KINDRED_LIVING Y', '0 @F1@ FAM',
    '1 _KINDRED_KIND betrothal', '1 _KINDRED_BEGAN', '2 DATE 1980', '0 @F2@ FAM',
    '1 _KINDRED_BEGAN', '2 DATE 1981', '1 _KINDRED_END separation', '2 DATE 1982', '0 TRLR', '',
  ];
  assert.deepEqual(forOtherPrograms(lines.join('\r\n')).split('\r\n'), [
    '0 HEAD', '0 @I1@ INDI', '1 NAME Test /Example/', '1 NOTE _KINDRED_ID is a tag',
    '0 @F1@ FAM', '1 ENGA', '2 DATE 1980', '0 @F2@ FAM', '1 EVEN', '2 TYPE Partnership began',
    '2 DATE 1981', '1 EVEN', '2 TYPE Partnership ended (separation)', '2 DATE 1982', '0 TRLR', '',
  ]);
});
