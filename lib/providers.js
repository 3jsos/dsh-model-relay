import { randomUUID } from 'node:crypto'
import { Notice } from './store.js'
import { REASONING_EFFORTS } from './compile.mjs'

const safe=async fn=>{try{return await fn()}catch{return undefined}}
const oauth=(ctx,id)=>{
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) return undefined
  try {
    const entry=ctx.get('authorization')?.describe(`llm-pi-ai/${id}`)
    return entry?.methods?.some(m=>m.id==='oauth') ? entry : undefined
  } catch { return undefined }
}
export async function directory(ctx,config) {
  const providerList=ctx.llm.listProviders(); const registered=Array.isArray(providerList)?providerList:[]
  const configurableList=ctx.llm.listConfigurableProviders(); const available=Array.isArray(configurableList)?configurableList:[]
  const models=config && typeof config==='object' && config.models && typeof config.models==='object' && !Array.isArray(config.models)?Object.values(config.models):[]
  const routes=models.flatMap(m=>Array.isArray(m?.candidates)?m.candidates:[m])
  const ids=[...new Set([...routes.map(m=>m?.provider),...registered.map(p=>p?.id),...available.map(p=>p?.provider)].filter(id=>typeof id==='string'&&id))]
  const described=await safe(()=>ctx.get('settings')?.describe({redactSecrets:true}))
  const settings=Array.isArray(described)?described:[]
  const credentials=ctx.get('credentials')
  return Promise.all(ids.map(async id=>{
    const info=registered.find(p=>p?.id===id), item=available.find(p=>p?.provider===id)
    const namespace=settings.find(s=>s?.ns===item?.settingsNs)?.value
    const profile=Array.isArray(item?.settingsPath)?item.settingsPath.reduce((value,key)=>value?.[key],namespace):undefined
    const flow=oauth(ctx,id)
    const record=(flow||item?.settingsNs==='llm-pi-ai') && await safe(()=>credentials.describeRecord(`llm-pi-ai/${id}`))
    const key=profile?.apiKeyEnv ? await safe(()=>credentials.describe(profile.apiKeyEnv)) : undefined
    const account=id==='deepseek-account' ? (await safe(()=>ctx.get('deepseekAccount')?.getState()))?.status : undefined
    return {id,name:info?.name||item?.displayName||id,registered:!!info,editable:!!item,error:!!item?.error,
      protocol:typeof profile?.api==='string'?profile.api:undefined,oauth:!!flow,
      auth:id==='deepseek-account'?account==='credential-stored'?'已存账号凭据':account==='signed-out'?'未登录':'账号状态未知':
        profile?.apiKeyEnv?key?.configured?'已配置 API 密钥':key?.configured===false?'缺少 API 密钥':'密钥状态未知':
        record?.configured?record.kind==='grant'?'已存授权记录':'已存密钥记录':item?.nativeAuth?'使用提供商认证':'请在原生设置中核对',
      override:!!profile?.apiKeyEnv}
  }))
}

export async function capabilities(ctx,model,signal) {
  const registered=ctx.llm.listProviders().some(p=>p.id===model.provider)
  if(!registered) return {models:[],efforts:[],error:'提供商未注册'}
  const catalog=await safe(()=>ctx.llm.listModels(model.provider))
  const models=Array.isArray(catalog)?catalog.map(m=>m.id):[]
  const meta=model.model && await safe(()=>ctx.llm.resolveModelInfo(model.provider,model.model,signal))
  const efforts=Array.isArray(meta?.reasoning?.efforts)?meta.reasoning.efforts.map(e=>e.id).filter(id=>REASONING_EFFORTS.includes(id)):[]
  return {models,efforts,
    error:!meta?'无法解析此模型 ID':!Array.isArray(catalog)?'目录读取失败':!models.includes(model.model)?'未在可用目录中，需核对凭据和模型 ID':''}
}

export async function validate(ctx,config,signal) {
  const problems=[]
  const registered=new Set(ctx.llm.listProviders().map(p=>p.id))
  const cache=new Map()
  const models=config && typeof config==='object' && config.models && typeof config.models==='object' ? config.models : {}
  let index=0
  for(const model of Object.values(models)) {
    index+=1
    const hasCandidates=Array.isArray(model?.candidates)
    const candidates=hasCandidates?model.candidates:[model]
    let candidateIndex=0
    for(const candidate of candidates) {
      candidateIndex+=1
      const label='模型 #'+String(index)+(hasCandidates?' 候选 #'+String(candidateIndex):'')
      signal?.throwIfAborted?.()
      const route=candidate && typeof candidate==='object'
        ? { provider:candidate.provider, model:candidate.model, ...(candidate.reasoningEffort!==undefined?{reasoningEffort:candidate.reasoningEffort}:{}) }
        : candidate
      if(!route || !registered.has(route.provider)) {problems.push(label+' 的提供商未注册');continue}
      if(!cache.has(route.provider)) cache.set(route.provider,await safe(()=>ctx.llm.listModels(route.provider)))
      const list=cache.get(route.provider)
      if(!Array.isArray(list)||!list.some(m=>m.id===route.model)) problems.push(label+' 不在可用模型目录，请核对登录、密钥和模型 ID')
      else {
        const resolved=await safe(()=>ctx.llm.resolveCallConfig(route,signal))
        if(!resolved || resolved.provider!==route.provider || resolved.model!==route.model ||
            (route.reasoningEffort && resolved.reasoningEffort!==route.reasoningEffort)) problems.push(label+' 的模型或推理强度无法按原配置生效')
      }
    }
  }
  return problems
}

