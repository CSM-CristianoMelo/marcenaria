(function(){
"use strict";
/* ============ Configuração ============ */
const CFG = window.MARC_CONFIG || {};
const API = (CFG.supabaseUrl || "").replace(/\/+$/, "");
const KEY = CFG.supabaseKey || "";
const HAS_SYNC = !!(API && KEY);
const STATUS = ["Orçamento","Aprovado","Produção","Montagem","Entregue","Perdido"];
const ANDAMENTO = ["Aprovado","Produção","Montagem"];
const DEFAULT_LISTS = {
  saida:["MDF/Chapas","Ferragens","Fita de borda","Cola/Parafusos","Vidro/Espelho","Mão de obra","Frete","Ferramentas","Aluguel","Luz/Água/Internet","Impostos","Combustível","Outros"],
  entrada:["Sinal","Parcela","Pagamento final","Outros"],
  mets:["Pix","Dinheiro","Cartão","Boleto","Transferência"]
};
const COLORS = ["--c1","--c2","--c3","--c4","--c5","--c6","--c7","--c8","--c9"];
const BRL = new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"});

const $ = id => document.getElementById(id);
const $$ = sel => [...document.querySelectorAll(sel)];
const store = {
  get(k,d){ try{ const v = localStorage.getItem("marc:"+k); return v ? JSON.parse(v) : d; }catch(e){ return d; } },
  set(k,v){ try{ localStorage.setItem("marc:"+k, JSON.stringify(v)); }catch(e){ toast("Memória do aparelho cheia"); } },
  del(k){ try{ localStorage.removeItem("marc:"+k); }catch(e){} }
};
const pad = n => String(n).padStart(2,"0");
const ymd = d => d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());
const today = () => ymd(new Date());
function el(tag,cls,txt){ const e=document.createElement(tag); if(cls) e.className=cls; if(txt!=null) e.textContent=txt; return e; }

/* ============ Coleções sincronizadas ============ */
const COLS = {
  proj:{ table:"marc_projetos",
    toRow:d => ({id:d.id, cliente:d.cliente||"", telefone:d.telefone||"", titulo:d.titulo||"", valor_centavos:d.valor==null?null:d.valor,
      entrega:d.entrega||null, status:d.status||"Orçamento", obs:d.obs||"", criado_em:new Date(d.criadoEm||Date.now()).toISOString(), excluido:!!d.excluido}),
    fromRow:r => ({id:r.id, cliente:r.cliente||"", telefone:r.telefone||"", titulo:r.titulo||"", valor:r.valor_centavos==null?null:Number(r.valor_centavos),
      entrega:r.entrega||"", status:r.status||"Orçamento", obs:r.obs||"", criadoEm:Date.parse(r.criado_em)||0, excluido:!!r.excluido}) },
  lanc:{ table:"marc_lancamentos",
    toRow:d => ({id:d.id, tipo:d.tipo==="entrada"?"entrada":"saida", data:d.data||null, valor_centavos:d.valor==null?null:d.valor, descricao:d.descricao||"",
      projeto_id:d.projetoId||null, categoria:d.categoria||"", metodo:d.metodo||"", autor:d.autor||"", criado_em:new Date(d.criadoEm||Date.now()).toISOString(), excluido:!!d.excluido}),
    fromRow:r => ({id:r.id, tipo:r.tipo==="entrada"?"entrada":"saida", data:r.data||today(), valor:r.valor_centavos==null?null:Number(r.valor_centavos), descricao:r.descricao||"",
      projetoId:r.projeto_id||"", categoria:r.categoria||"", metodo:r.metodo||"", autor:r.autor||"", criadoEm:Date.parse(r.criado_em)||0, excluido:!!r.excluido}) }
};

/* ============ Estado ============ */
function loadLists(){
  const l = store.get("lists",null) || {};
  return {saida:Array.isArray(l.saida)?l.saida:DEFAULT_LISTS.saida, entrada:Array.isArray(l.entrada)?l.entrada:DEFAULT_LISTS.entrada, mets:Array.isArray(l.mets)?l.mets:DEFAULT_LISTS.mets};
}
const S = {
  month: today().slice(0,7),
  data: {proj:new Map(store.get("proj",[]).map(d=>[d.id,d])), lanc:new Map(store.get("lanc",[]).map(d=>[d.id,d]))},
  dirty: {proj:new Set(store.get("dirty:proj",[])), lanc:new Set(store.get("dirty:lanc",[]))},
  lastPull: store.get("lastPull",{}),
  lists: loadLists(),
  listsDirty: store.get("listsDirty",false),
  session: store.get("session",null),
  nome: store.get("nome",""),
  equipe: store.get("equipe",null), membro: true,
  online: null, syncing: false, tab: "projetos", filter: "todos", wide: false, lancando: false, busca: "", pBusca: "", sort: {k:"data", dir:-1}, pFilter: store.get("pFilter","andamento")
};
function saveLocal(){
  for(const c of Object.keys(COLS)){ store.set(c,[...S.data[c].values()]); store.set("dirty:"+c,[...S.dirty[c]]); }
  store.set("lastPull",S.lastPull);
}
const dirtyCount = () => S.dirty.proj.size + S.dirty.lanc.size;

/* ============ Utilidades ============ */
function centsFrom(str){
  if(str==null) return null; let s = String(str).trim().replace(/[R$\s]/g,""); if(!s) return null;
  if(s.includes(",")) s = s.replace(/\./g,"").replace(",",".");
  else if((s.match(/\./g)||[]).length>1) s = s.replace(/\./g,"");
  const n = Number(s); if(!isFinite(n) || n<0) return null; return Math.round(n*100);
}
const centsToInput = c => c==null ? "" : (c/100).toFixed(2).replace(".",",");
const money = c => BRL.format((c||0)/100);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2,8);
const isIncomplete = d => d.valor==null || !d.categoria;
const monthRange = m => { const [y,mo] = m.split("-").map(Number); const last = new Date(y,mo,0).getDate(); return {start:m+"-01", end:m+"-"+pad(last), days:last}; };
const monthName = m => { const [y,mo] = m.split("-").map(Number); const s = new Date(y,mo-1,1).toLocaleDateString("pt-BR",{month:"long",year:"numeric"}); return s.charAt(0).toUpperCase()+s.slice(1); };
const shiftMonth = (m,k) => { const [y,mo] = m.split("-").map(Number); const d = new Date(y,mo-1+k,1); return d.getFullYear()+"-"+pad(d.getMonth()+1); };
const dataBR = s => { if(!s) return ""; const [y,m,d]=s.split("-"); return d+"/"+m+"/"+y; };
const diasAte = s => { const [y,m,d]=s.split("-").map(Number); const [ty,tm,td]=today().split("-").map(Number); return Math.round((Date.UTC(y,m-1,d)-Date.UTC(ty,tm-1,td))/86400000); };
function dayLabel(s){
  if(s===today()) return "Hoje";
  const o = new Date(); o.setDate(o.getDate()-1); if(s===ymd(o)) return "Ontem";
  const [y,m,d] = s.split("-").map(Number);
  const t = new Date(y,m-1,d).toLocaleDateString("pt-BR",{weekday:"short",day:"2-digit",month:"short"});
  return t.charAt(0).toUpperCase()+t.slice(1);
}
const alive = c => [...S.data[c].values()].filter(d => !d.excluido);
function lancMes(){
  const {start,end} = monthRange(S.month);
  return alive("lanc").filter(d => d.data>=start && d.data<=end)
    .sort((a,b) => b.data.localeCompare(a.data) || (b.criadoEm||0)-(a.criadoEm||0));
}
function projNome(p){ if(!p) return ""; return [p.cliente,p.titulo].filter(Boolean).join(" · ") || "Projeto sem nome"; }
function projById(id){ const p = id && S.data.proj.get(id); return p && !p.excluido ? p : null; }
// Números de um projeto: quanto entrou, quanto saiu, quanto falta, lucro previsto.
function contas(p){
  let rec=0, gas=0;
  for(const l of S.data.lanc.values()){ if(l.excluido || l.projetoId!==p.id || l.valor==null) continue; if(l.tipo==="entrada") rec+=l.valor; else gas+=l.valor; }
  const valor = p.valor||0;
  return {valor, rec, gas, falta:Math.max(0,valor-rec), lucro:valor-gas, margem: valor ? (valor-gas)/valor : null};
}
let toastT; function toast(msg){ const t=$("toast"); t.textContent=msg; t.hidden=false; clearTimeout(toastT); toastT=setTimeout(()=>t.hidden=true,2200); }
function showBanner(msg){ const b=$("banner"); b.textContent=msg||""; b.hidden=!msg; }
function autorPadrao(){ return S.nome || (S.session && S.session.user && S.session.user.email ? S.session.user.email.split("@")[0] : ""); }
function armButton(b,label,armedLabel,fn){
  let armed=false,t;
  b.onclick = () => {
    if(!armed){ armed=true; b.classList.add("armed"); b.textContent=typeof armedLabel==="function"?armedLabel():armedLabel; t=setTimeout(()=>{armed=false;b.classList.remove("armed");b.textContent=label;},3500); return; }
    clearTimeout(t); armed=false; b.classList.remove("armed"); b.textContent=label; fn();
  };
}

