import {test} from 'node:test';
import assert from 'node:assert/strict';
import {preferenceScore,rankJobsByPreferences} from './job-preferences';

const jobs=[
  {id:'a',requiredRole:'garcom',workCity:'Campinas'},
  {id:'b',requiredRole:'cozinheiro',workCity:'São Paulo'},
  {id:'c',requiredRole:'garcom',workCity:'São Paulo'},
  {id:'d',requiredRole:null,workCity:null},
  {id:'e',requiredRole:'bartender',workCity:'Recife'},
];
const ids=(list:{id:string}[])=>list.map(j=>j.id);

test('without preferences the feed order is unchanged',()=>{
  assert.deepEqual(ids(rankJobsByPreferences(jobs,null)),['a','b','c','d','e']);
  assert.deepEqual(ids(rankJobsByPreferences(jobs,undefined)),['a','b','c','d','e']);
  assert.deepEqual(ids(rankJobsByPreferences(jobs,{preferredRoleIds:[],preferredCities:[]})),['a','b','c','d','e']);
});

test('role match outranks city match, both together rank first, nothing is hidden',()=>{
  const ranked=rankJobsByPreferences(jobs,{preferredRoleIds:['garcom'],preferredCities:['São Paulo']});
  assert.deepEqual(ids(ranked),['c','a','b','d','e']);
  assert.equal(ranked.length,jobs.length);
});

test('ties keep the original order (stable)',()=>{
  assert.deepEqual(ids(rankJobsByPreferences(jobs,{preferredRoleIds:[],preferredCities:['São Paulo']})),['b','c','a','d','e']);
});

test('city comparison follows the preferences normalization: case and spacing, not accents',()=>{
  assert.equal(preferenceScore({workCity:'  SÃO   paulo '},{preferredRoleIds:[],preferredCities:['São Paulo']}),1);
  assert.equal(preferenceScore({workCity:'Sao Paulo'},{preferredRoleIds:[],preferredCities:['São Paulo']}),0);
  assert.equal(preferenceScore({workCity:'Sa\u0303o Paulo'},{preferredRoleIds:[],preferredCities:['São Paulo']}),1);
});

test('input array is not mutated',()=>{
  const copy=[...jobs];
  rankJobsByPreferences(jobs,{preferredRoleIds:['bartender'],preferredCities:[]});
  assert.deepEqual(jobs,copy);
});
