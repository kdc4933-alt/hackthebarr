"use strict";
/* ===== SUPABASE 설정 (비워두면 로컬 랭킹만 사용) =====
   anon(public) 키만 넣으세요. service_role 키는 절대 넣지 마세요! */
const SUPABASE_URL = "";      // 예: https://abcdxyz.supabase.co
const SUPABASE_ANON_KEY = ""; // 예: eyJhbGciOi...
const USE_SB = !!(SUPABASE_URL && SUPABASE_ANON_KEY);

const ADMIN_PIN = "7391"; // 랭킹 삭제용 관리자 PIN (꼭 바꾸세요!)
const STAGE_SEC = [40, 40, 90, 50, 80]; // 구역별 목표 시간(초), 합계 300
const LATE_PENALTY = 30;
const TOTAL_SEC = 300, KEY = "htb_state_v1", RANK_KEY = "htb_rank_v1";
const STAGES = [
 {t:"THE FIRST KEY", d:"EASY", desc:"규칙을 찾아 빈칸을 채우세요.", body:"2 - 4 - 6 - 8 - ?", h:["숫자 사이의 간격을 확인하라.","매번 같은 숫자만큼 증가한다."], a:"10"},
 {t:"THE SECRET MESSAGE", d:"EASY", desc:"알파벳이 한 칸씩 앞으로 이동한 상태입니다. 원래 단어를 찾으세요.", body:"DBU", h:["알파벳 순서를 생각해 봐.","각 문자를 한 칸씩 뒤로 이동시켜."], a:"CAT"},
 {t:"THE HIDDEN CODE", d:"NORMAL", desc:"3자리 비밀번호를 추리하세요. (앞자리가 0일 수 있음)",
  body:null, clues:[["682","한 숫자가 맞고 위치도 맞다"],["614","한 숫자가 맞지만 위치는 틀리다"],["206","두 숫자가 맞지만 위치는 모두 틀리다"],["738","맞는 숫자가 하나도 없다"],["780","한 숫자가 맞지만 위치는 틀리다"]],
  h:["738을 통해 제외할 숫자를 찾아라.","숫자가 들어갈 수 있는 위치를 하나씩 확인하라."], a:"042"},
 {t:"CORRUPTED DATA", d:"NORMAL", desc:"A=1, B=2, C=3 입니다. 물음표에 들어갈 값은?", body:"1A  2B  3C  4?", h:["숫자와 알파벳이 연결돼 있어.","네 번째 알파벳을 찾아봐."], a:"4D"},
 {t:"THE FINAL PASSWORD", d:"HARD", desc:"이전 구역의 정답: 10 / CAT / 042 / 4D\n네 개의 단서를 조합해 최종 비밀번호를 완성하라.", body:"10 / CAT / 042 / 4D → ??????", h:["지금까지 얻은 정보는 모두 필요하다.","각 정답에서 숫자만 추출해 보자."], a:"100424"}
];
const CLEAR_LOG = ["첫 번째 방화벽 해제 완료", "암호화된 메시지 복호화 성공", "내부 시스템 접근 코드 확보", "손상된 데이터 복구 완료", "마스터 키 일치. 서버 잠금 해제"];
const $ = id => document.getElementById(id);
let S = null, tick = null, busy = false, ADMIN = false, adminPin = "";

const fresh = nick => ({nick, start:Date.now(), stage:0, wrong:0, hints:0, score:0, used:[[0,0],[0,0],[0,0],[0,0],[0,0]], over:false, stageStart:Date.now(), late:[0,0,0,0,0]});
const save = () => { try{ localStorage.setItem(KEY, JSON.stringify(S)); }catch(e){} };
const clearSave = () => { try{ localStorage.removeItem(KEY); }catch(e){} };
const load = () => { try{ return JSON.parse(localStorage.getItem(KEY)); }catch(e){ return null; } };
const pad = n => String(n).padStart(2,"0");
const fmt = s => pad(Math.floor(s/60)) + ":" + pad(s%60);
const remain = () => Math.max(0, TOTAL_SEC - Math.floor((Date.now()-S.start)/1000));

function show(name){
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  $("screen-"+name).classList.add("active");
  window.scrollTo(0,0);
}
document.querySelectorAll("[data-go]").forEach(b => b.onclick = () => show(b.dataset.go));

