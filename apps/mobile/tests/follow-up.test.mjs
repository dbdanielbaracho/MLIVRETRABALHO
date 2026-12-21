import test from 'node:test';
import assert from 'node:assert/strict';
import {shifts,counters,ordered,shiftTitle,shiftSubtitle,checkInTime,reminderText} from '../lib/figure-format.ts';
const start=new Date(2025,4,23,18).toISOString(),end=new Date(2025,4,24,1).toISOString();
const p=(id,status,extra={})=>({id,professionalId:'p'+id,status,title:'Garçom',startsAt:start,endsAt:end,professionalName:'Pessoa '+id,...extra});
test('Acompanhar groups one shift and counts as in the drawing',()=>{
 const rows=[p('1','checked_in',{checkedInAt:new Date(2025,4,23,17,45).toISOString()}),p('2','confirmed'),p('3','in_progress',{checkedInAt:new Date(2025,4,23,17,42).toISOString()}),{...p('4','confirmed'),title:'Cozinheiro'}];
 const list=shifts(rows);assert.equal(list.length,2);const g=list.find(s=>s.title==='Garçom');
 assert.deepEqual(counters(g),{confirmed:3,checkedIn:2,pending:1});
 assert.deepEqual(ordered(g).map(x=>x.id),['3','1','2']);
 assert.equal(shiftTitle(g),'Trabalho • 23 Mai');assert.equal(shiftSubtitle(g),'Garçom • 18h - 01h');
 assert.equal(checkInTime(new Date(2025,4,23,17,42).toISOString()),'17:42');
});
test('reminder text says when to arrive',()=>{
 const g=shifts([p('1','confirmed')])[0];
 assert.equal(reminderText(g,new Date(2025,4,22,9)),'Lembrete: seu trabalho de Garçom começa amanhã às 18h. Chegue até 17:30 e faça o check-in pelo app.');
});