/* ============ Gravação local ============ */
function putLocal(col,doc){
  doc.atualizadoLocal = Date.now();
  S.data[col].set(doc.id, doc); S.dirty[col].add(doc.id); saveLocal(); render(); sync();
}

/* ============ Formulário de lançamento ============ */
function projOptions(sel,current){
  sel.innerHTML="";
  sel.appendChild(new Option("Oficina (sem projeto)",""));
  const ps = alive("proj").filter(p => p.id===current || (p.status!=="Perdido" && (p.status!=="Entregue" || contas(p).falta>0)))
    .sort((a,b) => projNome(a).localeCompare(projNome(b),"pt-BR"));
  ps.forEach(p => sel.appendChild(new Option(projNome(p)+(p.status==="Orçamento"?" (orçamento)":""), p.id)));
  sel.value = current && [...sel.options].some(o=>o.value===current) ? current : "";
}
function buildLancForm(host,opts){
  host.innerHTML = "";
  const f = el("form","form"); f.noValidate=true; f.autocomplete="off";
  const p = opts.prefix;
  f.innerHTML = `
   <div class="seg" role="group" aria-label="Tipo"><button type="button" class="out" id="${p}tOut">Saída (gasto)</button><button type="button" class="in" id="${p}tIn">Entrada (recebi)</button></div>
   <div class="valor"><span>R$</span><input id="${p}valor" inputmode="decimal" placeholder="0,00" aria-label="Valor"></div>
   <div class="field"><label for="${p}desc">Descrição</label><input id="${p}desc" placeholder="O que foi?" enterkeyhint="done"></div>
   <div class="row2">
     <div class="field"><label for="${p}proj">Projeto</label><select id="${p}proj"></select></div>
     <div class="field"><label for="${p}data">Data</label><input id="${p}data" type="date"></div>
   </div>
   <div><span class="lbl">Categoria</span><div class="chips" id="${p}cats"></div></div>
   <div><span class="lbl">Pagamento</span><div class="chips" id="${p}mets"></div></div>
   <div class="err" id="${p}err" hidden></div>
   <div class="actions" id="${p}acts"></div>`;
  host.appendChild(f);
  const q = k => f.querySelector("#"+p+k);
  const sel = {cat:null, met:null, tipo:"saida"};
  function chips(box,list,key){
    box.innerHTML = "";
    const all = [...list]; if(sel[key] && !all.includes(sel[key])) all.push(sel[key]);
    for(const name of all){
      const b = el("button","chip",name); b.type="button";
      b.setAttribute("aria-pressed", String(sel[key]===name));
      b.onclick = () => { sel[key] = sel[key]===name ? null : name; [...box.children].forEach(c => c.setAttribute("aria-pressed", String(c.textContent===sel[key]))); };
      box.appendChild(b);
    }
  }
  function setTipo(t,keepCat){
    sel.tipo=t; q("tIn").setAttribute("aria-pressed",String(t==="entrada")); q("tOut").setAttribute("aria-pressed",String(t==="saida"));
    if(!keepCat) sel.cat=null;
    chips(q("cats"), t==="entrada"?S.lists.entrada:S.lists.saida, "cat");
    q("desc").placeholder = t==="entrada" ? "Ex.: sinal da cozinha" : "Ex.: 3 chapas MDF branco";
  }
  q("tIn").onclick=()=>{ if(sel.tipo!=="entrada") setTipo("entrada"); };
  q("tOut").onclick=()=>{ if(sel.tipo!=="saida") setTipo("saida"); };
  function fill(d){
    d = d || {};
    q("valor").value = centsToInput(d.valor); q("desc").value = d.descricao||""; q("data").value = d.data||today();
    sel.cat = d.categoria||null; sel.met = d.metodo||null;
    projOptions(q("proj"), d.projetoId||"");
    setTipo(d.tipo||"saida", true);
    chips(q("mets"),S.lists.mets,"met");
    q("err").hidden = true;
  }
  function refresh(){ const cur=q("proj").value; projOptions(q("proj"),cur); setTipo(sel.tipo,true); chips(q("mets"),S.lists.mets,"met"); }
  function read(){
    const raw = q("valor").value.trim(); const valor = centsFrom(raw);
    if(raw && valor==null) return {error:"Valor inválido. Use números, por exemplo 250,00."};
    const d = {tipo:sel.tipo, valor, descricao:q("desc").value.trim(), projetoId:q("proj").value||"", categoria:sel.cat||"", metodo:sel.met||"", data:q("data").value||today()};
    if(d.valor==null && !d.descricao && !d.categoria) return {error:"Preencha pelo menos o valor ou a descrição."};
    return {doc:d};
  }
  const acts = q("acts");
  const save = el("button","btn primary",opts.saveLabel); save.type="submit"; acts.appendChild(save);
  let delBtn=null;
  if(opts.onDelete){ delBtn = el("button","btn danger","Excluir"); delBtn.type="button"; armButton(delBtn,"Excluir","Confirmar exclusão",opts.onDelete); acts.appendChild(delBtn); }
  f.addEventListener("submit", e => { e.preventDefault(); const r = read(); if(r.error){ q("err").textContent=r.error; q("err").hidden=false; return; } opts.onSave(r.doc); });
  return {fill, refresh, focus:()=>q("valor").focus(), keep:()=>({data:q("data").value, projetoId:q("proj").value, tipo:sel.tipo}), showDelete:v=>{ if(delBtn) delBtn.hidden=!v; }};
}

const quick = buildLancForm($("quickForm"),{prefix:"q", saveLabel:"Salvar", onSave(d){
  putLocal("lanc", Object.assign({id:newId(), criadoEm:Date.now(), autor:autorPadrao(), excluido:false}, d));
  const k = quick.keep(); quick.fill({data:k.data, projetoId:k.projetoId, tipo:k.tipo});
  toast((d.tipo==="entrada"?"Entrada salva":"Gasto salvo")+(d.valor!=null?": "+money(d.valor):""));
  if(S.wide) closeLancar(); else quick.focus();
}});
quick.fill();

/* ============ Folha (projeto ou lançamento) ============ */
let sheet = {mode:null, projId:null, lancId:null, fromProj:null};
const lancF = buildLancForm($("sheetLanc"),{prefix:"e", saveLabel:"Salvar", onSave(d){
  if(sheet.lancId){ const old = S.data.lanc.get(sheet.lancId) || {}; putLocal("lanc", Object.assign({}, old, d, {id:sheet.lancId})); toast("Alterações salvas"); }
  else { putLocal("lanc", Object.assign({id:newId(), criadoEm:Date.now(), autor:autorPadrao(), excluido:false}, d)); toast(d.tipo==="entrada"?"Entrada salva":"Gasto salvo"); }
  afterLanc();
}, onDelete(){
  const old = S.data.lanc.get(sheet.lancId); if(old) putLocal("lanc", Object.assign({}, old, {excluido:true}));
  toast("Lançamento excluído"); afterLanc();
}});
function afterLanc(){ if(sheet.fromProj && projById(sheet.fromProj)) openProj(sheet.fromProj); else closeSheet(); }
function openLanc(id,preset,fromProj){
  sheet = {mode:"lanc", projId:null, lancId:id||null, fromProj:fromProj||null};
  const d = id ? S.data.lanc.get(id) : Object.assign({data:today()}, preset||{});
  if(id && !d) return;
  $("sheetTitle").textContent = id ? "Editar lançamento" : (d.tipo==="entrada" ? "Registrar recebimento" : "Registrar gasto");
  lancF.fill(d); lancF.showDelete(!!id);
  $("sheetProj").hidden=true; $("sheetLanc").hidden=false; $("sheetBack").hidden=!fromProj; $("sheet").hidden=false;
  $("sheet").querySelector(".panel").scrollTop=0;
}
function closeSheet(){ $("sheet").hidden=true; sheet={mode:null}; }
$("sheetClose").onclick = closeSheet;
$("sheetBack").onclick = () => { if(sheet.fromProj) openProj(sheet.fromProj); };
$("sheet").addEventListener("click", e => { if(e.target.id==="sheet") closeSheet(); });
document.addEventListener("keydown", e => { if(e.key==="Escape" && !$("sheet").hidden) closeSheet(); });

