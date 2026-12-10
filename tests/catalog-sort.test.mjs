import test from 'node:test';
import assert from 'node:assert/strict';
import {compareCatalogCards, getCatalogSort, ratingRank} from '../src/lib/catalog-sort.ts';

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

test('за оцінкою: спершу з оцінкою (надійніша вища — вище), далі з малою кількістю оцінок, потім решта за назвою', () => {
  const card = (name, percent, ratingCount, rated = true) => ({name,balance:0,year:0,updated:'',negative:0,
    ratingRank: rated ? ratingRank(percent, ratingCount) : -1, ratingCount});
  const cards = [card('без оцінок б',0,0,false), card('мало',100,3,false), card('сімдесят',70,500), card('сто з шести',100,6),
    card('без оцінок а',0,0,false), card('дев’яносто сім зі ста п’ятдесяти семи',97,157), card('мало більше',90,4,false)];
  assert.deepEqual([...cards].sort((a,b) => compareCatalogCards(a,b,getCatalogSort('rating'))).map(x=>x.name),
    ['дев’яносто сім зі ста п’ятдесяти семи','сімдесят','сто з шести','мало більше','мало','без оцінок а','без оцінок б']);
  assert.equal(ratingRank(50, 0), -1);
  assert.ok(ratingRank(100, 1000) > ratingRank(100, 10));
});
