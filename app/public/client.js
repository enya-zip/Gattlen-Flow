import{setupLeaderboard}from"./leaderboard.js";
const $=id=>document.getElementById(id);
const strings={
 connected:"Live gespeichert",connecting:"Verbinden …",offline:"Verbindung unterbrochen",
 ready:"Tippe auf eine blaue Leitung zum Drehen.",complete:"Alles verbunden. Jetzt Energie starten!",
 missing:"Noch nicht alle Gebäude und Technik-Bausteine sind verbunden.",open:"Im grünen Netz gibt es noch offene Leitungsenden.",
 waiting:"Drück auf «Spielen». Du hast 1:30 Minuten.",over:"Zeit um! Drück auf «Nochmal spielen».",solved:"Das Dorf leuchtet! Das nächste Level kommt …",
 spectator:"Du schaust zu. Öffne das Spiel ohne Raum-Link für deine eigene Runde.",
 fixed:"Dieser Baustein bleibt fest.",noHint:"Alle richtigen Bausteine stehen schon. Prüfe die offenen Enden.",
 errors:{invalid_action:"Diese Aktion ist gerade nicht möglich.",no_undo:"Noch keine Drehung zum Zurücknehmen.",already_won:"Dieses Level ist gelöst.",invalid_level:"Dieses Level gibt es nicht."},
 kinds:{solar:"Solardach",house:"Haus",pipe:"Leitung",pump:"Wärmepumpe",fan:"Lüftung",battery:"Speicher",tree:"Baum"},
 levels:["Der erste Funke","Um die Ecke","Zwei Häuser, ein Netz","Wärme fürs Quartier","Clever kombiniert","Die grosse Verbindung","Frische Luft","Alles im Fluss","Energie auf Vorrat","Ein Dorf voller Leben","Das Wallis verbindet","Mit Herz für Technik"],
 goals:["Verbinde Sonne und Haus.","Finde den Weg um die Ecke.","Versorge beide Häuser.","Verbinde Häuser und Wärmepumpe.","Bring Wärme ins Quartier.","Schliesse das ganze Netz.","Bring frische Luft ins Dorf.","Verbinde alle Technik-Bausteine.","Nimm den Speicher ins Netz.","Versorge das ganze Dorf.","Eine Lösung für alle.","Bring das Wallis zum Leuchten."],
 places:["Visp","Brig","Naters","Ausserberg","Gampel","Leuk","Raron","Visperterminen","Bürchen","Saas-Fee","Zermatt","Oberwallis"]
};
function read(key,fallback){try{const s=localStorage.getItem("gattlen-flow:"+key);return s?JSON.parse(s):fallback;}catch{return fallback;}}
function save(key,value){try{localStorage.setItem("gattlen-flow:"+key,JSON.stringify(value));}catch{}}
const params=new URLSearchParams(location.search);
const id=read("player",null)||crypto.randomUUID();save("player",id);
let room=read("room",null)||"flow-"+crypto.randomUUID().replaceAll("-","").slice(0,24);save("room",room);
if(params.has("room")&&/^[A-Za-z0-9_-]{1,64}$/.test(params.get("room")))room=params.get("room");
const identity=params.get("spectator")==="1"?crypto.randomUUID():id;
// Ohne eigenen Spielserver (z. B. GitHub Pages) läuft der Spielraum direkt im Browser, siehe local-room.js.
const LOCAL=location.hostname.endsWith("github.io")||params.get("local")==="1";

// ── Spielprinzip ─────────────────────────────────────────────────────────
// Eine Runde dauert 1:30 Minuten. Die Levels kommen nacheinander, nach Level 12
// geht es mit neu gemischten Varianten der schweren Levels weiter. Für alle gleich.
// Gezählt werden die geschafften Levels; bei Gleichstand zählen weniger Züge.
// Jeder Tipp zieht 10 Sekunden von der Uhr ab.
const RUN_MS=90000,HINT_PENALTY=10000,NEXT_DELAY=650;
function levelFor(n){return n<=12?{level:n,seed:1,mode:"campaign"}:{level:7+(n-13)%6,seed:n,mode:"challenge"};}
const freshRun=()=>({active:false,over:false,start:0,levels:0,moves:0,hints:0,index:0,id:0,roundMoves:0,roundHints:0,solvedRound:-1});
let run=freshRun(),runCounter=0,lastRun=null,clockTimer=0,nextTimer=0;
let best=read("best-run",null);

