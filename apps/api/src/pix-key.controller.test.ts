import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pixKeyInput} from './pix-key.controller';

test('valid Pix key input is normalized',()=>{
  assert.deepEqual(pixKeyInput({keyType:'phone',pixKey:'(11) 98765-4321',holderName:'  Maria   José ',expectedRevision:0}),
    {keyType:'phone',pixKey:'+5511987654321',holderName:'Maria José',expectedRevision:0});
  assert.deepEqual(pixKeyInput({keyType:'cpf',pixKey:'529.982.247-25',holderName:'Maria',expectedRevision:3}),
    {keyType:'cpf',pixKey:'52998224725',holderName:'Maria',expectedRevision:3});
});

test('invalid Pix key input is rejected without partial acceptance',()=>{
  const ok={keyType:'email',pixKey:'maria@exemplo.com',holderName:'Maria',expectedRevision:0};
  for(const body of [null,[],'x',{},{...ok,keyType:'iban'},{...ok,pixKey:'not-an-email'},{...ok,holderName:''},{...ok,holderName:'x'.repeat(101)},
    {...ok,holderName:'Ma\nria'},{...ok,expectedRevision:-1},{...ok,expectedRevision:0.5},{...ok,identityId:'other'},{...ok,keyType:'cpf',pixKey:'111.111.111-11'}])
    assert.equal(pixKeyInput(body),null,JSON.stringify(body));
});
