const express=require('express'),Database=require('better-sqlite3'),crypto=require('crypto'),XLSX=require('xlsx'),path=require('path');
const SC=require('./schema');
const db=new Database(process.env.DB_PATH||path.join(__dirname,'data.db'));
db.exec(`CREATE TABLE IF NOT EXISTS responses(id INTEGER PRIMARY KEY,created TEXT,name TEXT,phone TEXT,scores TEXT,notes TEXT,finals TEXT,fu_status TEXT DEFAULT 'new',fu_note TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT);CREATE TABLE IF NOT EXISTS sessions(t TEXT PRIMARY KEY,exp INTEGER);`);
try{db.exec("ALTER TABLE responses ADD COLUMN visit TEXT DEFAULT ''")}catch{}
const ONCE=process.env.ONE_PER_PHONE==='1'; // یک‌بار پر کردن فرم: فقط با متغیر ONE_PER_PHONE=1 فعال می‌شود
const getS=k=>(db.prepare('SELECT v FROM settings WHERE k=?').get(k)||{}).v||'';
const setS=(k,v)=>db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(k,v);
const hash=(p,salt=crypto.randomBytes(16).toString('hex'))=>salt+':'+crypto.scryptSync(p,salt,64).toString('hex');
const check=(p,h)=>{const[s,x]=h.split(':');const y=hash(p,s).split(':')[1];return crypto.timingSafeEqual(Buffer.from(x),Buffer.from(y))};
if(!getS('pw')){const p=process.env.ADMIN_PASSWORD||crypto.randomBytes(9).toString('base64url');setS('pw',hash(p));
 if(!process.env.ADMIN_PASSWORD)console.log('\n*** رمز اولیه مدیر (فقط یک‌بار نمایش داده می‌شود): '+p+' ***\n');}
const app=express();app.set('trust proxy',1);app.use(express.json({limit:'200kb'}));
app.use((q,r,n)=>{r.set({'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin'});n()});
const fs=require('fs'),PUB=fs.existsSync(path.join(__dirname,'public','index.html'))?path.join(__dirname,'public'):__dirname;
app.get('/',(q,r)=>r.sendFile(path.join(PUB,'index.html')));
app.get('/img/:f',(q,r)=>{if(!/^(b[1-4]\.jpg|logo\.png)$/.test(q.params.f))return r.sendStatus(404);const a=path.join(PUB,'img',q.params.f);r.sendFile(fs.existsSync(a)?a:path.join(PUB,q.params.f))});
const cookie=q=>Object.fromEntries((q.headers.cookie||'').split(';').map(s=>s.trim().split('=')).filter(a=>a[0]));
const auth=(q,r,n)=>{const t=cookie(q).hs;const s=t&&db.prepare('SELECT exp FROM sessions WHERE t=?').get(t);
 if(s&&s.exp>Date.now())return n();r.status(401).json({error:'auth'})};
const fails={};const hits={};
app.get('/api/public',(q,r)=>r.json({schema:SC,date:getS('date'),time:getS('time'),once:ONCE,done:ONCE&&cookie(q).hdone==='1'}));
app.post('/api/submit',(q,r)=>{if(ONCE&&cookie(q).hdone==='1')return r.status(409).json({error:'done'});const ip=q.ip;hits[ip]=(hits[ip]||[]).filter(t=>Date.now()-t<36e5);
 if(hits[ip].length>=30)return r.status(429).json({error:'rate'});hits[ip].push(Date.now());
 const b=q.body||{},name=String(b.name||'').trim().slice(0,80);if(!name)return r.status(400).json({error:'name'});
 const ph=String(b.phone||'').replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g,'').slice(0,15);
 if(ONCE&&ph&&db.prepare('SELECT 1 FROM responses WHERE phone=?').get(ph))return r.status(409).json({error:'done'});
 const sc={};for(const[k,v]of Object.entries(b.scores||{})){if(/^s\d+_\d+$/.test(k)&&(v===null||(Number.isInteger(v)&&v>=1&&v<=5)))sc[k]=v}
 const cl=o=>Object.fromEntries(Object.entries(o||{}).slice(0,40).map(([k,v])=>[String(k).slice(0,12),String(v).slice(0,2000)]));
 db.prepare('INSERT INTO responses(created,name,phone,scores,notes,finals)VALUES(?,?,?,?,?,?)').run(new Date().toISOString(),name,ph,JSON.stringify(sc),JSON.stringify(cl(b.notes)),JSON.stringify(cl(b.finals)));if(ONCE)r.set('Set-Cookie',`hdone=1; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${q.secure?'; Secure':''}`);r.json({ok:1})});
app.post('/api/admin/login',(q,r)=>{const ip=q.ip,f=fails[ip]||{n:0,until:0};
 if(f.until>Date.now())return r.status(429).json({error:'locked',wait:Math.ceil((f.until-Date.now())/6e4)});
 let ok=false;try{ok=check(String((q.body||{}).password||''),getS('pw'))}catch{}
 if(!ok){f.n++;if(f.n>=5){f.until=Date.now()+9e5;f.n=0}fails[ip]=f;return r.status(401).json({error:'bad'})}
 delete fails[ip];const t=crypto.randomBytes(32).toString('hex');db.prepare('DELETE FROM sessions WHERE exp<?').run(Date.now());
 db.prepare('INSERT INTO sessions VALUES(?,?)').run(t,Date.now()+864e5);
 r.set('Set-Cookie',`hs=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400${q.secure?'; Secure':''}`);r.json({ok:1})});
