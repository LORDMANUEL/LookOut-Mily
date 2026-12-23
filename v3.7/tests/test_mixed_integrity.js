"use strict";
const fs=require("node:fs"), vm=require("node:vm"), assert=require("node:assert/strict"), path=require("node:path");
const code=fs.readFileSync(path.resolve(__dirname,"../extension/background.js"),"utf8");
const start=code.indexOf("async function performCompleteConversion(");
const end=code.indexOf("\nasync function downloadFile",start);
let rebuilt=0;
const ctx={
 messenger:{messages:{getAttachmentFile:async(id,part)=>({arrayBuffer:async()=>new Uint8Array([part==="1.1"?1:0]).buffer}),getRaw:async()=>{rebuilt++;return "test";}}},
 milyGetFullCompat:async()=>({}),getHeadersFromFullMessage:()=>({}),isTnefAttachment:()=>true,
 decodeTNEF:b=>b[0]?[{name:"valid.txt",size:1,dataBase64:"QQ=="}]:[],
 getExtractedAttachments:()=>[],buildRootMimePart:()=>({}),TextEncoder,console,t:k=>k
};
const fn=vm.runInNewContext(code.slice(start,end)+"\nperformCompleteConversion",ctx);
(async()=>{await assert.rejects(fn({id:1,folder:{id:"qa"}},[{name:"valid.dat",partName:"1.1"},{name:"invalid.dat",partName:"1.2"}]),/incompleta|invalid|integridad/i);
assert.equal(rebuilt,0);console.log("PASS mixed valid and invalid TNEF: no incomplete MIME copy")})().catch(e=>{console.error(e);process.exitCode=1});
