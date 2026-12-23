"use strict";
const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict"),path=require("node:path");
const code=fs.readFileSync(path.resolve(__dirname,"../extension/background.js"),"utf8");
const start=code.indexOf("async function performCompleteConversion(");
const end=code.indexOf("\nasync function downloadFile",start);
let captured=null;
const intact={name:"safe.txt",size:1,dataBase64:"QQ=="};
const ctx={
 messenger:{messages:{getAttachmentFile:async(id,part)=>({arrayBuffer:async()=>new Uint8Array([part==="1.1"?1:0]).buffer}),getRaw:async()=>{throw Error("no complete path in partial mode")}}},
 milyGetFullCompat:async()=>({}),getHeadersFromFullMessage:()=>({subject:["Original"]}),isTnefAttachment:()=>true,
 decodeTNEF:b=>b[0]?[intact]:[], recoverCompleteTNEFPrefix:b=>b[0]?[]:[intact],
 getExtractedAttachments:entries=>entries.flatMap(e=>e.extracted),buildRootMimePart:()=>{throw Error("partial copy must not strip TNEF")},
 getInlineBodies:async()=>[{contentType:"text/plain",text:"original body"}],
 buildPreservedAttachments:async(id,a,opts)=>{assert.ok(opts.includeTnef && opts.strict);return [{name:"winmail.dat",dataBase64:"AA=="}]},
 buildConvertedMessage:async(h,headers,bodies,attachments)=>{captured={headers,bodies,attachments};return "synthetic MIME"},
 setHeader:(headers,key,value)=>{headers[key]=[value]},getHeaderValue:(headers,key)=>headers[key]?.[0]||"",
 TextEncoder,console,t:k=>k
};
const fn=vm.runInNewContext(code.slice(start,end)+"\nperformCompleteConversion",ctx);
(async()=>{
 const result=await fn({id:1,folder:{id:"qa"},subject:"Original"},[{name:"winmail.dat",partName:"1.2"}],true);
 assert.ok(result.partial,"partial indicator required");
 assert.equal(captured.headers["x-lookout-partial"][0],"yes");
 assert.match(captured.headers.subject[0],/TNEF parcial/i);
 assert.equal(captured.bodies[0].text,"original body","Diagnostic must never alter the message body");
 assert.deepEqual(Array.from(captured.attachments,x=>x.name),["winmail.dat","safe.txt"]);
 console.log("PASS automatic partial copy retains intact and original attachments");
 ctx.recoverCompleteTNEFPrefix=()=>[];
 const failed=await fn({id:1,folder:{id:"qa"},subject:"Original"},[{name:"winmail.dat",partName:"1.2"}],true);
 assert.ok(failed.partial);assert.match(captured.headers.subject[0],/TNEF no convertido/i);
 assert.equal(captured.attachments.length,1);
 console.log("PASS no recoverable files: explicit warning copy retains winmail.dat");
})().catch(e=>{console.error(e);process.exitCode=1});