/* ----- intro typing ----- */
(function typeIntro(){
  const txt = "5개의 보안 구역을 통과하고 비밀 서버에서 탈출하라.", el = $("intro"); let i = 0;
  const id = setInterval(() => { el.textContent = txt.slice(0, ++i); if(i >= txt.length) clearInterval(id); }, 55);
})();

/* ----- effects ----- */
function fx(type, text, ms, cb, sub){
  const f = $("fx"); f.className = type; f.textContent = text;
  if(sub){ const s = document.createElement("small"); s.className = "fxsub"; s.textContent = sub; f.appendChild(s); }
  setTimeout(() => { f.className = ""; f.textContent = ""; cb && cb(); }, ms);
}

/* ----- menu ----- */
$("btn-start").onclick = async () => {
  const old = load();
  if(old && !old.over && Date.now() - old.start < TOTAL_SEC*1000 && await dlg("진행 중인 게임이 있습니다.\n이어서 하시겠습니까?\n(CANCEL을 누르면 새 게임)")){
    S = old; return enterGame();
  }
  clearSave(); show("nick"); $("nick").focus();
};
$("btn-about").onclick = () => show("about");
$("btn-rank").onclick = () => openRank();
$("btn-nick-ok").onclick = startNew;
$("nick").addEventListener("keydown", e => { if(e.key === "Enter") startNew(); });
function startNew(){
  const n = $("nick").value.trim();
  if(!n){ $("nick-err").textContent = "ACCESS DENIED: 닉네임을 입력하세요."; return; }
  $("nick-err").textContent = "";
  S = fresh(n); runBoot(n, () => { S.start = Date.now(); S.stageStart = S.start; save(); enterGame(); });
}

/* ----- 부팅 로그 ----- */
let bootT = null;
function runBoot(nick, done){
  show("boot");
  const box = $("boot-log"); box.textContent = "";
  const lines = ["> INITIALIZING HACK_TOOL v1.0 ...", "> TARGET : SECRET_SERVER [LOCKED]", "> BYPASSING PROXY ........ OK", "> SCANNING FIREWALL ...... 5 LAYERS", "> TRACE TIMER ............ 05:00",
    "> AGENT : " + nick, "", "> 서버에 잠입한다. 들키기 전에 탈출하라..."];
  let i = 0, fin = false;
  const end = () => { if(fin) return; fin = true; clearTimeout(bootT); done(); };
  $("btn-skip").onclick = end;
  (function next(){
    if(i >= lines.length){ bootT = setTimeout(end, 700); return; }
    box.textContent += (i ? "\n" : "") + lines[i++];
    bootT = setTimeout(next, 380);
  })();
}

/* ----- game ----- */
function enterGame(){
  S.late = S.late || [0,0,0,0,0]; S.stageStart = S.stageStart || S.start;
  show("game"); renderStage();
  clearInterval(tick); tick = setInterval(onTick, 250); onTick();
}
function onTick(){
  if(!S) return;
  const r = remain(); $("hud-time").textContent = fmt(r);
  $("hud-time").classList.toggle("low", r <= 30);
  if(S.stage < 5){
    const left = Math.max(0, STAGE_SEC[S.stage] - Math.floor((Date.now() - S.stageStart)/1000));
    if(left === 0 && !busy && !S.late[S.stage]){ S.late[S.stage] = 1; S.score = Math.max(0, S.score - LATE_PENALTY); updateHud(); save(); }
    updStage(left);
  }
  if(r <= 0) timeUp();
}
function updStage(left){
  if(left === undefined) left = Math.max(0, STAGE_SEC[S.stage] - Math.floor((Date.now() - S.stageStart)/1000));
  const late = !!S.late[S.stage];
  $("st-time").textContent = fmt(left);
  $("st-label").textContent = late ? "목표 시간 초과 −" + LATE_PENALTY : "STAGE TIME";
  $("st-time").parentNode.classList.toggle("late", late);
}
function renderStage(){
  const st = STAGES[S.stage], u = S.used[S.stage];
  $("stage-no").textContent = `STAGE ${pad(S.stage+1)} / 05`;
  $("stage-title").textContent = st.t;
  $("stage-diff").textContent = st.d;
  $("q-desc").textContent = st.desc;
  const body = $("q-body");
  if(st.clues){ body.innerHTML = st.clues.map(c => `<div class="clue"><span>${c[0]}</span><span style="font-size:13px;color:#9fe">${c[1]}</span></div>`).join(""); body.style.fontSize = "17px"; }
  else { body.textContent = st.body; body.style.fontSize = ""; }
  $("hint-box").innerHTML = "";
  [0,1].forEach(i => { if(u[i]) addHintBox(i); $("hint"+(i+1)).disabled = !!u[i]; });
  $("answer").value = ""; $("answer").inputMode = (S.stage === 0 || S.stage === 2 || S.stage === 4) ? "numeric" : "text";
  updateHud();
}
function addHintBox(i){
  const d = document.createElement("div"); d.textContent = `HINT ${i+1}: ${STAGES[S.stage].h[i]}`; $("hint-box").appendChild(d);
}
function updateHud(){
  $("hud-score").textContent = Math.max(0, S.score);
  $("hud-wrong").textContent = S.wrong;
  $("bar-fill").style.width = (S.stage/5*100) + "%";
}
[0,1].forEach(i => $("hint"+(i+1)).onclick = () => {
  if(S.used[S.stage][i]) return;           // 중복 사용 방지
  S.used[S.stage][i] = 1; S.hints++; S.score = Math.max(0, S.score-15);
  addHintBox(i); $("hint"+(i+1)).disabled = true; updateHud(); save();
});
$("btn-submit").onclick = submit;
$("answer").addEventListener("keydown", e => { if(e.key === "Enter") submit(); });