let pendingConfig=null,view=null,lastMessage=null,socket=null,retry=0,retryTimer=null,connected=false,toastTimer=null,round=0;
let settings=read("settings",{sound:false,reduced:false,contrast:false,large:false});
const images={solar:"solar",house:"house",pump:"pump",fan:"fan",battery:"battery",tree:"tree"};
const soundSvg=on=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/>'+(on?'<path d="M17 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/>':'<path d="m17 9 5 6m0-6-5 6"/>')+'</svg>';
const music=new Audio("assets/music.mp3");music.loop=true;music.volume=.22;music.preload="none";
const clickAudio=new Audio("assets/rotate.mp3");clickAudio.volume=.28;clickAudio.preload="none";
const winAudio=new Audio("assets/win.mp3");winAudio.volume=.35;winAudio.preload="none";
function sfx(which){if(!settings.sound)return;const audio=which==="win"?winAudio:clickAudio;audio.currentTime=0;audio.play().catch(()=>{});}
function applySettings(){document.body.classList.toggle("reduce-motion",settings.reduced);document.body.classList.toggle("contrast",settings.contrast);document.body.classList.toggle("large-text",settings.large);$("sound").innerHTML=soundSvg(settings.sound);$("sound").setAttribute("aria-label",settings.sound?"Ton ausschalten":"Ton einschalten");$("sound").title=settings.sound?"Ton ausschalten":"Ton einschalten";$("reduced").checked=settings.reduced;$("contrast").checked=settings.contrast;$("large-text").checked=settings.large;if(!settings.sound)music.pause();save("settings",settings);}
applySettings();
$("sound").onclick=()=>{settings.sound=!settings.sound;applySettings();if(settings.sound)music.play().catch(()=>notify("Tippe nochmals auf Ton, um die Musik zu starten."));};
for(const [el,key]of[["reduced","reduced"],["contrast","contrast"],["large-text","large"]])$(el).onchange=()=>{settings[key]=$(el).checked;applySettings();};
function notify(text){$("toast").textContent=text;$("toast").classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.remove("show"),2400);}
function showDialog(id){const d=$(id);if(!d.open)d.showModal();}
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>b.closest("dialog").close());
document.querySelectorAll("dialog:not(#intro-dialog):not(#win-dialog)").forEach(d=>d.addEventListener("click",e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}}));
$("help").onclick=()=>showDialog("help-dialog");
function send(msg){if(socket?.readyState===WebSocket.OPEN){socket.send(JSON.stringify(msg));return true;}notify("Die Verbindung wird wiederhergestellt.");return false;}
const canPlay=()=>connected&&view?.yourTurn&&run.active&&run.start>0&&!view.won;
function action(a){if(!canPlay())return;send({type:"action",action:a});}
function setConnection(on){connected=on;$("connection").className=on?"live":"";$("connection").innerHTML="<i></i>";$("connection").append(document.createTextNode(on?(LOCAL?"Auf diesem Gerät gespeichert":strings.connected):strings.connecting));if(!on){for(const e of[$("power"),$("undo"),$("restart"),$("hint")])e.disabled=true;}}
function requestLevel(config){if(!connected)return notify("Einen Moment, die Verbindung wird hergestellt.");pendingConfig=config;round++;run.roundMoves=0;run.roundHints=0;document.querySelector(".gamepanel").classList.remove("energizing");send({type:"reset"});}