function openProj(id){
  const p = id ? S.data.proj.get(id) : null;
  sheet = {mode:"proj", projId:id||null};
  $("sheetTitle").textContent = p ? (p.cliente||"Projeto") : "Novo projeto";
  $("sheetBack").hidden=true; $("sheetLanc").hidden=true;
  const host=$("sheetProj"); host.hidden=false; host.innerHTML="";
  if(p){
    const c = contas(p);
    const k = el("div","kpis two");
    [["Valor fechado",money(c.valor),""],["Recebido",money(c.rec),"in"],["Falta receber",money(c.falta),c.falta?"":"in"],["Gastos",money(c.gas),"out"]].forEach(([a,b,cls]) => { const d=el("div","kpi"); d.append(el("b",null,a), el("span","num "+cls,b)); k.appendChild(d); });
    host.appendChild(k);
    const lu = el("p","hint");
    lu.textContent = c.valor ? "Lucro previsto: "+money(c.lucro)+" ("+Math.round(c.margem*100)+"% do valor fechado, descontando os gastos já lançados)."
      : "Preencha o valor fechado para ver o lucro previsto.";
    host.appendChild(lu);
    const a = el("div","actions"); a.style.marginBottom="12px";
    const bi = el("button","btn sm in","+ Recebimento"); bi.onclick=()=>openLanc(null,{tipo:"entrada",projetoId:p.id},p.id);
    const bo = el("button","btn sm out","+ Gasto"); bo.onclick=()=>openLanc(null,{tipo:"saida",projetoId:p.id},p.id);
    a.append(bi,bo);
    const tel = (p.telefone||"").replace(/\D/g,"");
    if(tel.length>=10){ const w=el("a","btn sm","WhatsApp"); w.style.display="inline-flex"; w.style.alignItems="center"; w.style.textDecoration="none"; w.href="https://wa.me/"+(tel.length<=11?"55":"")+tel; w.target="_blank"; w.rel="noopener"; a.appendChild(w); }
    host.appendChild(a);
    const ls = alive("lanc").filter(l=>l.projetoId===p.id).sort((x,y)=>y.data.localeCompare(x.data)||(y.criadoEm||0)-(x.criadoEm||0));
    if(ls.length){ const box=el("div"); box.style.marginBottom="14px"; box.appendChild(el("span","lbl","Lançamentos deste projeto")); ls.forEach(l=>box.appendChild(lancItem(l,()=>openLanc(l.id,null,p.id),true))); host.appendChild(box); }
  }
  const f = el("form","form"); f.noValidate=true; f.autocomplete="off";
  f.innerHTML = `
    <div class="row2">
      <div class="field"><label for="pCli">Cliente</label><input id="pCli" placeholder="Nome" autocomplete="off"></div>
      <div class="field"><label for="pTel">Telefone</label><input id="pTel" type="tel" inputmode="tel" placeholder="(00) 00000-0000"></div>
    </div>
    <div class="field"><label for="pTit">O que é</label><input id="pTit" placeholder="Ex.: Cozinha + lavanderia"></div>
    <div class="row2">
      <div class="field"><label for="pVal">Valor fechado (R$)</label><input id="pVal" inputmode="decimal" placeholder="0,00"></div>
      <div class="field"><label for="pEnt">Entrega</label><input id="pEnt" type="date"></div>
    </div>
    <div><span class="lbl">Situação</span><div class="chips" id="pSt"></div></div>
    <div class="field"><label for="pObs">Observações</label><textarea id="pObs" placeholder="Medidas, cores, combinados…"></textarea></div>
    <div class="err" id="pErr" hidden></div>
    <div class="actions" id="pActs"></div>`;
  host.appendChild(f);
  let st = p ? p.status : "Orçamento";
  const stBox = f.querySelector("#pSt");
  STATUS.forEach(s => { const b=el("button","chip",s); b.type="button"; b.setAttribute("aria-pressed",String(s===st)); b.onclick=()=>{ st=s; [...stBox.children].forEach(c=>c.setAttribute("aria-pressed",String(c.textContent===st))); }; stBox.appendChild(b); });
  if(p){ f.querySelector("#pCli").value=p.cliente; f.querySelector("#pTel").value=p.telefone; f.querySelector("#pTit").value=p.titulo; f.querySelector("#pVal").value=centsToInput(p.valor); f.querySelector("#pEnt").value=p.entrega||""; f.querySelector("#pObs").value=p.obs; }
  const acts=f.querySelector("#pActs");
  const sv=el("button","btn primary",p?"Salvar projeto":"Criar projeto"); sv.type="submit"; acts.appendChild(sv);
  if(p){ const del=el("button","btn danger","Excluir"); del.type="button"; acts.appendChild(del);
    armButton(del,"Excluir",()=>contas(p).rec||contas(p).gas?"Excluir? Os lançamentos ficam como Oficina":"Confirmar exclusão",()=>{
      putLocal("proj",Object.assign({},p,{excluido:true}));
      alive("lanc").filter(l=>l.projetoId===p.id).forEach(l=>putLocal("lanc",Object.assign({},l,{projetoId:""})));
      closeSheet(); toast("Projeto excluído"); quick.refresh();
    }); }
  f.addEventListener("submit", e => {
    e.preventDefault();
    const err=f.querySelector("#pErr"); const raw=f.querySelector("#pVal").value.trim(); const valor=centsFrom(raw);
    if(raw && valor==null){ err.textContent="Valor inválido. Use números, por exemplo 12.500,00."; err.hidden=false; return; }
    const d = {cliente:f.querySelector("#pCli").value.trim(), telefone:f.querySelector("#pTel").value.trim(), titulo:f.querySelector("#pTit").value.trim(), valor, entrega:f.querySelector("#pEnt").value||"", status:st, obs:f.querySelector("#pObs").value.trim()};
    if(!d.cliente && !d.titulo){ err.textContent="Preencha o cliente ou o que é o projeto."; err.hidden=false; return; }
    if(p){ putLocal("proj",Object.assign({},p,d)); toast("Projeto salvo"); openProj(p.id); }
    else { const id=newId(); putLocal("proj",Object.assign({id,criadoEm:Date.now(),excluido:false},d)); toast("Projeto criado"); openProj(id); }
    quick.refresh();
  });
  $("sheet").hidden=false; $("sheet").querySelector(".panel").scrollTop=0;
  if(!p) setTimeout(()=>f.querySelector("#pCli").focus(),50);
}
$("novoProj").onclick = () => openProj(null);

/* ============ Supabase (REST direto, sem biblioteca) ============ */
function setSession(j){
  S.session = {access_token:j.access_token, refresh_token:j.refresh_token, expires_at: j.expires_at || Math.floor(Date.now()/1000)+(j.expires_in||3600), user:{id:j.user&&j.user.id, email:j.user&&j.user.email}};
  store.set("session",S.session);
}
function endSession(msg){ S.session=null; store.del("session"); showLogin(msg); }
async function passwordLogin(email,senha){
  const r = await fetch(API+"/auth/v1/token?grant_type=password",{method:"POST",headers:{apikey:KEY,"Content-Type":"application/json"},body:JSON.stringify({email,password:senha})});
  if(r.ok){ setSession(await r.json()); return {ok:true}; }
  return {ok:false, status:r.status};
}
async function silentLogin(){
  const c = store.get("cred",null); if(!c) return false;
  try{ const r = await passwordLogin(c.e,c.s); if(r.ok){ $("login").hidden=true; return true; } if(r.status===400) store.del("cred"); }catch(e){}
  return false;
}
let refreshing=null;
function refreshToken(){ if(!refreshing) refreshing = doRefresh().finally(()=>{ refreshing=null; }); return refreshing; }
async function doRefresh(){
  const r = await fetch(API+"/auth/v1/token?grant_type=refresh_token",{method:"POST",headers:{apikey:KEY,"Content-Type":"application/json"},body:JSON.stringify({refresh_token:S.session.refresh_token})});
  if(r.ok){ setSession(await r.json()); return true; }
  if(r.status===400 || r.status===401 || r.status===403){
    if(await silentLogin()) return true;
    endSession("Sua sessão expirou. Entre de novo; seus dados continuam guardados neste aparelho.");
    throw {code:"auth"};
  }
  throw {code:"http", status:r.status};
}
async function api(path,opts,retry){
  opts = opts || {}; if(retry===undefined) retry = true;
  if(!S.session) throw {code:"auth"};
  if(Date.now()/1000 > S.session.expires_at-60) await refreshToken();
  const r = await fetch(API+path, Object.assign({}, opts, {headers:Object.assign({apikey:KEY, Authorization:"Bearer "+S.session.access_token, "Content-Type":"application/json"}, opts.headers||{})}));
  if(r.status===401 && retry){ await refreshToken(); return api(path,opts,false); }
  if(!r.ok){ let msg=""; try{ msg=await r.text(); }catch(e){} throw {code:"http", status:r.status, msg}; }
  return r;
}