function submit(){
  if(busy || !S) return;
  const v = $("answer").value.replace(/\s/g,"").toUpperCase();
  if(!v) return;
  if(remain() <= 0) return timeUp();
  if(v === STAGES[S.stage].a){            // 문자열 비교 (042 보존)
    busy = true;
    const noHint = !S.used[S.stage][0] && !S.used[S.stage][1];
    S.score += 100 + (noHint ? 50 : 0);
    S.stage++; save();
    fx("ok", "ACCESS GRANTED", 1500, () => {
      busy = false;
      if(S.stage >= 5) return win();
      S.stageStart = Date.now(); save();
      renderStage(); updStage();
    }, "> [" + S.stage + "/5] " + CLEAR_LOG[S.stage-1]);
  } else {
    busy = true; S.wrong++; S.score = Math.max(0, S.score-10); updateHud(); save();
    fx("no", "ACCESS DENIED", 700, () => { busy = false; $("answer").value = ""; $("answer").focus(); });
  }
}

/* ----- score / grade ----- */
function grade(s){
  if(s >= 900) return ["S","LEGENDARY HACKER"];
  if(s >= 750) return ["A","ELITE HACKER"];
  if(s >= 550) return ["B","SKILLED HACKER"];
  if(s >= 300) return ["C","ROOKIE HACKER"];
  return ["F","BEGINNER"];
}
let RES = null;
function win(){
  clearInterval(tick);
  const left = remain(), bonus = Math.floor(left/TOTAL_SEC*250);
  const total = Math.min(1000, Math.max(0, S.score + bonus));
  const used = TOTAL_SEC - left, g = grade(total);
  RES = {nick:S.nick, score:total, grade:g[0], title:g[1], time:used, hints:S.hints, wrong:S.wrong, date:new Date().toLocaleDateString("ko-KR")};
  S.over = true; clearSave();
  $("win-info").innerHTML = [
    ["PLAYER",RES.nick],["SCORE",total+" / 1000"],["RANK",`${g[0]} · ${g[1]}`],["ESCAPE TIME",fmt(used)],["HINTS USED",RES.hints],["WRONG TRIES",RES.wrong]
  ].map(r => `<div><span>${r[0]}</span><b></b></div>`).join("");
  [...$("win-info").querySelectorAll("b")].forEach((b,i) => b.textContent = [RES.nick,total+" / 1000",`${g[0]} · ${g[1]}`,fmt(used),RES.hints,RES.wrong][i]);
  $("save-msg").textContent = "랭킹 등록 중...";
  addRank(RES).then(ok => $("save-msg").textContent = ok);
  show("win");
}
function timeUp(){
  clearInterval(tick); S.over = true; clearSave();
  $("fail-info").innerHTML = `<p>도달 구역: STAGE ${pad(Math.min(S.stage+1,5))}</p><p>오답: ${S.wrong}회 · 힌트: ${S.hints}회</p>`;
  show("fail");
}
$("btn-quit").onclick = async () => {
  if(await dlg("정말 임무를 중단할까요?\n진행 상황이 사라집니다.")){ clearInterval(tick); clearSave(); S = null; show("main"); }
};
const again = () => { clearSave(); show("nick"); $("nick").focus(); };
$("btn-fail-again").onclick = again; $("btn-win-again").onclick = again;
$("btn-win-rank").onclick = openRank;

