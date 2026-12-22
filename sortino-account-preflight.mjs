import { createPionexClient } from "./pionex-api.mjs";
const ENDPOINTS = { positions:"/uapi/v1/account/positions", positionMode:"/uapi/v1/account/positionMode", accountDetail:"/uapi/v1/account/detail", balances:"/uapi/v1/account/balances" };
const CONTRACT = /^[A-Z0-9]+_USDT_PERP$/;
function rows(payload,key,label){const value=payload?.data?.[key];if(!Array.isArray(value))throw new Error(`Invalid Pionex ${label} response`);return value;}
function positive(value){const n=Number(value);return Number.isFinite(n)&&n>0;}
function hasAvailableUsdt(detail,balancePayload){
 const a=detail?.data?.balances,b=balancePayload?.data?.balances;
 if(!Array.isArray(a)||!Array.isArray(b))throw new Error("Invalid Pionex USDT balance response");
 const x=a.find(r=>r?.coin==="USDT"),y=b.find(r=>r?.coin==="USDT");
 return positive(x?.available)||positive(x?.free)||positive(y?.free);
}
async function getActiveTriggers({request,symbol,state}){
 let pageCursor=null;const collected=[];const seen=new Set();
 for(let page=0;page<20;page++){
  const query={symbol,state,triggerFunction:"NORMAL,POSITION",limit:1000};
  if(pageCursor)query.pageCursor=pageCursor;
  const response=await request({method:"GET",path:"/uapi/v1/trade/allTriggers",query,signed:true});
  const pageRows=rows(response,"triggers","trigger orders");
  collected.push(...pageRows);
  const next=response?.data?.nextPageCursor;
  if(pageRows.length===0||!next)return collected;
  if(typeof next!=="string"||seen.has(next))throw new Error("Invalid or repeated trigger pagination cursor");
  seen.add(next);pageCursor=next;
 }
 throw new Error("Trigger-order pagination exceeded the safety limit");
}
export async function runSortinoAccountPreflight({request,symbols=[]}){
 if(typeof request!=="function")throw new Error("GET-only Pionex request function required");
 // Bots are intentionally out of scope: no bot endpoints or ownership inference.
 const p=await request({method:"GET",path:ENDPOINTS.positions,query:{},signed:true});
 const m=await request({method:"GET",path:ENDPOINTS.positionMode,query:{},signed:true});
 const d=await request({method:"GET",path:ENDPOINTS.accountDetail,query:{},signed:true});
 const b=await request({method:"GET",path:ENDPOINTS.balances,query:{},signed:true});
 const main=await request({method:"GET",path:"/api/v1/account/balances",query:{},signed:true});
 const positions=rows(p,"positions","positions");
 for(const r of positions)if(!r||typeof r.symbol!=="string"||!CONTRACT.test(r.symbol)||!Number.isFinite(Number(r.netSize))||Number(r.netSize)===0||!["BOTH","LONG","SHORT"].includes(r.positionSide))throw new Error("Malformed active position; no position may be closed");
 const mode=m?.data?.positionMode;if(!["BUYSELL","OPENCLOSE"].includes(mode))throw new Error("Unknown futures position mode; no position may be closed");
 if(!Array.isArray(symbols))throw new Error("Symbol checks must be an array");
 const symbolSettings=[];
 for(const symbol of [...new Set(symbols)]){
  if(typeof symbol!=="string"||!CONTRACT.test(symbol))throw new Error("Invalid symbol for account-setting preflight");
  const [lev,margin,waiting,submitted]=await Promise.all([
   request({method:"GET",path:"/uapi/v1/account/leverage",query:{symbol},signed:true}),
   request({method:"GET",path:"/uapi/v1/trade/isolatedMode",query:{symbol},signed:true}),
   getActiveTriggers({request,symbol,state:"WAITING"}),
   getActiveTriggers({request,symbol,state:"SUBMITTED"}),
  ]);
  const leverageRows=Array.isArray(lev?.data?.leverages)?lev.data.leverages:null;
  const leverageRow=lev?.data?.leverage!==undefined?lev.data:leverageRows?.find(row=>row?.symbol===symbol);
  const leverageValue=leverageRow?.leverage;
  const marginValue=margin?.data?.isolatedMode;
  const marginRecognized=["CROSS","ISOLATED"].includes(marginValue);
  if(!["string","number"].includes(typeof leverageValue)||!Number.isFinite(Number(leverageValue))||typeof marginValue!=="string"){
   const levKeys=Object.keys(lev?.data||{}).sort().join(",");
   const marginKeys=Object.keys(margin?.data||{}).sort().join(",");
   throw new Error(`Unrecognized account-setting response shape (leverage fields: ${levKeys||"none"}; leverage type: ${typeof leverageValue}; margin fields: ${marginKeys||"none"}; margin value type: ${typeof marginValue})`);
  }
  const safeEnum=(value)=>typeof value==="string"&&/^[A-Z0-9_]{1,48}$/.test(value)?value:null;
  const activeTriggers=[...waiting,...submitted];
  const triggerSummary=activeTriggers.map(t=>({type:safeEnum(t?.type),triggerType:safeEnum(t?.triggerType),triggerFunction:safeEnum(t?.triggerFunction),state:safeEnum(t?.state),side:safeEnum(t?.side),positionSide:safeEnum(t?.positionSide)}));
  symbolSettings.push({symbol,leverageFiveX:Number(leverageValue)===5,crossMargin:marginValue==="CROSS",marginModeRecognized:marginRecognized,activeTriggerCount:activeTriggers.length,triggerSummary});
 }
 const mainBalances=rows(main,"balances","main account balances");
 const mainUsdt=mainBalances.find(r=>r?.coin==="USDT");
 return {ok:true,reportType:"Pionex Sortino account preflight — READ ONLY",executionMode:"READ_ONLY_PREFLIGHT",exchangeMutations:0,botInteractions:0,positionMode:mode,symbolSettings,activePositionCount:positions.length,positionOwnershipInspected:false,manualPositionClosureRequired:positions.length>0,positionClosurePermitted:positions.length===0,availableUsdtPositive:hasAvailableUsdt(d,b),mainAccountAvailableUsdtPositive:positive(mainUsdt?.free),positionPolicy:positions.length===0?"No open futures positions exist; no closure is needed. Trading bots are outside scope and remain untouched.":"Open positions exist; ownership is not inferred. Do not close any position until its non-bot ownership is independently established. Trading bots remain untouched.",privateAccountDataEmitted:false};
}
async function main(){const {PIONEX_API_KEY:apiKey,PIONEX_API_SECRET:apiSecret}=process.env;if(!apiKey||!apiSecret)throw new Error("Required Pionex repository secrets are unavailable");const client=createPionexClient({apiKey,apiSecret,minRequestGapMs:350});const symbols=[process.env.SORTINO_LONG_SYMBOL,process.env.SORTINO_SHORT_SYMBOL].filter(Boolean);process.stdout.write(JSON.stringify(await runSortinoAccountPreflight({request:client.request,symbols}),null,2)+"\n");}
if(process.argv[1]?.endsWith("sortino-account-preflight.mjs"))main().catch(error=>{process.stderr.write(JSON.stringify({ok:false,reportType:"Pionex Sortino account preflight — READ ONLY",code:error?.code||"ACCOUNT_PREFLIGHT_FAILED",status:Number.isInteger(error?.status)?error.status:null,message:error?.message||"Account preflight failed",privateAccountDataEmitted:false})+"\n");process.exitCode=1;});
