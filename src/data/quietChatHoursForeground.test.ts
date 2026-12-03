import assert from 'node:assert/strict';
import {test} from 'node:test';
import {quietChatHoursSuppresses,registerQuietChatFilter,suppressQuietChat} from './quietChatHoursForeground';
test('quiet foreground filter covers chat and tags, never ride alerts, and releases on session change',()=>{
 const settings={enabled:true,start:'22:00',end:'07:00'};const at=Date.parse('2026-12-03T12:00:00Z');
 for(const kind of ['chat','tag'])assert.equal(quietChatHoursSuppresses({kind},settings,at),true);
 for(const kind of ['live','emergency','ride_changed','ride_alert'])assert.equal(quietChatHoursSuppresses({kind},settings,at),false);
 assert.equal(quietChatHoursSuppresses({kind:'chat'},settings,Date.parse('2026-12-03T20:00:00Z')),false);
 const stop=registerQuietChatFilter(data=>quietChatHoursSuppresses(data,settings,at));assert.equal(suppressQuietChat({kind:'tag'}),true);stop();assert.equal(suppressQuietChat({kind:'tag'}),false);
});
