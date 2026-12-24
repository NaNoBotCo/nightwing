import {ritual} from "./ritual.mjs"
import {decide,limit} from './mind.mjs'
const $=id=>document.getElementById(id),stage=$('stage')
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const button=(text,action,cls='text')=>'<button class="'+cls+'" data-a="'+action+'">'+esc(text)+'</button>'
for(let i=0;i<95;i++)$('stars').insertAdjacentHTML('beforeend','<i style="left:'+Math.random()*100+'%;top:'+Math.random()*100+'%;opacity:'+Math.random()+'"></i>')
let history=[],turns=[],current,rev=0,engine,mode,loading,remote=false,busy=false
function view(body,kind='play'){
 document.body.className=kind
 $('turns').innerHTML=Array.from({length:25},(_,i)=>'<circle transform="rotate('+i*14.4+' 200 126)" cx="200" cy="17" r="'+(i<history.length?3.8:2.3)+'" fill="'+(i<history.length?'#ffe397':'#54787e')+'"/>').join('')
 stage.innerHTML='<section>'+body+'</section>';window.scrollTo(0,0)
}
function home(){
 rev++;busy=false;history=[];turns=[];current=null
 view('<small>One guess · 25 questions</small><h1>Think of a secret.</h1><p>An object, a strange memory, a thought with no name. Keep it to yourself.</p>'+button('Wake the moth','start','primary')+'<p class="note">'+(remote?'Your answers go to the model configured on this server.':engine?'The model is awake on this device.':'On-device AI · Requires WebGPU and a large first download. You’ll choose before it starts.')+'</p>'+button('Play in a chat · no download','chat'),'')
}
function dialog(html){$('info').innerHTML=html;$('modal').showModal()}
$('reset').onclick=()=>history.length||busy?dialog('<p>Forget this round?</p>'+button('Start over','home')):home()
$('help').onclick=()=>dialog('<h2>The wager</h2><p>Keep one secret in mind. Tap the closest answer or write a few words. If the premise is wrong, say so. Each answer lights a star.</p><p>You can demand a guess after three answers. At 25 I must guess. Judge me strictly. A vague resemblance is a miss.</p><p>Rounds stay in memory until reset or reload. Avoid sensitive details.</p>')
async function load(){
 if(engine)return
 if(!navigator.gpu||!await navigator.gpu.requestAdapter())throw Error('This browser has no WebGPU adapter. Try Chrome on a WebGPU computer or use the server edition.')
 const lib=await import('https://esm.run/@mlc-ai/web-llm')
 const id='Qwen2.5-1.5B-Instruct-q4f16_1-MLC'
 engine=await lib.CreateMLCEngine(id,{initProgressCallback:p=>{if($('progress'))$('progress').textContent=p.text}})
}
async function call(system,user,temperature,max_tokens){
 const payload={messages:[{role:'system',content:system},{role:'user',content:user}],temperature,max_tokens}
 if(mode==='server'){
 const r=await fetch('/infer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(100000)})
 if(!r.ok)throw Error('The model server could not complete this turn. Check its settings.')
 return (await r.json()).text
 }
 const r=await engine.chat.completions.create({...payload,response_format:{type:'json_object'}})
 return r.choices[0].message.content
}
function draw(){
 const t=current
 view('<small>Question '+(history.length+1)+' of 25</small><h1>'+esc(t.q)+'</h1><div class="choices">'+t.options.map((v,i)=>button(v,'answer'+i,'choice')).join('')+'</div><div class="line">'+button('Wrong premise','wrong')+button('Not sure','skip')+button('My own words','own')+'</div><div id="custom"></div><footer>'+(history.length?button('Undo','undo'):'')+(history.length>=3?button('Guess now','guess'):'')+'</footer>')
}
async function next(force=false){
 if(busy)return
 busy=true
 const id=++rev
 view('<small>Lights · '+history.length+' / 25</small><h1>'+(force||history.length===25?'One last look.':'Listening…')+'</h1><p id="progress">Looking for another possibility.</p>'+button('Stop','stop'),'play thinking')
 try{
 if(mode==='device'&&!engine){loading??=load().finally(()=>loading=null);await loading}
 if(id!==rev)return
 let k=0
 const t=await decide(async(...args)=>{
 if(id!==rev)throw Error('Stopped')
 $('progress').textContent=['Following the clues…','Questioning my first impression…',force||history.length===25?'Choosing one guess…':'Trying different questions…'][Math.min(2,k++)]
 return call(...args)
 },history,turns.at(-1)?.ideas||[],force)
 if(id!==rev)return
 current=t
 if(t.guess)view('<small>After '+history.length+' answers</small><h1>It’s in my wings.</h1>'+button('Open the wings','reveal','primary'))
 else draw()
 }catch(e){
 if(id===rev)view('<h1>A broken thread.</h1><p>'+esc(e.message.slice(0,180))+'</p>'+button('Try again',force?'guess':'retry','primary')+(history.length?button('Undo','undo'):'')+button('Start over','home')+button('Play in a chat','chat'))
 }finally{if(id===rev)busy=false}
}
function answer(a){
 if(busy||!current?.q||!a||history.length>=limit)return
 history.push({q:current.q,a});turns.push(current);current=null;next()
}
function result(ok){
 view('<small>'+history.length+' of 25</small><h1>'+(ok?'Caught you.':'You fooled me.')+'</h1><p>My guess was '+esc(current.guess)+'.</p>'+button('Another secret','home','primary')+'<details><summary>What changed my mind?</summary><ol>'+turns.map((t,i)=>'<li>'+esc(t.q)+' <b>'+esc(history[i].a)+'</b><p class="note">Possibilities before this answer · '+t.ideas.map(esc).join(' · ')+'</p></li>').join('')+'</ol></details>')
}
document.addEventListener('click',e=>{
 let b=e.target.closest('[data-a]');if(!b)return
 let a=b.dataset.a
 if(a==='home'){$('modal').close();home();return}
 if(a==='stop'){rev++;busy=false;view('<h1>Paused.</h1>'+button('Resume','retry','primary')+button('Start over','home'));return}
 if(busy)return
 if(a==='chat'){
 view('<h1>Take the moth with you.</h1><p>Copy the game instructions into a fresh AI chat. Play there with no download. Your secret stays in your head.</p>'+button('Copy instructions','copy','primary')+'<p id="copied" role="status"></p>'+button('Back','home')+'<details><summary>Read instructions</summary><p>'+esc(ritual)+'</p></details>')
 }
 if(a==='copy')navigator.clipboard.writeText(ritual).then(()=>{$('copied').textContent='Copied. Paste into a new chat.'}).catch(()=>{$('copied').textContent='Select the text under Read instructions to copy it manually.'})
 if(a==='start'){
 if(remote){mode='server';next()}
 else if(engine){mode='device';next()}
 else view('<small>On this device</small><h1>Wake the moth?</h1><p>Download Qwen 2.5 · 1.5B via WebLLM. Allow roughly 1–2 GB and use Wi-Fi. Your answers are processed here.</p><p class="note">Experimental. Some phones lack enough GPU memory. Model files may stay cached.</p>'+button('Download and play','local','primary')+button('Back','home'))
 }
 if(a==='local'){mode='device';next()}
 if(a.startsWith('answer'))answer(current.options[Number(a.slice(6))])
 if(a==='wrong')answer('Wrong premise. Rethink the question.')
 if(a==='skip')answer('Unknown')
 if(a==='own'){
 $('custom').innerHTML='<form class="line"><input aria-label="Your answer" placeholder="A short clue" maxlength="80" required autocomplete="off"><button>Send</button></form>'
 const f=$('custom').firstChild;f.firstChild.focus();f.onsubmit=e=>{e.preventDefault();answer(f.firstChild.value.trim())}
 }
 if(a==='undo'&&history.length){history.pop();current=turns.pop();draw()}
 if(a==='guess'||a==='retry')next(a==='guess')
 if(a==='reveal'){
 view('<small>My one guess</small><h1>'+esc(current.guess)+'</h1><p>'+esc(current.clue)+'</p><div class="choices">'+button('You got it','hit','choice')+button('I fooled you','miss','choice')+'</div>')
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches)for(let side of ['left','right'])$(side).animate([{transform:'scaleX(.1)'},{transform:'scaleX(1)'}],{duration:850})
 }
 if(a==='hit'||a==='miss')result(a==='hit')
})
document.onpointermove=e=>$('iris').style.transform='translate('+((e.clientX/innerWidth-.5)*12)+'px,'+((e.clientY/innerHeight-.5)*9)+'px)'
remote=document.querySelector('meta[name="nightwing-server"]')!==null
home()