/* ----- certificate ----- */
$("btn-cert").onclick = () => {
  $("c-name").textContent = RES.nick; $("c-grade").textContent = `GRADE ${RES.grade} · ${RES.title}`;
  $("c-score").textContent = RES.score + " / 1000"; $("c-time").textContent = fmt(RES.time); $("c-date").textContent = RES.date;
  show("cert");
};
$("btn-dl").onclick = () => {
  if(typeof html2canvas === "undefined"){ dlg("html2canvas를 불러오지 못했습니다. 인터넷 연결을 확인하세요.",{cancel:false}); return; }
  html2canvas($("cert"), {backgroundColor:"#000", scale:2}).then(c => {
    const a = document.createElement("a"); a.href = c.toDataURL("image/png"); a.download = `HACK_THE_BAR_${RES.nick}.png`;
    document.body.appendChild(a); a.click(); a.remove();
  }).catch(() => dlg("이미지 저장에 실패했습니다. 스크린샷을 이용해 주세요.",{cancel:false}));
};

/* ----- ranking ----- */
const sortRank = a => a.sort((x,y) => y.score - x.score || x.time - y.time);
const localRank = () => { try{ return JSON.parse(localStorage.getItem(RANK_KEY)) || []; }catch(e){ return []; } };
async function addRank(r){
  const rec = {nick:r.nick, score:r.score, grade:r.grade, time:r.time};
  try{ const l = localRank(); l.push(rec); localStorage.setItem(RANK_KEY, JSON.stringify(sortRank(l).slice(0,50))); }catch(e){}
  if(!USE_SB) return "이 기기의 로컬 랭킹에 저장되었습니다.";
  try{
    const res = await fetch(SUPABASE_URL + "/rest/v1/rankings", {method:"POST",
      headers:{apikey:SUPABASE_ANON_KEY, Authorization:"Bearer "+SUPABASE_ANON_KEY, "Content-Type":"application/json", Prefer:"return=minimal"},
      body: JSON.stringify(rec)});
    return res.ok ? "온라인 랭킹에 등록되었습니다!" : "온라인 등록 실패 (로컬에는 저장됨)";
  }catch(e){ return "네트워크 오류 (로컬에는 저장됨)"; }
}
async function openRank(keep){
  if(keep !== true){ ADMIN = false; adminPin = ""; }
  $("btn-admin").style.display = ADMIN ? "none" : "";
  $("btn-clear").style.display = "none";
  show("rank"); const box = $("rank-list"); box.textContent = "LOADING...";
  let list = null, local = false;
  if(USE_SB){
    try{
      const res = await fetch(SUPABASE_URL + "/rest/v1/rankings?select=id,nick,score,grade,time&order=score.desc,time.asc&limit=10",
        {headers:{apikey:SUPABASE_ANON_KEY, Authorization:"Bearer "+SUPABASE_ANON_KEY}});
      if(res.ok){ list = await res.json(); $("rank-src").textContent = "ONLINE RANKING"; }
    }catch(e){}
  }
  if(!list){ local = true; list = sortRank(localRank()).slice(0,10); $("rank-src").textContent = "LOCAL RANKING (이 기기 기록)"; }
  box.innerHTML = '<div class="row head"><span>#</span><span>NICK</span><span>SCORE</span><span>GR</span><span>TIME</span></div>';
  const adm = ADMIN;
  $("btn-clear").style.display = (ADMIN && local) ? "" : "none";
  if(adm){ box.firstChild.classList.add("adm"); box.firstChild.appendChild(document.createElement("span")); }
  if(!list.length){ box.innerHTML += "<p class='muted'>아직 기록이 없습니다. 첫 번째 해커가 되어 보세요!</p>"; return; }
  list.forEach((r,i) => {
    const d = document.createElement("div"); d.className = "row";
    [i+1, r.nick, r.score, r.grade, fmt(r.time)].forEach((v,j) => { const s = document.createElement("span"); if(j===1) s.className = "nm"; s.textContent = v; d.appendChild(s); });
    if(adm){
      d.classList.add("adm");
      const x = document.createElement("button"); x.className = "x"; x.textContent = "✕";
      x.onclick = async () => {
        if(!await dlg(r.nick + " 기록을 삭제할까요?")) return;
        if(local){
          const l = localRank(); const k = l.findIndex(q => q.nick === r.nick && q.score === r.score && q.time === r.time);
          if(k >= 0) l.splice(k,1);
          try{ localStorage.setItem(RANK_KEY, JSON.stringify(l)); }catch(e){}
        } else {
          try{ const ok = await rpc("admin_delete", {p_pin:adminPin, p_id:r.id}); if(ok !== true) await dlg("삭제 실패: PIN이 틀렸거나 권한이 없습니다.", {cancel:false}); }
          catch(e){ await dlg("네트워크 오류로 삭제하지 못했습니다.", {cancel:false}); }
        }
        openRank(true);
      };
      d.appendChild(x);
    }
    box.appendChild(d);
  });
}

