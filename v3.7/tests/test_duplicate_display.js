"use strict";
const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict"),path=require("node:path");
const code=fs.readFileSync(path.resolve(__dirname,"../extension/background.js"),"utf8");
const start=code.indexOf("messenger.messageDisplay.onMessageDisplayed.addListener");
const end=code.indexOf("\nbrowser.runtime.onMessage.addListener",start);
let handler,imports=0,stored=false;
const wait=()=>new Promise(r=>setTimeout(r,15));
const c={
 messenger:{messageDisplay:{onMessageDisplayed:{addListener:fn=>handler=fn}},messages:{listAttachments:async()=>[{name:"winmail.dat"}]}},
 tabState:new Map(),processingTabIds:new Set(),processingMessageIds:new Set(),processingFingerprints:new Set(),
 consumeSuppressedDisplay:()=>null,getSettings:async()=>({autoConvert:true,replaceOriginal:true}),
 logInfo:async()=>{},logError:async()=>{},describeTab:x=>x,describeMessage:x=>x,
 getHeaderValue:()=>'',readMessageHeaders:async()=>({}),
 getMessageFingerprint:m=>"mid:"+m.headerMessageId,
 wasMessageConverted:async()=>{await wait();return stored},
 isTnefAttachment:()=>true, replaceMessageWithConvertedCopy:async()=>{imports++;await wait();stored=true;},
 console
};
vm.runInNewContext(code.slice(start,end),c);
(async()=>{
 const msg={headerMessageId:"same@example.invalid",folder:{path:"/QA"}};
 await Promise.all([handler({id:1},{...msg,id:101}),handler({id:2},{...msg,id:202})]);
 assert.equal(imports,1,"Simultaneous displays of same source must create at most one copy");
 await handler({id:3},{...msg,id:303});
 assert.equal(imports,1,"Registry must prevent re-import on reopen");
 console.log("PASS concurrent display and reopen: one copy");
})().catch(e=>{console.error(e);process.exitCode=1});
