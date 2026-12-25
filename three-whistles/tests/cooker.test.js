import test from 'node:test';
import assert from 'node:assert/strict';
import { cooker, step, turn, cook, verdict, share, speed, boils, presses, lidFree, FOODS, FLAMES } from '../src/cooker.js';

const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} should be within ${by} of ${b}`);
const gap = (food, flame) => { const c = cooker(food); turn(c, flame); const at = []; while (at.length < 4) { step(c, 0.25); for (const n of c.news.splice(0)) if (n === 'whistle') at.push(c.t); } return (at[3] - at[1]) / 2; };

test('water boils at 100 degrees in the open, and at about 120 with one bar on top', () => { near(boils(1.013), 100, 0.3); near(boils(2.013), 120.4, 0.6); near(presses(boils(1.7)), 1.7, 1e-6); });
test('food cooks as much faster under pressure as the published table says', () => { for (const [bar, share] of [[0.4, 0.5], [0.6, 0.38], [1.0, 0.23]]) near(1 / speed(boils(1.013 + bar)), share, 0.02); });
test('it whistles at one bar and shuts again below that', () => { const c = cooker('dal'); turn(c, 'medium'); while (!c.open) step(c, 0.25); near(c.bar, 1, 0.02); while (c.open) step(c, 0.25); near(c.bar, 0.7, 0.03); assert.equal(c.whistles, 1); });
test('on a medium flame, the usual whistle counts work', () => { for (const [food, from, to] of [['dal', 3, 4], ['rice', 1, 2], ['potatoes', 2, 3], ['rajma', 7, 9]]) for (let w = from; w <= to; w++) { const v = verdict(cook(food, 'medium', w)); assert.equal(v, 'right', `${food}, ${w} whistles: ${v}`); } });
test('the same three whistles leave dal raw on high and too soft on low', () => { assert.equal(verdict(cook('dal', 'high', 3)), 'raw'); assert.equal(verdict(cook('dal', 'medium', 3)), 'right'); assert.equal(verdict(cook('dal', 'low', 3)), 'soft'); });
test('whistles come about twice as fast on high, and about three times slower on low', () => { const m = gap('dal', 'medium'); near(m / gap('dal', 'high'), 2, 0.25); near(gap('dal', 'low') / m, 3, 0.4); });
test('on high, more than half the cooking happens after the flame goes off', () => { const k = share(cook('dal', 'high', 3)); assert.ok(k > 0.5 && k < 0.65, String(k)); });
test('the pressure takes 5 to 15 minutes to fall by itself', () => { for (const food of Object.keys(FOODS)) { const c = cook(food, 'medium', 3), m = (c.t - c.off) / 60; assert.ok(m > 5 && m < 15, `${food} ${m}`); assert.ok(lidFree(c)); } });
test('with the flame off from the start, nothing happens', () => { const c = cooker('rice'); for (let i = 0; i < 4000; i++) step(c, 1); assert.equal(c.T, 30); assert.equal(c.whistles, 0); assert.ok(FLAMES.off === 0); });