app.post('/api/admin/logout',auth,(q,r)=>{db.prepare('DELETE FROM sessions WHERE t=?').run(cookie(q).hs);r.set('Set-Cookie','hs=; Max-Age=0; Path=/');r.json({ok:1})});
app.get('/api/admin/me',auth,(q,r)=>r.json({ok:1}));
const rows=()=>db.prepare('SELECT * FROM responses ORDER BY id DESC').all().map(x=>({...x,scores:JSON.parse(x.scores),notes:JSON.parse(x.notes),finals:JSON.parse(x.finals)}));
const avg=a=>{a=a.filter(v=>typeof v==='number');return a.length?+(a.reduce((x,y)=>x+y,0)/a.length).toFixed(2):null};
app.get('/api/admin/data',auth,(q,r)=>{const R=rows();const items=[],secs=[];
 SC.sections.forEach((s,i)=>{if(s.open)return;const all=[];s.items.forEach((t,j)=>{const v=R.map(x=>x.scores['s'+i+'_'+j]);all.push(...v);
  items.push({k:'s'+i+'_'+j,sec:s.t,t,avg:avg(v),n:v.filter(x=>typeof x==='number').length,na:v.filter(x=>x===null).length})});secs.push({t:s.t,avg:avg(all)})});
 r.json({responses:R,items,secs,overall:avg(R.flatMap(x=>Object.values(x.scores))),count:R.length,date:getS('date'),time:getS('time')})});
app.patch('/api/admin/response/:id',auth,(q,r)=>{const{fu_status,fu_note}=q.body||{};if(!['new','progress','done'].includes(fu_status))return r.sendStatus(400);
 db.prepare('UPDATE responses SET fu_status=?,fu_note=? WHERE id=?').run(fu_status,String(fu_note||'').slice(0,1000),+q.params.id);r.json({ok:1})});
app.delete('/api/admin/response/:id',auth,(q,r)=>{db.prepare('DELETE FROM responses WHERE id=?').run(+q.params.id);r.json({ok:1})});
app.post('/api/admin/settings',auth,(q,r)=>{const b=q.body||{};setS('date',String(b.date||'').slice(0,60));setS('time',String(b.time||'').slice(0,30));
 if(b.password){if(String(b.password).length<8)return r.status(400).json({error:'short'});setS('pw',hash(String(b.password)));db.prepare('DELETE FROM sessions').run()}r.json({ok:1})});
const table=()=>{const H=['شناسه','تاریخ ثبت','نام','تلفن'];SC.sections.forEach((s,i)=>{s.items.forEach((t,j)=>H.push(s.t+' - '+t));if(!s.open)H.push(s.t+' - توضیحات')});H.push('وضعیت پیگیری','یادداشت پیگیری');const st={new:'جدید',progress:'در حال انجام',done:'انجام‌شده'};
 return[H,...rows().map(x=>{const a=[x.id,x.created,x.name,x.phone];SC.sections.forEach((s,i)=>{s.items.forEach((t,j)=>{if(s.open)a.push(x.finals['f'+i+'_'+j]||'');else{const v=x.scores['s'+i+'_'+j];a.push(v===null?'قابل ارزیابی نبود':v===undefined?'':v)}});if(!s.open){const rs=s.items.map((t,j)=>x.notes['r'+i+'_'+j]?'سؤال '+(j+1)+': '+x.notes['r'+i+'_'+j]:'').filter(Boolean);a.push([x.notes['n'+i]||'',...rs].filter(Boolean).join('\n'))}});a.push(st[x.fu_status],x.fu_note);return a})]};
app.get('/api/admin/export.csv',auth,(q,r)=>{const c=table().map(l=>l.map(v=>'"'+String(v).replace(/"/g,'""').replace(/^([=+\-@])/,"'$1")+'"').join(',')).join('\r\n');
 r.set({'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename=hayat-responses.csv'});r.send('\ufeff'+c)});
app.get('/api/admin/export.xlsx',auth,(q,r)=>{const wb=XLSX.utils.book_new();wb.Workbook={Views:[{RTL:true}]};
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(table()),'پاسخ‌ها');
 const R=rows(),A=[['بخش','معیار','میانگین','تعداد امتیاز','قابل ارزیابی نبود']];
 SC.sections.forEach((s,i)=>!s.open&&s.items.forEach((t,j)=>{const v=R.map(x=>x.scores['s'+i+'_'+j]);A.push([s.t,t,avg(v)??'',v.filter(x=>typeof x==='number').length,v.filter(x=>x===null).length])}));
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(A),'میانگین‌ها');
 r.set({'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename=hayat-report.xlsx'});
 r.send(XLSX.write(wb,{type:'buffer',bookType:'xlsx'}))});
app.listen(process.env.PORT||3000,()=>console.log('HAYAT on :'+(process.env.PORT||3000)));