async function sync(){
  if(!HAS_SYNC || !S.session || S.syncing) { renderSync(); return; }
  S.syncing = true; renderSync();
  try{
    // 0) confere se este e-mail tem acesso à marcenaria
    const rf = await api("/rest/v1/marc_equipe?select=email,admin&order=email");
    S.equipe = await rf.json(); store.set("equipe",S.equipe);
    const eu = (S.session.user.email || "").toLowerCase();
    S.membro = S.equipe.some(f => f.email===eu);
    if(!S.membro){
      S.online = true;
      showBanner("Seu e-mail ("+(S.session.user.email||"")+") ainda não tem acesso. Peça para o administrador adicionar você em Ajustes → Quem tem acesso. O que você lançar fica guardado aqui até lá.");
      return;
    }
    let mudou = false;
    for(const c of Object.keys(COLS)){
      const C = COLS[c];
      // 1) envia o que foi feito neste aparelho
      const ids = [...S.dirty[c]];
      for(let i=0;i<ids.length;i+=200){
        const chunk = ids.slice(i,i+200).map(id => S.data[c].get(id)).filter(Boolean);
        const marks = chunk.map(d => d.atualizadoLocal);
        if(chunk.length) await api("/rest/v1/"+C.table+"?on_conflict=id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(chunk.map(C.toRow))});
        chunk.forEach((d,k) => { const cur=S.data[c].get(d.id); if(!cur || cur.atualizadoLocal===marks[k]) S.dirty[c].delete(d.id); });
        saveLocal();
      }
      // 2) recebe o que os outros aparelhos gravaram (com 5 min de folga para não perder nada)
      const last = S.lastPull[c];
      let desde = last ? new Date(Date.parse(last)-5*60*1000).toISOString() : "1970-01-01T00:00:00Z";
      for(let guard=0; guard<50; guard++){
        const r = await api("/rest/v1/"+C.table+"?select=*&atualizado_em=gt."+encodeURIComponent(desde)+"&order=atualizado_em.asc&limit=1000");
        const rows = await r.json();
        for(const row of rows){ if(!S.dirty[c].has(row.id)){ S.data[c].set(row.id, C.fromRow(row)); mudou = true; } }
        if(rows.length){ desde = rows[rows.length-1].atualizado_em; if(!S.lastPull[c] || Date.parse(desde)>Date.parse(S.lastPull[c])) S.lastPull[c] = desde; }
        if(rows.length<1000) break;
      }
      saveLocal();
    }
    if(S.listsDirty){
      await api("/rest/v1/marc_config?on_conflict=id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify([{id:"listas", valor:S.lists}])});
      S.listsDirty=false; store.set("listsDirty",false);
    }else{
      const rc = await api("/rest/v1/marc_config?select=valor&id=eq.listas");
      const cfg = (await rc.json())[0];
      if(cfg && cfg.valor && Array.isArray(cfg.valor.saida) && Array.isArray(cfg.valor.entrada) && Array.isArray(cfg.valor.mets)){
        const novo = {saida:cfg.valor.saida, entrada:cfg.valor.entrada, mets:cfg.valor.mets};
        if(JSON.stringify(novo)!==JSON.stringify(S.lists)){ S.lists=novo; store.set("lists",S.lists); renderLists(); mudou = true; }
      }
    }
    if(mudou){ quick.refresh(); if(sheet.mode==="proj" && sheet.projId && document.activeElement===document.body) openProj(sheet.projId); }
    S.online = true; showBanner(""); if(S.tab==="ajustes") renderAccount();
  }catch(e){
    S.online = false;
    if(e && e.code==="http"){
      if(e.status===401 || e.status===403) showBanner("O banco recusou o acesso. Confira se as regras do banco foram criadas (arquivo supabase.sql).");
      else if(e.status===404) showBanner("Tabelas da marcenaria não encontradas no banco. Rode o arquivo supabase.sql no Supabase.");
      else showBanner("Erro ao sincronizar ("+e.status+"). Tudo continua guardado neste aparelho.");
    }
  }finally{
    S.syncing = false; renderSync(); render();
  }
}
setInterval(() => { if(!document.hidden) sync(); }, 30000);
window.addEventListener("online", sync);
document.addEventListener("visibilitychange", () => { if(!document.hidden) sync(); });
$("sync").onclick = () => sync();

/* ============ Login ============ */
let signupMode=false;
function setMode(m){
  signupMode=m;
  $("lTitle").textContent = m ? "Primeiro acesso" : "Marcenaria";
  $("lSub").textContent = m ? "Use o e-mail que foi liberado no app e crie sua senha (mínimo 6 caracteres)." : "Entre com seu e-mail e senha. É o mesmo login do Caixa da Família.";
  $("lSenha2Box").hidden = !m; $("lBtn").textContent = m ? "Criar senha e entrar" : "Entrar";
  $("lMode").textContent = m ? "Já tenho senha. Entrar" : "Primeiro acesso? Criar minha senha";
  $("lSenha").autocomplete = m ? "new-password" : "current-password"; $("lErr").hidden=true;
}
$("lMode").onclick = () => setMode(!signupMode);
function showLogin(msg){ setMode(signupMode); const le=store.get("lastEmail",""); if(le && !$("lEmail").value) $("lEmail").value=le; $("login").hidden=false; const e=$("lErr"); e.textContent=msg||""; e.hidden=!msg; }
$("loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  const email=$("lEmail").value.trim(), senha=$("lSenha").value, err=$("lErr"), btn=$("lBtn");
  err.hidden=true;
  if(!email || !senha){ err.textContent="Preencha e-mail e senha."; err.hidden=false; return; }
  if(signupMode && senha!==$("lSenha2").value){ err.textContent="As duas senhas não são iguais."; err.hidden=false; return; }
  if(signupMode && senha.length<6){ err.textContent="A senha precisa ter pelo menos 6 caracteres."; err.hidden=false; return; }
  const label = btn.textContent; btn.disabled=true; btn.textContent = signupMode ? "Criando…" : "Entrando…";
  try{
    if(signupMode){
      const rs = await fetch(API+"/auth/v1/signup",{method:"POST",headers:{apikey:KEY,"Content-Type":"application/json"},body:JSON.stringify({email,password:senha})});
      let j={}; try{ j=await rs.json(); }catch(x){}
      const m = String(j.msg||j.message||j.error_description||j.error_code||"").toLowerCase();
      if(!rs.ok){
        err.textContent = m.includes("already") ? "Esse e-mail já tem senha (talvez do Caixa da Família). Toque em “Já tenho senha. Entrar”."
          : m.includes("signup") && m.includes("disabled") || m.includes("not allowed") ? "O cadastro está desligado no Supabase. Peça para o Cristiano ligar “Allow new users to sign up”."
          : m.includes("password") ? "Senha fraca. Use pelo menos 6 caracteres."
          : "Não foi possível criar a senha ("+rs.status+").";
        err.hidden=false; return;
      }
      if(!j.access_token){ err.textContent="Conta criada, mas o Supabase pediu confirmação por e-mail. Abra o e-mail de confirmação e depois entre aqui."; err.hidden=false; setMode(false); return; }
    }
    const r = await passwordLogin(email,senha);
    if(!r.ok){ err.textContent = r.status===400 ? "E-mail ou senha incorretos." : "Não foi possível entrar ("+r.status+")."; err.hidden=false; return; }
    if($("lKeep").checked) store.set("cred",{e:email,s:senha}); else store.del("cred");
    store.set("lastEmail",email);
    $("login").hidden=true; $("lSenha").value="";
    for(const d of S.data.lanc.values()) if(!d.autor){ d.autor=autorPadrao(); S.dirty.lanc.add(d.id); }
    saveLocal(); renderAccount(); sync();
  }catch(ex){ err.textContent="Sem internet. Conecte-se para entrar pela primeira vez."; err.hidden=false; }
  finally{ btn.disabled=false; btn.textContent=label; if($("login").hidden){ setMode(false); $("lSenha2").value=""; } }
});
armButton($("logout"),"Sair desta conta",()=>dirtyCount() ? "Há "+dirtyCount()+" não enviados. Sair mesmo assim?" : "Confirmar saída",()=>{
  ["proj","lanc","dirty:proj","dirty:lanc","lastPull","listsDirty","cred","equipe"].forEach(store.del);
  S.data={proj:new Map(),lanc:new Map()}; S.dirty={proj:new Set(),lanc:new Set()}; S.lastPull={}; S.equipe=null; S.membro=true;
  endSession(""); render();
});

/* ============ Telas ============ */
function renderSync(){
  const p=$("sync"), t=$("syncTxt"); p.className="pill";
  const n = dirtyCount();
  if(!HAS_SYNC){ p.classList.add("wait"); t.textContent="Só neste aparelho"; return; }
  if(S.syncing){ t.textContent = "Sincronizando…"; return; }
  if(n){ p.classList.add("wait"); t.textContent = n+" aguardando envio"; return; }
  if(S.online){ p.classList.add("ok"); t.textContent="Sincronizado"; return; }
  t.textContent = S.online===false ? "Sem internet" : "Iniciando…";
}
function render(){
  $$(".mLabel").forEach(e => e.textContent = monthName(S.month));
  const list = lancMes();
  const inc = list.filter(isIncomplete).length;
  $("tabExt").textContent = inc ? "Extrato ("+inc+")" : "Extrato";
  if(S.tab==="projetos") renderProjetos();
  if(S.tab==="extrato") renderList(list,inc);
  if(S.tab==="resumo") renderResumo(list);
  if(S.tab==="agenda") renderAgenda();
  renderSync();
}

function statusTag(p){
  const cls = p.status==="Entregue" ? "tag ok" : p.status==="Perdido" ? "tag bad" : p.status==="Orçamento" ? "tag" : "tag acc";
  return el("span",cls,p.status);
}
function entregaTag(p){
  if(!p.entrega || p.status==="Entregue" || p.status==="Perdido") return null;
  const n = diasAte(p.entrega);
  if(n<0) return el("span","tag late","Atrasado "+(-n)+(n===-1?" dia":" dias"));
  if(n===0) return el("span","tag late","Entrega hoje");
  return el("span", n<=7?"tag late":"tag", "Entrega "+dataBR(p.entrega).slice(0,5)+(n<=30?" ("+n+(n===1?" dia":" dias")+")":""));
}
function renderProjetos(){
  const all = alive("proj");
  const filtros = [["andamento","Em andamento",p=>ANDAMENTO.includes(p.status)],["orcamento","Orçamentos",p=>p.status==="Orçamento"],["receber","A receber",p=>p.status!=="Perdido"&&p.status!=="Orçamento"&&contas(p).falta>0],["entregues","Entregues",p=>p.status==="Entregue"],["todos","Todos",()=>true]];
  const fb=$("pFilters"); fb.innerHTML="";
  filtros.forEach(([k,l,fn]) => { const b=el("button","chip",l+" ("+all.filter(fn).length+")"); b.setAttribute("aria-pressed",String(S.pFilter===k)); b.onclick=()=>{S.pFilter=k;store.set("pFilter",k);render();}; fb.appendChild(b); });
  const fn = (filtros.find(f=>f[0]===S.pFilter)||filtros[0])[2];
  const qb = S.wide && S.pBusca ? S.pBusca.toLowerCase() : "";
  const ps = all.filter(fn).filter(p => !qb || [p.cliente,p.titulo,p.telefone,p.obs].some(x => (x||"").toLowerCase().includes(qb))).sort((a,b) => {
    const ea=a.entrega||"9999", eb=b.entrega||"9999";
    return (S.pFilter==="entregues"||S.pFilter==="todos") ? (b.entrega||"").localeCompare(a.entrega||"") || (b.criadoEm||0)-(a.criadoEm||0) : ea.localeCompare(eb) || (b.criadoEm||0)-(a.criadoEm||0);
  });
  const box=$("pList"); box.innerHTML="";
  if(!ps.length){ box.appendChild(el("div","empty", qb ? "Nenhum projeto encontrado para “"+S.pBusca+"”." : all.length ? "Nenhum projeto neste filtro." : "Nenhum projeto ainda. Toque em “+ Novo projeto” para cadastrar o primeiro (pode ser um orçamento).")); return; }
  for(const p of ps){
    const c = contas(p);
    const it=el("button","proj"); it.type="button"; it.onclick=()=>openProj(p.id);
    const h=el("div","h"); const left=el("div"); left.style.minWidth="0";
    left.append(el("div","c",p.cliente||p.titulo||"Projeto sem nome")); if(p.cliente && p.titulo) left.append(el("div","t",p.titulo));
    h.append(left, el("div","num",c.valor?money(c.valor):"")); h.lastChild.style.fontWeight="800";
    const m=el("div","meta"); m.appendChild(statusTag(p)); const et=entregaTag(p); if(et) m.appendChild(et);
    if(S.dirty.proj.has(p.id)) m.appendChild(el("span","tag","Não enviado"));
    it.append(h,m);
    if(c.valor && p.status!=="Orçamento" && p.status!=="Perdido"){
      const pr=el("div","prog"); const fl=el("div"); fl.style.width=Math.min(100,c.rec/c.valor*100)+"%"; pr.appendChild(fl);
      const pl=el("div","prog-l num"); pl.append(el("span",null,"Recebido "+money(c.rec)), el("span",null, c.falta ? "Falta "+money(c.falta) : "Pago"));
      it.append(pr,pl);
    }
    box.appendChild(it);
  }
}

function lancItem(d,onclick,semProjeto){
  const it=el("button","item"); it.type="button"; it.onclick=onclick;
  const p = projById(d.projetoId);
  it.append(el("span","d",d.descricao||d.categoria||(p?projNome(p):"")||"Sem descrição"));
  const v=el("span","v num "+(d.tipo==="entrada"?"in":"out"), d.valor!=null ? (d.tipo==="entrada"?"+ ":"− ")+money(d.valor) : "—"); it.append(v);
  const m=el("span","meta");
  if(semProjeto) m.append(el("span",null,dataBR(d.data)));
  else if(p) m.append(el("span","tag acc",p.cliente||p.titulo||"Projeto"));
  else m.append(el("span","tag","Oficina"));
  if(d.categoria) m.append(el("span","tag",d.categoria));
  if(d.metodo) m.append(el("span","tag",d.metodo));
  if(isIncomplete(d)) m.append(el("span","tag inc","Completar"));
  if(S.dirty.lanc.has(d.id)) m.append(el("span","tag","Não enviado"));
  if(d.autor && !semProjeto) m.append(el("span",null,"por "+d.autor));
  it.append(m); return it;
}
function renderList(list,inc){
  const fb=$("filters"); fb.innerHTML="";
  const ent=list.filter(d=>d.tipo==="entrada").length;
  [["todos","Todos ("+list.length+")"],["entrada","Entradas ("+ent+")"],["saida","Saídas ("+(list.length-ent)+")"],["inc","A completar ("+inc+")"]].forEach(([k,l]) => {
    const b=el("button","chip",l); b.setAttribute("aria-pressed",String(S.filter===k)); b.onclick=()=>{S.filter=k;render();}; fb.appendChild(b);
  });
  let rows = S.filter==="inc" ? list.filter(isIncomplete) : S.filter==="todos" ? list : list.filter(d=>d.tipo===S.filter);
  if(S.wide && S.busca){ const q=S.busca.toLowerCase(); rows=rows.filter(d => [d.descricao,projNome(projById(d.projetoId))||"Oficina",d.categoria,d.metodo,d.autor].some(x => (x||"").toLowerCase().includes(q))); }
  const box=$("list"); box.innerHTML="";
  if(!rows.length){ box.appendChild(el("div","empty", S.filter==="inc" ? "Tudo completo neste mês." : (S.wide && S.busca) ? "Nada encontrado para “"+S.busca+"”." : "Nada lançado em "+monthName(S.month)+". "+(S.wide?"Clique em “Lançar”, no menu à esquerda (ou tecle N).":"Use a aba Lançar."))); return; }
  if(S.wide){ renderTable(box,rows); return; }
  const byDay=new Map(); rows.forEach(d => { if(!byDay.has(d.data)) byDay.set(d.data,[]); byDay.get(d.data).push(d); });
  for(const [day,arr] of byDay){
    const sec=el("div","day");
    const h=el("h3"); const saldo=arr.reduce((s,d)=>s+(d.valor||0)*(d.tipo==="entrada"?1:-1),0);
    h.append(el("span",null,dayLabel(day)), el("span","num",(saldo>0?"+ ":saldo<0?"− ":"")+money(Math.abs(saldo)))); sec.appendChild(h);
    arr.forEach(d => sec.appendChild(lancItem(d,()=>openLanc(d.id))));
    box.appendChild(sec);
  }
}

function groupBy(list,key,empty){ const m=new Map(); list.forEach(d => { if(d.valor==null) return; const k=d[key]||empty; m.set(k,(m.get(k)||0)+d.valor); }); return [...m.entries()].sort((a,b)=>b[1]-a[1]); }
function bars(host,groups,total,colorFor){
  host.innerHTML="";
  if(!groups.length){ host.appendChild(el("div","hint","Sem gastos neste mês.")); return; }
  const max = groups[0][1] || 1;
  groups.forEach(([name,val],i) => {
    const r=el("div","bar"); const t=el("span","t num",money(val)); t.appendChild(el("span","p",Math.round(val/total*100)+"%"));
    const tr=el("div","track"); const fl=el("div","fill"); fl.style.width = Math.max(1,val/max*100)+"%"; fl.style.background = "var("+colorFor(name,i)+")"; tr.appendChild(fl);
    r.append(el("span","n",name),t,tr); host.appendChild(r);
  });
}
function miniRow(host,nome,valor,onclick,cls){
  const r=el("div","mini"); const n = onclick ? el("button","linkbtn n",nome) : el("span","n",nome); if(onclick) n.onclick=onclick;
  const b=el("b","num",valor); if(cls) b.style.color="var(--"+cls+")"; r.append(n,b); host.appendChild(r);
}
function renderResumo(list){
  const entrou=list.filter(d=>d.tipo==="entrada").reduce((s,d)=>s+(d.valor||0),0);
  const saiu=list.filter(d=>d.tipo==="saida").reduce((s,d)=>s+(d.valor||0),0);
  $("kIn").textContent=money(entrou); $("kOut").textContent=money(saiu);
  const sk=$("kSaldo"); sk.textContent=(entrou-saiu<0?"− ":"")+money(Math.abs(entrou-saiu)); sk.className="num "+(entrou-saiu<0?"out":"in");
  const ps = alive("proj");
  // A receber
  const rec = ps.filter(p=>p.status!=="Perdido"&&p.status!=="Orçamento").map(p=>[p,contas(p)]).filter(([,c])=>c.falta>0).sort((a,b)=>b[1].falta-a[1].falta);
  $("aRecTot").textContent = money(rec.reduce((s,[,c])=>s+c.falta,0));
  const ar=$("aRec"); ar.innerHTML="";
  if(!rec.length) ar.appendChild(el("div","hint","Nenhum valor pendente."));
  rec.forEach(([p,c]) => miniRow(ar,projNome(p),money(c.falta),()=>openProj(p.id)));
  // Entregas
  const en=$("entregas"); en.innerHTML="";
  const ent = ps.filter(p=>p.entrega && p.status!=="Entregue" && p.status!=="Perdido" && p.status!=="Orçamento" && diasAte(p.entrega)<=30).sort((a,b)=>a.entrega.localeCompare(b.entrega));
  if(!ent.length) en.appendChild(el("div","hint","Nenhuma entrega atrasada ou nos próximos 30 dias."));
  ent.forEach(p => { const n=diasAte(p.entrega); miniRow(en,projNome(p), n<0?"atrasado "+(-n)+"d":n===0?"hoje":dataBR(p.entrega).slice(0,5)+" ("+n+"d)", ()=>openProj(p.id), n<0?"neg":n<=7?"warn":null); });
  // Gastos por categoria
  const gastos = list.filter(d=>d.tipo==="saida");
  bars($("chCat"), groupBy(gastos,"categoria","Sem categoria"), saiu||1, (n,i) => n==="Sem categoria" ? "--c9" : COLORS[i%(COLORS.length-1)]);
  // Lucro previsto
  const lu=$("lucros"); lu.innerHTML="";
  const and = ps.filter(p=>ANDAMENTO.includes(p.status) && p.valor).map(p=>[p,contas(p)]).sort((a,b)=>a[1].margem-b[1].margem);
  if(!and.length) lu.appendChild(el("div","hint","Nenhum projeto em andamento com valor fechado."));
  and.forEach(([p,c]) => miniRow(lu,projNome(p),money(c.lucro)+" · "+Math.round(c.margem*100)+"%",()=>openProj(p.id),c.lucro<0?"neg":null));
}

/* ============ Agenda (calendário) ============ */
const curto = c => { const v=c/100; if(v>=1e6) return (v/1e6).toLocaleString("pt-BR",{maximumFractionDigits:1})+"M"; if(v>=1000) return (v/1000).toLocaleString("pt-BR",{maximumFractionDigits:v>=1e4?0:1})+"k"; return Math.round(v).toLocaleString("pt-BR"); };
function diaDados(){
  const {start,end} = monthRange(S.month); const m = new Map();
  const get = d => { if(!m.has(d)) m.set(d,{in:0,out:0,nIn:0,nOut:0,lanc:[],ent:[]}); return m.get(d); };
  alive("lanc").forEach(l => { if(l.data<start || l.data>end) return; const g=get(l.data); g.lanc.push(l); if(l.valor==null) return; if(l.tipo==="entrada"){ g.in+=l.valor; g.nIn++; } else { g.out+=l.valor; g.nOut++; } });
  alive("proj").forEach(p => { if(!p.entrega || p.status==="Perdido" || p.entrega<start || p.entrega>end) return; get(p.entrega).ent.push(p); });
  return m;
}
function renderAgenda(){
  const dados = diaDados(); const {start,days} = monthRange(S.month);
  const [y,mo] = S.month.split("-").map(Number); const first = new Date(y,mo-1,1).getDay();
  if(!S.calDay || S.calDay.slice(0,7)!==S.month) S.calDay = today().slice(0,7)===S.month ? today() : null;
  const grid=$("calGrid"); grid.innerHTML="";
  for(let i=0;i<first;i++) grid.appendChild(el("div","d out"));
  for(let d=1; d<=days; d++){
    const key = S.month+"-"+pad(d); const g = dados.get(key);
    const c = el("button","d"+(key===today()?" hoje":"")); c.type="button"; c.setAttribute("aria-pressed",String(key===S.calDay));
    c.appendChild(el("span","n",String(d)));
    if(g){
      g.ent.forEach(p => { const late = p.status!=="Entregue" && diasAte(p.entrega)<0; const v=el("span","v ent"+(late?" late":"")); v.title="Entrega: "+projNome(p);
        v.append(el("span","short","📦 "+(p.cliente||p.titulo||"").split(" ")[0]), el("span","full","📦 "+(p.cliente||p.titulo||"Projeto"))); c.appendChild(v); });
      if(g.in){ const v=el("span","v in"); v.append(el("span","short","+"+curto(g.in)), el("span","full","+ "+money(g.in))); c.appendChild(v); }
      if(g.out){ const v=el("span","v out"); v.append(el("span","short","−"+curto(g.out)), el("span","full","− "+money(g.out))); c.appendChild(v); }
    }
    c.onclick = () => { S.calDay = key; renderAgenda(); };
    grid.appendChild(c);
  }
  const rest = (7 - (first+days)%7)%7; for(let i=0;i<rest;i++) grid.appendChild(el("div","d out"));
  // detalhes do dia escolhido
  const info=$("dayInfo"); info.innerHTML="";
  if(!S.calDay){ info.appendChild(el("p","hint","Toque em um dia para ver os detalhes.")); return; }
  const g = dados.get(S.calDay);
  const [yy,mm,dd] = S.calDay.split("-").map(Number);
  const t = new Date(yy,mm-1,dd).toLocaleDateString("pt-BR",{weekday:"long",day:"2-digit",month:"long"});
  info.appendChild(el("h3",null,t.charAt(0).toUpperCase()+t.slice(1)));
  if(!g){ info.appendChild(el("p","hint","Nada neste dia.")); }
  else{
    g.ent.forEach(p => { const b=el("button","eitem"); b.type="button"; b.onclick=()=>openProj(p.id);
      const late = p.status!=="Entregue" && diasAte(p.entrega)<0; if(late) b.style.borderLeftColor="var(--warn)";
      b.append(el("span",null,"📦 Entrega: "+projNome(p)), el("span","tag "+(p.status==="Entregue"?"ok":late?"late":"acc"), late?"Atrasado":p.status)); info.appendChild(b); });
    g.lanc.slice().sort((a,b)=>(a.tipo===b.tipo?0:a.tipo==="entrada"?-1:1)).forEach(l => info.appendChild(lancItem(l,()=>openLanc(l.id))));
    if(g.in||g.out){ const r=el("p","hint num"); r.textContent="Entrou "+money(g.in)+" · saiu "+money(g.out)+" · saldo "+(g.in-g.out<0?"− ":"")+money(Math.abs(g.in-g.out)); info.appendChild(r); }
  }
  const acts=el("div","actions"); acts.style.marginTop="8px";
  const bi=el("button","btn sm in","+ Entrada neste dia"); bi.onclick=()=>openLanc(null,{tipo:"entrada",data:S.calDay});
  const bo=el("button","btn sm out","+ Saída neste dia"); bo.onclick=()=>openLanc(null,{tipo:"saida",data:S.calDay});
  acts.append(bi,bo); info.appendChild(acts);
}

function renderLists(){
  [["saidaEdit","saida"],["entradaEdit","entrada"],["metsEdit","mets"]].forEach(([hid,key]) => {
    const box=$(hid); box.innerHTML="";
    S.lists[key].forEach((name,i) => {
      const c=el("span","chip"); const x=el("button",null,"×"); x.type="button"; x.setAttribute("aria-label","Remover "+name);
      x.onclick=()=>{ S.lists[key]=S.lists[key].filter((_,j)=>j!==i); saveLists(); };
      c.append(el("span",null,name),x); box.appendChild(c);
    });
  });
}
function saveLists(){ store.set("lists",S.lists); S.listsDirty=true; store.set("listsDirty",true); renderLists(); quick.refresh(); sync(); }
function addTo(key){ const inp=$(key+"New"); const v=inp.value.trim(); if(!v) return; if(!S.lists[key].includes(v)){ S.lists[key]=S.lists[key].concat(v); saveLists(); } inp.value=""; }
["saida","entrada","mets"].forEach(k => { $(k+"Add").onclick=()=>addTo(k); $(k+"New").addEventListener("keydown",e=>{ if(e.key==="Enter") addTo(k); }); });

function renderAccount(){
  $("nome").value = S.nome;
  $("nome").placeholder = autorPadrao() || "Como aparece nos lançamentos";
  $("contaInfo").textContent = !HAS_SYNC ? "Sincronização ainda não configurada: os dados ficam só neste aparelho."
    : S.session ? "Conectado como "+(S.session.user.email||"")+"." : "";
  $("logout").hidden = !(HAS_SYNC && S.session); $("senhaCard").hidden = !(HAS_SYNC && S.session);
  renderEquipe();
}
function renderEquipe(){
  const card=$("eqCard"); const eq=S.equipe;
  card.hidden = !(HAS_SYNC && S.session && Array.isArray(eq) && S.membro);
  if(card.hidden) return;
  const eu=(S.session.user.email||"").toLowerCase(); const souAdmin = eq.some(f=>f.email===eu && f.admin);
  const box=$("eqList"); box.innerHTML="";
  const wrap=el("div","listedit");
  eq.forEach(f => {
    const c=el("span","chip"); const t=el("span",null,f.email+(f.admin?" (admin)":"")+(f.email===eu?" · você":"")); c.appendChild(t);
    if(souAdmin && f.email!==eu){
      const x=el("button",null,"×"); x.type="button"; x.setAttribute("aria-label","Remover "+f.email);
      let armed=false; x.onclick=async()=>{ if(!armed){ armed=true; t.textContent="Remover "+f.email+"? Toque no × de novo"; setTimeout(()=>{armed=false;renderEquipe();},3500); return; }
        try{ await api("/rest/v1/marc_equipe?email=eq."+encodeURIComponent(f.email),{method:"DELETE"}); S.equipe=S.equipe.filter(z=>z.email!==f.email); store.set("equipe",S.equipe); toast("Acesso removido"); }catch(e){ toast("Sem internet. Tente de novo."); }
        renderEquipe(); };
      c.appendChild(x);
    }
    wrap.appendChild(c);
  });
  box.appendChild(wrap);
  $("eqAdmin").hidden = !souAdmin;
}
async function addEquipe(){
  const v=$("eqNew").value.trim().toLowerCase(); if(!v) return;
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)){ toast("E-mail inválido"); return; }
  if((S.equipe||[]).some(f=>f.email===v)){ toast("Já tem acesso"); return; }
  try{ await api("/rest/v1/marc_equipe",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify([{email:v,admin:false}])});
    S.equipe=(S.equipe||[]).concat({email:v,admin:false}).sort((a,b)=>a.email.localeCompare(b.email)); store.set("equipe",S.equipe); $("eqNew").value=""; toast("Adicionado. Avise a pessoa para fazer o primeiro acesso."); renderEquipe(); }
  catch(e){ toast(e && e.code==="http" ? "Não foi possível adicionar ("+e.status+")" : "Sem internet. Tente de novo."); }
}
$("eqAdd").onclick=addEquipe; $("eqNew").addEventListener("keydown",e=>{ if(e.key==="Enter") addEquipe(); });
$("trocaSenha").onclick = async () => {
  const v=$("novaSenha").value;
  if(v.length<6){ toast("Use pelo menos 6 caracteres"); return; }
  try{ await api("/auth/v1/user",{method:"PUT",body:JSON.stringify({password:v})});
    const c=store.get("cred",null); if(c) store.set("cred",{e:c.e,s:v});
    $("novaSenha").value=""; toast("Senha trocada"); }
  catch(e){ toast(e && e.code==="http" ? "Não foi possível trocar ("+e.status+")" : "Sem internet. Tente de novo."); }
};
$("nome").addEventListener("change", () => { S.nome=$("nome").value.trim(); store.set("nome",S.nome); toast("Nome salvo"); });