// ── Uhr ──────────────────────────────────────────────────────────────────
const clockText=ms=>{const s=Math.max(0,Math.ceil(ms/1000));return Math.floor(s/60)+":"+String(s%60).padStart(2,"0");};
function remaining(){if(!run.start)return RUN_MS;return RUN_MS-(performance.now()-run.start)-run.hints*HINT_PENALTY;}
function tick(){
 clearTimeout(clockTimer);
 const left=run.active?remaining():run.over?0:RUN_MS;
 $("time").textContent=clockText(left);
 $("time").classList.toggle("low",run.active&&left<=10000);
 $("progress").style.width=Math.max(0,left/RUN_MS*100)+"%";
 $("run-levels").textContent=run.levels;
 $("progress-text").textContent=run.active?(run.start?"Noch "+clockText(left)+" · "+run.levels+(run.levels===1?" Level":" Levels")+" geschafft":"Gleich geht's los …"):run.over?"Zeit um · "+run.levels+(run.levels===1?" Level":" Levels")+" geschafft":"1:30 Minuten. So viele Levels wie möglich.";
 if(run.active&&run.start&&left<=0)return endRun();
 if(run.active)clockTimer=setTimeout(tick,100);
}
function startRun(){
 if(!connected)return notify("Einen Moment, die Verbindung wird hergestellt.");
 clearTimeout(nextTimer);
 run={...freshRun(),active:true,index:1,id:++runCounter};
 for(const d of["intro-dialog","win-dialog","board-dialog"])if($(d).open)$(d).close();
 if(settings.sound)music.play().catch(()=>{});
 requestLevel(levelFor(1));tick();setPower();
 if(matchMedia("(max-width:760px)").matches)document.querySelector(".gamepanel").scrollIntoView({behavior:settings.reduced?"auto":"smooth",block:"start"});
}
function endRun(){
 if(!run.active)return;
 clearTimeout(nextTimer);clearTimeout(clockTimer);
 run.active=false;run.over=true;
 const result={levels:run.levels,moves:run.moves,hints:run.hints};
 const newBest=result.levels>0&&(!best||result.levels>best.levels||(result.levels===best.levels&&result.moves<best.moves));
 if(newBest){best=result;save("best-run",best);updateRecord();}
 lastRun=result.levels>0?{id:"run-"+Date.now()+"-"+run.id,...result}:null;
 tick();setPower();if(lastMessage&&view?.initialized)render(lastMessage);
 showResult(result,newBest);
}
function showResult(r,newBest){
 $("win-title").innerHTML=r.levels===0?"Knapp<br>verpasst!":r.levels+(r.levels===1?" Level":" Levels")+"<br>geschafft!";
 $("win-description").textContent=r.levels===0?"Noch kein Level in 1:30 Minuten. Versuch's gleich nochmal!":newBest?"Neuer persönlicher Rekord!":best?"Dein Rekord: "+best.levels+(best.levels===1?" Level":" Levels")+".":"";
 $("result-levels").textContent=r.levels;$("result-moves").textContent=r.moves;$("result-hints").textContent=r.hints;
 $("win-board").hidden=!lastRun;$("share-status").textContent="";$("share-fallback").hidden=true;
 showDialog("win-dialog");
}
function updateRecord(){$("record").textContent=best?best.levels+(best.levels===1?" Level":" Levels"):"–";}
updateRecord();

// ── Verbindung zum Spielraum ─────────────────────────────────────────────
async function connect(){
 clearTimeout(retryTimer);
 if(socket){try{socket.close();}catch{}}
 const ws=LOCAL?new (await import("./local-room.js")).LocalSocket(room):new WebSocket((location.protocol==="https:"?"wss:":"ws:")+"//"+location.host+"/ws/"+encodeURIComponent(room));socket=ws;
 ws.addEventListener("open",()=>{if(socket!==ws)return;retry=0;setConnection(true);send({type:"join",playerId:identity});});
 ws.addEventListener("message",e=>{if(socket!==ws||e.data==="__pong")return;let msg;try{msg=JSON.parse(e.data);}catch{return;}
  if(msg.type==="state"){lastMessage=msg;view=msg.view;if(!view)return;
   if(pendingConfig&&!view.initialized&&msg.status==="playing"){const config=pendingConfig;pendingConfig=null;send({type:"action",action:{type:"start",...config}});return;}
   if(!view.initialized){send({type:"action",action:{type:"start",...levelFor(1)}});return;}
   render(msg);
  }else if(msg.type==="error"){notify(strings.errors[msg.error]|| (msg.error==="spectator"?strings.spectator:msg.error==="no_hint"?strings.noHint:"Das hat gerade nicht geklappt. Bitte nochmals versuchen."));}
 });
 ws.addEventListener("close",()=>{if(socket!==ws)return;setConnection(false);retry++;$("connection").textContent=strings.offline;if(!view){$("loading-text").textContent="Die Verbindung dauert etwas länger.";$("reconnect").hidden=false;}retryTimer=setTimeout(connect,Math.min(15000,500*2**Math.min(retry,5)));});
 ws.addEventListener("error",()=>{if(socket===ws)$("connection").textContent=strings.offline;});
}
$("reconnect").onclick=connect;
setInterval(()=>{if(socket?.readyState===WebSocket.OPEN)socket.send("__ping");},25000);

