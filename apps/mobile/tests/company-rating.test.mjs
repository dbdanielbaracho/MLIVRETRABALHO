import test from 'node:test';
import assert from 'node:assert/strict';
import {submitCompanyRating,workedLabel,RATING_LABEL} from '../lib/company-rating.ts';
const reply=(ok,body,status=200)=>{const calls=[];const fn=async(path,b)=>{calls.push({path,b});return {ok,status,json:async()=>body};};fn.calls=calls;return fn;};
test('rates the company with score and optional comment',async()=>{
 const r=reply(true,{id:'r1',score:5,comment:'Ótima equipe'});
 assert.equal(await submitCompanyRating(r,'a1',5,'  Ótima equipe '),'saved');assert.deepEqual(r.calls[0],{path:'/assignments/a1/company-rating',b:{score:5,comment:'Ótima equipe'}});
 const n=reply(true,{id:'r2',score:4,comment:null});assert.equal(await submitCompanyRating(n,'a1',4,''),'saved');assert.deepEqual(n.calls[0].b,{score:4});
 assert.equal(await submitCompanyRating(reply(false,null,409),'a1',4,''),'rejected');
 assert.equal(await submitCompanyRating(reply(false,null,503),'a1',4,''),'unknown');
 assert.equal(await submitCompanyRating(reply(true,{id:'r',score:3,comment:null}),'a1',4,''),'unknown');
 assert.equal(await submitCompanyRating(reply(true,{}),'a1',0,''),'rejected');
 assert.equal(RATING_LABEL[5],'Excelente experiência!');
});
test('hours worked use real check-in and check-out when present',()=>{
 assert.equal(workedLabel({checkedInAt:'2025-05-22T21:00:00Z',checkedOutAt:'2025-05-23T04:00:00Z'}),'7h trabalhadas');
 assert.equal(workedLabel({checkedInAt:'2025-05-22T21:00:00Z',checkedOutAt:'2025-05-23T01:30:00Z'}),'4h30 trabalhadas');
 assert.equal(workedLabel({startsAt:'2025-05-22T21:00:00Z',endsAt:'2025-05-22T21:45:00Z'}),'45min trabalhadas');
 assert.equal(workedLabel({}),null);
 assert.equal(workedLabel({checkedInAt:'2025-05-22T21:00:00Z',checkedOutAt:'2025-05-22T21:00:20Z',startsAt:'2025-05-22T21:00:00Z',endsAt:'2025-05-23T04:00:00Z'}),'7h trabalhadas','seconds of real time fall back to the shift');
 assert.equal(workedLabel({checkedInAt:'2025-05-22T21:00:00Z',checkedOutAt:'2025-05-22T21:00:20Z'}),null,'never an empty duration');
});
