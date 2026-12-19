import test from 'node:test';
import assert from 'node:assert/strict';
import {opportunitiesNotScheduled} from '../lib/professional-home.ts';

test('confirmed work is not offered again as an opportunity',()=>{
 const jobs=[{id:'a',title:'Bartender',startsAt:'2026-12-20T18:00:00Z',location:'Venue'},{id:'b',title:'Garçom',startsAt:'2026-12-20T21:00:00Z',location:'Venue'}];
 assert.deepEqual(opportunitiesNotScheduled(jobs,[{id:'x',title:'Bartender',status:'confirmed',startsAt:'2026-12-20T18:00:00Z',location:'Venue'}]).map(j=>j.id),['b']);
 assert.deepEqual(opportunitiesNotScheduled(jobs,[{id:'x',title:'Bartender',status:'cancelled',startsAt:'2026-12-20T18:00:00Z',location:'Venue'}]).map(j=>j.id),['a','b'],'cancelled work can be offered again');
 assert.deepEqual(opportunitiesNotScheduled(jobs,[{id:'x',title:'Bartender',status:'confirmed',startsAt:'2026-12-21T18:00:00Z',location:'Venue'}]).map(j=>j.id),['a','b'],'another date is another job');
});
