import test from 'node:test';
import assert from 'node:assert/strict';
import {plannedShifts,publishPlan,quantityLabel,REPEAT_WEEKS} from '../lib/publication-plan.ts';
const shift={startsAt:new Date(2025,4,23,18).toISOString(),endsAt:new Date(2025,4,24,1).toISOString()};
test('quantity publishes one position per professional; repeat adds the same shift weekly',()=>{
 assert.equal(plannedShifts(shift,1,false).length,1);
 assert.equal(plannedShifts(shift,2,false).length,2);
 const weekly=plannedShifts(shift,2,true);assert.equal(weekly.length,2*REPEAT_WEEKS);
 assert.equal(new Date(weekly[2].startsAt).getDate(),30);assert.equal(new Date(weekly[2].startsAt).getHours(),18);assert.equal(new Date(weekly[7].endsAt).getDate(),14);
 assert.equal(plannedShifts(shift,0,false).length,1);assert.equal(plannedShifts(shift,99,false).length,20);
 assert.equal(quantityLabel(1),'1 profissional');assert.equal(quantityLabel(2),'2 profissionais');
});
test('publishing stops at the first answer that is not a confirmed creation',async()=>{
 const run=answers=>{let i=0;return publishPlan(async()=>({status:answers[i++]}),plannedShifts(shift,answers.length,false));};
 assert.deepEqual(await run(['created','created']),{status:'created',published:2,total:2});
 assert.deepEqual(await run(['rejected','created']),{status:'rejected',published:0,total:2});
 assert.deepEqual(await run(['created','rejected','created']),{status:'partial',published:1,total:3});
 assert.deepEqual(await run(['created','unknown','created']),{status:'unknown',published:1,total:3});
});