function renderTable(box,rows){
  const cols=[["data","Data",""],["tipo","Tipo",""],["descricao","Descrição",""],["projeto","Projeto",""],["categoria","Categoria",""],["metodo","Pagamento",""],["autor","Lançado por",""],["sit","Situação",""],["valor","Valor","r"]];
  const key=S.sort.k, dir=S.sort.dir;
  const pn = d => projNome(projById(d.projetoId)) || "Oficina";
  const val=(d,k)=> k==="sit" ? (isIncomplete(d)?0:1) : k==="valor" ? (d.valor==null?-1:d.valor*(d.tipo==="entrada"?1:-1)) : k==="projeto" ? pn(d).toLowerCase() : (d[k]||"").toString().toLowerCase();
  rows=rows.slice().sort((x,y)=>{ const a=val(x,key), b=val(y,key); const c = a<b?-1:a>b?1:0; return c*dir || (y.criadoEm||0)-(x.criadoEm||0); });
  const w=el("div","tblwrap"); const t=el("table","tbl");
  const th=el("thead"); const hr=el("tr");
  cols.forEach(([k,n,c])=>{ const x=el("th",c||null); const bt=el("button",null,n+(k===key?(dir>0?" ▲":" ▼"):"")); bt.type="button";
    x.setAttribute("aria-sort",k===key?(dir>0?"ascending":"descending"):"none");
    bt.onclick=()=>{ S.sort = {k, dir: k===key ? -dir : (k==="data"||k==="valor"?-1:1)}; render(); }; x.appendChild(bt); hr.appendChild(x); });
  th.appendChild(hr); t.appendChild(th);
  const tb=el("tbody"); const td=(txt,cls)=>el("td",cls||null,txt);
  for(const d of rows){
    const tr=el("tr","row"); tr.tabIndex=0;
    tr.onclick=()=>openLanc(d.id); tr.onkeydown=e=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); openLanc(d.id); } };
    const sit=td(""); const tg=el("span");
    if(S.dirty.lanc.has(d.id)){ tg.className="tag"; tg.textContent="Não enviado"; } else if(isIncomplete(d)){ tg.className="tag inc"; tg.textContent="Completar"; } else { tg.className="faint"; tg.textContent="OK"; }
    sit.appendChild(tg);
    const ent=d.tipo==="entrada";
    tr.append(td(dataBR(d.data),"num"), td(ent?"Entrada":"Saída",ent?"":"faint"), td(d.descricao||"—","desc"+(d.descricao?"":" faint")), td(pn(d),d.projetoId?"":"faint"), td(d.categoria||"—",d.categoria?"":"faint"), td(d.metodo||"—",d.metodo?"":"faint"), td(d.autor||"—","faint"), sit,
      td(d.valor!=null?(ent?"+ ":"− ")+money(d.valor):"—","r num val "+(ent?"in":"out")));
    tb.appendChild(tr);
  }
  t.appendChild(tb);
  const ein=rows.filter(d=>d.tipo==="entrada").reduce((s,d)=>s+(d.valor||0),0), eout=rows.filter(d=>d.tipo!=="entrada").reduce((s,d)=>s+(d.valor||0),0);
  const tf=el("tfoot"); const fr=el("tr"); const l=td(rows.length+(rows.length===1?" lançamento":" lançamentos")+" · entrou "+money(ein)+" · saiu "+money(eout)); l.colSpan=8;
  const sal=ein-eout; fr.append(l, td("Saldo "+(sal<0?"− ":"")+money(Math.abs(sal)),"r num")); tf.appendChild(fr); t.appendChild(tf);
  w.appendChild(t); box.appendChild(w);
}
function openLancar(){
  if(!S.wide){ selectTab("lancar"); return; }
  quick.refresh(); S.lancando=true; $("lancarBk").hidden=false; $("v-lancar").hidden=false; quick.focus();
}
function closeLancar(){ const ae=document.activeElement; if(ae && $("v-lancar").contains(ae)) ae.blur(); S.lancando=false; $("lancarBk").hidden=true; if(S.wide) $("v-lancar").hidden=true; }
$("lancarClose").onclick=closeLancar; $("lancarBk").onclick=closeLancar;
document.addEventListener("keydown", e => {
  if(!S.wide) return;
  if(e.key==="Escape" && S.lancando){ closeLancar(); return; }
  const tag=(e.target && e.target.tagName)||"";
  if(!S.lancando && $("sheet").hidden && $("login").hidden && !/INPUT|TEXTAREA|SELECT/.test(tag) && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key==="n"||e.key==="N")){ e.preventDefault(); openLancar(); }
});
$("busca").addEventListener("input", () => { S.busca=$("busca").value.trim(); render(); });
$("pBusca").addEventListener("input", () => { S.pBusca=$("pBusca").value.trim(); render(); });
const TABS = ["projetos","lancar","extrato","agenda","resumo","ajustes"];
function selectTab(tab){
  if(S.wide && tab==="lancar"){ tab = S.tab==="lancar" ? "projetos" : S.tab; openLancar(); }
  S.tab=tab;
  $$("nav.tabs button").forEach(x=>x.setAttribute("aria-selected",String(x.dataset.tab===tab)));
  TABS.forEach(t => $("v-"+t).hidden = S.wide && t==="lancar" ? !S.lancando : t!==tab);
  if(tab==="ajustes") renderAccount();
  if(tab==="lancar") quick.refresh();
  render();
}
$$("nav.tabs button").forEach(b => b.onclick = () => { selectTab(b.dataset.tab); window.scrollTo(0,0); });
const WIDE = window.matchMedia("(min-width: 1000px)");
function onWide(){ S.wide = WIDE.matches; if(!S.wide){ S.lancando=false; $("lancarBk").hidden=true; } selectTab(S.tab); }
if(WIDE.addEventListener) WIDE.addEventListener("change",onWide); else if(WIDE.addListener) WIDE.addListener(onWide);
onWide();
$$(".prevM").forEach(b => b.onclick=()=>{ S.month=shiftMonth(S.month,-1); render(); });
$$(".nextM").forEach(b => b.onclick=()=>{ S.month=shiftMonth(S.month,1); render(); });