/* ----- 새로고침 복구 ----- */
(function restore(){
  const old = load();
  if(old && !old.over){
    if(Date.now() - old.start < TOTAL_SEC*1000){ S = old; enterGame(); }
    else clearSave();
  }
})();

/* ----- matrix rain (배경 장식) ----- */
(function rain(){
  const c = document.getElementById("rain"); if(!c) return;
  if(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const x = c.getContext("2d"), ch = "01ABCDEF{}[]<>/#$%&*=+".split(""), fs = 16; let cols, drops;
  function size(){ c.width = innerWidth; c.height = innerHeight; cols = Math.ceil(c.width/fs); drops = Array.from({length:cols}, () => Math.random()*-40); }
  size(); addEventListener("resize", size);
  setInterval(() => {
    x.fillStyle = "rgba(0,0,0,.12)"; x.fillRect(0,0,c.width,c.height);
    x.fillStyle = "#39ff14"; x.font = fs + "px monospace";
    drops.forEach((y,i) => {
      x.fillText(ch[Math.floor(Math.random()*ch.length)], i*fs, y*fs);
      drops[i] = (y*fs > c.height && Math.random() > .975) ? 0 : y + 1;
    });
  }, 60);
})();

/* ----- 팝업 (alert/confirm/prompt 대체: 어디서든 작동) ----- */
function dlg(msg, o){
  o = o || {};
  return new Promise(res => {
    const m = $("modal"), inp = $("m-in");
    $("m-msg").textContent = msg;
    inp.style.display = o.input ? "" : "none"; inp.value = "";
    $("m-cancel").style.display = o.cancel === false ? "none" : "";
    m.classList.add("on"); if(o.input) setTimeout(() => inp.focus(), 50);
    const done = v => { m.classList.remove("on"); $("m-ok").onclick = $("m-cancel").onclick = null; inp.onkeydown = null; res(v); };
    $("m-ok").onclick = () => done(o.input ? inp.value : true);
    $("m-cancel").onclick = () => done(o.input ? null : false);
    inp.onkeydown = e => { if(e.key === "Enter") done(inp.value); };
  });
}

/* ----- 관리자: PIN 입력 후 개별 삭제(✕) ----- */
async function rpc(fn, args){
  const res = await fetch(SUPABASE_URL + "/rest/v1/rpc/" + fn, {method:"POST",
    headers:{apikey:SUPABASE_ANON_KEY, Authorization:"Bearer "+SUPABASE_ANON_KEY, "Content-Type":"application/json"},
    body: JSON.stringify(args)});
  if(!res.ok) throw new Error(res.status);
  return res.json();
}
$("btn-admin").onclick = async () => {
  const pin = await dlg("관리자 PIN을 입력하세요", {input:true});
  if(pin === null) return;
  let ok = false;
  if(USE_SB){   // 온라인 모드: PIN은 서버(Supabase)에서만 검증. 코드에 PIN이 없음
    try{ ok = (await rpc("admin_check", {p_pin:pin})) === true; }
    catch(e){ await dlg("서버에 연결하지 못했습니다.", {cancel:false}); return; }
  } else ok = (pin === ADMIN_PIN);
  if(!ok){ await dlg("PIN이 틀렸습니다.", {cancel:false}); return; }
  ADMIN = true; adminPin = pin; openRank(true);
};
$("btn-clear").onclick = async () => {
  if(!ADMIN) return;
  if(!await dlg("이 기기의 로컬 랭킹을 모두 삭제할까요?")) return;
  try{ localStorage.removeItem(RANK_KEY); }catch(e){}
  openRank(true);
};
