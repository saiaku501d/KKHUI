import test from 'node:test';
import assert from 'node:assert/strict';
import {compareCatalogCards, getCatalogSort} from '../src/lib/catalog-sort.ts';

test('за замовчуванням спершу ігри без негативних балів, далі за балансом і роком', () => {
  const card = (name, balance, year, negative = Math.max(0,-balance)) => ({name,balance,year,updated:'',negative});
  const cards = [
    card('нуль',0,2026),
    card('мінус п’ять',-5,2025),
    card('плюс один',1,2025),
    card('мінус один',-1,2024),
    card('плюс три',3,2023),
    card('плюс три новіша',3,2024),
    card('інша плюс три',3,2024),
    card('плюс два із застереженням',2,2026,1),
  ];
  const sorted = mode => [...cards].sort((a,b) => compareCatalogCards(a,b,getCatalogSort(mode))).map(x=>x.name);
  assert.deepEqual(sorted(null),[
    'інша плюс три','плюс три новіша','плюс три','плюс один','нуль',
    'плюс два із застереженням','мінус один','мінус п’ять',
  ]);
  assert.deepEqual(sorted('balance'),[
    'інша плюс три','плюс три новіша','плюс три','плюс два із застереженням','плюс один','нуль','мінус один','мінус п’ять',
  ]);
  assert.deepEqual(sorted('unsupported'),sorted(null));
  assert.deepEqual(sorted('year').slice(0,3),['нуль','плюс два із застереженням','мінус п’ять']);
});
