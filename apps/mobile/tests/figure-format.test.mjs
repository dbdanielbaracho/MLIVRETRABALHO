import test from 'node:test';
import assert from 'node:assert/strict';
import {workView,dateWithWord,clockRange,arriveBy,seeYou,calendarUrl,durationLabel,companyDayLabel,shiftRange,todayTitle,nextJobChip,opportunityWhen,moneyFull,moneyShort,ratingLabel,weekEarnings,dayWord} from '../lib/figure-format.ts';

const now=new Date(2025,4,22,9,41); // Quinta, 22 de Mai (as in Figura 1)

test('date title as in the master document',()=>{
 assert.equal(todayTitle(now),'Quinta, 22 de Mai');
 assert.equal(todayTitle(new Date(2026,11,20)),'Domingo, 20 de Dez');
});
test('next job chip and opportunity line',()=>{
 assert.equal(nextJobChip(new Date(2025,4,23,18).toISOString(),now),'Amanhã • 18h');
 assert.equal(nextJobChip(new Date(2025,4,22,18,30).toISOString(),now),'Hoje • 18h30');
 assert.equal(opportunityWhen(new Date(2025,4,24,12).toISOString(),new Date(2025,4,24,17).toISOString(),now),'Sáb, 24 Mai • 12h - 17h');
 assert.equal(nextJobChip(null,now),null);assert.equal(opportunityWhen('x',null,now),null);
 assert.equal(dayWord(new Date(2025,4,25,8).toISOString(),now),'Dom, 25 Mai');
});
test('money and rating',()=>{
 assert.equal(moneyShort(28000),'R$ 280');assert.equal(moneyShort(28050),'R$ 280,50');assert.equal(moneyShort(485000),'R$ 4.850');
 assert.equal(moneyFull(124000),'R$ 1.240,00');assert.equal(moneyFull(0),'R$ 0,00');assert.equal(moneyFull(123456789),'R$ 1.234.567,89');
 assert.equal(ratingLabel(4.92),'4,92');assert.equal(ratingLabel(null),'—');
});
test('week earnings separate what is still to be received',()=>{
 const at=(d,h)=>new Date(2025,4,d,h).toISOString();
 const r=weekEarnings([{amountCents:28000,status:'payable',createdAt:at(21,10)},{amountCents:10000,status:'paid',createdAt:at(19,10)},{amountCents:5000,status:'payable',createdAt:at(17,10)},{amountCents:900,status:'cancelled',createdAt:at(21,11)}],now);
 assert.deepEqual(r,{totalCents:38000,receivableCents:28000});
});
test('company card date and shift as in the drawing',()=>{
 assert.equal(companyDayLabel(new Date(2025,4,23,18).toISOString(),now),'Amanhã, 23 Mai');
 assert.equal(companyDayLabel(new Date(2025,4,22,18).toISOString(),now),'Hoje, 22 Mai');
 assert.equal(companyDayLabel(new Date(2025,4,24,12).toISOString(),now),'Sáb, 24 Mai');
 assert.equal(shiftRange(new Date(2025,4,23,18).toISOString(),new Date(2025,4,24,1).toISOString()),'18h - 01h');
 assert.equal(shiftRange(new Date(2025,4,23,21).toISOString(),null),'21h');assert.equal(shiftRange(null,null),'');
});
test('shift length chip',()=>{
 assert.equal(durationLabel(new Date(2025,4,23,18).toISOString(),new Date(2025,4,24,1).toISOString()),'7h');
 assert.equal(durationLabel(new Date(2025,4,23,18).toISOString(),new Date(2025,4,23,22,30).toISOString()),'4h30');
 assert.equal(durationLabel(null,null),null);assert.equal(durationLabel(new Date(2025,4,23,18).toISOString(),new Date(2025,4,23,17).toISOString()),null);
});
test('Confirmado screen texts as in the drawing',()=>{
 const start=new Date(2025,4,23,18).toISOString(),end=new Date(2025,4,24,1).toISOString();
 assert.equal(dateWithWord(start,now),'23 de Mai (Amanhã)');assert.equal(dateWithWord(new Date(2025,4,24,12).toISOString(),now),'24 de Mai');
 assert.equal(clockRange(start,end),'18:00 - 01:00 (7h)');assert.equal(clockRange(start,null),'18:00');
 assert.equal(arriveBy(start),'17:30');
 assert.equal(seeYou(start,now),'Nos vemos amanhã.');assert.equal(seeYou(new Date(2025,4,22,20).toISOString(),now),'Nos vemos hoje.');assert.equal(seeYou(new Date(2025,4,24,12).toISOString(),now),'Nos vemos Sáb, 24 Mai.');
 const url=new URL(calendarUrl({title:'Garçom — Hotel Blue Tree',startsAt:start,endsAt:end,place:'Hotel Blue Tree, São Paulo'}));
 assert.equal(url.host,'calendar.google.com');assert.equal(url.searchParams.get('action'),'TEMPLATE');assert.equal(url.searchParams.get('text'),'Garçom — Hotel Blue Tree');
 assert.match(url.searchParams.get('dates'),/^\d{8}T\d{6}Z\/\d{8}T\d{6}Z$/);assert.equal(url.searchParams.get('location'),'Hotel Blue Tree, São Paulo');
});
test('one work context shows its current state (38.2)',()=>{
 assert.equal(workView('confirmed'),'confirmado');for(const x of ['checked_in','in_progress','checked_out'])assert.equal(workView(x),'dia');
 assert.equal(workView('completed'),'concluido');assert.equal(workView('cancelled'),'outro');
});
