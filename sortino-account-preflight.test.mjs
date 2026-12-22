import assert from "node:assert/strict";
import { runSortinoAccountPreflight } from "./sortino-account-preflight.mjs";
const fixtures={"/uapi/v1/account/positions":{result:true,data:{positions:[]}},"/uapi/v1/account/positionMode":{result:true,data:{positionMode:"BUYSELL"}},"/uapi/v1/account/detail":{result:true,data:{balances:[{coin:"USDT",available:"0",free:"0"}]}},"/uapi/v1/account/balances":{result:true,data:{balances:[{coin:"USDT",free:"0"}]}},"/api/v1/account/balances":{result:true,data:{balances:[{coin:"USDT",free:"15.00"}]}}};
const calls=[];
const request=async({method,path,signed})=>{calls.push({method,path,signed});assert.equal(method,"GET");assert.equal(signed,true);if(!fixtures[path])throw new Error("Unexpected endpoint; bot endpoints must not be called");return fixtures[path];};
const empty=await runSortinoAccountPreflight({request});
assert.equal(empty.ok,true);assert.equal(empty.exchangeMutations,0);assert.equal(empty.botInteractions,0);assert.equal(empty.positionMode,"BUYSELL");assert.equal(empty.activePositionCount,0);assert.equal(empty.positionOwnershipInspected,false);assert.equal(empty.manualPositionClosureRequired,false);assert.equal(empty.positionClosurePermitted,true);assert.equal(empty.availableUsdtPositive,false);assert.equal(empty.mainAccountAvailableUsdtPositive,true);assert.deepEqual(calls.map(x=>x.path),Object.keys(fixtures));
const settingsCalls=[];
const settings=await runSortinoAccountPreflight({request:async({path,query})=>{
 settingsCalls.push({path,query});
 if(path==="/uapi/v1/account/positions")return fixtures[path];
 if(path==="/uapi/v1/account/positionMode")return fixtures[path];
 if(path==="/uapi/v1/account/detail"||path==="/uapi/v1/account/balances"||path==="/api/v1/account/balances")return fixtures[path];
 if(path==="/uapi/v1/account/leverage")return{result:true,data:{leverages:[{symbol:query?.symbol,leverage:"5"}]}};
 if(path==="/uapi/v1/trade/isolatedMode")return{result:true,data:{isolatedMode:"CROSS"}};
 if(path==="/uapi/v1/trade/allTriggers"){
  if(query.state==="WAITING"&&!query.pageCursor)return{result:true,data:{triggers:[{symbol:query.symbol,type:"CLOSE",triggerType:"TRAILING_UP_BACK",triggerFunction:"POSITION",state:"WAITING",side:"SELL",positionSide:"LONG"}],nextPageCursor:"cursor/2+"}};
  if(query.state==="WAITING"&&query.pageCursor==="cursor/2+")return{result:true,data:{triggers:[],nextPageCursor:""}};
  return{result:true,data:{triggers:[],nextPageCursor:""}};
 }
 throw new Error("Unexpected endpoint");
},symbols:["HPEX_USDT_PERP"]});
assert.deepEqual(settings.symbolSettings,[{symbol:"HPEX_USDT_PERP",leverageFiveX:true,crossMargin:true,marginModeRecognized:true,activeTriggerCount:1,triggerSummary:[{type:"CLOSE",triggerType:"TRAILING_UP_BACK",triggerFunction:"POSITION",state:"WAITING",side:"SELL",positionSide:"LONG"}]}]);
assert.equal(settingsCalls.length,10);
assert.equal(settingsCalls.some(x=>x.query?.pageCursor==="cursor/2+"),true);
const open=await runSortinoAccountPreflight({request:async({path})=>{if(path==="/uapi/v1/account/positions")return{result:true,data:{positions:[{positionId:"PRIVATE",symbol:"AAA_USDT_PERP",positionSide:"LONG",netSize:"0.01",unrealizedPnL:"123.45"}]}};if(path==="/uapi/v1/account/positionMode")return{result:true,data:{positionMode:"OPENCLOSE"}};if(path==="/uapi/v1/account/detail"||path==="/uapi/v1/account/balances"||path==="/api/v1/account/balances")return{result:true,data:{balances:[]}};throw new Error("Bot endpoints must not be called");}});
assert.equal(open.activePositionCount,1);assert.equal(open.botInteractions,0);assert.equal(open.positionOwnershipInspected,false);assert.equal(open.manualPositionClosureRequired,true);assert.equal(open.positionClosurePermitted,false);assert.equal(open.availableUsdtPositive,false);assert.equal(open.mainAccountAvailableUsdtPositive,false);
for(const secret of ["PRIVATE","123.45","AAA_USDT_PERP"])assert.equal(JSON.stringify(open).includes(secret),false);
await assert.rejects(()=>runSortinoAccountPreflight({request:async({path})=>path==="/uapi/v1/account/positions"?{result:true,data:{positions:[]}}:path==="/uapi/v1/account/positionMode"?{result:true,data:{positionMode:"UNKNOWN"}}:{result:true,data:{balances:[]}}}),/Unknown futures position mode/);
console.log("Sortino account preflight tests passed");
