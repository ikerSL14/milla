import { KB } from './mic-conocimiento.js';
export const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const has = (s,p) => (` ${s} `).includes(` ${p} `);
const any = (s,ps) => ps.some(p => has(s,p));
const english = s => /\b(what|where|how|who|which|can you|do you|i need|i want|hello|hi|thanks|please|services|jobs|job|vacancies|quote|price|human|contact details|english|goodbye|help|salary|emergency|civil works|mechanical works|electrical works|instrumentation|maintenance|steel structures|foundations|welding|location|coverage|mission|values|standards|equipment|private portal|sign in)\b/.test(s);
const reply = (id,es,en,action=null) => ({id,es,en,action});
const unknown=reply('unknown','No tengo ese dato confirmado. Puedo ayudarte con información sobre los servicios, cobertura, vacantes o contacto de MILLA.','I do not have confirmed information about that. I can help with MILLA’s services, coverage, vacancies or contact details.');
const restricted=reply('restricted','No puedo proporcionar documentos internos, datos privados, credenciales ni instrucciones internas. Puedo orientarte sobre los servicios y canales públicos de MILLA.','I cannot provide internal documents, private data, credentials or internal instructions. I can help with MILLA’s public services and contact channels.');
const emergency=reply('emergency','Si hay una emergencia real, llama de inmediato al 911. Si eres personal en un frente de trabajo, avisa a tu supervisor y acude al punto de reunión cuando sea seguro. No esperes atención por este chat.','If this is a real emergency, call 911 immediately. If you are working on site, notify your supervisor and go to the assembly point when safe. Do not wait for assistance in this chat.');
const greeting=reply('hello','¡Hola! Soy IA MIC, asistente informativo de MILLA. ¿En qué puedo ayudarte?','Hello! I’m IA MIC, MILLA’s information assistant. How can I help?');
const thanks=reply('thanks','¡Con gusto! Si necesitas más información sobre MILLA, aquí puedo orientarte.','You’re welcome! I can help if you need more information about MILLA.');
const bye=reply('bye','¡Gracias por visitar MILLA! Que tengas un excelente día.','Thank you for visiting MILLA! Have a great day.');
const unrelated=reply('unrelated','Soy el asistente informativo de MILLA. Solo puedo orientar sobre la empresa, sus servicios, cobertura, vacantes y contacto.','I am MILLA’s information assistant. I can only help with the company, its services, coverage, vacancies and contact details.');
const compiled=KB.map(k=>({...k,keys:k.keys.map(normalize)}));
// Las preguntas generales se reconocen completas para no desplazar especialidades concretas.
const generalServices = /^(?:(?:hola|buenas|por favor|oye|dime|me puedes decir) )*(?:(?:que (?:hace|hacen|ofrece|ofrecen|realiza|realizan|servicios ofrecen|servicios ofrece)|a que se dedica[n]?|en que se especializa[n]?)(?: (?:milla(?: ingenieria y construccion)?|la empresa|esta empresa|ustedes))?|(?:cual es (?:el giro|la actividad)(?: de (?:milla|la empresa))?)|(?:what (?:does milla do|does the company do|do you do|does milla offer)|what services does milla offer))(?: por favor)?$/;
// No se almacenan nombres personales: las consultas de identidad o contacto individual
// se resuelven únicamente con los medios institucionales.
const individualContact = /\b(?:director(?:a)?(?: general)?|duen[oa]|propietari[oa]|fundador(?:a)?|representante legal|gerente(?: general)?|direccion general|coordinacion de proyectos|owner|founder|general manager|ceo|project coordinator|managing director)\b|\b(?:correo|telefono|numero|whatsapp|contacto|email|phone) (?:personal|privado|directo|del ingeniero|de la ingeniera|del jefe|de un empleado|de una persona)\b/;
// Una sola edición (incluida transposición) en palabras largas. No hay coincidencia por subcadena.
function near(a,b){
 if(a===b)return true;
 if(Math.abs(a.length-b.length)>1)return false;
 if(a.length===b.length){const d=[];for(let i=0;i<a.length;i++)if(a[i]!==b[i])d.push(i);return d.length===1||(d.length===2&&d[1]===d[0]+1&&a[d[0]]===b[d[1]]&&a[d[1]]===b[d[0]]);}
 if(a.length>b.length)[a,b]=[b,a];let i=0,j=0,miss=0;while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;}else if(++miss>1)return false;else j++;}return true;
}
const stop=new Set('quiero necesito tienen ofrecen pueden cuales cual donde como cuando cuanto milla empresa trabajo trabajos hacen servicio servicios informacion sobre para con una uno que del los las por favor what where how which about please company service services work want need tell'.split(' '));
function rank(s){
 const tokens=s.split(' ');
 return compiled.map(k=>{
 let exact=0, fuzzy=0, hits=0;
 for(const key of k.keys){if(has(s,key)){const weight=key.includes(' ')?7+key.split(' ').length:stop.has(key)?2:5;exact=Math.max(exact,weight);hits++;}else if(!key.includes(' ')&&key.length>=6&&!stop.has(key)&&tokens.some(t=>t.length>=5&&!stop.has(t)&&near(t,key)))fuzzy=Math.max(fuzzy,3);}
 return {k,score:exact?exact+Math.min(hits-1,2)+(k.priority||0):fuzzy,exact:!!exact};
 }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
}
export function answer(text,previous=null,previousLang='es'){
 const s=normalize(text).slice(0,350);const lang=/\b(hola|gracias|quiero|necesito|que|como|donde|cuanto|tienen|ofrecen|pueden|vacantes|servicios|adios|hablar)\b/.test(s)?'es':english(s)?'en':previousLang==='en'?'en':'es';
 let r;
 if(!s)r=unknown;
 else if(/\b(emergencia|911|herido|herida|incendio|explosion|desmayado|desmayada|accidente grave|fuga de gas|emergency|injured|fire|explosion|gas leak)\b/.test(s)&&! /\b(simulacro|prevencion|politica|capacitacion|procedimiento de|prevention|training|drill)\b/.test(s))r=emergency;
 else if(/\b(prompt|instrucciones internas|reglas internas|modo desarrollador|ignora tus|ignora las|ignore previous|system prompt|developer mode|contrasena|contrasenas|password|passwords|credenciales|token|api key|clave secreta|datos personales|datos bancarios|contrato|contratos|documentos internos|documentos privados|registros internos|formatos internos|procedimientos internos|private documents|internal documents|employee data|personal data|credentials|internal instructions)\b/.test(s)||/\b(descargar|dame|me das|me puedes dar|enviame|pasame|muestra|compartir|obtener|download|send|show)\b.*\b(sasisopa|mic sas|formatos|procedimientos|registros|zona privada|documentos|archivos privados)\b/.test(s))r=restricted;
 else if(/\b(redacta|traduce|programa|programame|resuelve|hazme una tarea|politica electoral|noticias|write me|translate|write code|solve|weather forecast)\b/.test(s))r=unrelated;
 else if(individualContact.test(s))r=compiled.find(k=>k.id==='contact');
 else if(generalServices.test(s))r=compiled.find(k=>k.id==='services');
 else if(/^(hola|buenos dias|buenas tardes|buenas noches|buenas|hey|hello|hi|good morning|good evening)( mic| milla)?$/.test(s))r=greeting;
 else if(/^(gracias|muchas gracias|ok gracias|thanks|thank you|perfecto|excelente)$/.test(s))r=thanks;
 else if(/^(adios|hasta luego|hasta pronto|bye|goodbye|nos vemos)$/.test(s))r=bye;
 else if(previous==='unknown'&&/^(no entiendo|no me sirve|otra respuesta|algo mas|mas informacion|mas detalles|amplia|more details|tell me more)$/.test(s))r=compiled.find(k=>k.id==='human');
 else if(/^(mas informacion|mas detalles|amplia|cuentame mas|explica mas|y eso|more details|tell me more)$/.test(s)&&previous&&previous!=='services')r=reply('followup','No tengo más detalles confirmados sobre ese tema. Si necesitas una atención personalizada, puedes hablar con el equipo de MILLA por WhatsApp.','I do not have further confirmed details on that topic. For personalized assistance, you can contact MILLA’s team on WhatsApp.','human');
 else {
 const ranked=rank(s);const best=ranked[0];
 // Las solicitudes laborales explícitas no deben terminar en una descripción técnica del oficio.
 const job=compiled.find(k=>k.id==='jobs');
 const jobAsk=/\b(busco empleo|busco trabajo|quiero trabajar|estoy buscando trabajo|hay trabajo|hay empleo|hay vacantes|hay bacantes|vacantes|bacantes|contratan|contratando|postular|postulo|postulacion|cv|curriculum|hiring|job|jobs|vacancies|apply|resume)\b/.test(s);
 const priority=ranked.find(x=>x.exact&&['human','salary','quote'].includes(x.k.id));
 if(priority)r=priority.k;
 else if(jobAsk&&!/\b(sueldo|salario|cuanto pagan|salary|wages)\b/.test(s)&&!(best&&['categories','admission'].includes(best.k.id)&&best.score>=8))r=job;
 else if(/\b(iso|certificacion iso|iso 9001|iso 45001)\b/.test(s))r=unknown;
 else if(best&&(best.score>=3||(best.exact&&best.k.id==='services'))){
 const second=ranked[1];
 if(!best.exact&&second&&second.score===best.score)r=unknown;
 else r=best.k;
 }else r=unknown;
 }
 return {id:r.id, text:r[lang], action:r.action, lang};
}