// ── Spielfeld ────────────────────────────────────────────────────────────
function pathFor(mask){let p="";if(mask&1)p+="M50 50V-1";if(mask&2)p+="M50 50H101";if(mask&4)p+="M50 50V101";if(mask&8)p+="M50 50H-1";return p;}
function rotateCell(i){if(!canPlay())return;const t=view.board[i];if(t.locked)return notify(strings.fixed);sfx("click");if(navigator.vibrate&&!settings.reduced)navigator.vibrate(8);action({type:"rotate",cell:i});}
function render(msg){
 const v=view;
 if(run.active&&!pendingConfig){
  // Die Uhr startet, sobald das erste Level der Runde auf dem Bildschirm ist.
  if(!run.start&&!v.won&&v.moves===0){run.start=performance.now();tick();}
  // Züge und Tipps zählen für die ganze Runde, auch bei «Neustart» eines Levels.
  if(v.moves>run.roundMoves){run.moves+=v.moves-run.roundMoves;run.roundMoves=v.moves;}
  if(v.hints>run.roundHints){run.hints+=v.hints-run.roundHints;run.roundHints=v.hints;tick();}
  if(v.won&&run.start&&run.solvedRound!==round){
   run.solvedRound=round;run.levels++;tick();
   document.querySelector(".gamepanel").classList.add("energizing");sfx("win");if(navigator.vibrate&&!settings.reduced)navigator.vibrate([15,45,25]);
   const id=run.id;nextTimer=setTimeout(()=>{if(run.active&&run.id===id){run.index++;requestLevel(levelFor(run.index));}},settings.reduced?150:NEXT_DELAY);
  }
 }
 const playable=canPlay();
 $("loading").hidden=true;
 const oldFocus=document.activeElement?.dataset?.cell;const fragment=document.createDocumentFragment();
 for(let i=0;i<25;i++){
  const t=v.board[i],b=document.createElement("button"),lit=v.flow.lit[i];b.className="tile "+t.kind+(lit?" lit":"")+(["house","pump","fan","battery"].includes(t.kind)?" target":"")+(v.feedback!=="ready"&&v.flow.leaks.includes(i)?" bad":"")+(v.hintCell===i?" hinted":"");b.dataset.cell=i;
  b.setAttribute("aria-label",strings.kinds[t.kind]+", Zeile "+(Math.floor(i/5)+1)+", Spalte "+(i%5+1)+(t.locked?", fest":", drehen")+(lit?", mit Energie versorgt":""));b.disabled=t.locked||!playable;
  const p=pathFor(t.mask);if(p){b.innerHTML='<svg viewBox="0 0 100 100" aria-hidden="true"><path d="'+p+'" class="pipe-shadow"/><path d="'+p+'" class="pipe-base"/><path d="'+p+'" class="pipe-gloss"/>'+(lit?'<path d="'+p+'" class="flowline"/>':"")+'</svg><span class="joint"></span>';}
  if(images[t.kind]){const img=document.createElement("img");img.src="assets/"+images[t.kind]+".png";img.alt="";img.className="art";img.width=100;img.height=100;b.append(img);}
  if(t.locked&&t.kind!=="tree"){const mark=document.createElement("span");mark.className="fixedmark";mark.textContent=lit?"●":"◆";b.append(mark);}
  b.onclick=()=>rotateCell(i);fragment.append(b);
 }
 $("board").replaceChildren(fragment);
 if(oldFocus!==undefined){const b=$("board").querySelector('[data-cell="'+oldFocus+'"]');if(b&&!b.disabled)b.focus({preventScroll:true});}
 $("connected").innerHTML=v.flow.delivered+' <small>/ '+v.flow.total+"</small>";
 $("level-caption").textContent="LEVEL "+String(run.active||run.over?Math.max(1,run.index):1).padStart(2,"0");
 $("goal").textContent=strings.goals[v.level-1];
 $("location").textContent=strings.places[v.level-1]+" · "+strings.levels[v.level-1];
 $("feedback").className="feedback"+(v.flow.ready||v.won?" readyflow":v.feedback==="missing_targets"||v.feedback==="open_ends"?" error":"");
 $("feedback").textContent=!v.yourTurn?strings.spectator:run.over?strings.over:!run.active?strings.waiting:v.won?strings.solved:v.flow.ready?strings.complete:v.feedback==="missing_targets"?strings.missing:v.feedback==="open_ends"?strings.open:strings.ready;
 $("power").disabled=!playable;$("power").classList.toggle("ready",playable&&v.flow.ready);
 $("undo").disabled=!playable||!v.canUndo;$("restart").disabled=!playable;$("hint").disabled=!playable||v.flow.ready;
 if(!v.won)document.querySelector(".gamepanel").classList.remove("energizing");
 setPower();
}
// Ohne laufende Runde wird der grosse Knopf zum «Spielen»-Knopf.
function setPower(){const idle=!run.active;$("power").classList.toggle("start",idle);$("power").querySelector(".powericon").textContent=idle?"▶":"ϟ";$("power").querySelector(".powericon+span").textContent=idle?(run.over?"NOCHMAL SPIELEN":"SPIELEN"):"ENERGIE LOS!";if(idle){$("power").disabled=!connected;$("power").classList.remove("ready");}}
$("power").onclick=()=>run.active?action({type:"check"}):startRun();$("undo").onclick=()=>action({type:"undo"});$("hint").onclick=()=>action({type:"hint"});
$("restart").onclick=()=>{if(canPlay())requestLevel({level:view.level,seed:view.seed,mode:view.mode});};
$("next").onclick=startRun;
$("share").onclick=async()=>{const r=lastRun||{levels:run.levels},u=new URL(location.pathname.replace(/[^/]*$/,""),location.origin);
 const text="Ich habe bei Gattlen Flow "+r.levels+(r.levels===1?" Level":" Levels")+" in 1:30 Minuten geschafft. Schaffst du mehr?";
 try{if(navigator.share){await navigator.share({title:"Gattlen Flow",text,url:u.href});$("share-status").textContent="Geteilt.";}else{await navigator.clipboard.writeText(text+" "+u.href);$("share-status").textContent="Text und Link kopiert. Jetzt an deine Freunde schicken."}}catch(e){if(e.name==="AbortError")return;const input=$("share-fallback");input.hidden=false;input.value=u.href;input.select();$("share-status").textContent="Hier kannst du den Link kopieren.";}};
document.addEventListener("keydown",e=>{if(e.code==="Escape")return;if(e.code==="KeyH"&&!document.querySelector("dialog[open]"))showDialog("help-dialog");});
if(params.get("debug")==="1"){const el=$("debug");el.hidden=false;let last=performance.now(),count=0;function frame(now){count++;if(now-last>=1000){el.textContent="FPS "+Math.round(count*1000/(now-last))+" · 25 tiles · SVG · "+(connected?"online":"offline");last=now;count=0;}requestAnimationFrame(frame);}requestAnimationFrame(frame);}
document.addEventListener("visibilitychange",()=>{if(document.hidden)music.pause();else if(settings.sound)music.play().catch(()=>{});});
setupLeaderboard({getRun:()=>lastRun,onContinue:startRun});
// Startbildschirm: zuerst die Anleitung, die Runde (und die Uhr) beginnt erst mit «Spielen».
$("intro-dialog").addEventListener("cancel",e=>e.preventDefault());
$("win-dialog").addEventListener("cancel",e=>e.preventDefault());
$("play").onclick=startRun;
showDialog("intro-dialog");tick();
connect();