/* ============ Exportar Excel ============ */
function loadXLSX(){
  if(window.XLSX) return Promise.resolve();
  return new Promise((res,rej) => { const s=document.createElement("script"); s.src="vendor/xlsx.full.min.js"; s.onload=res; s.onerror=rej; document.head.appendChild(s); });
}
$("exportBtn").onclick = async () => {
  const hint=$("exportHint"); hint.textContent="";
  try{ await loadXLSX(); }catch(e){ hint.textContent="Não foi possível carregar o gerador de Excel. Abra o app uma vez com internet e tente de novo."; return; }
  const BR='"R$" #,##0.00';
  const fmt = (ws,cols) => Object.keys(ws).forEach(a => { if(a[0]==="!") return; const c=ws[a]; if(c.t!=="n") return; const col=a.replace(/\d+/g,""); if(cols.includes(col)) c.z=BR; if(col==="Z") c.z="0%"; });
  const list = lancMes().slice().reverse();
  const rows = [["Data","Tipo","Valor (R$)","Descrição","Projeto","Categoria","Pagamento","Lançado por"]];
  list.forEach(d => rows.push([dataBR(d.data), d.tipo==="entrada"?"Entrada":"Saída", d.valor!=null?(d.tipo==="entrada"?1:-1)*d.valor/100:null, d.descricao||"", projNome(projById(d.projetoId))||"Oficina", d.categoria||"", d.metodo||"", d.autor||""]));
  const ws = XLSX.utils.aoa_to_sheet(rows); ws["!cols"]=[{wch:11},{wch:9},{wch:13},{wch:30},{wch:28},{wch:18},{wch:14},{wch:14}];
  ws["!autofilter"]={ref:"A1:H"+rows.length}; fmt(ws,["C"]);
  const ent=list.filter(d=>d.tipo==="entrada").reduce((s,d)=>s+(d.valor||0),0)/100, sai=list.filter(d=>d.tipo==="saida").reduce((s,d)=>s+(d.valor||0),0)/100;
  const res=[["Resumo de "+monthName(S.month)],[],["Entrou",ent],["Saiu",sai],["Saldo",ent-sai],[],["Gastos por categoria","Total (R$)"]];
  groupBy(list.filter(d=>d.tipo==="saida"),"categoria","Sem categoria").forEach(([k,v])=>res.push([k,v/100]));
  const ws2=XLSX.utils.aoa_to_sheet(res); ws2["!cols"]=[{wch:26},{wch:14}]; fmt(ws2,["B"]);
  const pr=[["Cliente","O que é","Situação","Entrega","Valor fechado","Recebido","Falta receber","Gastos","Lucro previsto"]];
  alive("proj").sort((a,b)=>(a.cliente||"").localeCompare(b.cliente||"","pt-BR")).forEach(p=>{ const c=contas(p); pr.push([p.cliente,p.titulo,p.status,dataBR(p.entrega),c.valor/100,c.rec/100,c.falta/100,c.gas/100,c.lucro/100]); });
  const ws3=XLSX.utils.aoa_to_sheet(pr); ws3["!cols"]=[{wch:20},{wch:26},{wch:11},{wch:11},{wch:14},{wch:14},{wch:14},{wch:14},{wch:14}]; fmt(ws3,["E","F","G","H","I"]);
  ws3["!autofilter"]={ref:"A1:I"+pr.length};
  const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,"Lançamentos"); XLSX.utils.book_append_sheet(wb,ws2,"Resumo"); XLSX.utils.book_append_sheet(wb,ws3,"Projetos");
  XLSX.writeFile(wb,"marcenaria-"+S.month+".xlsx");
  toast("Planilha gerada");
};

/* ============ Início ============ */
if("serviceWorker" in navigator){ window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(()=>{})); }
renderLists(); renderAccount(); render();
if(HAS_SYNC){
  if(S.session) sync();
  else silentLogin().then(ok => { if(ok){ renderAccount(); sync(); } else showLogin(""); });
}else{
  showBanner("Sincronização ainda não configurada: por enquanto os dados ficam só neste aparelho.");
}
})();
