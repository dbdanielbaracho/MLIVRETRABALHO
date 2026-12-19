import test from 'node:test';
import assert from 'node:assert/strict';
import {dayLabel,homeSummary,timeRange} from '../lib/company-home.ts';

const now=Date.parse('2026-05-22T12:00:00');
const row=(id,startsAt,confirmed=0,active=0,jobStatus='open')=>({id,title:'Garçom '+id,jobStatus,startsAt,confirmedCount:confirmed,activeCount:active});

test('next work groups the first upcoming day and counts confirmed professionals only from real rows',()=>{
  const s=homeSummary([row('a','2026-05-23T18:00:00',1),row('b','2026-05-23T20:00:00',0,1),row('c','2026-05-24T18:00:00',3),row('old','2026-05-20T18:00:00',5),row('x','2026-05-23T10:00:00',9,0,'cancelled')],now);
  assert.equal(s.next?.startsAt,'2026-05-23T18:00:00');assert.equal(s.next?.confirmed,2);assert.equal(s.next?.jobs,2);
  assert.deepEqual(s.missing,[]);
});

test('each open upcoming job without a professional is one missing professional',()=>{
  const s=homeSummary([row('b','2026-05-24T18:00:00'),row('a','2026-05-23T18:00:00'),row('c','2026-05-23T19:00:00',1),row('past','2026-05-01T18:00:00')],now);
  assert.deepEqual(s.missing.map(r=>r.id),['a','b']);
  assert.equal(homeSummary([],now).next,null);
});

test('dates and hours are shown like the app',()=>{
  assert.match(dayLabel('2026-05-23T18:00:00',now),/^Amanhã, 23 de mai/);
  assert.match(dayLabel('2026-05-22T18:00:00',now),/^Hoje, 22/);
  assert.equal(timeRange('2026-05-23T18:00:00','2026-05-24T01:00:00'),'18h - 1h');
  assert.equal(timeRange('2026-05-23T18:30:00',null),'18h30');
  assert.equal(timeRange(null,null),'');
});

import {readCompanyName,readPlannerRows} from '../lib/company-home.ts';
test('planner rows and company name are validated before use',()=>{
  const ok={id:'11111111-2222-4333-8444-555555555555',title:'Garçom',jobStatus:'open',startsAt:'2026-05-23T18:00:00Z',confirmedCount:0,activeCount:0};
  assert.deepEqual(readPlannerRows([ok]),[ok]);
  assert.equal(readPlannerRows([{...ok,id:'x'}]),null);assert.equal(readPlannerRows({}),null);assert.equal(readPlannerRows([{...ok,confirmedCount:'1'}]),null);
  assert.equal(readCompanyName([{tenantId:'t1',displayName:' Hotel Blue Tree '}],'t1'),'Hotel Blue Tree');
  assert.equal(readCompanyName([{tenantId:'t2',displayName:'Outra'}],'t1'),null);
});
