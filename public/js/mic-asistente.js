import { answer } from './mic-motor.js';
import { ACTIONS } from './mic-conocimiento.js';
const root=document.getElementById('mic-widget');
if(root){
 const $=id=>root.querySelector(`#${id}`);
 const launch=$('mic-launch'),panel=$('mic-panel'),close=$('mic-close'),reset=$('mic-reset'),log=$('mic-log'),form=$('mic-form'),input=$('mic-input'),suggest=$('mic-suggest');
 let last=null,lang='es',opened=false;
 const labels={es:{welcome:'¡Hola! Soy IA MIC, el asistente informativo de MILLA. Puedo orientarte sobre la empresa, servicios, vacantes y contacto.',you:'Tú',placeholder:'Escribe tu pregunta…',fallback:'Por favor, escribe una pregunta.'},en:{welcome:'Hello! I’m IA MIC, MILLA’s information assistant. I can help with the company, services, vacancies and contact.',you:'You',placeholder:'Type your question…',fallback:'Please type a question.'}};
 function scroll(){log.scrollTop=log.scrollHeight;}
 function add(text,user=false,action=null){
  const item=document.createElement('div');item.className=`mic-msg ${user?'mic-msg--user':'mic-msg--bot'}`;
  const label=document.createElement('span');label.className='mic-msg__label';label.textContent=user?labels[lang].you:'IA MIC';
  const body=document.createElement('p');body.textContent=text;item.append(label,body);
  if(action&&Object.hasOwn(ACTIONS,action)){const [href,es,en]=ACTIONS[action];const a=document.createElement('a');a.className='mic-action';a.href=href;a.textContent=lang==='en'?en:es;
   if(href.startsWith('https://wa.me/')){a.target='_blank';a.rel='noopener noreferrer';a.referrerPolicy='no-referrer';}else if(href.startsWith('#'))a.addEventListener('click',()=>setOpen(false,false));
   item.append(a);
  }
  log.append(item);while(log.children.length>41)log.firstElementChild.remove();scroll();
 }
 function setOpen(value,restore=true){opened=value;panel.hidden=!value;launch.setAttribute('aria-expanded',String(value));root.classList.toggle('mic-is-open',value);if(value){if(!log.children.length)add(labels[lang].welcome);close.focus({preventScroll:true});scroll();}else if(restore)launch.focus({preventScroll:true});}
 function ask(raw){const q=String(raw).trim().slice(0,350);if(!q)return;
  const result=answer(q,last,lang);lang=result.lang;add(q,true);add(result.text,false,result.action);last=result.id;input.value='';input.placeholder=labels[lang].placeholder;suggest.hidden=true;
 }
 launch.addEventListener('click',()=>setOpen(!opened));close.addEventListener('click',()=>setOpen(false));
 reset.addEventListener('click',()=>{last=null;lang='es';log.replaceChildren();input.value='';input.placeholder=labels.es.placeholder;suggest.hidden=false;add(labels.es.welcome);reset.focus({preventScroll:true});});
 form.addEventListener('submit',event=>{event.preventDefault();ask(input.value);});
 suggest.addEventListener('click',event=>{const btn=event.target.closest('button[data-mic-question]');if(btn){ask(btn.dataset.micQuestion);input.focus({preventScroll:true});}});
 document.addEventListener('keydown',event=>{if(opened&&event.key==='Escape'&&root.contains(document.activeElement)){event.preventDefault();setOpen(false);}});
 // No historial persistente, no analytics, no peticiones de red por mensaje.
 root.hidden=false;
}
