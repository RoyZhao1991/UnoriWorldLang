import assert from 'node:assert/strict';
import test from 'node:test';
import {withManualPage} from '../src/chrome.mjs';
import {contactPage} from './scene-routing/contacts.mjs';

// Browser-dispatched contacts on desktop Chrome. This is not a phone test.
test('native contact capture belongs to one linked entry at a time',async()=>{
  for(const [a,b] of [[true,false],[false,true],[true,true]]){
    const {html}=contactPage(a,b);
    await withManualPage(html,async p=>{
      await p.cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:3});
      const send=(type,pts=[])=>p.cdp('Input.dispatchTouchEvent',{
        type,touchPoints:pts.map(([id,x,y])=>({id,x,y}))
      });
      const state=()=>p.ev('(async()=>{await wl.step(1);wl.frame(0);return wl.io.read()})()');
      const left=[6,140,140],right=[19,430,250];
      await send('touchStart',[left]);
      const first=await state();
      assert.equal(first.legacy,a?0:1);
      if(a)assert.equal(first.balance,1);
      await p.key('Digit1',true);await p.key('Digit1',false);
      await state();
      await p.ev('wl.scenes.settled()');
      const entry=await p.ev('wl.scenes.report()');
      assert.equal(entry.current,1,JSON.stringify(entry.lastError));
      await send('touchMove',[[6,270,190]]);
      await send('touchEnd');
      const onArrival=await state();
      assert.equal(onArrival.legacy,0);
      if(b)assert.equal(onArrival.starts+onArrival.ended+onArrival.cancelled+onArrival.moved,0);
      await send('touchStart',[left]);
      if(b)await send('touchStart',[left,right]);
      const next=await state();
      if(b){
        assert.equal(next.balance,2);assert.equal(next.legacy,0);assert.equal(next.owner,2);
        await send('touchCancel');
        const last=await state();
        assert.equal(last.cancelled,2);assert.equal(last.balance,0);
      }else{
        assert.equal(next.legacy,1);
        await send('touchEnd');assert.equal((await state()).legacy,101);
      }
      assert.equal(await p.ev('wl.scenes.report().device.errorCount'),0);
      assert.deepEqual(p.errors(),[]);
    });
  }
});