export async function probe(ctx,model,signal) {
  const start=Date.now()
  const timer=AbortSignal.timeout(45000)
  const stop=AbortSignal.any([signal,timer])
  const route=model && typeof model==='object'
    ? { provider:model.provider, model:model.model, ...(model.reasoningEffort!==undefined?{reasoningEffort:model.reasoningEffort}:{}) }
    : model
  const errors=await validate(ctx,{models:{'目标模型':route}},stop)
  if(errors.length) throw new Notice(errors.join('。'))
  const causes={QUOTA:'额度不足',ACCOUNT_QUOTA:'账号额度不足',RATE_LIMIT:'请求频率受限',MISSING_CREDENTIAL:'缺少凭据',INVALID_CREDENTIAL:'凭据无效',UNKNOWN_MODEL:'模型不存在',AUTHENTICATION:'认证失败'}
  try {
    for await(const chunk of ctx.llm.stream({...route,maxTokens:32,signal:stop,messages:[{role:'user',content:[{type:'text',text:'Reply OK.'}]}]})) {
      if(chunk.type!=='finish') continue
      if(['stop','max-tokens'].includes(chunk.reason.kind)) return {ms:Date.now()-start}
      const failure=chunk.reason.failure
      const code=Number.isInteger(failure?.status)?`（HTTP ${failure.status}）`:''
      throw new Notice(timer.aborted?'测试超时':(causes[failure?.code]||'请求失败，请检查服务地址、协议与凭据')+code)
    }
  } catch(e) {if(e instanceof Notice)throw e}
  throw new Notice(timer.aborted?'测试超时':'测试中断或没有收到完整响应。')
}

// Only the pi-ai OAuth flows advertised for model providers can be started.
// No token, credential record or model content is returned by the bridge.
export function logins(ctx) {
  let active
  function cancel() {
    const item=active
    active=null
    if(!item) return
    clearTimeout(item.timer)
    item.controller.abort()
    item.reject?.(new Error('cancelled'))
  }
  function begin(provider) {
    const flow=oauth(ctx,provider)
    if(!flow || !ctx.llm.listConfigurableProviders().some(p=>p.provider===provider)) throw new Notice('此提供商未注册账号登录。')
    if(active && active.state==='waiting') throw new Notice('已有登录进行中，请先完成或取消。')
    cancel()
    const item=active={id:randomUUID(),controller:new AbortController(),state:'waiting'}
    item.timer=setTimeout(cancel,10*60*1000)
    const interaction={
      notify({message,url,code}) {
        if(typeof url==='string' && /^https:\/\//i.test(url)) {item.url=url;item.code=code}
        item.message=message
      },
      prompt(q) {
        return new Promise((resolve,reject)=>{
          const prompt=item.prompt={id:randomUUID(),message:q.message,options:q.kind==='select'?q.options.map(({id,label})=>({id,label})):null}
          item.resolve=resolve;item.reject=reject
          const abort=()=>{if(item.prompt===prompt) item.prompt=null;reject(new Error('cancelled'))}
          if(q.signal?.aborted) abort()
          else q.signal?.addEventListener('abort',abort,{once:true})
        })
      }
    }
    const authorization=ctx.get('authorization')
    if(!authorization || typeof authorization.begin!=='function') throw new Notice('账号授权服务不可用。')
    authorization.begin({key:flow.key,method:'oauth',interaction,signal:item.controller.signal})
      .then(result=>{item.state=result.status},()=>{item.state='failed'})
    return {id:item.id}
  }
  function update({id,answer,prompt,stop}) {
    if(!active||active.id!==id) throw new Notice('本次登录已结束或过期。')
    if(stop) {cancel();return {state:'cancelled'}}
    if(typeof answer==='string' && prompt && active.prompt?.id===prompt){
      if(!answer.trim() || answer.length>8192 || (active.prompt.options && !active.prompt.options.some(p=>p.id===answer))) throw new Notice('请填写有效的授权信息。')
      active.prompt=null;active.resolve(answer);active.resolve=null;active.reject=null
    }
    const {state,url,code,message,prompt:question}=active
    if(state!=='waiting') {cancel();return {state}}
    return {state,url,code,message,prompt:question}
  }
  return {begin,update,cancel}
}
