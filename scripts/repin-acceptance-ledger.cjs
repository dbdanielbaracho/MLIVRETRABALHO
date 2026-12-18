#!/usr/bin/env node
'use strict';
// After you change a pinned file, moves its pins from the base-branch blob to the
// committed HEAD blob. Only files changed since the base (default origin/main) and
// only pins equal to the base blob are updated, so historical evidence that pins an
// older blob, and deltas ({path, old, new}), are never touched.
// Usage: commit your change, run `node scripts/repin-acceptance-ledger.cjs [--base REF]`,
// then commit the ledger. `--check` only reports and exits 1 when pins would move.
const {readFileSync,writeFileSync}=require('node:fs');
const {execFileSync}=require('node:child_process');

const LEDGER='docs/requirements/acceptance-ledger.json';
const check=process.argv.includes('--check');
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const baseIndex=process.argv.indexOf('--base');
const base=baseIndex>0?process.argv[baseIndex+1]:'origin/main';
const mergeBase=git('merge-base',base,'HEAD');
const changedPaths=new Set(git('diff','--name-only',mergeBase,'HEAD').split('\n').filter(Boolean));
const baseBlob=path=>{try{return git('rev-parse',`${mergeBase}:${path}`);}catch{return null;}};

const headBlob=new Map();
for(const line of git('ls-tree','-r','HEAD').split('\n')){
  const match=/^(\d+) blob ([0-9a-f]{40})\t(.+)$/.exec(line);
  if(match)headBlob.set(match[3],{sha:match[2],mode:match[1]});
}

const ledger=JSON.parse(readFileSync(LEDGER,'utf8'));
const changed=new Map();
(function walk(node){
  if(Array.isArray(node)){node.forEach(walk);return;}
  if(!node||typeof node!=='object')return;
  if(typeof node.path==='string'&&typeof node.sha==='string'&&!('old' in node)&&!('new' in node)){
    const current=headBlob.get(node.path);
    if(current&&current.sha!==node.sha&&changedPaths.has(node.path)&&node.sha===baseBlob(node.path)){
      changed.set(node.path,{from:node.sha,to:current.sha});
      if(!check)node.sha=current.sha;
    }
  }
  Object.values(node).forEach(walk);
})(ledger);

for(const [path,{from,to}] of changed)console.log(`${check?'DRIFT':'REPINNED'} ${path} ${from.slice(0,12)} -> ${to.slice(0,12)}`);
if(check){process.exit(changed.size?1:0);}
if(changed.size)writeFileSync(LEDGER,JSON.stringify(ledger,null,2)+'\n');
console.log(`ACCEPTANCE_LEDGER_REPIN ${changed.size} path(s)`);
