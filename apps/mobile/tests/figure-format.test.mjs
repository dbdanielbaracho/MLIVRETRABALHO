import test from 'node:test';
import assert from 'node:assert/strict';
import {durationLabel,companyDayLabel,shiftRange,todayTitle,nextJobChip,opportunityWhen,moneyFull,moneyShort,ratingLabel,weekEarnings,dayWord} from '../lib/figure-format.ts';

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
