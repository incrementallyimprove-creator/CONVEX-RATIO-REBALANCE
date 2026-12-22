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
export async function runSortinoAccountPreflight({request}){
 if(typeof request!=="function")throw new Error("GET-only Pionex request function required");
 // Bots are intentionally out of scope: no bot endpoints or ownership inference.
 const p=await request({method:"GET",path:ENDPOINTS.positions,query:{},signed:true});
 const m=await request({method:"GET",path:ENDPOINTS.positionMode,query:{},signed:true});
 const d=await request({method:"GET",path:ENDPOINTS.accountDetail,query:{},signed:true});
 const b=await request({method:"GET",path:ENDPOINTS.balances,query:{},signed:true});
 const positions=rows(p,"positions","positions");
 for(const r of positions)if(!r||typeof r.symbol!=="string"||!CONTRACT.test(r.symbol)||!Number.isFinite(Number(r.netSize))||Number(r.netSize)===0||!["BOTH","LONG","SHORT"].includes(r.positionSide))throw new Error("Malformed active position; no position may be closed");
 const mode=m?.data?.positionMode;if(!["BUYSELL","OPENCLOSE"].includes(mode))throw new Error("Unknown futures position mode; no position may be closed");
 return {ok:true,reportType:"Pionex Sortino account preflight — READ ONLY",executionMode:"READ_ONLY_PREFLIGHT",exchangeMutations:0,botInteractions:0,positionMode:mode,activePositionCount:positions.length,positionOwnershipInspected:false,manualPositionClosureRequired:positions.length>0,positionClosurePermitted:positions.length===0,availableUsdtPositive:hasAvailableUsdt(d,b),positionPolicy:positions.length===0?"No open futures positions exist; no closure is needed. Trading bots are outside scope and remain untouched.":"Open positions exist; ownership is not inferred. Do not close any position until its non-bot ownership is independently established. Trading bots remain untouched.",privateAccountDataEmitted:false};
}
async function main(){const {PIONEX_API_KEY:apiKey,PIONEX_API_SECRET:apiSecret}=process.env;if(!apiKey||!apiSecret)throw new Error("Required Pionex repository secrets are unavailable");const client=createPionexClient({apiKey,apiSecret,minRequestGapMs:350});process.stdout.write(JSON.stringify(await runSortinoAccountPreflight({request:client.request}),null,2)+"\n");}
if(process.argv[1]?.endsWith("sortino-account-preflight.mjs"))main().catch(error=>{process.stderr.write(JSON.stringify({ok:false,reportType:"Pionex Sortino account preflight — READ ONLY",code:error?.code||"ACCOUNT_PREFLIGHT_FAILED",status:Number.isInteger(error?.status)?error.status:null,message:error?.message||"Account preflight failed",privateAccountDataEmitted:false})+"\n");process.exitCode=1;});
